/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

/**
 * Download the official Claude Code binary into Novi's own folder.
 * The binary is the unmodified build from downloads.claude.ai.
 */

import { findClaudeBinary } from './claude-auth';

export const CLAUDE_RELEASES_URL = 'https://downloads.claude.ai/claude-code-releases';

export interface ClaudeManifestPlatform {
  binary: string;
  checksum: string;
  size: number;
}

export interface ClaudeManifest {
  version: string;
  platforms: Record<string, ClaudeManifestPlatform>;
}

export interface ClaudeInstallStatus {
  installed: boolean;
  path: string;
  version: string | null;
}

export interface ClaudeDownloadIo {
  userData(): string;
  platform: NodeJS.Platform;
  arch: string;
  fetchText(url: string): Promise<string>;
  download(url: string, dest: string, onProgress: (received: number, total: number) => void): Promise<void>;
  sha256(file: string): Promise<string>;
  exists(path: string): boolean;
  mkdir(path: string): void;
  rename(from: string, to: string): void;
  remove(path: string): void;
  writeText(path: string, text: string): void;
  readText(path: string): string | null;
  chmod(path: string): void;
}

export function claudeReleasePlatform(platform: NodeJS.Platform, arch: string): string | null {
  if ((platform === 'win32' || platform === 'darwin' || platform === 'linux') && (arch === 'x64' || arch === 'arm64')) {
    return `${platform}-${arch}`;
  }
  return null;
}

export function claudeBinaryFileName(platform: NodeJS.Platform): string {
  return platform === 'win32' ? 'claude.exe' : 'claude';
}

export function joinInstallPath(platform: NodeJS.Platform, ...parts: string[]): string {
  const sep = platform === 'win32' ? '\\' : '/';
  return parts.filter(Boolean).join(sep).replace(/[\\/]+/g, sep);
}

export function claudeInstallDir(userData: string, platform: NodeJS.Platform): string {
  return joinInstallPath(platform, userData, 'claude');
}

export function noviClaudeBinaryPath(userData: string, platform: NodeJS.Platform): string {
  return joinInstallPath(platform, claudeInstallDir(userData, platform), claudeBinaryFileName(platform));
}

export function claudeVersionFilePath(userData: string, platform: NodeJS.Platform): string {
  return joinInstallPath(platform, claudeInstallDir(userData, platform), 'version.txt');
}

export function claudeBinaryUrl(version: string, platformKey: string, binary: string): string {
  return `${CLAUDE_RELEASES_URL}/${version}/${platformKey}/${binary}`;
}

export function parseClaudeManifest(text: string): ClaudeManifest {
  const parsed = JSON.parse(text) as ClaudeManifest;
  if (!parsed || typeof parsed.version !== 'string' || !parsed.platforms) {
    throw new Error('Claude Code manifest is missing a version.');
  }
  return parsed;
}

export function checksumMatches(actual: string, expected: string): boolean {
  return actual.trim().toLowerCase() === expected.trim().toLowerCase();
}

export function prependPathEntry(pathValue: string | undefined, dir: string, platform: NodeJS.Platform): string {
  const sep = platform === 'win32' ? ';' : ':';
  const key = (entry: string) => {
    const trimmed = entry.replace(/[\\/]+$/, '');
    return platform === 'win32' ? trimmed.toLowerCase() : trimmed;
  };
  const want = key(dir);
  const rest = (pathValue || '').split(sep).filter((entry) => entry && key(entry) !== want);
  return [dir, ...rest].join(sep);
}

export function parentDir(filePath: string): string {
  const normalized = filePath.replace(/[\\/]+$/, '');
  const cut = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  if (cut <= 0) return '';
  return normalized.slice(0, cut);
}

export function resolveClaudeBinary(options: {
  customPath: string;
  userData: string;
  env: NodeJS.ProcessEnv;
  exists: (path: string) => boolean;
  platform: NodeJS.Platform;
}): string | null {
  const custom = options.customPath.trim();
  if (custom) return options.exists(custom) ? custom : null;
  const managed = noviClaudeBinaryPath(options.userData, options.platform);
  if (options.exists(managed)) return managed;
  return findClaudeBinary(options.env, options.exists, options.platform);
}

export function envWithClaudeBinary(
  env: NodeJS.ProcessEnv,
  customPath: string,
  userData: string,
  exists: (path: string) => boolean,
  platform: NodeJS.Platform,
): NodeJS.ProcessEnv {
  const binary = resolveClaudeBinary({ customPath, userData, env, exists, platform });
  const dir = binary ? parentDir(binary) : '';
  if (!dir) return env;
  const next = prependPathEntry(env.PATH || env.Path, dir, platform);
  return { ...env, PATH: next, Path: next };
}

export function readClaudeInstallStatus(io: Pick<ClaudeDownloadIo, 'userData' | 'platform' | 'exists' | 'readText'>): ClaudeInstallStatus {
  const path = noviClaudeBinaryPath(io.userData(), io.platform);
  const installed = io.exists(path);
  const version = installed ? io.readText(claudeVersionFilePath(io.userData(), io.platform))?.trim() || null : null;
  return { installed, path, version };
}

export async function installClaudeRelease(
  io: ClaudeDownloadIo,
  onProgress: (received: number, total: number) => void,
): Promise<ClaudeInstallStatus> {
  const platformKey = claudeReleasePlatform(io.platform, io.arch);
  if (!platformKey) throw new Error(`Claude Code has no build for ${io.platform} ${io.arch}.`);
  const version = (await io.fetchText(`${CLAUDE_RELEASES_URL}/latest`)).trim();
  const manifest = parseClaudeManifest(await io.fetchText(`${CLAUDE_RELEASES_URL}/${version}/manifest.json`));
  const entry = manifest.platforms[platformKey];
  if (!entry?.binary || !entry.checksum) throw new Error(`Claude Code has no ${platformKey} binary in the manifest.`);
  const dir = claudeInstallDir(io.userData(), io.platform);
  const finalPath = noviClaudeBinaryPath(io.userData(), io.platform);
  const partial = `${finalPath}.partial`;
  io.mkdir(dir);
  onProgress(0, entry.size || 0);
  await io.download(claudeBinaryUrl(version, platformKey, entry.binary), partial, onProgress);
  const actual = await io.sha256(partial);
  if (!checksumMatches(actual, entry.checksum)) {
    io.remove(partial);
    throw new Error('Downloaded Claude Code did not match the published checksum.');
  }
  io.rename(partial, finalPath);
  io.chmod(finalPath);
  io.writeText(claudeVersionFilePath(io.userData(), io.platform), `${version}\n`);
  onProgress(entry.size || 0, entry.size || 0);
  return { installed: true, path: finalPath, version };
}
