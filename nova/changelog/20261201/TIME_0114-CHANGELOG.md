# Changelog — 2026-12-01 01:14

**Task:** Ad hoc — File opened from a terminal tree keeps that tree  
**Commit:** TBD

## Summary

Opening a file switched to the editor before the terminal's file-tree root was recorded. The editor then fell through to the home tree. The root is captured first and bound to that editor tab, including a file that was already open.

## Files changed

| File | Change |
|------|--------|
| `src/renderer/components/App.ts` | Bind the on-screen tree before the editor tab activates |
| `src/renderer/components/file-tree-root.ts` | Note that the root must be the one shown before the switch |
| `src/tests/core-0.9/file-tree-root.test.ts` | File opened from a terminal tree stays off the home tree |

## Tests

`npm test` — 95 suites, 1175 tests, all passed.

## Commit

TBD
