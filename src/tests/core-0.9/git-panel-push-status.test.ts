/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { GitPanel } from '../../renderer/components/GitPanel';
import type { GitStatus } from '../../types/global';

function repoStatus(): GitStatus {
  return { isRepo: true, branch: 'main', files: [], ahead: 1, behind: 1 };
}

describe('GitPanel push and pull status', () => {
  let container: HTMLDivElement;
  let panel: GitPanel;
  let setStatus: jest.Mock;
  let mockApi: {
    gitStartWatching: jest.Mock;
    gitStopWatching: jest.Mock;
    gitOnChange: jest.Mock;
    gitRemoveChangeListener: jest.Mock;
    gitManualRefresh: jest.Mock;
    gitPush: jest.Mock;
    gitPull: jest.Mock;
  };

  beforeEach(() => {
    setStatus = jest.fn();
    (window as any).__statusBarAPI = { setStatus };
    mockApi = {
      gitStartWatching: jest.fn().mockResolvedValue(undefined),
      gitStopWatching: jest.fn().mockResolvedValue(undefined),
      gitOnChange: jest.fn(),
      gitRemoveChangeListener: jest.fn(),
      gitManualRefresh: jest.fn(() => Promise.resolve(repoStatus())),
      gitPush: jest.fn(),
      gitPull: jest.fn(),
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
    delete (window as any).__statusBarAPI;
  });

  function clickButton(label: string): void {
    const button = Array.from(panel.getElement().querySelectorAll('button')).find((el) =>
      (el.textContent ?? '').includes(label)
    ) as HTMLButtonElement | undefined;
    if (!button) throw new Error(`Button "${label}" not found`);
    button.click();
  }

  it('shows Push complete in the panel and status bar', async () => {
    mockApi.gitPush.mockResolvedValue({ success: true });
    await new Promise((r) => setTimeout(r, 150));
    clickButton('Push');
    await new Promise((r) => setTimeout(r, 20));
    expect(mockApi.gitPush).toHaveBeenCalled();
    expect(panel.getElement().textContent).toContain('Push complete');
    expect(setStatus).toHaveBeenCalledWith('Push complete');
  });

  it('shows what git pull did in the panel and status bar', async () => {
    mockApi.gitPull.mockResolvedValue({
      success: true,
      messages: ['12 files updated.', '6 remote branches updated.'],
    });
    await new Promise((r) => setTimeout(r, 150));
    clickButton('Pull');
    await new Promise((r) => setTimeout(r, 20));
    expect(mockApi.gitPull).toHaveBeenCalled();
    expect(panel.getElement().textContent).toContain('12 files updated.');
    expect(panel.getElement().textContent).not.toContain('6 remote branches updated.');
    expect(setStatus).toHaveBeenCalledWith('12 files updated.');
  });

  it('shows a push failure in the panel and status bar', async () => {
    mockApi.gitPush.mockResolvedValue({ success: false, error: 'Permission denied (publickey).' });
    await new Promise((r) => setTimeout(r, 150));
    clickButton('Push');
    await new Promise((r) => setTimeout(r, 20));
    expect(panel.getElement().textContent).toContain('Permission denied (publickey).');
    expect(setStatus).toHaveBeenCalledWith('Permission denied (publickey).');
  });
});
