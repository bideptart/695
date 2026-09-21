# Final release audit — customer-account RC2 (21 September 2026)

Independent auditor. Builds nothing, changes no product code.

- Branch audited: `release/customer-account-rc2-20260921`, tip `27d52c92`
- Audit branch: `audit/final-release-rc2-20260921`, cut from that tip
- Hosts: 215 = this machine (source). 181 = `ssh mcm-api-new` (104.194.8.181),
  used STRICTLY read-only (cat/md5sum/stat/grep, SELECT/SHOW). Nothing was left on 181.
- Freshness cutoff: nothing in this document was rechecked after the timestamp on its row.
- DEPLOY IS NOT APPROVED. Nothing was installed, restarted, migrated or backfilled anywhere.

## States

OPEN = the problem remains · CLAIMED = a builder says it is fixed, nothing proven ·
CONFIRMED = this auditor retested it, with a control, and it held ·
HONEST = still does not work, but the screen says so truthfully · NOT RUN = not checked this session.
A row with a blank Evidence column is OPEN whatever the state column says.

## 1. The fresh-clone test

Clone: `git clone --branch release/customer-account-rc2-20260921 --single-branch
https://github.com/bideptart/mycountrymobile-web.git <scratch>/rc2` — exit 0, HEAD `27d52c92`.
`node_modules` given as a 419-entry per-entry symlink farm from the builder worktree
`agent-ac92e528fe191064b`, with a real local `.tmp`. Nothing was written into any other tree.

**Compiler control first.** Planted `src/lib/__audit-control-typeerror.ts` with
`export const auditControlBad: number = "definitely not a number";` → `npx tsc -b --force`
exit **1**, `error TS2322: Type 'string' is not assignable to type 'number'`. The compiler is real
and does fail. Control file deleted; `git status --porcelain` clean before the gates ran.

| # | Gate (fresh clone, host 215) | Claimed | Observed | State |
|---|---|---|---|---|
| F1 | `bash scripts/prove-deploy-chains.sh` | exit 0, 233 checks, 42 rollbacks | exit 0, **checks passed: 233, failed: 0**, **42 rollbacks run**, every original file byte-for-byte back, no installed file left behind | CONFIRMED |
| F2 | `node tests/bundle-twin-drift-test.cjs` | 20 pairs, 16 bundles self-contained from an empty repo | exit 0, "bundle/twin pairs compared: 20", 9 passed 0 failed. Independent count: `find -name '*.bundle'` = **16** in the clone. Test's own controls (incremental bundle reported incomplete, complete bundle reported complete) both green | CONFIRMED |
| F3 | `npm run test:core` | passes | **exit 1 — FAILS IN A FRESH CLONE.** See defect D-A1 | OPEN |
| F3b | `npm run test:core` after fetching the one missing ref | — | exit 0. The missing ref is the only fresh-clone blocker | — |
| F4 | `npx tsc -b --force` | clean | exit 0, 0 lines of output | CONFIRMED |
| F5 | `npx eslint .` | 0 errors | exit 0, **101 problems (0 errors, 101 warnings)** | CONFIRMED |

## Defects

### D-A1 (P0 — release gate) `npm run test:core` does not pass in a fresh clone

`backend-patches/default-api/c6-governed-writers/tests/queue-retention.test.cjs:39,69`

```
const C10_BRANCH = 'origin/build/c10-voicemail-levels-20260921';
const fromC10 = (rel) => execFileSync('git', ['-C', REPO, 'show', `${C10_BRANCH}:${C10_DIR}/${rel}`], ...)
```

The suite reads C10's rules module out of a **remote-tracking ref that is not part of the
release branch**. A `--single-branch` clone of `release/customer-account-rc2-20260921` has only
`refs/remotes/origin/release/customer-account-rc2-20260921`, so the command dies
`fatal: invalid object name 'origin/build/c10-voicemail-levels-20260921'` (status 128) and the
whole gate exits 1.

- Reproduction: the fresh clone above, `npm run test:core` → exit 1.
- Control: `git ls-remote --heads origin build/c10-voicemail-levels-20260921` → the branch DOES
  exist on origin (`7ef90b1d`); after `git fetch origin refs/heads/build/...:refs/remotes/origin/build/...`
  the same command exits 0. So this is a missing-ref defect, not a missing-branch one, and it is
  the ONLY fresh-clone blocker in the core gate.
- Why it passed for the builders: their worktrees share the main checkout's full ref store.

### D-A2 (P0 — correctness) that same test proves the WRONG copy of C10's rules module

The release branch ships `backend-patches/c10-voicemail-levels/src/voicemailRetentionRules.js`
at md5 **`7987759224da77813ec04901128988f5`**. The test pins
**`442e9d254a46e93aef2866670e42dc49`** (`queue-retention.test.cjs:41`) and loads it from the
`build/c10-voicemail-levels-20260921` branch.

- Evidence: `md5sum` of the file in the clone = `798775…`;
  `git show origin/build/c10-voicemail-levels-20260921:<same path> | md5sum` = `442e9d…`;
  `diff` between them = **280 changed lines**.
- The shipped version is the NEWER one — it carries the AUDIT D-13, D-3 and D-4 corrections
  (`ring_groups.forward_call_actions` instead of the non-existent `ring_groups.settings`;
  unknown-column/timeout treated as UNKNOWN rather than "no departments"; missing hold table as
  UNKNOWN; the office lock read outside the `if (state.office)` test).
- `backend-patches/c10-voicemail-levels/patchers/patch_default_api_retention_sweep.py:100`
  sets `RULES_SOURCE = <pkg>/src/voicemailRetentionRules.js`, i.e. the **798775** file is what
  actually gets deployed.
- Net effect: the core gate's retention-precedence proof is run against a module the release
  does not install, and the module the release DOES install has no coverage in that suite.
  Fixing D-A1 by simply fetching the ref would leave this hole open.

### D-A7 (P1) the core gate cannot run on any machine that is not 215

My fresh clone was made **on 215**, so `/home/ucaas/UCAAS/mcm-repos` resolved and this did not
show up as a failure. Reading the code rather than trusting the green:

**11 core-gate tests reach outside the repository into the shared checkout**
`/home/ucaas/UCAAS/mcm-repos`: `c7-delete-keeps-routing-test.cjs`,
`c14-reserved-role-names-test.cjs`, `c12-service-half/tests/install-resolves.test.cjs`,
`c12-service-half/tests/install-http.test.cjs`, `d7-queue-delete-cleanup-test.cjs`,
`d6-menu-delete-keeps-routing-test.cjs`, `account-people-truth/tests/express.test.cjs`,
`c1-settings-privilege/tests/contract-app-test.cjs`, `crm-integration-api/tests/crm-owner-scope-test.cjs`,
`tests/reserved-role-names-parity-test.cjs`, `tests/bundle-twin-drift-test.cjs`.

Most degrade safely — `c7-delete-keeps-routing-test.cjs:52` lists bare `"typescript"` ahead of
the absolute path, so it resolves from the repo's own `node_modules`. The one that does not:

`backend-patches/default-api/c12-service-half/tests/install-http.test.cjs:68-72`

```
const NM = [
    process.env.MCM_API_NODE_MODULES,
    "/home/ucaas/UCAAS/mcm-repos/default-api/node_modules",
].filter(Boolean).find((dir) => dir && fs.existsSync(path.join(dir, "express")));
if (!NM) refuse("no default-api node_modules carrying express. Set MCM_API_NODE_MODULES.");
```

There is no bare `"express"` candidate, and **`express` is not in this repository's
`node_modules`** (`ls node_modules | grep -cx express` → **0**; control: `node_modules/vite` and
`node_modules/typescript` are both present, so the listing works). `MCM_API_NODE_MODULES` is
**documented nowhere** in `docs/RELEASE-CANDIDATE-RC2-2026-09-21.md`,
`docs/DEPLOY-CHAINS-RC2-2026-09-21.md`, `scripts/recut-pins-for-deploy-day.md` or `README.md`.

Good news, stated plainly: this fails **loudly**, not silently. `refuse()` exits 2, and the c7
harness prints `HARNESS: cannot load typescript` and exits 2. There is no skip-reads-as-a-pass
here. But a developer who clones this release on a machine that is not 215 cannot run the core
gate, and nothing in the release documents tells them why or what to set.

### D-A8 (P2) two scripts hardcode a path into a deleted agent worktree

- `backend-patches/campaign-api/tools-stageB/gen_patch_stageB_timers.py:11`
  `OUT = Path("/root/mycountrymobile-web/.claude/worktrees/agent-a6a45d4726f7bdcfb/backend-patches/campaign-api/patch_stageB_timers.py")`
- `backend-patches/campaign-api/tools-stageB/prove_patch_stageB_timers.py:11` — same path.

That worktree does not exist. Neither script is in the core gate, so nothing catches it. Any
attempt to regenerate or re-prove that patcher from this release will write to, or read from,
a path that is gone.

Scope note: the other ~40 absolute-path hits are prose in READMEs naming the canonical host,
which the project's rules require. Those are not defects.

### Fresh-clone gates, continued

| # | Gate (fresh clone, host 215) | Claimed | Observed | State |
|---|---|---|---|---|
| F6 | `npx vite build --mode unified` | builds | exit 0, "✓ built in 48.65s", `dist/` produced with `assets/ index.html packs/ scripts/` | CONFIRMED |
| F7 | `npx playwright test --project=mocked` | 16 passed | exit 0, **16 passed (1.6m)**, 0 skipped. Includes two named CONTROL tests | CONFIRMED |
| F8 | `bash scripts/scan-for-secrets.sh` | clean | exit 0. Runs three positive controls of its own (planted private key / bearer / cloud key, all found). "none new" on all three; one ALLOWLISTED still-OPEN hit — see D-A5 | CONFIRMED (with D-A5 outstanding) |

## 7. Repo hygiene

| # | Check | Result | Control | State |
|---|---|---|---|---|
| H1 | Competitor name in code added by this release | `git diff origin/main...HEAD -- src tests scripts backend-patches`, added lines only, 4 patterns: **11 hits, all 11 inside `tests/reference-platform-naming-test.cjs` itself** (the detector declaring what it detects). Zero in product code or UI strings | Same grep against `origin/main` finds **25 files** — the grep works | CONFIRMED |
| H2 | Repo's own naming test | `node tests/reference-platform-naming-test.cjs` exit 0, "14 passed, 0 failed (3843 files swept)". Reports "inherited backlog still open: 18 of 23 files, pre-existing on origin/main" — not introduced here | The test carries its own planted-offence assertions | CONFIRMED |
| H3 | Control bytes / NUL | `node tests/no-control-bytes-test.cjs` exit 0, "9 passed, 0 failed" | test's own planted control | CONFIRMED |
| H4 | Credentials under `backend-patches/**/live-bytes*` | 8-pattern grep over all six package `live-bytes` trees, both dated `live-bytes-181` reads, AND the 728-file live dist closure extracted from `default-api-and-tenant-api-dist.tgz`: **1 hit, a false positive** (`tenant-api/dist/helpers/recordingAccess.js:48 const RECORDING_ACCESS_KEY = "recording_access"` — a settings-key name). No `.env` assignments, bearer tokens, private keys or connection strings | Planted file with all five shapes (password assignment, mongodb URI with password, bearer header, AKIA key, PEM header) — **all five found**. See the note below on the first control failing | CONFIRMED |
| H5 | Comments are one line | **FAILS.** See D-A6 | — | OPEN |

**A control that failed, reported because it matters.** My first credential grep returned zero
across every live-byte tree. The planted-secret control returned zero as well, so the zero was
worthless — an inline double-quoted ERE was being mangled by the shell, not a clean tree. Re-run
from a pattern file (`grep -rInEf`), the control fired on all five shapes and the real scan then
returned the single false positive above. The H4 result rests on the second run only.

### D-A4 (P2) live Kamailio database password committed to GitHub

`backend-patches/switch-live/etc/kamailio/kamailio.cfg:144`

```
#!trydef DBURL "mysql://kamailio:kamailiorw@localhost/kamailio"
```

No other `DBURL` definition exists in the file, so this `#!trydef` is the effective value, and
the file is a copy of the live switch config (commit `56f20745`, "Bring the server-only switch
code under version control"). `kamailiorw` is also the Kamailio package default, so this may be
an unchanged distro default rather than a hardened credential — which is itself worth the
owner knowing. **The repo's own `scripts/scan-for-secrets.sh` does not flag this line**; my
independent pattern did. Severity is bounded by `@localhost` (not reachable off-box), hence P2
rather than P0, but it is on a GitHub branch.

### D-A5 (P1, already tracked as OPEN by the repo's own scanner) FreeSWITCH bearer token on GitHub

`backend-patches/switch-live/etc/freeswitch/scripts/functions.lua:454`

```
local curlcmd = "/etc/freeswitch/scripts/curl -H 'Authorization: Bearer YWRtaW46c29tZVN1cGVyU2VjcmV0' '" .. cmd .. "'";
```

`base64 -d` → `admin:someSuperSecret`. `scan-for-secrets.sh` prints it as
`ALLOWLISTED (still OPEN)`, so the release is honest about it; it is listed here because a
release-readiness decision should see it, not because it is hidden.

### D-A6 (P2 — owner's stated rule) 527 multi-line comment blocks added to `src/`

The shared rules and the owner's standing instruction are "comments are ONE line at most; no
long comment blocks in files". Counting added comment lines in
`git diff origin/main...HEAD -- src`: **527 runs of 4+ lines, 103 runs of 20+ lines**, longest
**126 lines**. Worst offenders:

| lines | file |
|---|---|
| 126 | `src/lib/company-apply-push.ts` |
| 108 | `src/lib/settings-lock.ts` |
| 108 | `src/lib/role-model.ts` |
| 90 | `src/lib/role-model.ts` (second block) |
| 89 | `src/lib/voicemail-pin-policy.ts` |
| 79 | `src/lib/server-enforcement-truth.ts` |

This is a deliberate documentation style used consistently across the programme, so it may be
a WONTFIX the owner is happy with — but it is not what the rule says, and no one has recorded
a decision to change the rule. Left OPEN for the owner, not for a builder to "fix" blindly.

### D-A3 (P2 — coverage, honestly declared) the narrow-viewport render half never runs

`narrow viewport (375px): 18 passed, 0 failed, 1 skipped` — the suite prints
`SKIPPED the render half: jsdom is not available. It is not in package.json`. The skip is
loud and explains itself, so it is not a skip masquerading as a pass; but no automated check
in the core gate actually renders a page at 375px. State: HONEST, with the caveat that the
375×667 evidence in section 5 below is the only real narrow-viewport evidence this release has.

## Verdict

_(written last)_
