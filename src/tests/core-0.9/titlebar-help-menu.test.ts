/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

/**
 * Help menu no longer links to retired public pages.
 */

import { TitleBar } from '../../renderer/components/TitleBar';

describe('TitleBar Help menu', () => {
  let titleBar: TitleBar;
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    titleBar?.destroy();
    container.remove();
    document.querySelectorAll('.menu-dropdown').forEach((el) => el.remove());
  });

  function openHelpMenu(): string[] {
    titleBar = new TitleBar({ activeTabType: 'file' });
    titleBar.mount(container);

    const helpBtn = Array.from(container.querySelectorAll('.menu-button'))
      .find((b) => b.textContent === 'Help') as HTMLElement;
    helpBtn.click();

    const dropdown = document.querySelector('.menu-dropdown') as HTMLElement;
    return Array.from(dropdown.querySelectorAll(':scope > div span'))
      .map((el) => el.textContent ?? '')
      .filter(Boolean);
  }

  it('does not include Report Issue', () => {
    const labels = openHelpMenu();
    expect(labels).not.toContain('Report Issue');
  });

  it('does not include Documentation', () => {
    const labels = openHelpMenu();
    expect(labels).not.toContain('Documentation');
  });

  it('still includes About Novi', () => {
    const labels = openHelpMenu();
    expect(labels).toContain('About Novi');
  });
});
