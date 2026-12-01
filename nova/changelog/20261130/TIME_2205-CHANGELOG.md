# Changelog — 2026-11-30 22:05

**Task:** Ad hoc — restore the home screen when the last session had no tabs  
**Commit:** TBD

## Summary

Closing Novi on the empty home screen no longer opens a terminal on the next launch. A saved session with no tabs comes back to the home screen. A first launch, `--clean`, or Restore Previous Session off still starts a terminal.

## Files changed

| File | Change |
|------|--------|
| `src/renderer/components/workspace-restore.ts` | New: decide startup terminal vs home from the saved session |
| `src/renderer/components/App.ts` | Skip `createInitialTerminal()` when restoring an empty session; save immediately when the last tab closes |
| `src/tests/core-0.9/workspace-restore.test.ts` | Covers empty-session home vs first-launch terminal |

## Rationale

Restore treated "no saved terminals" as "create one", which overwrote the home screen.

## Tests

`npm test -- --no-coverage` — 92 suites, 1122 tests, all passed.

## Commit

TBD
