/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import {
  parseClaudeStream,
  claudePromptArgs,
  claudeResumeFailed,
  sessionIdFromStream,
  claudeTreeMark,
  changedLineRanges,
  claudeReviewZones,
  claudeEditHunks,
  applyClaudeHunk,
  claudeScrollLineAfterHunk,
  chooseClaudeBefore,
  editsFromStreamLine,
  noteClaudeStreamLine,
  reviewFromSnapshot,
  claudeProjectSlug,
  claudeProjectDirMatches,
  claudeSessionSummary,
  collectClaudeSessions,
  validPendingReviews,
  pendingReviewMatchesDisk,
  type ClaudeReviewBuild,
} from '../../core/claude-edits';
import { claudeReviewBar } from '../../renderer/components/MonacoEditor';
import { growWindowRight, shrinkWindowRight } from '../../core/window-grow';
import { FileTree } from '../../renderer/components/FileTree';
import { appState } from '../../renderer/core/app-state';
import type { DirectoryEntry, GitStatus } from '../../types/global';

describe('claude edits', () => {
  it('reads edited file paths and the reply from stream-json', () => {
    const stdout = [
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'notes/todo.txt' } }] },
      }),
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'ls' } }] },
      }),
      JSON.stringify({ type: 'result', result: 'Updated the notes.' }),
    ].join('\n');
    expect(parseClaudeStream(stdout)).toEqual({
      text: 'Updated the notes.',
      files: ['notes/todo.txt'],
    });
  });

  it('resumes the same Claude Code session on the next prompt', () => {
    expect(claudePromptArgs('add a line', null)).not.toContain('--resume');
    expect(claudePromptArgs('undo that', 'sess-1')).toEqual([
      '-p', 'undo that', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits', '--resume', 'sess-1',
    ]);
    const stdout = [
      JSON.stringify({ type: 'system', subtype: 'init', session_id: 'sess-1' }),
      JSON.stringify({ type: 'result', result: 'Added the lines.', session_id: 'sess-1' }),
    ].join('\n');
    expect(sessionIdFromStream(stdout)).toBe('sess-1');
    expect(claudeResumeFailed('No conversation found with session ID sess-1')).toBe(true);
    expect(claudeResumeFailed('Added the lines.')).toBe(false);
  });

  it('lists saved Claude sessions for a folder and keeps an edit only while the file still matches', () => {
    expect(claudeProjectSlug('C:\\Users\\Aeonath\\work\\novi')).toBe('C--Users-Aeonath-work-novi');
    expect(claudeProjectDirMatches('c--Users-Aeonath-work-novi', 'C--Users-Aeonath-work-novi', true)).toBe(true);
    expect(claudeProjectDirMatches('C--Users-Aeonath-work-other', 'C--Users-Aeonath-work-novi', true)).toBe(false);
    const transcript = [
      JSON.stringify({ type: 'user', isMeta: true, message: { content: '<local-command-caveat>ignore' } }),
      JSON.stringify({ type: 'user', message: { content: '<command-name>/login</command-name>' } }),
      JSON.stringify({ type: 'user', message: { content: 'add a test section' } }),
    ].join('\n');
    expect(claudeSessionSummary(transcript)).toBe('add a test section');
    expect(claudeSessionSummary(JSON.stringify({ type: 'user', message: { content: 'x'.repeat(80) } }))).toBe(`${'x'.repeat(72)}…`);
    const older = '11111111-1111-4111-8111-111111111111';
    const newer = '22222222-2222-4222-8222-222222222222';
    expect(collectClaudeSessions([
      { name: `${older}.jsonl`, mtimeMs: 10, jsonl: JSON.stringify({ type: 'user', message: { content: 'first' } }) },
      { name: 'notes.jsonl', mtimeMs: 50, jsonl: '' },
      { name: `${newer}.jsonl`, mtimeMs: 20, jsonl: JSON.stringify({ type: 'user', message: { content: 'second' } }) },
      { name: `${newer}.jsonl`, mtimeMs: 5, jsonl: JSON.stringify({ type: 'user', message: { content: 'duplicate' } }) },
    ])).toEqual([
      { id: newer, summary: 'second', lastModified: 20 },
      { id: older, summary: 'first', lastModified: 10 },
    ]);
    expect(validPendingReviews([
      { path: 'a.js', before: 'a\n', after: 'b\n', existed: false },
      { path: 'same.js', before: 'a\n', after: 'a\n', existed: true },
      { path: '', before: 'a\n', after: 'b\n', existed: true },
    ])).toEqual([{ path: 'a.js', before: 'a\n', after: 'b\n', existed: false }]);
    expect(pendingReviewMatchesDisk('b\n', 'b\n')).toBe(true);
    expect(pendingReviewMatchesDisk('b\n', 'changed\n')).toBe(false);
    expect(pendingReviewMatchesDisk('b\n', null)).toBe(false);
  });

  it('marks the version line Claude changed and keeps the buttons under it', () => {
    const before = '{\n  "version": "0.3.1",\n}\n';
    const after = '{\n  "version": "0.3.2",\n}\n';
    expect(changedLineRanges(before, after)).toEqual({
      ranges: [{ start: 2, end: 2 }],
      removed: [{ afterLine: 1, lines: ['  "version": "0.3.1",'] }],
      buttonAfterLine: 2,
    });
  });

  it('marks each separated edit and a deletion that removed a line', () => {
    expect(changedLineRanges('a\nb\nc\nd\ne\n', 'a\nB\nc\nD\ne\n').ranges).toEqual([
      { start: 2, end: 2 },
      { start: 4, end: 4 },
    ]);
    expect(changedLineRanges('a\nb\nc\n', 'a\nc\n')).toEqual({
      ranges: [],
      removed: [{ afterLine: 1, lines: ['b'] }],
      buttonAfterLine: 1,
    });
  });

  it('keeps one button row under the lines Claude removed', () => {
    const review = changedLineRanges('# intro\n## Test\nline one\nline two\n# next\n', '# intro\n# next\n');
    expect(review.removed).toEqual([{ afterLine: 1, lines: ['## Test', 'line one', 'line two'] }]);
    expect(claudeReviewZones(review, 2)).toEqual([
      { afterLine: 1, lines: ['## Test', 'line one', 'line two'], buttons: true },
    ]);
    const edited = changedLineRanges('{\n  "version": "0.3.1",\n}\n', '{\n  "version": "0.3.2",\n}\n');
    expect(claudeReviewZones(edited, 3)).toEqual([
      { afterLine: 1, lines: ['  "version": "0.3.1",'], buttons: true },
    ]);
    expect(claudeReviewZones(changedLineRanges('a\nc\n', 'a\nb\nc\nd\n'), 4)).toEqual([
      { afterLine: 2, lines: [], buttons: true },
      { afterLine: 4, lines: [], buttons: true },
    ]);
    const replaced = changedLineRanges('a\nb\nc\nd\ne\n', 'a\nB\nc\nD\ne\n');
    expect(claudeReviewZones(replaced, 5).filter((zone) => zone.buttons)).toHaveLength(2);
    expect(claudeEditHunks('a\nb\nc\nd\ne\n', 'a\nB\nc\nD\ne\n')).toHaveLength(2);
    expect(claudeEditHunks('a\nc\n', 'a\nb\nc\nd\n')).toHaveLength(2);
  });

  it('keeps or discards one edit and leaves the others', () => {
    const before = 'a\nb\nc\nd\ne\n';
    const after = 'a\nB\nc\nD\ne\n';
    expect(applyClaudeHunk(before, after, 0, 'discard')).toEqual({ before, after: 'a\nb\nc\nD\ne\n' });
    expect(applyClaudeHunk(before, after, 1, 'keep')).toEqual({ before: 'a\nb\nc\nD\ne\n', after });
    expect(applyClaudeHunk('a\nc\n', 'a\nb\nc\nd\n', 0, 'keep')).toEqual({ before: 'a\nb\nc\n', after: 'a\nb\nc\nd\n' });
    expect(applyClaudeHunk('a\nc\n', 'a\nb\nc\nd\n', 1, 'discard')).toEqual({ before: 'a\nc\n', after: 'a\nb\nc\n' });
    expect(applyClaudeHunk('a\nb\nc\n', 'a\nc\n', 0, 'discard')).toEqual({ before: 'a\nb\nc\n', after: 'a\nb\nc\n' });
    expect(applyClaudeHunk('a\nb\nc\n', 'a\nc\n', 0, 'keep')).toEqual({ before: 'a\nc\n', after: 'a\nc\n' });
  });

  it('keeps the same editor line when one edit is kept or discarded', () => {
    const hunks = claudeEditHunks('a\nb\nc\nd\ne\n', 'a\nB\nc\nD\ne\n');
    expect(claudeScrollLineAfterHunk(5, hunks[0], 'keep')).toBe(5);
    expect(claudeScrollLineAfterHunk(5, hunks[0], 'discard')).toBe(5);
    expect(claudeScrollLineAfterHunk(2, hunks[0], 'discard')).toBe(2);
    const added = claudeEditHunks('a\nc\n', 'a\nb\nc\nd\n');
    expect(claudeScrollLineAfterHunk(4, added[0], 'discard')).toBe(3);
    expect(claudeScrollLineAfterHunk(2, added[0], 'discard')).toBe(2);
    const removed = claudeEditHunks('a\nb\nc\n', 'a\nc\n')[0];
    expect(claudeScrollLineAfterHunk(2, removed, 'discard')).toBe(3);
    expect(claudeScrollLineAfterHunk(1, removed, 'discard')).toBe(1);
  });

  it('reads the old text from the edit, even when the file was already overwritten', () => {
    const line = JSON.stringify({
      type: 'assistant',
      message: {
        content: [{
          type: 'tool_use',
          name: 'Edit',
          input: { file_path: 'package.json', old_string: '"version": "0.3.1"', new_string: '"version": "0.3.2"' },
        }],
      },
    });
    expect(editsFromStreamLine(line)[0].hunks[0].newText).toBe('"version": "0.3.2"');
    const builds = new Map<string, ClaudeReviewBuild>();
    let reads = 0;
    noteClaudeStreamLine(
      line,
      (file) => `/work/${file}`,
      (absPath) => absPath,
      builds,
      () => {
        reads += 1;
        return { text: '{\n  "version": "0.3.2"\n}\n', existed: true, binary: false };
      },
    );
    noteClaudeStreamLine(line, (file) => `/work/${file}`, (absPath) => absPath, builds, () => {
      reads += 1;
      return { text: 'should-not-be-read', existed: true, binary: false };
    });
    expect(reads).toBe(1);
    const review = reviewFromSnapshot(builds.get('/work/package.json') as ClaudeReviewBuild, '{\n  "version": "0.3.2"\n}\n');
    expect(review?.before).toContain('"version": "0.3.1"');
    expect(review?.existed).toBe(true);
  });

  it('prefers the open editor buffer when it still has the text from before the write', () => {
    const after = 'version 0.3.2';
    expect(chooseClaudeBefore(after, after, 'version 0.3.1')).toBe('version 0.3.1');
    expect(chooseClaudeBefore(after, 'version 0.3.0', after)).toBe('version 0.3.0');
  });

  it('offers Keep and Discard for a reviewed edit', () => {
    let choice = '';
    const bar = claudeReviewBar(() => { choice = 'keep'; }, () => { choice = 'discard'; });
    expect(bar.textContent).toContain('Keep');
    expect(bar.textContent).toContain('Discard');
    (bar.querySelector('.claude-edit-dismiss') as HTMLButtonElement).click();
    expect(choice).toBe('discard');
  });

  it('marks a changed file even when git is already coloring it', () => {
    expect(claudeTreeMark('/notes/todo.txt', false, ['/notes/todo.txt'], false)).toBe(true);
    expect(claudeTreeMark('/notes', true, ['/notes/todo.txt'], false)).toBe(true);
    expect(claudeTreeMark('/notes/other.txt', false, ['/notes/todo.txt'], false)).toBe(false);
  });

  it('grows a window to the right and leaves a fullscreen window alone', () => {
    const bounds = { x: 100, y: 50, width: 800, height: 600 };
    const work = { x: 0, y: 0, width: 1600, height: 900 };
    expect(growWindowRight(bounds, 340, work, false)).toEqual({
      bounds: { x: 100, y: 50, width: 1140, height: 600 },
      grown: 340,
    });
    expect(growWindowRight(bounds, 340, work, true).grown).toBe(0);
    expect(shrinkWindowRight({ ...bounds, width: 1140 }, 340, 800).width).toBe(800);
  });
});

describe('FileTree Claude change mark', () => {
  const root = '/notes';
  let container: HTMLDivElement;
  let fileTree: FileTree;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    appState.gitStatus = null;
    (window as unknown as { api: { readDirectory: jest.Mock } }).api = {
      readDirectory: jest.fn(async (): Promise<DirectoryEntry[]> => [
        { name: 'todo.txt', path: `${root}/todo.txt`, type: 'file', isDirectory: false, size: 1 },
        { name: 'tracked.txt', path: `${root}/tracked.txt`, type: 'file', isDirectory: false, size: 1 },
      ]),
    };
  });

  afterEach(() => {
    fileTree?.destroy();
    container.remove();
    appState.gitStatus = null;
  });

  it('keeps Claude\'s mark beside a file git is already coloring, and drops it when the edit is accepted', async () => {
    fileTree = new FileTree({ initialPath: root, driveFileWatcher: false, showGitToggle: false });
    fileTree.mount(container);
    await new Promise((resolve) => setTimeout(resolve, 0));
    fileTree.noteClaudeChanges([`${root}/todo.txt`, `${root}/tracked.txt`]);

    const gitStatus: GitStatus = {
      isRepo: true,
      branch: 'main',
      ahead: 0,
      behind: 0,
      files: [{ path: 'tracked.txt', status: 'modified', staged: false }],
    };
    appState.gitStatus = gitStatus;
    fileTree.noteClaudeChanges([`${root}/tracked.txt`]);
    const rowFor = (name: string) => Array.from(container.querySelectorAll('[data-filetree-node]'))
      .find((row) => row.textContent?.includes(name));
    const tracked = rowFor('tracked.txt');
    const trackedName = Array.from(tracked?.querySelectorAll('span') ?? []).find((span) => span.textContent === 'tracked.txt');
    expect(trackedName?.style.color).toBe('rgb(226, 192, 141)');
    const trackedMark = tracked?.querySelector('[data-claude-change]') as HTMLElement | undefined;
    expect(trackedMark?.style.color).toBe('rgb(224, 123, 57)');
    expect(rowFor('todo.txt')?.querySelector('[data-claude-change]')).not.toBeNull();

    fileTree.clearClaudeChange(`${root}/tracked.txt`);
    expect(rowFor('tracked.txt')?.querySelector('[data-claude-change]')).toBeNull();
    expect(rowFor('todo.txt')?.querySelector('[data-claude-change]')).not.toBeNull();
  });
});
