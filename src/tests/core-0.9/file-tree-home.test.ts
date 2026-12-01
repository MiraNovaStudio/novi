/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { FileTree } from '../../renderer/components/FileTree';
import type { DirectoryEntry } from '../../types/global';

const USER_HOME = 'C:\\Users\\aeonath';

const mockApi = {
  readDirectory: jest.fn<Promise<DirectoryEntry[]>, [string]>(),
  selectDirectory: jest.fn<Promise<string | null>, []>(),
  getHomeDirectory: jest.fn<Promise<string>, []>(),
};

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('FileTree home empty state', () => {
  let container: HTMLDivElement;
  let fileTree: FileTree;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    (window as unknown as { api: typeof mockApi }).api = mockApi;
    jest.clearAllMocks();
    mockApi.getHomeDirectory.mockResolvedValue(USER_HOME);
    mockApi.readDirectory.mockImplementation(async (dir: string) => {
      if (dir === USER_HOME) {
        return [{ name: 'Documents', path: `${USER_HOME}\\Documents`, type: 'directory', isDirectory: true, size: 0 }];
      }
      if (dir === '/repo') {
        return [{ name: 'src', path: '/repo/src', type: 'directory', isDirectory: true, size: 0 }];
      }
      return [];
    });
  });

  afterEach(() => {
    fileTree?.destroy();
    container.remove();
  });

  it('defaults to the user home directory with the folder button and home icon', async () => {
    fileTree = new FileTree({ driveFileWatcher: false, showOpenFolder: true });
    fileTree.mount(container);
    await flush();

    expect(mockApi.getHomeDirectory).toHaveBeenCalled();
    expect(mockApi.readDirectory).toHaveBeenCalledWith(USER_HOME);
    expect(container.textContent).toContain('Documents');
    expect(container.textContent).not.toContain('Select a directory');
    const folder = Array.from(container.querySelectorAll('button')).find((button) => button.title === 'Open Folder');
    expect(folder).toBeDefined();
    expect(folder?.textContent).toBe('\ud83d\udcc2');
    const home = container.querySelector('[aria-label="Home file tree"]') as HTMLElement;
    expect(home).toBeTruthy();
    expect(home.textContent).toBe('\u2302');
    expect(home.style.color).toBe('rgb(115, 201, 145)');
    expect(home.style.display).not.toBe('none');
    expect(home.style.right).toBe('26px');
  });

  it('hides the home icon when the tree is not the home file tree', () => {
    fileTree = new FileTree({ driveFileWatcher: false, showOpenFolder: true });
    fileTree.mount(container);
    fileTree.setShowOpenFolder(false);
    const home = container.querySelector('[aria-label="Home file tree"]') as HTMLElement;
    expect(home.style.display).toBe('none');
  });

  it('returns to the user home directory when displayRoot is unset', async () => {
    fileTree = new FileTree({ driveFileWatcher: false, showOpenFolder: true });
    fileTree.mount(container);
    fileTree.displayRoot = '/repo';
    await flush();
    expect(container.textContent).toContain('src');

    fileTree.displayRoot = null;
    await flush();
    expect(container.textContent).toContain('Documents');
    expect(container.textContent).not.toContain('src');
    expect(container.textContent).not.toContain('Select a directory');
  });
});
