# Changelog — 2026-11-30 23:52

**Task:** Ad hoc — `buildit.sh installer` uses the NSIS pack path  
**Commit:** TBD

## Summary

`./buildit.sh installer` already called `--win nsis`, but `./buildit.sh win` still built the portable EXE and neither Windows target passed `--publish never`. That made the script easy to run against the old portable path and out of sync with `npm run pack:win`.

`win` and `installer` now both run `electron-builder --win nsis --publish never`, so they pick up the NSIS config (smooth progress bar, normal compression, `installer.nsh`). Portable is `./buildit.sh portable`.

## Files changed

| File | Change |
|------|--------|
| `buildit.sh` | `win` and `installer` share `pack_win_nsis`; add `portable`; `--publish never` |
| `README.md` | Document `./buildit.sh installer` / `portable` |
| `src/tests/core-0.9/nsis-progress.test.ts` | Assert `buildit.sh` NSIS vs portable targets |

## Rationale

electron-builder reads `package.json` `build.nsis` / `win.compression` only when invoked with `--win nsis`. The script has to call that target, not portable.

## Tests

`npm test -- --no-coverage` — 94 suites, 1150 tests, all passed.

## Commit

TBD
