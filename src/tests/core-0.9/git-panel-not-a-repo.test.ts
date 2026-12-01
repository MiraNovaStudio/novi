/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { GitPanel } from '../../renderer/components/GitPanel';
import type { GitStatus } from '../../types/global';

function makeStatus(isRepo: boolean): GitStatus {
  return { isRepo, branch: isRepo ? 'main' : null, files: [], ahead: 0, behind: 0 };
}

describe('GitPanel leaves git view outside a repository', () => {
  let container: HTMLDivElement;
  let panel: GitPanel;
  let onToggleFiles: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers();
    onToggleFiles = jest.fn();
    const mockApi = {
      gitStartWatching: jest.fn().mockResolvedValue(undefined),
      gitStopWatching: jest.fn().mockResolvedValue(undefined),
      gitOnChange: jest.fn(),
      gitRemoveChangeListener: jest.fn(),
      gitManualRefresh: jest.fn(),
    };
    (window as unknown as { api: typeof mockApi }).api = mockApi;
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    panel?.destroy();
    container.remove();
    jest.useRealTimers();
  });

  it('switches back to the file tree when the cwd is not a git repository', async () => {
    const api = (window as unknown as { api: { gitManualRefresh: jest.Mock } }).api;
    api.gitManualRefresh.mockResolvedValue(makeStatus(false));

    panel = new GitPanel({ workspaceRoot: '/home/aeonath', onToggleFiles });
    panel.mount(container);
    await jest.advanceTimersByTimeAsync(150);

    expect(onToggleFiles).toHaveBeenCalled();
  });

  it('keeps the git panel open when the working tree is clean', async () => {
    const api = (window as unknown as { api: { gitManualRefresh: jest.Mock } }).api;
    api.gitManualRefresh.mockResolvedValue({ isRepo: true, branch: 'main', files: [], ahead: 0, behind: 0 });

    panel = new GitPanel({ workspaceRoot: '/work/miranova.studio', onToggleFiles });
    panel.mount(container);
    await jest.advanceTimersByTimeAsync(150);

    expect(onToggleFiles).not.toHaveBeenCalled();
    expect(panel.getElement().textContent).toContain('No changes');
    expect(panel.getElement().textContent).toContain('Working tree is clean');
    expect(panel.getElement().textContent).not.toContain('Not a Git repository');
  });

  it('keeps the git panel open inside a repository', async () => {
    const api = (window as unknown as { api: { gitManualRefresh: jest.Mock } }).api;
    api.gitManualRefresh.mockResolvedValue(makeStatus(true));

    panel = new GitPanel({ workspaceRoot: '/work/novi', onToggleFiles });
    panel.mount(container);
    await jest.advanceTimersByTimeAsync(150);

    expect(onToggleFiles).not.toHaveBeenCalled();
  });
});
