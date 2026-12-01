/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

jest.mock('fs', () => ({ existsSync: jest.fn(() => true), statSync: jest.fn(() => ({ isFile: () => false })) }));
jest.mock('fs/promises', () => ({
  mkdir: jest.fn().mockResolvedValue(undefined),
  appendFile: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('worker_threads', () => ({ Worker: jest.fn() }));
jest.mock('isomorphic-git/http/node', () => ({}));

const mockGit = {
  findRoot: jest.fn(async ({ filepath }: { filepath: string }) => filepath),
  currentBranch: jest.fn(),
  getConfig: jest.fn(),
};

jest.mock('isomorphic-git', () => ({ __esModule: true, default: mockGit }));

const mockSsh = {
  isSshRemoteUrl: jest.fn(() => false),
  resolveGitBinary: jest.fn((): string | null => '/usr/bin/git'),
  gitBinaryNearShell: jest.fn((): string | null => null),
  resolveGitSshCommand: jest.fn(),
  sshHostFromRemoteUrl: jest.fn(),
  runGit: jest.fn(),
  formatSshGitError: jest.fn(),
};

jest.mock('../../main/settings', () => ({ getSetting: jest.fn(() => '') }));
jest.mock('../../main/services/git-ssh', () => mockSsh);

import { GIT_STATUS_ARGS } from '../../main/services/git-cli';
import { gitService } from '../../main/services/git-service';

function gitOk(stdout: string) {
  return { code: 0, stdout, stderr: '', timedOut: false };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSsh.resolveGitBinary.mockReturnValue('/usr/bin/git');
  mockSsh.runGit.mockImplementation(async ({ args }: { args: string[] }) => {
    if (args.includes('-r')) {
      return gitOk('origin/HEAD\norigin/main\norigin/develop\norigin/only-remote\n');
    }
    if (args.includes('--format=%(refname:short)')) {
      return gitOk('main\ndevelop\nfeature/auth-flow\n');
    }
    if (args.includes('--show-current')) return gitOk('develop\n');
    if (args.includes('symbolic-ref')) return gitOk('refs/remotes/origin/main\n');
    if (args[0] === 'switch') return gitOk('');
    return { code: 1, stdout: '', stderr: 'unexpected', timedOut: false };
  });
});

describe('GitService.listBranches', () => {
  it('returns local branches, the current name, and origin HEAD as default', async () => {
    await expect(gitService.listBranches('/repo')).resolves.toEqual({
      current: 'develop',
      defaultBranch: 'main',
      branches: ['main', 'develop', 'feature/auth-flow'],
      remotes: ['origin/main', 'origin/develop', 'origin/only-remote'],
    });
  });
});

describe('GitService.checkoutBranch', () => {
  it('switches with git switch', async () => {
    await expect(gitService.checkoutBranch('/repo', 'main')).resolves.toEqual({ success: true });
    expect(mockSsh.runGit).toHaveBeenCalledWith(expect.objectContaining({
      dir: '/repo',
      args: ['switch', '--', 'main'],
    }));
  });

  it('rejects an invalid name without calling git', async () => {
    await expect(gitService.checkoutBranch('/repo', 'has space')).resolves.toEqual({
      success: false,
      error: 'Invalid branch name',
    });
    expect(mockSsh.runGit).not.toHaveBeenCalled();
  });

  it('creates a local tracking branch for a remote that has no local counterpart', async () => {
    await expect(gitService.checkoutBranch('/repo', 'origin/only-remote')).resolves.toEqual({ success: true });
    expect(mockSsh.runGit).toHaveBeenCalledWith(expect.objectContaining({
      args: ['switch', '-c', 'only-remote', '--track', 'origin/only-remote'],
    }));
  });

  it('checks out the local branch when the remote short name already exists', async () => {
    await expect(gitService.checkoutBranch('/repo', 'origin/main')).resolves.toEqual({ success: true });
    expect(mockSsh.runGit).toHaveBeenCalledWith(expect.objectContaining({
      args: ['switch', '--', 'main'],
    }));
    expect(mockSsh.runGit).not.toHaveBeenCalledWith(expect.objectContaining({
      args: ['switch', '-c', 'main', '--track', 'origin/main'],
    }));
  });
});

describe('GitService.createBranch', () => {
  it('creates and checks out with git switch -c', async () => {
    await expect(gitService.createBranch('/repo', 'feature/new-ui')).resolves.toEqual({ success: true });
    expect(mockSsh.runGit).toHaveBeenCalledWith(expect.objectContaining({
      args: ['switch', '-c', 'feature/new-ui'],
    }));
  });
});

describe('GitService.getStatus', () => {
  it('parses porcelain from git.exe instead of walking the tree in a worker', async () => {
    mockSsh.runGit.mockResolvedValue(gitOk('## main...origin/main [ahead 1]\n M src/main.ts\n'));
    await expect(gitService.getStatus('/repo')).resolves.toEqual({
      isRepo: true,
      branch: 'main',
      files: [{ path: 'src/main.ts', status: 'modified', staged: false }],
      ahead: 1,
      behind: 0,
    });
    expect(mockSsh.runGit).toHaveBeenCalledWith(expect.objectContaining({
      dir: '/repo',
      args: GIT_STATUS_ARGS,
    }));
  });
});
