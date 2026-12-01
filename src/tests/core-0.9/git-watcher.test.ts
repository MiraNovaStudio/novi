/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

jest.mock('fs/promises', () => ({
  mkdir: jest.fn().mockResolvedValue(undefined),
  appendFile: jest.fn().mockResolvedValue(undefined),
}));

const watchers: Array<{ on: jest.Mock; close: jest.Mock }> = [];

jest.mock('chokidar', () => ({
  watch: jest.fn(() => {
    const watcher = {
      on: jest.fn().mockReturnThis(),
      close: jest.fn().mockResolvedValue(undefined),
    };
    watchers.push(watcher);
    return watcher;
  }),
}));

import { watch } from 'chokidar';
import {
  GitWatcher,
  GIT_STATUS_POLL_MS,
  GIT_WATCH_DEBOUNCE_MS,
  shouldIgnoreGitWorktreePath,
} from '../../main/services/git-watcher';

describe('shouldIgnoreGitWorktreePath', () => {
  it('skips node_modules, .git, and editor swap files', () => {
    expect(shouldIgnoreGitWorktreePath('node_modules/left-pad/index.js')).toBe(true);
    expect(shouldIgnoreGitWorktreePath('.git/index')).toBe(true);
    expect(shouldIgnoreGitWorktreePath('deploy.sh.swp')).toBe(true);
    expect(shouldIgnoreGitWorktreePath('deploy.sh')).toBe(false);
    expect(shouldIgnoreGitWorktreePath('src/app.ts')).toBe(false);
  });
});

describe('GitWatcher', () => {
  let watcher: GitWatcher;

  beforeEach(() => {
    jest.useFakeTimers();
    watchers.length = 0;
    (watch as jest.Mock).mockClear();
    watcher = new GitWatcher();
  });

  afterEach(async () => {
    await watcher.unwatch();
    jest.useRealTimers();
  });

  it('polls for status while a repository is watched', async () => {
    const changes: Array<{ type: string }> = [];
    watcher.on('change', (event) => changes.push(event));

    await watcher.watch('/repo');
    expect(watch as jest.Mock).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(GIT_STATUS_POLL_MS - 1);
    expect(changes).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(changes).toEqual([{ type: 'poll', path: '/repo' }]);
  });

  it('emits a worktree change after the debounce window', async () => {
    const changes: Array<{ type: string; path: string }> = [];
    watcher.on('change', (event) => changes.push(event));
    await watcher.watch('/repo');

    const worktree = watchers[1];
    const changeHandler = worktree.on.mock.calls.find((call) => call[0] === 'change')?.[1] as (path: string) => void;
    changeHandler('/repo/deploy.sh');
    expect(changes).toEqual([]);
    jest.advanceTimersByTime(GIT_WATCH_DEBOUNCE_MS);
    expect(changes).toEqual([{ type: 'worktree', path: 'deploy.sh' }]);
  });

  it('does not emit for ignored worktree paths', async () => {
    const changes: Array<{ type: string }> = [];
    watcher.on('change', (event) => changes.push(event));
    await watcher.watch('/repo');

    const worktree = watchers[1];
    const changeHandler = worktree.on.mock.calls.find((call) => call[0] === 'change')?.[1] as (path: string) => void;
    changeHandler('/repo/node_modules/pkg/index.js');
    jest.advanceTimersByTime(GIT_WATCH_DEBOUNCE_MS);
    expect(changes).toEqual([]);
  });

  it('does not start another poll while one is still in flight', async () => {
    const changes: Array<{ type: string }> = [];
    watcher.on('change', (event) => changes.push(event));
    await watcher.watch('/repo');

    jest.advanceTimersByTime(GIT_STATUS_POLL_MS);
    expect(changes).toEqual([{ type: 'poll', path: '/repo' }]);

    jest.advanceTimersByTime(GIT_STATUS_POLL_MS * 3);
    expect(changes).toEqual([{ type: 'poll', path: '/repo' }]);

    watcher.endPoll();
    jest.advanceTimersByTime(GIT_STATUS_POLL_MS);
    expect(changes).toEqual([
      { type: 'poll', path: '/repo' },
      { type: 'poll', path: '/repo' },
    ]);
  });

  it('stops polling after unwatch', async () => {
    const changes: Array<{ type: string }> = [];
    watcher.on('change', (event) => changes.push(event));
    await watcher.watch('/repo');
    await watcher.unwatch();
    jest.advanceTimersByTime(GIT_STATUS_POLL_MS * 3);
    expect(changes).toEqual([]);
  });
});
