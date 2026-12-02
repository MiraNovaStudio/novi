/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import {
  shouldCreateStartupTerminal,
  shouldRestoreAiPanel,
  shouldShowHomeOnRestore,
} from '../../renderer/components/workspace-restore';

describe('shouldCreateStartupTerminal', () => {
  it('opens a terminal when Restore Previous Session is off or --clean is set', () => {
    expect(shouldCreateStartupTerminal(true, { openTerminals: [] })).toBe(true);
    expect(shouldCreateStartupTerminal(true, null)).toBe(true);
  });

  it('opens a terminal on a first launch with no workspace file', () => {
    expect(shouldCreateStartupTerminal(false, null)).toBe(true);
  });

  it('does not spawn a terminal when a saved session exists even if it had no tabs', () => {
    expect(shouldCreateStartupTerminal(false, { openTerminals: [] })).toBe(false);
    expect(shouldCreateStartupTerminal(false, {
      openTerminals: [{ id: 'terminal-1' }],
    })).toBe(false);
  });
});

describe('shouldShowHomeOnRestore', () => {
  it('is true when the saved session had no tabs', () => {
    expect(shouldShowHomeOnRestore({
      openTerminals: [],
      openFiles: [],
      openImages: [],
    })).toBe(true);
    expect(shouldShowHomeOnRestore({ openTerminals: [] })).toBe(true);
  });

  it('is false when any tab type was saved', () => {
    expect(shouldShowHomeOnRestore({
      openTerminals: [{ id: 't1' }],
    })).toBe(false);
    expect(shouldShowHomeOnRestore({
      openFiles: [{ filePath: '/a.ts' }],
    })).toBe(false);
    expect(shouldShowHomeOnRestore({
      openImages: [{ filePath: '/a.png' }],
    })).toBe(false);
  });

  it('is false when there is no workspace to restore', () => {
    expect(shouldShowHomeOnRestore(null)).toBe(false);
  });
});

describe('shouldRestoreAiPanel', () => {
  it('reopens the panel only when the session left it open and Claude is enabled', () => {
    expect(shouldRestoreAiPanel(true, true)).toBe(true);
    expect(shouldRestoreAiPanel(true, false)).toBe(false);
    expect(shouldRestoreAiPanel(false, true)).toBe(false);
    expect(shouldRestoreAiPanel(undefined, true)).toBe(false);
  });
});
