/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

/** Tab lists that workspace restore actually replays. */
export interface RestoredWorkspaceTabs {
  openTerminals?: unknown[];
  openFiles?: unknown[];
  openImages?: unknown[];
}

/**
 * Fresh start (no saved session, Restore Previous Session off, or --clean)
 * still opens a terminal. A saved session that had no tabs must stay on the
 * home screen — not spawn a new terminal.
 */
export function shouldCreateStartupTerminal(
  skipRestore: boolean,
  workspace: RestoredWorkspaceTabs | null,
): boolean {
  if (skipRestore) return true;
  return workspace == null;
}

export function shouldShowHomeOnRestore(workspace: RestoredWorkspaceTabs | null): boolean {
  if (!workspace) return false;
  return !(workspace.openTerminals?.length)
    && !(workspace.openFiles?.length)
    && !(workspace.openImages?.length);
}

/** The AI panel comes back only when it was open and Claude is still enabled. */
export function shouldRestoreAiPanel(showAiPanel: boolean | undefined, claudeEnabled: boolean): boolean {
  return showAiPanel === true && claudeEnabled;
}
