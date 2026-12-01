# Changelog — 2026-11-30 23:43

**Task:** Ad hoc — Git + icon in the installed Windows exe  
**Commit:** TBD

## Summary

The packaged app often never found a real `git.exe` (WindowsApps stub on PATH, Git Bash path unused) and could not start the status worker from `app.asar`. Git status then stayed empty, so the file-tree + never appeared. `npm start` had a full shell PATH, so it worked.

## Files changed

| File | Change |
|------|--------|
| `src/main/services/git-ssh.ts` | Skip WindowsApps git stubs; find git next to Git Bash |
| `src/main/services/git-service.ts` | Use that lookup; load the worker from `app.asar.unpacked`; if the worker cannot start, still treat the folder as a repo |
| `package.json` | Unpack `git-status-worker.js` from asar |
| `src/tests/core-0.9/git-ssh.test.ts` | WindowsApps skip and Git-Bash-neighbor tests |
| `src/tests/core-0.9/git-status-worker-path.test.ts` | asar → asar.unpacked path |

## Rationale

Start Menu / installer launches do not inherit the same PATH as `npm start`.

## Tests

`npm test -- --no-coverage` — 93 suites, 1133 tests, all passed.

## Commit

TBD
