# Changelog — 2026-11-30 21:37

**Task:** Ad hoc — one spinner for Git push/pull  
**Commit:** TBD

## Summary

Removed the duplicate Pushing… / Pulling… spinner under the action buttons. The spinner stays on the Push or Pull button only.

## Files changed

| File | Change |
|------|--------|
| `src/renderer/components/GitPanel.ts` | Dropped the status-area spinner row |
| `src/tests/core-0.9/git-panel-spinner.test.ts` | Asserts a single spinner |

## Rationale

Two identical spinners made the busy state noisy.

## Tests

`npm test -- --no-coverage` — 91 suites, 1113 tests, all passed.

## Commit

TBD
