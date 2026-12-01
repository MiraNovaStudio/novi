/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { SettingsTab } from '../../renderer/components/SettingsTab';

describe('Settings Terminal follows tree', () => {
  let container: HTMLElement;
  let tab: SettingsTab;
  let mockApi: { getSetting: jest.Mock; setSetting: jest.Mock };

  beforeEach(() => {
    mockApi = {
      getSetting: jest.fn().mockResolvedValue(undefined),
      setSetting: jest.fn().mockResolvedValue(undefined),
    };
    (window as unknown as { api: typeof mockApi }).api = mockApi;
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    tab?.destroy();
    container.remove();
  });

  async function openNoviSettings(storedSingleFileTree?: boolean): Promise<HTMLInputElement> {
    if (storedSingleFileTree !== undefined) {
      mockApi.getSetting.mockImplementation(async (key: string) => {
        if (key === 'singlefiletree') return storedSingleFileTree;
        return undefined;
      });
    }
    tab = new SettingsTab();
    tab.mount(container);
    await new Promise((r) => setTimeout(r, 20));
    tab.section = 'novi';
    const box = Array.from(tab.getElement().querySelectorAll('input[type="checkbox"]'))[0] as HTMLInputElement;
    return box;
  }

  it('is checked by default (same as the old unchecked Single File Tree)', async () => {
    const box = await openNoviSettings();
    expect(tab.getElement().textContent).toContain('Terminal follows tree');
    expect(tab.getElement().textContent).toContain('When unchecked, that home folder is the only file tree');
    expect(box.checked).toBe(true);
  });

  it('stores singlefiletree true when the checkbox is turned off', async () => {
    const box = await openNoviSettings();
    box.checked = false;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 10));
    expect(mockApi.setSetting).toHaveBeenCalledWith('singlefiletree', true);
  });

  it('is unchecked when the stored singlefiletree value is true', async () => {
    const box = await openNoviSettings(true);
    expect(box.checked).toBe(false);
  });
});
