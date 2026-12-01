/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { GIT_STATUS_ARGS, parseGitStatusPorcelain } from '../../main/services/git-cli';

describe('GIT_STATUS_ARGS', () => {
  it('asks git not to lock or rewrite the index', () => {
    expect(GIT_STATUS_ARGS[0]).toBe('--no-optional-locks');
    expect(GIT_STATUS_ARGS).toContain('status');
  });
});

describe('parseGitStatusPorcelain', () => {
  it('parses a clean branch that is ahead of origin', () => {
    const status = parseGitStatusPorcelain('## main...origin/main [ahead 1]\n');
    expect(status).toEqual({
      isRepo: true,
      branch: 'main',
      files: [],
      ahead: 1,
      behind: 0,
    });
  });

  it('parses staged, unstaged, and untracked files', () => {
    const status = parseGitStatusPorcelain([
      '## main',
      'M  staged.ts',
      ' M unstaged.ts',
      'MM both.ts',
      '?? new.ts',
      'D  gone.ts',
    ].join('\n'));
    expect(status.files).toEqual([
      { path: 'staged.ts', status: 'modified', staged: true },
      { path: 'unstaged.ts', status: 'modified', staged: false },
      { path: 'both.ts', status: 'modified', staged: true },
      { path: 'both.ts', status: 'modified', staged: false },
      { path: 'new.ts', status: 'untracked', staged: false },
      { path: 'gone.ts', status: 'deleted', staged: true },
    ]);
  });

  it('still reports a repository when there are no file lines', () => {
    const status = parseGitStatusPorcelain('## main...origin/main\n');
    expect(status.isRepo).toBe(true);
    expect(status.files).toEqual([]);
  });
});
