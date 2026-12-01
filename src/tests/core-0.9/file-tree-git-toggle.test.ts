/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { FileTree, gitToggleButtonColor } from '../../renderer/components/FileTree';
import { appState } from '../../renderer/core/app-state';
import type { DirectoryEntry, GitStatus } from '../../types/global';

const ROOT = '/repo';
const mockApi = {
  readDirectory: jest.fn<Promise<DirectoryEntry[]>, [string]>(),
};

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function gitBtn(container: HTMLElement): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll('button')).find((b) => b.title === 'Toggle Git View') as HTMLButtonElement | undefined;
}

function status(files: GitStatus['files']): GitStatus {
  return { isRepo: true, branch: 'main', files, ahead: 0, behind: 0 };
}

describe('gitToggleButtonColor', () => {
  it('is default when the tree is clean', () => {
    expect(gitToggleButtonColor(status([]))).toBe('#cccccc');
  });

  it('is green when a file still needs to be staged', () => {
    expect(gitToggleButtonColor(status([
      { path: 'new.ts', status: 'untracked', staged: false },
    ]))).toBe('#73c991');
  });

  it('is dark green when every change is staged and waiting for a commit', () => {
    expect(gitToggleButtonColor(status([
      { path: 'a.ts', status: 'modified', staged: true },
    ]))).toBe('#237a46');
  });

  it('stays green when some files are staged and others are not', () => {
    expect(gitToggleButtonColor(status([
      { path: 'a.ts', status: 'modified', staged: true },
      { path: 'b.ts', status: 'untracked', staged: false },
    ]))).toBe('#73c991');
  });
});

describe('FileTree git toggle color', () => {
  let container: HTMLDivElement;
  let fileTree: FileTree;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    (window as unknown as { api: typeof mockApi }).api = mockApi;
    mockApi.readDirectory.mockResolvedValue([]);
    appState.gitStatus = null;
  });

  afterEach(() => {
    fileTree?.destroy();
    container.remove();
    appState.gitStatus = null;
  });

  async function mount(): Promise<void> {
    fileTree = new FileTree({
      initialPath: ROOT,
      driveFileWatcher: false,
      showGitToggle: true,
      onToggleGit: () => {},
    });
    fileTree.mount(container);
    await flush();
  }

  it('colors the + green when the repo has unstaged files', async () => {
    await mount();
    appState.gitStatus = status([{ path: 'new.ts', status: 'untracked', staged: false }]);
    await flush();
    expect(gitBtn(container)?.style.color).toBe('rgb(115, 201, 145)');
  });

  it('colors the + dark green when all files are staged', async () => {
    await mount();
    appState.gitStatus = status([{ path: 'a.ts', status: 'added', staged: true }]);
    await flush();
    expect(gitBtn(container)?.style.color).toBe('rgb(35, 122, 70)');
  });

  it('uses the default color when the working tree is clean', async () => {
    await mount();
    appState.gitStatus = status([]);
    await flush();
    expect(gitBtn(container)?.style.color).toBe('rgb(204, 204, 204)');
  });

  it('shows the branch name in the footer without an ahead/behind count', async () => {
    await mount();
    appState.gitStatus = { isRepo: true, branch: 'main', files: [], ahead: 1, behind: 2 };
    await flush();
    expect(container.textContent).toContain('main');
    expect(container.textContent).not.toContain('\u21911');
    expect(container.textContent).not.toContain('\u21932');
    expect(container.innerHTML).not.toContain('#007acc');
  });
});
