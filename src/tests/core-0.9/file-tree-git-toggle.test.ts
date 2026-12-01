/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { FileTree, gitToggleButtonColor, shouldShowGitToggleButton } from '../../renderer/components/FileTree';
import { appState } from '../../renderer/core/app-state';
import type { DirectoryEntry, GitStatus } from '../../types/global';

const ROOT = '/repo';
const mockApi = {
  readDirectory: jest.fn<Promise<DirectoryEntry[]>, [string]>(),
  gitIsRepository: jest.fn<Promise<boolean>, [string]>(),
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

describe('shouldShowGitToggleButton', () => {
  it('shows the + while git status is still loading', () => {
    expect(shouldShowGitToggleButton(true, '/repo', null)).toBe(true);
  });

  it('shows the + in a confirmed repository', () => {
    expect(shouldShowGitToggleButton(true, '/repo', status([]))).toBe(true);
  });

  it('hides the + when status says this folder is not a repository', () => {
    expect(shouldShowGitToggleButton(true, '/home', {
      isRepo: false, branch: null, files: [], ahead: 0, behind: 0,
    })).toBe(false);
  });

  it('hides the + when git support is off or there is no tree root', () => {
    expect(shouldShowGitToggleButton(false, '/repo', status([]))).toBe(false);
    expect(shouldShowGitToggleButton(true, null, status([]))).toBe(false);
  });

  it('shows the + when .git is present even if status said it was not a repo', () => {
    expect(shouldShowGitToggleButton(true, '/repo', {
      isRepo: false, branch: null, files: [], ahead: 0, behind: 0,
    }, true)).toBe(true);
  });

  it('hides the + when the .git probe says the folder is not a repo', () => {
    expect(shouldShowGitToggleButton(true, '/repo', status([]), false)).toBe(false);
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
    mockApi.gitIsRepository.mockReset();
    mockApi.gitIsRepository.mockResolvedValue(true);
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

  it('keeps the + while git status has not arrived yet', async () => {
    await mount();
    expect(gitBtn(container)).toBeDefined();
    expect(gitBtn(container)?.textContent).toBe('\u271a');
  });

  it('hides the + when the displayed folder is not a repository', async () => {
    mockApi.gitIsRepository.mockResolvedValue(false);
    await mount();
    appState.gitStatus = { isRepo: false, branch: null, files: [], ahead: 0, behind: 0 };
    await flush();
    await flush();
    expect(gitBtn(container)).toBeUndefined();
  });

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

  it('keeps the + when .git exists even if status said it was not a repo', async () => {
    mockApi.gitIsRepository.mockResolvedValue(true);
    await mount();
    appState.gitStatus = { isRepo: false, branch: null, files: [], ahead: 0, behind: 0 };
    await flush();
    await flush();
    expect(gitBtn(container)).toBeDefined();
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
