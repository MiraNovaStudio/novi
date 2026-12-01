# Changelog — 2026-12-01 00:35

**Task:** Ad hoc — Background git fetch must not ask for an SSH passphrase  
**Commit:** TBD

## Summary

Opening the Git panel ran `git fetch` so ahead/behind could update. That fetch used the same SSH passphrase prompt as Push. Fetch now uses a stored passphrase if one exists, otherwise it fails quietly. Push and Pull still ask.

## Files changed

| File | Change |
|------|--------|
| `src/main/services/git-ssh-secret.ts` | `createSilentPassphraseRequester()` — cache only, never UI |
| `src/main/services/git-service.ts` | Background fetch does not call the passphrase prompt |
| `src/tests/core-0.9/git-ssh-secret.test.ts` | Silent requester never asks |
| `src/tests/core-0.9/git-ssh-push.test.ts` | Fetch has no prompt; stored passphrase is reused |

## Tests

`npm test` — 95 suites, 1170 tests, all passed.

## Commit

TBD
