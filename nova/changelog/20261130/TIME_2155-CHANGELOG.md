# Changelog — 2026-11-30 21:55

**Task:** Ad hoc — Git panel staged/unstaged file colors  
**Commit:** TBD

## Summary

Staged files use the same dark green as the file-tree + icon when everything is staged (`#237a46`). Unstaged files use a muted dark red (`#8a3d3d`).

## Files changed

| File | Change |
|------|--------|
| `src/renderer/components/GitPanel.ts` | Section headers, status letters, and paths use staged/unstaged accent colors |
| `src/tests/core-0.9/git-panel-style.test.ts` | Asserts staged green and unstaged dark red |

## Rationale

The file list was the same gray as the rest of the panel, so staged vs unstaged was easy to miss.

## Tests

Covered by the following `npm test` run with TIME_2156.

## Commit

TBD
