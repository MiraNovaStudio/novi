/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

/**
 * `clear` must blank the visible screen without wiping xterm scrollback.
 * The shell's terminfo E3=\E[3J is CSI J param 3 ("Erase Saved Lines").
 */

import { shouldPreserveScrollbackOnErase } from '../../renderer/components/Terminal';

describe('shouldPreserveScrollbackOnErase', () => {
  it('swallows CSI 3 J so scrollback is kept', () => {
    expect(shouldPreserveScrollbackOnErase([3])).toBe(true);
  });

  it('lets CSI 2 J erase the visible screen', () => {
    expect(shouldPreserveScrollbackOnErase([2])).toBe(false);
  });

  it('lets CSI J / CSI 0 J / CSI 1 J through', () => {
    expect(shouldPreserveScrollbackOnErase([])).toBe(false);
    expect(shouldPreserveScrollbackOnErase([0])).toBe(false);
    expect(shouldPreserveScrollbackOnErase([1])).toBe(false);
  });

  it('reads the first value when xterm passes a subparam array', () => {
    expect(shouldPreserveScrollbackOnErase([[3]])).toBe(true);
    expect(shouldPreserveScrollbackOnErase([[2]])).toBe(false);
  });
});
