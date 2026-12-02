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

/** Lines Claude removed, shown after this 0-based line of the edited file (0 = before the first line). */
export interface ClaudeRemovedBlock {
  afterLine: number;
  lines: string[];
}

/** Line spans in the edited file that Keep / Discard should mark. Lines are 1-based. */
export interface ClaudeLineReview {
  ranges: { start: number; end: number }[];
  removed: ClaudeRemovedBlock[];
  buttonAfterLine: number;
}

/** One gap in the editor: red lines Claude removed, and at most one Keep / Discard row. */
export interface ClaudeReviewZone {
  afterLine: number;
  lines: string[];
  buttons: boolean;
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

/** Headless Claude Code prompt. A session id resumes the same conversation. */
export function claudePromptArgs(prompt: string, sessionId: string | null): string[] {
  const args = ['-p', prompt, '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits'];
  if (sessionId) args.push('--resume', sessionId);
  return args;
}

/** Session id Claude Code prints on its stream-json lines, if any. */
export function sessionIdFromStream(stdout: string): string | null {
  let found: string | null = null;
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const message = JSON.parse(trimmed) as { session_id?: unknown; sessionId?: unknown };
      const id = message.session_id ?? message.sessionId;
      if (typeof id === 'string' && id.trim()) found = id.trim();
    } catch {
      continue;
    }
  }
  return found;
}

/** True when --resume was rejected, so the prompt can be tried as a new session. */
export function claudeResumeFailed(output: string): boolean {
  return /no conversation found|session.*(not found|invalid|expired|unknown)|could not resume|no such session|resume failed/i.test(output);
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

/** Added indexes in `after`, and removed lines keyed by how many `after` lines come before them. */
function lineDiff(before: string[], after: string[]): { added: number[]; removed: ClaudeRemovedBlock[] } {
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
  const added: number[] = [];
  const removed: ClaudeRemovedBlock[] = [];
  const pushRemoved = (line: string, afterIndex: number) => {
    const last = removed[removed.length - 1];
    if (last && last.afterLine === afterIndex) last.lines.push(line);
    else removed.push({ afterLine: afterIndex, lines: [line] });
  };
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    if (before[i] === after[j]) {
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      pushRemoved(before[i], j);
      i++;
    } else {
      added.push(j);
      j++;
    }
  }
  while (i < rows) {
    pushRemoved(before[i], j);
    i++;
  }
  while (j < cols) {
    added.push(j);
    j++;
  }
  return { added, removed };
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
 * Changed and added lines in the file after Claude's edit, plus the lines she removed.
 * A pure deletion has no green lines. Its buttons sit with the red lines, on one row.
 */
export function changedLineRanges(before: string, after: string): ClaudeLineReview {
  const oldLines = splitLines(before);
  const newLines = splitLines(after);
  if (!claudeReviewNeeded(before, after)) return { ranges: [], removed: [], buttonAfterLine: 0 };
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
  const tooWide = oldMid.length * newMid.length > 400_000;
  const diff = newMid.length === 0
    ? { added: [] as number[], removed: oldMid.length ? [{ afterLine: 0, lines: oldMid }] : [] }
    : tooWide
      ? {
        added: newMid.map((_, index) => index),
        removed: oldMid.length ? [{ afterLine: 0, lines: oldMid }] : [],
      }
      : lineDiff(oldMid, newMid);
  const ranges = collapseLines(diff.added.map((index) => prefix + index + 1));
  const removed = diff.removed.map((block) => ({ afterLine: prefix + block.afterLine, lines: block.lines }));
  return { ranges, removed, buttonAfterLine: ranges.length ? ranges[0].start : prefix };
}

/**
 * One button row for every edit. A deleted line and the green lines that
 * replace it share a single row, under the red text. Separate additions
 * and deletions each get their own row.
 */
export function claudeReviewZones(review: ClaudeLineReview, lineCount: number): ClaudeReviewZone[] {
  const clamp = (line: number) => Math.max(0, Math.min(lineCount, line));
  const byLine = new Map<number, ClaudeReviewZone>();
  const place = (zone: ClaudeReviewZone) => {
    const existing = byLine.get(zone.afterLine);
    if (!existing) {
      byLine.set(zone.afterLine, { ...zone, lines: [...zone.lines] });
      return;
    }
    existing.lines.push(...zone.lines);
    existing.buttons = existing.buttons || zone.buttons;
  };
  for (const block of review.removed) {
    if (block.lines.length === 0) continue;
    place({ afterLine: clamp(block.afterLine), lines: block.lines, buttons: true });
  }
  const replaced = new Set([...byLine.keys()].map((afterLine) => afterLine + 1));
  for (const range of review.ranges) {
    if (range.end < range.start || replaced.has(range.start)) continue;
    place({ afterLine: clamp(range.end), lines: [], buttons: true });
  }
  const zones = [...byLine.values()].sort((a, b) => a.afterLine - b.afterLine);
  if (zones.length > 0) return zones;
  return [{ afterLine: clamp(review.buttonAfterLine), lines: [], buttons: true }];
}

/** One Keep / Discard row: the lines it removes from the old file and the lines it adds to the new one. */
export interface ClaudeEditHunk {
  beforeIndex: number;
  afterIndex: number;
  removed: string[];
  added: string[];
}

/**
 * The edits behind the Keep / Discard rows, in the same order as those rows.
 * A deleted line and the green lines that replace it are one edit.
 */
export function claudeEditHunks(before: string, after: string): ClaudeEditHunk[] {
  const oldLines = splitLines(before);
  const newLines = splitLines(after);
  if (!claudeReviewNeeded(before, after)) return [];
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
  if (newMid.length === 0) {
    return oldMid.length ? [{ beforeIndex: prefix, afterIndex: prefix, removed: oldMid, added: [] }] : [];
  }
  if (oldMid.length * newMid.length > 400_000) {
    return [{ beforeIndex: prefix, afterIndex: prefix, removed: oldMid, added: newMid }];
  }
  return groupEditHunks(oldMid, newMid, prefix);
}

function groupEditHunks(before: string[], after: string[], offset: number): ClaudeEditHunk[] {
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
  const hunks: ClaudeEditHunk[] = [];
  let current: ClaudeEditHunk | null = null;
  const close = () => {
    if (current && (current.removed.length > 0 || current.added.length > 0)) hunks.push(current);
    current = null;
  };
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    if (before[i] === after[j]) {
      close();
      i++;
      j++;
      continue;
    }
    if (!current) current = { beforeIndex: offset + i, afterIndex: offset + j, removed: [], added: [] };
    if (dp[i + 1][j] >= dp[i][j + 1]) {
      current.removed.push(before[i]);
      i++;
    } else {
      current.added.push(after[j]);
      j++;
    }
  }
  while (i < rows) {
    if (!current) current = { beforeIndex: offset + i, afterIndex: offset + j, removed: [], added: [] };
    current.removed.push(before[i]);
    i++;
  }
  while (j < cols) {
    if (!current) current = { beforeIndex: offset + i, afterIndex: offset + j, removed: [], added: [] };
    current.added.push(after[j]);
    j++;
  }
  close();
  return hunks;
}

function joinReviewLines(lines: string[], original: string): string {
  if (lines.length === 0) return '';
  const newline = original.includes('\r\n') ? '\r\n' : '\n';
  const body = lines.join(newline);
  return original.endsWith('\n') ? `${body}${newline}` : body;
}

/** Keep or discard a single edit. The other edits stay pending. */
export function applyClaudeHunk(
  before: string,
  after: string,
  hunkIndex: number,
  action: 'keep' | 'discard',
): { before: string; after: string } {
  const hunk = claudeEditHunks(before, after)[hunkIndex];
  if (!hunk) return { before, after };
  if (action === 'keep') {
    const lines = splitLines(before);
    const next = [
      ...lines.slice(0, hunk.beforeIndex),
      ...hunk.added,
      ...lines.slice(hunk.beforeIndex + hunk.removed.length),
    ];
    return { before: joinReviewLines(next, before), after };
  }
  const lines = splitLines(after);
  const next = [
    ...lines.slice(0, hunk.afterIndex),
    ...hunk.removed,
    ...lines.slice(hunk.afterIndex + hunk.added.length),
  ];
  return { before, after: joinReviewLines(next, after) };
}

/**
 * Where a 1-based editor line sits after one Keep or Discard.
 * Keep leaves the file text in place. Discard puts the old lines back, so a
 * line below that edit moves by the difference in length.
 */
export function claudeScrollLineAfterHunk(
  line: number,
  hunk: ClaudeEditHunk,
  action: 'keep' | 'discard',
): number {
  const current = Math.max(1, line);
  if (action === 'keep') return current;
  const start = hunk.afterIndex + 1;
  const addedEnd = start + hunk.added.length;
  if (current < start) return current;
  if (current >= addedEnd) return current + hunk.removed.length - hunk.added.length;
  return start;
}

/** Claude Code's project folder is the working directory with every other character turned into a dash. */
export function claudeProjectSlug(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, '-');
}

/** True when a `~/.claude/projects` folder belongs to this working directory. */
export function claudeProjectDirMatches(dirName: string, slug: string, ignoreCase: boolean): boolean {
  const left = ignoreCase ? dirName.toLowerCase() : dirName;
  const right = ignoreCase ? slug.toLowerCase() : slug;
  if (right.length <= 200) return left === right;
  return left.startsWith(right.slice(0, 200));
}

const CLAUDE_SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function claudeSessionId(value: string): string | null {
  return CLAUDE_SESSION_ID.test(value) ? value : null;
}

export interface ClaudeSessionInfo {
  id: string;
  summary: string;
  lastModified: number;
}

/** First real user prompt in a session transcript. Command wrappers and meta lines are skipped. */
export function claudeSessionSummary(jsonl: string): string {
  for (const line of jsonl.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    let record: Record<string, unknown>;
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (!parsed || typeof parsed !== 'object') continue;
      record = parsed as Record<string, unknown>;
    } catch {
      continue;
    }
    if (record.type !== 'user' || record.isMeta === true || record.isSidechain === true) continue;
    const message = record.message;
    const content = message && typeof message === 'object' ? (message as { content?: unknown }).content : null;
    let text = '';
    if (typeof content === 'string') text = content;
    else if (Array.isArray(content)) {
      const parts = content.filter((item) => item && typeof item === 'object' && (item as { type?: unknown }).type === 'text');
      const last = parts[parts.length - 1] as { text?: unknown } | undefined;
      text = typeof last?.text === 'string' ? last.text : '';
    }
    const flat = text.replace(/\s+/g, ' ').trim();
    if (!flat || flat.startsWith('<')) continue;
    return flat.length > 72 ? `${flat.slice(0, 72)}…` : flat;
  }
  return 'Claude session';
}

/** Newest sessions first. Names that are not a session id are ignored. */
export function collectClaudeSessions(files: { name: string; mtimeMs: number; jsonl: string }[]): ClaudeSessionInfo[] {
  const sessions: ClaudeSessionInfo[] = [];
  for (const file of files) {
    if (!file.name.toLowerCase().endsWith('.jsonl')) continue;
    const id = claudeSessionId(file.name.slice(0, -'.jsonl'.length));
    if (!id) continue;
    sessions.push({ id, summary: claudeSessionSummary(file.jsonl), lastModified: file.mtimeMs });
  }
  sessions.sort((a, b) => b.lastModified - a.lastModified);
  const seen = new Set<string>();
  const unique: ClaudeSessionInfo[] = [];
  for (const session of sessions) {
    const key = session.id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(session);
  }
  return unique.slice(0, 12);
}

/** Drop saved reviews that are not a real before/after pair. */
export function validPendingReviews(value: unknown): ClaudeFileReview[] {
  if (!Array.isArray(value)) return [];
  const reviews: ClaudeFileReview[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (typeof record.path !== 'string' || !record.path.trim()) continue;
    if (typeof record.before !== 'string' || typeof record.after !== 'string') continue;
    if (record.before.length > CLAUDE_REVIEW_MAX_CHARS || record.after.length > CLAUDE_REVIEW_MAX_CHARS) continue;
    if (!claudeReviewNeeded(record.before, record.after)) continue;
    reviews.push({
      path: record.path,
      before: record.before,
      after: record.after,
      existed: record.existed !== false,
    });
  }
  return reviews;
}

/** A saved review still applies only while the file on disk is Claude's edited copy. */
export function pendingReviewMatchesDisk(after: string, disk: string | null): boolean {
  return disk !== null && disk === after;
}

/** A file-tree row shows Claude's mark beside any git coloring until the edit is accepted. */
export function claudeTreeMark(
  nodePath: string,
  isDirectory: boolean,
  changed: string[],
  ignoreCase: boolean,
): boolean {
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
