/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

/**
 * SSH remotes are pushed and pulled with the system Git binary.
 * OpenSSH uses that user's ssh-agent, ~/.ssh/config, and default keys.
 * A key chosen in Novi settings is used only when config does not set
 * IdentityFile for the remote host.
 */

import { spawn, type SpawnOptions } from 'child_process';
import { existsSync } from 'fs';
import { delimiter, dirname, join } from 'path';

const SSH_URL = /^(?:ssh|git\+ssh):\/\//i;
const SCP_URL = /^[^:\s@]+@[^:\s]+:\S+/;

export function isSshRemoteUrl(url: string): boolean {
  const value = url.trim();
  return SSH_URL.test(value) || SCP_URL.test(value);
}

export function sshHostFromRemoteUrl(url: string): string | null {
  const value = url.trim();
  if (SSH_URL.test(value)) {
    try {
      return new URL(value).hostname || null;
    } catch {
      return null;
    }
  }
  const match = value.match(/^[^:\s@]+@([^:\s]+):\S+/);
  return match ? match[1] : null;
}

/**
 * IdentityFile values from Host blocks that match `host`.
 * The first matching value wins, which is how OpenSSH treats this keyword
 * when several blocks apply. A Host * block counts only when it sets IdentityFile.
 */
export function sshConfigIdentityFiles(configText: string, host: string): string[] {
  const files: string[] = [];
  let inBlock = false;
  for (const rawLine of configText.split(/\r?\n/)) {
    const tokens = sshTokens(rawLine);
    if (tokens.length === 0) continue;
    const { keyword, args } = keywordAndArgs(tokens);
    if (keyword === 'host') {
      inBlock = hostEntryMatches(args, host);
      continue;
    }
    if (keyword === 'match') {
      inBlock = false;
      continue;
    }
    if (inBlock && keyword === 'identityfile') {
      for (const arg of args) files.push(arg);
    }
  }
  return files;
}

/**
 * Command for GIT_SSH_COMMAND, or undefined to leave SSH selection to OpenSSH.
 * An IdentityFile in ~/.ssh/config for this host overrides the settings key.
 */
export function resolveGitSshCommand(host: string, settingsKey: string | undefined, configText: string): string | undefined {
  if (sshConfigIdentityFiles(configText, host).length > 0) return undefined;
  const key = settingsKey?.trim();
  if (!key) return undefined;
  return `ssh -i ${quoteIdentityPath(key)} -o IdentitiesOnly=yes`;
}

/**
 * GIT_TERMINAL_PROMPT stops Git's own username prompt from blocking a window
 * that has no terminal. An existing GIT_SSH_COMMAND is left alone.
 */
export function gitNetworkEnv(base: NodeJS.ProcessEnv = process.env, sshCommand?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base, GIT_TERMINAL_PROMPT: '0' };
  if (sshCommand && !env.GIT_SSH_COMMAND) env.GIT_SSH_COMMAND = sshCommand;
  return env;
}

function quoteIdentityPath(keyPath: string): string {
  const normalized = keyPath.replace(/\\/g, '/');
  if (/[\s"]/.test(normalized)) return `"${normalized.replace(/"/g, '\\"')}"`;
  return normalized;
}

function keywordAndArgs(tokens: string[]): { keyword: string; args: string[] } {
  const first = tokens[0] ?? '';
  const eq = first.indexOf('=');
  if (eq > 0) {
    const value = first.slice(eq + 1);
    return { keyword: first.slice(0, eq).toLowerCase(), args: value ? [value, ...tokens.slice(1)] : tokens.slice(1) };
  }
  return { keyword: first.toLowerCase(), args: tokens.slice(1) };
}

function sshTokens(line: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (const ch of line.trim()) {
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '#' && current === '') break;
    if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current) tokens.push(current);
  return tokens;
}

function hostEntryMatches(patterns: string[], host: string): boolean {
  let matched = false;
  for (const pattern of patterns) {
    if (pattern.startsWith('!')) {
      if (globToRegExp(pattern.slice(1)).test(host)) return false;
    } else if (globToRegExp(pattern).test(host)) {
      matched = true;
    }
  }
  return matched;
}

function globToRegExp(pattern: string): RegExp {
  let source = '';
  for (const ch of pattern) {
    if (ch === '*') source += '.*';
    else if (ch === '?') source += '.';
    else source += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${source}$`, 'i');
}

/** Store aliases like WindowsApps\\git.exe are not a real Git install. */
export function isWindowsAppsGitPath(path: string): boolean {
  return /(?:^|[\\/])WindowsApps(?:[\\/]|$)/i.test(path);
}

/** Git.exe next to Git Bash (`...\Git\bin\bash.exe` → `...\Git\cmd\git.exe`). */
export function gitBinaryNearShell(
  shellPath: string,
  exists: (path: string) => boolean = existsSync,
  platform: NodeJS.Platform = process.platform,
): string | null {
  if (!shellPath) return null;
  const dir = dirname(shellPath);
  const parent = dirname(dir);
  const names = platform === 'win32' ? ['git.exe', 'git'] : ['git'];
  // git-bash.exe lives in Git\; bash.exe lives in Git\bin\. Try both layouts.
  const candidates = names.flatMap((name) => [
    join(dir, name),
    join(dir, 'cmd', name),
    join(dir, 'bin', name),
    join(parent, 'cmd', name),
    join(parent, 'bin', name),
  ]);
  for (const candidate of candidates) {
    if (exists(candidate)) return candidate;
  }
  return null;
}

export function resolveGitBinary(
  env: NodeJS.ProcessEnv = process.env,
  exists: (path: string) => boolean = existsSync,
  platform: NodeJS.Platform = process.platform,
): string | null {
  const command = platform === 'win32' ? 'git.exe' : 'git';
  const dirs = (env.PATH || env.Path || '').split(delimiter).filter(Boolean);
  for (const dir of dirs) {
    if (isWindowsAppsGitPath(dir)) continue;
    const candidate = join(dir, command);
    if (exists(candidate) && !isWindowsAppsGitPath(candidate)) return candidate;
  }
  const fallbacks = platform === 'win32'
    ? [
        'C:\\Program Files\\Git\\cmd\\git.exe',
        'C:\\Program Files\\Git\\bin\\git.exe',
        'C:\\Program Files (x86)\\Git\\cmd\\git.exe',
        ...(env.LOCALAPPDATA
          ? [join(env.LOCALAPPDATA, 'Programs', 'Git', 'cmd', 'git.exe')]
          : []),
      ]
    : ['/usr/bin/git', '/usr/local/bin/git'];
  for (const candidate of fallbacks) {
    if (exists(candidate)) return candidate;
  }
  return null;
}

export interface GitCommandResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export function formatSshGitError(result: GitCommandResult, operation: string): string {
  if (result.timedOut) {
    return `${operation} timed out waiting for SSH. Novi uses your ssh-agent and SSH config. If the key has a passphrase, enter it in the Git panel.`;
  }
  const detail = (result.stderr || result.stdout).trim();
  if (/authentication cancelled/i.test(detail)) return 'Authentication cancelled';
  if (/permission denied|publickey/i.test(detail)) {
    return `${detail} The key was not accepted. Check the SSH key in Settings, or load it with ssh-add.`;
  }
  return detail || `${operation} failed`;
}

/** Prompt text when OpenSSH is waiting for a key passphrase. The match must be at the end of the output. */
export function sshPassphrasePrompt(buffer: string): string | null {
  const clean = buffer.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r/g, '');
  const match = clean.match(/Enter passphrase for [^\n]*?:\s*$/i);
  return match ? match[0].trim() : null;
}

type SpawnFn = (command: string, args: string[], options: SpawnOptions) => ReturnType<typeof spawn>;

export interface GitPtyProcess {
  onData(callback: (data: string) => void): void;
  onExit(callback: (event: { exitCode: number }) => void): void;
  write(data: string): void;
  kill(): void;
}

type PtySpawn = (
  file: string,
  args: string[],
  options: { cwd: string; env: { [key: string]: string } },
) => GitPtyProcess;

async function defaultPtySpawn(
  file: string,
  args: string[],
  options: { cwd: string; env: { [key: string]: string } },
): Promise<GitPtyProcess> {
  const pty = await import('@lydell/node-pty');
  return pty.spawn(file, args, { name: 'xterm-256color', cols: 80, rows: 24, cwd: options.cwd, env: options.env });
}

function stringEnv(env: NodeJS.ProcessEnv): { [key: string]: string } {
  const out: { [key: string]: string } = {};
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined) out[key] = value;
  }
  return out;
}

export function runGit(options: {
  dir: string;
  args: string[];
  gitBinary: string;
  env?: NodeJS.ProcessEnv;
  sshCommand?: string;
  timeoutMs?: number;
  spawnImpl?: SpawnFn;
  /** When set, git runs on a terminal so OpenSSH can ask for a key passphrase. */
  requestPassphrase?: (prompt: string) => Promise<string | null>;
  ptySpawn?: PtySpawn;
}): Promise<GitCommandResult> {
  if (options.requestPassphrase) return runGitOnPty(options);
  const spawnImpl = options.spawnImpl ?? spawn;
  const timeoutMs = options.timeoutMs ?? 120_000;

  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawnImpl(options.gitBinary, options.args, {
        cwd: options.dir,
        env: gitNetworkEnv(options.env, options.sshCommand),
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      resolve({ code: null, stdout: '', stderr: message, timedOut: false });
      return;
    }

    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (result: GitCommandResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const timer = setTimeout(() => {
      child.kill();
      finish({ code: null, stdout, stderr, timedOut: true });
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer | string) => { stdout += chunk.toString(); });
    child.stderr?.on('data', (chunk: Buffer | string) => { stderr += chunk.toString(); });
    child.on('error', (error) => {
      finish({ code: null, stdout, stderr: stderr || error.message, timedOut: false });
    });
    child.on('close', (code) => {
      finish({ code, stdout, stderr, timedOut: false });
    });
  });
}

async function openGitPty(options: {
  dir: string;
  args: string[];
  gitBinary: string;
  env?: NodeJS.ProcessEnv;
  sshCommand?: string;
  ptySpawn?: PtySpawn;
}): Promise<GitPtyProcess> {
  const ptyOptions = {
    cwd: options.dir,
    env: stringEnv(gitNetworkEnv(options.env, options.sshCommand)),
  };
  if (options.ptySpawn) return options.ptySpawn(options.gitBinary, options.args, ptyOptions);
  return defaultPtySpawn(options.gitBinary, options.args, ptyOptions);
}

function runGitOnPty(options: {
  dir: string;
  args: string[];
  gitBinary: string;
  env?: NodeJS.ProcessEnv;
  sshCommand?: string;
  timeoutMs?: number;
  requestPassphrase?: (prompt: string) => Promise<string | null>;
  ptySpawn?: PtySpawn;
}): Promise<GitCommandResult> {
  const requestPassphrase = options.requestPassphrase;
  const timeoutMs = options.timeoutMs ?? 300_000;
  // ConPTY on Windows often needs CRLF; a lone CR can leave OpenSSH waiting
  // and Novi then shows the Git-panel prompt even when the password is saved.
  const enter = process.platform === 'win32' ? '\r\n' : '\n';

  return openGitPty(options).then((term) => new Promise<GitCommandResult>((resolve) => {
    let output = '';
    let pending = '';
    let settled = false;
    let cancelled = false;
    let asking = false;
    let ignorePromptUntil = 0;
    let timer: ReturnType<typeof setTimeout>;

    const finish = (result: GitCommandResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const armTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        term.kill();
        finish({ code: null, stdout: '', stderr: output, timedOut: true });
      }, timeoutMs);
    };

    const scan = () => {
      if (asking || settled || !requestPassphrase) return;
      if (Date.now() < ignorePromptUntil) {
        if (sshPassphrasePrompt(pending)) pending = '';
        return;
      }
      const prompt = sshPassphrasePrompt(pending);
      if (!prompt) return;
      asking = true;
      pending = '';
      clearTimeout(timer);
      void requestPassphrase(prompt).then((secret) => {
        asking = false;
        if (settled) return;
        if (secret == null) {
          cancelled = true;
          term.kill();
          return;
        }
        term.write(secret + enter);
        // ConPTY often reprints the same prompt after we submit. Ignore that
        // echo so a saved password is not followed by a Git-panel ask.
        ignorePromptUntil = Date.now() + 500;
        armTimer();
        setTimeout(() => { if (!settled && !asking) scan(); }, 520);
      }).catch(() => {
        asking = false;
        cancelled = true;
        term.kill();
      });
    };

    term.onData((data) => {
      output += data;
      pending += data;
      scan();
    });
    term.onExit(({ exitCode }) => {
      finish({
        code: cancelled ? null : exitCode,
        stdout: '',
        stderr: cancelled ? 'Authentication cancelled' : output,
        timedOut: false,
      });
    });
    armTimer();
  })).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    return { code: null, stdout: '', stderr: message, timedOut: false };
  });
}
