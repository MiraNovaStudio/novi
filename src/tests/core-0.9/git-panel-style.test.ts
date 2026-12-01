/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { GitPanel } from '../../renderer/components/GitPanel';
import type { GitStatus } from '../../types/global';

function repoStatus(): GitStatus {
  return {
    isRepo: true,
    branch: 'main',
    files: [{ path: 'a.ts', status: 'modified', staged: true }],
    ahead: 2,
    behind: 1,
  };
}

describe('GitPanel rounded layout', () => {
  let container: HTMLDivElement;
  let panel: GitPanel;

  beforeEach(() => {
    const mockApi = {
      gitStartWatching: jest.fn().mockResolvedValue(undefined),
      gitStopWatching: jest.fn().mockResolvedValue(undefined),
      gitOnChange: jest.fn(),
      gitRemoveChangeListener: jest.fn(),
      gitManualRefresh: jest.fn(() => Promise.resolve(repoStatus())),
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

  it('labels Commit, Push, and Pull without counts in parentheses', async () => {
    await new Promise((r) => setTimeout(r, 150));
    const labels = Array.from(panel.getElement().querySelectorAll('button')).map((b) => b.textContent ?? '');
    expect(labels).toContain('Commit');
    expect(labels.some((t) => t.includes('Push'))).toBe(true);
    expect(labels.some((t) => t.includes('Pull'))).toBe(true);
    expect(panel.getElement().textContent).not.toMatch(/Commit\s*\(/);
    expect(panel.getElement().textContent).not.toMatch(/Push\s*\(/);
    expect(panel.getElement().textContent).not.toMatch(/Pull\s*\(/);
  });

  it('uses rounded action buttons and no hard section borders', async () => {
    await new Promise((r) => setTimeout(r, 150));
    const commit = Array.from(panel.getElement().querySelectorAll('button')).find((b) => b.textContent === 'Commit') as HTMLButtonElement;
    expect(commit.style.borderRadius).toBe('8px');
    const bordered = Array.from(panel.getElement().querySelectorAll('*')).filter((el) =>
      (el as HTMLElement).style.borderBottom.includes('1px')
    );
    expect(bordered).toHaveLength(0);
  });
});
