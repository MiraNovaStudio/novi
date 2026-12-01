/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { SettingsTab } from '../../renderer/components/SettingsTab';

const mockStatus = {
  stored: false,
  remember: false,
  encryptionAvailable: true,
  unreadable: false,
};

const mockApi = {
  getSetting: jest.fn().mockResolvedValue(undefined),
  setSetting: jest.fn().mockResolvedValue(undefined),
  terminalKill: jest.fn().mockResolvedValue({ success: true }),
  browseForExecutable: jest.fn().mockResolvedValue(null),
  browseForSshKey: jest.fn().mockResolvedValue(null),
  getPlatform: jest.fn().mockResolvedValue('win32'),
  checkWslAvailable: jest.fn().mockResolvedValue(false),
  gitSshPasswordStatus: jest.fn(async () => ({ ...mockStatus })),
  gitSshPasswordSave: jest.fn(async () => {
    mockStatus.stored = true;
    mockStatus.remember = true;
    return { success: true };
  }),
  gitSshPasswordForget: jest.fn(async () => {
    mockStatus.stored = false;
    return { ...mockStatus };
  }),
  gitSshPasswordRemember: jest.fn(async (enabled: boolean) => {
    mockStatus.remember = enabled;
    if (!enabled) mockStatus.stored = false;
    return { ...mockStatus };
  }),
};
(window as any).api = mockApi;

describe('Settings Git SSH password', () => {
  let container: HTMLElement;
  let tab: SettingsTab;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    jest.clearAllMocks();
    mockStatus.stored = false;
    mockStatus.remember = false;
    mockStatus.encryptionAvailable = true;
    mockStatus.unreadable = false;
    tab = new SettingsTab();
    tab.mount(container);
    tab.section = 'novi';
  });

  afterEach(() => {
    tab.destroy();
    container.remove();
  });

  function gitText(): string {
    return tab.getElement().textContent || '';
  }

  it('shows Remember, Save Password, Forget Password, and a not-saved indicator', () => {
    expect(gitText()).toContain('Remember SSH key password');
    expect(gitText()).toContain('No password saved');
    expect(gitText()).toContain('Save Password');
    expect(gitText()).toContain('Forget Password');
  });

  it('saves an entered password and shows it is stored', async () => {
    const input = tab.getElement().querySelector('input[type="password"]') as HTMLInputElement;
    const save = Array.from(tab.getElement().querySelectorAll('button')).find((button) => button.textContent === 'Save Password');
    input.value = 's3cret';
    save?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 20));
    expect(mockApi.gitSshPasswordSave).toHaveBeenCalledWith('s3cret');
    expect(gitText()).toContain('Password saved');
    expect(tab.getElement().querySelector('input[type="password"]')?.getAttribute('placeholder')).toContain('overwrite');
  });

  it('forgets a stored password', async () => {
    mockStatus.stored = true;
    mockStatus.remember = true;
    tab.destroy();
    tab = new SettingsTab();
    tab.mount(container);
    tab.section = 'novi';
    await new Promise((r) => setTimeout(r, 20));
    expect(gitText()).toContain('Password saved');

    const forget = Array.from(tab.getElement().querySelectorAll('button')).find((button) => button.textContent === 'Forget Password');
    forget?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 20));
    expect(mockApi.gitSshPasswordForget).toHaveBeenCalled();
    expect(gitText()).toContain('No password saved');
  });

  it('asks to save again when a stored password cannot be read', async () => {
    mockStatus.stored = false;
    mockStatus.remember = true;
    mockStatus.unreadable = true;
    mockApi.gitSshPasswordStatus.mockResolvedValue({ ...mockStatus });
    tab.destroy();
    tab = new SettingsTab();
    tab.mount(container);
    tab.section = 'novi';
    await new Promise((r) => setTimeout(r, 20));
    expect(gitText()).toContain('Novi cannot read it');
  });

  it('toggles Remember SSH key password', async () => {
    const checkbox = Array.from(tab.getElement().querySelectorAll('input[type="checkbox"]')).find((el) => {
      const row = el.parentElement;
      return row?.textContent?.includes('Remember SSH key password');
    }) as HTMLInputElement | undefined;
    expect(checkbox).toBeDefined();
    checkbox!.checked = true;
    checkbox!.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 20));
    expect(mockApi.gitSshPasswordRemember).toHaveBeenCalledWith(true);
  });
});
