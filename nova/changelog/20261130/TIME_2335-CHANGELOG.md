# Changelog — 2026-11-30 23:35

**Task:** Ad hoc — keep the file-tree Git + visible across `cd`  
**Commit:** TBD

## Summary

The file-tree + (Toggle Git View) stayed hidden after leaving a non-repo folder, even after `cd` into a repository like `miranova.studio`. It now stays visible unless git status has confirmed the folder is not a repo.

## Files changed

| File | Change |
|------|--------|
| `src/renderer/components/FileTree.ts` | Show + when `gitStatus` is null (loading); hide only for `isRepo === false`; header title ellipsizes so the button cannot be clipped |
| `src/renderer/components/App.ts` | Store `isRepo: false` instead of converting it to `null` |
| `src/tests/core-0.9/file-tree-git-toggle.test.ts` | Covers loading / repo / not-a-repo visibility |

## Rationale

`cd` cleared `appState.gitStatus` to `null`, and the + was gated on `gitStatus?.isRepo`. Null and "not a repo" looked the same, so the button never came back.

## Tests

`npm test -- --no-coverage` — 92 suites, 1129 tests, all passed.

## Commit

TBD
