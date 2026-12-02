/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import {
  subscriptionEnv,
  loginUrlFromOutput,
  isSignedInStatus,
  firstCodeFence,
  findClaudeBinary,
} from '../../core/claude-auth';

describe('claude subscription auth', () => {
  it('strips API key variables so a subscription login is not billed as tokens', () => {
    const env = subscriptionEnv({
      ANTHROPIC_API_KEY: 'sk-ant-secret',
      ANTHROPIC_AUTH_TOKEN: 'token',
      PATH: 'C:\\bin',
    });
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.ANTHROPIC_AUTH_TOKEN).toBeUndefined();
    expect(env.PATH).toBe('C:\\bin');
  });

  it('reads the browser login URL out of CLI output', () => {
    expect(loginUrlFromOutput('Open https://claude.ai/login?code=abc).')).toBe('https://claude.ai/login?code=abc');
    expect(loginUrlFromOutput('Open \u001b[36mhttps://claude.ai/login\u001b[0m now')).toBe('https://claude.ai/login');
    expect(loginUrlFromOutput('no link here')).toBeNull();
  });

  it('treats a logged-in status as the subscription and a login prompt as signed out', () => {
    expect(isSignedInStatus('{"loggedIn":true}', 0)).toBe(true);
    expect(isSignedInStatus('You are logged in to claude.ai', 0)).toBe(true);
    expect(isSignedInStatus('Not logged in. Please run /login', 1)).toBe(false);
    expect(isSignedInStatus('', 1)).toBe(false);
  });

  it('returns the first fenced code block', () => {
    expect(firstCodeFence('Here:\n```ts\nconst n = 1;\n```\n')).toBe('const n = 1;');
    expect(firstCodeFence('no code')).toBeNull();
  });

  it('finds claude.exe on PATH and skips the WindowsApps stub', () => {
    const found = findClaudeBinary(
      { PATH: 'C:\\WindowsApps;C:\\Users\\me\\.local\\bin' },
      (path) => path === 'C:\\Users\\me\\.local\\bin\\claude.exe',
      'win32',
    );
    expect(found).toBe('C:\\Users\\me\\.local\\bin\\claude.exe');
  });

  it('returns null when Claude Code is not installed', () => {
    expect(findClaudeBinary({ PATH: '' }, () => false, 'linux')).toBeNull();
  });
});
