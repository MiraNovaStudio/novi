# Changelog — 2026-11-30 22:00

**Task:** Ad hoc — Git panel action buttons fit the default sidebar  
**Commit:** TBD

## Summary

Commit, Push, and Pull share the row equally (`flex: 1 1 0`) so they stay inside the default 250px sidebar and grow together if the panel is widened. Push and Pull remain the same size as each other.

## Files changed

| File | Change |
|------|--------|
| `src/renderer/components/GitPanel.ts` | Dropped the 84px lock; all three action buttons share the row |
| `src/tests/core-0.9/git-panel-style.test.ts` | Asserts matching flex/min-width instead of a fixed 84px width |

## Rationale

Fixed 84px Push/Pull plus Commit overflowed the padded 250px panel.

## Tests

`npm test -- --no-coverage` — 91 suites, 1116 tests, all passed.

## Commit

TBD
