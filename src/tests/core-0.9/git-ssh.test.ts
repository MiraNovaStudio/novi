/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { EventEmitter } from 'events';
import { join } from 'path';
import {
  formatSshGitError,
  gitBinaryNearShell,
  gitNetworkEnv,
  isSshRemoteUrl,
  isWindowsAppsGitPath,
  resolveGitBinary,
  resolveGitSshCommand,
  runGit,
  sshHostFromRemoteUrl,
  sshPassphrasePrompt,
  type GitPtyProcess,
} from '../../main/services/git-ssh';

describe('isSshRemoteUrl', () => {
  it('recognizes scp-style and ssh URLs from any host', () => {
    expect(isSshRemoteUrl('git@github.com:example/repo.git')).toBe(true);
    expect(isSshRemoteUrl('org@gitlab.example:team/app.git')).toBe(true);
    expect(isSshRemoteUrl('ssh://git@bitbucket.org/example/repo.git')).toBe(true);
    expect(isSshRemoteUrl('git+ssh://git@example.com/repo.git')).toBe(true);
  });

  it('leaves http remotes to isomorphic-git', () => {
    expect(isSshRemoteUrl('https://github.com/example/repo.git')).toBe(false);
    expect(isSshRemoteUrl('http://example.com/repo.git')).toBe(false);
    expect(isSshRemoteUrl('git://example.com/repo.git')).toBe(false);
  });
});

describe('resolveGitSshCommand', () => {
  const settingsKey = '/home/dev/.ssh/id_ed25519';

  it('uses the settings key when config does not name one for the host', () => {
    const config = [
      'Host *',
      '  AddKeysToAgent yes',
      'Host other.example',
      '  IdentityFile ~/.ssh/id_work',
    ].join('\n');
    expect(sshHostFromRemoteUrl('git@github.com:example/repo.git')).toBe('github.com');
    expect(resolveGitSshCommand('github.com', settingsKey, config))
      .toBe('ssh -i /home/dev/.ssh/id_ed25519 -o IdentitiesOnly=yes');
  });

  it('lets an IdentityFile for that host override the settings key', () => {
    const config = [
      'Host github.com *.github.com',
      '  IdentityFile ~/.ssh/id_github',
      'Host *',
      '  IdentityFile ~/.ssh/id_default',
    ].join('\n');
    expect(resolveGitSshCommand('github.com', settingsKey, config)).toBeUndefined();
    expect(resolveGitSshCommand('ssh.github.com', settingsKey, config)).toBeUndefined();
  });

  it('does not treat a negated host as a match', () => {
    const config = [
      'Host !github.com *',
      '  IdentityFile ~/.ssh/id_default',
    ].join('\n');
    expect(resolveGitSshCommand('github.com', settingsKey, config))
      .toBe('ssh -i /home/dev/.ssh/id_ed25519 -o IdentitiesOnly=yes');
    expect(resolveGitSshCommand('gitlab.com', settingsKey, config)).toBeUndefined();
  });

  it('quotes a key path that contains spaces and leaves SSH alone when no key is set', () => {
    expect(resolveGitSshCommand('github.com', 'C:\\Users\\dev\\my keys\\id_ed25519', ''))
      .toBe('ssh -i "C:/Users/dev/my keys/id_ed25519" -o IdentitiesOnly=yes');
    expect(resolveGitSshCommand('github.com', '  ', '')).toBeUndefined();
  });
});

describe('gitNetworkEnv', () => {
  it('keeps the user SSH environment and does not pin a key', () => {
    const env = gitNetworkEnv({
      SSH_AUTH_SOCK: '/tmp/agent.sock',
      GIT_SSH_COMMAND: 'ssh -i /home/someone/.ssh/work',
      PATH: '/usr/bin',
    });

    expect(env.SSH_AUTH_SOCK).toBe('/tmp/agent.sock');
    expect(env.GIT_SSH_COMMAND).toBe('ssh -i /home/someone/.ssh/work');
    expect(gitNetworkEnv({ PATH: '/usr/bin' }, 'ssh -i /keys/id_ed25519 -o IdentitiesOnly=yes').GIT_SSH_COMMAND)
      .toBe('ssh -i /keys/id_ed25519 -o IdentitiesOnly=yes');
    expect(env.GIT_TERMINAL_PROMPT).toBe('0');
    expect(JSON.stringify(env)).not.toContain('IdentityFile');
    expect(JSON.stringify(env)).not.toContain('id_ed25519');
    expect(JSON.stringify(env)).not.toContain('id_rsa');
  });
});

describe('resolveGitBinary', () => {
  it('uses git from PATH before any install location', () => {
    const dir = platformDir();
    const expected = join(dir, process.platform === 'win32' ? 'git.exe' : 'git');
    const found = resolveGitBinary({ PATH: dir }, (path) => path === expected);
    expect(found).toBe(expected);
  });

  it('falls back to a standard install when git is not on PATH', () => {
    const fallback = process.platform === 'win32'
      ? 'C:\\Program Files\\Git\\cmd\\git.exe'
      : '/usr/bin/git';
    const found = resolveGitBinary({ PATH: '' }, (path) => path === fallback);
    expect(found).toBe(fallback);
  });

  it('returns null when git is not installed', () => {
    expect(resolveGitBinary({ PATH: '' }, () => false)).toBeNull();
  });

  it('skips WindowsApps git stubs and uses the real install', () => {
    const apps = join('Users', 'dev', 'AppData', 'Local', 'Microsoft', 'WindowsApps');
    const fallback = 'C:\\Program Files\\Git\\cmd\\git.exe';
    const found = resolveGitBinary(
      { PATH: apps },
      (path) => path === join(apps, 'git.exe') || path === fallback,
      'win32',
    );
    expect(found).toBe(fallback);
    expect(isWindowsAppsGitPath(join(apps, 'git.exe'))).toBe(true);
  });
});

describe('gitBinaryNearShell', () => {
  it('finds git.exe next to Git Bash', () => {
    const bash = join('Git', 'bin', 'bash.exe');
    const git = join('Git', 'bin', 'git.exe');
    expect(gitBinaryNearShell(bash, (path) => path === git, 'win32')).toBe(git);
  });

  it('finds git.exe when the shell is Git\\git-bash.exe', () => {
    const bash = join('C:', 'Program Files', 'Git', 'git-bash.exe');
    const git = join('C:', 'Program Files', 'Git', 'cmd', 'git.exe');
    expect(gitBinaryNearShell(bash, (path) => path === git, 'win32')).toBe(git);
  });
});

describe('runGit', () => {
  it('runs git without a shell and passes the user environment through', async () => {
    const child = fakeChild();
    const spawnImpl = jest.fn(() => child) as jest.Mock;
    const pending = runGit({
      dir: '/repo',
      args: ['push', 'origin', 'main'],
      gitBinary: '/usr/bin/git',
      env: { SSH_AUTH_SOCK: '/tmp/agent.sock' },
      spawnImpl,
    });

    expect(spawnImpl).toHaveBeenCalledWith('/usr/bin/git', ['push', 'origin', 'main'], expect.objectContaining({
      cwd: '/repo',
      env: expect.objectContaining({ SSH_AUTH_SOCK: '/tmp/agent.sock', GIT_TERMINAL_PROMPT: '0' }),
    }));
    const env = spawnImpl.mock.calls[0][2].env as NodeJS.ProcessEnv;
    expect(env.GIT_SSH_COMMAND).toBeUndefined();

    child.stderr.emit('data', 'ok');
    child.emit('close', 0);
    await expect(pending).resolves.toEqual({ code: 0, stdout: '', stderr: 'ok', timedOut: false });
  });

  it('reports a publickey failure without naming a key file', () => {
    const message = formatSshGitError({
      code: 128,
      stdout: '',
      stderr: 'git@github.com: Permission denied (publickey).',
      timedOut: false,
    }, 'push');
    expect(message).toContain('Permission denied (publickey)');
    expect(message).toContain('ssh-add');
    expect(message).not.toContain('id_ed25519');
    expect(message).not.toContain('id_rsa');
  });

  it('asks for the key passphrase and writes it to the terminal', async () => {
    const pty = new FakePty();
    const requestPassphrase = jest.fn(async () => 's3cret');
    const pending = runGit({
      dir: '/repo',
      args: ['push', 'origin', 'main'],
      gitBinary: '/usr/bin/git',
      requestPassphrase,
      ptySpawn: () => pty,
    });

    await new Promise((resolve) => setTimeout(resolve, 0));
    pty.emitData("Enter passphrase for key '/home/dev/.ssh/id_ed25519': ");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(requestPassphrase).toHaveBeenCalledWith("Enter passphrase for key '/home/dev/.ssh/id_ed25519':");
    expect(pty.written).toBe(process.platform === 'win32' ? 's3cret\r\n' : 's3cret\n');
    pty.emitExit(0);
    await expect(pending).resolves.toMatchObject({ code: 0 });
  });

  it('cancels the push when the passphrase prompt is dismissed', async () => {
    const pty = new FakePty();
    const pending = runGit({
      dir: '/repo',
      args: ['push', 'origin', 'main'],
      gitBinary: '/usr/bin/git',
      requestPassphrase: async () => null,
      ptySpawn: () => pty,
    });

    await new Promise((resolve) => setTimeout(resolve, 0));
    pty.emitData('Enter passphrase for key \'/keys/id\': ');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(pty.killed).toBe(true);
    pty.emitExit(1);
    const result = await pending;
    expect(result.stderr).toBe('Authentication cancelled');
    expect(formatSshGitError(result, 'push')).toBe('Authentication cancelled');
  });

  it('does not ask again when ConPTY reprints the same passphrase prompt', async () => {
    const pty = new FakePty();
    const requestPassphrase = jest.fn(async () => 's3cret');
    const pending = runGit({
      dir: '/repo',
      args: ['push', 'origin', 'main'],
      gitBinary: '/usr/bin/git',
      requestPassphrase,
      ptySpawn: () => pty,
    });

    await new Promise((resolve) => setTimeout(resolve, 0));
    pty.emitData("Enter passphrase for key '/home/dev/.ssh/id_ed25519': ");
    await new Promise((resolve) => setTimeout(resolve, 0));
    pty.emitData("Enter passphrase for key '/home/dev/.ssh/id_ed25519': ");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(requestPassphrase).toHaveBeenCalledTimes(1);
    pty.emitExit(0);
    await expect(pending).resolves.toMatchObject({ code: 0 });
  });
});

describe('sshPassphrasePrompt', () => {
  it('matches the OpenSSH prompt and ignores other output', () => {
    expect(sshPassphrasePrompt("remote: counting objects\nEnter passphrase for key '/id_ed25519': ")).toBe("Enter passphrase for key '/id_ed25519':");
    expect(sshPassphrasePrompt('Permission denied (publickey).')).toBeNull();
  });
});

function platformDir(): string {
  return process.platform === 'win32' ? 'C:\\Git\\cmd' : '/usr/bin';
}

class FakePty implements GitPtyProcess {
  written = '';
  killed = false;
  private data = new EventEmitter();
  private exit = new EventEmitter();

  onData(callback: (data: string) => void): void {
    this.data.on('data', callback);
  }

  onExit(callback: (event: { exitCode: number }) => void): void {
    this.exit.on('exit', callback);
  }

  write(data: string): void {
    this.written += data;
  }

  kill(): void {
    this.killed = true;
  }

  emitData(data: string): void {
    this.data.emit('data', data);
  }

  emitExit(exitCode: number): void {
    this.exit.emit('exit', { exitCode });
  }
}

function fakeChild(): EventEmitter & { stdout: EventEmitter; stderr: EventEmitter; kill: jest.Mock } {
  const child = new EventEmitter() as EventEmitter & { stdout: EventEmitter; stderr: EventEmitter; kill: jest.Mock };
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = jest.fn();
  return child;
}
