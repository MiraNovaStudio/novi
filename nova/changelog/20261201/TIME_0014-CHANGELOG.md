# Changelog — 2026-12-01 00:14

**Task:** Ad hoc — restore the heavy-plus dingbat on the Git toggle  
**Commit:** TBD

## Summary

The file-tree Git button is `✚` (U+271A) again. The ASCII `+` was only a packaging experiment; the missing icon was Git support off in the installed settings file, not a missing glyph.

## Files changed

| File | Change |
|------|--------|
| `src/renderer/components/FileTree.ts` | Git toggle label is `\u271a` |
| `src/tests/core-0.9/file-tree-git-toggle.test.ts` | Asserts that dingbat |

## Tests

`npm test -- --no-coverage` — 95 suites, 1164 tests, all passed.

## Commit

TBD
