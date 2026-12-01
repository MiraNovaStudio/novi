# Changelog — 2026-11-30 23:50

**Task:** Ad hoc — NSIS installer as the Windows pack target; fix progress bar  
**Commit:** TBD

## Summary

`npm run pack:win` built a portable EXE, so the “installer” people actually ran was not NSIS. The NSIS wizard’s progress bar also jumped because the app archive used `compression: "store"` (7-Zip extract has no ratio) and NSIS’s default segmented bar.

`pack:win` now builds the assisted NSIS installer. The archive uses normal compression, and `installer.nsh` requests a smooth MUI progress bar plus details while PATH is registered.

## Files changed

| File | Change |
|------|--------|
| `package.json` | Default Windows target is `nsis`; `compression: "normal"`; per-user unicode NSIS; `pack:win` / `pack:win:installer` both `--win nsis`; `pack:win:portable` for the portable EXE |
| `scripts/packaging/installer.nsh` | `customHeader` smooth instfiles/uninstall progress; `DetailPrint` + `ExecToLog` while updating PATH |
| `README.md` | Packaging commands match the new scripts |
| `src/tests/core-0.1.0/packaging.test.ts` | Expect NSIS as the Windows target and `pack:win` |
| `src/tests/core-0.7.0/installer.test.ts` | per-user unicode NSIS, include script, smooth bar, portable script |
| `src/tests/core-0.9/nsis-progress.test.ts` | Compression, default target, smooth bar, PATH details |

## Rationale

NSIS is the proper Windows installer (shortcuts, PATH, uninstall). Uncompressed 7-Zip extract makes the progress bar sit then jump; a smooth MUI bar plus lzma compression reports copy progress continuously.

## Tests

`npm test -- --no-coverage` — 94 suites, 1145 tests, all passed.

## Commit

TBD
