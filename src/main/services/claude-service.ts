/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

/**
 * Claude Code subscription access.
 * Spawns the installed `claude` CLI. Login is the browser OAuth flow from
 * `claude auth login`. Prompts run with API key variables removed.
 */

import { spawn, type ChildProcess } from 'child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { open, readdir, stat } from 'fs/promises';
import { homedir } from 'os';
import { isAbsolute, join, resolve } from 'path';
import { app } from 'electron';
import {
  isSignedInStatus,
  loginUrlFromOutput,
  subscriptionEnv,
} from '../../core/claude-auth';
import { envWithClaudeBinary, resolveClaudeBinary } from '../../core/claude-install';
import {
  CLAUDE_REVIEW_MAX_CHARS,
  claudeProjectDirMatches,
  claudeProjectSlug,
  claudePromptArgs,
  claudeResumeFailed,
  claudeSessionId,
  collectClaudeSessions,
  noteClaudeStreamLine,
  parseClaudeStream,
  reviewFromSnapshot,
  sessionIdFromStream,
  validPendingReviews,
  type ClaudeFileReview,
  type ClaudeReviewBuild,
  type ClaudeSessionInfo,
} from '../../core/claude-edits';
import { getSetting } from '../settings';

export interface ClaudeAuthStatus {
  installed: boolean;
  signedIn: boolean;
  detail: string;
  binary: string;
}

const LOGIN_OUTPUT_LIMIT = 8000;

class ClaudeService {
  private loginChild: ChildProcess | null = null;
  private openedLoginUrl: string | null = null;
  /** One Claude Code conversation per folder, so later prompts remember earlier edits. */
  private sessions = new Map<string, string>();

  private customPath(): string {
    return getSetting<string>('claudeBinaryPath', '') || '';
  }

  binary(): string | null {
    return resolveClaudeBinary({
      customPath: this.customPath(),
      userData: app.getPath('userData'),
      env: process.env,
      exists: existsSync,
      platform: process.platform,
    });
  }

  private childEnv(): NodeJS.ProcessEnv {
    return envWithClaudeBinary(subscriptionEnv(), this.customPath(), app.getPath('userData'), existsSync, process.platform);
  }

  async status(): Promise<ClaudeAuthStatus> {
    const binary = this.binary();
    if (!binary) {
      const missingChoice = this.customPath().trim().length > 0;
      return {
        installed: false,
        signedIn: false,
        binary: '',
        detail: missingChoice
          ? 'That Claude Code file was not found.'
          : 'Claude Code is not installed. Download it in Settings, AI, or choose an existing install.',
      };
    }
    const result = await this.run(binary, ['auth', 'status'], process.cwd(), 20_000);
    const output = `${result.stdout}\n${result.stderr}`.trim();
    const signedIn = isSignedInStatus(output, result.code);
    return {
      installed: true,
      signedIn,
      binary,
      detail: signedIn ? 'Signed in with your Claude subscription.' : (output || 'Not signed in.'),
    };
  }

  startLogin(
    onOutput: (text: string) => void,
    openUrl: (url: string) => void,
  ): { started: boolean; error?: string } {
    if (this.loginChild) return { started: true };
    const binary = this.binary();
    if (!binary) {
      return {
        started: false,
        error: this.customPath().trim()
          ? 'That Claude Code file was not found.'
          : 'Download Claude Code in Settings, AI, or choose an existing install, then sign in.',
      };
    }
    this.openedLoginUrl = null;
    const child = spawn(binary, ['auth', 'login'], {
      env: this.childEnv(),
      windowsHide: true,
      shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(binary),
    });
    this.loginChild = child;
    const emit = (chunk: Buffer | string) => {
      const text = chunk.toString().slice(0, LOGIN_OUTPUT_LIMIT);
      onOutput(text);
      const url = loginUrlFromOutput(text);
      if (url && url !== this.openedLoginUrl) {
        this.openedLoginUrl = url;
        openUrl(url);
      }
    };
    child.stdout?.on('data', emit);
    child.stderr?.on('data', emit);
    child.on('error', (error) => {
      onOutput(error.message);
    });
    child.on('close', (code) => {
      if (this.loginChild === child) this.loginChild = null;
      onOutput(code === 0 ? '\nLogin finished.\n' : `\nLogin ended (${code ?? 'error'}).\n`);
    });
    return { started: true };
  }

  submitLogin(text: string): void {
    const line = text.endsWith('\n') ? text : `${text}\n`;
    this.loginChild?.stdin?.write(line);
  }

  cancelLogin(): void {
    const child = this.loginChild;
    this.loginChild = null;
    child?.kill();
  }

  private sessionKey(cwd: string): string {
    const abs = resolve(cwd);
    return process.platform === 'win32' ? abs.replace(/\\/g, '/').toLowerCase() : abs;
  }

  private async executePrompt(
    binary: string,
    cwd: string,
    prompt: string,
    sessionId: string | null,
  ): Promise<{ result: { code: number | null; stdout: string; stderr: string }; builds: Map<string, ClaudeReviewBuild> }> {
    const builds = new Map<string, ClaudeReviewBuild>();
    let carry = '';
    const absorb = (chunk: string, flush: boolean) => {
      carry += chunk;
      const parts = carry.split('\n');
      if (flush) carry = '';
      else carry = parts.pop() ?? '';
      for (const line of parts) {
        noteClaudeStreamLine(
          line.replace(/\r$/, ''),
          (file) => (isAbsolute(file) ? file : resolve(cwd, file)),
          (absPath) => (process.platform === 'win32' ? absPath.replace(/\\/g, '/').toLowerCase() : absPath),
          builds,
          readClaudeText,
        );
      }
    };
    const result = await this.run(
      binary,
      claudePromptArgs(prompt, sessionId),
      cwd,
      180_000,
      (chunk) => absorb(chunk, false),
    );
    if (carry) absorb('', true);
    return { result, builds };
  }

  async prompt(cwd: string, prompt: string): Promise<{ ok: boolean; text: string; files: string[]; reviews: ClaudeFileReview[] }> {
    const binary = this.binary();
    if (!binary) {
      return { ok: false, text: 'Claude Code is not installed.', files: [], reviews: [] };
    }
    const key = this.sessionKey(cwd);
    let sessionId = this.sessions.get(key) ?? null;
    let { result, builds } = await this.executePrompt(binary, cwd, prompt, sessionId);
    let parsed = parseClaudeStream(result.stdout);
    const resumeOutput = `${result.stderr}\n${result.stdout}`;
    if (sessionId && result.code !== 0 && !parsed.text && claudeResumeFailed(resumeOutput)) {
      this.sessions.delete(key);
      ({ result, builds } = await this.executePrompt(binary, cwd, prompt, null));
      parsed = parseClaudeStream(result.stdout);
    }
    const nextSession = sessionIdFromStream(result.stdout);
    if (nextSession) this.sessions.set(key, nextSession);
    const text = parsed.text || result.stderr.trim();
    const files = new Set(parsed.files.map((file) => (isAbsolute(file) ? file : resolve(cwd, file))));
    const reviews: ClaudeFileReview[] = [];
    for (const build of builds.values()) {
      files.add(build.path);
      if (build.binary) continue;
      const loaded = readClaudeText(build.path);
      if (loaded.binary || loaded.text == null) continue;
      const review = reviewFromSnapshot(build, loaded.text);
      if (review) reviews.push(review);
    }
    if (result.code !== 0 && !parsed.text) {
      return { ok: false, text: text || 'Claude did not answer.', files: [...files], reviews };
    }
    return { ok: result.code === 0, text: text || 'No reply.', files: [...files], reviews };
  }

  /** Sessions Claude Code already wrote for this folder, newest first. */
  async listSessions(cwd: string): Promise<ClaudeSessionInfo[]> {
    try {
      const slug = claudeProjectSlug(resolve(cwd));
      const root = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects');
      const dirs = await readdir(root, { withFileTypes: true });
      const matched = dirs.filter((entry) =>
        entry.isDirectory() && claudeProjectDirMatches(entry.name, slug, process.platform === 'win32'),
      );
      const files: { name: string; mtimeMs: number; jsonl: string }[] = [];
      for (const dir of matched) {
        const folder = join(root, dir.name);
        const names = await readdir(folder);
        for (const name of names) {
          if (!name.toLowerCase().endsWith('.jsonl')) continue;
          const full = join(folder, name);
          const info = await stat(full);
          files.push({ name, mtimeMs: info.mtimeMs, jsonl: await readSessionHead(full, info.size) });
        }
      }
      return collectClaudeSessions(files);
    } catch {
      return [];
    }
  }

  /** The next prompt in this folder continues the chosen session. */
  useSession(cwd: string, sessionId: string): boolean {
    const id = claudeSessionId(sessionId);
    if (!id || !cwd.trim()) return false;
    this.sessions.set(this.sessionKey(cwd), id);
    return true;
  }

  loadPendingReviews(): ClaudeFileReview[] {
    try {
      const file = pendingReviewFile();
      if (!existsSync(file)) return [];
      return validPendingReviews(JSON.parse(readFileSync(file, 'utf8')));
    } catch {
      return [];
    }
  }

  savePendingReviews(value: unknown): void {
    const reviews = validPendingReviews(value);
    const dir = join(homedir(), '.novi');
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(pendingReviewFile(), `${JSON.stringify(reviews)}\n`, 'utf8');
  }

  private run(
    binary: string,
    args: string[],
    cwd: string,
    timeoutMs: number,
    onStdout?: (chunk: string) => void,
  ): Promise<{ code: number | null; stdout: string; stderr: string }> {
    return new Promise((resolve) => {
      let stdout = '';
      let stderr = '';
      let settled = false;
      const child = spawn(binary, args, {
        cwd,
        env: this.childEnv(),
        windowsHide: true,
        shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(binary),
      });
      const finish = (code: number | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ code, stdout, stderr });
      };
      const timer = setTimeout(() => {
        child.kill();
        finish(null);
      }, timeoutMs);
      child.stdout?.on('data', (chunk: Buffer | string) => {
        const text = chunk.toString();
        stdout += text;
        onStdout?.(text);
      });
      child.stderr?.on('data', (chunk: Buffer | string) => { stderr += chunk.toString(); });
      child.on('error', (error) => {
        stderr += error.message;
        finish(null);
      });
      child.on('close', (code) => finish(code));
    });
  }
}

function pendingReviewFile(): string {
  return join(homedir(), '.novi', 'claude-pending.json');
}

async function readSessionHead(filePath: string, size: number): Promise<string> {
  const length = Math.min(size, 262144);
  const handle = await open(filePath, 'r');
  try {
    const buf = Buffer.alloc(length);
    await handle.read(buf, 0, length, 0);
    return buf.toString('utf8');
  } finally {
    await handle.close();
  }
}

function readClaudeText(filePath: string): { text: string | null; existed: boolean; binary: boolean } {
  if (!existsSync(filePath)) return { text: '', existed: false, binary: false };
  try {
    const buf = readFileSync(filePath);
    if (buf.includes(0) || buf.length > CLAUDE_REVIEW_MAX_CHARS) {
      return { text: null, existed: true, binary: true };
    }
    return { text: buf.toString('utf8'), existed: true, binary: false };
  } catch {
    return { text: null, existed: true, binary: false };
  }
}

export const claudeService = new ClaudeService();
