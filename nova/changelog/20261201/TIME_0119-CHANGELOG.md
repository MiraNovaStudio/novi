# Changelog — 2026-12-01 01:19

**Task:** Ad hoc — Add all for unstaged Git changes  
**Commit:** TBD

## Summary

When the Git panel has unstaged files (the red CHANGES list), an Add all button sits on that section header and stages every unstaged path. It is hidden when everything is already staged.

## Files changed

| File | Change |
|------|--------|
| `src/renderer/components/GitPanel.ts` | Add all on the CHANGES header |
| `src/tests/core-0.9/git-panel-style.test.ts` | Button shows, stages only unstaged files, hides when none |

## Tests

`npm test` — 95 suites, 1177 tests, all passed.

## Commit

TBD
