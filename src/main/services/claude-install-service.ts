/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

/**
 * Downloads the official Claude Code binary into Novi's user-data folder.
 */

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { app } from 'electron';
import {
  installClaudeRelease,
  readClaudeInstallStatus,
  type ClaudeDownloadIo,
  type ClaudeInstallStatus,
} from '../../core/claude-install';

function fetchText(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = request(url, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        fetchText(res.headers.location).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`Claude Code download failed (${res.statusCode ?? 'network'}).`));
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  });
}

function downloadFile(url: string, dest: string, onProgress: (received: number, total: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = request(url, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        downloadFile(res.headers.location, dest, onProgress).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`Claude Code download failed (${res.statusCode ?? 'network'}).`));
        return;
      }
      const total = Number(res.headers['content-length'] || 0);
      let received = 0;
      let lastEmit = 0;
      const file = createWriteStream(dest);
      res.on('data', (chunk: Buffer) => {
        received += chunk.length;
        const now = Date.now();
        if (now - lastEmit > 400) {
          lastEmit = now;
          onProgress(received, total);
        }
      });
      res.pipe(file);
      file.on('finish', () => file.close(() => resolve()));
      file.on('error', reject);
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  });
}

function sha256(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function realIo(): ClaudeDownloadIo {
  return {
    userData: () => app.getPath('userData'),
    platform: process.platform,
    arch: process.arch,
    fetchText,
    download: downloadFile,
    sha256,
    exists: existsSync,
    mkdir: (dir) => mkdirSync(dir, { recursive: true }),
    rename: (from, to) => renameSync(from, to),
    remove: (path) => rmSync(path, { force: true }),
    writeText: (path, text) => writeFileSync(path, text, 'utf8'),
    readText: (path) => {
      try { return readFileSync(path, 'utf8'); } catch { return null; }
    },
    chmod: (path) => {
      if (process.platform !== 'win32') chmodSync(path, 0o755);
    },
  };
}

class ClaudeInstallService {
  private running: Promise<ClaudeInstallStatus> | null = null;

  status(): ClaudeInstallStatus {
    return readClaudeInstallStatus(realIo());
  }

  install(onProgress: (received: number, total: number) => void): Promise<ClaudeInstallStatus> {
    if (this.running) return this.running;
    this.running = installClaudeRelease(realIo(), onProgress).finally(() => {
      this.running = null;
    });
    return this.running;
  }
}

export const claudeInstallService = new ClaudeInstallService();
