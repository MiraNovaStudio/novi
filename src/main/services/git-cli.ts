/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

type FileStatus = 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'staged';

const STATUS_MAP: Record<string, FileStatus> = {
  M: 'modified',
  A: 'added',
  D: 'deleted',
  R: 'renamed',
  C: 'renamed',
  U: 'modified',
};

/** git --no-optional-locks status … never updates the index (avoids racing native git). */
export const GIT_STATUS_ARGS = ['--no-optional-locks', 'status', '--porcelain=v1', '--branch', '-uall'];

export function parseGitStatusPorcelain(output: string): {
  isRepo: true;
  branch: string | null;
  files: Array<{ path: string; status: FileStatus; staged: boolean }>;
  ahead: number;
  behind: number;
} {
  const files: Array<{ path: string; status: FileStatus; staged: boolean }> = [];
  let branch: string | null = null;
  let ahead = 0;
  let behind = 0;

  for (const raw of output.split(/\r?\n/)) {
    if (!raw) continue;
    if (raw.startsWith('## ')) {
      const header = raw.slice(3);
      const aheadMatch = header.match(/ahead (\d+)/);
      const behindMatch = header.match(/behind (\d+)/);
      if (aheadMatch) ahead = Number(aheadMatch[1]);
      if (behindMatch) behind = Number(behindMatch[1]);
      if (/^HEAD \(no branch\)/.test(header)) {
        branch = null;
      } else {
        const name = header.replace(/^No commits yet on /, '').split('...')[0].split(' ')[0];
        branch = name || null;
      }
      continue;
    }
    if (raw.length < 2) continue;
    const stagedChar = raw[0];
    const unstagedChar = raw[1];
    const pathPart = raw.slice(3);
    const filepath = (pathPart.includes(' -> ') ? pathPart.slice(pathPart.lastIndexOf(' -> ') + 4) : pathPart).replace(/^"|"$/g, '');
    if (!filepath) continue;

    if (stagedChar === '?' && unstagedChar === '?') {
      files.push({ path: filepath, status: 'untracked', staged: false });
      continue;
    }
    if (stagedChar !== ' ' && stagedChar !== '?' && stagedChar !== '!') {
      files.push({ path: filepath, status: STATUS_MAP[stagedChar] || 'modified', staged: true });
    }
    if (unstagedChar !== ' ' && unstagedChar !== '?' && unstagedChar !== '!') {
      files.push({ path: filepath, status: STATUS_MAP[unstagedChar] || 'modified', staged: false });
    }
  }

  return { isRepo: true, branch, files, ahead, behind };
}

function countFilesUpdated(text: string): number {
  const stat = text.match(/(\d+) files? changed/);
  if (stat) return Number(stat[1]);
  return [...text.matchAll(/^ .+ +\|/gm)].length;
}

/** Remote-tracking branches created, moved, or pruned — never tags. */
function countRemoteBranches(text: string): number {
  const names = new Set<string>();
  for (const match of text.matchAll(/->\s+(?:refs\/remotes\/)?origin\/(\S+)/g)) {
    names.add(match[1].replace(/,+$/, ''));
  }
  return names.size;
}

function countPhrase(n: number, one: string, many: string): string {
  return n === 1 ? `1 ${one}` : `${n} ${many}`;
}

/**
 * Short pull status lines for the Git panel. Shown one at a time.
 * Never lists files or branch names.
 */
export function summarizeGitPullMessages(text: string): string[] {
  const raw = text.replace(/\r/g, '').trim();
  const files = countFilesUpdated(raw);
  const remotes = countRemoteBranches(raw);
  const parts: string[] = [];

  if (files > 0) {
    parts.push(countPhrase(files, 'file updated', 'files updated'));
  } else if (/already up to date/i.test(raw) || !raw) {
    parts.push('Already up to date');
  } else if (/fast-forward|merge made by/i.test(raw) || remotes === 0) {
    parts.push('Pull complete');
  }

  if (remotes > 0) {
    parts.push(countPhrase(remotes, 'remote branch updated', 'remote branches updated'));
  }

  if (parts.length === 0) return ['Already up to date.'];
  return parts.map((part) => (part.endsWith('.') ? part : `${part}.`));
}

export function summarizeGitPullOutput(text: string): string {
  return summarizeGitPullMessages(text).join(' ');
}

export const GIT_BRANCH_LIST_ARGS = ['--no-optional-locks', 'branch', '--format=%(refname:short)'];
export const GIT_REMOTE_BRANCH_LIST_ARGS = ['--no-optional-locks', 'branch', '-r', '--format=%(refname:short)'];
export const GIT_BRANCH_CURRENT_ARGS = ['--no-optional-locks', 'branch', '--show-current'];
export const GIT_DEFAULT_BRANCH_ARGS = ['--no-optional-locks', 'symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD'];

export function parseGitBranchList(output: string): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const raw of output.split(/\r?\n/)) {
    const name = raw.replace(/^\*\s+/, '').trim();
    if (!name || name === 'HEAD' || name.startsWith('(')) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  return names;
}

export function parseGitRemoteBranchList(output: string): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const raw of output.split(/\r?\n/)) {
    const name = raw.replace(/^\*\s+/, '').split('->')[0].trim();
    if (!name || name.endsWith('/HEAD')) continue;
    // Bare remote names like "origin" are not branches and cannot be checked out.
    if (!parseRemoteTrackingRef(name)) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  return names;
}

/** `origin/feature/foo` → `{ remote: 'origin', branch: 'feature/foo' }`. */
export function parseRemoteTrackingRef(name: string): { remote: string; branch: string } | null {
  const slash = name.indexOf('/');
  if (slash <= 0 || slash === name.length - 1) return null;
  return { remote: name.slice(0, slash), branch: name.slice(slash + 1) };
}

export function parseDefaultBranch(ref: string): string | null {
  const trimmed = ref.trim();
  if (!trimmed) return null;
  const short = trimmed.replace(/^refs\/remotes\/[^/]+\//, '').replace(/^origin\//, '');
  return short || null;
}

export function filterGitBranches(branches: string[], query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return branches;
  return branches.filter((name) => name.toLowerCase().includes(q));
}

export function isValidGitBranchName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 255) return false;
  if (trimmed === '.' || trimmed === '..') return false;
  if (/^-/.test(trimmed)) return false;
  if (/\s/.test(trimmed)) return false;
  if (/[\x00-\x1f~^:?*\[\\]/.test(trimmed)) return false;
  if (trimmed.includes('..') || trimmed.includes('@{') || trimmed.includes('//')) return false;
  if (trimmed.startsWith('/') || trimmed.endsWith('/') || trimmed.endsWith('.')) return false;
  if (trimmed.endsWith('.lock')) return false;
  if (/^HEAD$/i.test(trimmed)) return false;
  return true;
}

export function gitCommandError(stderr: string, stdout: string, fallback: string): string {
  const text = `${stderr}\n${stdout}`.replace(/\r/g, '');
  const please = text.match(/Please commit your changes[^\n]*/);
  if (please) return please[0].trim();
  const fatals = [...text.matchAll(/^(?:fatal|error):\s*(.+)$/gim)].map((m) => m[1].trim()).filter(Boolean);
  if (fatals.length > 0) return fatals[fatals.length - 1];
  const line = text.split('\n').map((part) => part.trim()).find(Boolean);
  return line || fallback;
}
