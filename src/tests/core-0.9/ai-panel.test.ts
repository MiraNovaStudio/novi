/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { AiPanel, aiPanelKeepsClipboard } from '../../renderer/components/AiPanel';

describe('AiPanel', () => {
  it('offers browser sign-in until the subscription is connected', () => {
    const panel = new AiPanel({ cwd: () => null });
    panel.setAuth({ installed: true, signedIn: false, detail: 'Not signed in.' });
    expect(panel.getElement().textContent).toContain('Sign in with browser');
    expect(panel.getElement().textContent).toContain('does not send an API key');

    panel.setAuth({ installed: true, signedIn: true, detail: 'Signed in with your Claude subscription.' });
    expect(panel.getElement().textContent).not.toContain('Sign in with browser');
    expect(panel.getElement().textContent).toContain('Subscription');
    panel.destroy();
  });

  it('shows Thinking until the reply arrives', async () => {
    let finish: (value: { ok: boolean; text: string; files: string[] }) => void = () => {};
    (window as unknown as { api: { claudePrompt: jest.Mock } }).api = {
      claudePrompt: jest.fn(() => new Promise((resolve) => { finish = resolve; })),
    };
    const panel = new AiPanel({ cwd: () => '/work' });
    panel.setAuth({ installed: true, signedIn: true, detail: 'Signed in.' });
    const input = panel.getElement().querySelector('textarea') as HTMLTextAreaElement;
    input.value = 'edit the file';
    const send = Array.from(panel.getElement().querySelectorAll('button'))
      .find((button) => button.textContent === 'Send') as HTMLButtonElement;
    send.click();
    expect(panel.getElement().querySelector('[data-claude-thinking]')?.textContent).toContain('Thinking');
    expect(panel.getElement().textContent).toContain('Thinking');
    finish({ ok: true, text: 'Done.', files: [] });
    await Promise.resolve();
    expect(panel.getElement().querySelector('[data-claude-thinking]')).toBeNull();
    expect(panel.getElement().textContent).toContain('Done.');
    expect(panel.getElement().textContent).toContain('Subscription');
    panel.destroy();
  });

  it('leaves copy and paste with the panel while text there is selected', () => {
    expect(aiPanelKeepsClipboard('copy', true, false)).toBe(true);
    expect(aiPanelKeepsClipboard('paste', true, false)).toBe(true);
    expect(aiPanelKeepsClipboard('copy', false, true)).toBe(true);
    expect(aiPanelKeepsClipboard('paste', false, true)).toBe(false);
    expect(aiPanelKeepsClipboard('save', true, true)).toBe(false);
  });

  it('copies chat text and pastes into the prompt from the right-click menu', async () => {
    const write = jest.fn(async () => {});
    (window as unknown as { api: { claudePrompt: jest.Mock; clipboardWriteText: jest.Mock; clipboardReadText: jest.Mock } }).api = {
      claudePrompt: jest.fn(async () => ({ ok: true, text: 'Use 0.3.2', files: [] })),
      clipboardWriteText: write,
      clipboardReadText: jest.fn(async () => 'pasted line'),
    };
    const panel = new AiPanel({ cwd: () => '/work' });
    panel.setAuth({ installed: true, signedIn: true, detail: 'Signed in.' });
    const transcript = panel.getElement().querySelector('.git-panel-scroll') as HTMLElement;
    expect(transcript.style.userSelect).toBe('text');
    const input = panel.getElement().querySelector('textarea') as HTMLTextAreaElement;
    input.value = 'bump';
    (Array.from(panel.getElement().querySelectorAll('button')).find((button) => button.textContent === 'Send') as HTMLButtonElement).click();
    await Promise.resolve();
    await Promise.resolve();
    const body = panel.getElement().querySelector('[data-claude-line="claude"] [data-claude-text]') as HTMLElement;
    body.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 20, clientY: 20 }));
    const copyMenu = document.querySelector('[data-claude-menu]') as HTMLElement;
    expect(copyMenu.textContent).toContain('Copy');
    (Array.from(copyMenu.querySelectorAll('div')).find((row) => row.textContent === 'Copy') as HTMLElement).click();
    expect(write).toHaveBeenCalledWith('Use 0.3.2');

    input.value = 'hello claude';
    input.selectionStart = 0;
    input.selectionEnd = 5;
    input.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 30, clientY: 30 }));
    const fieldMenu = document.querySelector('[data-claude-menu]') as HTMLElement;
    expect(fieldMenu.textContent).toContain('Paste');
    (Array.from(fieldMenu.querySelectorAll('div')).find((row) => row.textContent === 'Paste') as HTMLElement).click();
    await Promise.resolve();
    expect(input.value).toBe('pasted line claude');
    panel.destroy();
    expect(document.querySelector('[data-claude-menu]')).toBeNull();
  });
});
