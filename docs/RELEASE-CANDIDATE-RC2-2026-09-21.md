# Release candidate RC2 — customer account programme

**Branch** `release/customer-account-rc2-20260921` · **Base**
`origin/release/customer-account-rc1-20260921` @ `69847be1`
**Assembled** 21 September 2026 on host **215** (this build machine).
**Status: TESTED.** Not CONFIRMED, not MERGED, not DEPLOYED.
**Phase 3**: every deploy chain replayed and proved, forward and in reverse, by
`scripts/prove-deploy-chains.sh`; ten packages brought to the standard;
`security/governed-writers-final-20260921` merged.
**Phase 4** (this revision): the last four packages brought to the standard;
`person-office-transfer` placed in the order as step 9b; all eleven drifted
`.patch`/twin pairs closed and `KNOWN_DRIFT` emptied; **all sixteen bundles made
self-contained**, which closes §6.7. Phase 4 merged nothing. What it did NOT do
is in §8.

> **Phase 4 also found that the chain proof did not run on a fresh checkout.**
> The `20260921T1806Z` read of 181 lays its files out as
> `var/www/prod/.../dist/...`, and the bare `dist` rule in `.gitignore` meant
> **none of its 41 files was ever committed** — they existed only as untracked
> files on one disk, which is the failure mode this project has had before.
> `scripts/prove-deploy-chains.sh` read the empty glob as `.` and carried on, so
> it exited 1 with five CRM failures rather than saying why. Both are fixed: the
> files are committed (all 43 verify against the package's own `MD5SUMS`) and the
> script now refuses when no dated read is on the disk.

---

## THE STANDING RULE — read this before any backend step

**Production `dist` is hand-patched and is AHEAD of every source repository.**
On 181 there are 52 compiled files carrying `MCM_*` hand-patch markers across 31
distinct markers, and several of those fixes exist in **no** repository: the
rate-limit allow-list, the master-OTP allow-list, the IP allow-list, the
recording-playback fix, and the `MCM_LOGOUT_PRIVILEGE_GATE_V1` sign-out gate.

> **Deploy by dist patchers ONLY. Never rebuild `default-api`, `tenant-api` or
> the call router from source and redeploy.** A `npm run build` of default-api
> from any branch silently deletes live security controls, with no failing test,
> no diff to review and no marker left to grep for.

- **Installing files is not deploying.** Nothing here takes effect until the
  service is restarted, and every restart is a separate, owner-approved step.
  After each one: **the process start time must be NEWER than the file mtime.**
- **A patcher that refuses is working.** Every md5 refusal is the design. Re-read
  the live file, re-cut the pin the way
  `scripts/recut-pins-for-deploy-day.md` sets out, re-run the package's own
  contract test — never force past it.

**DEPLOY IS NOT APPROVED.** Nothing in this release candidate has been
installed, restarted, migrated or backfilled on any host.

---

## 1. What was merged into RC1 to make RC2

Eight lane branches, each `--no-ff`, one commit each, in the order the brief set.

| # | Branch | Tip | Merge commit | Conflicts |
|---|---|---|---|---|
| 1 | `security/hangup-tenant-proof-20260921` | `f11cd0be` | `62c26e7b` | none |
| 2 | `build/switch-policy-parity-20260921` | `89a54c78` | `fd27544d` | registry, `settings-features-test.cjs`, `settings-resolver.ts` |
| 3 | `build/governed-writers-20260921` | `7cd09182` | `a037e9df` | registry |
| 4 | `security/voicemail-access-20260921` | `6c6567c4` | `c4c58d31` | registry, `rescued-dist-only-source/README.md` |
| 5 | `build/rc-ui-fixes-20260921` | `c976ac0d` | `9bfa0330` | `settings-resolver.ts` imports |
| 6 | `build/telephony-reaudit-fixes-20260921` | `93b08323` | `3b0801e3` | none |
| 7 | `build/c5-reaudit-fixes-20260921` | `57d364c0` | `002472f3` | `settings-resolver.ts` |
| 8 | `build/c10-audit-fixes-20260921` | `99f602f8` | `9f2fbfb7` | group-mailbox patcher, registry, `new-department/index.tsx` |

Merge 1 was verified to contain `security/reaudit-fixes-20260921` (`f9cb6304`)
and `security/esl-monitor-reconcile-20260921` (`74be35c9`) as ancestors; merge 5
to contain `build/c12-audit-fixes-20260921` (`f6e73f86`); merges 7 and 8 to
contain `build/governed-writers-20260921` and `build/switch-policy-parity-20260921`.

**Deliberately NOT merged:** lanes J/Q (Main Line — dropped by the owner),
`integration/all-lanes-*`, `build/section-07-*`, and every `docs/*` and `audit/*`
branch.

### Merged in phase 3

| # | Branch | Tip | Merge commit | Conflicts |
|---|---|---|---|---|
| 9 | `security/governed-writers-final-20260921` | `5c203a61` | `1e225dd4` | registry, `settings-features-test.cjs` — both resolved automatically, registry as the UNION |

It is based on `57d364c0` (`build/c5-reaudit-fixes-20260921`), which was already
an ancestor of RC2, and it ships a new package
`backend-patches/default-api/c6b-governed-writers-final/`. The registry grew
**221 → 231** registrations and no entry was lost.

**MERGED IN PHASE 5 — this list used to say they were outstanding, and that is
no longer true.** Three lanes came in, `--no-ff`, one commit each, with the
registry lists resolved as the UNION every time and every registered test
asserted to exist afterwards:

- `security/unauth-write-routes-20260921` (c99f96aa) — the default-api and
  tenant-api `public-write-guard` packages, the LiveKit routes, the nginx
  `api2-public-write-routes.conf`, and the two route documents. §3's
  "Status: OPEN, nothing in RC2 closes this" no longer holds and is corrected
  where it appears.
- `security/transcript-loop-tenant-proof-20260921` (3dde00a9) — which CONTAINS
  `security/call-control-tenant-proof-20260921` (901c6289) and the revised
  hang-up **V2** (3de48220). `backend-patches/c1-guard-dist/` moves from
  e14/e15 **V1** to e14…e21 with V2 markers, and `rollback_markers` still names
  the V1 generation so a box carrying it is not stranded.
- `security/internal-secret-rotation-ready-20260921` (138b5c50) — e22…e25, the
  incident document, the rotation checklist, and the redaction of the committed
  replicas. See §6.0.

**Still outstanding, and NOT in RC2:** nothing from the security lanes. The
switch-side C13 dialplan wiring remains unwritten, and says so in §3.

### The registry, and the three rulings

`scripts/test-core-regressions.mjs` conflicted on six of the eight merges and
was resolved to **the UNION every time**, with a script that merges a
`for (const name of [...])` header entry-wise and appends any incoming line the
other side has not got. It grew **204 → 221** registrations and no entry was ever
lost. After every merge, every registered path was asserted to exist on disk;
the checker carries a positive control (a planted absent registration is found).

| Ruling | Outcome |
|---|---|
| `src/lib/settings-resolver.ts` — read the person's node at `ruleNodePath`, drop the RC's fallback to the bare feature key | **Applied at merge 2 and held through merges 5, 7 and 8.** The re-audit measured it: the bare key is wrong for `voicemail` (stored at `voicemail_pin`), `business_hours` (`operational_hours`) and `regional` (`operational_hours.regional`). Protected suites after every merge: voicemail-cascade **72/72**, settings-lock **76**, effective-policy **235**, policy-instruction **115**. Resolver parity grew **1741 → 2696** at merge 7, with a bare-key mutant that must fail |
| `tests/backend-patch-paths-test.cjs` — the C12 lane's deletion of `KNOWN_STALE` wins | **Held.** No occurrence remains |
| `account-people-truth/apply-dist.sh` — keep the RC's `'native'` guard line and bundled `patch-guard.sh` **and** rc-ui-fixes' truthful per-step epilogue | **Both present.** The bundled guard is byte-identical to `backend-patches/patch-guard.sh` |
| `rescued-dist-only-source/` and every `live-bytes/` — union | **47 rescued live files across all packages; no two copies of the same live path disagree.** `c10-voicemail-access` rescues into its own folder and overwrites no dated copy |

---

## 2. Exit codes — every gate, read directly, host 215

### THE 22 SEPTEMBER OUTAGE, AND THE GATE THAT NOW EXISTS BECAUSE OF IT

**Recorded here because it is the only entry in this section that a green gate
did not prevent.**

| | |
|---|---|
| When | **22 September 2026, 13:04:42 → 13:05:31 UTC**, on **181** (`104.194.8.181`, `reliablesite`) |
| Cost | **About 70 seconds with the API not answering.** default-api restarts **183 → 226**, thirty-odd of them crash-loop iterations. Calls already up were unaffected — FreeSWITCH does not route through default-api — but every browser and webhook request in that window failed |
| Cause | `backend-patches/contact-center-authz/patch_queue_scope_guard.py` anchored the guard's `require` on the LAST top-level `require` in the file. `routers/campaignRoute.js` has two of them BELOW its routes, so the emitted file read `WorkdayPermissionGuard_1` at line 86 and defined it at line 134 — a **temporal dead zone**. `ReferenceError: Cannot access 'WorkdayPermissionGuard_1' before initialization at dist/routers/campaignRoute.js:86:119` |
| Why no gate caught it | **`node --check` proves a file parses, not that it loads.** The package's dry run, its `node --check` and the chain proof were all green. `c1-guard-dist/exercise/module-load-and-symbols.cjs` does load modules, but only the seven its own package touches, on its own mirror, with only the c1-guard ladder applied — the combination that broke existed nowhere but 181 |
| Recovery | The deployer restored that one file from the patcher's own backup (`campaignRoute.js.bak-queuescope-20260922-125458`, md5 `f3cf7e79`) and reloaded at 13:05:31. pid **2238253**, restarts frozen at 226, probes back to the 08:41 baseline `401 · 401 · 404` |
| State left behind | Hop 2 applied to **five of its six files**; `campaignRoute.js` pristine; `/queue/public-info` unguarded as it was that morning. A state no document described until now |
| Fix, part 1 | The anchor is the last top-level `require` **above the first route**, and the patcher reads the finished text back and **refuses** unless the define precedes every use. Idempotence is decided and printed **per file**. `campaignRoute.js` **`f3cf7e79` → `2fb8b499`**, published in DEPLOY-CHAINS row 12a and `tests/live-file-deploy-order.json` |
| Fix, part 2 | **`scripts/module-load-gate.cjs`** — requires every router the app mounts and every file the ORDER names, with the npm boundary stubbed, and fails on any throw at load. Wired into `prove-deploy-chains.sh` §4b on the fully patched replica, with a planted-dead-zone control that must fail |
| Proof the gate works | The exact 13:04 bytes were rebuilt from the pre-fix patcher at branch tip `642f9fde` (md5 `7d6bd900`, require line 134, use line 86). `node --check` on them exits **0**; the gate exits **1** with the error from the crash log |
| Standing rule | **No reload without the module-load gate on a copy of the live tree.** Section 3 Step 3 and `docs/DEPLOY-DAY-PREP-2026-09-22.md` carry the commands |

```
MEASURED AFTER THE FIX                            host 215, 22 Sep 2026
bash scripts/prove-deploy-chains.sh   = 0   682 checks, 0 failures, 65 rollbacks
  §4b module-load gate, default-api   = 0   137 modules loaded, 0 threw
  §4b module-load gate, tenant-api    = 0   10 modules loaded, 0 threw
  §4b CONTROL, planted dead zone      = the gate FAILS, and node --check on the
                                        same planted file exits 0
  the real 13:04 bytes (7d6bd900)     = the gate FAILS with
                                        "Cannot access 'WorkdayPermissionGuard_1'
                                         before initialization"
node backend-patches/contact-center-authz/tests/lifecycle.test.cjs
                                      = 0   109 passed, 0 failed
node backend-patches/default-api/tests/pin-set-order-consistency.test.cjs
                                      = 0   117 passed, 0 failed
```



| Command | Exit | Note |
|---|---|---|
| `bash scripts/prove-deploy-chains.sh` | **0** | **New in phase 3.** **323 checks, 0 failures** as re-measured in phase 6: every chain forward, **59 rollbacks** in exact reverse, the replica byte-for-byte back. Phase 6 added the socket-api rungs e26, e27 and e30 and the two log fixes e28/e29, which the ladder had not been replaying. AUDIT D-A12: this row used to say 227/37, which was the phase-3 figure left behind by two later phases |
| `npm run test:core` | **0** | After every one of the nine merges, and after every change since. 231 registrations |
| `npx tsc -b --force` | **0** | |
| *planted type error control* | **1**, `TS2322` | The compiler is real, proved on the assembled tree **before** trusting any green |
| `npx eslint .` | **0 errors** | 101 warnings |
| `npx vite build --mode unified` | **0** | To a scratch `--outDir`, and once to the local gitignored `dist/` for the browser tests. Never to a deployed dist |
| `npx playwright test --project=mocked` | **0** | **16 passed.** RC1 had 13 with 3 failing; the three are fixed |
| 82 python suites under `backend-patches/` | **27 × 0, 55 × non-zero** | All 55 are **environmental**: 46 import switch-host modules (`pymysql`, `queue_exit`, `ua`, `dialplan_service`) and 9 require a live-file path argument they were not given. **Every suite belonging to this programme passes** |
| `bash scripts/scan-for-secrets.sh` | **0** | Its own planted private-key, bearer-token and cloud-key controls all fired. One pre-existing allowlisted item remains OPEN |
| Conflict markers | **0** | With a control: the same sweep finds 3 markers in a planted file |

All of these were re-run on the phase-3 tree, on host **215**, with the exit
code taken from the command and read out of a redirected file, never through a
pipe. Measured on this tree, 21 Sep 2026:

```
PHASE 3
prove-deploy-chains.sh = 0   227 checks, 0 failures   (PHASE 3, superseded - see PHASE 5 below)
npm run test:core      = 0
npx tsc -b --force     = 0
  planted control      = 1   src/lib/__compiler-reality-check.ts(2,14): error TS2322
npx eslint .           = 0   101 problems (0 errors, 101 warnings)
npx vite build --mode unified --outDir <scratch> = 0   5818 modules, 46.72s
npx playwright test --project=mocked            = 0   16 passed (1.6m)
bash scripts/scan-for-secrets.sh                = 0
```

Re-measured on the phase-4 tree, host **215**, every code read out of a
redirected file and never through a pipe:

```
PHASE 4                                          tip e2456a64
bash scripts/prove-deploy-chains.sh  = 0   233 checks, 0 failures, 42 rollbacks
node tests/bundle-twin-drift-test.cjs = 0   20 pairs, 16 bundles, 9 passed
npm run test:core                    = 0   231 registrations + 28 backend-patch
                                           suites, four of them new in phase 4
npx tsc -b --force                   = 0
  planted control                    = 1   src/lib/__compiler-reality-check.ts(2,7): error TS2322
npx eslint .                         = 0   101 problems (0 errors, 101 warnings)
npx vite build --mode unified                    = 0   (local dist, for the browser suite)
npx vite build --mode unified --outDir <scratch> = 0   5818 modules, 54.87s
npx playwright test --project=mocked             = 0   16 passed (1.6m)
bash scripts/scan-for-secrets.sh                 = 0   its own planted controls fired
```

The planted-error control was again a **scratch file under `src/lib/` deleted
immediately afterwards**; it is not in the repository and the working tree is
clean.

The planted-error control was a **scratch file under `src/lib/` deleted
immediately afterwards**; it is not in the repository, and the working tree is
clean.

> **The browser suite needs a local build first.** `playwright.config.ts` starts
> `vite preview`, which serves the gitignored `dist/` in the repository root. A
> build only to a scratch `--outDir` leaves that empty and the run dies with
> *"Timed out waiting 120000ms from config.webServer"* - which reads like a
> broken test and is not one. Run `npx vite build --mode unified` once with no
> `--outDir` before the browser tests. Never to a deployed dist.

`node_modules`: a per-entry symlink farm into the donor tree, with a **real local
`.tmp`**, so `tsc -b` wrote no build info into anyone else's worktree. Nothing
was installed into a shared directory.

---

## 3. THE CONSOLIDATED DEPLOY ORDER

Hosts: **181** = `104.194.8.181` (`ssh mcm-api-new`) — default-api, tenant-api,
socket-api, esl-manager, fs-xml-api, crm-integration-api all live there. **215**
is the build machine only.

Restarts: `pm2 restart <name>` for default-api, tenant-api, socket-api,
crm-integration-api; **`systemctl restart esl-manager`** and **`systemctl
restart fs-xml-api`** — neither appears in `pm2 list`.

Per-live-file orders, with the md5 expected before and produced after each hop,
are in **`docs/DEPLOY-CHAINS-RC2-2026-09-21.md`**. That document and this one
disagree with nothing; this is the sequence, that is the byte detail.

### Step 0 — `default-api/audit-outcome`. Nothing records a refusal before it.

| | |
|---|---|
| 0.1 | `apply-audit-outcome-columns.sh --apply` — **MySQL `mycountrymobile_db`**, migration |
| 0.2 | `apply-audit-outcome.sh --apply` — default-api dist, 3 files pinned |
| 0.3 | `pm2 restart default-api` |

**Columns BEFORE files, and the script enforces it**: `apply-audit-outcome.sh`
reads `information_schema` and refuses until both columns exist. Run each twice;
the second must print `ALREADY APPLIED`.

> `c1-role-model` and `c1-settings-privilege` both name this step 0. **Until
> those two columns exist, any package that claims audited refusals is claiming
> something that has nowhere to land.**
>
> `apply-audit-outcome-columns.sh` **can no longer be piped over ssh.** The S0-6
> guard locates `patch-guard.sh` from `BASH_SOURCE`, which a piped script has
> not got. Copy the file **and the guard** to the host instead.

### Step 1 — constants before routers

`c1-guard-dist` step 1, `workday-permission-keys`.
**`RequireWorkdayPermission` throws at module load on an unknown key.** Get this
order wrong and **the API does not start**. Every constant this release adds
goes on before any router that names it.

### Step 2 — D-1 settings privilege, BEFORE the c1-guard-dist AuthController edits

`c1-settings-privilege/apply-settings-privilege.sh --apply`. It installs the
helper **first**, then the two controllers — a controller shipped before its
helper is a module-load throw. Its pins are `EXPECT_USER=b346ec06…` and
`EXPECT_AUTH=52f2989a…`, **both of which still match 181 today**.

Then `pm2 restart default-api` and **watch `pm2 logs default-api` for 60
seconds: a module-load throw shows there and nowhere else.** Then run the D-1
live attack/control pair.

> **D-1 is a hard blocker for `ADMIN_SCOPE_ENFORCE=enforce`.** Flipping that
> switch before the pair is run turns a self-written blob into company-wide reach.

### Step 3 — the rest of `c1-guard-dist`, and the minter before its readers

Order: `queue-duty-scope-service` → `admin-office-scope` →
`workday-permission-guard` → `call-queue-duty-route` → `audit-record-rejections`
→ **`auth-monitor-claims`
(the minter)** → `auth-logout-self-only` → `admin-scope-provenance` →
`admin-scope-route-rules` → **`contact-center-authz/patch_queue_scope_guard.py`
(`routers/tenantRoute.js`, `37524bfa` → `2d69373d`)** →
`tenant-report-permission` (`2d69373d` → `2431c607`) →
**`contact-center-authz/patch_tenant_queue_series_scope.py`
(`controllers/Tenant/TenantController.js`, `11feac22` → `94401c96`)**,
restarting default-api after steps 4, 5, 6, 7.

> `audit-record-rejections` (e06) was missing from this list until
> 22 September 2026. It is row 7 of the ladder in
> `docs/DEPLOY-CHAINS-RC2-2026-09-21.md` and `docs/deploy-order.json` now holds
> both lists side by side, so a package can no longer be in one and not the
> other: `tests/deploy-order-matches-rc2-test.cjs` compares them in both
> directions and is in `npm run test:core`.
>
> **The two `contact-center-authz` patchers are two different hops on two
> different files, and only the first one brackets e13.** The queue-scope guard
> goes on `tenantRoute.js` BEFORE e13. The queue-series scope goes on
> `controllers/Tenant/TenantController.js`, and nothing else in the order
> touches that file before it — which is what makes it the predecessor of
> **Step 5c's `d6-menu-delete-keeps-routing`**, on the same file.

> **CORRECTED 22 September 2026, and it cost Stage 1 a step.** The two
> `contact-center-authz` **default-api** patchers were in no step of this list.
> Only its socket half appeared, under Step 4. But `DEPLOY-CHAINS` rows 12 and
> 13 put the queue-scope guard on `routers/tenantRoute.js` **before**
> `tenant-report-permission` (e13); `patch_queue_scope_guard.py`'s own pin says
> *"this package is FIRST on this file in the order"*; and its
> `SUCCESSOR_MARKERS_READ_ONLY` names `MCM_REPORT_PERMISSION_V1` — e13 — as a
> **successor**. All three agree, and this list was simply missing them.
>
> **What that omission did.** On deploy day the deployer followed this list, e13
> went onto the pristine `37524bfa`, and `tenantRoute.js` on 181 is now
> `e1edd175` — a position the order cannot produce. `c10-voicemail-access`
> refused there at Step 8, correctly. cc-authz now **exits 3** over those bytes
> and names e13 as the package to roll back, so **the order cannot be repaired
> forwards**. Reproduced on **215**, not assumed: the committed pristine bytes
> through `apply-tenant-report-permission.sh --apply` give exactly `e1edd175`.
>
> **The remedy, on 181, and it is three commands, in this order:**
>
> 1. `bash apply-tenant-report-permission.sh --rollback --root /var/www/prod/default-api/dist`
>    → `tenantRoute.js` back to `37524bfa`
> 2. `python3 patch_queue_scope_guard.py --root /var/www/prod/default-api/dist --apply`
>    → `2d69373d`
> 3. `bash apply-tenant-report-permission.sh --apply --root /var/www/prod/default-api/dist`
>    → `2431c607`, which is what Step 8 expects
>
> Step 2 also moves five other files — `constants/workdayPermissions.js`,
> `middlewares/WorkdayPermissionGuard.js`, `routers/callQueueRoute.js`,
> `routers/TenantRouter/tenantQueueAlerts.js`, `routers/campaignRoute.js` — each
> pinned to the md5 set for its position, so it will refuse rather than guess.
> Then `patch_tenant_queue_series_scope.py` on
> `controllers/Tenant/TenantController.js` (`11feac22` → `94401c96`).
>
> **No pin was re-cut for this.** `e1edd175` is accepted by nothing; it is in
> `c10-voicemail-access`'s `OFF_ORDER` table, which refuses it and prints the
> three commands above. Blessing the position would have left cc-authz
> permanently unable to go on.

> **STEP 3 IS NOT FINISHED ON 181 — added 22 September 2026, after the outage.**
>
> The remedy above was run and `tenantRoute.js` is on the order. But
> `patch_queue_scope_guard.py` wrote `routers/campaignRoute.js` with the guard's
> `require` BELOW the route that used it, `pm2 reload` at **13:04:42** loaded it,
> and default-api crash-looped for about **70 seconds** (restarts 183 → 226). The
> deployer restored that one file from the patcher's own backup and reloaded at
> **13:05:31**; the service is stable on pid 2238253.
>
> **So 181 has hop 2 applied to FIVE of its six files, and `campaignRoute.js` is
> pristine at `f3cf7e79`. `/queue/public-info` is unguarded, exactly as it was
> before deploy day. Nothing regressed; Step 3 is incomplete and must not be
> called done.**
>
> The patcher is fixed (the anchor is now the last top-level `require` above the
> first route, and it refuses unless the define precedes every use) and its
> idempotence is decided PER FILE, so re-running it on 181 moves the one file and
> prints the other five as ALREADY APPLIED.
>
> **The three commands that finish Step 3, in this order, on 181:**
>
> 1. `python3 patch_queue_scope_guard.py --root /var/www/prod/default-api/dist`
>    — the default is CHECK. It must print `PER-FILE PLAN: 5 already applied, 1
>    to patch`, name `routers/campaignRoute.js` as the one, and say
>    `require at line 17, first guarded route at line 87`. If it says anything
>    else, STOP.
> 2. `python3 patch_queue_scope_guard.py --root /var/www/prod/default-api/dist --apply`
>    — `routers/campaignRoute.js` **`f3cf7e79` → `2fb8b499`**, with its backup
>    written in the same step. The other five files must not move.
> 3. **The module-load gate, on a fresh copy of the live tree, BEFORE the
>    reload** — see the standing rule below. Only when it exits 0:
>    `pm2 reload default-api --update-env`, then the usual proof that the new
>    pid is newer than every file mtime AND that restarts have stopped moving.

> ### NO RELOAD WITHOUT THE MODULE-LOAD GATE ON A COPY OF THE LIVE TREE
>
> **Standing rule, 22 September 2026.** `node --check` proves a file PARSES.
> `pm2 reload` LOADS it, and a file that parses can still throw at load — a
> temporal dead zone, a `require` that resolves to nothing, a missing export, or
> `RequireWorkdayPermission` on a guard key that is not in
> `constants/workdayPermissions.js`. Every one of those stops default-api from
> starting, and the only evidence is in the process log while the API is down.
>
> Before **every** restart or reload of a patched service, on a COPY of the tree
> as it stands on the host at that moment:
>
> ```bash
> # on 215, reading 181 and writing nothing to it
> ssh mcm-api-new 'cd /var/www/prod/default-api && tar -cz --exclude="*.bak-*" dist' \
>   > /tmp/live-dist.tgz
> mkdir -p /tmp/live-replica && tar -xzf /tmp/live-dist.tgz -C /tmp/live-replica
> node scripts/module-load-gate.cjs /tmp/live-replica --service default-api
> ```
>
> Exit 0, or there is no reload. A copy taken before the patch does not count:
> the gate has to load the bytes the process is about to load. The gate contacts
> no host, opens no database and listens on no port — the npm boundary is
> stubbed, everything inside the service's own dist is loaded for real.

**`minter → socket-api → esl-manager`.** The socket-api step must come after the
default-api step that mints the claim. Without it every scope reads as nothing —
noise in `report` mode, and in `enforce` mode **it refuses every supervisor on
the platform**.

- Before `auth-logout-self-only`: **check by hand that no screen still posts
  somebody else's uuid to the logout route.** That cannot be checked from here.
- `AuthController.js` takes D-1 then steps 6 and 7, from live `52f2989a…`.
  **Proven to stack in that order only, and rollback must be exactly reverse or
  it exits 3.**

### Step 4 — socket-api, then esl-manager

`apply-socket-monitor-scope.sh`, `apply-socket-hangup-identity.sh` and
`contact-center-authz/patch_socket_monitor_authz.py`, then `pm2 restart
socket-api`. Then the esl-manager half, then `systemctl restart esl-manager`.

> **The RC1 blocker is reconciled.** `security/esl-monitor-reconcile-20260921`
> is in this release; `contact-center-authz/patch_esl_monitor_queue.py` now
> carries a `RETIRED-` note; and
> `backend-patches/contact-center-authz/tests/verify-monitor-queue-chain.sh`
> applies all three halves to copies of the real live bytes and asserts they
> meet on **one** field. It is in the core gate and passes.
>
> **It is reconciled, not proven live.** `null` (all) and `[]` (none) must stay
> distinct the whole way down. Both `/opt/esl-manager/lib/index.js` and
> `socket-api/dist/src/index.js` were rewritten on 181 **today at 14:03** by
> another session, and the esl-manager file is **newer than its own process**, so
> those bytes are not running. Re-read both before this step.

### Step 5 — recordings, people, and the delete-integrity set

**5** `c2-recordings-scope` → `c2-ai-recap-scope` · **5a** `account-people-truth`
· **5b** `c7-delete-keeps-routing` · **5c** `c14-reserved-role-names` →
**`d6-menu-delete-keeps-routing`** → `d7-queue-delete-cleanup` →
`patch_tenant_client_auth_header.py` → `patch_tenant_internal_auth.py`.

> ### Step 5c — `d6-menu-delete-keeps-routing` goes AFTER cc-authz's queue-series scope
>
> **CORRECTED 22 September 2026, and it is the second package this release lost
> track of.** D6 writes **two** live controllers —
> `controllers/Tenant/TenantController.js` and
> `controllers/Tenant/TenantDepartmentController.js` — and until today
> `DEPLOY-CHAINS` had a row for **neither**, and
> `scripts/prove-deploy-chains.sh` never ran it. The proof reported 360 checks
> and 0 failures **because it had no row to fail**: it had never visited either
> file.
>
> The menu file is the same file `contact-center-authz/patch_tenant_queue_series_scope.py`
> writes at **Step 3**. So the ORDER hands D6 `94401c96`, not the pristine
> `11feac22`, and D6's pin is re-cut to that one position. **Nothing else was
> re-cut**: queue-series edits `callQueueSeries` around line 606, D6 edits
> `ivrDelete` around line 1348, and the `ivrDelete` block still matches by
> content **exactly once** on `94401c96` — measured on **215** against a replica
> of 181's bytes.
>
> | hop | file | before | after |
> |---|---|---|---|
> | Step 3 cc-authz queue-series | `controllers/Tenant/TenantController.js` | `11feac22` | `94401c96` |
> | **Step 5c D6** | `controllers/Tenant/TenantController.js` | **`94401c96`** | **`aec06e54`** |
> | **Step 5c D6** | `controllers/Tenant/TenantDepartmentController.js` | `6e7c1a4b` | **`d5ba3a07`** |
> | **Step 5c D7** | `controllers/CallQueue/CallQueueControllerNew.js` | `b1670511` | **`c84c54b7`** |
>
> **What the omission did.** On deploy day D6 went onto the pristine file at
> 10:49 and `TenantController.js` on 181 is now **`ba9bf891`** — a position the
> ORDER cannot produce. `ba9bf891` is accepted by **nothing** and must not be:
> blessing it would leave queue-series permanently unable to go on.
> D6's other file, `d5ba3a07`, and D7's `c84c54b7` are **on** the order —
> nothing else in the release writes either file — so only the menu half needs
> undoing.
>
> **THE REMEDY FOR 181's CURRENT STATE, and it is six commands in this order.**
> Every md5 below was produced by running this exact sequence on **215**,
> against a replica built from the 22 September read of 181, after reproducing
> 181's current state on it first. Run from the package directories, with
> `DIST=/var/www/prod/default-api/dist` and `ROOT=/var/www/prod/default-api`
> — note D6 takes the **host root**, `/`, because its paths are absolute.
>
> | | command | file | expected before | expected after |
> |---|---|---|---|---|
> | 1 | `bash apply-tenant-report-permission.sh --rollback --root $DIST` | `routers/tenantRoute.js` | `e1edd175` | `37524bfa` |
> | 2 | `python3 patch_queue_scope_guard.py --root $DIST --apply` | `routers/tenantRoute.js` | `37524bfa` | `2d69373d` |
> | 3 | `bash apply-tenant-report-permission.sh --apply --root $DIST` | `routers/tenantRoute.js` | `2d69373d` | `2431c607` |
> | 4 | `python3 patch_d6_delete_keeps_routing.py --root / --rollback` | `Tenant/TenantController.js` | `ba9bf891` | `11feac22` |
> | 4 | (same command, second file) | `Tenant/TenantDepartmentController.js` | `d5ba3a07` | `6e7c1a4b` |
> | 5 | `python3 patch_tenant_queue_series_scope.py --root $DIST --apply` | `Tenant/TenantController.js` | `11feac22` | `94401c96` |
> | 6 | `python3 patch_d6_delete_keeps_routing.py --root / --apply` | `Tenant/TenantController.js` | `94401c96` | **`aec06e54`** |
> | 6 | (same command, second file) | `Tenant/TenantDepartmentController.js` | `6e7c1a4b` | **`d5ba3a07`** |
>
> **Step 2 also moves five other files** — `constants/workdayPermissions.js`,
> `middlewares/WorkdayPermissionGuard.js`, `routers/callQueueRoute.js`,
> `routers/TenantRouter/tenantQueueAlerts.js`, `routers/campaignRoute.js` — each
> pinned to the md5 set for its position, so it will refuse rather than guess.
>
> **Step 4 is the one that needs a word of warning.** D6's **rollback** set is
> deliberately wider than its **apply** set: it still accepts the `11feac22`
> backup 181 is holding, because a backup is evidence of where a file *was*,
> not of where the order says it should have been. `--apply` refuses
> `11feac22`, so the mistake cannot be repeated. If step 4 refuses, **stop** —
> the backup is not the one this package wrote, and nothing after it is safe.
>
> **D7 needs no remedy.** Leave `c84c54b7` where it is.
>
> **How this is prevented rather than corrected.** `docs/deploy-order.json` is
> this list as data, and the live files each package writes are **derived from
> the patcher's own source**, not read off a document. §5c of
> `scripts/prove-deploy-chains.sh` fails the run if a package in this order was
> never driven or a file it writes has no ladder row of its own, with two
> controls on the run's own evidence. `tests/deploy-order-matches-rc2-test.cjs`,
> in `npm run test:core`, compares that file with this section both ways.

> **`default-api` must send the internal-auth header BEFORE `tenant-api`
> requires it.** `default-api/patch_tenant_client_auth_header.py` first, then
> `tenant-api/patch_tenant_internal_auth.py`. In the wrong order every recording
> and voicemail call across the two services 401s.

> **`UserController.js` is an ordering trap, and it is the one that stopped
> Stage 1.** SIX packages want it, in exactly this order, and the md5s below
> were re-measured on 22 September and are proven hop by hop by
> `scripts/prove-deploy-chains.sh`:
>
> | Step | Package | before | after |
> |---|---|---|---|
> | 2 | `c1-settings-privilege` (D-1) | `b346ec06` | `65885209` |
> | 5a | `account-people-truth` | `65885209` | `fbf01b0c` |
> | **5b** | **`c7-delete-keeps-routing`** | **`fbf01b0c`** | **`739699b9`** |
> | **7** | **`c6b/patch_c6b_user_controller.py`** | **`739699b9`** | **`1accce1e`** |
> | **7** | **`c6b/patch_c6b_person_delete_routing.py`** | **`1accce1e`** | **`4f182a38`** |
> | 9 | `c12-service-half` | `4f182a38` | `b0cc3ed9` |
>
> **C7 goes BEFORE both c6b rungs.** Until 22 September C7's accepted set named
> c6b/user as its predecessor while c6b/user's named the bytes before C7, so no
> single ordering satisfied both and the deploy stopped at Step 5b with C7
> refusing exit 3. Both sets are re-cut to the ladder above. Nothing was re-cut
> to make it fit: C7's anchor block and c6b/user's five anchors are disjoint
> regions of the file, each still matching exactly once either way round, and
> the two orders converge on the same `1accce1e`. `c6b/person-delete-routing`
> is LAST of the three either way — its anchor is C7's output and its require
> line is c6b/user's output — and it refuses by name without either.
>
> Each package pins a pre-md5 as a SET, so applying them out of this order WILL
> REFUSE, and that refusal is correct.
> `backend-patches/default-api/tests/pin-set-order-consistency.test.cjs` is in
> `npm run test:core` and fails if any two packages on one live file ever again
> hold accepted sets no single ordering can satisfy.
> `person-office-transfer` already stood down over this file and hands its edit
> on by document.

### Step 6 — the switch chain, in ONE agreed sequence

**C4 → C13 → C14 → C10 group-mailbox → C12 caller-ID-name → C12 room-operators**,
then **one** `systemctl restart fs-xml-api`.

This is the only chain in the release **proven hop by hop**, forward and in
reverse, against a replica of today's live bytes. The numbers are in
`docs/DEPLOY-CHAINS-RC2-2026-09-21.md` §1.

- **C4 before C13 and the switch enforces it**: `patch_routing_options.py`
  refuses (exit 3) a dialplan that does not already carry `MCM_C4_OFFICE_HOURS`.
  Without C4 it would judge every office holiday in UTC — **5½ hours out for the
  104 Asia/Kolkata offices.**
- **C10 goes at 3.5, after C14**, and its patcher enforces that too (exit 3
  without `MCM_C14_SWITCH_POLICY_PARITY`): C14's edit 3 is what puts the
  `voicemail` key on the department record.
- **`default-api/c13-routing-options` goes LAST of the C13 work**, after the
  switch reads it. Without it the office API refuses `routing_options` with a
  400 before the transaction opens; setting it before the switch reads it turns
  three honest read-only previews into three inert controls.
  It is now **hop 6** in `docs/DEPLOY-CHAINS-RC2-2026-09-21.md` §1
  (`dist/services/policyRegistry.js`, `58ffc7c9` → `cde344f5`) and
  `scripts/prove-deploy-chains.sh` §5b proves it — apply, capability present,
  contract test, re-apply no-op, a foreign file refused, rollback. Until this
  release it was named in this bullet and **nowhere else** (audit D-A10), so a
  developer following the byte detail would never have run it.

> **Honest limit, stated by the package itself:** there is still **no patch
> wiring `routing_options` into `build_inbound_dialplan`**. The resolver and its
> test are here; the edit that makes the QUEUE, DEPARTMENT and office branches
> consult it is not written. **Saying "C13 is done on the switch" today would be
> false.**

> **Added 24 Sep 2026 (CA-B2):** rung 7 on the same router file — the switch/caller-id-policy package, `backend-patches/switch/caller-id-policy/patch_caller_id_policy.py`, named in `deploy-order.json` as caller-id-policy (CA-B2/CA-Q10, new 24 Sep 2026): enforces `company_calling_permissions.caller_id.{allow_hidden, allow_office_or_group_number}` at dialplan build, report-first behind `CALLER_ID_POLICY_ENFORCE`, DEPLOYED 24 Sep 07:18:45 (`17ebc912` → `a4a70acb`). Audit: `docs/audits/AUDIT-CA-B2-CALLER-ID-POLICY-2026-09-24.md`.

### Step 7 — C5, then C6

`c5-settings-resolver` → `patch_c5_did_caller_id.py` → `c5-apply-scope`, then the
C6 governed-writer patchers, then the two C6b rungs on `UserController.js`:
`patch_c6b_user_controller.py` (`739699b9` → `1accce1e`) and then
`patch_c6b_person_delete_routing.py` (`1accce1e` → `4f182a38`). Both need
`c7-delete-keeps-routing` from Step 5b already on the file — see the
`UserController.js` table under Step 5.

The resolver goes first: both later steps **refuse** without
`dist/services/settingsResolver.js`, which is **absent on 181 today**, and
`c5-apply-scope`'s test proves the refusal leaves the router untouched.
`patch_c5_settings_resolver.py` must apply **before** `patch_c5_apply_scope.py`.

C6's `patch_c6_did_controller.py` **refuses to run before C5**, by its own test.
`patch_c6_common_helper_release.py` and `patch_c6_cron_purge_release.py` go
**LAST** on `CommonHelper.js` and `CronController.js`: the lane reports eight
other packages name those two files and **none of them pins an md5**, so nothing
will refuse and last is the only safe position. *(Recorded from the lane; this
assembler has not re-counted those eight.)*

Caveats carried from the packages: **the office tier is ASSUMED, not verified**
(`site_policy_sections` held 0 rows across all 82 tenants on 21 Sep, against a
control of 111 live sites), and nine writers of `users.caller_id` are declared
`unaudited` and are **not** fixed.

### Step 8 — C10 voicemail levels and voicemail access

`c1-role-model` mints `voicemail.action.mailbox_listen` (**without it,
listen-grant refuses every voicemail playback for everybody**) → C4 office
policy → C5 resolver → `pin_policy` → `retention_sweep` →
`patch_c6_queue_retention.py` (C6's contact-centre retention, which goes AFTER
C10's, `f0ab7a38` → `7a7b6567`) → ~~`listen_grant`~~
**SKIPPED-BY-DESIGN, see below** → `group_mailbox` (which is step 6's hop 3.5,
not a separate restart) → `c10-voicemail-access` on default-api and tenant-api.

> ### `listen_grant` is SKIPPED-BY-DESIGN, and this is the precondition to undo it
>
> `patch_default_api_voicemail_listen_grant.py` is **not applied in Stage 1**.
> It would apply cleanly; the reason is what it does after it applies.
>
> It puts a bare `RequirePermission(VOICEMAIL_LISTEN_KEY, { when: isVoicemailMedia })`
> on one route. That is a **hard** guard: unlike `RecordingScopeGuard` and
> unlike `VoicemailScopeGuard`, it has no `scopeMode()` and reads no `*_ENFORCE`
> variable, so there is no switch to soften it. And the key exists nowhere.
> Measured on **181**, `mycountrymobile_db.role_features`, 51 rows:
>
> | query | rows |
> |---|---|
> | `permission LIKE '%mailbox_listen%'` | **0** |
> | `permission LIKE '%voicemail%'` | **0** |
> | *positive control* `permission LIKE '%reports%'` | **24** |
>
> The control proves the query shape works, so the two zeros are real absences.
> Applying it and reloading would **refuse every voicemail playback for every
> customer on the platform**. The only thing that mints the key is
> `c1-role-model`'s role-tree migration, and the owner's standing decision is
> that no role migration runs on 181. So this is skipped by design, not by
> accident.
>
> **PRECONDITION TO UN-SKIP IT:** the role-tree migration has minted
> `voicemail.action.mailbox_listen` (or `voicemail.action.listen` — either
> spelling) somewhere it is allowed to land, and that has been read back from
> the database with the same control. Until then, un-skipping it is an outage.
>
> **NOTHING IS LEFT UNGUARDED BY SKIPPING IT.** `c10-voicemail-access`, later in
> this same step, guards the same route and five more, and it is report-first:
>
> | route | what listen-grant would have put on it | what `c10-voicemail-access` puts on it |
> |---|---|---|
> | `GET /media/:uuid/:type/:file_name` (`getMediaFile`) | `RequirePermission("voicemail.action.mailbox_listen")`, hard, when `type === "voicemail"` | `VoicemailScopeGuard("listen", "file")`, report-first |
> | `DELETE /media/delete` (`deleteFile`) | — | `VoicemailScopeGuard("delete", "file")` |
> | `DELETE /api/tenant/.../call-list/delete/:uuid` (`callListDelete`) | — | `VoicemailScopeGuard("delete", "call_uuid")` |
> | `POST /api/tenant/report/history/:uuid` (`callHistoryById`) | — | `VoicemailScopeGuard("listen", "call_uuid")` |
> | the voicemail workflow GET (`voicemailActionGet`) | — | `VoicemailScopeGuard("listen", "call_uuid")` |
> | the voicemail workflow upsert (`voicemailActionUpsert`) | — | `VoicemailScopeGuard("mark_read", "call_uuid")` |
>
> In the live `mediaRoute.js` (`460c4100`, read from 181 on 21 September)
> `catchErrors)(getMediaFile)` appears **exactly once**, at line 29, and that is
> the route both packages anchor on — listen-grant by the whole route
> expression, `c10-voicemail-access` by that same `catchErrors` call. So the
> first row of the table is one route, not two that look alike.
> The key half is not lost either: `voicemailScope.mayListenKey()` accepts
> **both** spellings of the key and folds it into `decideVoicemailAccess`, so
> the moment the migration mints it the grant is read — with a switch in front
> of it, which is the difference.
>
> **What this changes downstream.** `mediaRoute.js`'s ladder in Stage 1 is
> `c2-recordings-scope` → `c10-voicemail-access`, so the position
> `c10-voicemail-access` takes is `b00e2893`, not `c6c9abae`, and both are in
> its accepted set. `scripts/prove-deploy-chains.sh` proves the skipped
> position on a copy and the un-skipped one in the main ladder, so putting the
> rung back needs no re-cut.
>
> **Post-md5s at the Stage 1 position** (measured on 215 against a replica of
> 181's bytes; the chain script asserts all three):
>
> | file | before | after |
> |---|---|---|
> | `routers/mediaRoute.js` | `b00e2893` | **`f1f503c2`** |
> | `routers/tenantRoute.js` | `2431c607` | **`8abe4a6e`** |
> | `controllers/SitePolicyController.js` | `e0623832` | **`8af1e00e`** |
>
> With `listen_grant` un-skipped, `mediaRoute.js` is `c6c9abae` → `731ffd59`
> instead; the other two are unchanged, because listen-grant does not touch
> them.

> **`RETENTION_SWEEP_MODE` is `dry-run` on 181 (`.env:107`) and nothing in this
> release changes that. Never run that job by hand, and never switch it to
> `apply` to test.** Any claim about the retention sweep that does not name
> `RETENTION_SWEEP_MODE` must not be accepted.
>
> **Until `migrations/2026-09-21-voicemail-holds.sql` is deployed, the sweep
> HOLDS every company's voicemail.** That is the fail-safe direction and it is
> deliberate. The migration is additive, has a `.down.sql`, and **has not been
> run anywhere.**

Known divergence left in place: the server resolves PIN rules **nearest-wins**,
the browser module **strictest-wins**; surfaced by `pinMinimumDivergence()`.
`docs/VOICEMAIL-PIN-STORAGE-FINDING-2026-09-21.md` carries three decisions the
owner has not made — see §6.

### Step 9 — C12

`reports clean → migration → install → restart → switch packages`, per
`c12-service-half/README.md` §10, which is now the **only** home of the three
migrations and the two reports. `c12-structure-setups` ships no files any more
and says so in its own README.

Neither report takes a `--fix`: deciding which of two people keeps extension
2001 **is the business's decision, not a script's**.

> **Migration rollback warning:** rolling the C12 migration back *after* people
> have been given extensions through it **loses those extensions**. Roll the
> service back and **leave the columns**.

### Step 10 — order-independent

`crm-integration-api` (two patchers, no pin, single-phase, each verifies its own
anchors and is idempotent).

### Step 11 — SANDBOX ONLY

`c1-role-model`'s role migration, and `c5-apply-scope`'s additive
`apply_scope_runs` migration. `--apply` on the role migration additionally
requires the literal `--i-am-a-sandbox` token **on argv**, because "an
environment variable inherited from a shell is not a decision" (D-9).

> **The owner's standing decision: NO ROLE MIGRATION RUNS ON 181.**
> Until `apply_scope_runs` exists, the apply-scope **undo** answers **503**, and
> that is the correct answer rather than a bug.

Flagged by `c1-role-model` and worth reading before anything in it: the one
shared AGENT role tree grants `barge, hangup, listen, wishper` over `ALL_CALLS`
— **a candidate live exposure.**

### Migrations — which, and who runs them

| Migration | Where | Run by this release? |
|---|---|---|
| `audit-outcome` columns on `company_audit_logs` | MySQL on 181 | **No.** Step 0.1, owner-approved only |
| three C12 structure migrations | MySQL on 181 | **No.** Step 9, after both reports are read by a human |
| `c5-apply-scope` `apply_scope_runs` | **sandbox only** | **No** |
| `c1-role-model` role migration | **sandbox only** | **No** |
| `c10` `2026-09-21-voicemail-holds.sql` | MySQL | **No.** Additive, with a `.down.sql` |

**None of them was run by this assembler, on any host, sandbox or live.**

---

## 3b. ROLLOUT PRECONDITIONS, from the final security audit

Two facts from `docs/FINAL-AUDIT-SECURITY-2026-09-21.md`
(`origin/audit/final-security-20260921`) that govern what may be switched on.
Neither was measured by this assembler; both are recorded as the audit stated
them, and an auditor should retest them before either is acted on.

### e13 (`reports.action.call`) MUST STAY `report`

`c1-guard-dist` step 13 puts `reports.action.call` on sixteen call-report
routes. In **enforce** it would refuse most of **4,108 non-owner users**: nine
of the seventeen `role_features` rows per role have **no `reports` node at
all**, and an absent node reads as REFUSED. It can be flipped only after the
role-tree migration adds the key — which is a **sandbox-only** migration in
this release, and the owner's standing decision is that no role migration runs
on 181.

### FIVE unauthenticated, internet-reachable WRITE routes — OPEN

Live on 181 today and **fixed by no package in this release**:

| Route file | Lines |
|---|---|
| `routers/contactRoute.js` | 71, 75 |
| `routers/videoRoute.js` | 18, 19 |
| `routers/smsV1Route.js` | 71 |
| `routers/smsV1Route.js` — the voicemail-to-email webhook | 41 |

`ucaas-lb.conf:294` proxies **all** of `api2` to `127.0.0.1:3000` with no
allowlist, which is what makes them reachable from the internet.

**Status: IN RC2 since phase 5.** `security/unauth-write-routes-20260921`
(c99f96aa) is merged and brings `public-write-guard` for both default-api and
tenant-api, their patchers and contract suites, the structural sweep and its
control, and `backend-patches/nginx/public-write-routes/`. The earlier wording
here — *"Status: OPEN. Nothing in RC2 closes this"* — was correct when it was
written and is wrong now.

**Deploy order for it, and it is report-first:**

1. Apply `public-write-guard` to default-api, then to tenant-api. Restart each.
2. Leave `PUBLIC_WRITE_GUARD` on **`report`**. Watch the `would-refuse` log for
   a full working day: these routes are called by provider webhooks, and a
   provider that signs differently from what is expected shows up here and
   nowhere else.
3. Only then flip `PUBLIC_WRITE_GUARD` to enforce.
4. **The nginx allowlist goes LAST**, after the guard has been enforcing
   quietly. `backend-patches/nginx/public-write-routes/api2-public-write-routes.conf`
   narrows what reaches `127.0.0.1:3000` at all; putting it in front of a guard
   that has not been watched means a refusal at the edge with no log of who was
   refused.

> **The inbound-SMS webhook still verifies nothing**, guard or no guard,
> because there is no signing secret to verify against. Obtaining it from the
> provider is on the owner-decisions list at §6. Until then a forged `STOP` is
> recorded as a customer's own opt-out.

---

## 4. ENFORCEMENT SWITCHES — every one ships `report`

| Switch | Live on 181 | Flip order and watch period |
|---|---|---|
| `HANGUP_TENANT_ENFORCE` | `report` | **FIRST among the call switches.** Flip only after the hangup-tenant proof has run against real traffic, and watch `would-refuse` for a full working day. **It refuses the AI receptionist's warm transfer TODAY — see 4.1 below. A sender change in another service is needed first** |
| `HANGUP_IDENTITY_ENFORCE` | `report` | **Unblocked by the website change on branch `build/call-control-refused-ui-20260921` once that is deployed** — not before. See the note below the table |
| `CALLCTL_TENANT_ENFORCE` | `report` | After HANGUP_TENANT, same watch period |
| `TRANSCRIPT_TENANT_ENFORCE` | `report` | After CALLCTL_TENANT, same watch period |
| `PUBLIC_WRITE_GUARD` | `report` | Report first, then enforce, then the nginx allowlist LAST. §3 has the order and the reason |
| `MONITOR_SCOPE_ENFORCE` | `report` | Only after HANGUP_TENANT, and only once the socket-api → esl-manager chain is deployed **and pair-tested on one real monitor request**. `MONITOR_SCOPE_MAX_AGE_SECONDS` defaults to 30, floor 5 |
| `ADMIN_SCOPE_ENFORCE` | `report` | **NEVER before D-1 (step 2) and N-1 (admin-scope provenance) are BOTH deployed and pair-tested.** Then only after watching `"reason":"scope"` under real traffic for a full working day |
| `TRANSCRIBE_LOGIN_REMOVED` | unset → report | **New in phase 6 (e30).** The internal credential stops being a bare socket login. Ships unset. Watch `socket-login-removed` in socket-api's log for a **full working day**: it must stay **0**, with `connectionRegister` as the control. Measured on 104.194.8.181: `connectionTranscribe` **0** across every pm2 log, against **31,362** `connectionRegister`. A non-zero count names a consumer nobody has found and the flip must stop |
| `INTERNAL_CALL_ENFORCE` | unset → report | Blocked until the internal secret is ROTATED on both services. Until then it buys the peer test and nothing else, and a peer address is a location, not a credential |
| `INTERNAL_WEBHOOK_ENFORCE` | unset → report | **Leave unset.** `POST /api/update-asr` and `POST /api/v1/callcenter-update-webhook` had no check at all and **who calls them is not established**. Neither handler logs, so the pm2 log cannot show it. Flip only once a report line names the caller |
| `INTERNAL_SOCKET_ENFORCE` | unset → report | After e30's working day. Check first that `grep -rln 3003 /etc/nginx/sites-enabled/` still prints nothing — if anything proxies that port, every browser becomes a loopback peer and the peer test is worthless |
| `INCALL_AUDIT_FAILCLOSED` | unset → report | 24 Sep 2026, e31 (`backend-patches/c1-guard-dist/edits/e31_socket_incall_audit.py`) + `backend-patches/default-api/incall-audit/`. Six loop verbs (call-hangup, call-transfer, park-call, add-call-conf, remove-call-conf, conf-member-control) plus the new `record-control` event (recording pause/resume/start/stop) are audited to `POST /api/internal/audit/incall` before dispatch — except `pause`, which dispatches first and audits in parallel, per contract §3a (`docs/INCALL-AUDIT-CONTRACT-2026-09-24.md`). `resume`/`stop`/that call's `call-hangup` refuse `audit-unavailable` while a pause is unconfirmed, under this same switch. Flip only after a watch day with zero unexpected `would-refuse` / `unreconciled-pause` lines |
| `AUDIT_WRITE_FAILCLOSED` | unset → report | 24 Sep 2026, CA-Q16/CA-B3, `backend-patches/default-api/audit-write-failclosed/`. The general C9 writer, `AuditLogService.record()` itself — every action it records, not only the in-call verbs `INCALL_AUDIT_FAILCLOSED` covers. Report mode (ships unset) keeps the existing silent-`null` behaviour and adds one structured `audit-write: report mode, would have refused {…}` warn line; `enforce` throws `AuditWriteFailed` (`code:"audit-unavailable"`) instead. Of the 13 live call sites, 3 awaited-in-an-Express-handler sites (`CompanyApplyScopeController.apply`/`.undo`, `IncallAuditController.recordIncallAudit`) are converted to a 503 by a new `recordOrRefuse()` wrapper; 5 fire-and-forget sites (`AuditTrail.js`'s finish listener, `inviteRevoke`'s `recordRevoke`, the three recording/voicemail/AI-recap scope guards' `recordRefusal`) are alerted only (`unawaited:true`) — a fire-and-forget caller cannot be refused, only warned; 5 more awaited sites already wrap the call in their own try/catch that swallows any error and lets the write proceed (`DidController.noteLockedCallerIdChange`, `governedWriteGuard`'s two, `governedFieldGuard.recordGovernedField`, `auditSeam.recordC12`) — unaffected, pre-existing "the write went ahead" design. A module-load guard refuses to honour `enforce` at all (stays report, logs once) if its own coverage manifest ever lists an awaited site as uncovered. Flip only after a watch day with zero unexpected `would-have-refused` lines |
| `PERMISSION_ENFORCE` | `report` | Leave. C12 reads it |
| `RETENTION_SWEEP_MODE` | `dry-run` | Leave. Never run by hand |
| `COMPANY_POLICY_LOCK` | `enforce` | Existing |
| `OFFICE_POLICY_LOCK` | absent → code default `enforce` | Existing |

**Every enforcement env switch stays `report` in this release.**

### The call-control edits: deploy ORDER, flip order, and one switch that is blocked

**Deploy order, and it is not the order the switches are listed in:**

1. **The minter first** — `e20 default-socket-internal-sender` on default-api.
   It is what stamps the identity the other two read. A reader deployed before
   its minter refuses everything it is asked about.
2. **socket-api next** — e09, then e14 V2, e16, e18, e21, in that order. Each
   one's patcher refuses if its predecessor is not on the bundle, so the order
   is enforced by the code and not only by this list.
3. **esl-manager last** — e10, then e15 V2, e17, e19.

Every switch above ships `report`. Nothing refuses anything on the day it is
installed.

**Flip order:** `HANGUP_TENANT` first, watch `would-refuse` for a full working
day, then `CALLCTL_TENANT`, watch, then `TRANSCRIPT_TENANT`, watch.

> **`HANGUP_IDENTITY_ENFORCE` is unblocked by the website change on branch
> `build/call-control-refused-ui-20260921`, once that branch is deployed.** It
> was blocked because a refusal arrived at a website that handled neither event
> name, so the caller saw a control that appeared to do nothing. That branch
> adds one listener in `src/context/socket-events-context.tsx`, registered with
> the other domain listeners, for **both** `call-control-refused` and the older
> `call-hangup-refused`. It de-duplicates the pair a hang-up sends, shows the
> server's own `error` sentence through the product's existing toast, and rolls
> back any state a button had already changed. `src/lib/call-control-refusal.ts`
> holds the decision, with unit tests in the core gate.
>
> The call sites handled, all of them read off the branch:
>
> | file:line | Action | What the change does |
> |---|---|---|
> | `src/pages/monitoring/all-calls/index.tsx:322` | end a call | message only — nothing was changed optimistically |
> | `src/pages/monitoring/all-users/index.tsx:249` | end a call | message only |
> | `src/pages/monitoring/department/index.tsx:158` | end a call | message only |
> | `src/pages/monitoring/call-queue/index.tsx:258` | end a call | message only |
> | `src/pages/dashboard/live-dashboard/index.tsx:412` | end a call | message only |
> | `src/pages/auto-dialer/campaign/campagin-summary/index.tsx:1295` | campaign rescue hang-up | message only |
> | `src/components/dialpad/components/dialpad-conference-members-list.tsx:118` | remove a conference member | message only — the list is the switch's, not the screen's |
> | `src/components/dialpad/components/dialpad-merge-list.tsx:158` | merge into a conference | the merge tick is removed again |
> | `src/components/dialpad/components/dialpad-add-user-list.tsx:225` | add to a conference | the person stops showing as added |
> | `src/components/dialpad/components/dialpad-work-list.tsx:249` | transfer a call to your phone | message only |
> | `src/pages/phone/console/stage-column.tsx:1145` | park a call | message only |
> | `src/components/dialpad/components/dialpad-maxi-tab-transcript.tsx:475` | start, stop, resume a transcript | the badge goes back to what it said |
> | `src/components/dialpad/components/dialpad-transcript-manager.tsx:287` | automatic transcript start | the badge goes back, and it is not retried |
> | `src/context/socket-events-context.tsx:3830` | merge two calls from the context | message only |
> | `src/context/socket-events-context.tsx:3891` | prerecorded transcript request | message only |
>
> `call-seperate`, `merge-call` and `conf-member-control` have **no emitter in
> `src/`** (control: the same search finds `add-call-conf` and `park-call`), so
> there is nothing on the website to change for those three. The agent's own red
> hang-up button is **not** on this path: `dialpad-connected-screen.tsx` emits
> nothing, its `onEndCall` reaches `endCall()` in `dialpad-context.tsx:2894`,
> which is JsSIP `session.terminate()` — a SIP BYE. Neither does
> `my-campaigns-list-standalone.tsx`, which emits only `campaign-event-logs` and
> `campaign-preview-contact-list`. Both are listed above the line in older
> copies of this note and are corrected here.
>
> **Before flipping it, all of these must be true:**
>
> 1. The website change is **deployed** to the live front end first — not
>    merged, not pushed. A server that refuses in front of the old bundle is the
>    inert control again.
> 2. An auditor has run the P0 control pairs in `backend-patches/c1-guard-dist/README.md` §5
>    with the switch still unset: every legitimate action still works.
> 3. A refusal has been seen to produce **one** message on the screen carrying
>    the server's own sentence, and the button's state has been seen to go back
>    — the hang-up pair emits both event names, so one action must not say it
>    twice.
> 4. `HANGUP_TENANT` has been flipped first and watched, per the flip order above.
> 5. After flipping, watch socket-api's log for `call-control-refused` for a full
>    working day and report the count, the same watch period as every other
>    switch here. A jump means somebody's real job is wider than their row says.

### 4.1 · Three flip preconditions this document did not carry

**1 · `HANGUP_TENANT_ENFORCE=enforce` refuses the AI receptionist's warm
transfer TODAY, and no patch in this release changes that.**

`POST /api/v1/transfer-call` has exactly one caller on the platform.
`default-api dist/controllers/Ai/AIController.js` `aiTransferCall` (line 4269 of
the 21 Sep 18:30 bytes) forwards `req.body` whole into
`SocketApiService.callSocketApi("transfer-call", "POST", …)`, and the thing that
calls **that** is the AI call agent,
`/opt/mcm-livekit/services/call-agent/agent_runtime/db.py:337`, which sends

```
{"uuid": call_uuid, "type": transfer_type, "value": transfer_value}
```

and nothing else. **Evidence read read-only from 104.194.8.181.** Control for
the search: the same grep for `transfer/call` across `/opt/mcm-livekit` returns
that one file, and `monitor-call` across default-api's and tenant-api's whole
dist returns **zero**, against the control `transfer-call`, which returns
`AIController.js`.

So the legitimate caller sends **no tenant at all**, and under enforce it is
refused with `no-tenant-on-request`. e26 gives the caller a way to say which
tenant it is acting for — a dedicated `acting_for_domain` field, never the
request body — but **teaching the AI agent to set that field is a change in
`/opt/mcm-livekit`, which is another service and another lane.** Until that
sender change is made, an AI transfer stays unstamped and the flip breaks it.

> **Precondition: the sender patch first, then the flip.** Not the reverse.
> **OPEN** — it is not in this release candidate.

**2 · `TRANSCRIBE_LOGIN_REMOVED` needs its own working day before anything else
moves.** e30 removes a login, and the case for it is an absence: `connectionTranscribe`
is **0** across every pm2 log on 104.194.8.181 against a control of **31,362**
`connectionRegister`. An absence measured on one host for one period is not proof
that nothing off-host uses it. Ship it unset, watch `socket-login-removed` for a
full working day, and only then consider `INTERNAL_SOCKET_ENFORCE`.

**3 · The two log fixes and the pm2 purge come BEFORE the rotation, not after.**

e28 (chat-api) and e29 (default-api `SecurityAlertApiService.js`) stop two
statements printing the platform's internal service credential into
world-readable pm2 logs. The order is not a preference:

| | Step | Why it sits here |
|---|---|---|
| 1 | **e28 + e29**, restart chat-api and default-api | While these print, anything else is temporary |
| 2 | **Purge the existing pm2 logs** that already hold the old value | The old credential is in files on disk right now. Rotating does not remove it from them |
| 3 | **Only then rotate** | Rotating first puts the NEW credential into the same two world-readable files **within hours**, and the whole exercise has to be repeated |

`backend-patches/c1-guard-dist/README.md` §8.3.1 has the purge commands and
`exercise/holder-census.py` enumerates every holder to move. Both ladders are
replayed in `scripts/prove-deploy-chains.sh` §1d.

---

## 5. ROLLBACK — the exact reverse

11 → 10 → 9 (**leave the migration columns**) → 8 → 7 → 6 (5 → 4 → 3.5 → 3 → 2 →
1, and C10's rollback wants the **previous step's** post-md5, not the file's
current one) → 5 → 4 → 3 (9 → 8 → 7 → 6 → 5 → 4 → 3 → 2) → 2 → 0.2 → 0.1.

Three things that bite:

- **`c1-guard-dist` rollback MUST be exactly reverse.** Rolling step 6 back while
  step 7 is still on `AuthController.js` **exits 3 and moves no bytes** — correct.
- **A rolled-back file still runs the patched code until the process is
  restarted.** Every rollback needs its restart too.
- **Never roll the C12 migration back** once people have been given extensions
  through it.

---

## 6. OWNER DECISIONS STILL OPEN

### 0. THE INTERNAL SECRET — ROTATE IT. Everything else in this list can wait.

`PRIVATE_CALL_SECRET`, the credential the services use to trust each other, was
**compiled into socket-api's bundle as a fallback**, so it works even when the
environment is empty. It is therefore inside every copy of that bundle,
including the three replicas committed to this repository. It is also a socket
login that bypasses user verification. It has been overdue since the 19–20 Sep
remote-agent incident.

`docs/INCIDENT-INTERNAL-SECRET-IN-REPO-2026-09-21.md` has the full account and
`backend-patches/c1-guard-dist/README.md` §8 has the rotation checklist:
**eleven holders, 38 `.env` backups and 4 `config.lua` backups on 181 carry the
old value.**

> **THE ORDERING TRAP, and it will take socket-api down if it is missed:**
> **SET `PRIVATE_CALL_SECRET` in socket-api's environment and restart it BEFORE
> applying e22.** e22 removes the compiled-in fallback. Apply it first and
> socket-api is left with no credential at all.
>
> e24 and e25 make default-api and tenant-api accept the OLD and the NEW value
> at once, which is what makes a rotation possible without a flag day. They go
> before the rotation, not after.

All three replicas in this repository are now **redacted** with a same-length
placeholder, and `scripts/prove-deploy-chains.sh` §0c proves the placeholder is
the only difference. **Redaction is not rotation.** The secret remains in this
repository's git history on roughly twenty pushed branches of a **private**
repository until the owner decides about rewriting history — and **rotating the
credential makes that question moot**, which is why rotation is the answer and
history surgery is not.

### The other credentials on this branch, also for rotation

- **The inbound-SMS provider's webhook signing secret — OBTAIN IT.** The
  inbound-SMS webhook verifies **nothing**. A forged `STOP` is recorded as a
  real customer's opt-out, and nothing downstream can tell the difference. See
  `docs/PROVIDER-WEBHOOK-VERIFICATION-181-2026-09-21.md`.
- **The FreeSWITCH bearer at `functions.lua:454`** — a live credential, already
  tracked OPEN by this repository's own scanner, now redacted in the committed
  copy. Rotate on 181.
- **The hosted-database password at `switch-live/opt/fs-directory-manager/`
  `config.yaml:7`** — found by the widened scan in this release; reachable from
  anywhere with the URL, so of the redacted three this is the one to do first.
- **The Kamailio database password at `kamailio.cfg:144`** — `@localhost`, and
  also the package default, so lowest of the three; still a live credential on
  a pushed branch.

`backend-patches/switch-live/REDACTIONS.md` records both md5s of each file.

### For whoever patched 181 at 14:03 on 21 September

Neither of these is this release's work, and neither is running. Both should go
back to the person who made them.

1. **The `confctl` patch references `__mcmConfCtl` from a webpack module that
   cannot see it.** Conference mute, hold and add-to-conference will raise a
   static `ReferenceError` the first time they are used.
2. **The 14:02:59 `vmemail` edit to the call router is NEWER than the 14:02:32
   service start**, so the running process does not contain it. The file on
   disk is not the code in memory.

### And then

1. **Deploy approval itself.** Nothing here may be installed or restarted.
2. **The three decisions in `docs/VOICEMAIL-PIN-STORAGE-FINDING-2026-09-21.md`**
   (where the voicemail PIN is stored, and the nearest-wins vs strictest-wins
   divergence between the switch and the browser).
3. **The AGENT role tree granting `barge, hangup, listen, wishper` over
   `ALL_CALLS`** — a candidate live exposure, flagged by `c1-role-model`.
4. **When, and whether, any enforcement switch is flipped**, and who watches the
   `would-refuse` log for the working day each one requires.
5. **Whether the C12 extension collisions are resolved by the business** before
   the C12 migrations run. No script decides who keeps extension 2001.
6. **Where the real TypeScript source of the office-policy feature and the call
   router lives.** Fifteen files on 181 exist only as the deployed artefact.
   `backend-patches/default-api/rescued-dist-only-source/` is a backup, not a fix.
7. ~~**Ten of the sixteen source bundles are not self-contained.**~~ **CLOSED in
   phase 4.** All sixteen now verify as a complete history from an empty
   repository; see §7. Nothing here depends on `97553abac` or `3e4def95` being
   reachable any more, and the core gate checks it with two controls.
8. **Lock down who may publish to NATS.** Every guard in this release sits in
   socket-api, on the path from an HTTP route or a socket event to a NATS
   subject. **A container that publishes to NATS directly does not pass through
   any of it** — it reaches esl-manager's subjects with a payload nobody
   checked. The design answer is §8.6 of the design document, and it is
   **NOT BUILT**. Six containers run on the docker bridge on 104.194.8.181 and
   the internal gate's peer test accepts `172.17.*`, so this is not theoretical.
   **OPEN.** It needs an owner decision about NATS authentication and publish
   rights, not another patch in socket-api.
9. **Three non-esl routes still pass a request body straight through.** e26
   closed the two relay routes that reach an ESL command. These three do not
   reach ESL, which is why they were not in scope, and they were **not** fixed:

   | Route | Reaches |
   |---|---|
   | `publish-event` | NATS, no ESL command |
   | `event-task/update` | NATS, no ESL command |
   | `meeting/update` | NATS, no ESL command |

   They are not a call-control risk on today's reading. They are still
   pass-through, and whether that is acceptable is the owner's call. **OPEN.**
10. **142.93.121.121 was not contacted by this programme, at all.** It is out of
    scope by the standing rule, and no evidence in this release candidate comes
    from it. If anything on that host is believed to be part of this platform,
    that belief has not been tested here. Five earlier tracker rows were
    evidenced against a retired machine and had to be thrown away, which is why
    this is written down rather than assumed. **OPEN.**

---

## 7. PACKAGES THAT FAIL THE STANDARD — listed, not fixed

Rules: **DR** dry-run is the default and writes nothing · **APL** explicit
`--apply` · **BAK** backup in the same step · **IDM** idempotent · **MD5** pins
the target bytes · **RB** rollback exists · **2PH** two-phase md5-verified
rollback · **FOR** a foreign file or tree is refused · **GUARD** carries its own
byte-identical `patch-guard.sh`.

### What phase 3 changed

Nine packages were brought to the standard, and the changes are in
`docs/DEPLOY-CHAINS-RC2-2026-09-21.md` with their md5s.

| Package | Was failing | Now |
|---|---|---|
| `c1-settings-privilege` (D-1) | **2PH**, exit 1 not 3, no `--root` | two-phase md5-verified rollback, exit **3**, `--root <dist>`, pins as a SET with `--accept-md5`, and two refusals that read differently — an ORDERING mistake names the step to roll back and says *do NOT regenerate this patcher* |
| `c1-guard-dist` socket-api (e09) and esl-manager (e10) | **MD5** — no pin against files another session rewrote today | both name **both** bases in `require_md5`; both driven through the whole lifecycle against today's bytes; a trailing comment that breaks no anchor is refused exit 3, with a control |
| `c1-guard-dist` steps 6 and 7 | advisory where D-1 was hard | `require_md5` naming every AuthController position measured today, so the wrong order refuses symmetrically |
| `c7-delete-keeps-routing` | **MD5** — whole-file mismatch was a NOTE | **REFUSAL, exit 3**, against a named set of chain positions, exercised with an acceptance beside it |
| `c14-reserved-role-names` | **MD5** — same | **REFUSAL, exit 3**, same shape, same control |
| `c12-service-half` | pins named only pristine bytes, so step 9 refused itself | `pre_md5` is a SET per file; the state file records the md5 that was **actually** there, so rollback verifies whichever position it ran at |
| `c10-voicemail-levels` listen-grant | pin and anchor both pristine-only | two named route shapes (a genuine **anchor collision** with c2), pin as a SET, `--accept-md5` |
| `c6-governed-writers` | queue-retention pinned C10's pre-audit-fix bytes | `_patchkit` takes one hex or a `{hex: why}` map; the last C6 rollback out now removes the shared `governedWriteGuard.js` |
| `default-api/patch_tenant_client_auth_header.py` | no rollback at all, no `node --check` | every candidate parses before any is written; two-phase rollback |
| `switch/c4-*`, `switch/c13-*` | `--accept-md5 <hex> <file>` made the hex the target | proper flag parsing, both orders tested against today's bytes, pre-fix parser fails the test |

### What phase 4 changed

The four packages §7 listed as STILL FAILING are fixed. Each has a new
`tests/lifecycle.test.cjs` in `npm run test:core`, and
`scripts/prove-deploy-chains.sh` was re-run after every one of them.

| Package | Was failing | Now |
|---|---|---|
| `c10-voicemail-access` | wrote two targets before it checked the third | **Two-phase both directions.** Phase one checks every target and builds every output in a PRIVATE temp tree outside the target, `node --check`ing each; nothing moves until all pass. Its case is the LAST target made foreign: exit 3 and the **whole-tree fingerprint unchanged**, with the untampered replica as the control. The pre-fix patcher was driven as a positive control and does exit 3 while leaving three markers on `mediaRoute.js`, a module installed and a manifest written |
| `contact-center-authz` | **MD5**, **2PH** | Every target pinned to the md5 SET for its position, measured by replaying the order (`prove-deploy-chains.sh` prints the table). Refusal is **exit 3**, and it reads differently for the two mistakes: a later package's marker is **ORDERING** and names the package to roll back; a file that moved is **DRIFT** and asks for the pin re-cut by name. `rollback-queue-scope-guard.sh` verifies all seven targets — present, marked, backup readable and parsing — before restoring one |
| `crm-integration-api` (both) | **MD5**, **2PH** | Both pinned to a SET of two measured positions, exit 3 otherwise. **Order-independence is now measured, not claimed**: both orders were run and both land on `71004832`. Both rollbacks check the backup is pre-patch, holds the control and parses **before** restoring, and the parse probe goes to a scratch `.js` name instead of beside the live bundle |
| `person-office-transfer` | "not in any chain" | **It IS a deployable**, read from the code: a helper, a controller and one route. It stood down from a *different* file. It is now **step 9b**, LAST on `routers/userRoute.js` after `account-people-truth`, pinned to two measured positions, and replayed and rolled back in `prove-deploy-chains.sh` (`2d113c9e` → `d3813123`). Its README states the honest limit: **the route has no caller on any screen** |

`node --check` reads the file EXTENSION, so a `.bak-<stamp>` backup fails it for a
reason that has nothing to do with its syntax. Three rollbacks now copy the
candidate to a `.js` name in a scratch directory first. That trap cost one
debugging round in phase 4 and is written down here so it costs nobody another.

### STILL FAILING — listed, not fixed

| Package | Fails | Why it was not done |
|---|---|---|
| `c1-role-model` | **MD5** | **Confirmed: it ships no patchers at all.** `ls backend-patches/c1-role-model` is `default-api/ migrations/ sandbox/ tests/ README.md` — migrations, a sandbox harness and documents, and nothing to apply to a live tree. Its role migration is **sandbox only** and additionally requires the literal `--i-am-a-sandbox` token on argv. **Use `c1-guard-dist`'s step table as the operative order for that lane** |
| `central-office-policy` | **MD5**, **2PH**, **RB** | **Not touched, on purpose.** It is already live on 181 (deployed 17 Sep) and is not this programme's. Recorded here only so it is not mistaken for done: it has **no automated rollback** — restore by hand from `.bak-central-office-policy-<stamp>` |
| `fs-xml-api/c12-caller-id-name`, `c12-room-operators` | **MD5** at apply, **2PH** | Anchor-matched at apply; md5 verified only at rollback. Both are in the proven switch chain |

### `default-api/c4-office-policy-save` is NOT a deployable

It holds a proof harness, a `prove-the-controls-can-fail.sh` and a schema dump
from 181. **There is nothing to apply.** It does not appear in any deploy order
in this release and must never be added to one.

### FAIL rows first

| Package | Fails | What exactly |
|---|---|---|
| `default-api/c4-office-policy-save` | **everything** | **It is not a deployable package.** It holds a proof harness, a `prove-the-controls-can-fail.sh` and a schema dump from 181. Nothing to apply. It should not appear in a deploy order and does not appear in one above |
| `central-office-policy` | **MD5**, **2PH**, **RB** | Source-file copy, existence checks only, **no automated rollback** (restore by hand from `.bak-central-office-policy-<stamp>`). It predates the dist-patcher rule — and **it is the one package already live** (deployed 17 Sep) |
| `contact-center-authz` — **the fourth patcher only** | **MD5**, **2PH** | `patch_socket_monitor_authz.py` still carries no pin. It is the socket-api half, which waits on `security/hangup-tenant-proof-20260921` for the same reason e14/e15 do (§8), so pinning it today would pin bytes that are about to move. The two **default-api** patchers and the rollback are fixed |
| ~~`c7-delete-keeps-routing`, `c14-reserved-role-names`~~ | — | **Corrected in phase 4's read of this table.** These two were fixed in phase 3 (whole-file mismatch is now a REFUSAL, exit 3, against a named set of chain positions, with an acceptance beside it) and the row above contradicted that. They belong in the passing list |
| `fs-xml-api/c12-caller-id-name`, `c12-room-operators` | **MD5** at apply, **2PH** | Anchor-matched at apply; md5 only verified on rollback. **And their READMEs' post-md5s are wrong for the shipped chain order** — see `DEPLOY-CHAINS-RC2` §1 |
| `c1-guard-dist` (socket-api and esl-manager steps) | **MD5** | Anchor-based, no pin, against two files another session rewrote on 181 today |
| `c5-settings-resolver`, `c5-apply-scope`, `c1-settings-privilege` | **2PH** | Single-phase rollback |
| `switch/c4-*`, `switch/c13-*` | **2PH** | Single-phase against a pinned known-good set. Their own honest limit: *"It does not prove the restored file is what this host was running before anybody touched it — nothing on disk can."* |
| `c1-role-model` | **MD5** | Ships **no patchers at all** — whole-file replacement. This is audit defect D-8, and `c1-guard-dist` is the package written to fix it. **Use `c1-guard-dist`'s step table as the operative order for that lane** |
| `audit-outcome`, `c12-service-half` | **NH** | Carry database migrations and two reports a human must read |

### Rows that pass every rule

`account-people-truth` (per-line md5, two-phase both directions, and **exactly
one hand step — the restart**; its bundled `patch-guard.sh` is byte-identical to
the shared one), `c10-voicemail-levels`, `c10-voicemail-access`,
`c6-governed-writers`, `switch/c14-switch-policy-parity`, `c12-service-half`
(apart from NH), `d6-menu-delete-keeps-routing`, `d7-queue-delete-cleanup`,
`c7-delete-keeps-routing`, `c14-reserved-role-names`, and — **new in phase 4** —
`contact-center-authz`'s two default-api patchers, both `crm-integration-api`
patchers, and `person-office-transfer`.

`c10-voicemail-access` is the model the rest should converge on: its `ACCEPTED`
map names an md5 **per position in the chain**, with a sentence saying which
predecessor produced it, and since phase 4 it is two-phase in both directions.

### Bundles — CLOSED in phase 4

`git bundle verify` on all 16, **run from an empty `git init` repository**:
**16 complete, 0 incremental**. `tests/bundle-twin-drift-test.cjs` finds **0
drifted pairs across the 20 it compares**, and `KNOWN_DRIFT` is **empty**.

**How the eleven pairs were closed.**

*Nine pairs, five default-api packages* — re-exported from worktrees of
`/home/ucaas/UCAAS/mcm-repos/default-api` on host 215. Each worktree was built by
FETCHING the package's own existing bundle (never from a shared checkout's
working tree), the twin's current content was committed on top, and the bundle
re-exported with **no `^prerequisite` exclusion**.

| Package | new tip | commits | bundle |
|---|---|---|---|
| `audit-outcome` | `cb5e3e3` | 45 | 2.1M complete |
| `c14-reserved-role-names` | `c55a4ac` | 45 | 2.1M complete |
| `c5-settings-resolver` | `392b51f` | 39 | 2.0M complete |
| `c7-delete-keeps-routing` | `8c7ef54` | 44 | 2.1M complete |
| `d7-queue-delete-cleanup` | `abaa069` | 47 | 2.1M complete |

Each `.patch` is now **one squashed change against the prerequisite**
(`97553abac`), restricted to the files that package ships a twin for. A
`format-patch` of the whole range re-emits every intermediate commit, including
lines a later commit replaced — which **is** the drift it was meant to fix.

*Two pairs, `crm-integration-api` — **not real drift**.* That package ships the
PRE-FIX copy as `CRMRepository.ts` and the twin as `CRMRepository.fixed.ts`, and
its own test documents that (`FIXED_DEFAULT` / `PREFIX_DEFAULT`). `twinFor` was
comparing the fix against the file the fix changes, so it could only ever report
drift. The mapping is corrected. Its hand-written
`CRMRepository.settings-owner-scope.patch` **had** fallen behind the fixed
copy's wording and was regenerated from the two twins, keeping only the two
hunks in `settings()` — the fixed copy does not carry lane E's
integration-health change, so a whole-file diff would also ask for that to be
removed. `git apply --check` passes against the pre-fix copy.

**The last six incremental bundles** (`c10-voicemail-levels`, `c1-role-model`,
both `c2-recordings-scope` halves, `api-guard-truth`, `c12-service-half`) were
re-exported the same way, from default-api and tenant-api. Content is untouched:
each re-export asserts the tip sha is the one the old bundle carried before it
writes. None of the sixteen is near the ~50 MB ceiling — the largest is 2.4 MB —
so none has to stay incremental and name a prerequisite that lives only on 215.

The drift test now checks bundle completeness itself, from a `git init` scratch
repository (a repository that already holds the prerequisite would pass either
way), with two controls: a deliberately incremental bundle must be reported as
not complete, and a complete bundle of the same repository must not.

**§6.7 is closed.** No package depends on a prerequisite commit that exists only
in `/home/ucaas/UCAAS/mcm-repos` on this machine.

The mcm-repos worktrees were removed and every branch created in them deleted.
`default-api`'s `git status --short` is byte-identical to the 155 lines recorded
before the work began; `crm-integration-api` and `tenant-api` are unchanged.

---

## 8. WHAT THIS RELEASE CANDIDATE DOES NOT CLAIM

### Phase 5: the final release audit's fourteen defects

`docs/FINAL-AUDIT-RELEASE-RC2-2026-09-21.md` on branch
`origin/audit/final-release-rc2-20260921`. Twelve are closed in phase 5, two
are recorded OPEN with the reason rather than quietly dropped.

| ID | P | Disposition |
|---|---|---|
| D-A1 | P0 | CLOSED. No test reads another branch, worktree, scratchpad or shared checkout at run time; `tests/tests-are-self-contained-test.cjs` enforces it with planted controls |
| D-A2 | P0 | CLOSED. The C6 suite loads C10's module from the path its own patcher installs from, pinned to the shipped `79877592`; `tests/test-module-parity-test.cjs` catches a pin that resolves to nothing in this tree |
| D-A3 | P2 | **OPEN, unchanged and honest.** No automated check renders a page at 375 px. `jsdom` is not a dependency of this repository and `node_modules` here is a read-only symlink farm, so adding it is a decision about the dependency list, not a fix a builder should make alone. The suite still prints a loud, self-explaining skip, and §5 of the audit is the only real narrow-viewport evidence this release has |
| D-A4 | P2 | CLOSED. Redacted, same length, both md5s recorded; the scan now has a connection-string pattern, which is what missed it |
| D-A5 | P1 | CLOSED as far as a repository can close it. Redacted; the scanner allowlist still says OPEN because rotation is the owner's and has not happened |
| D-A6 | P2 | See "Comments" below |
| D-A7 | P1 | CLOSED. The gate runs in a fresh clone on any machine. Two C12 suites that need default-api's whole runtime closure declare a counted, printed skip instead of failing |
| D-A8 | P2 | CLOSED. Both stage-B tools derive their path from their own location |
| D-A9 | P1 | CLOSED. The chain proof refuses a work directory it cannot vouch for, with a test that drives a failing `mktemp`; ten other scripts guarded the same way |
| D-A10 | P1 | CLOSED. Hop 6 in DEPLOY-CHAINS §1, §5b in the proof script |
| D-A11 | P2 | CLOSED. Both preconditions are in the byte-detail document now, and §4's contradiction is corrected in place |
| D-A12 | P2 | CLOSED. Every count re-measured; the documents say which phase each figure came from |
| D-A13 | P1 | CLOSED. The MySQL harness is in the gate, running where docker is and declaring a counted skip where it is not, with its no-server half running everywhere |
| D-A14 | P2 | **OPEN, and correctly qualified by the auditor.** Five enabled wizard tabs were not reached by a 40-key Tab walk on the department editor, but the harness also logged `data-state=inactive`, so they may be deliberately inert while step 1 is invalid. Separating the two needs someone driving the wizard with a keyboard. Not asserted as a defect, not closed as a non-defect |

**Comments (D-A6).** The rule is one line. 527 multi-line blocks were added to
`src/` by this programme. It is a large, mechanical change to files that
`tsc -b`, the core gate and `vite build` all depend on, and the audit itself
says it "may be a WONTFIX the owner is happy with" because no one has recorded
a decision to change the rule. **Status: OPEN, with the count, for the owner.**
Nothing was hand-edited: a behaviour-neutral rewrite would have to be scripted
and proved byte-identical in output, and this phase chose the P0/P1 defects and
the three security merges over it.

- **`socket-api` and `esl-manager`: first hop proven; e14/e15 V2 + call-control
  pending merge.** Their first hops (e09, e10) are proven on today's bytes, with
  pins and a refusal test. The revised e14/e15 are final on
  `security/hangup-tenant-proof-20260921` (tip `3de48220`), but
  `security/call-control-tenant-proof-20260921` is extending the same edits, so
  the two merge together and neither is in this branch. Pinning those hops today
  would pin bytes that are about to move. **Phase 4 merged nothing.**
- **The five unauthenticated write routes are OPEN.** Nothing here closes them.
  `security/unauth-write-routes-20260921` is still in flight and is **not** in
  this branch; the coordinator merges it next.
- **`person-office-transfer`'s route has no caller.** It is step 9b and it works,
  but no screen calls it, so deploying it does not stop the edit drawer saying it
  moved somebody. That is `HANDOVER-update-refusal.md`, and it is unwritten.
- ~~Eleven `.patch`/twin pairs drifted and ten incremental bundles.~~ **Closed in
  phase 4** — §7.
- **Nothing is deployed.** Every md5 from 181 was read read-only, and three of
  the live files were written **today by a session that is not this one**. They
  will move again before deploy day. Re-run
  `bash scripts/prove-deploy-chains.sh` after re-reading them.
- **`docs/PLATFORM-MAP.md`, not memory, is the authority on hosts.**

## 8b. THE CHAINS ARE PROVEN — what that means and what it does not

`bash scripts/prove-deploy-chains.sh` is new in phase 3 and is **the script the
owner's developer re-runs on deploy day**, after re-reading 181 and re-cutting
the pins. It exits non-zero on any mismatch.

- **323 checks, 0 failures** (phase 6; 227 in phase 3, 233 in phase 4, 299 in phase 5), on host 215, against a dated read-only copy of
  181 taken on 21 Sep at 18:06 and 18:30 UTC.
- It replays the **whole consolidated deploy order** on ONE replica —
  40-odd hops across `default-api`, `tenant-api` and `crm-integration-api` —
  records the md5 before and after every hop, `node --check`s every patched
  `.js`, and then runs **59 rollbacks in exact reverse**.
- After the rollbacks the replica is **byte-for-byte** the copy it was built
  from, with **no installed file left behind**.
- Dry runs are checked with a **whole-tree fingerprint**, not just the file
  they edit.
- The module-load and symbol harness runs on the **FULLY patched tree**, not per
  package, because `RequireWorkdayPermission` throws at **module load** on an
  unknown key: a package that is fine alone can still stop the API from
  starting once the routers are on too.
- It re-runs the switch chain through `run-switch-chain.sh` and the C4/C13
  argument-order test.

**It does not prove anything about 181.** It proves that these patchers, in
this order, against these bytes, produce these bytes and undo cleanly. The live
files will move; the numbers are a photograph.

---

## 9. What an auditor should check first

1. Re-run every command in §2 and compare exit codes. **The planted-error
   control matters most: a compiler that is not there exits 0 against nothing.**
2. Confirm the 221 registrations in `scripts/test-core-regressions.mjs` are the
   union and that nothing a lane added was dropped.
3. Confirm the conflict-marker zero **with its control**, not on its own.
4. Re-run the switch chain from `docs/DEPLOY-CHAINS-RC2-2026-09-21.md` §1 against
   a fresh read of 181 and check the seven md5s still reproduce. They will not,
   if anybody has patched the router since.
5. Read `tests/bundle-twin-drift-test.cjs`'s `KNOWN_DRIFT` list and decide which
   lane owns each re-export.
6. Check the `settings-resolver.ts` ruling held: `ruleNodePath`, **no fallback**,
   and parity at 2696 with the bare-key mutant failing.
