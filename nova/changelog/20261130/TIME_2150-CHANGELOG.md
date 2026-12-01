# Changelog — 2026-11-30 21:50

**Task:** Ad hoc — equal Git panel Push and Pull button size  
**Commit:** TBD

## Summary

Push and Pull are locked to the same 84px width so the labels no longer make one button wider than the other.

## Files changed

| File | Change |
|------|--------|
| `src/renderer/components/GitPanel.ts` | Shared width, min-width, padding, and nowrap on Push and Pull |
| `src/tests/core-0.9/git-panel-style.test.ts` | Asserts both buttons share the same size styles |

## Rationale

"Push" is slightly wider than "Pull" in the UI font, so the buttons did not match.

## Tests

`npm test -- --no-coverage` — 91 suites, 1114 tests, all passed.

## Commit

TBD
