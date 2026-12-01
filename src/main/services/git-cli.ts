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
