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

**Still outstanding, and NOT in RC2:**

- `security/hangup-tenant-proof-20260921` — e14/e15 are being revised after the
  final security audit bounced the hang-up fix as OPEN.
- `security/unauth-write-routes-20260921` — the five unauthenticated write
  routes below. Started, not final.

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

| Command | Exit | Note |
|---|---|---|
| `bash scripts/prove-deploy-chains.sh` | **0** | **New in phase 3.** 227 checks, 0 failures: every chain forward, 37 rollbacks in exact reverse, the replica byte-for-byte back |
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
prove-deploy-chains.sh = 0   227 checks, 0 failures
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
`workday-permission-guard` → `call-queue-duty-route` → **`auth-monitor-claims`
(the minter)** → `auth-logout-self-only` → `admin-scope-provenance` →
`admin-scope-route-rules` → `tenant-report-permission`, restarting default-api
after steps 4, 5, 6, 7.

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

`c2-recordings-scope` → `c2-ai-recap-scope` → `account-people-truth` →
`c7-delete-keeps-routing` → `c14-reserved-role-names` →
`d6-menu-delete-keeps-routing` → `d7-queue-delete-cleanup`.

> **`default-api` must send the internal-auth header BEFORE `tenant-api`
> requires it.** `default-api/patch_tenant_client_auth_header.py` first, then
> `tenant-api/patch_tenant_internal_auth.py`. In the wrong order every recording
> and voicemail call across the two services 401s.

> **`UserController.js` is an ordering trap.** Four packages want it —
> `c1-settings-privilege` (step 2), `account-people-truth`,
> `c7-delete-keeps-routing` and `c12-service-half`. Each pins a pre-md5, so the
> second to apply WILL REFUSE, and that refusal is correct. Apply one, re-read
> the file, re-cut the next patcher's anchors and pin, continue.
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

### Step 7 — C5, then C6

`c5-settings-resolver` → `patch_c5_did_caller_id.py` → `c5-apply-scope`, then the
C6 governed-writer patchers.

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
policy → C5 resolver → `pin_policy` → `retention_sweep` → `listen_grant` →
`group_mailbox` (which is step 6's hop 3.5, not a separate restart) →
`c10-voicemail-access` on default-api and tenant-api.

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
allowlist, which is what makes them reachable from the internet. A lane for
them has started on `security/unauth-write-routes-20260921`. **Status: OPEN.**
Nothing in RC2 closes this, and RC2 must not be read as if it did.

---

## 4. ENFORCEMENT SWITCHES — every one ships `report`

| Switch | Live on 181 | Flip order and watch period |
|---|---|---|
| `HANGUP_TENANT_ENFORCE` | `report` | **FIRST among the call switches.** Flip only after the hangup-tenant proof has run against real traffic, and watch `would-refuse` for a full working day |
| `MONITOR_SCOPE_ENFORCE` | `report` | Only after HANGUP_TENANT, and only once the socket-api → esl-manager chain is deployed **and pair-tested on one real monitor request**. `MONITOR_SCOPE_MAX_AGE_SECONDS` defaults to 30, floor 5 |
| `ADMIN_SCOPE_ENFORCE` | `report` | **NEVER before D-1 (step 2) and N-1 (admin-scope provenance) are BOTH deployed and pair-tested.** Then only after watching `"reason":"scope"` under real traffic for a full working day |
| `PERMISSION_ENFORCE` | `report` | Leave. C12 reads it |
| `RETENTION_SWEEP_MODE` | `dry-run` | Leave. Never run by hand |
| `COMPANY_POLICY_LOCK` | `enforce` | Existing |
| `OFFICE_POLICY_LOCK` | absent → code default `enforce` | Existing |

**Every enforcement env switch stays `report` in this release.**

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

- **227 checks, 0 failures**, on host 215, against a dated read-only copy of
  181 taken on 21 Sep at 18:06 and 18:30 UTC.
- It replays the **whole consolidated deploy order** on ONE replica —
  40-odd hops across `default-api`, `tenant-api` and `crm-integration-api` —
  records the md5 before and after every hop, `node --check`s every patched
  `.js`, and then runs **37 rollbacks in exact reverse**.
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
