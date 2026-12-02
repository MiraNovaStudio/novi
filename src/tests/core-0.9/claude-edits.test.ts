/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import {
  parseClaudeStream,
  claudeTreeMark,
  changedLineRanges,
  chooseClaudeBefore,
  editsFromStreamLine,
  noteClaudeStreamLine,
  reviewFromSnapshot,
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

  it('marks the version line Claude changed and keeps the buttons under it', () => {
    const before = '{\n  "version": "0.3.1",\n}\n';
    const after = '{\n  "version": "0.3.2",\n}\n';
    expect(changedLineRanges(before, after)).toEqual({
      ranges: [{ start: 2, end: 2 }],
      buttonAfterLine: 2,
    });
  });

  it('marks each separated edit and a deletion that removed a line', () => {
    expect(changedLineRanges('a\nb\nc\nd\ne\n', 'a\nB\nc\nD\ne\n').ranges).toEqual([
      { start: 2, end: 2 },
      { start: 4, end: 4 },
    ]);
    expect(changedLineRanges('a\nb\nc\n', 'a\nc\n')).toEqual({ ranges: [], buttonAfterLine: 1 });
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

  it('marks a changed file only when git is not already coloring it', () => {
    expect(claudeTreeMark('/notes/todo.txt', false, ['/notes/todo.txt'], false, false)).toBe(true);
    expect(claudeTreeMark('/notes/todo.txt', false, ['/notes/todo.txt'], true, false)).toBe(false);
    expect(claudeTreeMark('/notes', true, ['/notes/todo.txt'], false, false)).toBe(true);
    expect(claudeTreeMark('/notes/other.txt', false, ['/notes/todo.txt'], false, false)).toBe(false);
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

  it('shows a mark on a file outside git coloring and skips one git already marks', async () => {
    fileTree = new FileTree({ initialPath: root, driveFileWatcher: false, showGitToggle: false });
    fileTree.mount(container);
    await new Promise((resolve) => setTimeout(resolve, 0));
    fileTree.noteClaudeChanges([`${root}/todo.txt`, `${root}/tracked.txt`]);
    expect(container.querySelector('[data-claude-change]')).not.toBeNull();

    const gitStatus: GitStatus = {
      isRepo: true,
      branch: 'main',
      ahead: 0,
      behind: 0,
      files: [{ path: 'tracked.txt', status: 'modified', staged: false }],
    };
    appState.gitStatus = gitStatus;
    fileTree.noteClaudeChanges([`${root}/tracked.txt`]);
    const rows = Array.from(container.querySelectorAll('[data-filetree-node]'));
    const tracked = rows.find((row) => row.textContent?.includes('tracked.txt'));
    const todo = rows.find((row) => row.textContent?.includes('todo.txt'));
    expect(tracked?.querySelector('[data-claude-change]')).toBeNull();
    expect(todo?.querySelector('[data-claude-change]')).not.toBeNull();
  });
});
