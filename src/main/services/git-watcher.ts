/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

/**
 * GitWatcher - Git repository monitoring
 *
 * Watches .git internals (commit, stage, checkout) and the working tree
 * (save, create, delete) so unstaged edits show up in the Git panel.
 * Heavy directories are skipped. A 2s poll covers editors and drives
 * that do not emit file-watch events.
 */

import { watch, FSWatcher } from 'chokidar';
import { EventEmitter } from 'events';
import { appendFile, mkdir } from 'fs/promises';
import { homedir } from 'os';
import { join, relative } from 'path';

// Debug flag - set to true to enable verbose git operation logging
const DEBUG_GIT_OPERATIONS = false;

/** How often to re-run git status while a repo is watched. */
export const GIT_STATUS_POLL_MS = 2000;
export const GIT_WATCH_DEBOUNCE_MS = 400;

const IGNORED_DIR_NAMES = new Set([
  '.git', 'node_modules', 'dist', 'build', 'coverage', '.novi', '.next', '.cache', '.turbo',
]);

/** True for build artifacts and editor swap files that should not trigger a status refresh. */
export function shouldIgnoreGitWorktreePath(relPath: string): boolean {
  const parts = relPath.replace(/\\/g, '/').split('/').filter(Boolean);
  if (parts.some((part) => IGNORED_DIR_NAMES.has(part))) return true;
  const base = parts[parts.length - 1] ?? '';
  if (base === '.DS_Store') return true;
  if (base.endsWith('.swp') || base.endsWith('.swo') || base.endsWith('~')) return true;
  return false;
}

interface QueuedOperation<T> {
  operation: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (error: Error) => void;
  name: string;
}

/**
 * Async queue to serialize git operations
 * Prevents race conditions when multiple git commands run concurrently
 */
class AsyncQueue {
  private queue: QueuedOperation<any>[] = [];
  private processing = false;

  async enqueue<T>(name: string, operation: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      this.queue.push({ operation, resolve, reject, name });
      this.processQueue();
    });
  }

  private async processQueue(): Promise<void> {
    if (this.processing || this.queue.length === 0) {
      return;
    }

    this.processing = true;

    while (this.queue.length > 0) {
      const item = this.queue.shift()!;
      if (DEBUG_GIT_OPERATIONS) {
        console.log(`[GitQueue] Processing: ${item.name}`);
      }

      try {
        const result = await item.operation();
        item.resolve(result);
      } catch (error) {
        console.error(`[GitQueue] Error in ${item.name}:`, error);
        item.reject(error as Error);
      }
    }

    this.processing = false;
  }

  get length(): number {
    return this.queue.length;
  }
}

/**
 * Git repository watcher
 * Monitors .git/ internals and emits change events for status refresh
 */
export class GitWatcher extends EventEmitter {
  private watcher: FSWatcher | null = null;
  private worktreeWatcher: FSWatcher | null = null;
  private watchedPath: string | null = null;
  private queue: AsyncQueue;
  private logPath: string;
  private changeDebounceTimer: NodeJS.Timeout | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private pollInFlight = false;

  constructor() {
    super();
    this.queue = new AsyncQueue();
    this.logPath = join(homedir(), '.novi', 'logs', 'git-watcher.log');
    this.ensureLogDir();
  }

  private async ensureLogDir(): Promise<void> {
    try {
      await mkdir(join(homedir(), '.novi', 'logs'), { recursive: true });
    } catch (error) {
      console.error('[GitWatcher] Failed to create logs directory:', error);
    }
  }

  private async log(event: string, details: string): Promise<void> {
    const timestamp = new Date().toISOString();
    const entry = `[${timestamp}] [${event}] ${details}\n`;

    try {
      await appendFile(this.logPath, entry);
    } catch (error) {
      console.error('[GitWatcher] Failed to write log:', error);
    }
  }

  /**
   * Start watching a repository: .git internals, working tree, and a status poll.
   */
  async watch(repoPath: string): Promise<void> {
    // Stop existing watcher if any
    if (this.watcher || this.worktreeWatcher || this.pollTimer) {
      await this.unwatch();
    }

    this.watchedPath = repoPath;

    if (DEBUG_GIT_OPERATIONS) {
      console.log('[GitWatcher] Starting watch on:', repoPath);
    }
    await this.log('WATCH_START', repoPath);

    const gitDir = join(repoPath, '.git');

    // Watch only the specific .git/ files that change on git operations:
    //   HEAD       — branch switch, checkout
    //   index      — stage, unstage, commit
    //   refs/      — commit, push, pull, fetch, merge
    //   FETCH_HEAD — fetch, pull
    //   ORIG_HEAD  — merge, rebase
    const watchPaths = [
      join(gitDir, 'HEAD'),
      join(gitDir, 'index'),
      join(gitDir, 'refs'),
      join(gitDir, 'FETCH_HEAD'),
      join(gitDir, 'ORIG_HEAD'),
    ];

    this.watcher = watch(watchPaths, {
      persistent: true,
      ignoreInitial: true,
      ignorePermissionErrors: true,
      // No awaitWriteFinish — .git files are written atomically by git
    });

    // Any change to .git internals → debounced 'change' event
    const handler = (path: string) => this.handleGitInternalChange(path);
    this.watcher.on('change', handler);
    this.watcher.on('add', handler);
    this.watcher.on('unlink', handler);

    // Handle errors
    this.watcher.on('error', (error: unknown) => {
      console.error('[GitWatcher] Watcher error:', error);
      const errorMsg = error instanceof Error ? error.message : String(error);
      this.log('ERROR', errorMsg);
      this.emit('error', error);
    });

    this.startWorktreeWatch(repoPath);
    this.startPoll();

    this.emit('watch-started', repoPath);
  }

  /**
   * Stop watching the current repository
   */
  async unwatch(): Promise<void> {
    const watcher = this.watcher;
    const worktree = this.worktreeWatcher;
    if (!watcher && !worktree && !this.pollTimer) return;

    if (DEBUG_GIT_OPERATIONS) {
      console.log('[GitWatcher] Stopping watch on:', this.watchedPath);
    }
    const pathToLog = this.watchedPath || 'unknown';
    this.watcher = null;
    this.worktreeWatcher = null;
    this.watchedPath = null;
    this.stopPoll();
    this.pollInFlight = false;
    if (this.changeDebounceTimer) {
      clearTimeout(this.changeDebounceTimer);
      this.changeDebounceTimer = null;
    }

    await this.log('WATCH_STOP', pathToLog);
    for (const instance of [watcher, worktree]) {
      if (!instance) continue;
      try {
        await instance.close();
      } catch (err) {
        console.error('[GitWatcher] Error closing watcher:', err);
      }
    }
    this.emit('watch-stopped');
  }

  private startWorktreeWatch(repoPath: string): void {
    this.worktreeWatcher = watch(repoPath, {
      persistent: true,
      ignoreInitial: true,
      ignorePermissionErrors: true,
      ignored: (absPath: string) => shouldIgnoreGitWorktreePath(relative(repoPath, absPath)),
      awaitWriteFinish: { stabilityThreshold: 200, pollInterval: 100 },
    });

    const handler = (absPath: string) => this.handleWorktreeChange(absPath);
    this.worktreeWatcher.on('change', handler);
    this.worktreeWatcher.on('add', handler);
    this.worktreeWatcher.on('unlink', handler);
    this.worktreeWatcher.on('error', (error: unknown) => {
      console.error('[GitWatcher] Worktree watcher error:', error);
      const errorMsg = error instanceof Error ? error.message : String(error);
      this.log('ERROR', errorMsg);
    });
  }

  private startPoll(): void {
    this.stopPoll();
    this.pollInFlight = false;
    this.pollTimer = setInterval(() => this.tickPoll(), GIT_STATUS_POLL_MS);
  }

  private tickPoll(): void {
    if (!this.watchedPath || this.pollInFlight) return;
    this.pollInFlight = true;
    this.emit('change', { type: 'poll', path: this.watchedPath });
  }

  /** Call when the status refresh for a poll (or any in-flight status) has finished. */
  endPoll(): void {
    this.pollInFlight = false;
  }

  private stopPoll(): void {
    if (!this.pollTimer) return;
    clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  /**
   * Handle .git/ internal file changes.
   * Debounced — git operations often touch multiple files (e.g. commit updates
   * both index and refs/), so we wait for the dust to settle before
   * emitting a single 'change' event.
   */
  private handleGitInternalChange(absolutePath: string): void {
    if (!this.watchedPath) return;

    const relativePath = relative(this.watchedPath, absolutePath);

    if (DEBUG_GIT_OPERATIONS) {
      console.log(`[GitWatcher] .git change detected: ${relativePath}`);
    }
    this.log('GIT_CHANGE', relativePath);
    this.scheduleChange('git-internal', relativePath);
  }

  private handleWorktreeChange(absolutePath: string): void {
    if (!this.watchedPath) return;
    const relativePath = relative(this.watchedPath, absolutePath);
    if (shouldIgnoreGitWorktreePath(relativePath)) return;
    if (DEBUG_GIT_OPERATIONS) {
      console.log(`[GitWatcher] worktree change detected: ${relativePath}`);
    }
    this.log('WORKTREE_CHANGE', relativePath);
    this.scheduleChange('worktree', relativePath);
  }

  private scheduleChange(type: string, relativePath: string): void {
    if (this.changeDebounceTimer) {
      clearTimeout(this.changeDebounceTimer);
    }
    this.changeDebounceTimer = setTimeout(() => {
      this.changeDebounceTimer = null;
      this.emit('change', { type, path: relativePath });
    }, GIT_WATCH_DEBOUNCE_MS);
  }

  /**
   * Enqueue a git operation to prevent race conditions
   * All git operations should go through this queue
   */
  async queueGitOperation<T>(name: string, operation: () => Promise<T>): Promise<T> {
    return this.queue.enqueue(name, operation);
  }

  /**
   * Get current queue length (for monitoring)
   */
  getQueueLength(): number {
    return this.queue.length;
  }

  /**
   * Check if currently watching a repository
   */
  isWatching(): boolean {
    return this.watcher !== null;
  }

  /**
   * Get the currently watched path
   */
  getWatchedPath(): string | null {
    return this.watchedPath;
  }
}

// Singleton instance
export const gitWatcher = new GitWatcher();
