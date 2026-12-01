/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { GitPanel, GIT_PANEL_STATUS_STEP_MS } from '../../renderer/components/GitPanel';
import type { GitStatus } from '../../types/global';

function cleanAheadOfRemote(): GitStatus {
  return { isRepo: true, branch: 'main', files: [], ahead: 0, behind: 0 };
}

describe('GitPanel pull when behind is unknown', () => {
  let container: HTMLDivElement;
  let panel: GitPanel;
  let mockApi: {
    gitStartWatching: jest.Mock;
    gitStopWatching: jest.Mock;
    gitOnChange: jest.Mock;
    gitRemoveChangeListener: jest.Mock;
    gitManualRefresh: jest.Mock;
    gitFetch: jest.Mock;
    gitPull: jest.Mock;
  };

  beforeEach(() => {
    mockApi = {
      gitStartWatching: jest.fn().mockResolvedValue(undefined),
      gitStopWatching: jest.fn().mockResolvedValue(undefined),
      gitOnChange: jest.fn(),
      gitRemoveChangeListener: jest.fn(),
      gitManualRefresh: jest.fn(() => Promise.resolve(cleanAheadOfRemote())),
      gitFetch: jest.fn().mockResolvedValue({ success: true }),
      gitPull: jest.fn().mockResolvedValue({ success: true }),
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
    jest.useRealTimers();
  });

  it('fetches origin after opening so behind can be detected', async () => {
    await new Promise((r) => setTimeout(r, 150));
    expect(mockApi.gitFetch).toHaveBeenCalledWith('/repo');
  });

  it('shows Already up to date when git pull reports that', async () => {
    mockApi.gitPull.mockResolvedValue({ success: true, message: 'Already up to date.' });
    await new Promise((r) => setTimeout(r, 150));
    const pull = Array.from(panel.getElement().querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('Pull')
    ) as HTMLButtonElement;
    pull.click();
    await new Promise((r) => setTimeout(r, 20));
    expect(panel.getElement().textContent).toContain('Already up to date.');
  });

  it('shows files updated then remote branches, three seconds each', async () => {
    mockApi.gitPull.mockResolvedValue({
      success: true,
      messages: ['12 files updated.', '5 remote branches updated.'],
    });
    await new Promise((r) => setTimeout(r, 150));
    jest.useFakeTimers();
    const pull = Array.from(panel.getElement().querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('Pull')
    ) as HTMLButtonElement;
    pull.click();
    await mockApi.gitPull.mock.results[0].value;
    for (let i = 0; i < 8; i++) await Promise.resolve();
    expect(panel.getElement().textContent).toContain('12 files updated.');
    expect(panel.getElement().textContent).not.toContain('5 remote branches updated.');

    await jest.advanceTimersByTimeAsync(GIT_PANEL_STATUS_STEP_MS);
    expect(panel.getElement().textContent).toContain('5 remote branches updated.');
    expect(panel.getElement().textContent).not.toContain('12 files updated.');

    await jest.advanceTimersByTimeAsync(GIT_PANEL_STATUS_STEP_MS);
    expect(panel.getElement().textContent).not.toContain('5 remote branches updated.');
  });

  it('lets you pull even when status still says behind 0', async () => {
    await new Promise((r) => setTimeout(r, 150));
    const pull = Array.from(panel.getElement().querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('Pull')
    ) as HTMLButtonElement | undefined;
    expect(pull).toBeDefined();
    expect(pull?.hasAttribute('disabled')).toBe(false);
    pull!.click();
    await new Promise((r) => setTimeout(r, 20));
    expect(mockApi.gitPull).toHaveBeenCalledWith('/repo');
  });
});
