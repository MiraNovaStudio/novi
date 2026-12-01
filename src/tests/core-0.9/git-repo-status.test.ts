/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { join } from 'path';
import { isGitRepository, normalizeGitCwd } from '../../main/services/git-service';

describe('isGitRepository', () => {
  it('is a repository when .git/HEAD exists, even with a clean working tree', () => {
    const exists = (path: string) => {
      const normalized = path.replace(/\\/g, '/');
      return normalized.endsWith('/.git') || normalized.endsWith('/.git/HEAD');
    };
    expect(isGitRepository('/work/miranova.studio', exists)).toBe(true);
    expect(isGitRepository(join('/work', 'miranova.studio'), exists)).toBe(true);
  });

  it('is not a repository when .git is missing', () => {
    expect(isGitRepository('/home/aeonath', () => false)).toBe(false);
  });

  it('is not a repository when .git exists without HEAD', () => {
    const exists = (path: string) => path.replace(/\\/g, '/').endsWith('/.git');
    expect(isGitRepository('/tmp/not-a-repo', exists)).toBe(false);
  });
});

describe('normalizeGitCwd', () => {
  it('converts Git Bash drive paths on Windows', () => {
    expect(normalizeGitCwd('/c/Users/Aeonath/work/novi', 'win32')).toBe('C:\\Users\\Aeonath\\work\\novi');
    expect(normalizeGitCwd('/c/', 'win32')).toBe('C:\\');
    expect(normalizeGitCwd('C:\\Users\\Aeonath\\work\\novi', 'win32')).toBe('C:\\Users\\Aeonath\\work\\novi');
  });

  it('leaves POSIX paths alone on Linux', () => {
    expect(normalizeGitCwd('/home/aeonath/work/novi', 'linux')).toBe('/home/aeonath/work/novi');
  });
});
