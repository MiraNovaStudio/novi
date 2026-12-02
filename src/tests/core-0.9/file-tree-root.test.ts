/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { adoptFileTreeRoot, resolveFileTreeDisplayRoot, resolveHomeFileTreeRoot } from '../../renderer/components/file-tree-root';

describe('resolveFileTreeDisplayRoot', () => {
  it('uses the home folder for the welcome screen and when no tab is active', () => {
    expect(resolveFileTreeDisplayRoot({
      singleFileTree: false,
      homeRoot: '/home/project',
      activeType: null,
    })).toEqual({ root: '/home/project', isHomeTree: true });
  });

  it('defaults the home tree to the user home when no folder has been chosen', () => {
    expect(resolveHomeFileTreeRoot(null, 'C:\\Users\\aeonath')).toBe('C:\\Users\\aeonath');
    expect(resolveFileTreeDisplayRoot({
      singleFileTree: false,
      homeRoot: resolveHomeFileTreeRoot(null, 'C:\\Users\\aeonath'),
      activeType: null,
    })).toEqual({ root: 'C:\\Users\\aeonath', isHomeTree: true });
  });

  it('keeps a chosen home folder instead of the user home', () => {
    expect(resolveHomeFileTreeRoot('/home/project', 'C:\\Users\\aeonath')).toBe('/home/project');
  });

  it('uses the home tree for a new or opened editor file with no inherited root', () => {
    expect(resolveFileTreeDisplayRoot({
      singleFileTree: false,
      homeRoot: '/home/project',
      activeType: 'file',
    })).toEqual({ root: '/home/project', isHomeTree: true });
  });

  it('keeps a file opened from the terminal tree on that tree, not the home tree', () => {
    expect(resolveFileTreeDisplayRoot({
      singleFileTree: false,
      homeRoot: 'C:\\Users\\aeonath',
      activeType: 'file',
      fileTabRoot: 'C:\\Users\\aeonath\\work\\novi',
    })).toEqual({ root: 'C:\\Users\\aeonath\\work\\novi', isHomeTree: false });
  });

  it('keeps a file tab on the terminal tree it was opened from', () => {
    expect(resolveFileTreeDisplayRoot({
      singleFileTree: false,
      homeRoot: '/home/project',
      activeType: 'file',
      fileTabRoot: '/repo/src',
    })).toEqual({ root: '/repo/src', isHomeTree: false });
  });

  it('follows the terminal cwd when Terminal follows tree is on', () => {
    expect(resolveFileTreeDisplayRoot({
      singleFileTree: false,
      homeRoot: '/home/project',
      activeType: 'terminal',
      terminalRoot: '/tmp/work',
    })).toEqual({ root: '/tmp/work', isHomeTree: false });
  });

  it('keeps the project tree when a file inside it is selected', () => {
    expect(adoptFileTreeRoot({
      homeRoot: 'C:\\Users\\aeonath',
      boundRoot: null,
      visibleRoot: 'C:\\Users\\aeonath\\work\\miranova-blog',
      filePath: 'C:\\Users\\aeonath\\work\\miranova-blog\\README.md',
      ignoreCase: true,
    })).toBe('C:\\Users\\aeonath\\work\\miranova-blog');
  });

  it('does not replace a project tree the file tab already has', () => {
    expect(adoptFileTreeRoot({
      homeRoot: '/home/me',
      boundRoot: '/work/other',
      visibleRoot: '/work/blog',
      filePath: '/work/blog/README.md',
      ignoreCase: false,
    })).toBeNull();
  });

  it('leaves the home tree alone when the file is not in the folder on screen', () => {
    expect(adoptFileTreeRoot({
      homeRoot: '/home/me',
      boundRoot: null,
      visibleRoot: '/work/blog',
      filePath: '/tmp/notes.txt',
      ignoreCase: false,
    })).toBeNull();
  });

  it('uses only the home tree when Terminal follows tree is off, including terminals', () => {
    expect(resolveFileTreeDisplayRoot({
      singleFileTree: true,
      homeRoot: '/home/project',
      activeType: 'terminal',
      terminalRoot: '/tmp/work',
      fileTabRoot: '/repo/src',
    })).toEqual({ root: '/home/project', isHomeTree: true });
  });
});
