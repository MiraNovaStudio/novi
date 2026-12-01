/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { GitPanel } from '../../renderer/components/GitPanel';
import type { GitStatus } from '../../types/global';

function repoStatus(branch = 'some_really_really_long_branch_name'): GitStatus {
  return { isRepo: true, branch, files: [], ahead: 0, behind: 0 };
}

describe('GitPanel branch picker', () => {
  let container: HTMLDivElement;
  let panel: GitPanel;
  let mockApi: {
    gitStartWatching: jest.Mock;
    gitStopWatching: jest.Mock;
    gitOnChange: jest.Mock;
    gitRemoveChangeListener: jest.Mock;
    gitManualRefresh: jest.Mock;
    gitFetch: jest.Mock;
    gitListBranches: jest.Mock;
    gitCheckoutBranch: jest.Mock;
    gitCreateBranch: jest.Mock;
  };

  beforeEach(() => {
    mockApi = {
      gitStartWatching: jest.fn().mockResolvedValue(undefined),
      gitStopWatching: jest.fn().mockResolvedValue(undefined),
      gitOnChange: jest.fn(),
      gitRemoveChangeListener: jest.fn(),
      gitManualRefresh: jest.fn(() => Promise.resolve(repoStatus())),
      gitFetch: jest.fn().mockResolvedValue({ success: true }),
      gitListBranches: jest.fn().mockResolvedValue({
        current: 'some_really_really_long_branch_name',
        defaultBranch: 'main',
        branches: ['main', 'develop', 'some_really_really_long_branch_name', 'feature/auth-flow'],
        remotes: ['origin', 'origin/main', 'origin/only-remote', 'origin/some_really_really_long_branch_name'],
      }),
      gitCheckoutBranch: jest.fn().mockResolvedValue({ success: true }),
      gitCreateBranch: jest.fn().mockResolvedValue({ success: true }),
    };
    (window as unknown as { api: typeof mockApi }).api = mockApi;
    container = document.createElement('div');
    document.body.appendChild(container);
    panel = new GitPanel({ workspaceRoot: '/repo' });
    panel.mount(container);
  });

  afterEach(() => {
    panel.destroy();
    container.remove();
  });

  async function openPicker(): Promise<void> {
    await new Promise((r) => setTimeout(r, 150));
    const trigger = panel.getElement().querySelector('.git-branch-trigger') as HTMLButtonElement;
    trigger.click();
    await mockApi.gitListBranches.mock.results[0].value;
    for (let i = 0; i < 4; i++) await Promise.resolve();
  }

  it('opens a branch menu without recent branches', async () => {
    await openPicker();
    const text = panel.getElement().textContent ?? '';
    expect(text).toContain('Current branch');
    expect(text).toContain('All branches');
    expect(text).toContain('Create new branch...');
    expect(text).not.toContain('Recent branches');
    expect(panel.getElement().querySelector('input[placeholder="Select a branch..."]')).toBeTruthy();
  });

  it('checks out the selected branch', async () => {
    await openPicker();
    const name = Array.from(panel.getElement().querySelectorAll('span')).find((el) => el.title === 'develop');
    expect(name).toBeDefined();
    (name!.parentElement as HTMLButtonElement).click();
    await mockApi.gitCheckoutBranch.mock.results[0].value;
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(mockApi.gitCheckoutBranch).toHaveBeenCalledWith('/repo', 'develop');
  });

  it('creates a branch from the inline name field', async () => {
    await openPicker();
    const create = Array.from(panel.getElement().querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('Create new branch')
    ) as HTMLButtonElement;
    create.click();
    const input = panel.getElement().querySelector('input[placeholder="New branch name..."]') as HTMLInputElement;
    input.value = 'feature/new-ui';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await mockApi.gitCreateBranch.mock.results[0].value;
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(mockApi.gitCreateBranch).toHaveBeenCalledWith('/repo', 'feature/new-ui');
  });

  it('lists remotes and checks out a remote-only branch', async () => {
    await openPicker();
    const text = panel.getElement().textContent ?? '';
    expect(text).toContain('Remote branches');
    expect(text).toContain('origin/only-remote');
    expect(text).toContain('origin/main');
    expect(text).toContain('origin/some_really_really_long_branch_name');
    const picker = panel.getElement().querySelector('.git-branch-picker') as HTMLElement;
    const titles = Array.from(picker.querySelectorAll('button span[title]')).map((el) => el.getAttribute('title'));
    expect(titles).not.toContain('origin');
    expect(titles).toContain('origin/some_really_really_long_branch_name');
    const remote = Array.from(panel.getElement().querySelectorAll('span')).find((el) => el.title === 'origin/only-remote');
    expect(remote).toBeDefined();
    (remote!.parentElement as HTMLButtonElement).click();
    await mockApi.gitCheckoutBranch.mock.results[0].value;
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(mockApi.gitCheckoutBranch).toHaveBeenCalledWith('/repo', 'origin/only-remote');
  });

  it('filters the list as you type', async () => {
    await openPicker();
    const search = panel.getElement().querySelector('input[placeholder="Select a branch..."]') as HTMLInputElement;
    search.value = 'auth';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    const picker = panel.getElement().querySelector('.git-branch-picker') as HTMLElement;
    const titles = Array.from(picker.querySelectorAll('button span[title]')).map((el) => el.getAttribute('title'));
    expect(titles).toContain('feature/auth-flow');
    expect(titles).not.toContain('develop');
  });
});
