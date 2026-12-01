/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { GitPanel, GIT_PANEL_REFRESH_DEBOUNCE_MS } from '../../renderer/components/GitPanel';
import type { GitStatus } from '../../types/global';

function repoStatus(files: GitStatus['files'] = []): GitStatus {
  return { isRepo: true, branch: 'main', files, ahead: 0, behind: 0 };
}

describe('GitPanel commit message focus', () => {
  let container: HTMLDivElement;
  let panel: GitPanel;
  let changeHandler: (() => void) | null;
  let mockApi: {
    gitStartWatching: jest.Mock;
    gitStopWatching: jest.Mock;
    gitOnChange: jest.Mock;
    gitRemoveChangeListener: jest.Mock;
    gitManualRefresh: jest.Mock;
  };

  beforeEach(() => {
    changeHandler = null;
    mockApi = {
      gitStartWatching: jest.fn().mockResolvedValue(undefined),
      gitStopWatching: jest.fn().mockResolvedValue(undefined),
      gitOnChange: jest.fn((cb: () => void) => { changeHandler = cb; }),
      gitRemoveChangeListener: jest.fn(),
      gitManualRefresh: jest.fn(() => Promise.resolve(repoStatus([
        { path: 'deploy.sh', status: 'modified', staged: true },
      ]))),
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

  it('keeps the commit box focused across a git status scan', async () => {
    await new Promise((r) => setTimeout(r, 150));
    const textarea = panel.getElement().querySelector('textarea') as HTMLTextAreaElement;
    textarea.focus();
    textarea.value = 'wip: ';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    expect(document.activeElement).toBe(textarea);

    mockApi.gitManualRefresh.mockResolvedValue(repoStatus([
      { path: 'deploy.sh', status: 'modified', staged: true },
      { path: 'README.md', status: 'modified', staged: false },
    ]));
    changeHandler?.();
    await new Promise((r) => setTimeout(r, GIT_PANEL_REFRESH_DEBOUNCE_MS + 20));

    const after = panel.getElement().querySelector('textarea') as HTMLTextAreaElement;
    expect(after).toBe(textarea);
    expect(document.activeElement).toBe(textarea);
    expect(after.value).toBe('wip: ');
    expect(panel.getElement().textContent).toContain('README.md');
  });
});
