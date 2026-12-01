# Changelog — 2026-11-30 22:12

**Task:** Ad hoc — Git panel action buttons never clip their labels  
**Commit:** TBD

## Summary

Commit, Push, and Pull keep a 72px minimum width, do not shrink below that, and no longer clip the label. They still grow evenly when the panel is wider.

## Files changed

| File | Change |
|------|--------|
| `src/renderer/components/GitPanel.ts` | `flex: 1 0 72px`, `min-width: 72px`, overflow visible, nowrap |
| `src/tests/core-0.9/git-panel-style.test.ts` | Asserts the min width and full Commit / Push / Pull text |

## Rationale

Equal flex with `min-width: 0` and `overflow: hidden` cut the labels to "Comm" / "Pus" / "Pul" in a narrow sidebar.

## Tests

`npm test -- --no-coverage` — 92 suites, 1122 tests, all passed.

## Commit

TBD
