/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

/**
 * Helpers for Claude Code subscription login.
 * Novi uses the Claude Code CLI's browser sign-in (Pro, Max, Team, Enterprise).
 * API key variables are stripped so a stray key cannot bill token usage.
 */

export function subscriptionEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base };
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  return env;
}

export function loginUrlFromOutput(text: string): string | null {
  const clean = text.replace(/\u001b\[[0-9;]*m/g, '');
  const match = clean.match(/https?:\/\/[^\s"'<>]+/);
  if (!match) return null;
  return match[0].replace(/[)\].,>]+$/, '');
}

export function isSignedInStatus(output: string, code: number | null): boolean {
  if (/not logged in|login required|please (?:run |use )?\/login|sign in to continue/i.test(output)) return false;
  if (/"loggedIn"\s*:\s*true/.test(output)) return true;
  if (code === 0 && /logged in|claude\.ai|subscription/i.test(output)) return true;
  return false;
}

/** First fenced block in a Claude reply, without the fence. */
export function firstCodeFence(text: string): string | null {
  const match = text.match(/```[^\n]*\r?\n([\s\S]*?)```/);
  if (!match) return null;
  const body = match[1].replace(/\s+$/, '');
  return body.length > 0 ? body : null;
}

function joinPath(platform: NodeJS.Platform, ...parts: string[]): string {
  const sep = platform === 'win32' ? '\\' : '/';
  return parts.filter(Boolean).join(sep).replace(/[\\/]+/g, sep);
}

export function findClaudeBinary(
  env: NodeJS.ProcessEnv = process.env,
  exists: (path: string) => boolean = () => false,
  platform: NodeJS.Platform = process.platform,
): string | null {
  const sep = platform === 'win32' ? ';' : ':';
  const names = platform === 'win32' ? ['claude.exe', 'claude.cmd', 'claude'] : ['claude'];
  const dirs = (env.PATH || env.Path || '').split(sep).filter(Boolean);
  for (const dir of dirs) {
    if (/\\WindowsApps(\\|$)/i.test(dir) || /\/WindowsApps(\/|$)/i.test(dir)) continue;
    for (const name of names) {
      const candidate = joinPath(platform, dir, name);
      if (exists(candidate)) return candidate;
    }
  }
  const home = env.USERPROFILE || env.HOME || '';
  const appData = env.APPDATA || '';
  const fallbacks = platform === 'win32'
    ? [
        joinPath(platform, home, '.local', 'bin', 'claude.exe'),
        joinPath(platform, appData, 'npm', 'claude.cmd'),
        joinPath(platform, home, 'AppData', 'Roaming', 'npm', 'claude.cmd'),
      ]
    : [
        joinPath(platform, home, '.local', 'bin', 'claude'),
        '/usr/local/bin/claude',
        '/usr/bin/claude',
      ];
  for (const candidate of fallbacks) {
    if (candidate && exists(candidate)) return candidate;
  }
  return null;
}
