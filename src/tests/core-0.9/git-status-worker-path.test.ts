/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { join, sep } from 'path';
import { resolveGitStatusWorkerPath } from '../../main/services/git-service';

describe('resolveGitStatusWorkerPath', () => {
  it('uses the sibling script when not inside app.asar', () => {
    const dir = join('dist', 'main', 'services');
    expect(resolveGitStatusWorkerPath(dir, () => false)).toBe(join(dir, 'git-status-worker.js'));
  });

  it('rewrites app.asar to app.asar.unpacked when that file exists', () => {
    const dir = ['', 'opt', 'Novi', 'resources', 'app.asar', 'dist', 'main', 'services'].join(sep);
    const unpacked = ['', 'opt', 'Novi', 'resources', 'app.asar.unpacked', 'dist', 'main', 'services', 'git-status-worker.js'].join(sep);
    expect(resolveGitStatusWorkerPath(dir, (path) => path === unpacked)).toBe(unpacked);
  });
});
