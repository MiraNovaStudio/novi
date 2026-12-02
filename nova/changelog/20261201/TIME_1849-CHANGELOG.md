# Changelog — 2026-12-01 18:49

**Task:** Ad hoc — Claude subscription panel  
**Commit:** TBD

## Summary

Settings has an AI section with Enable Claude. When it is on, Ctrl+L opens a panel on the right. Sign-in runs the installed Claude Code CLI (`claude auth login`) and opens the browser URL. API key variables are removed from that process so the subscription is used. A fenced code block in a reply is inserted in the editor in green, with Keep and Dismiss under the block.

## Files changed

| File | Change |
|------|--------|
| `src/core/claude-auth.ts` | Subscription env, login URL, status, code fence, CLI lookup |
| `src/main/services/claude-service.ts` | Spawn Claude Code for login and prompts |
| `src/main/main.ts` | Claude IPC and browser open |
| `src/preload/preload.ts` | Renderer Claude API |
| `src/types/global.d.ts` | Claude API types |
| `src/renderer/components/AiPanel.ts` | Right-hand Claude panel |
| `src/renderer/components/App.ts` | Panel layout and Ctrl+L |
| `src/renderer/components/SettingsTab.ts` | AI section and Enable Claude |
| `src/renderer/components/SettingsSidebar.ts` | AI section entry |
| `src/renderer/components/MonacoEditor.ts` | Green addition with Keep and Dismiss |
| `src/renderer/index.html` | Green line and action styles |
| `src/core/shortcuts/shortcut-registry.ts` | Ctrl+L toggle |
| `src/tests/core-0.9/claude-auth.test.ts` | Auth helper tests |
| `src/tests/core-0.9/ai-panel.test.ts` | Sign-in panel test |
| `src/tests/core-0.8.0/settings-sidebar.test.ts` | Six settings sections |

## Tests

`npm test` — 97 suites, 1184 tests, all passed.

## Commit

TBD
