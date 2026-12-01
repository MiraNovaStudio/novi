# Changelog — 2026-12-01 00:20

**Task:** Ad hoc — Git panel scrollbar matches the rest of the app  
**Commit:** TBD

## Summary

The Git file list used the OS default scrollbar (arrows, opaque track). It now uses the same overlay bar as the file tree: 14px, rounded thumb, transparent track.

## Files changed

| File | Change |
|------|--------|
| `src/renderer/index.html` | `.git-panel-scroll` shares the file-tree scrollbar rules |
| `src/renderer/components/GitPanel.ts` | File list and branch picker use `git-panel-scroll` |
| `src/tests/core-0.9/git-panel-style.test.ts` | Asserts that class and CSS |

## Tests

`npm test -- --no-coverage` — 95 suites, 1165 tests, all passed.

## Commit

TBD
