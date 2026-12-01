/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { GitPanel } from '../../renderer/components/GitPanel';
import type { GitStatus } from '../../types/global';

function repoStatus(): GitStatus {
  return { isRepo: true, branch: 'main', files: [], ahead: 1, behind: 0 };
}

describe('GitPanel SSH passphrase prompt', () => {
  let container: HTMLDivElement;
  let panel: GitPanel;
  let credentialRequest: ((request: { type: string; prompt: string }) => void) | null;

  beforeEach(() => {
    credentialRequest = null;
    const mockApi = {
      gitStartWatching: jest.fn().mockResolvedValue(undefined),
      gitStopWatching: jest.fn().mockResolvedValue(undefined),
      gitOnChange: jest.fn(),
      gitRemoveChangeListener: jest.fn(),
      gitManualRefresh: jest.fn(() => Promise.resolve(repoStatus())),
      gitOnCredentialRequest: jest.fn((cb: (request: { type: string; prompt: string }) => void) => {
        credentialRequest = cb;
      }),
      gitRemoveCredentialListener: jest.fn(),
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
});
