# Changelog — 2026-12-01 00:01

**Task:** Ad hoc — Git + icon missing in the installed Windows exe  
**Commit:** TBD

## Summary

The + next to the file tree is not an image asset. It was a Unicode glyph that FileTree hid when `gitGetStatus` returned `isRepo: false`. In the installed app that scan used a path/git lookup that could false-negative, so the button never rendered. electron-builder was also writing the installer into `dist/`, the same folder as the compiled app, which can pack a stale renderer.

The + now stays visible when `.git` exists (cheap IPC probe, independent of a full status scan). Git IPC normalizes Git Bash paths. `git-bash.exe` finds `Git\cmd\git.exe`. Installer output goes to `release/`.

## Files changed

| File | Change |
|------|--------|
| `src/renderer/components/FileTree.ts` | Probe `.git` via `gitIsRepository`; ASCII `+`; do not hide when that probe is true |
| `src/renderer/components/App.ts` | Do not force `isRepo: false` when status has not run |
| `src/main/services/git-service.ts` | `normalizeGitCwd`; `getStatus` uses it |
| `src/main/main.ts` | Normalize every git IPC cwd; `git-is-repository` |
| `src/preload/preload.ts`, `src/types/global.d.ts` | `gitIsRepository` |
| `src/main/services/git-ssh.ts` | `Git\cmd\git.exe` next to `git-bash.exe`; LocalAppData Git fallback |
| `package.json` | `directories.output: release` so packing does not wipe `dist/` |
| `buildit.sh`, `.gitignore` | Look in `release/` |
| `src/tests/core-0.9/*` | Path normalize, git-bash layout, + visibility, output dir |

## Rationale

ChatGPT's "missing icon file" does not apply: the control is text. Production vs `npm start` used the same renderer bundle. The installed exe hid the button after a failed repo check, and packing into `dist/` could ship yesterday's renderer.

## Tests

`npm test -- --no-coverage` — 94 suites, 1157 tests, all passed.

## Commit

TBD
