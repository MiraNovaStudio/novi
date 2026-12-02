/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import {
  claudeBinaryUrl,
  claudeReleasePlatform,
  checksumMatches,
  envWithClaudeBinary,
  installClaudeRelease,
  noviClaudeBinaryPath,
  parseClaudeManifest,
  prependPathEntry,
  readClaudeInstallStatus,
  resolveClaudeBinary,
  type ClaudeDownloadIo,
} from '../../core/claude-install';

function memoryIo(files: Map<string, string>): ClaudeDownloadIo & { downloaded: string } {
  const state = { downloaded: '' };
  const io: ClaudeDownloadIo & { downloaded: string } = {
    userData: () => 'C:\\Novi',
    platform: 'win32',
    arch: 'x64',
    downloaded: '',
    fetchText: async (url: string) => {
      if (url.endsWith('/latest')) return '2.1.334\n';
      return JSON.stringify({
        version: '2.1.334',
        platforms: { 'win32-x64': { binary: 'claude.exe', checksum: 'abc', size: 4 } },
      });
    },
    download: async (url, dest) => {
      state.downloaded = url;
      io.downloaded = url;
      files.set(dest, 'bin');
    },
    sha256: async () => 'abc',
    exists: (path) => files.has(path),
    mkdir: () => {},
    rename: (from, to) => {
      files.set(to, files.get(from) || '');
      files.delete(from);
    },
    remove: (path) => { files.delete(path); },
    writeText: (path, text) => { files.set(path, text); },
    readText: (path) => files.get(path) ?? null,
    chmod: () => {},
  };
  return io;
}

describe('claude install', () => {
  it('picks the official binary for this platform', () => {
    expect(claudeReleasePlatform('win32', 'x64')).toBe('win32-x64');
    expect(claudeReleasePlatform('linux', 'arm')).toBeNull();
    expect(claudeBinaryUrl('2.1.334', 'win32-x64', 'claude.exe'))
      .toBe('https://downloads.claude.ai/claude-code-releases/2.1.334/win32-x64/claude.exe');
  });

  it('puts Novi\'s Claude folder at the front of PATH once', () => {
    const once = prependPathEntry('C:\\Windows;C:\\bin', 'C:\\Novi\\claude', 'win32');
    expect(once).toBe('C:\\Novi\\claude;C:\\Windows;C:\\bin');
    expect(prependPathEntry(once, 'C:\\Novi\\claude', 'win32')).toBe(once);
  });

  it('downloads the manifest binary into Novi\'s folder and checks the checksum', async () => {
    const files = new Map<string, string>();
    const io = memoryIo(files);
    const status = await installClaudeRelease(io, () => {});
    expect(io.downloaded).toContain('/2.1.334/win32-x64/claude.exe');
    expect(status).toEqual({
      installed: true,
      path: noviClaudeBinaryPath('C:\\Novi', 'win32'),
      version: '2.1.334',
    });
    expect(readClaudeInstallStatus(io).installed).toBe(true);
  });

  it('uses a chosen Claude Code ahead of Novi\'s download', () => {
    const chosen = 'C:\\Tools\\claude.exe';
    const exists = (path: string) => path === chosen || path.endsWith('\\claude\\claude.exe');
    expect(resolveClaudeBinary({
      customPath: chosen,
      userData: 'C:\\Novi',
      env: { PATH: '' },
      exists,
      platform: 'win32',
    })).toBe(chosen);
    expect(resolveClaudeBinary({
      customPath: 'C:\\missing\\claude.exe',
      userData: 'C:\\Novi',
      env: { PATH: '' },
      exists,
      platform: 'win32',
    })).toBeNull();
    const env = envWithClaudeBinary({ PATH: 'C:\\Windows' }, chosen, 'C:\\Novi', exists, 'win32');
    expect(env.PATH).toBe('C:\\Tools;C:\\Windows');
  });

  it('rejects a binary whose checksum does not match the manifest', async () => {
    const io = memoryIo(new Map());
    io.sha256 = async () => 'nope';
    await expect(installClaudeRelease(io, () => {})).rejects.toThrow(/checksum/);
    expect(parseClaudeManifest('{"version":"1","platforms":{}}').version).toBe('1');
    expect(checksumMatches('ABC', 'abc')).toBe(true);
  });
});
