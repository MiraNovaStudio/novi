# Changelog — 2026-12-01 00:40

**Task:** Ad hoc — Saved SSH password must actually be used, not just shown as saved  
**Commit:** TBD

## Summary

Settings said “Password saved” if the encrypted file existed, even when Novi could not decrypt it or OpenSSH reprinted the prompt. Git then asked again. “Password saved” now means the passphrase is readable. Git reuses it and does not open the panel prompt. Windows submit uses CRLF so OpenSSH actually receives it.

## Files changed

| File | Change |
|------|--------|
| `src/main/services/git-ssh-secret.ts` | Status is decryptable; saved password never pops the panel |
| `src/main/services/git-ssh.ts` | Windows `\r\n`; ignore ConPTY reprint of the same prompt |
| `src/renderer/components/SettingsTab.ts` | Warn when a saved file cannot be read |
| `src/types/global.d.ts` | `unreadable` on password status |
| `src/tests/core-0.9/git-ssh-secret.test.ts` | Unreadable file; never ask when saved |
| `src/tests/core-0.9/git-ssh.test.ts` | Duplicate prompt is ignored |
| `src/tests/core-0.9/settings-git-ssh-password.test.ts` | Unreadable warning |

## Tests

`npm test` — 95 suites, 1174 tests, all passed.

## Commit

TBD
