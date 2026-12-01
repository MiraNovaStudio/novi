# Changelog — 2026-11-30 21:28

**Task:** Ad hoc — spinner on Git panel push and pull  
**Commit:** TBD

## Summary

Push and Pull now show a spinning indicator on the button and a Pushing… / Pulling… line under the actions until the operation finishes. The previous `...` label is gone.

## Files changed

| File | Change |
|------|--------|
| `src/renderer/components/GitPanel.ts` | Spinner on busy Push/Pull buttons and in the status area |
| `src/tests/core-0.9/git-panel-spinner.test.ts` | Spinner visible during in-flight push/pull, gone after |

## Rationale

Push and pull can wait on SSH or the network with no other progress cue besides `...`.

## Tests

`npm test -- --no-coverage` — 91 suites, 1107 tests, all passed.

## Commit

TBD
