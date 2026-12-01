# Changelog — 2026-12-01 00:24

**Task:** Ad hoc — Git panel status keeps updating while an SSH passphrase prompt is open  
**Commit:** TBD

## Summary

A passphrase prompt skipped the Git panel redraw, so `git status` results never painted. The prompt is now a persistent field (same idea as the commit box), the file list still refreshes from `git.exe`, and background fetch does not start another SSH prompt until the current one is done.

## Files changed

| File | Change |
|------|--------|
| `src/renderer/components/GitPanel.ts` | Always paint status; persist passphrase input; skip remote fetch while credentials or push/pull are in progress |
| `src/main/services/git-service.ts` | Look for `git.exe` next to Git Bash when PATH/settings do not list it |
| `src/tests/core-0.9/git-panel-passphrase.test.ts` | File list updates during the prompt; fetch is not stacked on top of it |
| `src/tests/core-0.9/git-service-branches.test.ts` | `getStatus` uses porcelain from `git.exe` |

## Tests

`npm test` — 95 suites, 1168 tests, all passed.

## Commit

TBD
