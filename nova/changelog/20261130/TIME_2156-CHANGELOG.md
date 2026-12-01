# Changelog — 2026-11-30 21:56

**Task:** Ad hoc — hide bare `origin` from the Git panel branch picker  
**Commit:** TBD

## Summary

`origin` is a remote name, not a branch, so it is no longer listed. `origin/dev-core` and other `origin/<branch>` refs stay in the remote list.

## Files changed

| File | Change |
|------|--------|
| `src/main/services/git-cli.ts` | `parseGitRemoteBranchList` drops names that are not `remote/branch` |
| `src/renderer/components/GitPanel.ts` | Restores current-branch remotes; still hides entries with no `/` |
| `src/tests/core-0.9/git-cli-branches.test.ts` | Asserts bare `origin` is omitted |
| `src/tests/core-0.9/git-panel-branch-picker.test.ts` | Asserts `origin/dev-core`-style refs stay and `origin` does not |

## Rationale

Selecting `origin` cannot check out a branch. The earlier hide of `origin/<current>` was the wrong cut.

## Tests

`npm test -- --no-coverage` — 91 suites, 1116 tests, all passed.

## Commit

TBD
