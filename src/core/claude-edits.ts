/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

/**
 * Read Claude Code's stream-json output for the reply and the files it edited.
 */

export interface ClaudeStreamReply {
  text: string;
  files: string[];
}

/** One replacement Claude applied inside a file. */
export interface ClaudeHunk {
  oldText: string;
  newText: string;
  replaceAll: boolean;
}

export interface ClaudeStreamEdit {
  file: string;
  hunks: ClaudeHunk[];
}

/** Text captured the moment Claude names a file, before she writes it when we win that race. */
export interface ClaudeReviewBuild {
  path: string;
  before: string | null;
  existed: boolean;
  binary: boolean;
  hunks: ClaudeHunk[];
}

export interface ClaudeFileReview {
  path: string;
  before: string;
  after: string;
  existed: boolean;
}

/** Line spans in the edited file that Keep / Discard should mark. Lines are 1-based. */
export interface ClaudeLineReview {
  ranges: { start: number; end: number }[];
  buttonAfterLine: number;
}

export const CLAUDE_REVIEW_MAX_CHARS = 2_000_000;

const FILE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

function fileFromTool(name: string, input: unknown): string | null {
  if (!FILE_TOOLS.has(name) || !input || typeof input !== 'object') return null;
  const record = input as { file_path?: unknown; notebook_path?: unknown; path?: unknown };
  const value = record.file_path ?? record.notebook_path ?? record.path;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function parseClaudeStream(stdout: string): ClaudeStreamReply {
  const files: string[] = [];
  const seen = new Set<string>();
  let result = '';
  const assistant: string[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    let message: {
      type?: string;
      result?: unknown;
      message?: { content?: unknown };
    };
    try {
      message = JSON.parse(trimmed) as typeof message;
    } catch {
      continue;
    }
    if (message.type === 'result' && typeof message.result === 'string') result = message.result;
    const content = message.message?.content;
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (!block || typeof block !== 'object') continue;
      const part = block as { type?: string; text?: string; name?: string; input?: unknown };
      if (part.type === 'text' && typeof part.text === 'string') assistant.push(part.text);
      if (part.type === 'tool_use' && part.name) {
        const file = fileFromTool(part.name, part.input);
        if (file && !seen.has(file)) {
          seen.add(file);
          files.push(file);
        }
      }
    }
  }
  const text = result || assistant.join('') || stdout.trim();
  return { text, files };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : null;
}

function stringField(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function hunkFrom(oldText: unknown, newText: unknown, replaceAll: unknown): ClaudeHunk | null {
  if (typeof oldText !== 'string' || typeof newText !== 'string' || oldText === newText) return null;
  return { oldText, newText, replaceAll: replaceAll === true };
}

function editFromTool(name: string, input: unknown): ClaudeStreamEdit | null {
  const record = asRecord(input);
  if (!record) return null;
  if (name === 'Write') {
    const file = stringField(record, 'file_path') ?? stringField(record, 'path');
    return file ? { file, hunks: [] } : null;
  }
  if (name === 'Edit' || name === 'NotebookEdit') {
    const file = stringField(record, 'file_path')
      ?? stringField(record, 'notebook_path')
      ?? stringField(record, 'path');
    if (!file) return null;
    const hunk = hunkFrom(record.old_string, record.new_string ?? record.new_source, record.replace_all);
    return { file, hunks: hunk ? [hunk] : [] };
  }
  if (name === 'MultiEdit') {
    const file = stringField(record, 'file_path') ?? stringField(record, 'path');
    if (!file) return null;
    const hunks: ClaudeHunk[] = [];
    if (Array.isArray(record.edits)) {
      for (const edit of record.edits) {
        const item = asRecord(edit);
        if (!item) continue;
        const hunk = hunkFrom(item.old_string, item.new_string, item.replace_all);
        if (hunk) hunks.push(hunk);
      }
    }
    return { file, hunks };
  }
  return null;
}

/** File edits announced on one stream-json line. */
export function editsFromStreamLine(line: string): ClaudeStreamEdit[] {
  const trimmed = line.trim();
  if (!trimmed.startsWith('{')) return [];
  let message: { message?: { content?: unknown }; content?: unknown };
  try {
    message = JSON.parse(trimmed) as typeof message;
  } catch {
    return [];
  }
  const content = message.message?.content ?? message.content;
  if (!Array.isArray(content)) return [];
  const edits: ClaudeStreamEdit[] = [];
  for (const block of content) {
    const part = asRecord(block);
    if (!part || part.type !== 'tool_use' || typeof part.name !== 'string') continue;
    const edit = editFromTool(part.name, part.input);
    if (edit) edits.push(edit);
  }
  return edits;
}

/**
 * Remember a file the first time Claude names it and read it immediately.
 * Later lines for the same file only add hunks, so a late write cannot replace the snapshot.
 */
export function noteClaudeStreamLine(
  line: string,
  resolvePath: (file: string) => string,
  keyOf: (absPath: string) => string,
  builds: Map<string, ClaudeReviewBuild>,
  read: (absPath: string) => { text: string | null; existed: boolean; binary: boolean },
): void {
  for (const edit of editsFromStreamLine(line)) {
    const absPath = resolvePath(edit.file);
    const key = keyOf(absPath);
    let build = builds.get(key);
    if (!build) {
      const snap = read(absPath);
      build = {
        path: absPath,
        before: snap.binary ? null : snap.text,
        existed: snap.existed,
        binary: snap.binary,
        hunks: [],
      };
      builds.set(key, build);
    }
    if (!build.binary) build.hunks.push(...edit.hunks);
  }
}

/** Put the old text back by undoing hunks against the file Claude left on disk. */
export function restoreBeforeEdit(after: string, hunks: ClaudeHunk[]): string {
  let text = after;
  for (let i = hunks.length - 1; i >= 0; i--) {
    const hunk = hunks[i];
    if (!hunk.newText) continue;
    if (hunk.replaceAll) {
      text = text.split(hunk.newText).join(hunk.oldText);
      continue;
    }
    const at = text.indexOf(hunk.newText);
    if (at >= 0) text = text.slice(0, at) + hunk.oldText + text.slice(at + hunk.newText.length);
  }
  return text;
}

/**
 * Prefer the snapshot taken when Claude named the file.
 * If that read already saw the new text, undo the hunks instead.
 */
export function reviewFromSnapshot(build: ClaudeReviewBuild, after: string): ClaudeFileReview | null {
  if (build.binary || after.length > CLAUDE_REVIEW_MAX_CHARS) return null;
  let before = build.before;
  if (before == null || before === after) before = restoreBeforeEdit(after, build.hunks);
  if (before.length > CLAUDE_REVIEW_MAX_CHARS) return null;
  return { path: build.path, before, after, existed: build.existed };
}

/** An open editor buffer wins when it still differs from what Claude wrote. */
export function chooseClaudeBefore(after: string, snapshot: string, live: string | null): string {
  if (live != null && live !== after) return live;
  return snapshot;
}

export function sameFilePath(a: string, b: string, ignoreCase: boolean): boolean {
  const norm = (value: string) => {
    const cleaned = value.replace(/\\/g, '/').replace(/\/+$/, '');
    return ignoreCase ? cleaned.toLowerCase() : cleaned;
  };
  return norm(a) === norm(b);
}

function splitLines(text: string): string[] {
  if (text.length === 0) return [];
  const normalized = text.replace(/\r\n/g, '\n');
  const body = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized;
  return body.split('\n');
}

/** Lines in `after` that are not part of the longest common subsequence with `before`. */
function changedIndexes(before: string[], after: string[]): number[] {
  const rows = before.length;
  const cols = after.length;
  const dp: Uint32Array[] = Array.from({ length: rows + 1 }, () => new Uint32Array(cols + 1));
  for (let i = rows - 1; i >= 0; i--) {
    const row = dp[i];
    const next = dp[i + 1];
    const line = before[i];
    for (let j = cols - 1; j >= 0; j--) {
      row[j] = line === after[j] ? next[j + 1] + 1 : Math.max(next[j], row[j + 1]);
    }
  }
  const changed: number[] = [];
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    if (before[i] === after[j]) {
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i++;
    } else {
      changed.push(j);
      j++;
    }
  }
  while (j < cols) {
    changed.push(j);
    j++;
  }
  return changed;
}

function collapseLines(lines: number[]): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  for (const line of lines) {
    const last = ranges[ranges.length - 1];
    if (last && line === last.end + 1) last.end = line;
    else ranges.push({ start: line, end: line });
  }
  return ranges;
}

/** True when the two texts differ by more than a newline style. */
export function claudeReviewNeeded(before: string, after: string): boolean {
  const left = splitLines(before);
  const right = splitLines(after);
  if (left.length !== right.length) return true;
  return left.some((line, index) => line !== right[index]);
}

/**
 * Changed and added lines in the file after Claude's edit.
 * A pure deletion has no green lines; the buttons sit on the line above the gap.
 */
export function changedLineRanges(before: string, after: string): ClaudeLineReview {
  const oldLines = splitLines(before);
  const newLines = splitLines(after);
  if (!claudeReviewNeeded(before, after)) return { ranges: [], buttonAfterLine: 0 };
  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < oldLines.length - prefix
    && suffix < newLines.length - prefix
    && oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) suffix++;
  const oldMid = oldLines.slice(prefix, oldLines.length - suffix);
  const newMid = newLines.slice(prefix, newLines.length - suffix);
  if (newMid.length === 0) return { ranges: [], buttonAfterLine: prefix };
  const tooWide = oldMid.length * newMid.length > 400_000;
  const indexes = tooWide
    ? newMid.map((_, index) => index)
    : changedIndexes(oldMid, newMid);
  const ranges = collapseLines(indexes.map((index) => prefix + index + 1));
  return { ranges, buttonAfterLine: ranges.length ? ranges[0].start : prefix };
}

/** A file-tree row shows Claude's mark only when git is not already coloring it. */
export function claudeTreeMark(
  nodePath: string,
  isDirectory: boolean,
  changed: string[],
  gitColored: boolean,
  ignoreCase: boolean,
): boolean {
  if (gitColored) return false;
  const key = (value: string) => {
    const normalized = value.replace(/\\/g, '/').replace(/\/+$/, '');
    return ignoreCase ? normalized.toLowerCase() : normalized;
  };
  const nodeKey = key(nodePath);
  return changed.some((changedPath) => {
    const fileKey = key(changedPath);
    return fileKey === nodeKey || (isDirectory && fileKey.startsWith(`${nodeKey}/`));
  });
}
