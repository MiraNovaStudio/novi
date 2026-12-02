/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { SettingsTab } from '../../renderer/components/SettingsTab';

describe('AI settings Claude download', () => {
  let previousApi: unknown;

  beforeEach(() => {
    previousApi = (window as any).api;
  });

  afterEach(() => {
    (window as any).api = previousApi;
  });

  it('shows Download Claude Code with Sign in beside it', async () => {
    (window as any).api = {
      getSetting: jest.fn(async (key: string, fallback?: unknown) => key === 'claudeEnabled' ? true : fallback),
      setSetting: jest.fn(async () => undefined),
      getPlatform: jest.fn(async () => 'win32'),
      claudeInstallStatus: jest.fn(async () => ({ installed: false, path: 'C:\\Novi\\claude\\claude.exe', version: null })),
      claudeStatus: jest.fn(async () => ({ installed: false, signedIn: false, detail: 'Not installed.' })),
      onClaudeInstallProgress: jest.fn(),
    };
    const container = document.createElement('div');
    const tab = new SettingsTab();
    tab.mount(container);
    tab.section = 'ai';
    await new Promise((r) => setTimeout(r, 20));
    const text = tab.getElement().textContent || '';
    expect(text).toContain('Download Claude Code');
    expect(text).toContain('Sign in with browser');
    const buttons = Array.from(tab.getElement().querySelectorAll('button'));
    const signIn = buttons.find((button) => button.textContent === 'Sign in with browser') as HTMLButtonElement;
    expect(signIn.disabled).toBe(true);
    tab.destroy();
    container.remove();
  });

  it('enables Sign in after Claude Code is installed', async () => {
    (window as any).api = {
      getSetting: jest.fn(async (key: string, fallback?: unknown) => key === 'claudeEnabled' ? true : fallback),
      setSetting: jest.fn(async () => undefined),
      getPlatform: jest.fn(async () => 'win32'),
      claudeInstallStatus: jest.fn(async () => ({ installed: true, path: 'C:\\Novi\\claude\\claude.exe', version: '2.1.334' })),
      claudeStatus: jest.fn(async () => ({ installed: true, signedIn: false, detail: 'Not signed in.' })),
      onClaudeInstallProgress: jest.fn(),
    };
    const container = document.createElement('div');
    const tab = new SettingsTab();
    tab.mount(container);
    tab.section = 'ai';
    await new Promise((r) => setTimeout(r, 20));
    const buttons = Array.from(tab.getElement().querySelectorAll('button'));
    const download = buttons.find((button) => button.textContent === 'Installed') as HTMLButtonElement;
    const signIn = buttons.find((button) => button.textContent === 'Sign in with browser') as HTMLButtonElement;
    expect(download.disabled).toBe(true);
    expect(signIn.disabled).toBe(false);
    const signedIn = jest.fn();
    window.addEventListener('novi-claude-sign-in', signedIn);
    signIn.click();
    expect(signedIn).toHaveBeenCalled();
    window.removeEventListener('novi-claude-sign-in', signedIn);
    tab.destroy();
    container.remove();
  });

  it('lets an existing Claude Code be selected without downloading', async () => {
    const setSetting = jest.fn(async () => undefined);
    (window as any).api = {
      getSetting: jest.fn(async (key: string, fallback?: unknown) => {
        if (key === 'claudeEnabled') return true;
        if (key === 'claudeBinaryPath') return 'C:\\Tools\\claude.exe';
        return fallback;
      }),
      setSetting,
      getPlatform: jest.fn(async () => 'win32'),
      claudeInstallStatus: jest.fn(async () => ({ installed: false, path: 'C:\\Novi\\claude\\claude.exe', version: null })),
      claudeStatus: jest.fn(async () => ({ installed: true, signedIn: false, detail: 'Not signed in.', binary: 'C:\\Tools\\claude.exe' })),
      browseForClaude: jest.fn(async () => 'D:\\claude.exe'),
      onClaudeInstallProgress: jest.fn(),
    };
    const container = document.createElement('div');
    const tab = new SettingsTab();
    tab.mount(container);
    tab.section = 'ai';
    await new Promise((r) => setTimeout(r, 20));
    const text = tab.getElement().textContent || '';
    expect(text).toContain('Existing Claude Code');
    const signIn = Array.from(tab.getElement().querySelectorAll('button'))
      .find((button) => button.textContent === 'Sign in with browser') as HTMLButtonElement;
    expect(signIn.disabled).toBe(false);
    const browse = Array.from(tab.getElement().querySelectorAll('button'))
      .find((button) => button.textContent === 'Browse') as HTMLButtonElement;
    browse.click();
    await new Promise((r) => setTimeout(r, 20));
    expect(setSetting).toHaveBeenCalledWith('claudeBinaryPath', 'D:\\claude.exe');
    tab.destroy();
    container.remove();
  });
});
