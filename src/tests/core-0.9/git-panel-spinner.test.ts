/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { GitPanel } from '../../renderer/components/GitPanel';
import type { GitStatus } from '../../types/global';

function repoStatus(): GitStatus {
  return { isRepo: true, branch: 'main', files: [], ahead: 1, behind: 0 };
}

describe('GitPanel push/pull spinner', () => {
  let container: HTMLDivElement;
  let panel: GitPanel;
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
  });

  function click(label: string): void {
    const button = Array.from(panel.getElement().querySelectorAll('button')).find((el) =>
      (el.textContent ?? '').includes(label)
    ) as HTMLButtonElement;
    button.click();
  }

  it('shows a spinner below the buttons on Push and keeps the Push label', async () => {
    let finish!: (value: { success: boolean }) => void;
    mockApi.gitPush.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await new Promise((r) => setTimeout(r, 150));
    click('Push');
    const push = Array.from(panel.getElement().querySelectorAll('button')).find((el) =>
      (el.textContent ?? '').includes('Push')
    ) as HTMLButtonElement;
    expect(push.textContent).toBe('\u2191 Push');
    expect(push.querySelector('.git-panel-spinner')).toBeNull();
    expect(panel.getElement().querySelectorAll('.git-panel-spinner')).toHaveLength(1);
    expect(panel.getElement().textContent).toContain('Pushing...');
    finish({ success: true });
    await mockApi.gitPush.mock.results[0].value;
    for (let i = 0; i < 8; i++) await Promise.resolve();
    expect(panel.getElement().querySelector('.git-panel-spinner')).toBeNull();
    expect(panel.getElement().textContent).toContain('Push complete');
  });

  it('shows a spinner below the buttons on Pull and keeps the Pull label', async () => {
    let finish!: (value: { success: boolean }) => void;
    mockApi.gitPull.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await new Promise((r) => setTimeout(r, 150));
    click('Pull');
    const pull = Array.from(panel.getElement().querySelectorAll('button')).find((el) =>
      (el.textContent ?? '').includes('Pull')
    ) as HTMLButtonElement;
    expect(pull.textContent).toBe('\u2193 Pull');
    expect(pull.querySelector('.git-panel-spinner')).toBeNull();
    expect(panel.getElement().querySelectorAll('.git-panel-spinner')).toHaveLength(1);
    expect(panel.getElement().textContent).toContain('Pulling...');
    finish({ success: true });
    await mockApi.gitPull.mock.results[0].value;
    for (let i = 0; i < 8; i++) await Promise.resolve();
    expect(panel.getElement().querySelector('.git-panel-spinner')).toBeNull();
  });
});
