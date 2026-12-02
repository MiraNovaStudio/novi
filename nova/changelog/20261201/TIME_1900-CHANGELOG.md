# Changelog — 2026-12-01 19:00

**Task:** Ad hoc — Download Claude Code into Novi  
**Commit:** TBD

## Summary

Settings → AI can download the official Claude Code binary into Novi's own folder. The download is checked against the published checksum. New terminal tabs get that folder on PATH. Sign in with browser sits beside the download button and uses the installed binary.

## Files changed

| File | Change |
|------|--------|
| `src/core/claude-install.ts` | Release URL, checksum install, PATH prepend |
| `src/main/services/claude-install-service.ts` | Download the official binary |
| `src/main/services/claude-service.ts` | Prefer Novi's Claude binary |
| `src/main/services/terminal-service.ts` | Put the Claude folder on new terminal PATH |
| `src/main/main.ts` | Install IPC |
| `src/preload/preload.ts` | Install API |
| `src/types/global.d.ts` | Install API types |
| `src/renderer/components/SettingsTab.ts` | Download and Sign in buttons |
| `src/renderer/components/AiPanel.ts` | Point a missing install at Settings |
| `src/tests/core-0.9/claude-install.test.ts` | Install and PATH tests |
| `src/tests/core-0.9/claude-settings.test.ts` | Settings button tests |

## Tests

`npm test` — 99 suites, 1190 tests, all passed.

## Commit

TBD
