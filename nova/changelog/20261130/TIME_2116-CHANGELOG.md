# Changelog — 2026-11-30 21:16

**Task:** Ad hoc — session summary (Git panel, terminal, settings, Help)  
**Commit:** TBD

## Summary

Uncommitted work from this session: Git panel branch names ellipsize so header icons stay visible; Help → Report Issue is gone; the Git panel branch name opens a picker (search, switch, create — no recent-branches list); `clear` blanks the screen but keeps terminal scrollback; Settings **Terminal follows tree** replaces **Single File Tree** (checked by default = the old unchecked behavior).

Earlier in the same conversation, already on `main` under other commits: README publication pass, Linux packaging/runtime fixes, 0.9.2, rounded UI, Git-over-SSH (key picker, passphrase, remember password), Git panel polling/single-flight/push-pull status/commit-focus, home file tree, Git + icon colors, and pull summaries.

## Uncommitted changes

### Git panel — long branch names

Header (and file-tree footer) branch labels use CSS ellipsis. Refresh / Show Files stay `flex-shrink: 0`. Hover the truncated name for the full branch.

### Help — Report Issue removed

`https://miranova.studio/contact.html` is down. Report Issue is gone from the custom title-bar Help menu and the native Electron Help menu. Documentation, Developer Tools, Check for Updates, and About Novi are unchanged.

### Git panel — branch picker

Clicking the branch name opens a dropdown: search, current branch, all local branches, create new branch. Checkout is `git switch`; create is `git switch -c`. Dirty-tree errors surface in the panel. Recent branches are not included.

### Terminal — `clear` keeps scrollback

Shell `clear` sends CSI 3 J (Erase Saved Lines). That sequence is swallowed so xterm keeps history. CSI 2 J still clears the visible screen.

### Settings — Terminal follows tree

Checkbox **Terminal follows tree**, default checked. Checked = each terminal has its own file tree (old Single File Tree unchecked). Unchecked = one shared tree (old Single File Tree checked). Stored key remains `singlefiletree`, inverted.

## Files changed (uncommitted)

| File | Change |
|------|--------|
| `src/renderer/components/GitPanel.ts` | Ellipsis header; branch picker UI (search / switch / create) |
| `src/renderer/components/TitleBar.ts` | Removed Report Issue |
| `src/main/menu.ts` | Removed Report Issue command and Help item |
| `src/renderer/components/App.ts` | Removed Report Issue handler |
| `src/main/main.ts` | Git list/checkout/create IPC; Help popup comment |
| `src/main/services/git-cli.ts` | Branch list/default/name/error parsers |
| `src/main/services/git-service.ts` | `listBranches` / `checkoutBranch` / `createBranch` |
| `src/preload/preload.ts` | Branch IPC bridge |
| `src/types/global.d.ts` | `GitBranchList` + window.api methods |
| `src/renderer/components/Terminal.ts` | Swallow CSI 3 J; viewport-only `clear` |
| `src/renderer/components/SettingsTab.ts` | Terminal follows tree checkbox (inverted `singlefiletree`) |
| `src/renderer/components/file-tree-root.ts` | Comments for the inverted setting |
| `README.md` | Terminal follows tree / `singlefiletree` docs |
| `src/tests/core-0.8.0/settings-tab.test.ts` | Label assertion |
| `src/tests/core-0.9/file-tree-root.test.ts` | Test names |
| `src/tests/core-0.9/titlebar-help-menu.test.ts` | Report Issue absent |
| `src/tests/core-0.9/git-cli-branches.test.ts` | Branch parsers |
| `src/tests/core-0.9/git-service-branches.test.ts` | switch / switch -c |
| `src/tests/core-0.9/git-panel-branch-picker.test.ts` | Picker UI |
| `src/tests/core-0.9/terminal-clear-scrollback.test.ts` | CSI 3 J swallow |
| `src/tests/core-0.9/settings-terminal-follows-tree.test.ts` | Default-on invert |

## Rationale

Match the live Git panel and Settings UX: keep sidebar icons usable, drop a dead contact URL, switch branches from the panel, keep terminal history after `clear`, and make the file-tree checkbox describe the default behavior.

## Tests

`npm test -- --no-coverage` — 90 suites, 1105 tests, all passed.

## Already committed earlier this conversation

Not in this working tree; recorded here so the session is one place:

- README publication rewrite; Windows Terminal not a prerequisite; version 0.9.2
- Linux Debian packaging / runtime (after-install, icons, software GL, folder load, GNOME icon)
- Rounded, less-sectioned UI; editor/terminal tab width 180px
- Git over SSH: `~/.ssh/config` IdentityFile override, Settings key picker, passphrase prompt, Remember SSH key password (`safeStorage`), Forget Password
- Git panel: treat `.git` as a repo even when clean; native `git status` (no isomorphic-git index rewrite); worktree watch + 2s single-flight poll; push/pull status lines; pull always enabled + fetch; pull summaries rotated 3s each; commit textarea not rebuilt on poll
- Home file tree: defaults to OS home; green home icon; last terminal close returns to home tree
- Git + icon green (unstaged) / dark green (all staged); file-tree footer no blue ahead/behind pills

## Commit

TBD
