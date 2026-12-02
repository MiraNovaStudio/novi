/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

/**
 * Right-hand Claude panel. Chat uses the Claude Code subscription.
 * Claude may edit files. The file tree marks edits that git does not already show.
 */

import { Component } from '../core/component.js';
import { el, clearChildren, setStyles } from '../core/dom.js';
import type { ClaudeFileReview, ClaudeSessionInfo } from '../../core/claude-edits.js';

export interface AiPanelConfig {
  onChanged?: (files: string[], reviews: ClaudeFileReview[]) => void;
  onBusy?: (busy: boolean) => void;
  cwd: () => string | null;
}

/** Cut, copy, paste, and select-all stay with the panel instead of the editor. */
export function aiPanelKeepsClipboard(command: string, inField: boolean, selectionInPanel: boolean): boolean {
  if (command !== 'cut' && command !== 'copy' && command !== 'paste' && command !== 'select-all') return false;
  if (inField) return true;
  return command === 'copy' && selectionInPanel;
}

interface ChatLine {
  role: 'you' | 'claude' | 'note';
  text: string;
}

export class AiPanel extends Component {
  private onChanged?: (files: string[], reviews: ClaudeFileReview[]) => void;
  private onBusy?: (busy: boolean) => void;
  private cwd: () => string | null;
  private transcriptEl: HTMLElement;
  private loginEl: HTMLElement;
  private promptEl: HTMLTextAreaElement;
  private statusEl: HTMLElement;
  private sendBtn: HTMLButtonElement;
  private lines: ChatLine[] = [];
  private busy = false;
  private statusLabel = 'Checking sign-in…';
  private statusColor = '#999999';
  private signedIn = false;
  private installed = true;
  private loginOutput = '';
  private contextMenu: HTMLElement | null = null;
  private closeMenu?: (event: MouseEvent) => void;
  private resumeBtn: HTMLButtonElement;
  private sessionsEl: HTMLElement;
  private sessionsOpen = false;

  constructor(config: AiPanelConfig) {
    super('div');
    this.onChanged = config.onChanged;
    this.onBusy = config.onBusy;
    this.cwd = config.cwd;
    setStyles(this.el, {
      display: 'flex', flexDirection: 'column', height: '100%',
      backgroundColor: '#252526', color: '#cccccc', overflow: 'hidden',
      borderRadius: '12px',
    });

    const header = el('div');
    setStyles(header, {
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      padding: '8px 12px', flexShrink: '0',
    });
    const title = el('div', {}, 'Claude');
    setStyles(title, { fontSize: '13px', fontWeight: '600' });
    this.resumeBtn = el('button', { type: 'button', 'data-claude-resume': '1' }, 'Resume') as HTMLButtonElement;
    setStyles(this.resumeBtn, {
      marginLeft: '8px', padding: '2px 8px', border: 'none', borderRadius: '8px',
      backgroundColor: '#3c3c3c', color: '#cccccc', cursor: 'pointer', fontSize: '11px',
      display: 'none',
    });
    this.resumeBtn.addEventListener('click', () => { void this.toggleSessions(); });
    const heading = el('div');
    setStyles(heading, { display: 'flex', alignItems: 'center', minWidth: '0' });
    heading.append(title, this.resumeBtn);
    this.statusEl = el('div', {}, 'Checking sign-in…');
    setStyles(this.statusEl, { fontSize: '11px', color: '#999999' });
    header.append(heading, this.statusEl);

    this.sessionsEl = el('div', { 'data-claude-sessions': '1' });
    setStyles(this.sessionsEl, {
      display: 'none', maxHeight: '180px', overflow: 'auto', flexShrink: '0',
      padding: '0 12px 8px',
    });

    this.loginEl = el('div');
    setStyles(this.loginEl, {
      display: 'flex', flexDirection: 'column', gap: '8px',
      padding: '0 12px 8px', flexShrink: '0',
    });

    this.transcriptEl = el('div', { className: 'git-panel-scroll' });
    setStyles(this.transcriptEl, {
      flex: '1', overflow: 'auto', padding: '8px 12px', fontSize: '12px', lineHeight: '1.45',
      userSelect: 'text', cursor: 'text',
    });
    this.transcriptEl.addEventListener('contextmenu', (e) => this.showTranscriptMenu(e));

    this.promptEl = document.createElement('textarea');
    this.promptEl.className = 'claude-prompt-scroll';
    this.promptEl.placeholder = 'Ask Claude…';
    setStyles(this.promptEl, {
      width: '100%', minHeight: '64px', padding: '8px 10px', boxSizing: 'border-box',
      backgroundColor: '#2d2d30', color: '#cccccc', border: 'none', borderRadius: '8px',
      fontSize: '12px', fontFamily: 'inherit', resize: 'none',
    });
    this.promptEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        void this.send();
      }
    });
    this.promptEl.addEventListener('contextmenu', (e) => this.showFieldMenu(e, this.promptEl));
    const send = el('button', { type: 'button' }, 'Send') as HTMLButtonElement;
    this.sendBtn = send;
    setStyles(send, {
      marginTop: '6px', padding: '6px 12px', border: 'none', borderRadius: '8px',
      backgroundColor: '#0e639c', color: '#ffffff', cursor: 'pointer', fontSize: '12px',
    });
    send.addEventListener('click', () => { void this.send(); });
    const composer = el('div');
    setStyles(composer, { padding: '8px 12px 12px', flexShrink: '0' });
    composer.append(this.promptEl, send);

    this.el.append(header, this.sessionsEl, this.loginEl, this.transcriptEl, composer);
    this.renderLogin();
    this.renderTranscript();
  }

  setAuth(status: { installed: boolean; signedIn: boolean; detail: string }): void {
    this.installed = status.installed;
    this.signedIn = status.signedIn;
    this.statusLabel = status.signedIn ? 'Subscription' : (status.installed ? 'Not signed in' : 'Not installed');
    this.statusColor = status.signedIn ? '#89d185' : '#999999';
    this.resumeBtn.style.display = status.signedIn ? 'inline-block' : 'none';
    if (!status.signedIn) this.closeSessions();
    this.paintStatus();
    this.renderLogin();
  }

  private closeSessions(): void {
    this.sessionsOpen = false;
    this.sessionsEl.style.display = 'none';
    clearChildren(this.sessionsEl);
  }

  private async toggleSessions(): Promise<void> {
    if (this.sessionsOpen) {
      this.closeSessions();
      return;
    }
    const cwd = this.cwd();
    if (!cwd || !window.api?.claudeListSessions) {
      this.lines.push({ role: 'note', text: 'Open a folder first.' });
      this.renderTranscript();
      return;
    }
    this.sessionsOpen = true;
    this.sessionsEl.style.display = 'block';
    clearChildren(this.sessionsEl);
    const loading = el('div', {}, 'Looking up saved sessions…');
    setStyles(loading, { fontSize: '11px', color: '#999999' });
    this.sessionsEl.append(loading);
    let sessions: ClaudeSessionInfo[] = [];
    try {
      sessions = await window.api.claudeListSessions(cwd);
    } catch {
      sessions = [];
    }
    if (!this.sessionsOpen) return;
    this.paintSessions(cwd, sessions);
  }

  private paintSessions(cwd: string, sessions: ClaudeSessionInfo[]): void {
    clearChildren(this.sessionsEl);
    if (sessions.length === 0) {
      const empty = el('div', {}, 'No saved sessions for this folder.');
      setStyles(empty, { fontSize: '11px', color: '#999999' });
      this.sessionsEl.append(empty);
      return;
    }
    for (const session of sessions) {
      const row = el('button', { type: 'button', 'data-claude-session': session.id }, session.summary) as HTMLButtonElement;
      setStyles(row, {
        display: 'block', width: '100%', textAlign: 'left', marginTop: '4px',
        padding: '6px 8px', border: 'none', borderRadius: '8px',
        backgroundColor: '#2d2d30', color: '#cccccc', cursor: 'pointer', fontSize: '12px',
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      });
      row.addEventListener('click', () => {
        void window.api?.claudeUseSession?.(cwd, session.id);
        this.lines.push({
          role: 'note',
          text: `Resumed "${session.summary}". The next message continues that conversation.`,
        });
        this.closeSessions();
        this.renderTranscript();
      });
      this.sessionsEl.append(row);
    }
  }

  private paintStatus(): void {
    if (this.busy) {
      this.statusEl.textContent = 'Thinking';
      this.statusEl.style.color = '#c586c0';
      return;
    }
    this.statusEl.textContent = this.statusLabel;
    this.statusEl.style.color = this.statusColor;
  }

  appendLoginOutput(text: string): void {
    this.loginOutput = `${this.loginOutput}${text}`.slice(-4000);
    const box = this.loginEl.querySelector('[data-login-output]');
    if (box) box.textContent = this.loginOutput;
  }

  private renderLogin(): void {
    clearChildren(this.loginEl);
    if (this.signedIn) return;
    const hint = el('div', {}, this.installed
      ? 'Sign in with the browser. Novi uses your Claude subscription and does not send an API key.'
      : 'Download Claude Code from Settings, AI, then sign in here. Novi does not send an API key.');
    setStyles(hint, { fontSize: '11px', color: '#999999', lineHeight: '1.4' });
    const row = el('div');
    setStyles(row, { display: 'flex', gap: '6px' });
    const signIn = el('button', { type: 'button' }, 'Sign in with browser');
    setStyles(signIn, {
      padding: '6px 10px', border: 'none', borderRadius: '8px',
      backgroundColor: '#0e639c', color: '#ffffff', cursor: 'pointer', fontSize: '12px',
    });
    signIn.addEventListener('click', () => {
      void window.api?.claudeLogin?.().then((result) => {
        if (result && result.started === false && result.error) this.appendLoginOutput(result.error);
      });
    });
    const cancel = el('button', { type: 'button' }, 'Cancel');
    setStyles(cancel, {
      padding: '6px 10px', border: 'none', borderRadius: '8px',
      backgroundColor: '#3c3c3c', color: '#cccccc', cursor: 'pointer', fontSize: '12px',
    });
    cancel.addEventListener('click', () => { void window.api?.claudeLoginCancel?.(); });
    row.append(signIn, cancel);
    const output = el('div', { 'data-login-output': '1' }, this.loginOutput);
    setStyles(output, {
      fontSize: '11px', color: '#cccccc', whiteSpace: 'pre-wrap', maxHeight: '80px', overflow: 'auto',
      userSelect: 'text', cursor: 'text',
    });
    output.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const text = this.selectedText(output) || output.textContent || '';
      this.showMenu(e.clientX, e.clientY, [
        { label: 'Copy', run: () => { void this.writeClipboard(text); } },
      ]);
    });
    const codeRow = el('div');
    setStyles(codeRow, { display: 'flex', gap: '6px' });
    const code = document.createElement('input');
    code.type = 'text';
    code.placeholder = 'Paste the browser code';
    setStyles(code, {
      flex: '1', padding: '6px 8px', border: 'none', borderRadius: '8px',
      backgroundColor: '#2d2d30', color: '#cccccc', fontSize: '12px',
    });
    code.addEventListener('contextmenu', (e) => this.showFieldMenu(e, code));
    const submit = el('button', { type: 'button' }, 'Submit');
    setStyles(submit, {
      padding: '6px 10px', border: 'none', borderRadius: '8px',
      backgroundColor: '#3c3c3c', color: '#cccccc', cursor: 'pointer', fontSize: '12px',
    });
    submit.addEventListener('click', () => {
      const value = code.value.trim();
      if (!value) return;
      void window.api?.claudeLoginSubmit?.(value);
      code.value = '';
    });
    codeRow.append(code, submit);
    this.loginEl.append(hint, row, output, codeRow);
  }

  private renderTranscript(): void {
    clearChildren(this.transcriptEl);
    if (this.lines.length === 0) {
      const empty = el('div', {}, 'Claude can edit files in this folder. In a git repo those files show as modified. Anywhere else they get a mark in the file tree.');
      setStyles(empty, { color: '#808080', fontSize: '12px' });
      this.transcriptEl.appendChild(empty);
      return;
    }
    for (const line of this.lines) {
      const block = el('div');
      setStyles(block, { marginBottom: '10px', whiteSpace: 'pre-wrap' });
      const who = el('div', {}, line.role === 'you' ? 'You' : line.role === 'claude' ? 'Claude' : 'Note');
      setStyles(who, {
        fontSize: '10px', fontWeight: '600', marginBottom: '2px',
        color: line.role === 'you' ? '#9cdcfe' : line.role === 'claude' ? '#89d185' : '#999999',
      });
      const body = el('div', { 'data-claude-text': '1' }, line.text);
      block.setAttribute('data-claude-line', line.role);
      block.append(who, body);
      this.transcriptEl.appendChild(block);
    }
    if (this.busy) {
      const block = el('div', { 'data-claude-thinking': '1' });
      setStyles(block, { marginBottom: '10px' });
      const who = el('div', {}, 'Claude');
      setStyles(who, { fontSize: '10px', fontWeight: '600', marginBottom: '2px', color: '#c586c0' });
      const line = el('div', { className: 'claude-thinking' }, 'Thinking');
      setStyles(line, { color: '#c586c0' });
      block.append(who, line);
      this.transcriptEl.appendChild(block);
    }
    this.transcriptEl.scrollTop = this.transcriptEl.scrollHeight;
  }

  private async send(): Promise<void> {
    const text = this.promptEl.value.trim();
    if (!text || this.busy) return;
    const cwd = this.cwd();
    if (!cwd || !window.api?.claudePrompt) {
      this.lines.push({ role: 'note', text: 'Open a folder first.' });
      this.renderTranscript();
      return;
    }
    this.busy = true;
    this.onBusy?.(true);
    this.promptEl.value = '';
    this.sendBtn.disabled = true;
    this.sendBtn.textContent = 'Thinking';
    this.paintStatus();
    this.lines.push({ role: 'you', text });
    this.renderTranscript();
    try {
      const result = await window.api.claudePrompt(cwd, text);
      const answer = result.text || 'No reply.';
      this.lines.push({ role: 'claude', text: answer });
      if (result.files?.length || result.reviews?.length) this.onChanged?.(result.files ?? [], result.reviews ?? []);
    } catch {
      this.lines.push({ role: 'note', text: 'Claude did not answer.' });
    }
    this.busy = false;
    this.sendBtn.disabled = false;
    this.sendBtn.textContent = 'Send';
    this.paintStatus();
    this.renderTranscript();
    this.onBusy?.(false);
  }

  protected onDestroy(): void {
    this.hideMenu();
  }

  private showTranscriptMenu(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const message = (event.target as HTMLElement | null)?.closest?.('[data-claude-line]')
      ?.querySelector('[data-claude-text]')?.textContent ?? '';
    const text = this.selectedText(this.transcriptEl) || message;
    this.showMenu(event.clientX, event.clientY, [
      { label: 'Copy', run: () => { void this.writeClipboard(text); } },
    ]);
  }

  private showFieldMenu(event: MouseEvent, field: HTMLTextAreaElement | HTMLInputElement): void {
    event.preventDefault();
    event.stopPropagation();
    const start = field.selectionStart ?? 0;
    const end = field.selectionEnd ?? start;
    const selected = field.value.slice(start, end);
    this.showMenu(event.clientX, event.clientY, [
      { label: 'Copy', run: () => { void this.writeClipboard(selected || field.value); } },
      { label: 'Paste', run: () => { void this.pasteInto(field); } },
    ]);
  }

  private showMenu(x: number, y: number, items: { label: string; run: () => void }[]): void {
    this.hideMenu();
    const menu = document.createElement('div');
    menu.dataset.claudeMenu = '1';
    setStyles(menu, {
      position: 'fixed', top: `${y}px`, left: `${x}px`, zIndex: '10000',
      backgroundColor: '#2d2d30', border: '1px solid #454545', borderRadius: '3px',
      boxShadow: '0 2px 8px rgba(0, 0, 0, 0.5)', minWidth: '140px', padding: '4px 0',
    });
    for (const item of items) {
      const row = el('div', {}, item.label);
      setStyles(row, { padding: '6px 12px', fontSize: '13px', color: '#cccccc', cursor: 'pointer', userSelect: 'none' });
      row.addEventListener('mouseenter', () => { row.style.backgroundColor = '#37373d'; });
      row.addEventListener('mouseleave', () => { row.style.backgroundColor = 'transparent'; });
      row.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.hideMenu();
        item.run();
      });
      menu.appendChild(row);
    }
    document.body.appendChild(menu);
    const rect = menu.getBoundingClientRect();
    if (rect.right > window.innerWidth) menu.style.left = `${Math.max(0, x - rect.width)}px`;
    if (rect.bottom > window.innerHeight) menu.style.top = `${Math.max(0, y - rect.height)}px`;
    this.contextMenu = menu;
    const close = (event: MouseEvent) => {
      if (menu.contains(event.target as Node)) return;
      this.hideMenu();
    };
    this.closeMenu = close;
    setTimeout(() => {
      if (this.closeMenu === close) document.addEventListener('mousedown', close);
    }, 0);
  }

  private hideMenu(): void {
    if (this.closeMenu) document.removeEventListener('mousedown', this.closeMenu);
    this.closeMenu = undefined;
    this.contextMenu?.remove();
    this.contextMenu = null;
  }

  private selectedText(root: HTMLElement): string {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.anchorNode || !root.contains(sel.anchorNode)) return '';
    return sel.toString();
  }

  private async writeClipboard(text: string): Promise<void> {
    if (!text) return;
    await window.api?.clipboardWriteText?.(text);
  }

  private async pasteInto(field: HTMLTextAreaElement | HTMLInputElement): Promise<void> {
    const text = await window.api?.clipboardReadText?.();
    if (!text) return;
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? start;
    field.value = field.value.slice(0, start) + text + field.value.slice(end);
    const caret = start + text.length;
    field.selectionStart = caret;
    field.selectionEnd = caret;
    field.focus();
  }
}
