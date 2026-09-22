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

---

## ADDENDUM — phase 6 changed four of the numbers above, after this document was written

Everything above was measured at tip `016993ce`. Four commits landed after it and
**two of the rows above are now superseded**. They are corrected here rather than
edited in place, so the record of what was run at `016993ce` stays intact.

| Commit | What it changed |
|---|---|
| `636da3fe` | `prove-deploy-chains.sh`: the socket-api ladder ran only to e23. e26, e27 and e30 were merged but never replayed, and the two log-fix patchers e28/e29 were not in the script at all. All five are now hops with rollbacks in reverse |
| `5725e990` | `DEPLOY-CHAINS-RC2`: §2.1 carries all three ladders as bytes; three stale claims corrected |
| `60d8060b` | `RELEASE-CANDIDATE-RC2`: §4.1 flip preconditions, four switch rows, three open owner decisions |
| `b59397bf` | `.gitignore` general negation for live-bytes, plus `tests/live-bytes-tracked-test.cjs` in the core gate |

**Superseded rows:**

| Gate | Was | Now | Exit |
|---|---|---|---|
| `bash scripts/prove-deploy-chains.sh <dir outside the repo>` | 299 checks, 54 rollbacks | **323 checks, 0 failed; 59 rollbacks** in exact reverse, replica byte-for-byte back | **0** |
| `npm run test:core` | passed, 2 declared skips | passed, **2 declared skips** (unchanged), now including `tests/live-bytes-tracked-test.cjs` — 971 MD5SUMS entries across 7 manifests, 0 untracked | **0** |

**Where these two were re-run, stated plainly.** Host 215, in the worktree
`/home/ucaas/mycountrymobile-web/.claude/worktrees/agent-a91592a9719ca3925`,
**not** in a fresh clone. Exit codes read from redirected files.

**The other seven gates were NOT re-run after `016993ce`.** Of the four commits,
three touch only Markdown; `b59397bf` adds one `.cjs` test and `.gitignore`
lines, and `636da3fe` touches only `scripts/prove-deploy-chains.sh`. None of
them touches `src/`, so `tsc -b`, `eslint`, `vite build` and `playwright` have
the same inputs as at `016993ce`. That is a reasoned expectation, **not a
measurement** — an auditor re-cutting this from a fresh clone should expect the
two corrected numbers above and should re-run the rest rather than take this
paragraph for them.

**The `.gitignore` finding in item 2 above is now closed against recurrence.**
The four negations each named one service, which is why the rule hid the bytes
three times. One general negation replaces them, proven with a control (a
planted file under a new live-bytes service is visible to git; an ordinary
`src/dist` file is still ignored), and `tests/live-bytes-tracked-test.cjs` fails
the core gate if any MD5SUMS entry under those folders names an untracked file.
That test was driven to FAIL by planting the real historical entry before being
restored, so its zero means something.

**Status is TESTED.** Not CONFIRMED — an independent auditor writes that word,
not the person who made the change. Nothing has been applied to any host.

---

## Final run — tip `fd7e32dc`, fresh clone, 22 September 2026 (host 215)
Everything below was measured, not expected. Same method as above: single-branch clone into a scratch directory outside every worktree, symlink-farm `node_modules`, planted `TS2322` in a scratch file first (`tsc -b --force` exit **1**, file deleted), every exit code read from a redirected log.

| Gate | Exit | Result |
|---|---|---|
| `bash scripts/prove-deploy-chains.sh <dir outside the repo>` | **0** | **323 checks, 0 failed; 59 rollbacks** in exact reverse — now covering the socket-api ladder through e30 and the e28/e29 log-fix patchers, which the earlier 299-check run had never been asked about |
| `node tests/bundle-twin-drift-test.cjs` | **0** | 0 drift; all bundles self-contained |
| `bash backend-patches/c1-guard-dist/exercise/run-lifecycle.sh` | **0** | 611 checks, 0 failed |
| `bash scripts/scan-for-secrets.sh` | **0** | 0 found |
| `npm run test:core` | **0** | passed; 2 declared GATE SKIPs, printed with reasons |
| `tsc -b --force` | **0** | 0 lines |
| `eslint .` | **0** | 0 errors, 101 warnings (pre-existing) |
| `vite build --mode unified` | **0** | |
| `playwright test --project=mocked` | **0** | 16 passed |

Since the run above: the `.gitignore` now negates `dist` under every live-bytes folder (`tests/live-bytes-tracked-test.cjs` checks all 971 MD5SUMS entries name tracked files, and was driven to fail on the real historical entry before being trusted); the c1-guard-dist ORDER's three e26/e27/e30 rows are 37a–37c instead of reusing 39–41.
