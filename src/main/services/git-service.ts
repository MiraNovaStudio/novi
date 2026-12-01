/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

/**
 * GitService - Main process Git operations using isomorphic-git.
 * SSH push, pull, and fetch go through the system Git binary so OpenSSH
 * can use the current user's agent, config, and keys.
 */

import git from 'isomorphic-git';
import http from 'isomorphic-git/http/node';
import * as fs from 'fs';
import { join, sep } from 'path';
import { homedir } from 'os';
import { getSetting } from '../settings.js';
import { appendFile, mkdir } from 'fs/promises';
import { Worker } from 'worker_threads';
import { gitCredentialHelper } from './git-credential-helper.js';
import { formatSshGitError, gitBinaryNearShell, isSshRemoteUrl, resolveGitBinary, resolveGitSshCommand, runGit, sshHostFromRemoteUrl } from './git-ssh.js';
import { cacheGitSshPassword, createPassphraseRequester, createSilentPassphraseRequester, getGitSshPassword, rejectGitSshPassword } from './git-ssh-secret.js';
import {
  GIT_BRANCH_CURRENT_ARGS,
  GIT_BRANCH_LIST_ARGS,
  GIT_DEFAULT_BRANCH_ARGS,
  GIT_REMOTE_BRANCH_LIST_ARGS,
  GIT_STATUS_ARGS,
  gitCommandError,
  isValidGitBranchName,
  parseDefaultBranch,
  parseGitBranchList,
  parseGitRemoteBranchList,
  parseRemoteTrackingRef,
  parseGitStatusPorcelain,
  summarizeGitPullMessages,
} from './git-cli.js';

const EMPTY_STATUS: GitStatus = { isRepo: false, branch: null, files: [], ahead: 0, behind: 0 };
/** `.git` is present; status files may be empty (clean tree) or unknown after a cancelled scan. */
const KNOWN_REPO: GitStatus = { isRepo: true, branch: null, files: [], ahead: 0, behind: 0 };

/** worker_threads cannot load a script from inside app.asar. */
export function resolveGitStatusWorkerPath(
  scriptDir: string = __dirname,
  exists: (path: string) => boolean = fs.existsSync,
): string {
  const direct = join(scriptDir, 'git-status-worker.js');
  const marker = `${sep}app.asar${sep}`;
  if (!direct.includes(marker)) return direct;
  const unpacked = direct.replace(marker, `${sep}app.asar.unpacked${sep}`);
  return exists(unpacked) ? unpacked : direct;
}

/** Convert Git Bash `/c/Users/...` paths so `existsSync` sees a real Windows folder. */
export function normalizeGitCwd(dir: string, platform: NodeJS.Platform = process.platform): string {
  if (!dir || platform !== 'win32') return dir;
  if (/^[A-Za-z]:/.test(dir) || dir.startsWith('\\\\')) return dir.replace(/\//g, '\\');
  const withRest = dir.match(/^\/([a-zA-Z])\/(.*)$/);
  if (withRest) return `${withRest[1].toUpperCase()}:\\${withRest[2].replace(/\//g, '\\')}`;
  const driveOnly = dir.match(/^\/([a-zA-Z])\/?$/);
  if (driveOnly) return `${driveOnly[1].toUpperCase()}:\\`;
  return dir;
}

/** True when dir is a git work tree: `.git` exists and contains HEAD (or `.git` is a worktree pointer file). */
export function isGitRepository(dir: string, exists: (path: string) => boolean = fs.existsSync): boolean {
  const root = normalizeGitCwd(dir);
  const gitDir = join(root, '.git');
  if (!exists(gitDir)) return false;
  if (exists(join(gitDir, 'HEAD'))) return true;
  try {
    return fs.statSync(gitDir).isFile();
  } catch {
    return false;
  }
}

// Debug flag - set to true to enable verbose git operation logging
const DEBUG_GIT_OPERATIONS = false;

export interface GitStatus {
  isRepo: boolean;
  branch: string | null;
  files: GitFileStatus[];
  ahead: number;
  behind: number;
}

export interface GitFileStatus {
  path: string;
  status: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'staged';
  staged: boolean;
}

export interface GitBranchList {
  current: string | null;
  defaultBranch: string | null;
  branches: string[];
  remotes: string[];
}

class GitService {
  private logPath: string;
  private activeStatusRequest: { worker: Worker; resolve: (status: GitStatus) => void } | null = null;
  private statusInFlight: Promise<GitStatus> | null = null;
  private statusInFlightCwd: string | null = null;

  constructor() {
    this.logPath = join(homedir(), '.novi', 'logs', 'git.log');
    this.ensureLogDir();
  }

  private async ensureLogDir(): Promise<void> {
    try {
      await mkdir(join(homedir(), '.novi', 'logs'), { recursive: true });
    } catch (error) {
      console.error('[GitService] Failed to create logs directory:', error);
    }
  }

  private async log(operation: string, details: string, success: boolean): Promise<void> {
    const timestamp = new Date().toISOString();
    const status = success ? 'SUCCESS' : 'FAILURE';
    const entry = `[${timestamp}] [${status}] ${operation}: ${details}\n`;

    try {
      await appendFile(this.logPath, entry);
    } catch (error) {
      console.error('[GitService] Failed to write log:', error);
    }
  }

  /**
   * Find the git repo root for a given directory, walking up parent dirs.
   * Returns null if not inside a git repository.
   */
  async findRoot(cwd: string): Promise<string | null> {
    try {
      return await git.findRoot({ fs, filepath: cwd });
    } catch {
      return null;
    }
  }

  /**
   * One status scan at a time. A poll or file-watch tick that arrives while
   * git status is still running joins the in-flight scan instead of starting
   * another process. A request for a different directory waits, then runs.
   */
  async getStatus(cwd: string): Promise<GitStatus> {
    cwd = normalizeGitCwd(cwd);
    // Only operate if .git is directly in the cwd — never walk parents
    if (!isGitRepository(cwd)) {
      return EMPTY_STATUS;
    }

    if (this.statusInFlight) {
      if (this.statusInFlightCwd === cwd) return this.statusInFlight;
      this.cancelActiveStatus();
      try {
        await this.statusInFlight;
      } catch {
        // cancelled or failed; start a scan for this directory
      }
    }

    const running = this.computeStatus(cwd).finally(() => {
      if (this.statusInFlight === running) {
        this.statusInFlight = null;
        this.statusInFlightCwd = null;
      }
    });
    this.statusInFlight = running;
    this.statusInFlightCwd = cwd;
    return running;
  }

  private computeStatus(cwd: string): Promise<GitStatus> {
    this.cancelActiveStatus();

    const gitBinary = this.findGitBinary();
    if (gitBinary) {
      return runGit({ dir: cwd, args: GIT_STATUS_ARGS, gitBinary }).then((result) => {
        if (result.code === 0) {
          const status = parseGitStatusPorcelain(result.stdout);
          void this.log('getStatus', `Branch: ${status.branch}, Files: ${status.files.length}`, true);
          return status;
        }
        void this.log('getStatus', result.stderr || 'git status failed', false);
        return KNOWN_REPO;
      });
    }

    return new Promise<GitStatus>((resolve) => {
      let worker: Worker;
      try {
        worker = new Worker(resolveGitStatusWorkerPath(), { workerData: { cwd } });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        void this.log('getStatus', `Worker failed: ${message}`, false);
        resolve(KNOWN_REPO);
        return;
      }

      const settle = (status: GitStatus) => {
        if (this.activeStatusRequest?.worker === worker) this.activeStatusRequest = null;
        resolve(status);
      };

      this.activeStatusRequest = { worker, resolve: settle };

      worker.once('message', (msg: { ok: boolean; status?: GitStatus; error?: string }) => {
        void worker.terminate();
        if (msg.ok && msg.status) {
          void this.log('getStatus', `Branch: ${msg.status.branch}, Files: ${msg.status.files.length}`, true);
          settle(msg.status);
        } else {
          void this.log('getStatus', `Error: ${msg.error}`, false);
          settle(KNOWN_REPO);
        }
      });

      worker.once('error', (err) => {
        void this.log('getStatus', `Worker error: ${err.message}`, false);
        settle(KNOWN_REPO);
      });
    });
  }

  /**
   * Cancels any in-flight statusMatrix() scan, terminating its worker thread
   * immediately (true preemption — unlike a promise cancellation, this stops
   * a scan mid-walk instead of waiting for it to finish). Used both when a
   * newer status request supersedes an older one, and when git support is
   * toggled off in Settings so a running scan doesn't keep the app busy.
   */
  cancelActiveStatus(): void {
    const stale = this.activeStatusRequest;
    if (!stale) return;
    this.activeStatusRequest = null;
    stale.resolve(KNOWN_REPO);
    void stale.worker.terminate();
  }

  private async readRemote(dir: string): Promise<{ remote: string; url: string; branch: string } | null> {
    const branch = await git.currentBranch({ fs, dir });
    if (!branch) return null;
    const remote = (await git.getConfig({ fs, dir, path: `branch.${branch}.remote` })) || 'origin';
    const url = await git.getConfig({ fs, dir, path: `remote.${remote}.url` });
    if (!url) return null;
    return { remote, url, branch };
  }

  /** Fetch origin so `git status` can report behind/ahead. */
  async fetch(cwd: string): Promise<void> {
    const root = await this.findRoot(cwd) || cwd;
    if (!isGitRepository(root)) return;
    await this.fetchRemoteRef(root);
  }

  /** Updates refs/remotes/<remote>/<branch> so ahead/behind is accurate after push. */
  private async fetchRemoteRef(dir: string): Promise<void> {
    try {
      const info = await this.readRemote(dir);
      if (!info) return;
      if (isSshRemoteUrl(info.url)) {
        const gitBinary = this.findGitBinary();
        if (!gitBinary) return;
        await runGit({
          dir,
          args: ['fetch', '--prune', info.remote],
          gitBinary,
          sshCommand: this.sshCommandFor(info.url),
          requestPassphrase: getGitSshPassword() ? createSilentPassphraseRequester() : undefined,
        });
        return;
      }
      await git.fetch({
        fs,
        http,
        dir,
        remote: info.remote,
        ref: info.branch,
        singleBranch: true,
        onAuth: (url) => this.handleAuth(url, dir),
      });
    } catch {
      // Non-critical — status will just show stale ahead/behind
    }
  }

  private async requestSshPassphrase(prompt: string): Promise<string | null> {
    try {
      const response = await gitCredentialHelper.requestCredentials({
        type: 'passphrase',
        prompt,
      });
      if (response.cancelled || !response.password) return null;
      return response.password;
    } catch {
      return null;
    }
  }

  private findGitBinary(): string | null {
    const found = resolveGitBinary();
    if (found) return found;
    const shellPath = getSetting<string>('shellPath', '')
      || 'C:\\Program Files\\Git\\bin\\bash.exe';
    return gitBinaryNearShell(shellPath)
      || gitBinaryNearShell('C:\\Program Files\\Git\\git-bash.exe');
  }

  private sshCommandFor(url: string): string | undefined {
    const host = sshHostFromRemoteUrl(url);
    if (!host) return undefined;
    const key = getSetting<string>('gitSshKey', '') ?? '';
    let configText = '';
    try {
      configText = fs.readFileSync(join(homedir(), '.ssh', 'config'), 'utf8');
    } catch {
      configText = '';
    }
    return resolveGitSshCommand(host, key, configText);
  }

  private async runSshNetwork(dir: string, args: string[], operation: string, remoteUrl: string): Promise<{ success: boolean; error?: string; output?: string }> {
    const gitBinary = this.findGitBinary();
    if (!gitBinary) {
      const error = 'Git is not installed, so Novi cannot reach an SSH remote. Install Git and try again.';
      await this.log(operation, error, false);
      return { success: false, error };
    }
    const result = await runGit({
      dir,
      args,
      gitBinary,
      sshCommand: this.sshCommandFor(remoteUrl),
      requestPassphrase: createPassphraseRequester((prompt) => this.requestSshPassphrase(prompt)),
    });
    if (result.timedOut || result.code !== 0) {
      const error = formatSshGitError(result, operation);
      if (/passphrase|permission denied|publickey|authentication/i.test(error)) {
        rejectGitSshPassword();
      }
      console.error(`[GitService] ${operation} failed:`, error);
      await this.log(operation, error, false);
      return { success: false, error };
    }
    const output = `${result.stdout}\n${result.stderr}`.trim();
    const logged = output.length > 400 ? `${output.slice(0, 400)}…` : (output || 'Success');
    await this.log(operation, logged, true);
    return output ? { success: true, output } : { success: true };
  }

  async stageFile(cwd: string, filePath: string): Promise<boolean> {
    try {
      const root = await this.findRoot(cwd) || cwd;
      if (DEBUG_GIT_OPERATIONS) {
        console.log(`[GitService] Staging file: ${filePath} in ${root}`);
      }

      const gitBinary = this.findGitBinary();
      const fullPath = join(root, filePath);
      if (gitBinary) {
        const args = fs.existsSync(fullPath) ? ['add', '--', filePath] : ['rm', '--cached', '--', filePath];
        const result = await runGit({ dir: root, args, gitBinary });
        if (result.code !== 0) throw new Error(result.stderr || result.stdout || 'git add failed');
      } else if (fs.existsSync(fullPath)) {
        await git.add({ fs, dir: root, filepath: filePath });
      } else {
        await git.remove({ fs, dir: root, filepath: filePath });
      }

      await this.log('stageFile', filePath, true);
      return true;
    } catch (error: any) {
      const errorMsg = error.message || String(error);
      console.error(`[GitService] Failed to stage ${filePath}:`, errorMsg);
      await this.log('stageFile', `Error for ${filePath}: ${errorMsg}`, false);
      return false;
    }
  }

  async unstageFile(cwd: string, filePath: string): Promise<boolean> {
    try {
      const root = await this.findRoot(cwd) || cwd;
      if (DEBUG_GIT_OPERATIONS) {
        console.log(`[GitService] Unstaging file: ${filePath} in ${root}`);
      }

      const gitBinary = this.findGitBinary();
      if (gitBinary) {
        const result = await runGit({ dir: root, args: ['reset', '-q', '--', filePath], gitBinary });
        if (result.code !== 0) throw new Error(result.stderr || result.stdout || 'git reset failed');
      } else {
        await git.resetIndex({ fs, dir: root, filepath: filePath });
      }

      await this.log('unstageFile', filePath, true);
      return true;
    } catch (error: any) {
      const errorMsg = error.message || String(error);
      console.error(`[GitService] Failed to unstage ${filePath}:`, errorMsg);
      await this.log('unstageFile', `Error for ${filePath}: ${errorMsg}`, false);
      return false;
    }
  }

  async commit(cwd: string, message: string): Promise<{ success: boolean; error?: string }> {
    try {
      const root = await this.findRoot(cwd) || cwd;
      const gitBinary = this.findGitBinary();
      if (gitBinary) {
        const result = await runGit({
          dir: root,
          args: ['commit', '--allow-empty-message', '-m', message || ''],
          gitBinary,
        });
        if (result.code !== 0) throw new Error(result.stderr || result.stdout || 'git commit failed');
      } else {
        const name = await git.getConfig({ fs, dir: root, path: 'user.name' }) || 'Unknown';
        const email = await git.getConfig({ fs, dir: root, path: 'user.email' }) || 'unknown@unknown';
        await git.commit({
          fs,
          dir: root,
          message: message || '',
          author: { name, email },
        });
      }

      await this.log('commit', message ? `Message: "${message}"` : 'Empty message commit', true);
      return { success: true };
    } catch (error: any) {
      const errorMsg = error.message || String(error);
      await this.log('commit', `Error: ${errorMsg}`, false);
      return { success: false, error: errorMsg };
    }
  }

  async push(cwd: string): Promise<{ success: boolean; error?: string }> {
    try {
      const root = await this.findRoot(cwd) || cwd;
      const info = await this.readRemote(root);
      if (info && isSshRemoteUrl(info.url)) {
        const result = await this.runSshNetwork(root, ['push', info.remote, info.branch], 'push', info.url);
        if (result.success) await this.fetchRemoteRef(root);
        return result;
      }
      await git.push({
        fs,
        http,
        dir: root,
        onAuth: (url) => this.handleAuth(url, root),
        onAuthFailure: (url) => this.handleAuthRetry(url, root),
      });

      // Update remote tracking ref so ahead/behind counts refresh
      await this.fetchRemoteRef(root);

      await this.log('push', 'Success', true);
      return { success: true };
    } catch (error: any) {
      const errorMsg = error.message || String(error);
      console.error('[GitService] Push failed:', errorMsg);
      await this.log('push', `Error: ${errorMsg}`, false);
      return { success: false, error: errorMsg };
    }
  }

  async pull(cwd: string): Promise<{ success: boolean; error?: string; message?: string; messages?: string[] }> {
    try {
      const root = await this.findRoot(cwd) || cwd;
      const info = await this.readRemote(root);
      if (info && isSshRemoteUrl(info.url)) {
        const fetched = await this.runSshNetwork(root, ['fetch', '--prune', info.remote], 'fetch', info.url);
        if (!fetched.success) return fetched;
        const merged = await this.runSshNetwork(root, ['merge', '--no-edit', `${info.remote}/${info.branch}`], 'pull', info.url);
        if (!merged.success) return merged;
        const messages = summarizeGitPullMessages([fetched.output, merged.output].filter(Boolean).join('\n'));
        return { success: true, messages, message: messages[0] };
      }
      const name = await git.getConfig({ fs, dir: root, path: 'user.name' }) || 'Unknown';
      const email = await git.getConfig({ fs, dir: root, path: 'user.email' }) || 'unknown@unknown';
      const before = await git.resolveRef({ fs, dir: root, ref: 'HEAD' }).catch(() => null);

      await git.pull({
        fs,
        http,
        dir: root,
        author: { name, email },
        onAuth: (url) => this.handleAuth(url, root),
        onAuthFailure: (url) => this.handleAuthRetry(url, root),
      });

      const after = await git.resolveRef({ fs, dir: root, ref: 'HEAD' }).catch(() => null);
      const messages = before && after && before === after ? ['Already up to date.'] : ['Pull complete'];
      await this.log('pull', messages.join(' '), true);
      return { success: true, messages, message: messages[0] };
    } catch (error: any) {
      const errorMsg = error.message || String(error);
      console.error('[GitService] Pull failed:', errorMsg);
      await this.log('pull', `Error: ${errorMsg}`, false);
      return { success: false, error: errorMsg };
    }
  }

  async getDiff(_cwd: string, _filePath?: string): Promise<string> {
    // Diff not implemented yet — will be added in a future sprint
    return '';
  }

  async listBranches(cwd: string): Promise<GitBranchList> {
    const empty: GitBranchList = { current: null, defaultBranch: null, branches: [], remotes: [] };
    const root = await this.findRoot(cwd) || cwd;
    if (!isGitRepository(root)) return empty;
    const gitBinary = this.findGitBinary();
    if (!gitBinary) return empty;

    const [listed, remoteListed, currentResult, defResult] = await Promise.all([
      runGit({ dir: root, args: GIT_BRANCH_LIST_ARGS, gitBinary }),
      runGit({ dir: root, args: GIT_REMOTE_BRANCH_LIST_ARGS, gitBinary }),
      runGit({ dir: root, args: GIT_BRANCH_CURRENT_ARGS, gitBinary }),
      runGit({ dir: root, args: GIT_DEFAULT_BRANCH_ARGS, gitBinary }),
    ]);

    const branches = listed.code === 0 ? parseGitBranchList(listed.stdout) : [];
    const remotes = remoteListed.code === 0 ? parseGitRemoteBranchList(remoteListed.stdout) : [];
    const current = currentResult.code === 0 ? (currentResult.stdout.trim() || null) : null;
    let defaultBranch = defResult.code === 0 ? parseDefaultBranch(defResult.stdout) : null;
    if (!defaultBranch) {
      if (branches.includes('main')) defaultBranch = 'main';
      else if (branches.includes('master')) defaultBranch = 'master';
    }
    return { current, defaultBranch, branches, remotes };
  }

  async checkoutBranch(cwd: string, name: string): Promise<{ success: boolean; error?: string }> {
    const trimmed = name.trim();
    if (!isValidGitBranchName(trimmed)) {
      return { success: false, error: 'Invalid branch name' };
    }
    const root = await this.findRoot(cwd) || cwd;
    if (!isGitRepository(root)) return { success: false, error: 'Not a Git repository' };
    const gitBinary = this.findGitBinary();
    if (!gitBinary) return { success: false, error: 'Git is not installed.' };

    const listed = await runGit({ dir: root, args: GIT_BRANCH_LIST_ARGS, gitBinary });
    const locals = listed.code === 0 ? parseGitBranchList(listed.stdout) : [];
    if (locals.includes(trimmed)) {
      return this.runBranchSwitch(cwd, ['switch', '--', trimmed], 'checkout', trimmed);
    }

    const tracking = parseRemoteTrackingRef(trimmed);
    if (tracking && isValidGitBranchName(tracking.branch)) {
      if (locals.includes(tracking.branch)) {
        return this.runBranchSwitch(cwd, ['switch', '--', tracking.branch], 'checkout', tracking.branch);
      }
      return this.runBranchSwitch(
        cwd,
        ['switch', '-c', tracking.branch, '--track', trimmed],
        'checkout-remote',
        tracking.branch,
      );
    }

    return this.runBranchSwitch(cwd, ['switch', '--', trimmed], 'checkout', trimmed);
  }

  async createBranch(cwd: string, name: string): Promise<{ success: boolean; error?: string }> {
    return this.runBranchSwitch(cwd, ['switch', '-c', name.trim()], 'create-branch', name);
  }

  private async runBranchSwitch(
    cwd: string,
    args: string[],
    operation: string,
    name: string,
  ): Promise<{ success: boolean; error?: string }> {
    if (!isValidGitBranchName(name)) {
      return { success: false, error: 'Invalid branch name' };
    }
    const root = await this.findRoot(cwd) || cwd;
    if (!isGitRepository(root)) return { success: false, error: 'Not a Git repository' };
    const gitBinary = this.findGitBinary();
    if (!gitBinary) {
      return { success: false, error: 'Git is not installed.' };
    }
    const result = await runGit({ dir: root, args, gitBinary });
    if (result.timedOut || result.code !== 0) {
      const error = gitCommandError(result.stderr, result.stdout, `${operation} failed`);
      await this.log(operation, error, false);
      return { success: false, error };
    }
    await this.log(operation, name.trim(), true);
    return { success: true };
  }

  // --- Authentication ---

  private async handleAuth(url: string, cwd: string): Promise<{ username: string; password?: string } | { cancel: true }> {
    try {
      // Try to get stored credentials or config-based auth
      const remoteUrl = await git.getConfig({ fs, dir: cwd, path: 'remote.origin.url' }) || url;

      // For SSH URLs, provide username 'git'
      if (remoteUrl.startsWith('git@') || remoteUrl.startsWith('ssh://')) {
        return { username: 'git' };
      }

      // For HTTPS, try without credentials first (credential manager may handle it)
      return { username: 'git' };
    } catch {
      return { username: 'git' };
    }
  }

  private httpsPasswordOffered = false;

  private async handleAuthRetry(url: string, _cwd: string): Promise<{ username: string; password: string } | { cancel: true }> {
    try {
      const stored = getGitSshPassword();
      if (stored && !this.httpsPasswordOffered) {
        this.httpsPasswordOffered = true;
        return { username: 'git', password: stored };
      }

      const host = this.extractHost(url);

      const credentials = await gitCredentialHelper.requestCredentials({
        type: 'password',
        prompt: host,
        host,
      });

      if (credentials.cancelled || !credentials.password) {
        return { cancel: true };
      }

      cacheGitSshPassword(credentials.password);
      this.httpsPasswordOffered = false;
      return {
        username: credentials.username || 'git',
        password: credentials.password,
      };
    } catch {
      return { cancel: true };
    }
  }

  private extractHost(url: string): string {
    try {
      if (url.startsWith('https://') || url.startsWith('http://')) {
        return new URL(url).host;
      }
      if (url.startsWith('git@')) {
        const match = url.match(/^[^@]+@([^:]+):/);
        return match ? match[1] : 'remote repository';
      }
      if (url.startsWith('ssh://')) {
        return new URL(url).host;
      }
      return 'remote repository';
    } catch {
      return 'remote repository';
    }
  }
}

export const gitService = new GitService();
