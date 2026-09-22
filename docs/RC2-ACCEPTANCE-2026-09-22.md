# RC2 acceptance — run from a fresh clone, 22 September 2026

**Branch** `release/customer-account-rc2-20260921` · **tip** `016993ce` · **host** 215 (`134.119.214.215`)
**Method:** `git clone --single-branch` into a scratch directory outside every worktree; `node_modules` as a per-entry symlink farm (read-only source, local `.tmp`); every exit code read from a redirected log file, never through a pipe. **The compiler was proved real first**: a planted `TS2322` in a scratch file made `tsc -b --force` exit 1; the file was deleted before the real run.

| Gate | Exit | Result |
|---|---|---|
| `bash scripts/prove-deploy-chains.sh <dir outside the repo>` | **0** | 299 checks, 0 failed; 54 rollbacks in exact reverse, replica byte-for-byte back |
| `node tests/bundle-twin-drift-test.cjs` | **0** | 9 pairs passed, 0 drift; all bundles self-contained |
| `bash backend-patches/c1-guard-dist/exercise/run-lifecycle.sh` | **0** | 611 checks, 0 failed |
| `bash scripts/scan-for-secrets.sh` | **0** | 0 found |
| `npm run test:core` | **0** | passed; 2 declared GATE SKIPs (the two c12 install tests, which read a checkout beside the repo and are run by hand on 215 — printed and counted, never silent) |
| `tsc -b --force` | **0** | 0 lines |
| `eslint .` | **0** | 0 errors, 101 warnings (pre-existing) |
| `vite build --mode unified` | **0** | built in 55 s |
| `playwright test --project=mocked` | **0** | 16 passed, no re-run needed |

## What the first fresh-clone run found, and what was done
The first run (tip `2e78f6ad`) failed three gates. None was a product defect, all three are the kind of thing only a fresh clone shows:
1. `prove-deploy-chains.sh` **refused** a work directory that resolved inside the repo tree — the hardening from audit D-A9 doing its job. Re-run with a directory outside.
2. `run-lifecycle.sh` failed 25 checks: the 22 Sep replicas of chat-api's `dist/src/index.js` and default-api's `SecurityAlertApiService.js` (targets of the e28/e29 log-redaction patchers) existed only untracked in one worktree, hidden by the bare `dist` rule in `.gitignore` — the third time that rule has hidden a fixture the chain proof depends on. Both were scanned before being tracked: scanner clean, neither contains the live internal secret by hash, the one fallback literal is empty.
3. `scan-for-secrets.sh` fired on the gathered audit reports: two evidence lines in FINAL-AUDIT-RELEASE-RC2 quoted the live FreeSWITCH bearer and the Kamailio DBURL verbatim (both already redacted elsewhere in the tree, both on the rotation list); they are replaced by pointers. One line in AUDIT-INTEGRATION-CANDIDATE listed provider key-prefix examples and matched its own description; generalised. **Both quoted values remain in git history** (this branch, and the two audit branches) until the owner's rotation and history decision.

## Still open on this candidate (carried from the audits)
- The sender of AI warm transfers (`aiTransferCall` → AI agent) sends no `acting_for_domain`, so `HANGUP_TENANT_ENFORCE=enforce` would refuse it today — sender patch before that flip.
- A container publishing directly to NATS bypasses socket-api entirely (design in c1-guard-dist README §8.6, NOT BUILT); three non-esl body pass-through routes remain open (cannot move a call).
- `HANGUP_IDENTITY_ENFORCE` is unblocked only once this build's website is deployed FIRST.
- The two c12 install tests run only on 215; 527 multi-line comment blocks; the 375 px render test needs a jsdom dependency decision; the department member table is proven by rendering tests, not photographed.
- Nothing is LIVE VERIFIED: no real call, no deploy.
