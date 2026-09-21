# Release candidate RC2 — customer account programme

**Branch** `release/customer-account-rc2-20260921` · **Base**
`origin/release/customer-account-rc1-20260921` @ `69847be1`
**Assembled** 21 September 2026 on host **215** (this build machine).
**Status: TESTED.** Not CONFIRMED, not MERGED, not DEPLOYED.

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

**Still outstanding:** `security/governed-writers-final-20260921` (five more
writers of locked settings, based on `57d364c0`). The coordinator has not
declared it final. **RC2 does not include it.**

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
| `npm run test:core` | **0** | After every one of the eight merges, and after every change since |
| `npx tsc -b --force` | **0** | |
| *planted type error control* | **1**, `TS2322` | The compiler is real, proved on the assembled tree **before** trusting any green |
| `npx eslint .` | **0 errors** | 101 warnings |
| `npx vite build --mode unified` | **0** | To a scratch `--outDir`, and once to the local gitignored `dist/` for the browser tests. Never to a deployed dist |
| `npx playwright test --project=mocked` | **0** | **16 passed.** RC1 had 13 with 3 failing; the three are fixed |
| 82 python suites under `backend-patches/` | **27 × 0, 55 × non-zero** | All 55 are **environmental**: 46 import switch-host modules (`pymysql`, `queue_exit`, `ua`, `dialplan_service`) and 9 require a live-file path argument they were not given. **Every suite belonging to this programme passes** |
| `bash scripts/scan-for-secrets.sh` | **0** | Its own planted private-key, bearer-token and cloud-key controls all fired. One pre-existing allowlisted item remains OPEN |
| Conflict markers | **0** | With a control: the same sweep finds 3 markers in a planted file |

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
7. **Ten of the sixteen source bundles are not self-contained.** They are
   incremental against prerequisite commit `97553abac` (default-api) or
   `3e4def95` (tenant-api). Both exist **only** in `/home/ucaas/UCAAS/mcm-repos`
   on 215. If 215 were lost, those ten bundles could not be applied anywhere.

---

## 7. PACKAGES THAT FAIL THE STANDARD — listed, not fixed

Rules: **DR** dry-run is the default and writes nothing · **APL** explicit
`--apply` · **BAK** backup in the same step · **IDM** idempotent · **MD5** pins
the target bytes · **RB** rollback exists · **2PH** two-phase md5-verified
rollback · **FOR** a foreign file or tree is refused · **GUARD** carries its own
byte-identical `patch-guard.sh`.

### FAIL rows first

| Package | Fails | What exactly |
|---|---|---|
| `default-api/c4-office-policy-save` | **everything** | **It is not a deployable package.** It holds a proof harness, a `prove-the-controls-can-fail.sh` and a schema dump from 181. Nothing to apply. It should not appear in a deploy order and does not appear in one above |
| `central-office-policy` | **MD5**, **2PH**, **RB** | Source-file copy, existence checks only, **no automated rollback** (restore by hand from `.bak-central-office-policy-<stamp>`). It predates the dist-patcher rule — and **it is the one package already live** (deployed 17 Sep) |
| `contact-center-authz` (all four patchers) | **MD5**, **2PH** | **No `EXPECTED_MD5` anywhere.** Safety is backup + `node --check` + marker idempotence only |
| `crm-integration-api` (both) | **MD5**, **2PH** | No pin; single-phase |
| `person-office-transfer` | **MD5**, **2PH**, **NH** | Anchor-based, no whole-file pin; single-phase; hands a whole `UserController.update` edit to another lane by document |
| `c7-delete-keeps-routing`, `c14-reserved-role-names` | **MD5** | Whole-file mismatch prints a **NOTE, not a refusal**. Only the anchor block is a hard pin |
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
(apart from NH), `d6-menu-delete-keeps-routing`, `d7-queue-delete-cleanup`.

`c10-voicemail-access` is the model the rest should converge on: its `ACCEPTED`
map names an md5 **per position in the chain**, with a sentence saying which
predecessor produced it.

### Bundles

`git bundle verify` on all 16: **6 complete, 10 incremental** against a
prerequisite commit (see §6.7). `tests/bundle-twin-drift-test.cjs`, new in this
release and registered in the core gate, finds **eleven `.patch`/`src/` twin
pairs that have parted company** across six packages — the two already known
(`c14-reserved-role-names`, `audit-outcome/default-api-c9-followup`) and nine
that were not. They are carried in a dated `KNOWN_DRIFT` list that **fails the
moment a pair is fixed and its line is not deleted**, so the list cannot outlive
the problem. **Re-exporting each bundle needs its owning lane and a backend
worktree; this assembler did not do it.**

---

## 8. WHAT THIS RELEASE CANDIDATE DOES NOT CLAIM

- **Only the `dialplan_service.py` chain was replayed end to end.** The other six
  multi-package chains are ordered from the packages' own pins, markers and
  tests. `docs/DEPLOY-CHAINS-RC2-2026-09-21.md` marks each one.
- **`security/governed-writers-final-20260921` is not in it.**
- **Nothing is deployed.** Every md5 from 181 was read read-only, and three of
  the live files were written **today by a session that is not this one**. They
  will move again before deploy day.
- **`docs/PLATFORM-MAP.md`, not memory, is the authority on hosts.**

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
