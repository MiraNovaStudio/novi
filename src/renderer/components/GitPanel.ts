/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

/**
 * GitPanel - Git source control panel (vanilla TS)
 */

import { Component } from '../core/component.js';
import { el, clearChildren, setStyles } from '../core/dom.js';
import type { GitStatus, GitFileStatus, GitBranchList } from '../../types/global';

/** Wait after a git-change event before refreshing. git status is cheap. */
export const GIT_PANEL_REFRESH_DEBOUNCE_MS = 300;
/** How often to fetch origin so behind/ahead can update while the panel is open. */
export const GIT_REMOTE_POLL_MS = 30000;
/** How long each pull/push status line stays in the panel. */
export const GIT_PANEL_STATUS_STEP_MS = 3000;
/** Same dark green as the file-tree + icon when every change is staged. */
export const GIT_PANEL_STAGED = '#237a46';
/** Muted dark red for unstaged files — readable, not alarm-red. */
export const GIT_PANEL_UNSTAGED = '#8a3d3d';
/** Wide enough for "↑ Push" / "Commit" / "↓ Pull" at 12px so labels never clip. */
export const GIT_PANEL_ACTION_MIN_WIDTH = '72px';

export interface GitPanelConfig {
  workspaceRoot: string | null;
  onRefreshStatus?: () => void;
  onToggleFiles?: () => void;
}

export class GitPanel extends Component {
  private _workspaceRoot: string | null;
  private onRefreshStatus?: () => void;
  private onToggleFiles?: () => void;

  private gitStatus: GitStatus | null = null;
  private commitMessage = '';
  private isCommitting = false;
  private isPushing = false;
  private isPulling = false;
  private error: string | null = null;
  private success: string | null = null;
  private needsCredentials = false;
  private credentialInput = '';
  private credentialPrompt = '';
  private credentialPlaceholder = 'Password or Personal Access Token';
  private changeDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private changeListenerRegistered = false;
  private statusRequestId = 0;
  private statusInFlight = false;
  private statusQueued = false;
  private remotePollTimer: ReturnType<typeof setInterval> | null = null;
  private remoteFetchInFlight = false;
  private statusTimer: ReturnType<typeof setTimeout> | null = null;
  private statusToken = 0;
  private branchPickerEl: HTMLElement | null = null;
  private branchPickerBodyEl: HTMLElement | null = null;
  private branchPickerCreateEl: HTMLElement | null = null;
  private branchSearch = '';
  private branchList: GitBranchList | null = null;
  private creatingBranch = false;
  private newBranchName = '';
  private branchBusy = false;
  private onDocPointerDown: ((e: MouseEvent) => void) | null = null;
  private onDocKeyDown: ((e: KeyboardEvent) => void) | null = null;

  // DOM elements — the commit textarea is created once and never replaced,
  // so a git-status poll cannot steal focus while the user is typing.
  private containerEl: HTMLElement;
  private repoLayoutEl: HTMLElement | null = null;
  private headerEl: HTMLElement | null = null;
  private commitTextarea: HTMLTextAreaElement | null = null;
  private commitActionsEl: HTMLElement | null = null;
  private statusContainerEl: HTMLElement | null = null;
  private credentialBoxEl: HTMLElement | null = null;
  private credentialPromptEl: HTMLElement | null = null;
  private credentialInputEl: HTMLInputElement | null = null;
  private filesListEl: HTMLElement | null = null;
  private emptyEl: HTMLElement | null = null;

  constructor(config: GitPanelConfig) {
    super('div');
    this._workspaceRoot = config.workspaceRoot;
    this.onRefreshStatus = config.onRefreshStatus;
    this.onToggleFiles = config.onToggleFiles;

    this.containerEl = this.el;
    setStyles(this.containerEl, {
      display: 'flex', flexDirection: 'column', height: '100%',
      backgroundColor: '#252526', color: '#cccccc', overflow: 'hidden',
      position: 'relative',
    });
  }

  set workspaceRoot(root: string | null) {
    const changed = this._workspaceRoot !== root;
    this._workspaceRoot = root;
    if (changed) {
      this.closeBranchPicker();
      this.gitStatus = null;
      this.render();
      if (root) this.startWatching();
    }
  }

  protected onMount(): void {
    this.render();
    if (this._workspaceRoot) this.startWatching();
    this.setupChangeListener();

    // Credential listener
    if (window.api?.gitOnCredentialRequest) {
      window.api.gitOnCredentialRequest((request: any) => {
        this.credentialPrompt = request.prompt;
        this.credentialPlaceholder = request.type === 'passphrase'
          ? 'SSH key passphrase'
          : 'Password or Personal Access Token';
        this.needsCredentials = true;
        this.credentialInput = '';
        if (this.credentialInputEl) this.credentialInputEl.value = '';
        this.error = null;
        this.render();
      });
      this.addCleanup(() => window.api?.gitRemoveCredentialListener?.());
    }
  }

  private startWatching(): void {
    if (!this._workspaceRoot || !window.api?.gitStartWatching) return;
    const normalized = this._workspaceRoot.replace(/\\/g, '/');
    if (/^[A-Za-z]:\/?$/.test(normalized)) return;

    const root = this._workspaceRoot;
    this.stopRemotePoll();
    setTimeout(() => {
      window.api.gitStartWatching(root).catch(() => {});
      this.refreshStatus();
      void this.refreshRemote();
      this.remotePollTimer = setInterval(() => void this.refreshRemote(), GIT_REMOTE_POLL_MS);
    }, 100);
  }

  /**
   * Registers the `.git`-change IPC listener exactly once for this component's
   * lifetime. window.api.gitOnChange() is a bare ipcRenderer.on() with no
   * dedup, and startWatching() re-runs on every workspaceRoot change (every
   * tab switch / tree navigation) — calling gitOnChange() from there piled up
   * listeners that all shared changeDebounceTimer, clobbering each other's
   * pending refresh so only the last-registered listener's (possibly stale)
   * root ever actually got refreshed. Reading this._workspaceRoot at fire
   * time instead of capturing it means one listener stays correct across
   * every future root change.
   */
  private setupChangeListener(): void {
    if (this.changeListenerRegistered || !window.api?.gitOnChange) return;
    this.changeListenerRegistered = true;

    window.api.gitOnChange(() => {
      // Debounce: many file changes fire rapidly — only refresh once they settle.
      if (this.changeDebounceTimer) clearTimeout(this.changeDebounceTimer);
      this.changeDebounceTimer = setTimeout(() => {
        this.changeDebounceTimer = null;
        const root = this._workspaceRoot;
        if (root) void this.applyStatusFrom(root);
      }, GIT_PANEL_REFRESH_DEBOUNCE_MS);
    });

    this.addCleanup(() => {
      if (this.changeDebounceTimer) { clearTimeout(this.changeDebounceTimer); this.changeDebounceTimer = null; }
      this.stopRemotePoll();
      this.stopStatusTimer();
      this.closeBranchPicker();
      window.api?.gitRemoveChangeListener?.();
      window.api?.gitStopWatching?.().catch(() => {});
    });
  }

  private async applyStatusFrom(root: string): Promise<void> {
    if (!window.api?.gitManualRefresh) return;
    if (this.statusInFlight) {
      this.statusQueued = true;
      return;
    }
    this.statusInFlight = true;
    const requestId = ++this.statusRequestId;
    try {
      const status = await window.api.gitManualRefresh(root);
      if (requestId !== this.statusRequestId || this._workspaceRoot !== root) return;
      this.gitStatus = status;
      if (!this.needsCredentials) this.error = null;
      if (!status.isRepo) this.onToggleFiles?.();
      this.onRefreshStatus?.();
    } catch (_) {
      if (requestId !== this.statusRequestId) return;
      if (!this.needsCredentials) this.error = 'Failed to get Git status';
    } finally {
      this.statusInFlight = false;
      if (this.statusQueued) {
        this.statusQueued = false;
        const current = this._workspaceRoot;
        if (current) void this.applyStatusFrom(current);
      }
    }
    if (requestId === this.statusRequestId) this.render();
  }

  private async refreshStatus(): Promise<void> {
    if (!this._workspaceRoot) return;
    await this.applyStatusFrom(this._workspaceRoot);
  }

  private stopRemotePoll(): void {
    if (this.remotePollTimer) {
      clearInterval(this.remotePollTimer);
      this.remotePollTimer = null;
    }
  }

  private async refreshRemote(): Promise<void> {
    const root = this._workspaceRoot;
    if (!root || !window.api?.gitFetch || this.remoteFetchInFlight) return;
    if (this.needsCredentials || this.isPushing || this.isPulling) return;
    this.remoteFetchInFlight = true;
    try {
      await window.api.gitFetch(root);
      if (this._workspaceRoot === root) await this.refreshStatus();
    } catch {
      // Offline or auth — local status still works; Pull stays available.
    } finally {
      this.remoteFetchInFlight = false;
    }
  }

  private async handleStageFile(filePath: string): Promise<void> {
    if (!this._workspaceRoot || !window.api?.gitStageFile) return;
    try { await window.api.gitStageFile(this._workspaceRoot, filePath); await this.refreshStatus(); }
    catch (_) { this.error = 'Failed to stage file'; this.render(); }
  }

  private async handleStageAll(): Promise<void> {
    if (!this._workspaceRoot || !window.api?.gitStageFile || !this.gitStatus) return;
    const paths = this.gitStatus.files.filter((file) => !file.staged).map((file) => file.path);
    if (paths.length === 0) return;
    try {
      for (const filePath of paths) {
        const ok = await window.api.gitStageFile(this._workspaceRoot, filePath);
        if (!ok) throw new Error('stage failed');
      }
      await this.refreshStatus();
    } catch (_) {
      this.error = 'Failed to stage files';
      this.render();
    }
  }

  private async handleUnstageFile(filePath: string): Promise<void> {
    if (!this._workspaceRoot || !window.api?.gitUnstageFile) return;
    try { await window.api.gitUnstageFile(this._workspaceRoot, filePath); await this.refreshStatus(); }
    catch (_) { this.error = 'Failed to unstage file'; this.render(); }
  }

  private async handleCommit(): Promise<void> {
    if (!this._workspaceRoot || !window.api?.gitCommit) return;
    this.isCommitting = true; this.error = null; this.success = null; this.render();
    try {
      const result = await window.api.gitCommit(this._workspaceRoot, this.commitMessage.trim());
      if (result.success) {
        this.success = 'Committed successfully'; this.commitMessage = '';
        await this.refreshStatus();
        setTimeout(() => { this.success = null; this.render(); }, 3000);
      } else { this.error = result.error || 'Commit failed'; }
    } catch (_) { this.error = 'Failed to commit changes'; }
    this.isCommitting = false; this.render();
  }

  private async handlePush(): Promise<void> {
    if (!this._workspaceRoot || !window.api?.gitPush) return;
    this.isPushing = true; this.error = null; this.success = null; this.render();
    try {
      const result = await window.api.gitPush(this._workspaceRoot);
      this.isPushing = false;
      if (result.success) {
        await this.refreshStatus();
        this.announceOperation('Push complete');
      } else {
        this.announceOperation(result.error || 'Push failed', true);
      }
    } catch (_) {
      this.isPushing = false;
      this.announceOperation('Push failed', true);
    }
  }

  private async handlePull(): Promise<void> {
    if (!this._workspaceRoot || !window.api?.gitPull) return;
    this.isPulling = true; this.error = null; this.success = null; this.render();
    try {
      const result = await window.api.gitPull(this._workspaceRoot);
      this.isPulling = false;
      if (result.success) {
        await this.refreshStatus();
        this.announceOperation(this.pullStatusLines(result), false, GIT_PANEL_STATUS_STEP_MS);
      } else {
        this.announceOperation(result.error || 'Pull failed', true);
      }
    } catch (_) {
      this.isPulling = false;
      this.announceOperation('Pull failed', true);
    }
  }

  private pullStatusLines(result: { message?: string; messages?: string[] }): string[] {
    if (result.messages && result.messages.length > 0) return result.messages;
    if (result.message) {
      return result.message.split(/(?<=\.)\s+/).map((part) => part.trim()).filter(Boolean);
    }
    return ['Pull complete'];
  }

  private stopStatusTimer(): void {
    if (this.statusTimer) {
      clearTimeout(this.statusTimer);
      this.statusTimer = null;
    }
    this.statusToken += 1;
  }

  private announceOperation(message: string | string[], failed = false, stepMs = 5000): void {
    const parts = (Array.isArray(message) ? message : [message]).map((part) => part.trim()).filter(Boolean);
    this.stopStatusTimer();
    const token = ++this.statusToken;
    const show = (index: number): void => {
      if (token !== this.statusToken) return;
      if (index >= parts.length) {
        if (failed) {
          if (this.error === parts[parts.length - 1]) this.error = null;
        } else if (this.success === parts[parts.length - 1]) {
          this.success = null;
        }
        this.render();
        (window as any).__statusBarAPI?.setStatus?.('Ready');
        return;
      }
      const text = parts[index];
      if (failed) {
        this.error = text;
        this.success = null;
      } else {
        this.success = text;
        this.error = null;
      }
      (window as any).__statusBarAPI?.setStatus?.(text);
      this.render();
      this.statusTimer = setTimeout(() => show(index + 1), stepMs);
    };
    show(0);
  }

  private async handleCredentialSubmit(): Promise<void> {
    if (!this.credentialInput.trim() || !window.api?.gitProvideCredentials) return;
    try { await window.api.gitProvideCredentials({ password: this.credentialInput, cancelled: false }); }
    catch (_) {}
    this.needsCredentials = false; this.credentialInput = '';
    if (this.credentialInputEl) this.credentialInputEl.value = '';
    this.render();
  }

  private async handleCredentialCancel(): Promise<void> {
    if (window.api?.gitProvideCredentials) {
      try { await window.api.gitProvideCredentials({ cancelled: true }); } catch (_) {}
    }
    this.needsCredentials = false; this.credentialInput = '';
    if (this.credentialInputEl) this.credentialInputEl.value = '';
    this.error = 'Authentication cancelled';
    this.render();
    setTimeout(() => { this.error = null; this.render(); }, 3000);
  }

  private render(): void {
    if (!this._workspaceRoot) {
      this.renderEmptyState('No workspace open', 'Open a folder to see Git status');
      return;
    }
    if (!this.gitStatus) {
      this.renderEmptyState('Loading Git status...');
      return;
    }
    if (!this.gitStatus.isRepo) {
      this.renderEmptyState('Not a Git repository', 'Initialize Git to track changes');
      return;
    }

    this.hideEmptyState();
    this.ensureRepoLayout();
    this.syncRepoLayout();
  }

  private hideEmptyState(): void {
    if (this.emptyEl) {
      this.emptyEl.remove();
      this.emptyEl = null;
    }
  }

  private ensureRepoLayout(): void {
    if (this.repoLayoutEl) {
      this.repoLayoutEl.style.display = 'flex';
      return;
    }

    this.headerEl = el('div');
    setStyles(this.headerEl, {
      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
      height: '35px', padding: '0 12px', flexShrink: '0',
      gap: '4px', overflow: 'hidden', minWidth: '0',
    });

    const commitSection = el('div');
    setStyles(commitSection, { padding: '8px 12px 12px', flexShrink: '0' });

    this.commitTextarea = document.createElement('textarea');
    this.commitTextarea.placeholder = 'Commit message (optional)...';
    setStyles(this.commitTextarea, {
      width: '100%', minHeight: '60px', padding: '10px 12px', backgroundColor: '#2d2d30',
      color: '#cccccc', border: 'none', borderRadius: '8px',
      fontSize: '12px', fontFamily: 'inherit', resize: 'none', marginBottom: '10px', boxSizing: 'border-box',
    });
    this.commitTextarea.addEventListener('input', () => {
      this.commitMessage = this.commitTextarea!.value;
    });

    this.commitActionsEl = el('div');
    setStyles(this.commitActionsEl, {
      display: 'flex', gap: '4px', marginBottom: '8px',
      width: '100%', minWidth: '0', boxSizing: 'border-box',
    });

    this.statusContainerEl = el('div');
    setStyles(this.statusContainerEl, { minHeight: '32px', display: 'flex', alignItems: 'center' });

    this.credentialPromptEl = el('div');
    setStyles(this.credentialPromptEl, { fontSize: '11px', color: '#cccccc', textAlign: 'center' });
    this.credentialInputEl = document.createElement('input');
    this.credentialInputEl.type = 'password';
    setStyles(this.credentialInputEl, {
      width: '100%', padding: '8px 12px', backgroundColor: '#2d2d30', color: '#cccccc',
      border: 'none', borderRadius: '8px', fontSize: '12px', fontFamily: 'inherit', outline: 'none',
      boxSizing: 'border-box',
    });
    this.credentialInputEl.addEventListener('input', () => {
      this.credentialInput = this.credentialInputEl!.value;
    });
    this.credentialInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); void this.handleCredentialSubmit(); }
      else if (e.key === 'Escape') { e.preventDefault(); void this.handleCredentialCancel(); }
    });
    const credHint = el('div', {}, 'Press Enter to submit, Escape to cancel');
    setStyles(credHint, { fontSize: '10px', color: '#808080', textAlign: 'center' });
    this.credentialBoxEl = el('div');
    setStyles(this.credentialBoxEl, {
      width: '100%', padding: '8px 0', display: 'flex', flexDirection: 'column', gap: '6px',
    });
    this.credentialBoxEl.append(this.credentialPromptEl, this.credentialInputEl, credHint);

    commitSection.append(this.commitTextarea, this.commitActionsEl, this.statusContainerEl);

    this.filesListEl = el('div');
    this.filesListEl.className = 'git-panel-scroll';
    setStyles(this.filesListEl, { flex: '1', overflow: 'auto' });

    this.repoLayoutEl = el('div');
    setStyles(this.repoLayoutEl, {
      display: 'flex', flexDirection: 'column', height: '100%',
    });
    this.repoLayoutEl.append(this.headerEl, commitSection, this.filesListEl);
    this.containerEl.appendChild(this.repoLayoutEl);
  }

  private syncRepoLayout(): void {
    if (!this.gitStatus || !this.headerEl || !this.commitTextarea || !this.commitActionsEl || !this.statusContainerEl || !this.filesListEl) return;

    const stagedFiles = this.gitStatus.files.filter(f => f.staged);
    const unstagedFiles = this.gitStatus.files.filter(f => !f.staged);
    const typing = document.activeElement === this.commitTextarea;

    if (!this.branchPickerEl) {
      clearChildren(this.headerEl);
      const branchLabel = this.gitStatus.branch || 'detached';
      const branchInfo = el('div');
      setStyles(branchInfo, {
        display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px',
        flex: '1', minWidth: '0', overflow: 'hidden',
      });
      const trigger = el('button', { type: 'button', className: 'git-branch-trigger', title: branchLabel });
      setStyles(trigger, {
        display: 'flex', alignItems: 'center', gap: '6px',
        flex: '1', minWidth: '0', overflow: 'hidden',
        backgroundColor: '#2d2d30', border: 'none', borderRadius: '8px',
        color: '#cccccc', fontSize: '12px', fontFamily: 'inherit',
        padding: '4px 8px', cursor: 'pointer',
      });
      const gitIcon = el('span', {}, '\u2387');
      setStyles(gitIcon, { flexShrink: '0' });
      const branchName = el('span', { title: branchLabel }, branchLabel);
      setStyles(branchName, {
        fontWeight: '600', overflow: 'hidden', textOverflow: 'ellipsis',
        whiteSpace: 'nowrap', minWidth: '0', flex: '1', textAlign: 'left',
      });
      const chevron = el('span', {}, '\u25BE');
      setStyles(chevron, { flexShrink: '0', fontSize: '10px', opacity: '0.8' });
      trigger.append(gitIcon, branchName, chevron);
      trigger.addEventListener('click', (e) => { e.stopPropagation(); void this.toggleBranchPicker(); });
      branchInfo.appendChild(trigger);
      if (this.gitStatus.ahead > 0) branchInfo.appendChild(this.makeBadge(`\u2191${this.gitStatus.ahead}`));
      if (this.gitStatus.behind > 0) branchInfo.appendChild(this.makeBadge(`\u2193${this.gitStatus.behind}`));
      const headerBtns = el('div');
      setStyles(headerBtns, { display: 'flex', gap: '4px', flexShrink: '0' });
      headerBtns.appendChild(this.makeIconBtn('\u27F3', 'Refresh', () => { void this.refreshRemote(); }));
      if (this.onToggleFiles) {
        headerBtns.appendChild(this.makeIconBtn('\u2190', 'Show Files', () => this.onToggleFiles!()));
      }
      this.headerEl.append(branchInfo, headerBtns);
    }

    if (!typing) this.commitTextarea.value = this.commitMessage;
    this.commitTextarea.disabled = this.isCommitting;

    clearChildren(this.commitActionsEl);
    const commitBtn = this.makeBtn(
      'Commit',
      () => this.handleCommit(),
      this.isCommitting || stagedFiles.length === 0
    );
    const pushBtn = this.makeBtn(
      '\u2191 Push',
      () => this.handlePush(),
      this.isPushing || this.gitStatus.ahead === 0
    );
    const pullBtn = this.makeBtn(
      '\u2193 Pull',
      () => this.handlePull(),
      this.isPulling
    );
    const actionBtnSize: Partial<CSSStyleDeclaration> = {
      flex: `1 0 ${GIT_PANEL_ACTION_MIN_WIDTH}`,
      minWidth: GIT_PANEL_ACTION_MIN_WIDTH,
      boxSizing: 'border-box',
      textAlign: 'center',
      whiteSpace: 'nowrap',
      overflow: 'visible',
      padding: '6px 8px',
    };
    setStyles(commitBtn, actionBtnSize);
    setStyles(pushBtn, actionBtnSize);
    setStyles(pullBtn, actionBtnSize);
    this.commitActionsEl.append(commitBtn, pushBtn, pullBtn);

    if (this.needsCredentials && this.credentialBoxEl && this.credentialPromptEl && this.credentialInputEl) {
      this.credentialPromptEl.textContent = this.credentialPrompt;
      this.credentialInputEl.placeholder = this.credentialPlaceholder;
      if (document.activeElement !== this.credentialInputEl) {
        this.credentialInputEl.value = this.credentialInput;
      }
      if (this.statusContainerEl.firstChild !== this.credentialBoxEl) {
        clearChildren(this.statusContainerEl);
        this.statusContainerEl.appendChild(this.credentialBoxEl);
      }
      if (!typing && document.activeElement !== this.credentialInputEl) {
        const input = this.credentialInputEl;
        setTimeout(() => input.focus(), 0);
      }
    } else if (this.error) {
      clearChildren(this.statusContainerEl);
      const msg = el('div', {}, this.error);
      setStyles(msg, {
        width: '100%', padding: '8px 12px', backgroundColor: '#5a1d1d', color: '#f48771',
        fontSize: '12px', textAlign: 'center', borderRadius: '8px', boxSizing: 'border-box',
      });
      this.statusContainerEl.appendChild(msg);
    } else if (this.success) {
      clearChildren(this.statusContainerEl);
      const msg = el('div', {}, this.success);
      setStyles(msg, {
        width: '100%', padding: '8px 12px', backgroundColor: '#1e5c1e', color: '#73c991',
        fontSize: '12px', textAlign: 'center', borderRadius: '8px', boxSizing: 'border-box',
      });
      this.statusContainerEl.appendChild(msg);
    } else if (this.isPushing || this.isPulling) {
      clearChildren(this.statusContainerEl);
      const row = el('div');
      setStyles(row, {
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
        width: '100%', padding: '8px 12px', boxSizing: 'border-box',
      });
      row.appendChild(this.makeSpinner(14));
      const label = el('span', {}, this.isPushing ? 'Pushing...' : 'Pulling...');
      setStyles(label, { fontSize: '12px', color: '#cccccc' });
      row.appendChild(label);
      this.statusContainerEl.appendChild(row);
    } else {
      clearChildren(this.statusContainerEl);
    }

    clearChildren(this.filesListEl);
    if (stagedFiles.length > 0) {
      this.filesListEl.appendChild(this.renderFileSection('STAGED CHANGES', stagedFiles, (f) => this.handleUnstageFile(f.path), '\u2212', 'Unstage', GIT_PANEL_STAGED));
    }
    if (unstagedFiles.length > 0) {
      this.filesListEl.appendChild(this.renderFileSection(
        'CHANGES',
        unstagedFiles,
        (f) => this.handleStageFile(f.path),
        '+',
        'Stage',
        GIT_PANEL_UNSTAGED,
        { label: 'Add all', title: 'Stage all changes', onClick: () => { void this.handleStageAll(); } },
      ));
    }
    if (this.gitStatus.files.length === 0) {
      const noChanges = el('div');
      setStyles(noChanges, { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px 20px', textAlign: 'center' });
      noChanges.appendChild(el('p', {}, 'No changes'));
      const sub = el('p', {}, 'Working tree is clean');
      setStyles(sub, { fontSize: '12px', color: '#808080', marginTop: '8px' });
      noChanges.appendChild(sub);
      this.filesListEl.appendChild(noChanges);
    }
  }

  private renderEmptyState(text: string, subtitle?: string): void {
    if (this.repoLayoutEl) this.repoLayoutEl.style.display = 'none';
    if (this.emptyEl) this.emptyEl.remove();
    const wrapper = el('div');
    setStyles(wrapper, { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', padding: '20px', textAlign: 'center' });
    wrapper.appendChild(el('p', {}, text));
    if (subtitle) {
      const sub = el('p', {}, subtitle);
      setStyles(sub, { fontSize: '12px', color: '#808080', marginTop: '8px' });
      wrapper.appendChild(sub);
    }
    this.emptyEl = wrapper;
    this.containerEl.appendChild(wrapper);
  }

  private async toggleBranchPicker(): Promise<void> {
    if (this.branchPickerEl) this.closeBranchPicker();
    else await this.openBranchPicker();
  }

  private async openBranchPicker(): Promise<void> {
    if (this.branchPickerEl || !this._workspaceRoot) return;
    this.branchSearch = '';
    this.creatingBranch = false;
    this.newBranchName = '';
    this.branchList = null;
    this.buildBranchPicker();
    this.onDocPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && this.branchPickerEl?.contains(target)) return;
      if (target instanceof Element && target.closest('.git-branch-trigger')) return;
      this.closeBranchPicker();
    };
    this.onDocKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (this.creatingBranch) {
        this.creatingBranch = false;
        this.syncBranchPickerCreate();
        return;
      }
      this.closeBranchPicker();
    };
    document.addEventListener('mousedown', this.onDocPointerDown);
    document.addEventListener('keydown', this.onDocKeyDown);
    await this.loadBranches();
  }

  private closeBranchPicker(): void {
    if (this.onDocPointerDown) document.removeEventListener('mousedown', this.onDocPointerDown);
    if (this.onDocKeyDown) document.removeEventListener('keydown', this.onDocKeyDown);
    this.onDocPointerDown = null;
    this.onDocKeyDown = null;
    this.branchPickerEl?.remove();
    this.branchPickerEl = null;
    this.branchPickerBodyEl = null;
    this.branchPickerCreateEl = null;
    this.creatingBranch = false;
    this.branchBusy = false;
  }

  private buildBranchPicker(): void {
    const picker = el('div', { className: 'git-branch-picker' });
    setStyles(picker, {
      position: 'absolute', top: '38px', left: '8px', right: '8px',
      maxHeight: '70%', display: 'flex', flexDirection: 'column',
      backgroundColor: '#1e1e1e', borderRadius: '8px', zIndex: '20',
      boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)', padding: '8px 0 4px',
    });

    const searchWrap = el('div');
    setStyles(searchWrap, { padding: '4px 10px 8px', flexShrink: '0' });
    const search = document.createElement('input');
    search.type = 'text';
    search.placeholder = 'Select a branch...';
    search.value = this.branchSearch;
    setStyles(search, {
      width: '100%', padding: '8px 10px 8px 28px', backgroundColor: '#2d2d30',
      color: '#cccccc', border: '1px solid #0078d4', borderRadius: '6px',
      fontSize: '12px', fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box',
    });
    search.addEventListener('input', () => {
      this.branchSearch = search.value;
      this.syncBranchPickerBody();
    });
    search.addEventListener('keydown', (e) => e.stopPropagation());
    const searchBox = el('div');
    setStyles(searchBox, { position: 'relative' });
    const icon = el('span', {}, '\u2315');
    setStyles(icon, {
      position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)',
      opacity: '0.7', fontSize: '13px', pointerEvents: 'none',
    });
    searchBox.append(icon, search);
    searchWrap.appendChild(searchBox);

    this.branchPickerBodyEl = el('div');
    this.branchPickerBodyEl.className = 'git-panel-scroll';
    setStyles(this.branchPickerBodyEl, { flex: '1', overflow: 'auto', minHeight: '0' });

    this.branchPickerCreateEl = el('div');
    setStyles(this.branchPickerCreateEl, { flexShrink: '0', padding: '4px 4px 6px' });

    picker.append(searchWrap, this.branchPickerBodyEl, this.branchPickerCreateEl);
    this.branchPickerEl = picker;
    this.containerEl.appendChild(picker);
    this.syncBranchPickerBody();
    this.syncBranchPickerCreate();
    setTimeout(() => search.focus(), 0);
  }

  private async loadBranches(): Promise<void> {
    const root = this._workspaceRoot;
    if (!root || !window.api?.gitListBranches) {
      this.branchList = { current: this.gitStatus?.branch ?? null, defaultBranch: null, branches: [], remotes: [] };
      this.syncBranchPickerBody();
      return;
    }
    try {
      this.branchList = await window.api.gitListBranches(root);
    } catch {
      this.branchList = { current: this.gitStatus?.branch ?? null, defaultBranch: null, branches: [], remotes: [] };
    }
    if (this.branchPickerEl) {
      this.syncBranchPickerBody();
      this.syncBranchPickerCreate();
    }
  }

  private filterNames(names: string[]): string[] {
    const q = this.branchSearch.trim().toLowerCase();
    if (!q) return names;
    return names.filter((name) => name.toLowerCase().includes(q));
  }

  private syncBranchPickerBody(): void {
    if (!this.branchPickerBodyEl) return;
    clearChildren(this.branchPickerBodyEl);
    const list = this.branchList;
    if (!list) {
      const loading = el('div', {}, 'Loading branches...');
      setStyles(loading, { padding: '12px', fontSize: '12px', color: '#808080', textAlign: 'center' });
      this.branchPickerBodyEl.appendChild(loading);
      return;
    }

    const current = list.current || this.gitStatus?.branch || null;
    if (current && current.toLowerCase().includes(this.branchSearch.trim().toLowerCase())) {
      this.branchPickerBodyEl.appendChild(this.sectionLabel('Current branch'));
      this.branchPickerBodyEl.appendChild(this.branchRow(current, true, list.defaultBranch === current, false));
    }

    const visible = this.filterNames(list.branches);
    this.branchPickerBodyEl.appendChild(this.sectionLabel(`All branches (${visible.length})`));
    if (visible.length === 0) {
      const empty = el('div', {}, 'No matching branches');
      setStyles(empty, { padding: '8px 14px', fontSize: '12px', color: '#808080' });
      this.branchPickerBodyEl.appendChild(empty);
    } else {
      for (const name of visible) {
        this.branchPickerBodyEl.appendChild(this.branchRow(name, name === current, list.defaultBranch === name, false));
      }
    }

    const remotes = this.filterNames(list.remotes ?? []).filter((name) => name.includes('/'));
    if (remotes.length > 0) {
      this.branchPickerBodyEl.appendChild(this.sectionLabel(`Remote branches (${remotes.length})`));
      const localSet = new Set(list.branches);
      for (const name of remotes) {
        const short = name.slice(name.indexOf('/') + 1);
        this.branchPickerBodyEl.appendChild(this.branchRow(name, short === current, false, localSet.has(short)));
      }
    }
  }

  private syncBranchPickerCreate(): void {
    if (!this.branchPickerCreateEl) return;
    clearChildren(this.branchPickerCreateEl);
    if (this.creatingBranch) {
      const input = document.createElement('input');
      input.type = 'text';
      input.placeholder = 'New branch name...';
      input.value = this.newBranchName;
      setStyles(input, {
        width: '100%', padding: '8px 10px', backgroundColor: '#2d2d30', color: '#cccccc',
        border: '1px solid #0078d4', borderRadius: '6px', fontSize: '12px',
        fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box',
      });
      input.addEventListener('input', () => { this.newBranchName = input.value; });
      input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); void this.submitCreateBranch(); }
        else if (e.key === 'Escape') { e.preventDefault(); this.creatingBranch = false; this.syncBranchPickerCreate(); }
      });
      this.branchPickerCreateEl.appendChild(input);
      setTimeout(() => input.focus(), 0);
      return;
    }
    const row = el('button', { type: 'button' });
    setStyles(row, {
      display: 'flex', alignItems: 'center', gap: '8px', width: '100%',
      background: 'none', border: 'none', color: '#cccccc', fontSize: '12px',
      fontFamily: 'inherit', padding: '8px 10px', cursor: 'pointer', borderRadius: '6px',
      textAlign: 'left',
    });
    row.append(el('span', {}, '+'), el('span', {}, 'Create new branch...'));
    row.addEventListener('mouseenter', () => { row.style.backgroundColor = '#2d2d30'; });
    row.addEventListener('mouseleave', () => { row.style.backgroundColor = 'transparent'; });
    row.addEventListener('click', () => {
      this.creatingBranch = true;
      this.newBranchName = '';
      this.syncBranchPickerCreate();
    });
    this.branchPickerCreateEl.appendChild(row);
  }

  private sectionLabel(text: string): HTMLElement {
    const label = el('div', {}, text);
    setStyles(label, {
      padding: '8px 14px 4px', fontSize: '11px', color: '#808080', fontWeight: '600',
    });
    return label;
  }

  private branchRow(name: string, isCurrent: boolean, isDefault: boolean, hasLocal: boolean): HTMLElement {
    const row = el('button', { type: 'button' });
    setStyles(row, {
      display: 'flex', alignItems: 'center', gap: '8px', width: '100%',
      background: 'none', border: 'none', color: '#cccccc', fontSize: '12px',
      fontFamily: 'inherit', padding: '6px 14px', cursor: this.branchBusy ? 'default' : 'pointer',
      textAlign: 'left',
    });
    const mark = el('span', {}, isCurrent ? '\u2713' : '');
    setStyles(mark, { width: '14px', flexShrink: '0', color: '#73c991' });
    const label = el('span', { title: name }, name);
    setStyles(label, {
      flex: '1', minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis',
      whiteSpace: 'nowrap', fontWeight: isCurrent ? '600' : '400',
    });
    row.append(mark, label);
    if (isDefault) row.appendChild(this.makeBadge('default'));
    if (hasLocal) row.appendChild(this.makeBadge('local'));
    if (!this.branchBusy) {
      row.addEventListener('mouseenter', () => { row.style.backgroundColor = '#2d2d30'; });
      row.addEventListener('mouseleave', () => { row.style.backgroundColor = 'transparent'; });
      row.addEventListener('click', () => { void this.handleCheckoutBranch(name); });
    }
    return row;
  }

  private async handleCheckoutBranch(name: string): Promise<void> {
    if (this.branchBusy || !this._workspaceRoot || !window.api?.gitCheckoutBranch) return;
    const current = this.branchList?.current || this.gitStatus?.branch;
    if (name === current) {
      this.closeBranchPicker();
      return;
    }
    if (current && (this.branchList?.remotes ?? []).includes(name)) {
      const short = name.slice(name.indexOf('/') + 1);
      if (short === current) {
        this.closeBranchPicker();
        return;
      }
    }
    this.branchBusy = true;
    this.syncBranchPickerBody();
    try {
      const result = await window.api.gitCheckoutBranch(this._workspaceRoot, name);
      if (result.success) {
        this.closeBranchPicker();
        await this.refreshStatus();
      } else {
        this.branchBusy = false;
        this.closeBranchPicker();
        this.announceOperation(result.error || 'Could not switch branch', true);
      }
    } catch {
      this.branchBusy = false;
      this.closeBranchPicker();
      this.announceOperation('Could not switch branch', true);
    }
  }

  private async submitCreateBranch(): Promise<void> {
    const name = this.newBranchName.trim();
    if (!name || this.branchBusy || !this._workspaceRoot || !window.api?.gitCreateBranch) return;
    this.branchBusy = true;
    try {
      const result = await window.api.gitCreateBranch(this._workspaceRoot, name);
      if (result.success) {
        this.closeBranchPicker();
        await this.refreshStatus();
      } else {
        this.branchBusy = false;
        this.closeBranchPicker();
        this.announceOperation(result.error || 'Could not create branch', true);
      }
    } catch {
      this.branchBusy = false;
      this.closeBranchPicker();
      this.announceOperation('Could not create branch', true);
    }
  }

  private renderFileSection(
    title: string,
    files: GitFileStatus[],
    onAction: (f: GitFileStatus) => void,
    actionLabel: string,
    actionTitle: string,
    accent: string,
    headerAction?: { label: string; title: string; onClick: () => void },
  ): HTMLElement {
    const section = el('div');
    section.style.marginTop = '4px';
    const titleEl = el('div', {}, title);
    setStyles(titleEl, { fontSize: '11px', fontWeight: '600', color: accent, letterSpacing: '0.4px' });
    if (headerAction) {
      const header = el('div');
      setStyles(header, {
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '4px 12px', gap: '8px',
      });
      header.appendChild(titleEl);
      const headerBtn = el('button', { type: 'button' }, headerAction.label);
      headerBtn.title = headerAction.title;
      setStyles(headerBtn, {
        background: 'none', border: 'none', color: accent, fontSize: '11px', fontWeight: '600',
        cursor: 'pointer', padding: '2px 4px', borderRadius: '8px', letterSpacing: '0.2px', flexShrink: '0',
      });
      headerBtn.addEventListener('click', (e) => { e.stopPropagation(); headerAction.onClick(); });
      header.appendChild(headerBtn);
      section.appendChild(header);
    } else {
      setStyles(titleEl, { padding: '4px 12px' });
      section.appendChild(titleEl);
    }

    for (const file of files) {
      const row = el('div');
      setStyles(row, {
        display: 'flex', alignItems: 'center', padding: '4px 10px', margin: '0 6px',
        fontSize: '12px', cursor: 'pointer', borderRadius: '8px',
      });
      row.addEventListener('mouseenter', () => { row.style.backgroundColor = '#2d2d30'; });
      row.addEventListener('mouseleave', () => { row.style.backgroundColor = 'transparent'; });

      const statusIcon = el('span', {}, this.getStatusIcon(file.status));
      setStyles(statusIcon, { width: '20px', fontWeight: '600', marginRight: '8px', color: accent });

      const fileName = el('span', {}, file.path);
      setStyles(fileName, { flex: '1', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: accent });

      const actionBtn = el('button', { type: 'button' }, actionLabel);
      actionBtn.title = actionTitle;
      setStyles(actionBtn, {
        background: 'none', border: 'none', color: '#cccccc', fontSize: '14px',
        cursor: 'pointer', padding: '2px 8px', opacity: '0.7', borderRadius: '8px',
      });
      actionBtn.addEventListener('click', (e) => { e.stopPropagation(); onAction(file); });

      row.append(statusIcon, fileName, actionBtn);
      section.appendChild(row);
    }
    return section;
  }

  private getStatusIcon(status: GitFileStatus['status']): string {
    const map: Record<string, string> = { modified: 'M', added: 'A', deleted: 'D', renamed: 'R', untracked: 'U' };
    return map[status] ?? '?';
  }

  private makeBadge(text: string): HTMLElement {
    const badge = el('span', {}, text);
    setStyles(badge, {
      padding: '2px 6px', backgroundColor: '#3e3e42', borderRadius: '10px',
      fontSize: '11px', flexShrink: '0',
    });
    return badge;
  }

  private makeIconBtn(icon: string, title: string, handler: () => void): HTMLElement {
    const btn = el('button', { type: 'button' }, icon);
    btn.title = title;
    setStyles(btn, {
      background: 'none', border: 'none', color: '#cccccc', fontSize: '16px',
      cursor: 'pointer', padding: '4px 8px', borderRadius: '8px',
    });
    btn.addEventListener('click', handler);
    return btn;
  }

  private ensureSpinKeyframes(): void {
    if (document.getElementById('novi-spin-keyframes')) return;
    const style = document.createElement('style');
    style.id = 'novi-spin-keyframes';
    style.textContent = '@keyframes novi-spin { to { transform: rotate(360deg); } }';
    document.head.appendChild(style);
  }

  private makeSpinner(size: number): HTMLElement {
    this.ensureSpinKeyframes();
    const spin = el('span', { className: 'git-panel-spinner', 'aria-label': 'Working' });
    setStyles(spin, {
      display: 'inline-block', width: `${size}px`, height: `${size}px`,
      border: '2px solid rgba(255,255,255,0.35)', borderTopColor: '#ffffff',
      borderRadius: '50%', boxSizing: 'border-box', flexShrink: '0',
      animation: 'novi-spin 0.8s linear infinite',
    });
    return spin;
  }

  private makeBtn(text: string, handler: () => void, disabled: boolean): HTMLElement {
    const btn = el('button', { type: 'button' }, text);
    setStyles(btn, {
      padding: '6px 14px', backgroundColor: '#0e639c', color: '#ffffff',
      border: 'none', borderRadius: '8px', fontSize: '12px', cursor: 'pointer', fontWeight: '500',
    });
    if (disabled) { setStyles(btn, { opacity: '0.5', cursor: 'not-allowed' }); btn.setAttribute('disabled', ''); }
    else { btn.addEventListener('click', handler); }
    return btn;
  }
}
