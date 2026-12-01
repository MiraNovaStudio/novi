/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GitPanel, GIT_PANEL_STAGED, GIT_PANEL_UNSTAGED, GIT_PANEL_ACTION_MIN_WIDTH } from '../../renderer/components/GitPanel';
import type { GitStatus } from '../../types/global';

function repoStatus(branch = 'main'): GitStatus {
  return {
    isRepo: true,
    branch,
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

  it('truncates a long branch name so header icons stay visible', async () => {
    await new Promise((r) => setTimeout(r, 150));
    const name = Array.from(panel.getElement().querySelectorAll('span')).find((el) =>
      (el.textContent ?? '').includes('main') && el.title === 'main'
    ) as HTMLElement;
    expect(name.style.overflow).toBe('hidden');
    expect(name.style.textOverflow).toBe('ellipsis');
    expect(name.style.whiteSpace).toBe('nowrap');
    expect(name.style.flex).toMatch(/^1\b/);
    expect(name.style.minWidth).toBe('0');
    const refresh = Array.from(panel.getElement().querySelectorAll('button')).find((b) => b.title === 'Refresh');
    expect(refresh).toBeDefined();
    expect((refresh!.parentElement as HTMLElement).style.flexShrink).toBe('0');
  });

  it('keeps Commit, Push, and Pull the same size without clipping labels', async () => {
    await new Promise((r) => setTimeout(r, 150));
    const commit = Array.from(panel.getElement().querySelectorAll('button')).find((b) =>
      b.textContent === 'Commit'
    ) as HTMLButtonElement;
    const push = Array.from(panel.getElement().querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('Push')
    ) as HTMLButtonElement;
    const pull = Array.from(panel.getElement().querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('Pull')
    ) as HTMLButtonElement;
    expect(GIT_PANEL_ACTION_MIN_WIDTH).toBe('72px');
    expect(commit.style.minWidth).toBe(GIT_PANEL_ACTION_MIN_WIDTH);
    expect(push.style.minWidth).toBe(GIT_PANEL_ACTION_MIN_WIDTH);
    expect(pull.style.minWidth).toBe(GIT_PANEL_ACTION_MIN_WIDTH);
    expect(push.style.flex).toBe(commit.style.flex);
    expect(pull.style.flex).toBe(commit.style.flex);
    expect(push.style.overflow).toBe('visible');
    expect(push.style.whiteSpace).toBe('nowrap');
    expect(commit.textContent).toBe('Commit');
    expect(push.textContent).toBe('\u2191 Push');
    expect(pull.textContent).toBe('\u2193 Pull');
  });

  it('colors staged files dark green and unstaged files dark red', async () => {
    panel.destroy();
    container.remove();
    const mockApi = {
      gitStartWatching: jest.fn().mockResolvedValue(undefined),
      gitStopWatching: jest.fn().mockResolvedValue(undefined),
      gitOnChange: jest.fn(),
      gitRemoveChangeListener: jest.fn(),
      gitManualRefresh: jest.fn(() => Promise.resolve({
        isRepo: true,
        branch: 'main',
        files: [
          { path: 'staged.ts', status: 'modified', staged: true },
          { path: 'unstaged.ts', status: 'modified', staged: false },
        ],
        ahead: 0,
        behind: 0,
      } satisfies GitStatus)),
    };
    (window as unknown as { api: typeof mockApi }).api = mockApi;
    container = document.createElement('div');
    document.body.appendChild(container);
    panel = new GitPanel({ workspaceRoot: '/repo' });
    panel.mount(container);
    await new Promise((r) => setTimeout(r, 150));
    const staged = Array.from(panel.getElement().querySelectorAll('span')).find((el) =>
      el.textContent === 'staged.ts'
    ) as HTMLElement;
    const unstaged = Array.from(panel.getElement().querySelectorAll('span')).find((el) =>
      el.textContent === 'unstaged.ts'
    ) as HTMLElement;
    expect(GIT_PANEL_STAGED).toBe('#237a46');
    expect(GIT_PANEL_UNSTAGED).toBe('#8a3d3d');
    expect(staged.style.color).toBe('rgb(35, 122, 70)');
    expect(unstaged.style.color).toBe('rgb(138, 61, 61)');
    const stagedHeader = Array.from(panel.getElement().querySelectorAll('div')).find((el) =>
      el.textContent === 'STAGED CHANGES'
    ) as HTMLElement;
    const unstagedHeader = Array.from(panel.getElement().querySelectorAll('div')).find((el) =>
      el.textContent === 'CHANGES'
    ) as HTMLElement;
    expect(stagedHeader.style.color).toBe('rgb(35, 122, 70)');
    expect(unstagedHeader.style.color).toBe('rgb(138, 61, 61)');
  });

  it('shows Add all at the top of the red changes when files are unstaged', async () => {
    panel.destroy();
    container.remove();
    const gitStageFile = jest.fn().mockResolvedValue(true);
    const mockApi = {
      gitStartWatching: jest.fn().mockResolvedValue(undefined),
      gitStopWatching: jest.fn().mockResolvedValue(undefined),
      gitOnChange: jest.fn(),
      gitRemoveChangeListener: jest.fn(),
      gitStageFile,
      gitManualRefresh: jest.fn(() => Promise.resolve({
        isRepo: true,
        branch: 'main',
        files: [
          { path: 'staged.ts', status: 'modified', staged: true },
          { path: 'unstaged.ts', status: 'modified', staged: false },
          { path: 'new.ts', status: 'untracked', staged: false },
        ],
        ahead: 0,
        behind: 0,
      } satisfies GitStatus)),
    };
    (window as unknown as { api: typeof mockApi }).api = mockApi;
    container = document.createElement('div');
    document.body.appendChild(container);
    panel = new GitPanel({ workspaceRoot: '/repo' });
    panel.mount(container);
    await new Promise((r) => setTimeout(r, 150));

    const addAll = Array.from(panel.getElement().querySelectorAll('button')).find((b) => b.textContent === 'Add all');
    expect(addAll).toBeDefined();
    expect(addAll?.title).toBe('Stage all changes');
    const changesHeader = Array.from(panel.getElement().querySelectorAll('div')).find((el) => el.textContent === 'CHANGES');
    expect(changesHeader?.parentElement).toBe(addAll?.parentElement);
    expect(addAll?.parentElement?.textContent).not.toContain('STAGED');

    addAll?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 20));
    expect(gitStageFile).toHaveBeenCalledWith('/repo', 'unstaged.ts');
    expect(gitStageFile).toHaveBeenCalledWith('/repo', 'new.ts');
    expect(gitStageFile).not.toHaveBeenCalledWith('/repo', 'staged.ts');
  });

  it('hides Add all when every change is already staged', async () => {
    await new Promise((r) => setTimeout(r, 150));
    expect(Array.from(panel.getElement().querySelectorAll('button')).some((b) => b.textContent === 'Add all')).toBe(false);
  });

  it('uses the same overlay scrollbar as the file tree', async () => {
    await new Promise((r) => setTimeout(r, 150));
    const scroller = panel.getElement().querySelector('.git-panel-scroll') as HTMLElement;
    expect(scroller).toBeTruthy();
    expect(scroller.style.overflow).toBe('auto');
    const html = readFileSync(join(__dirname, '..', '..', 'renderer', 'index.html'), 'utf-8');
    expect(html).toContain('.git-panel-scroll::-webkit-scrollbar');
    expect(html).toContain('.file-tree-scroll::-webkit-scrollbar');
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
