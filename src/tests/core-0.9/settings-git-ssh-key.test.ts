/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { SettingsTab } from '../../renderer/components/SettingsTab';

const mockApi = {
  getSetting: jest.fn().mockResolvedValue(undefined),
  setSetting: jest.fn().mockResolvedValue(undefined),
  terminalKill: jest.fn().mockResolvedValue({ success: true }),
  browseForExecutable: jest.fn().mockResolvedValue(null),
  browseForSshKey: jest.fn().mockResolvedValue(null),
  gitSshPasswordStatus: jest.fn().mockResolvedValue({ stored: false, remember: false, encryptionAvailable: true }),
  gitSshPasswordSave: jest.fn().mockResolvedValue({ success: true }),
  gitSshPasswordForget: jest.fn().mockResolvedValue({ stored: false, remember: false, encryptionAvailable: true }),
  gitSshPasswordRemember: jest.fn().mockResolvedValue({ stored: false, remember: false, encryptionAvailable: true }),
  getPlatform: jest.fn().mockResolvedValue('win32'),
  checkWslAvailable: jest.fn().mockResolvedValue(false),
};
(window as any).api = mockApi;

describe('Settings Git SSH key', () => {
  let container: HTMLElement;
  let tab: SettingsTab;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    jest.clearAllMocks();
    tab = new SettingsTab();
    tab.mount(container);
    tab.section = 'novi';
  });

  afterEach(() => {
    tab.destroy();
    container.remove();
  });

  it('shows the SSH key picker under Git', () => {
    const text = tab.getElement().textContent || '';
    expect(text).toContain('SSH Key');
    expect(text).toContain('IdentityFile');
  });

  it('saves an SSH key chosen with the file picker', async () => {
    mockApi.browseForSshKey.mockResolvedValue('C:\\Users\\me\\.ssh\\id_ed25519');
    const browse = Array.from(tab.getElement().querySelectorAll('button')).find((button) => button.textContent === 'Browse...');
    browse?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 10));
    expect(mockApi.setSetting).toHaveBeenCalledWith('gitSshKey', 'C:\\Users\\me\\.ssh\\id_ed25519');
  });
});
