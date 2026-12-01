# Changelog — 2026-11-30 21:45

**Task:** Ad hoc — Git panel spinner below buttons, stable button size  
**Commit:** TBD

## Summary

Push, Pull, and Commit keep a fixed label so the buttons never grow or shrink while a git operation is running. The spinner is back under the buttons, not inside them.

## Files changed

| File | Change |
|------|--------|
| `src/renderer/components/GitPanel.ts` | Buttons always say Commit / ↑ Push / ↓ Pull; spinner + Pushing…/Pulling… in the status area |
| `src/tests/core-0.9/git-panel-spinner.test.ts` | Spinner is below the buttons; Push/Pull text is unchanged |

## Rationale

Changing the button label (Pushing…) resized the controls. A status-area spinner leaves the row layout alone.

## Tests

`npm test -- --no-coverage` — 91 suites, 1113 tests, all passed.

## Commit

TBD
