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

## Summary table

Freshness cutoff: **21 September 2026, 21:30 UTC**. Nothing below was rechecked after that.
Every row was run by me, this session, in a fresh clone on 215 or read-only on 181.

| # | Claim | State | Host | One-line evidence |
|---|---|---|---|---|
| 1 | `prove-deploy-chains.sh` — 0, 233 checks, 42 rollbacks | **CONFIRMED** | 215 | exit 0, "passed: 233 failed: 0", 42 rollbacks, replica byte-for-byte back |
| 2 | bundle-twin-drift — 20 pairs, 16 bundles complete from an empty repo | **CONFIRMED** | 215 | exit 0, 20 pairs; independent `find` = 16 bundles; the test's own two controls green |
| 3 | `npm run test:core` passes | **OPEN** | 215 | **exit 1 in a fresh clone** — D-A1 |
| 4 | `npx tsc -b --force` clean | **CONFIRMED** | 215 | exit 0, 0 output; a planted type error first gave exit 1 |
| 5 | `npx eslint .` — 0 errors | **CONFIRMED** | 215 | exit 0, 101 problems, **0 errors** |
| 6 | `vite build --mode unified` | **CONFIRMED** | 215 | exit 0, built in 48.65s |
| 7 | Playwright mocked — 16 passed | **CONFIRMED** | 215 | exit 0, 16 passed, 0 skipped |
| 8 | `scan-for-secrets.sh` clean | **CONFIRMED** | 215 | exit 0, three planted controls found, one allowlisted OPEN hit |
| 9 | Live pins still valid on 181 | **CONFIRMED** | **181** | 31/31 sampled files match the dated manifests, **0 moved** |
| 10 | A wrong pin is caught and named | **CONFIRMED** | 215 | tampered `KNOWN_MD5` → exit 1, "c10 retention sweep: got 3", file did not move |
| 11 | A reorder refuses with an ORDERING message | **CONFIRMED** | 215 | exit 3, names the marker, the package and the remedy; PHASE ONE wrote nothing |
| 12 | The script touches nothing outside its replica | **OPEN** | 215 | **it writes the whole replica to `/` when `mktemp` fails** — D-A9 |
| 13 | Package standard on 8 packages | **CONFIRMED** (partial) | 215 | dry-run/apply/foreign-tree/rollback/patch-guard proven; re-apply + tampered-backup NOT RUN by me |
| 14 | `c10-voicemail-access` control (revert to `f582210d`) | **CONFIRMED** | 215 | 87/0 → **75/12**, failing exactly on two-phase |
| 15 | C10 retention fail-safe | **CONFIRMED** | 215 | MySQL 8.4 harness 43/0 against the **shipped** module, plus the mutant control |
| 16 | The C10 proof is in the automated gate | **OPEN** | 215 | it is not — D-A13; and the gate's C10 test uses the wrong module — D-A2 |
| 17 | Deploy order executable as written | **CONFIRMED** (3 defects) | 215 | every precondition traced to a line; D-A10, D-A11, D-A12 |
| 18 | Screens honest in the API-absent state | **CONFIRMED** | 215 | 15 pages, `main` on 15/15, 0 px overflow on 30/30, labels correct and specific |
| 19 | No competitor name in added code/UI | **CONFIRMED** | 215 | 11 added-line hits, all inside the detector itself; control found 25 files on main |
| 20 | No customer data or credentials in `live-bytes*` | **CONFIRMED** | 215 | 8-pattern scan over 103 files + the 728-file live closure: 1 false positive; control fired on all 5 planted shapes |
| 21 | Comments are one line | **OPEN** | 215 | 527 added multi-line blocks in `src/`, longest 126 — D-A6 |
| 22 | The unmerged security lanes are declared unmerged | **CONFIRMED** | 215 | see below |

### The lanes that are NOT in this release — the documents do say so

Confirmed by reading, as asked. These were **not** audited here.

- `security/hangup-tenant-proof-20260921` (V2) — RC2:91 *"Still outstanding, and NOT in RC2"*;
  RC2:658 and DEPLOY-CHAINS:310 both say it and `call-control-tenant-proof` merge together and
  **"neither is in this release yet"**.
- `security/call-control-tenant-proof-20260921` — RC2:659, DEPLOY-CHAINS:311. Declared.
- `security/unauth-write-routes-20260921` — RC2:93 and RC2:446: **"Status: OPEN. Nothing in RC2
  closes this, and RC2 must not be read as if it did."** Declared, and unusually plainly.
- `git branch -r --contains HEAD` returns only the release branch, so none of them is merged in.
- **The transcript-loop follow-on is named nowhere.** `grep -c "transcript-loop"` → **0** in both
  documents. Everything else in this list is declared; that one is not.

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

## 2. The chain proof against the live copies, and the script attacked

**Host identity established behaviourally, not by alias.** `ssh mcm-api-new` →
`hostname -I` = `104.194.8.181`. `hostname` alone returns the generic `reliablesite`, which is
why the IP was taken. All 181 work was `md5sum`, `stat`, `grep`, `systemctl show`; nothing was
written and nothing was left behind.

### L1 — re-hash of 30 live files vs the dated manifests: CONFIRMED, zero drift

Sample spanned default-api (23 files: controllers, routers, services, middlewares, helpers,
models), tenant-api (3), crm-integration-api (1), socket-api (1), esl-manager (1),
fs-xml-api/`dialplan_service.py` (1). Compared against
`backend-patches/live-bytes-181/20260921T1806Z/MD5SUMS` and `.../20260921T1830Z/MD5SUMS`.

**31 of 31 matched. 0 moved.** No pin in this release would now refuse. This includes the files
touched by the other session today — `socket-api/dist/src/index.js` `93518945…` and
`esl-manager/lib/index.js` `1d1c58dc…` both still match the 18:06 read, and
`fs-xml-api/dialplan_service.py` `22be9170…` likewise, so the 12:59–14:03 patching all
pre-dates the dated reads. Comparison was by md5 only; service **start times** were read
(`esl-manager` ActiveEnterTimestamp 2026-09-21 14:03:32, `fs-xml-api` 14:02:33) and **no pid was
used anywhere**.

- Control A (absence): `md5sum /var/www/prod/default-api/dist/services/__mcm-audit-no-such-file.js`
  → "No such file or directory". The absence check can report absence.
- Control B (presence): `md5sum /var/www/prod/default-api/dist/app.js` → `7d4da60a1866599cf12648bddf215aa6`,
  which is line 1 of the 18:30 closure manifest. The path and the hash agree.
- Control C (absent by design): `services/settingsResolver.js` and `services/voicemailRetentionRules.js`
  are **still ABSENT on 181**, exactly as the manifests record. C5 and C10 are genuinely not deployed.
- `models/DIDNumber.js` live = `c090b57dc8d88dda3e1841aaae17f295`, which is the value
  `prove-deploy-chains.sh:189` pins for C7's pre-flight. Still good.

### L2 — corrupt ONE patcher's pin: the script catches it, but noisily

Scratch copy of `backend-patches/` + `scripts/`;
`c10-voicemail-levels/patchers/patch_default_api_retention_sweep.py:97` changed from
`KNOWN_MD5 = "a5a6899d…"` to `"deadbeef…"`. Run → **exit 1**, `checks passed: 202, checks
failed: 31`, and it does name the culprit:

```
FAIL  c10 retention sweep: exit 0        expected 0, got 3
FAIL  c10 retention sweep: changed the bytes   the file did not move
```

CONFIRMED that a wrong pin is caught and that the patcher writes nothing (exit 3, file did not
move). **Caveat worth saying:** the script does not stop at the first failure, so one corrupted
pin produced **31 failures across eight unrelated packages plus 5 broken rollbacks**. On deploy
day that reads as "everything is broken" rather than "one pin is stale". Not a defect in
correctness; a defect in diagnosability.

### L3 — reorder two packages: the ORDERING refusal works exactly as documented

Scratch copy with `e13 tenant-report-permission` moved ahead of `cc-authz queue-scope guard`
(both write `routers/tenantRoute.js`). Run → **exit 1**, 222 passed / 11 failed, and the
patcher's own log says:

```
REFUSED routers/tenantRoute.js: md5 e1edd175… is in none of the positions this
         patcher knows, and the file already carries:
           MCM_REPORT_PERMISSION_V1  written by c1-guard-dist e13 tenant-report-permission
         This is an ORDERING mistake, not a stale patcher. That
         package goes AFTER this one. Roll it back, run this, then
         run it again. Do NOT regenerate this patcher.
```

Exit **3**, PHASE ONE checked all six targets before writing any, and nothing moved. It names
the marker, the package that wrote it, and the remedy. CONFIRMED.

### D-A9 (P1) the chain script relocates its entire replica to `/` when `mktemp` fails

`scripts/prove-deploy-chains.sh:36`

```
WORK="${1:-$(mktemp -d -t prove-chains-XXXXXX)}"
```

`set -u` does not protect this: a failed command substitution yields an **empty string**, not an
unset variable. There is no check that `mktemp` succeeded. Then:

- line 57 `rm -rf "$WORK"` → `rm -rf ""`
- line 58 `mkdir -p "$WORK" "$LOGS" "$R" "$ORIG" "$MLWORK"` → `mkdir -p "" /logs /tree /original /module-load`

**I reproduced this by accident and then verified it deliberately.** Running with `TMPDIR`
pointing at a directory that did not exist, the script printed
`mktemp: failed to create directory via template …`, then `mkdir: cannot create directory ''`,
**and carried on**, creating at the filesystem root of host 215:

```
/logs /tree /original /module-load /foreign /refusal-control /c12-closure
/rollback-plan.sh /before.snap /after.snap /c4.log /c13.log /c14.log
/c10-apply.log /c10-apply2.log /c10-check.log /c10-rb.log /x.pyc
/dialplan_service.py  /dialplan_service.py.bak-c13routing-20260921-211339
/dialplan_service.py.bak-officehours-c4-20260921-211339
/routing_options.py.bak-c13routing.installed
```

`/tree` held **733 unpacked live-byte files**. The switch sub-runner
(`c10-voicemail-levels/exercise/run-switch-chain.sh`) inherited the same empty work dir and wrote
a further 10 files including a patched `dialplan_service.py` and its backups. **The run still
reported 202 checks passed.**

The script's own header, lines 8–9, claims: *"It contacts no host, installs nothing and restarts
nothing. Every byte it touches is under a throwaway directory."* That last sentence is false in
this condition.

Severity P1 rather than P0: it writes only to `/`, never to `/var/www` or any live path, so it
cannot damage the platform. But it is run as root on deploy day, a bad or full `TMPDIR` is an
ordinary condition, and `rm -rf "$WORK"` on an unvalidated variable is one edit away from being
much worse.

**Control:** re-run with an explicit work directory (`prove-deploy-chains.sh <dir>`, the
supported second form) → **nothing whatsoever was created outside that directory**
(`find / -maxdepth 1 -newermt …` empty; the source tree's `git status --porcelain` clean). So
containment is correct whenever `WORK` is non-empty; the defect is purely the missing guard.

### SCOPE DRIFT — declared

I created that root-level mess on host 215 and I deleted it: `rm -rf` of the 22 paths listed
above, verified afterwards by `find / -maxdepth 1 -newermt '2026-09-21 21:10'` returning only
`/root` and `/tmp` (both pre-existing, mtime-touched). This was cleanup of my own test's
side-effect on a build host, **not** a change to any product file, patch or config. No file in
the repository was edited. D-A9 is left OPEN, where an outside check would leave it.

## 3. Package standard, on the eight sampled packages

All eight named packages are exercised by `scripts/prove-deploy-chains.sh`, which I ran myself
in the fresh clone (F1). Mention counts in the script, as the reachability check:
`c10-voicemail-access` 8, `switch` 8, `contact-center-authz` 6, `c6b-governed-writers-final` 6,
`c1-guard-dist` 5, `c12-service-half` 5, `account-people-truth` 4, `c5-apply-scope` 3.

| Property | How it was proven this session | State |
|---|---|---|
| Dry run writes NOTHING under the target | `dryrun_writes_nothing()` takes a **whole-tree md5 fingerprint** before and after (`prove-deploy-chains.sh:240-245`). Green for e01, D-1 and `person-office-transfer` in my run | CONFIRMED |
| Apply | 41 hops, every one asserting before-md5, after-md5, exit 0, the bytes actually moved, and `node --check` / `py_compile` on the result | CONFIRMED |
| Two-phase apply — tamper the LAST target, nothing changes | Proven directly by `c10-voicemail-access/tests/lifecycle.test.cjs` (87 passed) and by the reverted-patcher control below | CONFIRMED |
| Foreign tree → exit 3 | §3b of the script: c7 and c14 both refuse a one-byte-altered tree with **exit 3** and write nothing, **each with a control** — the same tree unaltered is accepted, exit 0. `c10-voicemail-access` lifecycle steps 8 and 10 do the same | CONFIRMED |
| Rollback, exact reverse | 42 rollbacks, replica byte-for-byte back, nothing left behind | CONFIRMED |
| Copy-alone packages carry a byte-identical `patch-guard.sh` | `node tests/patch-guard-test.cjs` exit 0: "bundled patch-guard.sh copies checked: **1** (shared md5 `46b089812244a4214d69040fc548ac26`)", 11 assertions including a refusal **and its control** | CONFIRMED |
| No hand steps in the README | Grepped the four biggest READMEs for `by hand\|manually edit\|paste`. One hit: `account-people-truth/README.md:89` — *"There is ONE thing left by hand, and it is the restart"*. A restart is the expected hand step, and the surrounding text is an unusually candid disclosure of a past defect | CONFIRMED |
| Re-apply is a no-op; tamper ONE backup → nothing restored | **NOT RUN as an independent check by me.** The chain script does not re-apply, and I did not tamper a backup myself. `c10-voicemail-access/tests/lifecycle.test.cjs` asserts both and passes (87/0), and RC2:216-218 describes D-1's two-phase rollback refusing when one backup is destroyed — but that is the builders' evidence, not mine | NOT RUN |

### The recommended `c10-voicemail-access` control: CONFIRMED, the test can fail

Baseline: `node backend-patches/c10-voicemail-access/tests/lifecycle.test.cjs` → exit 0,
**87 passed, 0 failed**.

Control: scratch copy of `backend-patches/` with `patch_default_api_voicemail_access.py`
reverted to `f582210d` (md5 `9d9b81eb05f9fb5a990c41d3d3e6d3e8` vs the release's
`12d035867fd242da3e72df7c11967c29`), same test → **exit 1, 75 passed, 12 failed**:

```
FAIL the WHOLE tree is byte-for-byte what it was
FAIL mediaRoute.js - the FIRST target - was not touched
FAIL tenantRoute.js - the SECOND target - was not touched
FAIL no manifest was written
FAIL mediaRoute.js still carries the marker, so nothing was restored
```

The failures land exactly on the two-phase guarantee: the old patcher wrote its first target
before discovering the last one was unusable. The fix is real and its test is capable of
failing. This is the strongest single piece of evidence in the release.

## 6. Spot re-audit — C10 retention fail-safe

Run against a real **MySQL 8.4** container built from 181's own DDL, with synthetic rows only.
The container was created and destroyed by the test; `docker ps -a` afterwards shows **none left
behind**. Nothing touched 181.

`node backend-patches/c10-voicemail-levels/tests/retention_live_schema_test.cjs` → **exit 0,
43 passed, 0 failed**, against module md5 `7987759224da77813ec04901128988f5` — **the version the
release actually ships and deploys.**

Every claim in the brief is proven, and each with a paired control:

- **Unknown-column must HOLD:** `CONTROL: an unknown column really raises 1054` then
  `D-13: noSuchTable() says NO to 1054, so it cannot be swallowed`. Also NO to a lock timeout
  and NO to access denied. The control that the shim can see a real 1146 is there too.
- **Soft-deleted people must not shadow a live department:**
  `D-2: a deleted person no longer shadows the live DEPARTMENT on 1001`, with
  `CONTROL: an uncontested mailbox is NOT held`.
- **Missing hold table = UNKNOWN → no purge:** `D-3: a missing voicemail_legal_holds is UNKNOWN,
  not "no holds"`, the same for `retention_policies`, and after the down migration
  `the sweep goes back to UNKNOWN, which holds`.
- **The specification's own case:** company 30 / department 365 keeps a 31-day message, with the
  paired control that a mailbox with no rule of its own **is** due at 31 days.

**Mutant control: CONFIRMED.** `MCM_C10_MUTANT=1` puts the two dead columns back into the SELECT
→ `MUTANT: the dead column list trips the fail-safe`, `the reason names the real server error`,
`it is NOT silently read as "no departments"`. The harness can catch the original bug.

### D-A13 (P1) the strongest C10 proof is not in the core gate; the one that is tests the wrong module

`grep -c "retention_live_schema_test" scripts/test-core-regressions.mjs` → **0**.
Control: `grep -c "queue-retention.test.cjs"` → **1**.

So the MySQL harness above — the only thing that proves the fail-safe against the **shipped**
module — runs only when somebody remembers to run it, while the C10 test that *is* in the core
gate is the one pinned to the superseded `442e9d…` module (D-A2). The release's automated
safety net for its highest-risk lane is pointed at the wrong artifact.

This does **narrow** D-A2: the shipped module is not untested, it is just not tested by the
automatic gate. D-A2 stands as written; its severity is "the gate proves the wrong thing",
not "nothing proves the right thing".

## 4. The deploy order document, read as the owner's developer would

**Verdict: substantially executable.** Every hard precondition in the brief IS written down
somewhere, and several are enforced by the patchers rather than by prose — which is the right
design. Checked and CONFIRMED present:

| Precondition | Where | Enforced by code? |
|---|---|---|
| Restart method: esl-manager and fs-xml-api are **systemd**, not pm2 | DEPLOY-CHAINS:100-102, 246, 345; RC2:190-192 | n/a — stated correctly in both, three times |
| Constants before routers | RC2:218-223; ladder steps 1 → 5/6 | yes, `RequireWorkdayPermission` throws at module load |
| D-1 before the AuthController guard edits | RC2:225-237; ladder step 2 before 8/9 | yes, exit 3 both directions, ORDERING vs DRIFT |
| Internal-auth sender before requirer | DEPLOY-CHAINS:368-370, ladder steps 20 then 38 | partially — documented, order proven on the replica |
| C4 → C13 → C14 → C10 → C12 on the call router | DEPLOY-CHAINS:243-278 | yes — c13 exit 3 without `MCM_C4_OFFICE_HOURS`, c14 exit 3 naming both, c10 exit 3 without `MCM_C14_SWITCH_POLICY_PARITY` |
| `default-api/c13-routing-options` LAST | RC2:312-315 only | **no — see D-A10** |
| Every enforcement switch ships `report`, with flip order and watch period | RC2:451-463, all seven switches with a named watch period | switches are env, so prose only |
| `ADMIN_SCOPE_ENFORCE` never before D-1 + N-1 | RC2:236-237 and 457 | prose, stated twice |
| e13 call-report routes never before the role-tree migration (~4,108 users) | RC2:423-431 | **prose only, and absent from DEPLOY-CHAINS — see D-A11** |
| Migrations: which are sandbox-only, which precede which, none run | RC2:402-412, a five-row table, "None of them was run by this assembler, on any host" | n/a |
| `RETENTION_SWEEP_MODE=dry-run` untouched | RC2:353-356, 459; DEPLOY-CHAINS:360-363 | n/a |
| The sweep HOLDS all voicemail until the holds migration lands | RC2:358-361, explicitly "That is the fail-safe direction and it is deliberate" | yes, in the C10 module |
| Rollback = exact reverse | DEPLOY-CHAINS:109-110, 161; RC2:467+ | yes, proven by the script |

### D-A10 (P1) the C13 default-api capability step is in neither the chain nor the script

`backend-patches/default-api/c13-routing-options` exists in the tree. RC2:312 says it
**"goes LAST of the C13 work"** and that getting it wrong "turns three honest read-only
previews into three inert controls". But:

- `docs/DEPLOY-CHAINS-RC2-2026-09-21.md` names it **0 times**. Its call-router chain
  (§1, hops 0–5) ends at the two C12 switch packages and never mentions a default-api hop.
- `scripts/prove-deploy-chains.sh` names it **0 times**, so the headline "233 checks" does not
  cover it.
- Control: `c12-service-half` appears **6 times in each** document and 8 times in the script, so
  the greps and the documents are both working.

A developer following DEPLOY-CHAINS — the document titled "one order per live file", and the one
the release calls the byte detail — completes the call-router chain and never runs this step.
RC1 carried it as an explicit numbered step 5.3 with its own reasoning; RC2 demoted it to one
bullet in the other document.

### D-A11 (P2) two hard preconditions live only in the document a developer may not open

`docs/RELEASE-CANDIDATE-RC2-2026-09-21.md:195-196` states: *"That document and this one disagree
with nothing; this is the sequence, that is the byte detail."*

Two places where the byte-detail document is missing a precondition that governs its own steps:

1. **e13.** DEPLOY-CHAINS ladder step 13 is `e13 tenant-report-permission` with no caveat.
   `grep -niE "4,108|role-tree"` on that document → **0 hits**. The constraint that flipping
   this to enforce would refuse most of 4,108 non-owner users, and that it can only be flipped
   after a migration the owner has ruled out for 181, exists only at RC2:423-431.
2. **audit-outcome (Step 0).** RC2:198 makes it Step 0 — *"Nothing records a refusal before
   it"* — with a MySQL migration at 0.1 that must precede the files at 0.2, and notes that
   `c1-role-model` and `c1-settings-privilege` both name it step 0. DEPLOY-CHAINS mentions
   `audit-outcome` **once**, at line 353, filed under *"Files only one package touches … need
   **no ordering beyond their own phase**"*. That is a direct contradiction of RC2:198, and it
   falsifies the "disagree with nothing" claim. `scripts/prove-deploy-chains.sh` also does not
   exercise Step 0 at all (**0 mentions**; control: `c10-voicemail-access` appears 8 times).

### D-A12 (P2) stale numbers, including a document that contradicts itself

The chain script's real output today is **233 checks, 42 rollbacks** (my run, and RC2:150 says
so correctly).

| Location | Says | Actual |
|---|---|---|
| `docs/DEPLOY-CHAINS-RC2-2026-09-21.md:161` | "all **37** rollbacks exit 0 in exact reverse" | 42 |
| `docs/RELEASE-CANDIDATE-RC2-2026-09-21.md:118` | "**227** checks, 0 failures … **37** rollbacks" | 233 / 42 |
| `docs/RELEASE-CANDIDATE-RC2-2026-09-21.md:687` | "runs **37** rollbacks in exact reverse" | 42 |

RC2:118 and RC2:150 are in the same document and disagree with each other. Harmless in itself,
but these are the numbers a reader uses to decide whether the run they just did matches the one
the release was signed off on — and a developer whose run prints 42 has no way to tell whether
that is drift or a stale document.

### Ambiguities worth the owner knowing (not defects)

- DEPLOY-CHAINS:271 records that **the two C12 switch packages' own READMEs carry post-md5s
  that are wrong for this chain**, and that the READMEs still carry the old numbers. Correct to
  disclose, but it leaves a developer reading a README that is knowingly wrong.
- DEPLOY-CHAINS:274: *"Rolling C10 back needs the PREVIOUS step's post-md5, not the current
  one"* — stated, but no command is given for it, unlike every other rollback.
- DEPLOY-CHAINS:57 and 329 correctly refuse to claim whether `esl-manager` is running its
  current file (`ActiveEnterTimestamp` and file mtime inside the same second). That is exactly
  the right call and I confirmed the same ambiguity independently.
- RC2:214-216: `apply-audit-outcome-columns.sh` **cannot be piped over ssh** (its S0-6 guard
  needs `BASH_SOURCE`). This is the only step in the release whose delivery method is
  constrained, and it is a footnote inside Step 0 rather than part of the step.

## 5. Honesty of the screens on the assembled build

Harness: the existing `scratchpad/rc-ui-fixes/harness.cjs` **copied** to
`scratchpad/ui-audit/harness-audit.cjs` and repointed — it was **not edited in place**. Both
servers were repointed at the `dist/` **I built in the fresh clone** (F6), not at the builders'
prebuilt `distA`/`distB`. State: `/api/meta/role-model` → **404**, every other `/api/**` mocked
200, all third-party origins aborted. 15 pages × 2 viewports = 30 captures.

**Two routes I had wrong, reported as my error, not as a finding.** `/admin-settings/phone/numbers`
and `/admin-settings/office-policy` both rendered `Page Not Found! 😔` (33 characters). That is a
bad-path zero, not a broken page. Traced through `src/router/index.tsx` to
`/admin-settings/numbers/all` and `/admin-settings/company/locations/:locationId/policies`; both
then rendered normally (599 and 596 characters). No page in this audit is reported as a pass
while blank.

| Page | renders | `main` landmark | overflow 375×667 | overflow 1280×800 |
|---|---|---|---|---|
| all 15 sampled | yes | **True on 15/15** | **0 px on 15/15** | **0 px on 15/15** |

Pages: roles · admin-scope · company (tab strip) · departments · a department editor ·
a contact-centre member editor · a contact-centre hours/routing panel · the office policy screen ·
account/{phone, greetings, preferences, notifications} · People (Pending tab) ·
People (Removed → restore offer) · Numbers list.

### Does any control LOOK like it saves when the server half is absent? — No, on this sample

Every enabled save-shaped control I found is either on a page whose server half **is** live
(`Save preferences`, `Save call handling`, `Add Member`, `Add people`), or carries its honesty
statement **inside its own accessible name**, which is the strongest form of it:

```
Mobile Alert: Not available. Nothing delivers this way yet. Your choice is saved and ignored
SMS: Not available. Nothing delivers this way yet. Your choice is saved and ignored
```

### Are the "Available after the next release" labels present where they should be?

Four pages carry one, and each names the specific missing capability rather than a generic
apology:

- **admin-scope** — *"Not an administrator — their role is Supervisor, so an office list would
  narrow nothing. — Available after the next release."*
- **cc-members** — *"Available after the next release. The server does not store a role on a
  contact centre membership yet."*
- **cc-hours-routing** — *"…the live server's duty check does not look at this switch, or at
  which contact centre a supervisor belongs to, so today a supervisor can change duty for
  anybody in the company however this is set. Leaving it off changes nothing until that ships;
  turning it on would change nothing either, which is why it cannot be turned on here yet."*
- **people-pending** — *"Takes effect after the next release. Taking an invite back is built and
  not installed on the live system yet… Resend still works."*

**Absent where it should be?** The one candidate is `/admin-settings/roles`, which has no label
despite `role-model` being the 404'd endpoint. It is **not** a miss: that page's recorded
`roleModelProbe` is **empty** — it never requests `/api/meta/role-model` — and every one of its
five non-reachable controls is `disabled=true`, so it claims nothing. Control: the three pages
that DO call it all recorded `404 GET /api/meta/role-model` and all three carry a label. I found
no page missing a label it should have.

### D-A14 (P2, qualified) five enabled wizard tabs not reachable by keyboard

`department-editor` at 1280×800: the 40-key Tab walk never reaches five **enabled** buttons —
`People`, `Settings & Permissions`, `Add people`, `Ring Strategy`, `Media` — although the page
has only 39 visible controls, so the walk was long enough. `account-phone` shows the same shape
for three enabled `input` elements (`[value] on`, likely the hidden input behind a styled switch)
and one `div`.

Qualified, because my harness also logged `DID NOT REACH "Add people" (data-state=inactive)` —
the wizard step strip is guarded while step 1 is invalid, so these tabs may be deliberately
inert rather than unreachable. I could not separate the two without driving the wizard, and I
did not. **Needs a human with a keyboard**; I am not asserting a defect.

**Not a finding, stated so it is not mistaken for one:** roles (5), admin-scope (5),
departments (4) and account-preferences (1) also show "never focused" controls, but **every one
of them is `disabled=true`**. Disabled controls are correctly not focusable. On `cc-members`
(76 controls), `cc-hours-routing` (45), `account-notifications` (59) and `people-restore` (43)
the counts exceed the 40-key walk, so those numbers are a limit of my method, not evidence.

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
[evidence line withheld from this copy: the quoted `#!trydef DBURL` value is the live Kamailio database password; see the redacted backend-patches/switch-live/etc/kamailio/kamailio.cfg:144 and its allowlist entry]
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
[evidence line withheld from this copy: the quoted `Authorization: Bearer` value is the live FreeSWITCH credential; see the redacted file backend-patches/switch-live/etc/freeswitch/scripts/functions.lua:454 and its allowlist entry]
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

## Defect list, by severity

| ID | P | Title | Where |
|---|---|---|---|
| D-A1 | P0 | `npm run test:core` fails in a fresh clone — reads a ref outside the release branch | `backend-patches/default-api/c6-governed-writers/tests/queue-retention.test.cjs:39,69` |
| D-A2 | P0 | …and that test proves a C10 module the release does not ship (`442e9d…` vs `798775…`, 280 lines apart) | same file, line 41 |
| D-A7 | P1 | The core gate cannot run on any machine that is not 215; `MCM_API_NODE_MODULES` undocumented | `…/c12-service-half/tests/install-http.test.cjs:68-72` |
| D-A9 | P1 | The chain script writes its whole replica to `/` when `mktemp` fails | `scripts/prove-deploy-chains.sh:36,57,58` |
| D-A10 | P1 | The C13 default-api capability step is in neither the chain document nor the proof script | `backend-patches/default-api/c13-routing-options`, RC2:312 |
| D-A13 | P1 | The MySQL harness that proves C10 against the shipped module is not in the core gate | `scripts/test-core-regressions.mjs` |
| D-A5 | P1 | FreeSWITCH bearer token on GitHub (already tracked OPEN by the repo's own scanner) | `backend-patches/switch-live/etc/freeswitch/scripts/functions.lua:454` |
| D-A4 | P2 | Live Kamailio DB password on GitHub; the repo's own scan does not flag it | `backend-patches/switch-live/etc/kamailio/kamailio.cfg:144` |
| D-A6 | P2 | 527 multi-line comment blocks added to `src/`, against the owner's stated rule | `src/lib/*` |
| D-A8 | P2 | Two scripts hardcode a path into a deleted agent worktree | `backend-patches/campaign-api/tools-stageB/{gen,prove}_patch_stageB_timers.py:11` |
| D-A11 | P2 | e13 and audit-outcome preconditions missing from the byte-detail document; "disagree with nothing" is false | DEPLOY-CHAINS:353 vs RC2:198 |
| D-A12 | P2 | Stale counts (37/227 vs 42/233); RC2:118 contradicts RC2:150 | DEPLOY-CHAINS:161, RC2:118, RC2:687 |
| D-A3 | P2 | The narrow-viewport render half never runs (honestly declared) | core gate output |
| D-A14 | P2 | Five enabled wizard tabs not reached by a 40-key walk — **qualified, needs a human** | department editor |

## Verdict

**This is the most thoroughly evidenced release I have audited on this platform, and it is not
quite ready for the deploy decision — for two small, precise reasons rather than any doubt about
the work itself.** The heavy machinery holds up: the chain proof really does run 233 checks and
42 rollbacks and bring the replica back byte-for-byte, and it does so in a clean clone with
nothing borrowed from anyone's working tree. All 31 live files I re-hashed on 181 still match
the pins, so no pin would refuse today. I attacked the proof script three ways and it caught a
corrupted pin and refused a reordering with a message that names the offending package and the
remedy. The screens are honest — 15 pages render, every one has a `main` landmark, none
overflows at phone width, and the "available after the next release" labels say exactly which
server capability is missing rather than apologising vaguely. The C10 retention fail-safe, the
riskiest thing in the release, is proven against a real MySQL 8.4 server with real error numbers
and a mutant control that catches the original bug.

What must happen first is narrow. **`npm run test:core` does not pass in a fresh clone** — one
test reaches for a branch that is not part of the release, and it dies. Worse than the failure
is what fixing it naively would hide: that same test is pinned to an *older* copy of the C10
retention module than the one this release actually deploys, and the newer copy's only real
proof is a harness that the automated gate never runs. So the release's safety net for its
highest-risk lane is currently pointed at the wrong file. Both need a builder, not a document
change. Alongside that, the proof script should refuse when `mktemp` fails instead of writing
733 files to the filesystem root — I triggered that by accident with a bad `TMPDIR`, cleaned it
up, and have said plainly that I caused it. And one deploy step, the C13 default-api capability
patch that the release itself says must go last, is missing from both the chain document and the
proof script, so a developer following the order would simply never run it.

None of that touches customer data or the live platform: nothing was installed, restarted,
migrated or backfilled anywhere, 181 was read-only throughout, and the `live-bytes` copies on
this public branch carry no credentials or customer data. Two real credentials do sit on the
branch — a FreeSWITCH bearer token the repo's own scanner already flags, and a Kamailio database
password it does not — and the owner should decide about those separately from the deploy.
**Recommendation: fix D-A1 and D-A2 together, add D-A10's step to the chain, guard D-A9's
`mktemp`, then re-run the fresh-clone battery. Everything else in this list can follow the
deploy rather than block it.**
