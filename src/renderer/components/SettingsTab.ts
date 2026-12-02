/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

/**
 * SettingsTab - Settings tab content area.
 * Displays settings for the selected section (Terminal, Editor, Novi).
 */

import { Component } from '../core/component.js';
import { el, clearChildren, setStyles } from '../core/dom.js';
import { ShortcutRecorder } from './ShortcutRecorder.js';
import {
  getShortcutsByCategory, computeEffectiveAccelerator, findConflict,
  formatAcceleratorForDisplay, defaultKeyboardShortcutsSettings, mergeKeyboardShortcutsSettings,
} from '../../core/shortcuts/shortcut-registry.js';
import type { KeyboardShortcutsSettings, ShortcutCategory, ShortcutDef } from '../../core/shortcuts/shortcut-registry.js';

export type SettingsSection = 'terminal' | 'editor' | 'extensions' | 'keyboard-shortcuts' | 'novi' | 'ai';
export type ShellType = 'gitbash' | 'cmd' | 'powershell' | 'wsl' | 'linux';

const DEFAULT_FONT_FAMILY = 'DejaVu Sans Mono';
const FONT_FAMILY_OPTIONS = [
  'DejaVu Sans Mono',
  'Cascadia Code',
  'Cascadia Mono',
  'Consolas',
  'Courier New',
  'Fira Code',
  'JetBrains Mono',
  'Lucida Console',
  'Source Code Pro',
];

interface ShellOption {
  type: ShellType;
  label: string;
  description: string;
  hasPath?: boolean;
  pathLabel?: string;
  unavailableReason?: string;
}

interface ExtensionInfo {
  name: string;
  displayName: string;
  version: string;
  description: string;
  publisher: string;
  languageId: string;
  fileExtensions: string[];
}

export class SettingsTab extends Component {
  private contentEl: HTMLElement;
  private activeSection: SettingsSection = 'terminal';
  private currentShellType: ShellType = 'gitbash';
  private currentShellPath = 'C:\\Program Files\\Git\\bin\\bash.exe';
  private platform: string = 'win32';
  private wslAvailable = false;
  private wslChecked = false;
  private hasBeenShown = false;
  private linuxUseDefault = true;
  private loadedExtensions: ExtensionInfo[] = [];
  private extensionsLoaded = false;
  private vimodeEnabled = false;
  private preserveNoviKeybindingsInVimEnabled = false;
  private terminalFollowsTree = true;
  private keeptabsEnabled = true;
  private gitenabledEnabled = true;
  private claudeEnabled = false;
  private claudeBinaryPath = '';
  private claudeCliInstalled = false;
  private claudeStatusRequested = false;
  private claudeStatusDetail = '';
  private claudeSignedIn = false;
  private claudeInstallRequested = false;
  private claudeInstallInfo: { installed: boolean; path: string; version: string | null } | null = null;
  private claudeInstalling = false;
  private claudeInstallReceived = 0;
  private claudeInstallTotal = 0;
  private claudeInstallError = '';
  private claudeInstallListening = false;
  private gitSshKey = '';
  private gitRememberSshPassword = false;
  private gitSshPasswordStored = false;
  private gitSshPasswordEncryption = true;
  private gitSshPasswordUnreadable = false;
  private gitSshPasswordError = '';
  private wordWrapDefault = false;
  private columnBreakEnabled = false;
  private columnBreakValue = 90;
  private columnBreakHard = false;
  private showRulerEnabled = false;
  private editorInsertSpaces = true;
  private editorTabSize = 4;
  private editorFontSize = 14;
  private editorFontFamily = DEFAULT_FONT_FAMILY;
  private terminalFontSize = 14;
  private terminalFontFamily = DEFAULT_FONT_FAMILY;
  private terminalScrollback = 25000;
  private shortcutsSubTab: ShortcutCategory = 'editorTerminal';
  private shortcutSettings: KeyboardShortcutsSettings = defaultKeyboardShortcutsSettings();
  private shortcutConflict: { rowId: string; message: string } | null = null;
  private activeRecorders: ShortcutRecorder[] = [];

  constructor() {
    super('div');
    setStyles(this.el, {
      flex: '1',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      backgroundColor: '#1e1e1e',
      color: '#cccccc',
    });

    this.contentEl = el('div');
    setStyles(this.contentEl, {
      flex: '1',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'auto',
      padding: '24px 40px',
    });

    this.el.appendChild(this.contentEl);
    this.loadSettings().then(() => this.render());
  }

  /** Called by App when the Settings panel actually becomes visible (as opposed to
   * being mounted-but-hidden at startup). Gates probes like the WSL availability
   * check so they don't run until the user actually opens Options → Terminal. */
  notifyShown(): void {
    if (this.hasBeenShown) return;
    this.hasBeenShown = true;
    this.render();
  }

  get section(): SettingsSection { return this.activeSection; }

  set section(value: SettingsSection) {
    if (this.activeSection !== value) {
      this.activeSection = value;
      this.render();
    }
  }

  private async loadSettings(): Promise<void> {
    try {
      this.platform = await window.api?.getPlatform?.() || 'win32';
      const st = await window.api?.getSetting<ShellType>('shellType');
      const sp = await window.api?.getSetting<string>('shellPath');
      const ud = await window.api?.getSetting<boolean>('shellUseDefault');
      if (this.platform === 'linux') {
        this.currentShellType = st || 'linux';
        this.currentShellPath = sp || '/bin/bash';
        this.linuxUseDefault = ud !== false;
      } else {
        this.currentShellType = st || 'gitbash';
        this.currentShellPath = sp || 'C:\\Program Files\\Git\\bin\\bash.exe';
      }
      this.vimodeEnabled = !!(await window.api?.getSetting<boolean>('vimode', false));
      this.preserveNoviKeybindingsInVimEnabled = !!(await window.api?.getSetting<boolean>('preserveNoviKeybindingsInVim', false));
      this.terminalFollowsTree = !(await window.api?.getSetting<boolean>('singlefiletree', false));
      this.keeptabsEnabled = (await window.api?.getSetting<boolean>('keeptabs', true)) !== false;
      this.gitenabledEnabled = (await window.api?.getSetting<boolean>('gitenabled', true)) !== false;
      this.claudeEnabled = (await window.api?.getSetting<boolean>('claudeEnabled', false)) === true;
      this.claudeBinaryPath = (await window.api?.getSetting<string>('claudeBinaryPath', '')) ?? '';
      this.gitSshKey = (await window.api?.getSetting<string>('gitSshKey', '')) ?? '';
      const sshPassword = await window.api?.gitSshPasswordStatus?.();
      this.gitRememberSshPassword = sshPassword?.remember ?? false;
      this.gitSshPasswordStored = sshPassword?.stored ?? false;
      this.gitSshPasswordEncryption = sshPassword?.encryptionAvailable !== false;
      this.gitSshPasswordUnreadable = sshPassword?.unreadable === true;
      this.wordWrapDefault = !!(await window.api?.getSetting<boolean>('wordwrap', false));
      this.columnBreakEnabled = !!(await window.api?.getSetting<boolean>('columnbreak', false));
      this.columnBreakValue = (await window.api?.getSetting<number>('columnbreakvalue', 90)) ?? 90;
      this.columnBreakHard = !!(await window.api?.getSetting<boolean>('columnbreakhard', false));
      this.showRulerEnabled = !!(await window.api?.getSetting<boolean>('showruler', false));
      this.editorInsertSpaces = (await window.api?.getSetting<boolean>('editorInsertSpaces', true)) !== false;
      this.editorTabSize = (await window.api?.getSetting<number>('editorTabSize', 4)) ?? 4;
      this.editorFontSize = (await window.api?.getSetting<number>('fontSize', 14)) ?? 14;
      this.editorFontFamily = (await window.api?.getSetting<string>('editorFontFamily', DEFAULT_FONT_FAMILY)) ?? DEFAULT_FONT_FAMILY;
      this.terminalFontSize = (await window.api?.getSetting<number>('terminalFontSize', 14)) ?? 14;
      this.terminalFontFamily = (await window.api?.getSetting<string>('terminalFontFamily', DEFAULT_FONT_FAMILY)) ?? DEFAULT_FONT_FAMILY;
      this.terminalScrollback = (await window.api?.getSetting<number>('terminalScrollback', 25000)) ?? 25000;
      const storedShortcuts = await window.api?.getSetting<Partial<KeyboardShortcutsSettings>>('keyboardShortcuts');
      this.shortcutSettings = mergeKeyboardShortcutsSettings(storedShortcuts);
    } catch { /* use defaults */ }
  }

  private render(): void {
    // Any ShortcutRecorder currently waiting for a keypress owns a window-level
    // keydown listener — destroy it before the DOM it lives in is torn down,
    // otherwise switching section/sub-tab mid-recording leaks that listener.
    for (const recorder of this.activeRecorders) recorder.destroy();
    this.activeRecorders = [];

    clearChildren(this.contentEl);
    switch (this.activeSection) {
      case 'terminal': this.renderTerminalSettings(); break;
      case 'editor': this.renderEditorSettings(); break;
      case 'extensions': this.renderExtensionsSettings(); break;
      case 'keyboard-shortcuts': this.renderKeyboardShortcutsSettings(); break;
      case 'novi': this.renderNoviSettings(); break;
      case 'ai': this.renderAiSettings(); break;
    }
  }

  private renderExtensionsSettings(): void {
    const heading = el('h2', {}, 'Extensions');
    setStyles(heading, { margin: '0 0 8px 0', fontWeight: '400', fontSize: '1.3em' });
    this.contentEl.appendChild(heading);

    const description = el('div', {}, 'Syntax extensions loaded from ~/.novi/extensions/');
    setStyles(description, {
      fontSize: '12px',
      opacity: '0.6',
      marginBottom: '20px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    this.contentEl.appendChild(description);

    if (!this.extensionsLoaded) {
      this.extensionsLoaded = true;
      const loading = el('div', {}, 'Loading...');
      setStyles(loading, { opacity: '0.5', fontSize: '13px', fontFamily: "'Segoe UI', sans-serif" });
      this.contentEl.appendChild(loading);
      window.api?.loadAllExtensions?.().then((result: any) => {
        if (result.success && result.extensions) {
          this.loadedExtensions = result.extensions;
        }
        this.render();
      }).catch(() => this.render());
      return;
    }

    if (this.loadedExtensions.length === 0) {
      const empty = el('div');
      setStyles(empty, {
        padding: '24px',
        textAlign: 'center',
        opacity: '0.5',
        fontSize: '13px',
        fontFamily: "'Segoe UI', sans-serif",
      });
      empty.appendChild(el('div', {}, 'No extensions installed.'));
      const hint = el('div', {}, 'Drop VSCode language extensions into ~/.novi/extensions/ to add syntax highlighting.');
      setStyles(hint, { marginTop: '8px', fontSize: '12px' });
      empty.appendChild(hint);
      this.contentEl.appendChild(empty);
      return;
    }

    for (const ext of this.loadedExtensions) {
      const card = el('div');
      setStyles(card, {
        padding: '12px 16px',
        marginBottom: '8px',
        backgroundColor: '#252526',
        borderRadius: '4px',
        border: '1px solid #3e3e42',
        fontFamily: "'Segoe UI', sans-serif",
      });

      const titleRow = el('div');
      setStyles(titleRow, { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' });

      const name = el('div', {}, ext.displayName);
      setStyles(name, { fontSize: '14px', fontWeight: '500' });
      titleRow.appendChild(name);

      const version = el('div', {}, `v${ext.version}`);
      setStyles(version, { fontSize: '11px', opacity: '0.5' });
      titleRow.appendChild(version);

      card.appendChild(titleRow);

      if (ext.description) {
        const desc = el('div', {}, ext.description);
        setStyles(desc, { fontSize: '12px', opacity: '0.6', marginBottom: '6px' });
        card.appendChild(desc);
      }

      const details = el('div');
      setStyles(details, { fontSize: '12px', opacity: '0.5', display: 'flex', gap: '16px' });

      details.appendChild(el('span', {}, `Language: ${ext.languageId}`));
      if (ext.fileExtensions?.length) {
        details.appendChild(el('span', {}, `Files: ${ext.fileExtensions.join(', ')}`));
      }
      if (ext.publisher) {
        details.appendChild(el('span', {}, `Publisher: ${ext.publisher}`));
      }

      card.appendChild(details);
      this.contentEl.appendChild(card);
    }
  }

  // --- Keyboard Shortcuts ---

  private renderKeyboardShortcutsSettings(): void {
    const heading = el('h2', {}, 'Keyboard Shortcuts');
    setStyles(heading, { margin: '0 0 24px 0', fontWeight: '400', fontSize: '1.3em' });
    this.contentEl.appendChild(heading);

    const subNav = el('div');
    setStyles(subNav, { display: 'flex', gap: '8px', marginBottom: '20px' });
    // Novi (app-level: New File, Settings, New Terminal, ...) is merged into
    // the same tab as Terminal + Editor — you're mainly ever in a terminal or
    // an editor, so a separate "Novi" tab just added a click for no benefit.
    // Editor-only shortcuts (Save, Undo, Find, Monaco built-ins — meaningless
    // on a terminal) stay a distinct tab.
    const subTabs: { id: ShortcutCategory; label: string }[] = [
      { id: 'editorTerminal', label: 'Terminal + Editor' },
      { id: 'editor', label: 'Editor' },
    ];
    for (const tab of subTabs) {
      const isActive = this.shortcutsSubTab === tab.id;
      const pill = el('div', {}, tab.label);
      setStyles(pill, {
        padding: '6px 14px', borderRadius: '14px', fontSize: '12px', cursor: 'pointer',
        fontFamily: "'Segoe UI', sans-serif",
        background: isActive ? '#0e639c' : '#3c3c3c',
        color: isActive ? '#ffffff' : '#cccccc',
      });
      pill.addEventListener('click', () => {
        if (this.shortcutsSubTab === tab.id) return;
        this.shortcutsSubTab = tab.id;
        this.shortcutConflict = null;
        this.render();
      });
      subNav.appendChild(pill);
    }
    this.contentEl.appendChild(subNav);

    const category = this.shortcutsSubTab;
    const isMergedTab = category === 'editorTerminal';
    const defs = isMergedTab
      ? [...getShortcutsByCategory('editorTerminal'), ...getShortcutsByCategory('novi')]
      : getShortcutsByCategory(category);

    // On the merged tab, "Use Defaults" covers both underlying categories at
    // once (checked only when both already are); per-row rendering below
    // still reads each row's own category so nothing looks wrong if the two
    // were ever left out of sync (e.g. settings saved before this merge).
    const masterUseDefaults = isMergedTab
      ? this.shortcutSettings.editorTerminal.useDefaults && this.shortcutSettings.novi.useDefaults
      : this.shortcutSettings[category].useDefaults;

    this.contentEl.appendChild(this.createToggleRow(
      'Use Defaults',
      'When checked, every shortcut below uses its default key combination and cannot be changed. Uncheck to customize any of them.',
      masterUseDefaults,
      async (enabled) => {
        if (isMergedTab) {
          this.shortcutSettings.editorTerminal.useDefaults = enabled;
          this.shortcutSettings.novi.useDefaults = enabled;
        } else {
          this.shortcutSettings[category].useDefaults = enabled;
        }
        this.shortcutConflict = null;
        this.persistShortcutSettings();
        this.render();
      },
    ));

    const rowsContainer = el('div');
    setStyles(rowsContainer, { marginTop: '8px' });
    for (const def of defs) {
      rowsContainer.appendChild(this.createShortcutRow(def, this.shortcutSettings[def.category].useDefaults));
    }

    if (defs.length > 6) {
      const filterInput = el('input', { type: 'text', placeholder: 'Filter shortcuts…' }) as HTMLInputElement;
      setStyles(filterInput, {
        display: 'block', width: '280px', margin: '4px 0 12px',
        padding: '6px 10px', fontSize: '12px', fontFamily: "'Segoe UI', sans-serif",
        background: '#3c3c3c', border: '1px solid #3e3e42', color: '#cccccc', borderRadius: '2px',
      });
      filterInput.addEventListener('input', () => {
        const q = filterInput.value.trim().toLowerCase();
        for (const row of Array.from(rowsContainer.children) as HTMLElement[]) {
          const haystack = row.dataset.filterText || '';
          row.style.display = !q || haystack.includes(q) ? '' : 'none';
        }
      });
      this.contentEl.appendChild(filterInput);
    }

    this.contentEl.appendChild(rowsContainer);
  }

  private createShortcutRow(def: ShortcutDef, useDefaults: boolean): HTMLElement {
    const row = el('div');
    row.dataset.filterText = `${def.label} ${def.description || ''}`.toLowerCase();
    setStyles(row, {
      display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px',
      padding: '10px 12px', marginBottom: '4px', borderRadius: '4px',
      fontFamily: "'Segoe UI', sans-serif",
    });

    const textCol = el('div');
    setStyles(textCol, { flex: '1', minWidth: '0' });
    const labelEl = el('div', {}, def.label);
    setStyles(labelEl, { fontSize: '13px', fontWeight: '500' });
    textCol.appendChild(labelEl);
    if (def.description) {
      const descEl = el('div', {}, def.description);
      setStyles(descEl, { fontSize: '11px', opacity: '0.6', marginTop: '2px' });
      textCol.appendChild(descEl);
    }
    row.appendChild(textCol);

    const controlCol = el('div');
    setStyles(controlCol, { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px', flexShrink: '0' });

    if (useDefaults) {
      const badge = el('div', {}, formatAcceleratorForDisplay(def.defaultAccelerator));
      setStyles(badge, {
        padding: '6px 10px', borderRadius: '2px', fontFamily: "'Consolas', 'Courier New', monospace",
        fontSize: '12px', background: '#3c3c3c', border: '1px solid #3e3e42', color: '#858585',
      });
      controlCol.appendChild(badge);
    } else {
      const categorySettings = this.shortcutSettings[def.category];
      const effective = computeEffectiveAccelerator(def, this.shortcutSettings);
      const hasOverride = categorySettings.overrides[def.id] !== undefined;

      const recorder = new ShortcutRecorder(effective, {
        onCapture: (accelerator) => this.handleShortcutCapture(def, accelerator),
      });
      recorder.mount(controlCol);
      this.activeRecorders.push(recorder);

      if (hasOverride) {
        const resetLink = el('div', {}, 'Reset to default');
        setStyles(resetLink, { fontSize: '11px', color: '#3794ff', cursor: 'pointer' });
        resetLink.addEventListener('click', () => this.resetShortcutToDefault(def));
        controlCol.appendChild(resetLink);
      }

      if (this.shortcutConflict?.rowId === def.id) {
        const warn = el('div', {}, this.shortcutConflict.message);
        setStyles(warn, { fontSize: '11px', color: '#f48771', maxWidth: '220px', textAlign: 'right' });
        controlCol.appendChild(warn);
      }
    }

    row.appendChild(controlCol);
    return row;
  }

  private handleShortcutCapture(def: ShortcutDef, accelerator: string): void {
    const conflict = findConflict(accelerator, def.id, this.shortcutSettings);
    if (conflict) {
      this.shortcutConflict = { rowId: def.id, message: `Already in use by "${conflict.label}"` };
      this.render();
      return;
    }
    this.shortcutConflict = null;
    const categorySettings = this.shortcutSettings[def.category];
    categorySettings.overrides = { ...categorySettings.overrides, [def.id]: accelerator };
    this.persistShortcutSettings();
    this.render();
  }

  private resetShortcutToDefault(def: ShortcutDef): void {
    const categorySettings = this.shortcutSettings[def.category];
    const rest = { ...categorySettings.overrides };
    delete rest[def.id];
    categorySettings.overrides = rest;
    this.shortcutConflict = null;
    this.persistShortcutSettings();
    this.render();
  }

  /** Persists the shortcuts settings and notifies the rest of the renderer
   * (App.ts's in-memory copy, used for the Novi shortcuts with no menu item)
   * to refresh. The Novi/Electron-menu side applies itself via a main-process
   * menu rebuild triggered by the setSetting call reaching main.ts. */
  private persistShortcutSettings(): void {
    void window.api?.setSetting('keyboardShortcuts', this.shortcutSettings);
    window.dispatchEvent(new CustomEvent('novi-keyboardshortcuts-changed'));
  }

  private renderNoviSettings(): void {
    const heading = el('h2', {}, 'Novi Settings');
    setStyles(heading, { margin: '0 0 24px 0', fontWeight: '400', fontSize: '1.3em' });
    this.contentEl.appendChild(heading);

    const sectionLabel = el('div', {}, 'File Tree');
    setStyles(sectionLabel, {
      fontSize: '14px',
      fontWeight: '600',
      marginBottom: '12px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    this.contentEl.appendChild(sectionLabel);

    this.contentEl.appendChild(this.createToggleRow(
      'Terminal follows tree',
      'When checked, each terminal tab has its own file tree that follows that shell\'s working directory. The home screen and new editor files use a separate folder you pick. When unchecked, that home folder is the only file tree — terminals do not change it.',
      this.terminalFollowsTree,
      async (enabled) => {
        this.terminalFollowsTree = enabled;
        await window.api?.setSetting('singlefiletree', !enabled);
        window.dispatchEvent(new CustomEvent('novi-singlefiletree-changed'));
      },
    ));

    const sessionLabel = el('div', {}, 'Session');
    setStyles(sessionLabel, {
      fontSize: '14px',
      fontWeight: '600',
      marginTop: '20px',
      marginBottom: '12px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    this.contentEl.appendChild(sessionLabel);

    this.contentEl.appendChild(this.createToggleRow(
      'Restore Previous Session',
      'When enabled, Novi saves your open tabs on exit and restores them on next launch. When disabled, every launch starts fresh with only a new terminal tab.',
      this.keeptabsEnabled,
      async (enabled) => {
        this.keeptabsEnabled = enabled;
        await window.api?.setSetting('keeptabs', enabled);
      },
    ));

    const gitLabel = el('div', {}, 'Git');
    setStyles(gitLabel, {
      fontSize: '14px',
      fontWeight: '600',
      marginTop: '20px',
      marginBottom: '12px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    this.contentEl.appendChild(gitLabel);

    this.contentEl.appendChild(this.createToggleRow(
      'Built-in Git Support',
      'Enables Novi\'s built-in Git integration — the Git panel, status indicators in the file tree, and branch information in the status bar. Disable if you prefer to manage Git entirely from the terminal.',
      this.gitenabledEnabled,
      async (enabled) => {
        this.gitenabledEnabled = enabled;
        await window.api?.setSetting('gitenabled', enabled);
        window.dispatchEvent(new CustomEvent('novi-gitenabled-changed', { detail: { enabled } }));
      },
    ));

    this.contentEl.appendChild(this.createGitSshKeySelector());
    this.contentEl.appendChild(this.createToggleRow(
      'Remember SSH key password',
      'Save the key passphrase so Git push and pull do not ask again after you close Novi. Encrypted with the OS so only this account can read it.',
      this.gitRememberSshPassword,
      async (enabled) => {
        this.gitRememberSshPassword = enabled;
        const status = await window.api?.gitSshPasswordRemember?.(enabled);
        this.applyGitSshPasswordStatus(status);
        this.render();
      },
    ));
    this.contentEl.appendChild(this.createGitSshPasswordControls());
  }

  private renderAiSettings(): void {
    const heading = el('h2', {}, 'AI');
    setStyles(heading, { margin: '0 0 8px 0', fontWeight: '400', fontSize: '1.3em' });
    this.contentEl.appendChild(heading);

    const description = el('div', {}, 'Download Claude Code into Novi, then sign in with your subscription in the browser. Novi does not send an API key.');
    setStyles(description, {
      fontSize: '12px',
      opacity: '0.6',
      marginBottom: '20px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    this.contentEl.appendChild(description);

    this.contentEl.appendChild(this.createToggleRow(
      'Enable Claude',
      'Shows the Claude panel on the right. Ctrl+L opens it. Off leaves Ctrl+L for the terminal.',
      this.claudeEnabled,
      async (enabled) => {
        this.claudeEnabled = enabled;
        await window.api?.setSetting('claudeEnabled', enabled);
        window.dispatchEvent(new CustomEvent('novi-claude-enabled-changed', { detail: { enabled } }));
        this.claudeStatusRequested = false;
        this.claudeInstallRequested = false;
        this.render();
      },
    ));

    if (!this.claudeEnabled) return;

    this.ensureClaudeInstallListener();
    if (!this.claudeInstallRequested) {
      this.claudeInstallRequested = true;
      void window.api?.claudeInstallStatus?.().then((status) => {
        this.claudeInstallInfo = status ?? null;
        if (this.activeSection === 'ai') this.render();
      }).catch(() => {
        this.claudeInstallInfo = null;
        if (this.activeSection === 'ai') this.render();
      });
    }
    this.renderClaudeInstallRow();
    this.renderExistingClaudeRow();

    if (!this.claudeStatusRequested) {
      this.claudeStatusRequested = true;
      const loading = el('div', {}, 'Checking Claude sign-in…');
      setStyles(loading, { fontSize: '12px', opacity: '0.6', fontFamily: "'Segoe UI', sans-serif" });
      this.contentEl.appendChild(loading);
      const pending = window.api?.claudeStatus?.();
      if (!pending) {
        this.claudeStatusDetail = 'Claude sign-in is unavailable.';
        this.render();
        return;
      }
      void pending.then((status) => {
        this.claudeSignedIn = !!status?.signedIn;
        this.claudeCliInstalled = !!status?.installed;
        this.claudeStatusDetail = status?.detail || (status?.signedIn ? 'Signed in.' : 'Not signed in.');
        if (this.activeSection === 'ai') this.render();
      }).catch(() => {
        this.claudeStatusDetail = 'Could not check Claude sign-in.';
        if (this.activeSection === 'ai') this.render();
      });
      return;
    }

    if (this.claudeSignedIn) return;

    const detail = el('div', {}, this.claudeStatusDetail || 'Not signed in.');
    setStyles(detail, { fontSize: '12px', margin: '8px 0 12px', fontFamily: "'Segoe UI', sans-serif" });
    this.contentEl.appendChild(detail);

  }

  private ensureClaudeInstallListener(): void {
    if (this.claudeInstallListening || !window.api?.onClaudeInstallProgress) return;
    this.claudeInstallListening = true;
    window.api.onClaudeInstallProgress((progress) => {
      if (progress.error) this.claudeInstallError = progress.error;
      this.claudeInstallReceived = progress.received;
      this.claudeInstallTotal = progress.total;
      if (this.activeSection === 'ai' && this.claudeInstalling) this.render();
    });
  }

  private renderClaudeInstallRow(): void {
    const installed = this.claudeInstallInfo?.installed === true;
    const ready = installed || this.claudeBinaryPath.trim().length > 0 || this.claudeCliInstalled;
    const row = el('div');
    setStyles(row, { display: 'flex', gap: '8px', alignItems: 'center', marginTop: '8px' });

    const download = el('button', {
      type: 'button',
      disabled: this.claudeInstalling || installed,
    }, this.claudeInstalling ? 'Downloading…' : (installed ? 'Installed' : 'Download Claude Code'));
    setStyles(download, {
      padding: '6px 12px',
      border: 'none',
      borderRadius: '8px',
      backgroundColor: installed ? '#3c3c3c' : '#0e639c',
      color: '#ffffff',
      cursor: this.claudeInstalling || installed ? 'default' : 'pointer',
      fontSize: '12px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    download.addEventListener('click', () => {
      if (this.claudeInstalling || this.claudeInstallInfo?.installed) return;
      this.claudeInstalling = true;
      this.claudeInstallError = '';
      this.claudeInstallReceived = 0;
      this.claudeInstallTotal = 0;
      this.render();
      void window.api?.claudeInstall?.().then((result) => {
        this.claudeInstalling = false;
        if (result?.ok && result.status) {
          this.claudeInstallInfo = result.status;
          this.claudeStatusRequested = false;
          this.claudeInstallError = '';
        } else {
          this.claudeInstallError = result?.error || 'Download failed.';
        }
        if (this.activeSection === 'ai') this.render();
      });
    });

    const signIn = el('button', {
      type: 'button',
      disabled: !ready || this.claudeInstalling || this.claudeSignedIn,
    }, this.claudeSignedIn ? 'Signed in' : 'Sign in with browser');
    setStyles(signIn, {
      padding: '6px 12px',
      border: 'none',
      borderRadius: '8px',
      backgroundColor: ready && !this.claudeSignedIn ? '#0e639c' : '#3c3c3c',
      color: '#ffffff',
      cursor: ready && !this.claudeSignedIn ? 'pointer' : 'default',
      fontSize: '12px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    signIn.addEventListener('click', () => {
      if (!ready) return;
      window.dispatchEvent(new CustomEvent('novi-claude-sign-in'));
    });
    row.append(download, signIn);
    this.contentEl.appendChild(row);

    const note = installed
      ? `Installed${this.claudeInstallInfo?.version ? ` ${this.claudeInstallInfo.version}` : ''} at ${this.claudeInstallInfo?.path}. New terminal tabs can run claude.`
      : 'Novi saves the official binary in its own folder and adds that folder to new terminals.';
    const progress = this.claudeInstalling && this.claudeInstallTotal > 0
      ? ` Downloading ${Math.round(this.claudeInstallReceived / (1024 * 1024))} MB of ${Math.round(this.claudeInstallTotal / (1024 * 1024))} MB.`
      : '';
    const hint = el('div', {}, `${note}${progress}`);
    setStyles(hint, {
      fontSize: '11px',
      opacity: '0.7',
      marginTop: '8px',
      lineHeight: '1.4',
      fontFamily: "'Segoe UI', sans-serif",
    });
    this.contentEl.appendChild(hint);
    if (this.claudeInstallError) {
      const error = el('div', {}, this.claudeInstallError);
      setStyles(error, { fontSize: '12px', color: '#f48771', marginTop: '6px', fontFamily: "'Segoe UI', sans-serif" });
      this.contentEl.appendChild(error);
    }
  }

  private renderExistingClaudeRow(): void {
    const block = el('div');
    setStyles(block, { marginTop: '16px' });
    const label = el('div', {}, 'Existing Claude Code');
    setStyles(label, { fontSize: '13px', fontWeight: '600', fontFamily: "'Segoe UI', sans-serif" });
    const hint = el('div', {}, 'Choose a Claude Code you already installed. Leave this empty to use Novi\'s download, or one found on PATH.');
    setStyles(hint, {
      fontSize: '11px',
      opacity: '0.7',
      margin: '4px 0 8px',
      lineHeight: '1.4',
      fontFamily: "'Segoe UI', sans-serif",
    });
    const row = el('div');
    setStyles(row, { display: 'flex', gap: '8px', alignItems: 'center' });
    const input = document.createElement('input');
    input.type = 'text';
    input.value = this.claudeBinaryPath;
    input.placeholder = 'Path to claude';
    setStyles(input, {
      flex: '1',
      padding: '6px 8px',
      border: 'none',
      borderRadius: '8px',
      backgroundColor: '#2d2d30',
      color: '#cccccc',
      fontSize: '12px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    const savePath = (path: string) => {
      this.claudeBinaryPath = path;
      this.claudeStatusRequested = false;
      this.claudeCliInstalled = false;
      void window.api?.setSetting('claudeBinaryPath', path);
      this.render();
    };
    input.addEventListener('change', () => savePath(input.value.trim()));
    const browse = el('button', { type: 'button' }, 'Browse');
    setStyles(browse, {
      padding: '6px 12px',
      border: 'none',
      borderRadius: '8px',
      backgroundColor: '#3c3c3c',
      color: '#ffffff',
      cursor: 'pointer',
      fontSize: '12px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    browse.addEventListener('click', () => {
      void window.api?.browseForClaude?.().then((path) => {
        if (path) savePath(path);
      });
    });
    const clear = el('button', { type: 'button' }, 'Clear');
    setStyles(clear, {
      padding: '6px 12px',
      border: 'none',
      borderRadius: '8px',
      backgroundColor: '#3c3c3c',
      color: '#ffffff',
      cursor: 'pointer',
      fontSize: '12px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    clear.addEventListener('click', () => savePath(''));
    row.append(input, browse, clear);
    block.append(label, hint, row);
    this.contentEl.appendChild(block);
  }

  private createGitSshKeySelector(): HTMLElement {
    const container = el('div');
    setStyles(container, {
      marginBottom: '8px',
      padding: '12px',
      backgroundColor: '#252526',
      borderRadius: '4px',
      border: '1px solid #3e3e42',
    });

    const pathLabel = el('div', {}, 'SSH Key');
    setStyles(pathLabel, {
      fontSize: '12px',
      fontWeight: '600',
      marginBottom: '4px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    container.appendChild(pathLabel);

    const hint = el('div', {}, 'Private key for Git push and pull over SSH. A Host entry in ~/.ssh/config that sets IdentityFile overrides this for that host. Leave empty to use the ssh-agent and OpenSSH defaults.');
    setStyles(hint, {
      fontSize: '11px',
      color: '#999999',
      marginBottom: '8px',
      lineHeight: '1.4',
      fontFamily: "'Segoe UI', sans-serif",
    });
    container.appendChild(hint);

    const inputRow = el('div');
    setStyles(inputRow, { display: 'flex', gap: '8px', alignItems: 'center' });

    const input = el('input', { type: 'text', value: this.gitSshKey, placeholder: 'No key selected' }) as HTMLInputElement;
    setStyles(input, {
      flex: '1',
      padding: '6px 8px',
      fontSize: '12px',
      backgroundColor: '#3c3c3c',
      color: '#cccccc',
      border: '1px solid #555',
      borderRadius: '3px',
      outline: 'none',
      fontFamily: "'Segoe UI', sans-serif",
    });
    input.addEventListener('focus', () => { input.style.borderColor = '#007acc'; });
    input.addEventListener('blur', () => {
      input.style.borderColor = '#555';
      if (input.value.trim() !== this.gitSshKey) void this.applyGitSshKey(input.value);
    });

    const browseBtn = el('button', {}, 'Browse...');
    setStyles(browseBtn, {
      padding: '6px 12px',
      fontSize: '12px',
      backgroundColor: '#0e639c',
      color: '#ffffff',
      border: 'none',
      borderRadius: '3px',
      cursor: 'pointer',
      fontFamily: "'Segoe UI', sans-serif",
    });
    browseBtn.addEventListener('mouseenter', () => { browseBtn.style.backgroundColor = '#1177bb'; });
    browseBtn.addEventListener('mouseleave', () => { browseBtn.style.backgroundColor = '#0e639c'; });
    browseBtn.addEventListener('click', async () => {
      const path = await window.api?.browseForSshKey?.();
      if (path) void this.applyGitSshKey(path);
    });

    inputRow.appendChild(input);
    inputRow.appendChild(browseBtn);
    container.appendChild(inputRow);
    return container;
  }

  private applyGitSshPasswordStatus(status?: { stored: boolean; remember: boolean; encryptionAvailable: boolean; unreadable?: boolean } | null): void {
    if (!status) return;
    this.gitSshPasswordStored = status.stored;
    this.gitRememberSshPassword = status.remember;
    this.gitSshPasswordEncryption = status.encryptionAvailable;
    this.gitSshPasswordUnreadable = status.unreadable === true;
  }

  private createGitSshPasswordControls(): HTMLElement {
    const container = el('div');
    setStyles(container, {
      marginBottom: '8px',
      padding: '12px',
      backgroundColor: '#252526',
      borderRadius: '4px',
      border: '1px solid #3e3e42',
    });

    const label = el('div', {}, 'SSH Key Password');
    setStyles(label, {
      fontSize: '12px',
      fontWeight: '600',
      marginBottom: '4px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    container.appendChild(label);

    const hint = el('div', {}, 'Save or overwrite the passphrase here. Novi never shows the stored value. Forget Password clears it from this machine.');
    setStyles(hint, {
      fontSize: '11px',
      color: '#999999',
      marginBottom: '8px',
      lineHeight: '1.4',
      fontFamily: "'Segoe UI', sans-serif",
    });
    container.appendChild(hint);

    const status = el('div', {}, this.gitSshPasswordStored ? 'Password saved' : 'No password saved');
    setStyles(status, {
      fontSize: '12px',
      fontWeight: '500',
      marginBottom: '8px',
      color: this.gitSshPasswordStored ? '#89d185' : '#999999',
      fontFamily: "'Segoe UI', sans-serif",
    });
    container.appendChild(status);

    if (this.gitSshPasswordUnreadable) {
      const warn = el('div', {}, 'A saved password is on disk but Novi cannot read it. Save it again so Git can use it.');
      setStyles(warn, {
        fontSize: '11px',
        color: '#f0ad4e',
        marginBottom: '8px',
        lineHeight: '1.4',
        fontFamily: "'Segoe UI', sans-serif",
      });
      container.appendChild(warn);
    }

    if (!this.gitSshPasswordEncryption) {
      const warn = el('div', {}, 'OS encryption is not available, so Novi cannot store the password after you close the app.');
      setStyles(warn, {
        fontSize: '11px',
        color: '#f0ad4e',
        marginBottom: '8px',
        lineHeight: '1.4',
        fontFamily: "'Segoe UI', sans-serif",
      });
      container.appendChild(warn);
    }

    const inputRow = el('div');
    setStyles(inputRow, { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' });

    const input = el('input', {
      type: 'password',
      placeholder: this.gitSshPasswordStored ? 'Enter a new password to overwrite' : 'Enter password',
      autocomplete: 'new-password',
    }) as HTMLInputElement;
    setStyles(input, {
      flex: '1',
      minWidth: '160px',
      padding: '6px 8px',
      fontSize: '12px',
      backgroundColor: '#3c3c3c',
      color: '#cccccc',
      border: '1px solid #555',
      borderRadius: '3px',
      outline: 'none',
      fontFamily: "'Segoe UI', sans-serif",
    });
    input.addEventListener('focus', () => { input.style.borderColor = '#007acc'; });
    input.addEventListener('blur', () => { input.style.borderColor = '#555'; });

    const saveBtn = el('button', {}, 'Save Password');
    setStyles(saveBtn, {
      padding: '6px 12px',
      fontSize: '12px',
      backgroundColor: '#0e639c',
      color: '#ffffff',
      border: 'none',
      borderRadius: '3px',
      cursor: this.gitSshPasswordEncryption ? 'pointer' : 'default',
      opacity: this.gitSshPasswordEncryption ? '1' : '0.5',
      fontFamily: "'Segoe UI', sans-serif",
    });
    saveBtn.addEventListener('mouseenter', () => {
      if (this.gitSshPasswordEncryption) saveBtn.style.backgroundColor = '#1177bb';
    });
    saveBtn.addEventListener('mouseleave', () => { saveBtn.style.backgroundColor = '#0e639c'; });

    const forgetBtn = el('button', {}, 'Forget Password');
    setStyles(forgetBtn, {
      padding: '6px 12px',
      fontSize: '12px',
      backgroundColor: this.gitSshPasswordStored ? '#5a1d1d' : '#3c3c3c',
      color: '#ffffff',
      border: 'none',
      borderRadius: '3px',
      cursor: this.gitSshPasswordStored ? 'pointer' : 'default',
      opacity: this.gitSshPasswordStored ? '1' : '0.5',
      fontFamily: "'Segoe UI', sans-serif",
    });

    const savePassword = async () => {
      if (!this.gitSshPasswordEncryption) return;
      const value = input.value;
      if (!value) {
        this.gitSshPasswordError = 'Enter a password to save.';
        this.render();
        return;
      }
      const result = await window.api?.gitSshPasswordSave?.(value);
      if (result?.success) {
        this.gitSshPasswordError = '';
        this.applyGitSshPasswordStatus(await window.api?.gitSshPasswordStatus?.());
        this.gitRememberSshPassword = true;
        this.gitSshPasswordStored = true;
        this.render();
        return;
      }
      this.gitSshPasswordError = result?.error || 'Could not save the password.';
      this.render();
    };

    saveBtn.addEventListener('click', () => { void savePassword(); });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        void savePassword();
      }
    });

    forgetBtn.addEventListener('click', async () => {
      if (!this.gitSshPasswordStored) return;
      const status = await window.api?.gitSshPasswordForget?.();
      this.gitSshPasswordError = '';
      this.applyGitSshPasswordStatus(status);
      this.gitSshPasswordStored = false;
      this.render();
    });

    inputRow.appendChild(input);
    inputRow.appendChild(saveBtn);
    inputRow.appendChild(forgetBtn);
    container.appendChild(inputRow);

    if (this.gitSshPasswordError) {
      const error = el('div', {}, this.gitSshPasswordError);
      setStyles(error, {
        fontSize: '11px',
        color: '#f48771',
        marginTop: '8px',
        fontFamily: "'Segoe UI', sans-serif",
      });
      container.appendChild(error);
    }

    return container;
  }

  private async applyGitSshKey(path: string): Promise<void> {
    this.gitSshKey = path.trim();
    try {
      await window.api?.setSetting('gitSshKey', this.gitSshKey);
    } catch (error) {
      console.error('[SettingsTab] Failed to save SSH key:', error);
    }
    this.render();
  }

  private renderEditorSettings(): void {
    const heading = el('h2', {}, 'Editor Settings');
    setStyles(heading, { margin: '0 0 24px 0', fontWeight: '400', fontSize: '1.3em' });
    this.contentEl.appendChild(heading);

    const sectionLabel = el('div', {}, 'Editing');
    setStyles(sectionLabel, {
      fontSize: '14px',
      fontWeight: '600',
      marginBottom: '12px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    this.contentEl.appendChild(sectionLabel);

    this.contentEl.appendChild(this.createToggleRow(
      'VI Mode',
      'Enable VI mode emulation in the editor',
      this.vimodeEnabled,
      async (enabled) => {
        this.vimodeEnabled = enabled;
        await window.api?.setSetting('vimode', enabled);
        window.dispatchEvent(new CustomEvent('novi-vimode-changed', { detail: { enabled } }));
        this.render(); // Preserve Novi Keybindings' disabled state depends on this
      },
    ));

    this.contentEl.appendChild(this.createToggleRow(
      'Preserve Novi Keybindings',
      'In VI Mode, let Novi\'s global shortcuts (New File, Open File, ...) take priority over conflicting Vim keybindings (e.g. Ctrl+N, Ctrl+O)',
      this.preserveNoviKeybindingsInVimEnabled,
      async (enabled) => {
        this.preserveNoviKeybindingsInVimEnabled = enabled;
        await window.api?.setSetting('preserveNoviKeybindingsInVim', enabled);
        window.dispatchEvent(new CustomEvent('novi-preservenovikeybindingsinvim-changed', { detail: { enabled } }));
      },
      !this.vimodeEnabled,
    ));

    this.contentEl.appendChild(this.createToggleRow(
      'Word Wrap',
      'Wrap long lines to fit the editor width by default',
      this.wordWrapDefault,
      async (enabled) => {
        this.wordWrapDefault = enabled;
        await window.api?.setSetting('wordwrap', enabled);
        window.dispatchEvent(new CustomEvent('novi-wordwrap-changed', { detail: { enabled } }));
        this.render(); // Hard Break's disabled state depends on this
      },
    ));

    this.contentEl.appendChild(this.createColumnBreakSection());

    this.contentEl.appendChild(this.createToggleRow(
      'Show Ruler',
      `Show a vertical guide line at column ${this.columnBreakValue}`,
      this.showRulerEnabled,
      async (enabled) => {
        this.showRulerEnabled = enabled;
        await window.api?.setSetting('showruler', enabled);
        window.dispatchEvent(new CustomEvent('novi-showruler-changed', { detail: { enabled, column: this.columnBreakValue } }));
      },
    ));

    const indentationSectionLabel = el('div', {}, 'Indentation');
    setStyles(indentationSectionLabel, {
      fontSize: '14px',
      fontWeight: '600',
      marginTop: '20px',
      marginBottom: '12px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    this.contentEl.appendChild(indentationSectionLabel);

    const dispatchIndentationChange = () => {
      window.dispatchEvent(new CustomEvent('novi-editorindentation-changed', {
        detail: { insertSpaces: this.editorInsertSpaces, tabSize: this.editorTabSize },
      }));
    };

    this.contentEl.appendChild(this.createToggleRow(
      'Insert Spaces',
      'Pressing Tab inserts spaces instead of a tab character. Turn off to insert real tabs — the size below still controls how wide they (and any existing tabs) display.',
      this.editorInsertSpaces,
      async (enabled) => {
        this.editorInsertSpaces = enabled;
        await window.api?.setSetting('editorInsertSpaces', enabled);
        dispatchIndentationChange();
      },
    ));

    this.contentEl.appendChild(this.createNumberFieldRow(
      'Tab Size',
      this.editorTabSize,
      async (value) => {
        this.editorTabSize = value;
        await window.api?.setSetting('editorTabSize', value);
        dispatchIndentationChange();
      },
      1, 8,
    ));

    const fontSectionLabel = el('div', {}, 'Font');
    setStyles(fontSectionLabel, {
      fontSize: '14px',
      fontWeight: '600',
      marginTop: '20px',
      marginBottom: '12px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    this.contentEl.appendChild(fontSectionLabel);

    this.contentEl.appendChild(this.createNumberFieldRow(
      'Default Font Size',
      this.editorFontSize,
      async (value) => {
        this.editorFontSize = value;
        await window.api?.setSetting('fontSize', value);
        window.dispatchEvent(new CustomEvent('novi-fontsize-changed', { detail: { fontSize: value } }));
      },
      10, 24,
    ));

    this.contentEl.appendChild(this.createSelectFieldRow(
      'Font Family',
      this.editorFontFamily,
      FONT_FAMILY_OPTIONS,
      async (value) => {
        this.editorFontFamily = value;
        await window.api?.setSetting('editorFontFamily', value);
        window.dispatchEvent(new CustomEvent('novi-editorfontfamily-changed', { detail: { fontFamily: value } }));
      },
    ));
  }

  /**
   * Column Break: a target line-length column, independent of Word Wrap.
   * Its "Hard Break" sub-option inserts a real newline as the user types
   * past the column, instead of Monaco's purely-visual wrap — the two are
   * alternatives, so hard-break is ignored while Word Wrap is on.
   */
  private createColumnBreakSection(): HTMLElement {
    const container = el('div');

    const dispatchChange = () => {
      window.dispatchEvent(new CustomEvent('novi-columnbreak-changed', {
        detail: { enabled: this.columnBreakEnabled, value: this.columnBreakValue, hard: this.columnBreakHard },
      }));
    };

    container.appendChild(this.createToggleRow(
      'Column Break',
      'Mark a target line-length column',
      this.columnBreakEnabled,
      async (enabled) => {
        this.columnBreakEnabled = enabled;
        await window.api?.setSetting('columnbreak', enabled);
        dispatchChange();
      },
    ));

    const valueRow = this.createNumberFieldRow(
      'Column',
      this.columnBreakValue,
      async (value) => {
        this.columnBreakValue = value;
        await window.api?.setSetting('columnbreakvalue', value);
        dispatchChange();
        this.render(); // Show Ruler's description echoes the column value
      },
    );
    setStyles(valueRow, { marginLeft: '32px' });
    container.appendChild(valueRow);

    const hardBreakRow = this.createToggleRow(
      'Hard Break',
      'Insert an actual newline instead of just wrapping visually (ignored while Word Wrap is on)',
      this.columnBreakHard,
      async (enabled) => {
        this.columnBreakHard = enabled;
        await window.api?.setSetting('columnbreakhard', enabled);
        dispatchChange();
      },
      this.wordWrapDefault,
    );
    setStyles(hardBreakRow, { marginLeft: '32px' });
    container.appendChild(hardBreakRow);

    return container;
  }

  private createNumberFieldRow(
    label: string,
    value: number,
    onChange: (value: number) => void,
    min = 1,
    max = 500,
  ): HTMLElement {
    const row = el('div');
    setStyles(row, {
      display: 'flex',
      alignItems: 'center',
      padding: '10px 12px',
      marginBottom: '4px',
      borderRadius: '4px',
      fontFamily: "'Segoe UI', sans-serif",
    });

    const labelEl = el('div', {}, label);
    setStyles(labelEl, { fontSize: '13px', fontWeight: '500', flex: '1' });

    const input = el('input', { type: 'text', value: String(value) }) as HTMLInputElement;
    setStyles(input, {
      width: '56px',
      padding: '5px 8px',
      fontSize: '12px',
      backgroundColor: '#3c3c3c',
      color: '#cccccc',
      border: '1px solid #555',
      borderRadius: '3px',
      outline: 'none',
      textAlign: 'center',
    });

    const commit = () => {
      const parsed = parseInt(input.value, 10);
      const clamped = Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : value;
      input.value = String(clamped);
      if (clamped !== value) onChange(clamped);
    };
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
    });

    row.append(labelEl, input);
    return row;
  }

  private createSelectFieldRow(
    label: string,
    value: string,
    options: string[],
    onChange: (value: string) => void,
  ): HTMLElement {
    const row = el('div');
    setStyles(row, {
      display: 'flex',
      alignItems: 'center',
      padding: '10px 12px',
      marginBottom: '4px',
      borderRadius: '4px',
      fontFamily: "'Segoe UI', sans-serif",
    });

    const labelEl = el('div', {}, label);
    setStyles(labelEl, { fontSize: '13px', fontWeight: '500', flex: '1' });

    const select = document.createElement('select');
    setStyles(select, {
      padding: '5px 8px',
      fontSize: '12px',
      backgroundColor: '#3c3c3c',
      color: '#cccccc',
      border: '1px solid #555',
      borderRadius: '3px',
      outline: 'none',
      minWidth: '160px',
    });
    for (const optionValue of options) {
      const opt = document.createElement('option');
      opt.value = optionValue;
      opt.textContent = optionValue;
      select.appendChild(opt);
    }
    select.value = value;
    select.addEventListener('change', () => onChange(select.value));

    row.append(labelEl, select);
    return row;
  }

  private createToggleRow(
    label: string,
    description: string,
    value: boolean,
    onChange: (value: boolean) => void,
    disabled = false,
  ): HTMLElement {
    const row = el('div');
    setStyles(row, {
      display: 'flex',
      alignItems: 'center',
      padding: '10px 12px',
      marginBottom: '4px',
      borderRadius: '4px',
      cursor: disabled ? 'default' : 'pointer',
      opacity: disabled ? '0.5' : '1',
      fontFamily: "'Segoe UI', sans-serif",
    });
    if (!disabled) {
      row.addEventListener('mouseenter', () => { row.style.backgroundColor = '#2a2d2e'; });
      row.addEventListener('mouseleave', () => { row.style.backgroundColor = 'transparent'; });
    }

    const checkbox = el('input', { type: 'checkbox' }) as HTMLInputElement;
    checkbox.checked = value;
    checkbox.disabled = disabled;
    setStyles(checkbox, { marginRight: '12px', cursor: disabled ? 'default' : 'pointer', flexShrink: '0' });

    const textCol = el('div');
    const labelEl = el('div', {}, disabled ? `${label} (disabled)` : label);
    setStyles(labelEl, { fontSize: '13px', fontWeight: '500' });
    const descEl = el('div', {}, description);
    setStyles(descEl, { fontSize: '11px', opacity: '0.6', marginTop: '2px' });
    textCol.appendChild(labelEl);
    textCol.appendChild(descEl);

    row.appendChild(checkbox);
    row.appendChild(textCol);

    if (!disabled) {
      const toggle = () => {
        checkbox.checked = !checkbox.checked;
        onChange(checkbox.checked);
      };
      checkbox.addEventListener('change', () => onChange(checkbox.checked));
      row.addEventListener('click', (e) => {
        if (e.target !== checkbox) toggle();
      });
    }

    return row;
  }

  private renderTerminalSettings(): void {
    const heading = el('h2', {}, 'Terminal Settings');
    setStyles(heading, { margin: '0 0 24px 0', fontWeight: '400', fontSize: '1.3em' });
    this.contentEl.appendChild(heading);

    const sectionLabel = el('div', {}, 'Default Shell');
    setStyles(sectionLabel, {
      fontSize: '14px',
      fontWeight: '600',
      marginBottom: '12px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    this.contentEl.appendChild(sectionLabel);

    const description = el('div', {}, 'Select the shell used for new terminal tabs. Changing the shell will restart the home terminal.');
    setStyles(description, {
      fontSize: '12px',
      opacity: '0.6',
      marginBottom: '16px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    this.contentEl.appendChild(description);

    if (this.platform === 'linux') {
      this.renderLinuxShellSettings();
    } else {
      this.renderWindowsShellSettings();
    }

    const fontSectionLabel = el('div', {}, 'Font');
    setStyles(fontSectionLabel, {
      fontSize: '14px',
      fontWeight: '600',
      marginTop: '20px',
      marginBottom: '12px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    this.contentEl.appendChild(fontSectionLabel);

    this.contentEl.appendChild(this.createNumberFieldRow(
      'Default Font Size',
      this.terminalFontSize,
      async (value) => {
        this.terminalFontSize = value;
        await window.api?.setSetting('terminalFontSize', value);
        window.dispatchEvent(new CustomEvent('novi-terminalfontsize-changed', { detail: { fontSize: value } }));
      },
      10, 24,
    ));

    this.contentEl.appendChild(this.createSelectFieldRow(
      'Font Family',
      this.terminalFontFamily,
      FONT_FAMILY_OPTIONS,
      async (value) => {
        this.terminalFontFamily = value;
        await window.api?.setSetting('terminalFontFamily', value);
        window.dispatchEvent(new CustomEvent('novi-terminalfontfamily-changed', { detail: { fontFamily: value } }));
      },
    ));

    const historySectionLabel = el('div', {}, 'History');
    setStyles(historySectionLabel, {
      fontSize: '14px',
      fontWeight: '600',
      marginTop: '20px',
      marginBottom: '12px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    this.contentEl.appendChild(historySectionLabel);

    this.contentEl.appendChild(this.createNumberFieldRow(
      'Scrollback (lines)',
      this.terminalScrollback,
      async (value) => {
        this.terminalScrollback = value;
        await window.api?.setSetting('terminalScrollback', value);
        window.dispatchEvent(new CustomEvent('novi-terminalscrollback-changed', { detail: { scrollback: value } }));
      },
      10000, 200000,
    ));
  }

  // ---- Windows shell options ----

  private renderWindowsShellSettings(): void {
    if (!this.wslChecked && this.hasBeenShown) {
      this.wslChecked = true;
      window.api?.checkWslAvailable?.().then((available: boolean) => {
        this.wslAvailable = available;
        this.render();
      }).catch(() => { /* leave wslAvailable as-is */ });
    }

    const options: ShellOption[] = [
      { type: 'gitbash', label: 'Git Bash', description: 'Git for Windows bash shell', hasPath: true, pathLabel: 'Git Bash Path' },
      { type: 'cmd', label: 'Command Prompt', description: 'Windows cmd.exe — no directory tracking' },
      { type: 'powershell', label: 'PowerShell', description: 'Windows PowerShell' },
      {
        type: 'wsl',
        label: 'WSL Bash',
        description: this.wslAvailable
          ? 'Windows Subsystem for Linux'
          : 'Windows Subsystem for Linux — not available',
        unavailableReason: this.wslAvailable ? undefined : 'WSL is not installed or has no distributions',
      },
    ];

    for (const option of options) {
      this.contentEl.appendChild(this.createShellOption(option));
      // Inline path selector right after the selected radio that needs it
      if (option.hasPath && this.currentShellType === option.type) {
        this.contentEl.appendChild(this.createPathSelector(option.pathLabel || 'Path', this.currentShellPath));
      }
    }
  }

  // ---- Linux shell settings ----

  private renderLinuxShellSettings(): void {
    const option: ShellOption = {
      type: 'linux',
      label: 'Linux Shell',
      description: 'System shell',
    };
    this.contentEl.appendChild(this.createShellOption(option));

    // Use Default checkbox
    const checkRow = el('div');
    setStyles(checkRow, {
      display: 'flex',
      alignItems: 'center',
      padding: '8px 12px',
      marginBottom: '4px',
      fontFamily: "'Segoe UI', sans-serif",
    });

    const checkbox = el('input', { type: 'checkbox' }) as HTMLInputElement;
    checkbox.checked = this.linuxUseDefault;
    setStyles(checkbox, { marginRight: '8px', cursor: 'pointer' });
    checkbox.addEventListener('change', () => {
      this.linuxUseDefault = checkbox.checked;
      window.api?.setSetting('shellUseDefault', this.linuxUseDefault);
      if (this.linuxUseDefault) {
        this.applyShellChange();
      }
      this.render();
    });

    const cbLabel = el('label', {}, 'Use default shell ($SHELL)');
    setStyles(cbLabel, { fontSize: '13px', cursor: 'pointer' });
    cbLabel.addEventListener('click', () => { checkbox.click(); });

    checkRow.appendChild(checkbox);
    checkRow.appendChild(cbLabel);
    this.contentEl.appendChild(checkRow);

    // Show path input when not using default
    if (!this.linuxUseDefault) {
      this.contentEl.appendChild(this.createPathInput('Shell Path', this.currentShellPath, '/bin/bash'));
    }
  }

  // ---- Shared UI builders ----

  private createShellOption(option: ShellOption): HTMLElement {
    const isSelected = this.currentShellType === option.type;
    const isDisabled = !!option.unavailableReason;

    const row = el('div');
    setStyles(row, {
      display: 'flex',
      alignItems: 'center',
      padding: '8px 12px',
      marginBottom: '4px',
      cursor: isDisabled ? 'not-allowed' : 'pointer',
      borderRadius: '4px',
      backgroundColor: isSelected ? '#37373d' : 'transparent',
      opacity: isDisabled ? '0.4' : '1',
      fontFamily: "'Segoe UI', sans-serif",
    });

    const radio = el('div');
    setStyles(radio, {
      width: '16px',
      height: '16px',
      borderRadius: '50%',
      border: isSelected ? '2px solid #007acc' : '2px solid #555',
      marginRight: '12px',
      flexShrink: '0',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    });
    if (isSelected) {
      const dot = el('div');
      setStyles(dot, {
        width: '8px',
        height: '8px',
        borderRadius: '50%',
        backgroundColor: '#007acc',
      });
      radio.appendChild(dot);
    }

    const textCol = el('div', {}, '');
    const label = el('div', {}, option.label);
    setStyles(label, { fontSize: '13px', fontWeight: '500' });
    const desc = el('div', {}, option.description);
    setStyles(desc, { fontSize: '11px', opacity: '0.6', marginTop: '2px' });
    textCol.appendChild(label);
    textCol.appendChild(desc);
    if (isDisabled && option.unavailableReason) {
      const warn = el('div', {}, option.unavailableReason);
      setStyles(warn, { fontSize: '11px', color: '#d19a66', marginTop: '2px' });
      textCol.appendChild(warn);
    }

    row.appendChild(radio);
    row.appendChild(textCol);

    if (!isDisabled) {
      row.addEventListener('mouseenter', () => {
        if (!isSelected) row.style.backgroundColor = '#2a2d2e';
      });
      row.addEventListener('mouseleave', () => {
        if (!isSelected) row.style.backgroundColor = 'transparent';
      });
      row.addEventListener('click', () => {
        if (this.currentShellType !== option.type) {
          this.currentShellType = option.type;
          this.applyShellChange();
        }
      });
    }

    return row;
  }

  private createPathSelector(label: string, currentPath: string): HTMLElement {
    const container = el('div');
    setStyles(container, {
      marginBottom: '8px',
      padding: '12px',
      backgroundColor: '#252526',
      borderRadius: '4px',
      border: '1px solid #3e3e42',
    });

    const pathLabel = el('div', {}, label);
    setStyles(pathLabel, {
      fontSize: '12px',
      fontWeight: '600',
      marginBottom: '8px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    container.appendChild(pathLabel);

    const inputRow = el('div');
    setStyles(inputRow, { display: 'flex', gap: '8px', alignItems: 'center' });

    const input = el('input', { type: 'text', value: currentPath }) as HTMLInputElement;
    setStyles(input, {
      flex: '1',
      padding: '6px 8px',
      fontSize: '12px',
      backgroundColor: '#3c3c3c',
      color: '#cccccc',
      border: '1px solid #555',
      borderRadius: '3px',
      outline: 'none',
      fontFamily: "'Segoe UI', sans-serif",
    });
    input.addEventListener('focus', () => { input.style.borderColor = '#007acc'; });
    input.addEventListener('blur', () => {
      input.style.borderColor = '#555';
      if (input.value !== this.currentShellPath) {
        this.currentShellPath = input.value;
        this.applyShellChange();
      }
    });

    const browseBtn = el('button', {}, 'Browse...');
    setStyles(browseBtn, {
      padding: '6px 12px',
      fontSize: '12px',
      backgroundColor: '#0e639c',
      color: '#ffffff',
      border: 'none',
      borderRadius: '3px',
      cursor: 'pointer',
      fontFamily: "'Segoe UI', sans-serif",
    });
    browseBtn.addEventListener('mouseenter', () => { browseBtn.style.backgroundColor = '#1177bb'; });
    browseBtn.addEventListener('mouseleave', () => { browseBtn.style.backgroundColor = '#0e639c'; });
    browseBtn.addEventListener('click', async () => {
      const path = await window.api?.browseForExecutable?.();
      if (path) {
        input.value = path;
        this.currentShellPath = path;
        this.applyShellChange();
      }
    });

    inputRow.appendChild(input);
    inputRow.appendChild(browseBtn);
    container.appendChild(inputRow);

    return container;
  }

  private createPathInput(label: string, currentPath: string, placeholder: string): HTMLElement {
    const container = el('div');
    setStyles(container, {
      marginBottom: '8px',
      padding: '12px',
      backgroundColor: '#252526',
      borderRadius: '4px',
      border: '1px solid #3e3e42',
    });

    const pathLabel = el('div', {}, label);
    setStyles(pathLabel, {
      fontSize: '12px',
      fontWeight: '600',
      marginBottom: '8px',
      fontFamily: "'Segoe UI', sans-serif",
    });
    container.appendChild(pathLabel);

    const input = el('input', { type: 'text', value: currentPath, placeholder }) as HTMLInputElement;
    setStyles(input, {
      width: '100%',
      padding: '6px 8px',
      fontSize: '12px',
      backgroundColor: '#3c3c3c',
      color: '#cccccc',
      border: '1px solid #555',
      borderRadius: '3px',
      outline: 'none',
      boxSizing: 'border-box',
      fontFamily: "'Segoe UI', sans-serif",
    });
    input.addEventListener('focus', () => { input.style.borderColor = '#007acc'; });
    input.addEventListener('blur', () => {
      input.style.borderColor = '#555';
      if (input.value !== this.currentShellPath) {
        this.currentShellPath = input.value;
        this.applyShellChange();
      }
    });

    container.appendChild(input);
    return container;
  }

  private async applyShellChange(): Promise<void> {
    try {
      await window.api?.setSetting('shellType', this.currentShellType);
      await window.api?.setSetting('shellPath', this.currentShellPath);
      // Update status bar shell label
      (window as any).__appInstance?.updateShellLabel?.(this.currentShellType);
      // Destroy and recreate home terminal from scratch (truly fresh, like first load)
      await (window as any).__appInstance?.recreateHomeTerminal?.();
    } catch (error) {
      console.error('[SettingsTab] Failed to apply shell change:', error);
    }
    this.render();
  }
}
