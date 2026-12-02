/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

/**
 * FileTree - Interactive File System Browser (vanilla TS)
 * Supports create, rename, delete, and context menus
 */

import { Component } from '../core/component.js';
import { el, clearChildren, setStyles } from '../core/dom.js';
import { appState, AppEvents } from '../core/app-state.js';
import { claudeTreeMark, sameFilePath } from '../../core/claude-edits.js';
import { bus } from '../core/event-bus.js';
import { markReady } from '../utils/ready-events.js';
import type { GitFileStatus, GitStatus } from '../../types/global';

// Precedence used when a path (or a directory containing it) matches more than
// one status — the "worst" / most attention-worthy status wins.
const GIT_STATUS_PRIORITY: Record<GitFileStatus['status'], number> = {
  deleted: 5, modified: 4, renamed: 3, added: 2, untracked: 1, staged: 0,
};

// Mirrors GitPanel's status colors; untracked/added both read as "new" (green).
const GIT_STATUS_COLORS: Record<GitFileStatus['status'], string> = {
  untracked: '#73c991', added: '#73c991', modified: '#e2c08d',
  deleted: '#f48771', renamed: '#4fc1ff', staged: '#73c991',
};

const GIT_TOGGLE_DEFAULT = '#cccccc';
const GIT_TOGGLE_UNSTAGED = '#73c991';
const GIT_TOGGLE_STAGED = '#237a46';

/** Green if anything still needs staging; dark green if staged and waiting for commit. */
export function gitToggleButtonColor(status: GitStatus | null): string {
  if (!status?.isRepo || status.files.length === 0) return GIT_TOGGLE_DEFAULT;
  if (status.files.some((file) => !file.staged)) return GIT_TOGGLE_UNSTAGED;
  return GIT_TOGGLE_STAGED;
}

/**
 * Hide the + only after status has confirmed this folder is not a repo.
 * `gitStatus === null` means still loading (or a root change just cleared
 * the previous tree) — keep the button so it does not vanish on `cd`.
 */
export function shouldShowGitToggleButton(
  showGitToggle: boolean,
  rootPath: string | null | undefined,
  gitStatus: GitStatus | null,
  gitDirPresent?: boolean | null,
): boolean {
  if (!showGitToggle || !rootPath) return false;
  if (gitDirPresent === true) return true;
  if (gitDirPresent === false) return false;
  return gitStatus?.isRepo !== false;
}

interface FileNode {
  name: string;
  path: string;
  isDirectory: boolean;
  children?: FileNode[];
  isLoaded?: boolean;
}

export interface FileTreeConfig {
  onFileOpen?: (filePath: string) => void;
  onToggleGit?: () => void;
  showGitToggle?: boolean;
  onDirectoryOpen?: (dirPath: string) => void;
  onNewTerminal?: () => void;
  initialPath?: string;
  displayRoot?: string | null;
  isTerminalTree?: boolean;
  onRootChange?: (path: string | null) => void;
  hideHeader?: boolean;
  driveFileWatcher?: boolean;
  showOpenFolder?: boolean;
}

function getFileIcon(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'js': case 'jsx': case 'ts': case 'tsx': return '\ud83d\udcdc';
    case 'json': return '\ud83d\udccb';
    case 'md': return '\ud83d\udcdd';
    case 'html': case 'htm': return '\ud83c\udf10';
    case 'css': case 'scss': case 'less': return '\ud83c\udfa8';
    case 'jpg': case 'jpeg': case 'png': case 'gif': case 'svg': return '\ud83d\uddbc\ufe0f';
    default: return '\ud83d\udcc4';
  }
}

function isImageFile(name: string): boolean {
  return /\.(png|jpe?g|gif|webp|avif)$/i.test(name);
}

export class FileTree extends Component {
  private config: FileTreeConfig;
  private rootPath: string | null = null;
  private tree: FileNode[] = [];
  private _loading = false;
  private expandedDirs = new Set<string>();
  private contextMenuEl: HTMLElement | null = null;

  // New file/folder inline input state
  private newFileInput: { parentPath: string; parentNode: FileNode | null } | null = null;
  private newFolderInput: { parentPath: string; parentNode: FileNode | null } | null = null;

  // DOM elements
  private headerEl: HTMLElement;
  private titleEl: HTMLElement;
  private headerBtnsEl: HTMLElement;
  private contentEl: HTMLElement;
  private footerEl: HTMLElement;
  private homeIconEl: HTMLElement;

  // Git status coloring — rebuilt from appState.gitStatus each render()
  private claudeChanged: string[] = [];
  private gitFileStatus = new Map<string, GitFileStatus['status']>();
  private gitDirStatus = new Map<string, GitFileStatus['status']>();
  /** Cheap `.git` probe, independent of a full status scan. null = not checked yet. */
  private gitDirPresent: boolean | null = null;

  constructor(config: FileTreeConfig = {}) {
    super('div');
    this.config = {
      showGitToggle: true,
      hideHeader: false,
      driveFileWatcher: true,
      showOpenFolder: true,
      ...config,
    };

    setStyles(this.el, {
      display: 'flex', flexDirection: 'column', height: '100%',
      backgroundColor: '#252526', color: '#cccccc',
      position: 'relative',
    });

    // Header
    this.titleEl = el('span', {}, 'FILES');
    setStyles(this.titleEl, {
      fontSize: '13px', fontWeight: 'bold', letterSpacing: '0.5px', color: '#cccccc',
      flex: '1', minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
    });
    if (this.config.isTerminalTree) this.titleEl.style.color = '#4ec9b0';

    this.headerBtnsEl = el('div');
    setStyles(this.headerBtnsEl, { display: 'flex', gap: '4px', flexShrink: '0' });

    this.headerEl = el('div', {}, this.titleEl, this.headerBtnsEl);
    setStyles(this.headerEl, {
      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
      height: '35px', padding: '0 12px',
      backgroundColor: '#252526',
    });
    if (this.config.hideHeader) this.headerEl.style.display = 'none';

    // Content
    this.contentEl = el('div');
    this.contentEl.className = 'file-tree-scroll';
    setStyles(this.contentEl, { flex: '1', overflowY: 'auto' });

    // Footer (git branch)
    this.footerEl = el('div');
    setStyles(this.footerEl, {
      display: 'none', alignItems: 'center', gap: '8px',
      padding: '8px 12px', borderTop: '1px solid #3e3e42',
      backgroundColor: '#252526', fontSize: '12px', color: '#cccccc',
      overflow: 'hidden', minWidth: '0',
    });

    this.homeIconEl = el('span', { title: 'Home file tree', 'aria-label': 'Home file tree' }, '\u2302');
    setStyles(this.homeIconEl, {
      position: 'absolute',
      right: '26px',
      bottom: '8px',
      fontSize: '14px',
      lineHeight: '1',
      color: '#73c991',
      pointerEvents: 'none',
      zIndex: '1',
    });

    this.el.appendChild(this.headerEl);
    this.el.appendChild(this.contentEl);
    this.el.appendChild(this.footerEl);
    this.el.appendChild(this.homeIconEl);
    this.syncHomeIcon();

    // Context menu on empty space
    this.el.addEventListener('contextmenu', (e) => {
      // Only handle if clicking on the container itself or content area (not on a node)
      if ((e.target as HTMLElement).closest('[data-filetree-node]')) return;
      e.preventDefault();
      e.stopPropagation();
      window.dispatchEvent(new CustomEvent('novi-close-context-menus', { detail: { source: 'FileTree' } }));
      this.showContextMenu(e.clientX, e.clientY, null);
    });
  }

  protected onMount(): void {
    // Close context menus from other components
    const closeHandler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.source !== 'FileTree') this.hideContextMenu();
    };
    window.addEventListener('novi-close-context-menus', closeHandler);
    this.addCleanup(() => window.removeEventListener('novi-close-context-menus', closeHandler));

    const clickHandler = () => this.hideContextMenu();
    document.addEventListener('click', clickHandler);
    this.addCleanup(() => document.removeEventListener('click', clickHandler));

    // Git status updates (also drives per-node coloring in renderContent)
    const offGitStatus = bus.on(AppEvents.GIT_STATUS_CHANGED, () => this.render());
    this.addCleanup(offGitStatus);

    // Initial load
    if (this.config.displayRoot) {
      this.rootPath = this.config.displayRoot;
      this.loadDirectory(this.config.displayRoot);
    } else if (this.config.initialPath && !this.rootPath) {
      this.rootPath = this.config.initialPath;
      this.loadDirectory(this.config.initialPath);
      this.config.onDirectoryOpen?.(this.config.initialPath);
    } else if (this.config.showOpenFolder) {
      void this.loadUserHome();
    }
    this.config.onRootChange?.(this.rootPath);
    this.refreshGitDirPresence();

    // File watcher
    this.setupFileWatcher();

    // Expose API
    if (this.config.driveFileWatcher) {
      (window as any).__fileTreeAPI = {
        openDirectory: () => this.openDirectory(),
        loadDirectory: (dir: string) => this.loadDirectoryProgrammatically(dir),
        refresh: () => this.rootPath && this.loadDirectory(this.rootPath),
        reset: () => this.reset(),
      };
      markReady('filetree-ready');
      this.addCleanup(() => { delete (window as any).__fileTreeAPI; });
    }

    this.render();
  }

  // --- Public API ---

  setShowOpenFolder(show: boolean): void {
    if (this.config.showOpenFolder !== show) {
      this.config.showOpenFolder = show;
      this.render();
    }
  }

  setShowGitToggle(show: boolean): void {
    if (this.config.showGitToggle !== show) {
      this.config.showGitToggle = show;
      this.render();
    }
  }

  get isLoading(): boolean {
    return this._loading;
  }

  set loading(value: boolean) {
    if (this._loading !== value) {
      this._loading = value;
      this.render();
    }
  }

  set displayRoot(path: string | null) {
    if (!path) {
      if (this.config.showOpenFolder) {
        this.rootPath = null;
        this.tree = [];
        void this.loadUserHome();
      } else if (this.rootPath !== null) {
        this.reset();
      }
      return;
    }
    if (path !== this.rootPath) {
      this.rootPath = path;
      this.gitDirPresent = null;
      this.expandedDirs.clear(); // Old expanded paths are stale for the new root
      this.loadDirectory(path);
      this.setupFileWatcher(); // Restart watcher for the new root
      this.config.onRootChange?.(this.rootPath);
      this.refreshGitDirPresence();
    }
  }

  // --- Directory Operations ---

  private async loadUserHome(): Promise<void> {
    if (this.rootPath || !window.api?.getHomeDirectory) return;
    try {
      const home = await window.api.getHomeDirectory();
      if (!home) return;
      if (this.rootPath && this.rootPath !== home) return;
      if (this.rootPath === home) return;
      this.rootPath = home;
      this.gitDirPresent = null;
      await this.loadDirectory(home);
      this.setupFileWatcher();
      this.config.onDirectoryOpen?.(home);
      this.config.onRootChange?.(home);
      this.refreshGitDirPresence();
    } catch (err) {
      console.error('[FileTree] Failed to load user home:', err);
    }
  }

  private async openDirectory(): Promise<void> {
    if (!window.api?.selectDirectory) return;
    try {
      const dirPath = await window.api.selectDirectory();
      if (!dirPath) return;
      this.rootPath = dirPath;
      this.gitDirPresent = null;
      await this.loadDirectory(dirPath);
      this.setupFileWatcher(); // Restart watcher for the new root
      this.config.onDirectoryOpen?.(dirPath);
      this.config.onRootChange?.(dirPath);
      this.refreshGitDirPresence();
    } catch (err) {
      console.error('[FileTree] Failed to open directory:', err);
    }
  }

  private async loadDirectory(path: string, parentPath?: string): Promise<void> {
    if (!window.api?.readDirectory) return;
    try {
      const result = await window.api.readDirectory(path);
      const nodes: FileNode[] = result.map((entry: any) => ({
        name: entry.name, path: entry.path,
        isDirectory: entry.isDirectory,
        children: entry.isDirectory ? [] : undefined,
        isLoaded: false,
      }));

      if (parentPath) {
        this.tree = this.updateNodeChildren(this.tree, parentPath, nodes);
      } else {
        this.tree = nodes;
      }
      this.render();
    } catch (err) {
      console.error('[FileTree] Failed to load directory:', err);
    }
  }

  private updateNodeChildren(nodes: FileNode[], targetPath: string, children: FileNode[]): FileNode[] {
    return nodes.map((node) => {
      if (node.path === targetPath) {
        return { ...node, children, isLoaded: true };
      }
      if (node.children) {
        return { ...node, children: this.updateNodeChildren(node.children, targetPath, children) };
      }
      return node;
    });
  }

  private async toggleDirectory(node: FileNode): Promise<void> {
    const isExpanded = this.expandedDirs.has(node.path);
    if (isExpanded) {
      this.expandedDirs.delete(node.path);
    } else {
      this.expandedDirs.add(node.path);
      if (!node.isLoaded) {
        await this.loadDirectory(node.path, node.path);
      }
    }
    this.setupFileWatcher(); // Re-watch with updated expanded set
    this.render();
  }

  private async loadDirectoryProgrammatically(dirPath: string): Promise<void> {
    try {
      this.rootPath = dirPath;
      this.gitDirPresent = null;
      this.expandedDirs.clear();
      await this.loadDirectory(dirPath);
      this.setupFileWatcher();
      this.config.onDirectoryOpen?.(dirPath);
      this.config.onRootChange?.(dirPath);
      this.refreshGitDirPresence();
    } catch (err) {
      console.error('[FileTree] Failed to load directory programmatically:', dirPath, err);
    }
  }

  private reset(): void {
    this.stopFileWatcher();
    this.rootPath = null;
    this.gitDirPresent = null;
    this.tree = [];
    this.expandedDirs.clear();
    this.hideContextMenu();
    this.newFileInput = null;
    this.newFolderInput = null;
    this.config.onRootChange?.(null);
    this.render();
  }

  // --- File Watcher ---

  private setupFileWatcher(): void {
    if (!this.config.driveFileWatcher || !this.rootPath || !window.api?.fileTreeStartWatching) return;

    const normalized = this.rootPath.replace(/\\/g, '/');
    if (/^[A-Za-z]:\/?$/.test(normalized)) return;

    const expandedList = Array.from(this.expandedDirs);
    window.api.fileTreeStartWatching(this.rootPath, expandedList);

    if (window.api.fileTreeOnChange) {
      window.api.fileTreeOnChange(async (event: { type: string; path: string }) => {
        if (!this.rootPath) return;
        const normEvent = event.path.replace(/\\/g, '/');
        const normRoot = this.rootPath.replace(/\\/g, '/');
        const parts = normEvent.split('/');
        parts.pop();
        const dirPath = parts.join('/');

        if (dirPath === normRoot || normEvent.startsWith(normRoot)) {
          if (['add', 'unlink', 'addDir', 'unlinkDir'].includes(event.type)) {
            const isRootChange = dirPath === normRoot;
            const normExpanded = new Set(Array.from(this.expandedDirs).map(p => p.replace(/\\/g, '/')));

            if (isRootChange) {
              await this.loadDirectory(this.rootPath);
            } else if (normExpanded.has(dirPath)) {
              await this.loadDirectory(dirPath, dirPath);
            }
          }
        }
      });
    }
  }

  // --- Render ---

  /** Remember files Claude edited. Git-colored rows keep their git mark instead. */
  noteClaudeChanges(paths: string[]): void {
    const seen = new Set(this.claudeChanged);
    for (const path of paths) {
      if (path && !seen.has(path)) {
        seen.add(path);
        this.claudeChanged.push(path);
      }
    }
    this.render();
  }

  clearClaudeChange(path: string): void {
    const ignoreCase = typeof navigator !== 'undefined' && /win/i.test(navigator.platform);
    this.claudeChanged = this.claudeChanged.filter((changed) => !sameFilePath(changed, path, ignoreCase));
    this.render();
  }

  private render(): void {
    this.buildGitStatusMaps();
    this.dropClaudeMarksGitAlreadyShows();
    this.renderHeader();
    this.renderContent();
    this.renderFooter();
    this.syncHomeIcon();
  }

  private syncHomeIcon(): void {
    this.homeIconEl.style.display = this.config.showOpenFolder ? 'block' : 'none';
  }

  /**
   * Rebuilds path -> status lookups from appState.gitStatus, gated on both
   * "git support" being enabled (App.ts clears gitStatus to null when the
   * `gitenabled` setting is off) and the tree actually being on a repo.
   * Directory statuses are derived by bubbling each file's status up to
   * every ancestor folder, so an expanded/collapsed folder can be tinted
   * even when the changed file inside it isn't currently visible.
   */
  private buildGitStatusMaps(): void {
    this.gitFileStatus.clear();
    this.gitDirStatus.clear();

    const git = appState.gitStatus;
    if (!git || !git.isRepo || !this.rootPath) return;

    const bump = (map: Map<string, GitFileStatus['status']>, key: string, status: GitFileStatus['status']) => {
      const existing = map.get(key);
      if (!existing || GIT_STATUS_PRIORITY[status] > GIT_STATUS_PRIORITY[existing]) {
        map.set(key, status);
      }
    };

    for (const file of git.files) {
      const relPath = file.path.replace(/\\/g, '/').replace(/^\/+/, '');
      bump(this.gitFileStatus, relPath, file.status);

      const parts = relPath.split('/');
      parts.pop();
      let prefix = '';
      for (const part of parts) {
        prefix = prefix ? `${prefix}/${part}` : part;
        bump(this.gitDirStatus, prefix, file.status);
      }
    }
  }

  private dropClaudeMarksGitAlreadyShows(): void {
    if (!this.rootPath || this.gitFileStatus.size === 0) return;
    const root = this.rootPath.replace(/\\/g, '/').replace(/\/+$/, '');
    this.claudeChanged = this.claudeChanged.filter((changed) => {
      const full = changed.replace(/\\/g, '/');
      if (!full.startsWith(`${root}/`)) return true;
      const rel = full.slice(root.length + 1);
      return !this.gitFileStatus.has(rel) && !this.gitFileStatus.has(rel.toLowerCase());
    });
  }

  /** Node's path relative to the tree root, using forward slashes to match git's paths. Null if outside the root. */
  private relativePath(nodePath: string): string | null {
    if (!this.rootPath) return null;
    const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
    const root = norm(this.rootPath);
    const full = norm(nodePath);
    if (full === root) return '';
    if (!full.startsWith(`${root}/`)) return null;
    return full.slice(root.length + 1);
  }

  private getGitStatusColor(node: FileNode): string | null {
    const relPath = this.relativePath(node.path);
    if (relPath === null) return null;
    const status = node.isDirectory ? this.gitDirStatus.get(relPath) : this.gitFileStatus.get(relPath);
    return status ? GIT_STATUS_COLORS[status] : null;
  }

  private renderHeader(): void {
    const dirName = this.getDirName(this.rootPath);
    this.titleEl.textContent = dirName;

    clearChildren(this.headerBtnsEl);
    // Checking the loaded tree for a literal ".git" entry used to gate this
    // button, but ".git" is a dotfile — hidden by default (the
    // `showhiddenfiles` setting), so the button silently vanished whenever
    // hidden files weren't shown, regardless of whether the root is
    // actually a repo. appState.gitStatus.isRepo (kept in sync with the
    // displayed root by App.updateFileTreeDisplayRoot) doesn't depend on
    // directory-listing visibility at all.
    if (shouldShowGitToggleButton(!!this.config.showGitToggle, this.rootPath, appState.gitStatus, this.gitDirPresent) && this.config.onToggleGit) {
      const gitBtn = this.makeHeaderBtn('\u271a', 'Toggle Git View', gitToggleButtonColor(appState.gitStatus));
      gitBtn.addEventListener('click', () => this.config.onToggleGit!());
      this.headerBtnsEl.appendChild(gitBtn);
    }
    if (this.config.showOpenFolder) {
      const openBtn = this.makeHeaderBtn('\ud83d\udcc2', 'Open Folder');
      openBtn.addEventListener('click', () => this.openDirectory());
      this.headerBtnsEl.appendChild(openBtn);
    }
  }

  private refreshGitDirPresence(): void {
    const root = this.rootPath;
    if (!root || !window.api?.gitIsRepository) {
      this.gitDirPresent = null;
      return;
    }
    void Promise.resolve(window.api.gitIsRepository(root)).then((present) => {
      if (this.rootPath !== root) return;
      if (typeof present !== 'boolean') return;
      if (this.gitDirPresent === present) return;
      this.gitDirPresent = present;
      this.renderHeader();
    }).catch(() => {
      if (this.rootPath !== root) return;
      this.gitDirPresent = null;
    });
  }

  private makeHeaderBtn(text: string, title: string, color = GIT_TOGGLE_DEFAULT): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.textContent = text; btn.title = title;
    setStyles(btn, {
      background: 'transparent', border: 'none', color,
      cursor: 'pointer', fontSize: '18px', fontWeight: '700',
      fontFamily: "'Segoe UI', 'Segoe UI Symbol', sans-serif",
      padding: '2px 4px', lineHeight: '1', flexShrink: '0',
    });
    return btn;
  }

  private renderContent(): void {
    clearChildren(this.contentEl);

    if (this._loading) {
      const loader = el('div');
      setStyles(loader, {
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        height: '100%', gap: '8px',
      });
      if (!document.getElementById('novi-dots-keyframes')) {
        const style = document.createElement('style');
        style.id = 'novi-dots-keyframes';
        style.textContent = [
          '@keyframes novi-dot-pulse {',
          '  0%, 100% { transform: scale(1); opacity: 0.4; }',
          '  20% { transform: scale(1.8); opacity: 1; }',
          '}',
        ].join('\n');
        document.head.appendChild(style);
      }
      for (let i = 0; i < 5; i++) {
        const dot = el('div');
        setStyles(dot, {
          width: '8px', height: '8px', borderRadius: '50%',
          backgroundColor: '#858585',
        });
        dot.style.animation = `novi-dot-pulse 2.5s ease-in-out ${i * 0.4}s infinite`;
        loader.appendChild(dot);
      }
      this.contentEl.appendChild(loader);
      return;
    }

    if (this.tree.length === 0 && !this.rootPath) {
      const empty = el('div');
      setStyles(empty, {
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: 'center', padding: '32px 16px', textAlign: 'center',
        color: '#858585', fontSize: '13px',
      });
      empty.appendChild(el('p', {}, 'Select a directory'));
      this.contentEl.appendChild(empty);
      return;
    }

    if (this.tree.length === 0 && this.rootPath) {
      const empty = el('div');
      setStyles(empty, {
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: 'center', padding: '32px 16px', textAlign: 'center',
        color: '#858585', fontSize: '13px',
      });
      empty.appendChild(el('p', {}, 'Directory is empty'));
      this.contentEl.appendChild(empty);
      return;
    }

    // Root-level new file/folder inputs
    if (this.newFileInput && this.newFileInput.parentPath === this.rootPath && !this.newFileInput.parentNode) {
      this.contentEl.appendChild(this.makeNewInput(0, (name) => this.handleNewFileSubmit(name), () => { this.newFileInput = null; this.render(); }));
    }
    if (this.newFolderInput && this.newFolderInput.parentPath === this.rootPath && !this.newFolderInput.parentNode) {
      this.contentEl.appendChild(this.makeNewInput(0, (name) => this.handleNewFolderSubmit(name), () => { this.newFolderInput = null; this.render(); }, '\ud83d\udcc1', 'folder-name'));
    }

    for (const node of this.tree) {
      this.renderNode(this.contentEl, node, 0);
    }
  }

  private renderNode(parent: HTMLElement, node: FileNode, level: number): void {
    const row = el('div');
    row.setAttribute('data-filetree-node', 'true');
    setStyles(row, {
      display: 'flex', alignItems: 'center', padding: '4px 8px',
      paddingLeft: `${level * 16 + 8}px`, cursor: 'pointer',
      fontSize: '13px', userSelect: 'none',
    });

    row.addEventListener('mouseenter', () => { row.style.backgroundColor = '#2a2d2e'; });
    row.addEventListener('mouseleave', () => { row.style.backgroundColor = 'transparent'; });

    row.addEventListener('click', (e) => {
      e.stopPropagation();
      if (node.isDirectory) {
        this.toggleDirectory(node);
      } else {
        this.config.onFileOpen?.(node.path);
      }
    });

    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      window.dispatchEvent(new CustomEvent('novi-close-context-menus', { detail: { source: 'FileTree' } }));
      this.showContextMenu(e.clientX, e.clientY, node);
    });

    const isExpanded = this.expandedDirs.has(node.path);

    if (node.isDirectory) {
      const arrow = el('span', {}, isExpanded ? '\u25bc' : '\u25b6');
      setStyles(arrow, { marginRight: '4px', fontSize: '10px', width: '12px' });
      row.appendChild(arrow);
    }

    const icon = el('span', {}, node.isDirectory ? (isExpanded ? '\ud83d\udcc2' : '\ud83d\udcc1') : getFileIcon(node.name));
    setStyles(icon, { marginRight: '6px', fontSize: '14px' });
    row.appendChild(icon);

    const name = el('span', {}, node.name);
    setStyles(name, { flex: '1', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' });
    const gitColor = this.getGitStatusColor(node);
    if (gitColor) name.style.color = gitColor;
    row.appendChild(name);
    const ignoreCase = /win/i.test(navigator.platform || '');
    if (claudeTreeMark(node.path, node.isDirectory, this.claudeChanged, !!gitColor, ignoreCase)) {
      const mark = el('span', { title: 'Changed by Claude' }, '\u25cf');
      mark.setAttribute('data-claude-change', 'true');
      setStyles(mark, { marginLeft: '6px', color: '#c586c0', fontSize: '10px', flexShrink: '0' });
      row.appendChild(mark);
    }

    parent.appendChild(row);

    // Render children if expanded
    if (node.isDirectory && isExpanded) {
      // New file/folder input inside expanded dir
      if (this.newFileInput && this.newFileInput.parentPath === node.path) {
        parent.appendChild(this.makeNewInput(level + 1, (n) => this.handleNewFileSubmit(n), () => { this.newFileInput = null; this.render(); }));
      }
      if (this.newFolderInput && this.newFolderInput.parentPath === node.path) {
        parent.appendChild(this.makeNewInput(level + 1, (n) => this.handleNewFolderSubmit(n), () => { this.newFolderInput = null; this.render(); }, '\ud83d\udcc1', 'folder-name'));
      }

      if (node.children) {
        for (const child of node.children) {
          this.renderNode(parent, child, level + 1);
        }
      }
    }
  }

  private makeNewInput(level: number, onSubmit: (name: string) => void, onCancel: () => void, iconText = '\ud83d\udcc4', placeholder = 'filename.txt'): HTMLElement {
    const row = el('div');
    setStyles(row, {
      display: 'flex', alignItems: 'center', padding: '4px 8px',
      paddingLeft: `${level * 16 + 8}px`, backgroundColor: '#2a2d2e',
      fontSize: '13px', userSelect: 'none',
    });

    const icon = el('span', {}, iconText);
    setStyles(icon, { marginRight: '6px', fontSize: '14px' });
    row.appendChild(icon);

    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = placeholder;
    setStyles(input, {
      flex: '1', backgroundColor: '#1e1e1e', border: '1px solid #007acc',
      outline: 'none', padding: '2px 4px', borderRadius: '2px',
      color: '#cccccc', fontFamily: 'inherit', fontSize: 'inherit',
      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); onSubmit(input.value); }
      else if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
    });
    input.addEventListener('blur', () => {
      if (input.value.trim()) onSubmit(input.value);
      else onCancel();
    });

    row.appendChild(input);

    // Focus after appending to DOM
    requestAnimationFrame(() => input.focus());

    return row;
  }

  private renderFooter(): void {
    const git = appState.gitStatus;
    if (git && git.isRepo) {
      this.footerEl.style.display = 'flex';
      clearChildren(this.footerEl);

      const gitIcon = el('span', {}, '\u2387');
      setStyles(gitIcon, { fontSize: '14px', opacity: '0.9', flexShrink: '0' });
      this.footerEl.appendChild(gitIcon);

      const branchLabel = git.branch || 'detached';
      const branch = el('span', { title: branchLabel }, branchLabel);
      setStyles(branch, {
        fontSize: '12px', color: '#cccccc', overflow: 'hidden',
        textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: '0', flex: '1',
      });
      this.footerEl.appendChild(branch);
    } else {
      this.footerEl.style.display = 'none';
    }
  }

  // --- Context Menu ---

  private showContextMenu(x: number, y: number, node: FileNode | null): void {
    this.hideContextMenu();

    const menu = el('div');
    setStyles(menu, {
      position: 'fixed', left: `${x}px`, top: `${y}px`,
      backgroundColor: '#2d2d30', border: '1px solid #3e3e42',
      borderRadius: '4px', padding: '4px 0', minWidth: '150px',
      boxShadow: '0 4px 8px rgba(0, 0, 0, 0.4)', zIndex: '1000',
    });
    menu.addEventListener('click', (e) => e.stopPropagation());

    const makeItem = (text: string, handler: () => void) => {
      const item = el('div', {}, text);
      setStyles(item, {
        padding: '8px 16px', cursor: 'pointer', fontSize: '13px', color: '#cccccc',
      });
      item.addEventListener('mouseenter', () => { item.style.backgroundColor = '#2a2d2e'; });
      item.addEventListener('mouseleave', () => { item.style.backgroundColor = 'transparent'; });
      item.addEventListener('click', handler);
      return item;
    };

    const makeDivider = () => {
      const div = el('div');
      setStyles(div, { height: '1px', backgroundColor: '#3e3e42', margin: '4px 0' });
      return div;
    };

    menu.appendChild(makeItem('\ud83d\udcc4 New File', () => { this.hideContextMenu(); this.createNewFile(node); }));
    menu.appendChild(makeItem('\ud83d\udcc1 New Folder', () => { this.hideContextMenu(); this.createNewFolder(node); }));
    menu.appendChild(makeItem('\ud83d\udcbb New Terminal', () => { this.hideContextMenu(); this.config.onNewTerminal?.(); }));

    if (node) {
      menu.appendChild(makeDivider());
      if (!node.isDirectory && isImageFile(node.name)) {
        menu.appendChild(makeItem('\ud83d\uddbc\ufe0f Edit Image', () => { this.hideContextMenu(); this.config.onFileOpen?.(node.path); }));
      }
      menu.appendChild(makeItem('\u270f\ufe0f Rename', () => { this.hideContextMenu(); this.renameNode(node); }));
      menu.appendChild(makeItem('\ud83d\uddd1\ufe0f Delete', () => { this.hideContextMenu(); this.deleteNode(node); }));
    }

    menu.appendChild(makeDivider());
    menu.appendChild(makeItem('\ud83d\udeaa Quit', () => { this.hideContextMenu(); window.api?.quit?.(); }));

    document.body.appendChild(menu);
    this.contextMenuEl = menu;
  }

  private hideContextMenu(): void {
    if (this.contextMenuEl) { this.contextMenuEl.remove(); this.contextMenuEl = null; }
  }

  // --- File Operations ---

  private createNewFile(parentNode: FileNode | null): void {
    let parentPath: string | null;
    let effectiveParentNode: FileNode | null = null;

    if (!parentNode) {
      parentPath = this.rootPath;
    } else if (parentNode.isDirectory) {
      parentPath = parentNode.path;
      effectiveParentNode = parentNode;
    } else {
      const lastSlash = Math.max(parentNode.path.lastIndexOf('/'), parentNode.path.lastIndexOf('\\'));
      parentPath = parentNode.path.substring(0, lastSlash);
    }

    if (!parentPath) return;

    this.newFileInput = { parentPath, parentNode: effectiveParentNode };

    if (effectiveParentNode?.isDirectory) {
      this.expandedDirs.add(parentPath);
    }
    this.render();
  }

  private async handleNewFileSubmit(fileName: string): Promise<void> {
    if (!this.newFileInput || !window.api?.createFile) return;
    if (!fileName.trim()) { this.newFileInput = null; this.render(); return; }

    try {
      const sep = this.newFileInput.parentPath.includes('\\') ? '\\' : '/';
      const pp = this.newFileInput.parentPath;
      const filePath = `${pp}${pp.endsWith('/') || pp.endsWith('\\') ? '' : sep}${fileName}`;
      await window.api.createFile(filePath);
      await this.loadDirectory(this.newFileInput.parentPath, this.newFileInput.parentNode ? this.newFileInput.parentPath : undefined);
      this.config.onFileOpen?.(filePath);
      this.newFileInput = null;
      this.render();
    } catch (err) {
      console.error('[FileTree] Failed to create file:', err);
      this.newFileInput = null;
      this.render();
    }
  }

  private createNewFolder(parentNode: FileNode | null): void {
    let parentPath: string | null;
    let effectiveParentNode: FileNode | null = null;

    if (!parentNode) {
      parentPath = this.rootPath;
    } else if (parentNode.isDirectory) {
      parentPath = parentNode.path;
      effectiveParentNode = parentNode;
    } else {
      const lastSlash = Math.max(parentNode.path.lastIndexOf('/'), parentNode.path.lastIndexOf('\\'));
      parentPath = parentNode.path.substring(0, lastSlash);
    }

    if (!parentPath) return;

    this.newFolderInput = { parentPath, parentNode: effectiveParentNode };

    if (effectiveParentNode?.isDirectory) {
      this.expandedDirs.add(parentPath);
    }
    this.render();
  }

  private async handleNewFolderSubmit(folderName: string): Promise<void> {
    if (!this.newFolderInput || !window.api?.createDirectory) return;
    if (!folderName.trim()) { this.newFolderInput = null; this.render(); return; }

    try {
      const sep = this.newFolderInput.parentPath.includes('\\') ? '\\' : '/';
      const pp = this.newFolderInput.parentPath;
      const folderPath = `${pp}${pp.endsWith('/') || pp.endsWith('\\') ? '' : sep}${folderName}`;
      await window.api.createDirectory(folderPath);
      await this.loadDirectory(this.newFolderInput.parentPath, this.newFolderInput.parentNode ? this.newFolderInput.parentPath : undefined);

      if (!this.expandedDirs.has(this.newFolderInput.parentPath)) {
        this.expandedDirs.add(this.newFolderInput.parentPath);
      }
      this.newFolderInput = null;
      this.render();
    } catch (err) {
      console.error('[FileTree] Failed to create folder:', err);
      this.newFolderInput = null;
      this.render();
    }
  }

  private async renameNode(node: FileNode): Promise<void> {
    if (!window.api?.renameFile) return;

    const newName = prompt('Enter new name:', node.name);
    if (!newName || newName === node.name) return;

    try {
      const lastSlash = Math.max(node.path.lastIndexOf('/'), node.path.lastIndexOf('\\'));
      const parentPath = node.path.substring(0, lastSlash);
      const sep = node.path.includes('\\') ? '\\' : '/';
      const newPath = `${parentPath}${sep}${newName}`;
      await window.api.renameFile(node.path, newPath);

      if (parentPath === this.rootPath || !parentPath) {
        if (this.rootPath) await this.loadDirectory(this.rootPath, undefined);
      } else {
        await this.loadDirectory(parentPath, parentPath);
      }
    } catch (err) {
      console.error('[FileTree] Failed to rename:', err);
    }
  }

  private async deleteNode(node: FileNode): Promise<void> {
    if (!window.api?.deleteFile) return;

    const msg = node.isDirectory
      ? `Delete folder "${node.name}" and all its contents?`
      : `Delete file "${node.name}"?`;
    if (!confirm(msg)) return;

    try {
      await window.api.deleteFile(node.path, node.isDirectory);
      const lastSlash = Math.max(node.path.lastIndexOf('/'), node.path.lastIndexOf('\\'));
      const parentPath = node.path.substring(0, lastSlash);

      if (parentPath === this.rootPath || !parentPath) {
        if (this.rootPath) await this.loadDirectory(this.rootPath, undefined);
      } else {
        await this.loadDirectory(parentPath, parentPath);
      }
    } catch (err) {
      console.error('[FileTree] Failed to delete:', err);
    }
  }

  // --- Helpers ---

  private getDirName(path: string | null): string {
    if (!path) return 'FILES';
    const parts = path.replace(/\\/g, '/').split('/');
    return parts[parts.length - 1] || 'FILES';
  }

  // --- Cleanup ---

  private stopFileWatcher(): void {
    if (this.config.driveFileWatcher && window.api?.fileTreeStopWatching) {
      window.api.fileTreeStopWatching();
    }
    if (window.api?.fileTreeRemoveChangeListener) {
      window.api.fileTreeRemoveChangeListener();
    }
  }

  protected onDestroy(): void {
    this.hideContextMenu();
    this.stopFileWatcher();
  }
}
