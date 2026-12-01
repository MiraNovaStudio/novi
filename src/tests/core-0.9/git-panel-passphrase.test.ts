/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { GitPanel, GIT_PANEL_REFRESH_DEBOUNCE_MS } from '../../renderer/components/GitPanel';
import type { GitStatus } from '../../types/global';

function repoStatus(): GitStatus {
  return { isRepo: true, branch: 'main', files: [], ahead: 1, behind: 0 };
}

describe('GitPanel SSH passphrase prompt', () => {
  let container: HTMLDivElement;
  let panel: GitPanel;
  let credentialRequest: ((request: { type: string; prompt: string }) => void) | null;
  let changeHandler: (() => void) | null;
  let mockApi: {
    gitStartWatching: jest.Mock;
    gitStopWatching: jest.Mock;
    gitOnChange: jest.Mock;
    gitRemoveChangeListener: jest.Mock;
    gitManualRefresh: jest.Mock;
    gitFetch: jest.Mock;
    gitOnCredentialRequest: jest.Mock;
    gitRemoveCredentialListener: jest.Mock;
    gitProvideCredentials: jest.Mock;
  };

  beforeEach(() => {
    credentialRequest = null;
    changeHandler = null;
    mockApi = {
      gitStartWatching: jest.fn().mockResolvedValue(undefined),
      gitStopWatching: jest.fn().mockResolvedValue(undefined),
      gitOnChange: jest.fn((cb: () => void) => { changeHandler = cb; }),
      gitRemoveChangeListener: jest.fn(),
      gitManualRefresh: jest.fn(() => Promise.resolve(repoStatus())),
      gitFetch: jest.fn(() => new Promise(() => {})),
      gitOnCredentialRequest: jest.fn((cb: (request: { type: string; prompt: string }) => void) => {
        credentialRequest = cb;
      }),
      gitRemoveCredentialListener: jest.fn(),
      gitProvideCredentials: jest.fn().mockResolvedValue(undefined),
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

  it('asks for an SSH key passphrase in the Git panel', async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    credentialRequest?.({ type: 'passphrase', prompt: "Enter passphrase for key '/home/dev/.ssh/id_ed25519':" });
    const input = panel.getElement().querySelector('input[type="password"]') as HTMLInputElement | null;
    expect(panel.getElement().textContent).toContain("Enter passphrase for key '/home/dev/.ssh/id_ed25519':");
    expect(input?.placeholder).toBe('SSH key passphrase');
  });

  it('sends the typed passphrase to main so it can be cached for this session', async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    credentialRequest?.({ type: 'passphrase', prompt: 'Enter passphrase for key:' });
    const input = panel.getElement().querySelector('input[type="password"]') as HTMLInputElement;
    input.value = 'session-secret';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mockApi.gitProvideCredentials).toHaveBeenCalledWith({
      password: 'session-secret',
      cancelled: false,
    });
  });

  it('keeps the passphrase field while a status refresh arrives', async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    credentialRequest?.({ type: 'passphrase', prompt: 'Enter passphrase for key:' });
    const input = panel.getElement().querySelector('input[type="password"]') as HTMLInputElement;
    input.value = 'still-typing';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    changeHandler?.();
    await new Promise((resolve) => setTimeout(resolve, 350));
    const after = panel.getElement().querySelector('input[type="password"]') as HTMLInputElement | null;
    expect(after).toBe(input);
    expect(after?.value).toBe('still-typing');
  });

  it('refreshes the file list from git status while the passphrase prompt is open', async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    credentialRequest?.({ type: 'passphrase', prompt: 'Enter passphrase for key:' });
    const input = panel.getElement().querySelector('input[type="password"]') as HTMLInputElement;
    input.value = 'still-typing';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    mockApi.gitManualRefresh.mockResolvedValue({
      isRepo: true,
      branch: 'main',
      files: [{ path: 'deploy.sh', status: 'modified', staged: false }],
      ahead: 1,
      behind: 0,
    });
    changeHandler?.();
    await new Promise((resolve) => setTimeout(resolve, GIT_PANEL_REFRESH_DEBOUNCE_MS + 40));

    expect(panel.getElement().textContent).toContain('deploy.sh');
    const after = panel.getElement().querySelector('input[type="password"]') as HTMLInputElement;
    expect(after).toBe(input);
    expect(after.value).toBe('still-typing');
  });

  it('does not start another remote fetch while the passphrase prompt is open', async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    const fetchesBeforePrompt = mockApi.gitFetch.mock.calls.length;
    credentialRequest?.({ type: 'passphrase', prompt: 'Enter passphrase for key:' });
    const refresh = Array.from(panel.getElement().querySelectorAll('button')).find((b) =>
      b.getAttribute('title') === 'Refresh'
    );
    refresh?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mockApi.gitFetch.mock.calls.length).toBe(fetchesBeforePrompt);
  });
});
