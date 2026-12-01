# Changelog — 2026-12-01 00:12

**Task:** Ad hoc — keep settings across reinstall; share prefs with npm start  
**Commit:** TBD

## Summary

The installed exe and `npm start` were not using the same settings file. `electron dist/main/main.js` writes `%APPDATA%/Electron/settings.json` (Git support on). The installed app reads `%APPDATA%/Novi/settings.json` (Git support had been off). Reinstall already leaves AppData alone; it looked like settings were forgotten because the two launches never shared a folder.

Both now pin userData to `%APPDATA%/Novi`. First launch copies unpackaged Electron settings into that folder. NSIS is explicit: do not delete AppData on uninstall. The live Novi `settings.json` was updated so Built-in Git Support is on.

## Files changed

| File | Change |
|------|--------|
| `src/main/user-data.ts` | Pin userData to AppData/Novi; one-time merge from Electron |
| `src/main/main.ts` | Call `pinNoviUserData()` before any settings read |
| `package.json` | `nsis.deleteAppDataOnUninstall: false` |
| `scripts/packaging/installer.nsh` | Uninstall must not remove AppData |
| `src/tests/core-0.9/user-data.test.ts` | Path, merge, one-time migrate |
| `src/tests/core-0.7.0/installer.test.ts` | AppData kept on uninstall |
| `src/tests/setup.ts` | Mock `app.setPath` / `appData` |

## Rationale

Settings belong in AppData, not next to NoviEditor.exe. Reinstall replaces the program files only. npm start and the Start Menu shortcut must read that same AppData folder.

## Tests

`npm test -- --no-coverage` — 95 suites, 1164 tests, all passed.

## Commit

TBD
