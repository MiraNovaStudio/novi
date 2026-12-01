/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

export type FileTreeTabType = 'file' | 'image' | 'terminal' | 'settings' | null;

export interface FileTreeRootInput {
  singleFileTree: boolean;
  homeRoot: string | null;
  activeType: FileTreeTabType;
  terminalRoot?: string | null;
  /** Tree inherited when the file was opened from a terminal's file tree. */
  fileTabRoot?: string | null;
}

export interface FileTreeRootResult {
  root: string | null;
  isHomeTree: boolean;
}

function nonempty(path: string | null | undefined): string | null {
  return path ? path : null;
}

/** Chosen home-tree folder, or the OS user home when none has been picked. */
export function resolveHomeFileTreeRoot(selectedRoot: string | null, userHome: string | null): string | null {
  return nonempty(selectedRoot) ?? nonempty(userHome);
}

/**
 * Home tree: welcome / no tabs, new or opened editor files, and when
 * Terminal follows tree is off (one shared file tree).
 * When Terminal follows tree is on, terminal tabs follow the shell cwd.
 * A file opened from that tree keeps the same root. The caller must pass
 * the root that was on screen before the editor tab became active.
 */
export function resolveFileTreeDisplayRoot(input: FileTreeRootInput): FileTreeRootResult {
  const home = nonempty(input.homeRoot);
  if (input.singleFileTree) return { root: home, isHomeTree: true };
  if (input.activeType === 'terminal') {
    return { root: nonempty(input.terminalRoot), isHomeTree: false };
  }
  if (input.activeType === 'file' || input.activeType === 'image') {
    const inherited = nonempty(input.fileTabRoot);
    if (inherited && inherited !== home) {
      return { root: inherited, isHomeTree: false };
    }
    return { root: home, isHomeTree: true };
  }
  return { root: home, isHomeTree: true };
}
