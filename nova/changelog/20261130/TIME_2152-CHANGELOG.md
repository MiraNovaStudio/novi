# Changelog — 2026-11-30 21:52

**Task:** Ad hoc — hide current remote from Git panel branch picker  
**Commit:** TBD

## Summary

The remote that matches the checked-out local branch (e.g. `origin/dev-core` while on `dev-core`) is no longer listed. Selecting it could not switch anywhere.

## Files changed

| File | Change |
|------|--------|
| `src/renderer/components/GitPanel.ts` | Filter remotes whose short name equals the current branch |
| `src/tests/core-0.9/git-panel-branch-picker.test.ts` | Asserts `origin/<current>` is omitted; other remotes still listed |

## Rationale

Checkout of that remote is a no-op (already on the local branch), so showing it with a checkmark was misleading.

## Tests

`npm test -- --no-coverage` — 91 suites, 1114 tests, all passed.

## Commit

TBD
