# Changelog — 2026-11-30 22:17

**Task:** Ad hoc — remove Help → Documentation  
**Commit:** TBD

## Summary

Documentation is gone from the custom title-bar Help menu and the native Electron Help menu. The `miranova.studio/projects/novi.html` link did not work.

## Files changed

| File | Change |
|------|--------|
| `src/renderer/components/TitleBar.ts` | Removed the Documentation item |
| `src/main/menu.ts` | Removed the Documentation item and command |
| `src/renderer/components/App.ts` | Removed the `documentation` handler |
| `src/main/main.ts` | Comment no longer names Help → Documentation |
| `src/tests/core-0.9/titlebar-help-menu.test.ts` | Asserts Documentation is absent; About Novi remains |

## Rationale

The docs URL is dead, same class of problem as Report Issue.

## Tests

`npm test -- --no-coverage` — 92 suites, 1123 tests, all passed.

## Commit

TBD
