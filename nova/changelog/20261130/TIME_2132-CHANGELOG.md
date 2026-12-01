# Changelog — 2026-11-30 21:32

**Task:** Ad hoc — remote branches in the Git panel picker  
**Commit:** TBD

## Summary

The Git panel branch picker now lists remote-tracking branches (`origin/…`). Selecting a remote with no local counterpart creates a tracking branch and switches to it. If a local branch already has that short name, selecting the remote checks out the local branch (Git cannot have two branches named `main`). Remotes that already exist locally show a **local** badge.

## Files changed

| File | Change |
|------|--------|
| `src/main/services/git-cli.ts` | Remote branch list parse; `parseRemoteTrackingRef` |
| `src/main/services/git-service.ts` | `listBranches` remotes; checkout creates track or switches local |
| `src/main/main.ts` | Empty list includes `remotes` |
| `src/types/global.d.ts` | `GitBranchList.remotes` |
| `src/renderer/components/GitPanel.ts` | Remote branches section and local badge |
| `src/tests/core-0.9/git-cli-branches.test.ts` | Remote parse tests |
| `src/tests/core-0.9/git-service-branches.test.ts` | Track vs local checkout |
| `src/tests/core-0.9/git-panel-branch-picker.test.ts` | Remote list and select |

## Rationale

Need to switch onto branches that only exist on the remote without leaving a named local branch when the short name is already taken.

## Tests

`npm test -- --no-coverage` — 91 suites, 1113 tests, all passed.

## Commit

TBD
