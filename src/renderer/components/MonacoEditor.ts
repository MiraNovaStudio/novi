/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

/**
 * MonacoEditor - Monaco Editor wrapper (vanilla TS)
 */

import { Component } from '../core/component.js';
import { el, setStyles } from '../core/dom.js';
import { appState } from '../core/app-state.js';
import { bus } from '../core/event-bus.js';
import { EditorService } from '../services/editor-service.js';
import { markReady } from '../utils/ready-events.js';
import { convertTmToMonarch } from '../../core/tm-to-monarch.js';
import { applyClaudeHunk, changedLineRanges, claudeEditHunks, claudeReviewNeeded, claudeReviewZones, claudeScrollLineAfterHunk, sameFilePath, type ClaudeEditHunk } from '../../core/claude-edits.js';
import {
  getMonacoMappedShortcuts, computeEffectiveAccelerator, acceleratorToMonacoKeybinding,
  mergeKeyboardShortcutsSettings,
} from '../../core/shortcuts/shortcut-registry.js';
import type { KeyboardShortcutsSettings } from '../../core/shortcuts/shortcut-registry.js';

declare const monaco: typeof import('monaco-editor');

const WORD_WRAP_COLUMN = 90;

/** Keep and Discard under a block of lines Claude changed. */
export function claudeReviewBar(onKeep: () => void, onDiscard: () => void): HTMLDivElement {
  const dom = document.createElement('div');
  dom.className = 'claude-edit-actions';
  dom.dataset.claudeReview = '1';
  dom.style.position = 'relative';
  dom.style.zIndex = '30';
  dom.style.pointerEvents = 'auto';
  dom.style.cursor = 'pointer';
  dom.style.display = 'flex';
  dom.style.flexDirection = 'row';
  dom.style.flexWrap = 'nowrap';
  dom.style.width = 'max-content';
  dom.style.whiteSpace = 'nowrap';
  dom.style.height = '24px';
  dom.style.boxSizing = 'border-box';
  const keep = document.createElement('button');
  keep.type = 'button';
  keep.textContent = 'Keep';
  keep.className = 'claude-edit-keep';
  const discard = document.createElement('button');
  discard.type = 'button';
  discard.textContent = 'Discard';
  discard.className = 'claude-edit-dismiss';
  const arm = (button: HTMLButtonElement, run: () => void) => {
    button.style.cursor = 'pointer';
    button.style.pointerEvents = 'auto';
    let handled = false;
    const fire = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
      if (handled) return;
      handled = true;
      run();
      setTimeout(() => { handled = false; }, 0);
    };
    button.addEventListener('pointerdown', fire);
    button.addEventListener('mousedown', fire);
    button.addEventListener('click', fire);
  };
  arm(keep, onKeep);
  arm(discard, onDiscard);
  dom.append(keep, discard);
  return dom;
}

const CLAUDE_GHOST_LIMIT = 80;

function ghostLines(lines: string[]): string[] {
  if (lines.length <= CLAUDE_GHOST_LIMIT) return lines;
  return [...lines.slice(0, CLAUDE_GHOST_LIMIT), `… ${lines.length - CLAUDE_GHOST_LIMIT} more removed lines`];
}

function editorLineHeight(editor: { getOption?: (id: number) => unknown }): number {
  const id = monaco.editor?.EditorOption?.lineHeight;
  const value = id == null ? undefined : editor.getOption?.(id);
  return typeof value === 'number' && value > 0 ? value : 20;
}

function editorFont(editor: { getOption?: (id: number) => unknown }): { family: string; size: number } {
  const id = monaco.editor?.EditorOption?.fontInfo;
  const info = (id == null ? undefined : editor.getOption?.(id)) as { fontFamily?: string; fontSize?: number } | undefined;
  return {
    family: info?.fontFamily || 'Consolas, monospace',
    size: info?.fontSize && info.fontSize > 0 ? info.fontSize : 13,
  };
}

interface EditorPlace {
  left: number;
  top: number;
  line: number;
  offset: number;
  cursorLine: number;
  cursorColumn: number;
}

interface ScrollEditor {
  getScrollTop?: () => number;
  getScrollLeft?: () => number;
  setScrollTop?: (top: number) => void;
  setScrollLeft?: (left: number) => void;
  getVisibleRanges?: () => { startLineNumber: number }[];
  getTopForLineNumber?: (line: number) => number;
  getPosition?: () => { lineNumber: number; column: number } | null;
  setPosition?: (position: { lineNumber: number; column: number }) => void;
  revealLineInCenter?: (line: number) => void;
  getModel?: () => { getLineCount?: () => number; getLineMaxColumn?: (line: number) => number } | null;
}

function removedLine(text: string, lineHeight: number, font: { family: string; size: number }): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'claude-removed-line';
  row.textContent = text.length > 0 ? text : ' ';
  row.style.height = `${lineHeight}px`;
  row.style.lineHeight = `${lineHeight}px`;
  row.style.fontFamily = font.family;
  row.style.fontSize = `${font.size}px`;
  return row;
}

/** Minimal shapes of window.__tabBarAPI / window.__monacoEditorAPI that the
 * vim :w/:q/:wq ex commands below need — kept separate from the real global
 * API surfaces so saveActiveVimFile()/closeActiveVimFile() are pure functions,
 * testable with plain mock objects instead of a mounted TabBar/MonacoEditor. */
export interface VimTabBarLike {
  getActiveTab?: () => { id: string; type: string } | null | undefined;
  updateTabDirty?: (id: string, dirty: boolean) => void;
  removeTab?: (id: string) => void;
}
export interface VimMonacoEditorLike {
  getFilePath?: () => string | null;
  getValue?: () => string;
  markAsSaved?: () => void;
  isDirty?: () => boolean;
}

/** Vim's :w — saves the active file tab. 'no-path' for an untitled tab
 * (nothing to write to; :w silently no-ops for these, same as before this
 * was extracted). 'failed' covers both a rejected save and there being no
 * saveFile API at all to call. */
export async function saveActiveVimFile(
  monacoEditorAPI: VimMonacoEditorLike | undefined,
  tabBarAPI: VimTabBarLike | undefined,
  saveFile: ((path: string, content: string) => Promise<unknown>) | undefined,
): Promise<'saved' | 'no-path' | 'failed'> {
  if (!monacoEditorAPI?.getFilePath || !saveFile) return 'failed';
  const filePath = monacoEditorAPI.getFilePath();
  if (!filePath) return 'no-path';
  try {
    await saveFile(filePath, monacoEditorAPI.getValue?.() ?? '');
    monacoEditorAPI.markAsSaved?.();
    const activeTab = tabBarAPI?.getActiveTab?.();
    if (activeTab?.type === 'file') tabBarAPI?.updateTabDirty?.(activeTab.id, false);
    return 'saved';
  } catch {
    return 'failed';
  }
}

/** Vim's :q / :q! — closes the active file tab. force=false refuses (real
 * vim's :q behavior, reported via `notify`) if there are unsaved changes;
 * force=true (:q!, or :wq after a successful save) discards them — marks the
 * tab clean first so TabBar's close-confirmation dialog (meant for the
 * interactive [x]/Ctrl+W path) never shows, mirroring what the Save Prompt's
 * own Discard button already does. */
export function closeActiveVimFile(
  tabBarAPI: VimTabBarLike | undefined,
  monacoEditorAPI: VimMonacoEditorLike | undefined,
  notify: ((text: string) => void) | undefined,
  force: boolean,
): void {
  const tab = tabBarAPI?.getActiveTab?.();
  if (!tab || tab.type !== 'file') return;
  if (!force && monacoEditorAPI?.isDirty?.()) {
    notify?.('E37: No write since last change (add ! to override)');
    return;
  }
  if (force) tabBarAPI?.updateTabDirty?.(tab.id, false);
  tabBarAPI?.removeTab?.(tab.id);
}

export interface MonacoEditorConfig {
  onDirtyChange?: (isDirty: boolean) => void;
  fontSize?: number;
  fontFamily?: string;
  wordWrap?: boolean;
  lineNumbers?: boolean;
}

export class MonacoEditor extends Component {
  private editor: any = null;
  private editorService: EditorService | null = null;
  private editorContainer: HTMLElement;
  private vimStatusBar: HTMLElement;
  private vimAdapter: { dispose: () => void } | null = null;
  private contextMenuEl: HTMLElement | null = null;

  private currentFilePath: string | null = null;
  private savedContent = '';
  private savedContentMap: Map<string, string> = new Map();
  private isDirtyFlag = false;
  private onDirtyChange?: (isDirty: boolean) => void;
  private _fontSize: number;
  private _fontFamily: string;
  private _wordWrap: boolean;
  private _lineNumbers: boolean;
  private _showRuler = false;
  private _columnBreakEnabled = false;
  private _columnBreakValue = 90;
  private _columnBreakHard = false;
  private _insertSpaces = true;
  private _tabSize = 4;
  private keybindingOverridesDisposable: { dispose: () => void } | null = null;
  private claudePreview: { anchorLine: number; lineCount: number; zoneId: string; decorationIds: string[] } | null = null;
  private claudeReviews: {
    path: string;
    before: string;
    after: string;
    onKeep: () => void;
    onDiscard: () => void;
    onChange?: (next: { before: string; after: string; done: boolean; action: 'keep' | 'discard' }) => void;
  }[] = [];
  private claudeReviewPaint: { zoneIds: string[]; decorationIds: string[]; widgets: { getId(): string }[] } | null = null;
  private heldScroll: { path: string; place: EditorPlace } | null = null;
  private scrollHoldTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(config: MonacoEditorConfig = {}) {
    super('div');
    this.onDirtyChange = config.onDirtyChange;
    this._fontSize = config.fontSize ?? 14;
    this._fontFamily = config.fontFamily ?? 'DejaVu Sans Mono';
    this._wordWrap = config.wordWrap ?? false;
    this._lineNumbers = config.lineNumbers ?? true;

    // Wrapper
    setStyles(this.el, {
      display: 'flex', flexDirection: 'column', width: '100%', height: '100%', overflow: 'hidden',
    });

    this.editorContainer = el('div');
    setStyles(this.editorContainer, { flex: '1', minHeight: '0', overflow: 'hidden' });

    this.vimStatusBar = el('div', { className: 'novi-vim-statusbar' });
    this.vimStatusBar.setAttribute('aria-hidden', 'true');
    setStyles(this.vimStatusBar, {
      flexShrink: '0', height: '22px', minHeight: '22px',
      backgroundColor: '#252526', borderTop: '1px solid #3e3e42',
      fontSize: '12px', color: '#cccccc', padding: '0 8px',
      display: 'flex', alignItems: 'center',
    });

    this.el.append(this.editorContainer, this.vimStatusBar);
  }

  protected onMount(): void {
    this.initEditor();
  }

  set fontSize(size: number) {
    this._fontSize = size;
    if (this.editor) {
      this.editor.updateOptions({ fontSize: size, lineHeight: size + 8 });
    }
  }

  set fontFamily(family: string) {
    this._fontFamily = family;
    if (this.editor) {
      this.editor.updateOptions({ fontFamily: this.cssFontFamily() });
    }
  }

  private cssFontFamily(): string {
    return `'${this._fontFamily}', monospace`;
  }

  set wordWrap(enabled: boolean) {
    this._wordWrap = enabled;
    if (this.editor) {
      this.editor.updateOptions({ wordWrap: enabled ? 'wordWrapColumn' : 'off', wordWrapColumn: this.effectiveWrapColumn() });
    }
  }

  /** Word Wrap's column follows Column Break's value whenever Column Break is enabled. */
  private effectiveWrapColumn(): number {
    return this._columnBreakEnabled ? this._columnBreakValue : WORD_WRAP_COLUMN;
  }

  set lineNumbers(enabled: boolean) {
    this._lineNumbers = enabled;
    if (this.editor) {
      this.editor.updateOptions({ lineNumbers: enabled ? 'on' : 'off' });
    }
  }

  /** Column Break settings — target line-length column, independent of Word Wrap. */
  setColumnBreak(enabled: boolean, value: number, hard: boolean): void {
    this._columnBreakEnabled = enabled;
    this._columnBreakValue = value;
    this._columnBreakHard = hard;
    this.applyRuler();
    // Word Wrap's column follows Column Break's value while it's enabled —
    // reapply live so an already-wrapped editor picks up the new column.
    if (this._wordWrap && this.editor) {
      this.editor.updateOptions({ wordWrapColumn: this.effectiveWrapColumn() });
    }
  }

  setShowRuler(enabled: boolean): void {
    this._showRuler = enabled;
    this.applyRuler();
  }

  /**
   * Indentation: insertSpaces controls what pressing Tab inserts (spaces vs.
   * a real tab character); tabSize controls both the indent width when
   * insertSpaces is on AND how wide an existing tab character renders —
   * both apply regardless of which mode is active, matching every other
   * editor's convention. Applied to every open model (not just the current
   * one), via EditorService.setIndentationOptions.
   */
  setIndentation(insertSpaces: boolean, tabSize: number): void {
    this._insertSpaces = insertSpaces;
    this._tabSize = tabSize;
    this.editorService?.setIndentationOptions(tabSize, insertSpaces);
  }

  private applyRuler(): void {
    if (!this.editor) return;
    this.editor.updateOptions({ rulers: this._showRuler ? [this._columnBreakValue] : [] });
  }

  /**
   * Loads Column Break / Show Ruler prefs (not passed through the config —
   * these are purely editor-internal, same self-contained pattern as
   * initVim() below) and applies the ruler. Fired once at editor creation;
   * live changes afterward arrive via the novi-columnbreak-changed /
   * novi-showruler-changed window events wired up in initEditor().
   */
  private async loadEditorPrefs(): Promise<void> {
    try {
      this._columnBreakEnabled = !!(await window.api?.getSetting<boolean>('columnbreak', false));
      this._columnBreakValue = (await window.api?.getSetting<number>('columnbreakvalue', 90)) ?? 90;
      this._columnBreakHard = !!(await window.api?.getSetting<boolean>('columnbreakhard', false));
      this._showRuler = !!(await window.api?.getSetting<boolean>('showruler', false));
      this.applyRuler();
      this._insertSpaces = (await window.api?.getSetting<boolean>('editorInsertSpaces', true)) !== false;
      this._tabSize = (await window.api?.getSetting<number>('editorTabSize', 4)) ?? 4;
      this.editorService?.setIndentationOptions(this._tabSize, this._insertSpaces);
      // Word Wrap was applied at editor creation using whatever Column
      // Break state existed then (still the defaults, since this load
      // hadn't resolved yet) — reapply now that the real values are in.
      if (this._wordWrap && this.editor) {
        this.editor.updateOptions({ wordWrapColumn: this.effectiveWrapColumn() });
      }
    } catch { /* use defaults */ }
  }

  /**
   * Hard Break: as the user types past the Column Break column, split the
   * line with a real newline instead of leaving it to Monaco's (purely
   * visual) word wrap. The two are alternatives — Word Wrap being on always
   * wins, so this no-ops in that case. Only reacts to actual keystrokes
   * (onDidType), not paste/programmatic edits, so it won't reflow pasted
   * text or fight with other edits; it breaks exactly at the column
   * boundary rather than the nearest word boundary.
   */
  private maybeHardBreak(): void {
    if (!this.editor || this._wordWrap || !this._columnBreakEnabled || !this._columnBreakHard) return;
    const model = this.editor.getModel();
    const pos = this.editor.getPosition();
    if (!model || !pos) return;
    const breakColumn = this._columnBreakValue + 1;
    if (pos.column < breakColumn) return;
    if (model.getLineContent(pos.lineNumber).length < this._columnBreakValue) return;
    this.editor.executeEdits('hard-break', [{
      range: new monaco.Range(pos.lineNumber, breakColumn, pos.lineNumber, breakColumn),
      text: '\n',
    }]);
  }

  private initEditor(): void {
    if (!this.editorContainer || typeof monaco === 'undefined') return;

    // Register worker-based languages
    const workerLangs = [
      { id: 'typescript', extensions: ['.ts', '.tsx'], aliases: ['TypeScript', 'ts', 'typescript'] },
      { id: 'javascript', extensions: ['.js', '.jsx', '.mjs', '.cjs'], aliases: ['JavaScript', 'js', 'javascript'] },
      { id: 'json', extensions: ['.json', '.jsonc'], aliases: ['JSON', 'json'] },
      { id: 'html', extensions: ['.html', '.htm'], aliases: ['HTML', 'html'] },
      { id: 'css', extensions: ['.css'], aliases: ['CSS', 'css'] },
    ];
    workerLangs.forEach(({ id, extensions, aliases }) => {
      if (!monaco.languages.getLanguages().find(l => l.id === id)) {
        monaco.languages.register({ id, extensions, aliases });
      }
    });

    // Configure TS/JS language services
    try {
      monaco.languages.typescript.typescriptDefaults.setCompilerOptions({
        target: monaco.languages.typescript.ScriptTarget.ESNext,
        allowNonTsExtensions: true,
        moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
        module: monaco.languages.typescript.ModuleKind.CommonJS,
        noEmit: true, esModuleInterop: true,
        jsx: monaco.languages.typescript.JsxEmit.React,
        allowJs: true, typeRoots: ['node_modules/@types'],
      });
      monaco.languages.typescript.javascriptDefaults.setCompilerOptions({
        target: monaco.languages.typescript.ScriptTarget.ESNext,
        allowNonTsExtensions: true,
        moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
        module: monaco.languages.typescript.ModuleKind.CommonJS,
        noEmit: true, esModuleInterop: true, allowJs: true,
      });
      monaco.languages.typescript.typescriptDefaults.setDiagnosticsOptions({ noSemanticValidation: false, noSyntaxValidation: false });
      monaco.languages.typescript.javascriptDefaults.setDiagnosticsOptions({ noSemanticValidation: false, noSyntaxValidation: false });
      monaco.languages.typescript.typescriptDefaults.setEagerModelSync(true);
      monaco.languages.typescript.javascriptDefaults.setEagerModelSync(true);
    } catch (_) {}

    // Register Monarch-based languages via AMD
    const amdRequire = (typeof (window as any).require === 'function') ? (window as any).require : null;
    if (amdRequire) {
      const builtInLangModules = [
        { languageId: 'python', moduleId: 'vs/python-B-Y2SC3b', extensions: ['.py', '.rpy', '.pyw', '.cpy', '.gyp', '.gypi'], aliases: ['Python', 'py'] },
        { languageId: 'shell', moduleId: 'vs/shell-ClXCKCEW', extensions: ['.sh', '.bash', '.zsh'], aliases: ['Shell Script', 'sh', 'bash', 'zsh'] },
        { languageId: 'markdown', moduleId: 'vs/markdown-C_rD0bIw', extensions: ['.md', '.markdown'], aliases: ['Markdown', 'markdown'] },
      ];
      builtInLangModules.forEach(({ languageId, moduleId, extensions, aliases }) => {
        amdRequire([moduleId], (mod: any) => {
          try {
            if (!monaco.languages.getLanguages().some(l => l.id === languageId)) {
              monaco.languages.register({ id: languageId, extensions, aliases });
            }
            if (mod?.language) monaco.languages.setMonarchTokensProvider(languageId, mod.language);
            if (mod?.conf) { try { monaco.languages.setLanguageConfiguration(languageId, mod.conf); } catch (_) {} }
            monaco.editor.getModels().forEach((model) => {
              if (model.getLanguageId() === languageId) {
                monaco.editor.setModelLanguage(model, 'plaintext');
                monaco.editor.setModelLanguage(model, languageId);
              }
            });
          } catch (err) {
            console.error(`[MonacoEditor] Failed to register ${languageId} tokenizer:`, err);
          }
        }, (err: any) => {
          console.error(`[MonacoEditor] AMD load failed for ${moduleId}:`, err);
        });
      });
    }

    defineNoviThemes();

    const theme = appState.theme;
    try {
      this.editor = monaco.editor.create(this.editorContainer, {
        value: '', language: 'typescript',
        theme: theme?.name === 'light' ? 'novi-light' : 'novi-dark',
        fontSize: this._fontSize,
        fontFamily: this.cssFontFamily(),
        wordWrap: this._wordWrap ? 'wordWrapColumn' : 'off', wordWrapColumn: this.effectiveWrapColumn(),
        wrappingStrategy: 'advanced', wrappingIndent: 'same',
        lineHeight: this._fontSize + 8,
        minimap: { enabled: false }, automaticLayout: true, scrollBeyondLastLine: false,
        renderWhitespace: 'selection',
        bracketPairColorization: { enabled: true },
        guides: { indentation: true, bracketPairs: true },
        lineNumbers: this._lineNumbers ? 'on' : 'off', readOnly: false,
        tabSize: this._tabSize, insertSpaces: this._insertSpaces,
        scrollbar: { vertical: 'visible', horizontal: 'visible', verticalScrollbarSize: 17, horizontalScrollbarSize: 17, alwaysConsumeMouseWheel: false, useShadows: false },
        glyphMargin: false, folding: true, lineDecorationsWidth: 5, lineNumbersMinChars: 3,
        quickSuggestions: { other: false, comments: false, strings: false },
        wordBasedSuggestions: 'off', suggestOnTriggerCharacters: false, contextmenu: false,
      });

      this.editorService = new EditorService(this.editor);

      // Shift+Insert — classic X11/Windows terminal-style paste. Reuses the
      // same Electron-clipboard path as Ctrl+V/the right-click menu (Monaco's
      // own clipboard actions can be unreliable under Electron's clipboard
      // permissions), and is scoped to this editor's own keybinding context
      // so it only fires while the editor actually has focus.
      this.editor.addCommand(monaco.KeyMod.Shift | monaco.KeyCode.Insert, () => {
        void this.handlePaste();
      });

      // Keyboard Shortcuts settings: apply once at startup, then again
      // whenever the user changes one (Options -> Keyboard Shortcuts).
      // addKeybindingRules is a static/global API — safe to call just once
      // per editor instance's lifetime rather than per-tab, since this app
      // only ever creates a single shared MonacoEditor instance.
      void this.applyKeyboardShortcutOverrides();
      const ksHandler = () => { void this.applyKeyboardShortcutOverrides(); };
      window.addEventListener('novi-keyboardshortcuts-changed', ksHandler);
      this.addCleanup(() => window.removeEventListener('novi-keyboardshortcuts-changed', ksHandler));

      // Context menu
      const handleCtxMenu = (e: MouseEvent) => {
        e.preventDefault(); e.stopPropagation();
        window.dispatchEvent(new CustomEvent('novi-close-context-menus', { detail: { source: 'MonacoEditor' } }));
        this.showContextMenu(e.clientX, e.clientY);
      };
      this.editorContainer.addEventListener('contextmenu', handleCtxMenu, true);
      this.addCleanup(() => this.editorContainer.removeEventListener('contextmenu', handleCtxMenu, true));

      // Change listener
      const disposable = this.editor.onDidChangeModelContent(() => {
        if (this.editor) {
          const dirty = this.editor.getValue() !== this.savedContent;
          this.isDirtyFlag = dirty;
          this.onDirtyChange?.(dirty);
        }
      });
      this.addCleanup(() => disposable?.dispose());

      // Status bar position
      const updatePos = () => {
        const api = (window as any).__statusBarAPI;
        if (!this.editor || !api?.addItem) return;
        const pos = this.editor.getPosition();
        const model = this.editor.getModel();
        const lineCount = model?.getLineCount() ?? 0;
        if (pos) {
          api.addItem({ id: 'editor-position', text: `Ln ${pos.lineNumber}, Col ${pos.column} (${lineCount} lines)` }, 'right');
        }
      };
      updatePos();
      const posDisp = this.editor.onDidChangeCursorPosition(updatePos);
      this.addCleanup(() => { posDisp?.dispose(); (window as any).__statusBarAPI?.removeItem?.('editor-position'); });

      // Find/Replace (Ctrl+F/Ctrl+H) are now dispatched centrally by App.ts's
      // keyboard shortcut handler via __monacoEditorAPI.openFind/openReplace,
      // so they respect the user's Keyboard Shortcuts customization and only
      // fire while a file tab is actually focused (this used to be a global
      // document-level listener that fired unconditionally).

      // Vim mode
      this.initVim();

      // Column Break / Show Ruler — self-contained, same pattern as Vim mode:
      // read the settings directly rather than routing through App.ts, since
      // nothing outside the editor needs this state.
      void this.loadEditorPrefs();
      const typeDisposable = this.editor.onDidType(() => this.maybeHardBreak());
      this.addCleanup(() => typeDisposable?.dispose());

      const columnBreakHandler = (e: CustomEvent<{ enabled: boolean; value: number; hard: boolean }>) => {
        this.setColumnBreak(e.detail?.enabled ?? false, e.detail?.value ?? 90, e.detail?.hard ?? false);
      };
      window.addEventListener('novi-columnbreak-changed', columnBreakHandler as EventListener);
      this.addCleanup(() => window.removeEventListener('novi-columnbreak-changed', columnBreakHandler as EventListener));

      const showRulerHandler = (e: CustomEvent<{ enabled: boolean }>) => {
        this.setShowRuler(e.detail?.enabled ?? false);
      };
      window.addEventListener('novi-showruler-changed', showRulerHandler as EventListener);
      this.addCleanup(() => window.removeEventListener('novi-showruler-changed', showRulerHandler as EventListener));

      const indentationHandler = (e: CustomEvent<{ insertSpaces: boolean; tabSize: number }>) => {
        this.setIndentation(e.detail?.insertSpaces ?? true, e.detail?.tabSize ?? 4);
      };
      window.addEventListener('novi-editorindentation-changed', indentationHandler as EventListener);
      this.addCleanup(() => window.removeEventListener('novi-editorindentation-changed', indentationHandler as EventListener));

      // Close context menu on outside click
      const closeCtxMenus = (e: CustomEvent) => {
        if (e.detail?.source !== 'MonacoEditor') this.hideContextMenu();
      };
      window.addEventListener('novi-close-context-menus', closeCtxMenus as EventListener);
      this.addCleanup(() => window.removeEventListener('novi-close-context-menus', closeCtxMenus as EventListener));

      // React to vimode changes
      const vimodeHandler = async (e: CustomEvent<{ enabled: boolean }>) => {
        const enabled = e.detail?.enabled ?? false;
        if (!this.editor) return;
        if (this.vimAdapter) {
          try { this.vimAdapter.dispose(); } catch (_) {}
          this.vimAdapter = null;
        }
        if (enabled) await this.initVim();
        // Retokenize to restore syntax highlighting after vim toggle
        const model = this.editor.getModel();
        if (model) {
          const lang = model.getLanguageId();
          monaco.editor.setModelLanguage(model, lang);
        }
      };
      window.addEventListener('novi-vimode-changed', vimodeHandler as unknown as EventListener);
      this.addCleanup(() => window.removeEventListener('novi-vimode-changed', vimodeHandler as unknown as EventListener));

      // Theme changes
      const themeUnsub = bus.on('app:theme-changed', () => {
        if (this.editor) {
          const t = appState.theme;
          monaco.editor.setTheme(t?.name === 'light' ? 'novi-light' : 'novi-dark');
        }
      });
      this.addCleanup(themeUnsub);

      // Expose window API
      this.exposeAPI();

      // Load extensions
      markReady('monaco-ready');
      this.loadExtensions();
    } catch (error) {
      console.error('[MonacoEditor] Failed to initialize:', error);
    }
  }

  private async initVim(): Promise<void> {
    try {
      const on = await window.api.getSetting<boolean>('vimode', false);
      if (on && this.editor && this.vimStatusBar) {
        const mod = await import('monaco-vim');
        this.vimAdapter = mod.initVimMode(this.editor, this.vimStatusBar);
        const Vim = (mod as any).VimMode?.Vim;
        if (Vim && typeof Vim.defineEx === 'function') {
          const win = window as any;

          Vim.defineEx('write', 'w', (_cm: unknown, params: { callback?: () => void }) => {
            void saveActiveVimFile(win.__monacoEditorAPI, win.__tabBarAPI, win.api?.saveFile)
              .finally(() => params?.callback?.());
          });

          Vim.defineEx('quit', 'q', (
            cm: { openNotification?: (text: string) => void },
            params: { argString?: string; callback?: () => void },
          ) => {
            const force = params?.argString?.trim() === '!';
            closeActiveVimFile(win.__tabBarAPI, win.__monacoEditorAPI, cm.openNotification, force);
            params?.callback?.();
          });

          // :wq! is accepted but the bang is meaningless here (there's no
          // read-only-file concept to force past) — treated identically to :wq.
          Vim.defineEx('wq', 'wq', (
            cm: { openNotification?: (text: string) => void },
            params: { callback?: () => void },
          ) => {
            void saveActiveVimFile(win.__monacoEditorAPI, win.__tabBarAPI, win.api?.saveFile).then((result) => {
              if (result === 'saved') closeActiveVimFile(win.__tabBarAPI, win.__monacoEditorAPI, cm.openNotification, true);
              else if (result === 'failed') cm.openNotification?.("E212: Can't open file for writing");
              params?.callback?.();
            });
          });
        }
        // Retokenize after vim init to preserve syntax highlighting
        setTimeout(() => {
          if (!this.editor) return;
          const m = this.editor.getModel();
          if (m) {
            const lang = m.getLanguageId();
            monaco.editor.setModelLanguage(m, lang);
          }
        }, 0);
      }
    } catch (_) {}
  }

  private loadExtensions(): void {
    if (window.api?.loadAllExtensions) {
      window.api.loadAllExtensions().then((result: any) => {
        if (result.success && result.extensions?.length > 0) {
          for (const ext of result.extensions) {
            try {
              monaco.languages.register({ id: ext.languageId, extensions: ext.fileExtensions, aliases: ext.aliases || [] });
              if (ext.tmGrammar) {
                const monarchGrammar = convertTmToMonarch(ext.tmGrammar);
                monaco.languages.setMonarchTokensProvider(ext.languageId, monarchGrammar);
              }
              console.log(`[MonacoEditor] Registered extension language: ${ext.languageId}`);
            } catch (_) {}
          }
        }
      }).catch(() => {});
    }
  }

  private exposeAPI(): void {
    (window as any).__monacoEditorAPI = {
      loadFile: (fp: string, content: string) => this.loadFile(fp, content),
      switchToFile: (fp: string) => this.switchToFile(fp),
      getValue: () => this.getValue(),
      setValue: (c: string) => this.setValue(c),
      isDirty: () => this.isDirtyFlag,
      markAsSaved: () => this.markAsSaved(),
      getFilePath: () => this.currentFilePath,
      updateOptions: (opts: any) => this.editor?.updateOptions(opts),
      formatDocument: () => this.editorService?.formatDocument() ?? Promise.resolve(false),
      goToDefinition: () => this.editorService?.goToDefinition() ?? Promise.resolve(false),
      peekDefinition: () => this.editorService?.peekDefinition() ?? Promise.resolve(false),
      findReferences: () => this.editorService?.findReferences() ?? Promise.resolve(false),
      renameSymbol: () => this.editorService?.renameSymbol() ?? Promise.resolve(false),
      runLinting: () => this.editorService?.runMockLinting(),
      clearDiagnostics: () => this.editorService?.clearDiagnostics(),
      focus: () => this.editor?.focus(),
      openCommandPalette: () => { this.editor?.focus(); this.editor?.trigger('', 'editor.action.quickCommand', null); },
      undo: () => { this.editor?.focus(); this.editor?.trigger('menu', 'undo', null); },
      redo: () => { this.editor?.focus(); this.editor?.trigger('menu', 'redo', null); },
      cut: () => this.handleCut(),
      copy: () => this.handleCopy(),
      paste: () => this.handlePaste(),
      selectAll: () => { this.editor?.focus(); this.editor?.trigger('menu', 'editor.action.selectAll', null); },
      openFind: () => { this.editor?.focus(); this.editor?.getAction('actions.find')?.run(); },
      openReplace: () => { this.editor?.focus(); this.editor?.getAction('editor.action.startFindReplaceAction')?.run(); },
      convertTabsToSpaces: () => { this.editor?.focus(); this.editor?.getAction('editor.action.indentationToSpaces')?.run(); },
      canUndo: () => !!this.editor?.getModel()?.canUndo(),
      canRedo: () => !!this.editor?.getModel()?.canRedo(),
      showClaudeAddition: (code: string) => this.showClaudeAddition(code),
    };
  }

  /** Insert proposed lines in green, with Keep and Dismiss under the block. */
  showClaudeAddition(code: string): void {
    const editor = this.editor;
    const model = editor?.getModel?.();
    const lines = code.replace(/\s+$/, '').split(/\r?\n/);
    if (!editor || !model || lines.length === 0 || !lines[0]) return;
    this.dismissClaudeAddition();
    const pos = editor.getPosition?.();
    const anchorLine = pos?.lineNumber ?? model.getLineCount();
    const col = model.getLineMaxColumn(anchorLine);
    const eol = model.getEOL?.() || '\n';
    editor.executeEdits('claude', [{
      range: new monaco.Range(anchorLine, col, anchorLine, col),
      text: eol + lines.join(eol),
    }]);
    const startLine = anchorLine + 1;
    const endLine = anchorLine + lines.length;
    const decorationIds = editor.deltaDecorations([], [{
      range: new monaco.Range(startLine, 1, endLine, 1),
      options: {
        isWholeLine: true,
        className: 'claude-added-line',
        marginClassName: 'claude-added-line',
      },
    }]);
    const dom = document.createElement('div');
    dom.className = 'claude-edit-actions';
    const keep = document.createElement('button');
    keep.type = 'button';
    keep.textContent = 'Keep';
    keep.className = 'claude-edit-keep';
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.textContent = 'Dismiss';
    dismiss.className = 'claude-edit-dismiss';
    keep.addEventListener('mousedown', (e) => e.preventDefault());
    dismiss.addEventListener('mousedown', (e) => e.preventDefault());
    keep.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); this.keepClaudeAddition(); });
    dismiss.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); this.dismissClaudeAddition(); });
    dom.append(keep, dismiss);
    let zoneId = '';
    editor.changeViewZones((accessor: { addZone: (zone: unknown) => string }) => {
      zoneId = accessor.addZone({ afterLineNumber: endLine, heightInPx: 28, domNode: dom });
    });
    this.claudePreview = { anchorLine, lineCount: lines.length, zoneId, decorationIds };
  }

  private keepClaudeAddition(): void {
    const editor = this.editor;
    const preview = this.claudePreview;
    if (!editor || !preview) return;
    editor.deltaDecorations(preview.decorationIds, []);
    editor.changeViewZones((accessor: { removeZone: (id: string) => void }) => {
      accessor.removeZone(preview.zoneId);
    });
    this.claudePreview = null;
  }

  private dismissClaudeAddition(): void {
    const editor = this.editor;
    const model = editor?.getModel?.();
    const preview = this.claudePreview;
    if (!editor || !model || !preview) return;
    const endLine = preview.anchorLine + preview.lineCount;
    const col = model.getLineMaxColumn(preview.anchorLine);
    const endCol = model.getLineMaxColumn(Math.min(endLine, model.getLineCount()));
    editor.executeEdits('claude-dismiss', [{
      range: new monaco.Range(preview.anchorLine, col, endLine, endCol),
      text: '',
    }]);
    editor.deltaDecorations(preview.decorationIds, []);
    editor.changeViewZones((accessor: { removeZone: (id: string) => void }) => {
      accessor.removeZone(preview.zoneId);
    });
    this.claudePreview = null;
  }

  private ignorePathCase(): boolean {
    return typeof navigator !== 'undefined' && /win/i.test(navigator.platform);
  }

  private currentClaudeReview(): {
    path: string;
    before: string;
    after: string;
    onKeep: () => void;
    onDiscard: () => void;
    onChange?: (next: { before: string; after: string; done: boolean; action: 'keep' | 'discard' }) => void;
  } | null {
    if (!this.currentFilePath) return null;
    return this.claudeReviews.find((review) => sameFilePath(review.path, this.currentFilePath as string, this.ignorePathCase())) ?? null;
  }

  private scrollEditor(): ScrollEditor | null {
    return (this.editor as ScrollEditor | null) ?? null;
  }

  /** The viewport and cursor, so a Keep or Discard can put them back. */
  private captureEditorPlace(): EditorPlace | null {
    const editor = this.scrollEditor();
    if (!editor?.getScrollTop) return null;
    const top = editor.getScrollTop();
    const left = editor.getScrollLeft?.() ?? 0;
    const line = editor.getVisibleRanges?.()?.[0]?.startLineNumber ?? 1;
    const lineTop = line > 0 ? editor.getTopForLineNumber?.(line) : undefined;
    const cursor = editor.getPosition?.();
    return {
      left,
      top,
      line: line > 0 ? line : 1,
      offset: lineTop == null ? 0 : top - lineTop,
      cursorLine: cursor?.lineNumber ?? (line > 0 ? line : 1),
      cursorColumn: cursor?.column ?? 1,
    };
  }

  private placeAfterHunk(place: EditorPlace | null, hunk: ClaudeEditHunk | undefined, action: 'keep' | 'discard'): EditorPlace | null {
    if (!place || !hunk) return place;
    return {
      ...place,
      line: claudeScrollLineAfterHunk(place.line, hunk, action),
      cursorLine: claudeScrollLineAfterHunk(place.cursorLine, hunk, action),
    };
  }

  private restoreEditorPlace(place: EditorPlace | null): void {
    const editor = this.scrollEditor();
    if (!place || !editor?.setScrollTop) return;
    const lineCount = Math.max(1, editor.getModel?.()?.getLineCount?.() ?? place.line);
    const line = Math.min(Math.max(1, place.line), lineCount);
    const cursorLine = Math.min(Math.max(1, place.cursorLine), lineCount);
    const maxColumn = editor.getModel?.()?.getLineMaxColumn?.(cursorLine) ?? place.cursorColumn;
    editor.setPosition?.({
      lineNumber: cursorLine,
      column: Math.min(Math.max(1, place.cursorColumn), Math.max(1, maxColumn)),
    });
    const lineTop = editor.getTopForLineNumber?.(line);
    editor.setScrollLeft?.(place.left);
    editor.setScrollTop(Math.max(0, lineTop == null ? place.top : lineTop + place.offset));
  }

  /** Keep the place across the file reload that follows a finished Discard. */
  private rememberEditorPlace(place: EditorPlace | null): void {
    if (this.scrollHoldTimer != null) clearTimeout(this.scrollHoldTimer);
    this.scrollHoldTimer = null;
    if (!place || !this.currentFilePath) {
      this.heldScroll = null;
      return;
    }
    const path = this.currentFilePath;
    this.heldScroll = { path, place };
    this.scrollHoldTimer = setTimeout(() => {
      if (this.heldScroll?.place === place) this.heldScroll = null;
      this.scrollHoldTimer = null;
    }, 1000);
  }

  private takeHeldScroll(filePath: string): EditorPlace | null {
    const held = this.heldScroll;
    if (!held || !sameFilePath(held.path, filePath, this.ignorePathCase())) return null;
    if (this.scrollHoldTimer != null) clearTimeout(this.scrollHoldTimer);
    this.scrollHoldTimer = null;
    this.heldScroll = null;
    return held.place;
  }

  private settleEditorPlace(place: EditorPlace | null): void {
    this.restoreEditorPlace(place);
    if (!place) return;
    requestAnimationFrame(() => {
      this.restoreEditorPlace(place);
      requestAnimationFrame(() => this.restoreEditorPlace(place));
    });
  }

  private clearClaudeReviewPaint(): void {
    const editor = this.editor;
    const paint = this.claudeReviewPaint;
    this.claudeReviewPaint = null;
    if (!editor || !paint) return;
    editor.deltaDecorations?.(paint.decorationIds, []);
    for (const widget of paint.widgets) editor.removeContentWidget?.(widget);
    editor.changeViewZones?.((accessor: { removeZone: (id: string) => void }) => {
      for (const zoneId of paint.zoneIds) accessor.removeZone(zoneId);
    });
  }

  private paintClaudeReview(place: EditorPlace | null = null): void {
    this.clearClaudeReviewPaint();
    const editor = this.editor;
    const review = this.currentClaudeReview();
    if (!editor || !review || !claudeReviewNeeded(review.before, review.after)) {
      this.restoreEditorPlace(place);
      return;
    }
    const model = editor.getModel?.();
    if (!model) {
      this.restoreEditorPlace(place);
      return;
    }
    this.savedContent = review.after;
    if (this.currentFilePath) this.savedContentMap.set(this.currentFilePath, review.after);
    if (editor.getValue() !== review.after) editor.setValue(review.after);
    this.isDirtyFlag = false;
    this.onDirtyChange?.(false);
    const spans = changedLineRanges(review.before, review.after);
    const lineCount = model.getLineCount?.() ?? 1;
    const decorations = spans.ranges
      .map((range) => ({
        start: Math.max(1, Math.min(lineCount, range.start)),
        end: Math.max(1, Math.min(lineCount, range.end)),
      }))
      .filter((range) => range.end >= range.start)
      .map((range) => ({
        range: new monaco.Range(range.start, 1, range.end, 1),
        options: { isWholeLine: true, className: 'claude-added-line', marginClassName: 'claude-added-line' },
      }));
    const decorationIds = decorations.length ? editor.deltaDecorations([], decorations) : [];
    const zones = claudeReviewZones(spans, lineCount);
    const hunks = claudeEditHunks(review.before, review.after);
    const perHunk = hunks.length === zones.length && hunks.length > 0;
    if (zones.length === 0) {
      this.claudeReviewPaint = { zoneIds: [], decorationIds, widgets: [] };
      this.restoreEditorPlace(place);
      return;
    }
    const lineHeight = editorLineHeight(editor);
    const font = editorFont(editor);
    const zoneIds: string[] = [];
    editor.changeViewZones((accessor: { addZone: (zone: unknown) => string }) => {
      for (const zone of zones) {
        const shown = ghostLines(zone.lines);
        const buttonsAtTop = zone.buttons && zone.afterLine >= lineCount && zone.afterLine > 0;
        const domNode = document.createElement('div');
        domNode.className = 'claude-removed-block';
        const spacer = () => {
          const gap = document.createElement('div');
          gap.className = 'claude-edit-spacer';
          gap.style.height = '28px';
          return gap;
        };
        if (buttonsAtTop) domNode.append(spacer());
        for (const line of shown) domNode.append(removedLine(line, lineHeight, font));
        if (zone.buttons && !buttonsAtTop) domNode.append(spacer());
        const height = shown.length * lineHeight + (zone.buttons ? 28 : 0);
        zoneIds.push(accessor.addZone({
          afterLineNumber: zone.afterLine,
          heightInPx: Math.max(height, zone.buttons ? 28 : lineHeight),
          domNode,
          suppressMouseDown: !zone.buttons,
        }));
      }
    });
    const below = monaco.editor.ContentWidgetPositionPreference.BELOW;
    const above = monaco.editor.ContentWidgetPositionPreference.ABOVE;
    const exact = monaco.editor.ContentWidgetPositionPreference.EXACT;
    const widgets: { getId(): string }[] = [];
    zones.forEach((zone, index) => {
      if (!zone.buttons) return;
      const dom = claudeReviewBar(
        () => (perHunk ? this.resolveClaudeHunk(index, 'keep') : this.acceptClaudeReview()),
        () => (perHunk ? this.resolveClaudeHunk(index, 'discard') : this.rejectClaudeReview()),
      );
      const aboveNext = zone.afterLine < lineCount;
      const anchor = aboveNext ? zone.afterLine + 1 : Math.max(1, zone.afterLine);
      const widget = {
        allowEditorOverflow: true,
        getId: () => `novi.claudeReview.${index}`,
        getDomNode: () => dom,
        getPosition: () => ({
          position: { lineNumber: anchor, column: 1 },
          preference: aboveNext ? [above, exact] : [below, exact],
        }),
      };
      editor.addContentWidget?.(widget);
      editor.layoutContentWidget?.(widget);
      widgets.push(widget);
    });
    this.claudeReviewPaint = { zoneIds, decorationIds, widgets };
    if (place) {
      this.restoreEditorPlace(place);
      return;
    }
    const reveal = spans.removed[0] ? Math.max(1, spans.removed[0].afterLine) : (spans.ranges[0]?.start ?? 1);
    editor.revealLineInCenter?.(reveal);
  }

  /** Keep or discard one row. The rest of the file's edits stay up for review. */
  private resolveClaudeHunk(index: number, action: 'keep' | 'discard'): void {
    const review = this.currentClaudeReview();
    const editor = this.editor;
    if (!review || !editor) return;
    const hunk = claudeEditHunks(review.before, review.after)[index];
    const place = this.placeAfterHunk(this.captureEditorPlace(), hunk, action);
    this.rememberEditorPlace(place);
    const next = applyClaudeHunk(review.before, review.after, index, action);
    const done = !claudeReviewNeeded(next.before, next.after);
    if (done) {
      if (action === 'discard' && editor.getValue() !== next.after) editor.setValue(next.after);
      this.clearClaudeReviewPaint();
      this.claudeReviews = this.claudeReviews.filter((item) => item !== review);
      this.markAsSaved();
      this.settleEditorPlace(place);
      if (review.onChange) review.onChange({ before: next.before, after: next.after, done: true, action });
      else if (action === 'keep') review.onKeep();
      else review.onDiscard();
      return;
    }
    review.before = next.before;
    review.after = next.after;
    this.paintClaudeReview(place);
    this.settleEditorPlace(place);
    review.onChange?.({ before: next.before, after: next.after, done: false, action });
  }

  private acceptClaudeReview(): void {
    const place = this.captureEditorPlace();
    this.rememberEditorPlace(place);
    const review = this.currentClaudeReview();
    this.clearClaudeReviewPaint();
    if (review) this.claudeReviews = this.claudeReviews.filter((item) => item !== review);
    this.markAsSaved();
    this.settleEditorPlace(place);
    review?.onKeep();
  }

  private rejectClaudeReview(): void {
    const place = this.captureEditorPlace();
    this.rememberEditorPlace(place);
    const review = this.currentClaudeReview();
    this.clearClaudeReviewPaint();
    if (review) this.claudeReviews = this.claudeReviews.filter((item) => item !== review);
    this.settleEditorPlace(place);
    review?.onDiscard();
  }

  loadFile(filePath: string, content: string): void {
    if (!this.editorService) return;
    const place = this.takeHeldScroll(filePath);
    this.clearClaudeReviewPaint();
    const language = detectLanguage(filePath);
    this.currentFilePath = filePath;
    appState.activeFilePath = filePath;
    this.savedContent = content;
    this.savedContentMap.set(filePath, content);
    this.isDirtyFlag = false;
    this.onDirtyChange?.(false);
    this.editorService.loadFile(filePath, content, language);
    this.paintClaudeReview(place);
    this.settleEditorPlace(place);
  }

  /**
   * Switch to an already-open file without overwriting its model content.
   * Used on tab switch to preserve unsaved edits.
   */
  switchToFile(filePath: string): boolean {
    if (!this.editorService) return false;
    if (!this.editorService.hasModel(filePath)) return false;
    // Save current file's savedContent before switching
    if (this.currentFilePath) {
      this.savedContentMap.set(this.currentFilePath, this.savedContent);
    }
    const leaving = !this.currentFilePath || !sameFilePath(this.currentFilePath, filePath, this.ignorePathCase());
    if (leaving) this.clearClaudeReviewPaint();
    if (!this.editorService.switchToModel(filePath)) return false;
    this.currentFilePath = filePath;
    appState.activeFilePath = filePath;
    // Restore saved content baseline for dirty tracking
    this.savedContent = this.savedContentMap.get(filePath) ?? '';
    const currentContent = this.editorService.getValue();
    this.isDirtyFlag = currentContent !== this.savedContent;
    this.onDirtyChange?.(this.isDirtyFlag);
    this.paintClaudeReview();
    return true;
  }

  getBuffer(filePath: string): string | null {
    if (this.currentFilePath && sameFilePath(this.currentFilePath, filePath, this.ignorePathCase()) && this.editor) {
      return this.editor.getValue();
    }
    return this.editorService?.getBuffer(filePath, this.ignorePathCase()) ?? null;
  }

  /**
   * Remember Claude's edit and, when this file is on screen, mark the new lines
   * with Keep and Discard.
   */
  stageClaudeReview(
    filePath: string,
    before: string,
    after: string,
    hooks: {
      onKeep: () => void;
      onDiscard: () => void;
      onChange?: (next: { before: string; after: string; done: boolean; action: 'keep' | 'discard' }) => void;
    },
  ): void {
    this.claudeReviews = this.claudeReviews.filter((review) => !sameFilePath(review.path, filePath, this.ignorePathCase()));
    this.claudeReviews.push({
      path: filePath,
      before,
      after,
      onKeep: hooks.onKeep,
      onDiscard: hooks.onDiscard,
      onChange: hooks.onChange,
    });
    if (this.currentFilePath && sameFilePath(this.currentFilePath, filePath, this.ignorePathCase())) {
      this.paintClaudeReview();
    }
  }

  getFilePath(): string | null { return this.currentFilePath; }
  getValue(): string { return this.editor?.getValue() ?? ''; }
  setValue(content: string): void { this.editor?.setValue(content); }

  markAsSaved(): void {
    this.savedContent = this.editor?.getValue() ?? '';
    if (this.currentFilePath) {
      this.savedContentMap.set(this.currentFilePath, this.savedContent);
    }
    this.isDirtyFlag = false;
    this.onDirtyChange?.(false);
  }

  focus(): void { this.editor?.focus(); }

  private showContextMenu(x: number, y: number): void {
    this.hideContextMenu();
    const menu = el('div');
    setStyles(menu, {
      position: 'fixed', top: `${y}px`, left: `${x}px`,
      backgroundColor: '#2d2d30', border: '1px solid #454545', borderRadius: '3px',
      boxShadow: '0 2px 8px rgba(0, 0, 0, 0.5)', zIndex: '10000', minWidth: '150px', padding: '4px 0',
    });
    menu.addEventListener('click', (e) => e.stopPropagation());

    const makeItem = (text: string, handler: () => void) => {
      const item = el('div', {}, text);
      setStyles(item, { padding: '6px 12px', fontSize: '13px', color: '#cccccc', cursor: 'pointer', transition: 'background-color 0.1s', userSelect: 'none' });
      item.addEventListener('mouseenter', () => { item.style.backgroundColor = '#37373d'; });
      item.addEventListener('mouseleave', () => { item.style.backgroundColor = 'transparent'; });
      item.addEventListener('click', handler);
      return item;
    };

    menu.appendChild(makeItem('\u2702\uFE0F Cut', () => this.handleCut()));
    menu.appendChild(makeItem('\u{1F4CB} Copy', () => this.handleCopy()));
    menu.appendChild(makeItem('\u{1F4C4} Paste', () => this.handlePaste()));
    const sep = el('div');
    setStyles(sep, { height: '1px', backgroundColor: '#454545', margin: '4px 0' });
    menu.appendChild(sep);
    menu.appendChild(makeItem('\u{1F4BB} New Terminal', () => {
      this.hideContextMenu();
      (window as any).__actionAPI?.onNewTerminal?.();
    }));

    document.body.appendChild(menu);
    this.contextMenuEl = menu;

    const close = () => { this.hideContextMenu(); document.removeEventListener('click', close); };
    document.addEventListener('click', close);
    const escHandler = (e: KeyboardEvent) => { if (e.key === 'Escape') { this.hideContextMenu(); document.removeEventListener('keydown', escHandler); } };
    document.addEventListener('keydown', escHandler);
  }

  private hideContextMenu(): void {
    if (this.contextMenuEl) { this.contextMenuEl.remove(); this.contextMenuEl = null; }
  }

  private async handleCut(): Promise<void> {
    if (this.editor) {
      const sel = this.editor.getSelection();
      if (sel && !sel.isEmpty()) {
        const text = this.editor.getModel()?.getValueInRange(sel);
        if (text && window.api?.clipboardWriteText) {
          window.api.clipboardWriteText(text);
          this.editor.executeEdits('context-menu', [{ range: sel, text: '' }]);
        }
      }
    }
    this.hideContextMenu();
  }

  private async handleCopy(): Promise<void> {
    if (this.editor) {
      const sel = this.editor.getSelection();
      if (sel && !sel.isEmpty()) {
        const text = this.editor.getModel()?.getValueInRange(sel);
        if (text && (window as any).api?.clipboardWriteText) {
          await (window as any).api.clipboardWriteText(text);
        }
      }
    }
    this.hideContextMenu();
  }

  private async handlePaste(): Promise<void> {
    if (this.editor) {
      const api = (window as any).api;
      if (api?.clipboardReadText) {
        const text = await api.clipboardReadText();
        if (text) {
          const sel = this.editor.getSelection();
          if (sel) this.editor.executeEdits('context-menu', [{ range: sel, text }]);
        }
      }
    }
    this.hideContextMenu();
  }

  // --- Keyboard Shortcuts settings (Options -> Keyboard Shortcuts) ---

  /** Rebinds Monaco's own default keybindings for every registry entry the
   * user has customized (or explicitly unbound) in Options -> Keyboard
   * Shortcuts. Entries left at their default are untouched — Monaco's
   * built-in binding for them already works, no rule needed. Re-run from
   * scratch (disposing the previous rule set first) on every call so
   * resetting a shortcut back to default correctly un-does an earlier
   * override instead of leaving it stuck. The actual key-name/bitmask
   * encoding lives in shortcut-registry.ts (acceleratorToMonacoKeybinding) —
   * kept there so it's testable as a pure function. */
  private async applyKeyboardShortcutOverrides(): Promise<void> {
    this.keybindingOverridesDisposable?.dispose();
    this.keybindingOverridesDisposable = null;

    const stored = await window.api?.getSetting<Partial<KeyboardShortcutsSettings>>('keyboardShortcuts');
    const settings = mergeKeyboardShortcutsSettings(stored);

    const rules: { keybinding: number; command: string | null }[] = [];
    for (const def of getMonacoMappedShortcuts()) {
      const effective = computeEffectiveAccelerator(def, settings);
      if (effective === def.defaultAccelerator) continue; // untouched — Monaco's own default already applies

      const defaultKb = acceleratorToMonacoKeybinding(def.defaultAccelerator, monaco);
      if (defaultKb !== null) rules.push({ keybinding: defaultKb, command: null });

      if (effective) {
        const newKb = acceleratorToMonacoKeybinding(effective, monaco);
        if (newKb !== null) rules.push({ keybinding: newKb, command: def.monacoCommandId! });
      }
    }

    if (rules.length > 0) {
      this.keybindingOverridesDisposable = monaco.editor.addKeybindingRules(rules);
    }
  }

  protected onDestroy(): void {
    this.hideContextMenu();
    if (this.vimAdapter) { try { this.vimAdapter.dispose(); } catch (_) {} }
    this.keybindingOverridesDisposable?.dispose();
    this.editorService?.dispose();
    this.editor?.dispose();
    delete (window as any).__monacoEditorAPI;
  }
}

function defineNoviThemes(): void {
  monaco.editor.defineTheme('novi-dark', {
    base: 'vs-dark', inherit: true,
    rules: [
      { token: 'keyword', foreground: '569cd6', fontStyle: 'bold' },
      { token: 'string', foreground: 'ce9178' },
      { token: 'number', foreground: 'b5cea8' },
      { token: 'comment', foreground: '6a9955', fontStyle: 'italic' },
      { token: 'function', foreground: 'dcdcaa' },
      { token: 'variable', foreground: '9cdcfe' },
      { token: 'type', foreground: '4ec9b0' },
    ],
    colors: {
      'editor.background': '#1e1e1e', 'editor.foreground': '#cccccc',
      'editor.lineHighlightBackground': '#2d2d30', 'editor.selectionBackground': '#264f78',
    },
  });
  monaco.editor.defineTheme('novi-light', {
    base: 'vs', inherit: true,
    rules: [
      { token: 'keyword', foreground: '0000ff', fontStyle: 'bold' },
      { token: 'string', foreground: 'a31515' },
      { token: 'number', foreground: '098658' },
      { token: 'comment', foreground: '008000', fontStyle: 'italic' },
      { token: 'function', foreground: '795e26' },
      { token: 'variable', foreground: '001080' },
    ],
    colors: {
      'editor.background': '#ffffff', 'editor.foreground': '#1e1e1e',
      'editor.lineHighlightBackground': '#f5f5f5', 'editor.selectionBackground': '#add6ff',
    },
  });
}

function detectLanguage(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    js: 'javascript', mjs: 'javascript', cjs: 'javascript',
    ts: 'typescript', mts: 'typescript', cts: 'typescript',
    tsx: 'typescript', jsx: 'javascript', json: 'json',
    html: 'html', htm: 'html', css: 'css', scss: 'scss', sass: 'sass', less: 'less',
    md: 'markdown', py: 'python', pyw: 'python', rs: 'rust', go: 'go', java: 'java',
    c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', hxx: 'cpp',
    cs: 'csharp', php: 'php', rb: 'ruby', sh: 'shell', bash: 'shell', zsh: 'shell',
    xml: 'xml', yaml: 'yaml', yml: 'yaml', sql: 'sql',
  };
  return map[ext] ?? 'plaintext';
}
