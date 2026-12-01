/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

jest.mock('fs', () => ({ existsSync: jest.fn(() => true) }));
jest.mock('fs/promises', () => ({
  mkdir: jest.fn().mockResolvedValue(undefined),
  appendFile: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('worker_threads', () => ({ Worker: jest.fn() }));
jest.mock('isomorphic-git/http/node', () => ({}));

const mockGit = {
  findRoot: jest.fn(async ({ filepath }: { filepath: string }) => filepath),
  currentBranch: jest.fn(async () => 'main'),
  getConfig: jest.fn(),
  push: jest.fn(),
  pull: jest.fn(),
  fetch: jest.fn(),
};

jest.mock('isomorphic-git', () => ({ __esModule: true, default: mockGit }));

const mockSsh = {
  isSshRemoteUrl: jest.fn((url: string) => url.startsWith('git@') || url.startsWith('ssh://')),
  resolveGitBinary: jest.fn((): string | null => '/usr/bin/git'),
  gitBinaryNearShell: jest.fn((): string | null => null),
  resolveGitSshCommand: jest.fn((): string | undefined => undefined),
  sshHostFromRemoteUrl: jest.fn(() => 'gitlab.example'),
  runGit: jest.fn(),
  formatSshGitError: jest.fn((_result: unknown, operation: string) => `${operation} failed`),
};

jest.mock('../../main/settings', () => ({
  getSetting: jest.fn(() => ''),
}));

const mockGetGitSshPassword = jest.fn((): string | null => null);

jest.mock('../../main/services/git-ssh-secret', () => ({
  cacheGitSshPassword: jest.fn(),
  getGitSshPassword: () => mockGetGitSshPassword(),
  rejectGitSshPassword: jest.fn(),
  createSilentPassphraseRequester: () => async () => mockGetGitSshPassword(),
  createPassphraseRequester: (askUser: (prompt: string) => Promise<string | null>) => askUser,
}));

jest.mock('../../main/services/git-ssh', () => mockSsh);

import { gitService } from '../../main/services/git-service';

function remote(url: string): void {
  mockGit.getConfig.mockImplementation(async ({ path }: { path: string }) => {
    if (path === 'branch.main.remote') return 'origin';
    if (path === 'remote.origin.url') return url;
    if (path === 'user.name') return 'Tester';
    if (path === 'user.email') return 'tester@example.com';
    return undefined;
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGetGitSshPassword.mockReturnValue(null);
  mockSsh.resolveGitBinary.mockReturnValue('/usr/bin/git');
  mockSsh.runGit.mockResolvedValue({ code: 0, stdout: '', stderr: '', timedOut: false });
});

describe('GitService SSH remotes', () => {
  it('pushes an ssh remote with system git and the current branch', async () => {
    remote('git@gitlab.example:team/app.git');

    const result = await gitService.push('/repo');

    expect(result).toEqual({ success: true });
    expect(mockGit.push).not.toHaveBeenCalled();
    expect(mockSsh.runGit).toHaveBeenCalledWith(expect.objectContaining({
      dir: '/repo',
      args: ['push', 'origin', 'main'],
      gitBinary: '/usr/bin/git',
      sshCommand: undefined,
    }));
  });

  it('passes the settings key when config does not override it', async () => {
    remote('git@gitlab.example:team/app.git');
    mockSsh.resolveGitSshCommand.mockReturnValue('ssh -i /home/dev/.ssh/id_ed25519 -o IdentitiesOnly=yes');

    await gitService.push('/repo');

    expect(mockSsh.runGit).toHaveBeenCalledWith(expect.objectContaining({
      args: ['push', 'origin', 'main'],
      sshCommand: 'ssh -i /home/dev/.ssh/id_ed25519 -o IdentitiesOnly=yes',
    }));
  });

  it('pulls an ssh remote with system git', async () => {
    remote('ssh://git@example.com/team/app.git');
    mockSsh.runGit.mockResolvedValue({
      code: 0,
      stdout: 'Already up to date.\n',
      stderr: '',
      timedOut: false,
    });

    const result = await gitService.pull('/repo');

    expect(mockGit.pull).not.toHaveBeenCalled();
    expect(mockSsh.runGit).toHaveBeenCalledWith(expect.objectContaining({
      args: ['fetch', '--prune', 'origin'],
    }));
    expect(mockSsh.runGit).toHaveBeenCalledWith(expect.objectContaining({
      args: ['merge', '--no-edit', 'origin/main'],
    }));
    expect(result).toEqual({
      success: true,
      messages: ['Already up to date.'],
      message: 'Already up to date.',
    });
  });

  it('fetches an ssh remote so ahead/behind can update', async () => {
    remote('git@github.com:example/repo.git');

    await gitService.fetch('/repo');

    expect(mockSsh.runGit).toHaveBeenCalledWith(expect.objectContaining({
      dir: '/repo',
      args: ['fetch', '--prune', 'origin'],
      requestPassphrase: undefined,
    }));
  });

  it('reuses a stored passphrase on fetch and never asks the user', async () => {
    remote('git@github.com:example/repo.git');
    mockGetGitSshPassword.mockReturnValue('session-secret');
    mockSsh.runGit.mockImplementation(async ({ requestPassphrase }: { requestPassphrase?: (prompt: string) => Promise<string | null> }) => {
      expect(requestPassphrase).toEqual(expect.any(Function));
      await expect(requestPassphrase!('Enter passphrase for key:')).resolves.toBe('session-secret');
      return { code: 0, stdout: '', stderr: '', timedOut: false };
    });

    await gitService.fetch('/repo');
  });

  it('keeps https remotes on isomorphic-git', async () => {
    remote('https://github.com/example/repo.git');
    mockGit.push.mockResolvedValue(undefined);
    mockGit.fetch.mockResolvedValue(undefined);

    await gitService.push('/repo');

    expect(mockSsh.runGit).not.toHaveBeenCalled();
    expect(mockGit.push).toHaveBeenCalled();
  });

  it('reports a missing git install instead of the ssh transport error', async () => {
    remote('git@github.com:example/repo.git');
    mockSsh.resolveGitBinary.mockReturnValue(null);

    const result = await gitService.push('/repo');

    expect(result.success).toBe(false);
    expect(result.error).toContain('Install Git');
    expect(result.error).not.toContain('unrecognized transport');
    expect(mockGit.push).not.toHaveBeenCalled();
  });

  it('returns the ssh failure from system git', async () => {
    remote('git@github.com:example/repo.git');
    mockSsh.runGit.mockResolvedValue({ code: 128, stdout: '', stderr: 'Permission denied (publickey).', timedOut: false });
    mockSsh.formatSshGitError.mockReturnValue('Permission denied (publickey). Use ssh-add.');

    const result = await gitService.push('/repo');

    expect(result).toEqual({ success: false, error: 'Permission denied (publickey). Use ssh-add.' });
  });
});
