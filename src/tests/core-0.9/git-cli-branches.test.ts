/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import {
  GIT_BRANCH_LIST_ARGS,
  filterGitBranches,
  gitCommandError,
  isValidGitBranchName,
  parseDefaultBranch,
  parseGitBranchList,
  parseGitRemoteBranchList,
  parseRemoteTrackingRef,
} from '../../main/services/git-cli';

describe('parseGitBranchList', () => {
  it('returns unique local branch names', () => {
    expect(parseGitBranchList('main\ndevelop\nfeature/auth-flow\nmain\n')).toEqual([
      'main',
      'develop',
      'feature/auth-flow',
    ]);
  });

  it('strips a current-branch asterisk from plain git branch output', () => {
    expect(parseGitBranchList('* main\n  develop\n')).toEqual(['main', 'develop']);
  });
});

describe('parseGitRemoteBranchList', () => {
  it('keeps origin/name refs and drops HEAD', () => {
    expect(parseGitRemoteBranchList('origin/HEAD\norigin/main\norigin/feature/auth-flow\n')).toEqual([
      'origin/main',
      'origin/feature/auth-flow',
    ]);
  });

  it('strips symbolic HEAD arrows', () => {
    expect(parseGitRemoteBranchList('origin/HEAD -> origin/main\norigin/develop\n')).toEqual([
      'origin/develop',
    ]);
  });

  it('drops a bare remote name because it is not a branch', () => {
    expect(parseGitRemoteBranchList('origin\norigin/main\norigin/dev-core\n')).toEqual([
      'origin/main',
      'origin/dev-core',
    ]);
  });
});

describe('parseRemoteTrackingRef', () => {
  it('splits the remote from the rest of the ref', () => {
    expect(parseRemoteTrackingRef('origin/main')).toEqual({ remote: 'origin', branch: 'main' });
    expect(parseRemoteTrackingRef('origin/feature/auth-flow')).toEqual({ remote: 'origin', branch: 'feature/auth-flow' });
  });
});

describe('parseDefaultBranch', () => {
  it('strips origin symbolic-ref prefixes', () => {
    expect(parseDefaultBranch('refs/remotes/origin/main\n')).toBe('main');
    expect(parseDefaultBranch('origin/master')).toBe('master');
  });
});

describe('filterGitBranches', () => {
  it('filters by case-insensitive substring', () => {
    expect(filterGitBranches(['main', 'feature/auth-flow', 'fix/ci'], 'AUTH')).toEqual(['feature/auth-flow']);
  });
});

describe('isValidGitBranchName', () => {
  it('accepts ordinary names and rejects unsafe ones', () => {
    expect(isValidGitBranchName('feature/auth-flow')).toBe(true);
    expect(isValidGitBranchName('some_really_really_long_branch_name_2.0')).toBe(true);
    expect(isValidGitBranchName('HEAD')).toBe(false);
    expect(isValidGitBranchName('-bad')).toBe(false);
    expect(isValidGitBranchName('has space')).toBe(false);
  });
});

describe('gitCommandError', () => {
  it('prefers the commit-or-stash line from a dirty checkout', () => {
    expect(gitCommandError(
      'error: Your local changes to the following files would be overwritten by checkout:\n    a.ts\nPlease commit your changes or stash them before you switch branches.\nAborting\n',
      '',
      'failed',
    )).toBe('Please commit your changes or stash them before you switch branches.');
  });
});

describe('GIT_BRANCH_LIST_ARGS', () => {
  it('lists branches without locking the index', () => {
    expect(GIT_BRANCH_LIST_ARGS[0]).toBe('--no-optional-locks');
    expect(GIT_BRANCH_LIST_ARGS).toContain('branch');
  });
});
