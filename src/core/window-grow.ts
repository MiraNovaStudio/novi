/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

/**
 * Grow a window to the right so a new side panel does not cover the editor.
 * A fullscreen or maximized window is left alone.
 */

export interface WindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function growWindowRight(
  bounds: WindowRect,
  growBy: number,
  workArea: WindowRect,
  blocked: boolean,
): { bounds: WindowRect; grown: number } {
  if (blocked || growBy <= 0) return { bounds, grown: 0 };
  const room = workArea.x + workArea.width - (bounds.x + bounds.width);
  const grown = Math.min(growBy, Math.max(0, room));
  if (grown <= 0) return { bounds, grown: 0 };
  return { bounds: { ...bounds, width: bounds.width + grown }, grown };
}

export function shrinkWindowRight(bounds: WindowRect, shrinkBy: number, minWidth: number): WindowRect {
  const width = Math.max(minWidth, bounds.width - Math.max(0, shrinkBy));
  return { ...bounds, width };
}
