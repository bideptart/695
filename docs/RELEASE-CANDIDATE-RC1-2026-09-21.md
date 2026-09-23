# Release candidate RC1 — customer account programme
**Branch** `release/customer-account-rc1-20260921` · **Base** `origin/integration/customer-account-20260921` @ `919271c2`
**Assembled** 21 September 2026 on host **215** (this build machine). **Status: TESTED.** Not CONFIRMED, not MERGED, not DEPLOYED.

---

## THE STANDING RULE — read this before any backend step

**Production `dist` is hand-patched and is AHEAD of every source repository.**
On 181 there are 52 compiled files carrying `MCM_*` hand-patch markers across 31
distinct markers. Several of those fixes exist in **no** repository: the
rate-limit allow-list, the master-OTP allow-list, the IP allow-list, the
recording-playback fix, and the `MCM_LOGOUT_PRIVILEGE_GATE_V1` sign-out gate.

Therefore:

> **Deploy by dist patchers ONLY. Never rebuild `default-api`, `tenant-api` or
> the call router from source and redeploy.** A `npm run build` of default-api
> from any branch silently deletes live security controls, with no failing test,
> no diff to review and no marker left to grep for.

Two more rules that follow from it:

- **Installing files is not deploying.** Nothing in this document takes effect
  until the service is restarted, and every restart is a separate,
  owner-approved step. After each one, prove it: the **process start time must
  be NEWER than the file mtime**.
- **A patcher that refuses is working.** Every md5 refusal below is the design,
  not a fault. Re-read the live file, re-cut the anchors, re-run the package's
  own contract test — never force past it.

**DEPLOY IS NOT APPROVED.** Nothing in this release candidate has been
installed, restarted, migrated or backfilled on any host.

---

## 1. What was merged

Twelve lane branches, each merged with `--no-ff` and committed separately, in
the order the brief set.

| # | Branch | Tip | Merge commit |
|---|---|---|---|
| 1 | `build/c11-route-guards-20260921` | `cddb315d` | `756f02a0` |
| 2 | `build/ci-and-browser-tests-20260921` | `b42b834a` | `f895d54d` |
| — | *(integration fix: S0-6 guard on seven apply scripts)* | — | `53ffae89` |
| 3 | `security/api-guard-truth-20260921` | `12cbb1c5` | `7bbf19de` |
| 4 | `build/c7-siblings-20260921` | `0e23c2da` | `c7c95431` |
| 5a | `security/c2-recordings-wiring-20260921` | `ef0041bc` | `39707cb4` |
| 5b | `build/c1-screens-wiring-20260921` | `0cc79002` | `fbfb4350` |
| 5c | `security/c1-c2-c3-audit-fixes-20260921` | `1147e3b1` | `64bb1013` |
| 6 | `build/c4-c13-audit-fixes-20260921` | `8af5643e` | `2dd001ae` |
| 7 | `build/c5-audit-fixes-20260921` | `808c6c3b` | `83fbbb9e` |
| 8 | `build/c10-voicemail-levels-20260921` | `7ef90b1d` | `a5b26381` |
| 9 | `build/account-people-audit-fixes-20260921` | `d3996805` | `8e39e09c` |
| 10 | `build/c12-deployable-20260921` | `67bd73da` | `9e69961f` |
| — | *(product fix: company-policies wording)* | — | `5a7c35cd` |

Merge 5c was taken at `1147e3b1`, re-fetched immediately before the merge as
instructed; it had moved on from `8ddf2122` to gain `backend-patches/c1-guard-dist/`.

**Deliberately NOT merged:** lanes J/Q (Main Line — dropped by the owner),
`integration/all-lanes-20260920`, `build/section-07-incall-*`, and every
`docs/*` and `audit/*` branch (audit documents are gathered separately).

---

## 2. Conflicts, and how each was resolved

### The recurring one
`scripts/test-core-regressions.mjs` conflicted on **every single merge**. It was
resolved to **the UNION, every time**. After each merge two things were checked:
every registered path still exists on disk, and no registration that a lane had
added had disappeared. The registration set grew monotonically from **114** on
the base to **212** after merge 8, and no entry was ever lost.

### Resolved by reading both hunks

| File | Collision | Resolution |
|---|---|---|
| `backend-patches/default-api/audit-outcome/patch_audit_outcome.py` | C7 cherry-picked C9 and **extended** it (reason capture, redaction, 4xx recording) but had **dropped `--rollback`**, which the integration branch had added for audit defect D-2 | **Neither side wholesale.** C7's extended edits kept, and the integration branch's `rollback()`, its `glob` import, its docstring, its `--rollback` flag, its mode line and its dispatch all restored on top. Verified: `py_compile` 0, `--help` lists `--rollback`, and a dispatch control against a scratch root refused correctly with **exit 10**, writing nothing |
| `backend-patches/default-api/audit-outcome/README.md` | Both sides rewrote it | C7's (which carries the C9 review) kept as the base; the integration branch's `--rollback` bullet restored into it |
| `.../audit-outcome/{apply-audit-outcome.sh, apply-audit-outcome-columns.sh, src/middlewares/AuditTrail.ts}` | add/add | C7's later versions taken; all six of C7's rule-set exports confirmed still present (wrapped by `recordingRejections`), and the S0-6 guard re-applied to the two shell scripts afterwards |
| `src/pages/admin-settings/roles/role-names.ts` | C7 added a real `resolvedRoleKey` re-export, but its comment said "the five names" while the array below has four | **Both intents kept**: C7's export, with the integration branch's accurate four-name comment. C7's stale count was not propagated |
| `src/lib/reserved-role-names.ts` | add/add; ours a strict superset, but C2's exported `reservedRoleNameMessage`, which ours had **renamed** to `reservedRoleNameRule` | Superset kept. The rename was confirmed deliberate (it is in the C14 patch) and the two functions confirmed identical but for a `.trim()`. The one stale caller, `src/lib/per-company-role-tree.ts`, was rewired — **type drift between lanes, fixed as integration** |
| `src/pages/admin-settings/roles/add-new-role/schema.ts` | C1 used `reservedRoleName` + the removed name; HEAD used `roleNameRefusal` | HEAD's kept because it **subsumes** C1's intent (reserved names *and* homographs); the dead import removed |
| `.gitignore` | The older lane re-added `package-lock.json` to the ignore list; the CI lane **commits** it | The CI lane wins — `package-lock.json` is tracked and `npm ci` cannot run without it. Both new blocks (Playwright output, c1-guard-dist live-bytes) kept |
| `backend-patches/default-api/rescued-dist-only-source/README.md` | Two lanes rescued into one directory and each wrote the whole README | **No filename overlapped**, so the file union was automatic and **no live file was rescued twice — no md5 comparison was needed**. Both accounts kept in one document, with a header saying so |
| `src/pages/.../departments/new-department/add-members.tsx` | C1's `membership_role` column vs C12's `member_kind` column | **Keep both**, as two separate columns — exactly the one keep-both C12 predicted |
| `src/pages/admin-settings/roles/admin-scope/index.tsx` | Both lanes fixed the same honesty note | The incoming one taken: it extracts the sentence to `ADMIN_SCOPE_RECORDED_NOTE`, which is test-pinned and carries the dated measurement |
| `src/pages/.../add-users/setup-options/index.tsx` | HEAD said "There is no button to send it again yet"; the incoming lane said there is one | **Checked, not trusted.** The Resend button genuinely exists in `people/legacy-list.tsx` and is wired to a mutation, so HEAD's sentence was stale. Incoming wording taken |
| `src/pages/admin-settings/company/office-policy.tsx`, `people-screen.tsx`, `new-site-steps/index.tsx` | Independent import blocks / a comment | Union |

### Integration breakage found and fixed

- **S0-6 guard, seven scripts** (commit `53ffae89`). The CI lane was cut from
  `main` and guarded the 62 `apply*.sh` that existed there; the integration
  branch carried seven more it had never seen, and the gate named them. All
  seven already parse `--apply` themselves and default to `--check`, so they
  were declared `'native'` and the guard inserted directly below their shell
  options line. Each re-checked with `bash -n`; the inserter run twice to prove
  a no-op. Later merges brought **eleven more** (nine in `c1-guard-dist`, plus
  `c1-settings-privilege` and `account-people-truth`), all guarded the same way.
  The gate now reports **80 apply scripts dry-running with no flag**, with the
  known-bad fixture still flagged as its control.
- **The marker test read prose as code.** `tests/patch-marker-rollback-test.cjs`
  scraped quoted `.js` paths from a patcher's whole text, including its
  docstring — so five rollbacks were asked to restore files their patcher
  explicitly says it does **not** touch. Write targets are now read from the
  code. Two controls were added so this cannot blind the test: a file named only
  in a docstring is not a target (0.9), **and a real uncovered target in the
  code of the same docstring-carrying patcher is still caught (0.10)**.
- **C10's feature-table entries adopted the C5-fix structure** (the append-only
  agreement): three settings homes now use `inSettings()`, which supplies the
  `settingsPath`/`compare` the C5 fix requires. C10 also introduced the first
  feature with **no person level** (`voicemail_pin_policy` — the admin sets the
  rule, the person sets the PIN), so the "has at least one home" invariant is
  now asked of the person level, and asked **both ways**, so a person-level
  feature still cannot arrive with no home.
- **One wording, one home.** `ring-and-voicemail-group.tsx` had the
  "Available after the next release." sentence typed out; it now renders
  `NOT_YET_LABEL`, which exists precisely so screens cannot each write a softer
  version.

### Four cross-lane fixes made while completing merge 10

Only an assembled tree could show these:

1. **The static patch-marker test judged the account lane's multi-step patcher
   by a single-marker text rule.** That package is now exempt **only while its
   own behavioural patcher test exists and is registered in the core gate** —
   an exemption that expires by itself.
2. **`backend-patches/account-people-truth/apply-dist.sh`** now declares the
   shared dry-run guard as `'native'`.
3. **The C5 audit fix and C10 disagreed on what `resolveSetting` is handed.**
   C5 read a person's value at its storage path; C10 hands the resolver a blob
   keyed by feature — so a person's voicemail-to-text choice was ignored and
   tagged "company". The resolver now tries the path, **then** the feature key.
   (voicemail-cascade 72/72, resolver parity 1741/1741, the three protected
   apply suites untouched.)
4. **The room rule check compared C12's deny-list by searching for the word
   "operator"**; it now reads the list.

Plus a self-expiring `KNOWN_STALE` exception in
`tests/backend-patch-paths-test.cjs` for one stale pointer inside the
byte-pinned twin `src/lib/extension-pool.ts` — it fails the moment it is no
longer needed.

### The one product fix (approved)

`src/pages/admin-settings/company/company-policies.tsx` carried two
customer-visible strings naming the reference platform. Both reworded
neutrally. The integration branch's static no-competitor-name test had its
scope extended to UI strings in `src/`, and that file removed from its
inherited exception list, so the fix is held in place by a test.

---

## 3. Follow-ups the lanes asked for

| | Asked | Done? |
|---|---|---|
| (a) | `checkRoster(null, …)` → `checkRoster(groupId \|\| null, …)` once C1 is merged | **DONE.** `groupId` is in scope on that screen and is now in the query key too |
| (a) | Pass `person={data}` to `BasicInformation` | **DONE.** The component already accepted an optional `person`; the call site never passed it |
| (b) | Numbers-list `describeDestination`: pass `office_routed` if the C13 capability is reachable, else leave the cautious branch | **NOT DONE — cautious branch left, deliberately.** `office_routed` means "this office has a main-line route", and the owner **dropped the Main Line** from this release (lanes J/Q excluded), so there is no reachable fact to pass. `useGetSite()` returns the site rows only. Over-warning is the safe direction; the screen keeps saying "callers hear an error" |
| (c) | The screens lane's conditional comparison of its room wording against C12's `src/lib/room-operators.ts` must now run for real and pass | **DONE and PASSING.** `src/lib/room-operators.ts` is present, `ROOM_MEMBER_NOTE` is rendered by the department picker, and the check passes in `tests/c12-screens-test.cjs` |
| (d) | Adopt `useRebasedSave` on the Phone and Greetings personal screens **only if small and mechanical** | **NOT DONE — recorded as open, deliberately.** It is not mechanical. Unlike the notification screen, both wrap their save in an isolation guard (`buildAccountSave` + a `guarded` value + a `describeRestored` toast). The hook takes over the re-read and rebase, so `buildBody` would receive the **rebased** value and the existing isolation check would then be running against something different. Getting that wrong means one section's save erasing another — the exact bug the account lane exists to prevent. This needs the account lane's author |

---

## 4. Exit codes — every gate, read directly, host 215

| Command | Exit | Note |
|---|---|---|
| `npm run test:core` | **0** | Run after every one of the twelve merges; final run on `5a7c35cd` |
| `npx tsc -b --force` | **0** | |
| *planted type error control* | **non-zero (2)** | The compiler is real. Proved **before** trusting any green, on a fresh worktree, with `TS2322` reported against a planted file. (`tsc -b` returns 1 for build errors; `tsc -p`, the form the brief named, returns 2.) |
| `npx eslint .` | **0 errors** | 101 warnings. The CI lane took errors to zero and they are **still** zero |
| `npx vite build --mode unified` | **0** | Never to the deployed dist |
| `npx playwright test --project=mocked` | **1** | **10 passed, 3 failed** — see open items. Browsers are installed; the run is real |
| 73 python suites under `backend-patches/` | **24 × 0, 49 × non-zero** | All 49 are **environmental**: they import switch-host modules (`queue_exit`, `ua`, `dialplan_service`, `pymysql`) or read `/opt/fs-xml-api-1.2.5/…`. **Every suite belonging to this programme passes** — C4, C10, both C12 switch packages, both C13, and central-office-policy |
| `bash scripts/scan-for-secrets.sh` | **0** | Its own planted bearer-token and cloud-key controls both fired. One pre-existing allowlisted item remains OPEN |
| Conflict markers | **0** | With a control: a planted marker file in the same sweep **was** found, so the zero is a reading and not a broken search |

`node_modules` note: the shared `/home/ucaas/mycountrymobile-web/node_modules`
has no Playwright, so it was **not** written to. A per-entry symlink farm was
used for the merges (with its own `.tmp`, so `tsc -b` could not pollute the
shared tree), then replaced by a real `npm ci` **inside this worktree** for the
browser tests.

---

## 5. ONE CONSOLIDATED BACKEND DEPLOY ORDER

Built by reading every package README this programme added or changed. Hosts:
**181** = `104.194.8.181` (`ssh mcm-api-new`) — default-api, tenant-api,
socket-api, esl-manager, fs-xml-api, crm-integration-api all live there. **215**
is the build machine only.

Restart commands differ by service: `pm2 restart <name>` for default-api,
socket-api, crm-integration-api; **`systemctl restart esl-manager`** and
**`systemctl restart fs-xml-api`** — `esl-manager` is systemd and will **not**
appear in `pm2 list`.

Flags: **DR** = dry-run is the default · **MD5** = pins the target bytes and
refuses on mismatch · **2PH** = two-phase rollback (verifies every backup
*before* restoring any file) · **NH** = no hand steps other than the restart.

### Phase 0 — already live (context, nothing to do)
`central-office-policy` was deployed on 181 on **17 September 2026**. It is the
office tier that C4, C5 and C10 build on. `OFFICE_POLICY_LOCK` is absent from
`.env`, so the code default `enforce` applies; `COMPANY_POLICY_LOCK=enforce`
(`.env:74`). Note for planning: `site_policy_sections` still held **0 rows
across all 82 tenants** on 21 Sep, so **no office refusal has ever been
exercised against anything real**.

### Phase 1 — the audit floor (everything else depends on it)

| Step | Package | Host / service | DR | MD5 | 2PH | NH |
|---|---|---|---|---|---|---|
| 1.1 | `default-api/audit-outcome` — `apply-audit-outcome-columns.sh --apply` | **MySQL** `mycountrymobile_db` | ✅ | n/a | ✅ (SQL dump) | ❌ migration |
| 1.2 | `default-api/audit-outcome` — `apply-audit-outcome.sh --apply` | default-api dist | ✅ | ✅ 3 files | ✅ | ❌ restart |

**Columns BEFORE files, and the script enforces it** — `apply-audit-outcome.sh`
reads `information_schema` and refuses until both columns exist. Run each twice;
the second must print `ALREADY APPLIED`.

> **Why this is step 1:** `c1-role-model` and `c1-settings-privilege` both name
> it step 0. Until those two columns exist, **any package that claims audited
> refusals is claiming something that has nowhere to land.**

Then `pm2 restart default-api`.

### Phase 2 — D-1 before the guards

| Step | Package | Host / service | DR | MD5 | 2PH | NH |
|---|---|---|---|---|---|---|
| 2.1 | `c1-settings-privilege` — `apply-settings-privilege.sh --apply` | default-api | ✅ | ✅ hard refusal | ❌ single-phase | ❌ restart + watch |

Installs the helper **first**, then the two controllers — a controller shipped
before its helper is a module-load throw. Then `pm2 restart default-api` and
**watch `pm2 logs default-api` for 60 seconds: a module-load throw shows there
and nowhere else.** Then run the D-1 live attack/control pair.

> **D-1 is a hard blocker for `ADMIN_SCOPE_ENFORCE=enforce`.** Flipping that
> switch before the pair is run turns a self-written blob into company-wide
> reach.

### Phase 3 — the C1 guard patchers (`c1-guard-dist`, nine scripts)

All nine: **DR ✅ · MD5 ✅ (live→applied pinned) · 2PH ✅ · NH ❌ (restarts)**.

Two governing rules, both from the package's own README:

- **Constants before routers.** `RequireWorkdayPermission` **throws at module
  load** on an unknown key — get this order wrong and the API does not start.
- **Senders before requirers.** Step 8 (socket-api) must come *after* step 6
  (default-api mints the claim). Without step 6 every scope reads as nothing —
  noise in report mode, and in enforce mode **it refuses every supervisor on the
  platform**.

Order: `workday-permission-keys` → `queue-duty-scope-service` →
`admin-office-scope` → `workday-permission-guard` → `call-queue-duty-route` →
`auth-monitor-claims` → `auth-logout-self-only` → `socket-monitor-scope`, with
restarts after steps 4, 5, 6, 7 (default-api) and 8 (socket-api).

- Before `auth-logout-self-only`: **check by hand that no screen still posts
  somebody else's uuid to the logout route.** That cannot be checked from here.
- Then watch `grep 'would-refuse'` in socket-api's log **under real traffic for
  a full working day** before considering `MONITOR_SCOPE_ENFORCE=enforce`.
- `MONITOR_SCOPE_ENFORCE` ships **`report`**. `MONITOR_SCOPE_MAX_AGE_SECONDS`
  defaults to 30, floor 5.

> ### ⚠️ **esl-manager — DO NOT DEPLOY until reconciled**
>
> **`c1-guard-dist`'s socket-api patch sends `data.allowed_queue_uuids`.
> `backend-patches/contact-center-authz/patch_esl_monitor_queue.py` (the S-3
> correction) reads `data.monitor_scope.queue_uuids`.**
>
> **Deployed together as they stand, the S-3 guard takes its `!mcmScope` branch
> and esl-manager REFUSES EVERY MONITOR REQUEST on the platform.**
>
> A follow-up lane will reconcile the two field names. Until then this step is
> **not deployable**, and neither half may go alone: one is inert, the other is
> a total refusal. Note also that `c1-guard-dist` step 11 (esl-manager) **is not
> built at all**, so today the switch still checks no role and no queue —
> `MONITOR_SCOPE_ENFORCE=enforce` narrows *who may ask*, not *what the switch
> will do*. `null` (all) and `[]` (none) must stay distinct the whole way down.

### Phase 4 — recordings, people, and the delete-integrity set

| Step | Package | Host / service | DR | MD5 | 2PH | NH |
|---|---|---|---|---|---|---|
| 4.1 | `c2-recordings-scope` (two patchers) | default-api **and tenant-api** | ✅ | — | ❌ | ❌ restart |
| 4.2 | `account-people-truth` — `apply-dist.sh --apply` | default-api | ✅ | ✅ **per-line** | ✅ **both directions** | ❌ restart only |
| 4.3 | `default-api/c7-delete-keeps-routing` | default-api | ✅ | ⚠️ block pinned; whole-file is a **NOTE, not a refusal** | ❌ single-phase | ❌ restart |
| 4.4 | `default-api/c14-reserved-role-names` | default-api | ✅ | ⚠️ same shape as C7 | ❌ | ❌ restart |
| 4.5 | `default-api/d6-menu-delete-keeps-routing` | default-api | ✅ | ✅ whole-file, exit 3 | ✅ | ✅ **none** |
| 4.6 | `default-api/d7-queue-delete-cleanup` | default-api | ✅ | ✅ target + 3 installed | ✅ | ❌ restart |

`account-people-truth` is the best-behaved package in the programme: per-line
md5 pinning, two-phase in both directions, and **exactly one hand step, the
restart**. Its `version` step refuses to run at all unless the joi validator
will accept the key — applying it without that edit once broke every
preferences and notifications save for **every user**.

> ### ⚠️ `dist/controllers/UserController.js` — an ordering trap
>
> **Four things want that one file**: `c1-settings-privilege` (phase 2),
> `account-people-truth`, `c7-delete-keeps-routing`, and the
> `person-office-transfer` handover. **Each pins a pre-md5, so the second one to
> apply WILL REFUSE.** That refusal is correct. Whoever deploys must pick one
> order, apply, then **re-read the file and re-cut the next patcher's anchors
> and md5** before continuing. `person-office-transfer` already stood down over
> exactly this, and its `HANDOVER-update-refusal.md` hands the edit to whoever
> owns the file this cycle.
>
> `dist/controllers/AuthController.js` has the same shape:
> `c1-settings-privilege` then `c1-guard-dist` steps 6 and 7, all from live md5
> `52f2989e…`. **Proven to stack in that order only, and rollback must be
> exactly reverse or it exits 3.**

### Phase 5 — hours and routing (C4 → C13), and the shared router file

| Step | Package | Host / service | DR | MD5 | 2PH | NH |
|---|---|---|---|---|---|---|
| 5.1 | `switch/c4-office-hours-resolved` | **fs-xml-api** (python router) | ✅ | ✅ hard, exit 3 | ❌ single-phase, pinned known-good | ❌ restart |
| 5.2 | `switch/c13-open-closed-routing` | fs-xml-api | ✅ | ✅ hard | ❌ same | ❌ restart |
| 5.3 | `default-api/c13-routing-options` | default-api | ✅ | ✅ `58ffc7c9…` | ❌ | ❌ restart |

**C4 BEFORE C13 BEFORE the C13 default-api capability patch — and the switch
enforces it**: `patch_routing_options.py` **refuses (exit 3)** a dialplan that
does not already carry `MCM_C4_OFFICE_HOURS`. Without C4 it would judge every
office holiday in UTC — **5½ hours out for the 104 Asia/Kolkata offices.**

Step 5.3 goes **last, deliberately**: without it the office API refuses
`routing_options` with a 400 before the transaction opens, and setting it before
the switch reads it turns three honest read-only previews into three inert
controls.

**Honest limit, stated by the package itself:** there is **no patch yet wiring
`routing_options` into `build_inbound_dialplan`**. The resolver and its test are
here; the edit that makes the QUEUE, DEPARTMENT and office branches consult it
is not written. **Saying "C13 is done on the switch" today would be false.**

### Phase 6 — C5

| Step | Package | Host / service | DR | MD5 | 2PH | NH |
|---|---|---|---|---|---|---|
| 6.1 | `default-api/c5-settings-resolver` | default-api | ✅ | ✅ 3 files, foreign file exits 1 | ❌ single-phase, verified | ❌ restart |
| 6.2 | `.../patch_c5_did_caller_id.py` | default-api | ✅ | ✅ | ❌ | ❌ restart |
| 6.3 | `default-api/c5-apply-scope` | default-api | ✅ | ✅ | ❌ | ❌ restart; **no migration, deliberately** |

The resolver goes first: both 6.2 and 6.3 **refuse** without
`dist/services/settingsResolver.js`, and 6.3's test proves the refusal leaves
the router untouched.

Caveat carried from the package: **the office tier is ASSUMED, not verified**
(0 rows in `site_policy_sections`), and nine writers of `users.caller_id` are
declared `unaudited` and are **not** fixed.

### Phase 7 — C10 voicemail levels

All four patchers: **DR ✅ · MD5 ✅ (4 pinned, exit 3 — deliberately distinct
from 1) · 2PH ✅ · NH ✅ — "no hand steps" other than the restarts.**

Order, with its own prerequisites: `c1-role-model` mints
`voicemail.action.mailbox_listen` (**without it, listen-grant refuses every
voicemail playback for everybody**) → C4 office policy → C5 resolver → then
`pin_policy` → `retention_sweep` → `listen_grant` → `group_mailbox`.
Steps 4–6 share **one** default-api restart; `group_mailbox` needs its **own**
fs-xml-api restart.

> **`RETENTION_SWEEP_MODE` is `dry-run` on 181 (`.env:107`) and this patch does
> not change that. Never run that job by hand, and never switch it to `apply`
> to test.** Any claim about the retention sweep that does not name
> `RETENTION_SWEEP_MODE` must not be accepted.

Known divergence left in place: the server resolves PIN rules **nearest-wins**,
the browser module **strictest-wins**; surfaced by `pinMinimumDivergence()`.

### Phase 8 — C12 (its README §10 is the master order for all C12 packages)

`reports clean → migration → install → restart → switch packages`

| Step | Package | Host / service | DR | MD5 | 2PH | NH |
|---|---|---|---|---|---|---|
| 8.1 | `default-api/c12-structure-setups` — two **read-only** reports | 181, read only | n/a | n/a | n/a | ❌ **a human must read them** |
| 8.2 | `default-api/c12-structure-setups` — three migrations | MySQL | ✅ | n/a | see warning | ❌ migration |
| 8.3 | `default-api/c12-service-half` — `install_c12.py --apply` | default-api | ✅ | ✅ 3 pinned, exit 3 / rollback exit 4 | ✅ | ❌ restart |
| 8.4 | restart default-api | | | | | |
| 8.5 | frontend build | any time after 8.3 | | | | |
| 8.6 | `fs-xml-api/c12-caller-id-name` then `c12-room-operators` | fs-xml-api | ✅ | ⚠️ anchors at apply; **md5 verified at rollback** | ❌ single-phase | ❌ restart |

Neither report takes a `--fix`: deciding which of two people keeps extension
2001 **is the business's decision, not a script's**.

> **Migration rollback warning:** rolling the migration back *after* people have
> been given extensions through it **loses those extensions**. Roll the service
> back (8.3) and **leave the columns**.

The C12 switch packages must not go first — the switch reads columns nothing
writes until default-api is installed at 8.3. They are proved to stack in both
directions.

### Phase 9 — order-independent

`crm-integration-api` (two patchers, **DR ✅ · MD5 ❌ no pin · 2PH ❌ · NH ❌
restart**). Each verifies its own anchors and is idempotent, so the two are
order-independent of each other and of everything above.

### Phase 10 — SANDBOX ONLY

`c1-role-model`'s role migration. **DR ✅** — and `--apply` additionally
requires the literal `--i-am-a-sandbox` token **on argv**, because "an
environment variable inherited from a shell is not a decision" (D-9).

> **The owner's standing decision: NO ROLE MIGRATION RUNS ON 181.** This step is
> sandbox-only until the owner says otherwise.

Flagged for owner attention by that package, and worth reading before anything
else in it: the one shared AGENT role tree grants `barge, hangup, listen,
wishper` over `ALL_CALLS` — **a candidate live exposure.**

### Enforcement switches — all stay at `report`

| Switch | Live value on 181 | Rule |
|---|---|---|
| `ADMIN_SCOPE_ENFORCE` | `report` | **Must not be flipped before D-1 (phase 2) is deployed and pair-tested.** Then only after watching `"reason":"scope"` under real traffic for a full working day |
| `MONITOR_SCOPE_ENFORCE` | `report` | Not before the esl-manager clash is reconciled **and** step 11 is built |
| `PERMISSION_ENFORCE` | `report` (C12 reads it) | Leave |
| `RETENTION_SWEEP_MODE` | `dry-run` | Leave. Never run by hand |
| `COMPANY_POLICY_LOCK` | `enforce` | Existing |
| `OFFICE_POLICY_LOCK` | absent → code default `enforce` | Existing |

**Every enforcement env switch stays `report` in this release.**

### Packages that FAIL one or more of the four flags — listed, not fixed

| Package | Fails | What exactly |
|---|---|---|
| `c7-delete-keeps-routing`, `c14-reserved-role-names` | **MD5** | Whole-file mismatch prints a **NOTE, not a refusal**. Only the anchor block is a hard pin |
| `contact-center-authz` (all four patchers) | **MD5**, **2PH** | **No `EXPECTED_MD5` anywhere.** Safety is backup + `node --check` + marker idempotence only. Single-phase, and only the guard has a rollback script at all |
| `crm-integration-api` (both patchers) | **MD5**, **2PH** | No pin; single-phase |
| `person-office-transfer` | **MD5**, **2PH**, **NH** | Anchor-based, no whole-file pin; single-phase; and it hands a whole `UserController.update` edit to another lane by document |
| `c5-settings-resolver`, `c5-apply-scope`, `c1-settings-privilege` | **2PH** | Single-phase rollback |
| `fs-xml-api/c12-caller-id-name`, `c12-room-operators` | **MD5** at apply, **2PH** | Anchor-matched at apply; md5 only verified on rollback |
| `switch/c4-*`, `switch/c13-*` | **2PH** | Single-phase against a pinned known-good set. Their own honest limit: *"It does not prove the restored file is what this host was running before anybody touched it — nothing on disk can."* |
| `central-office-policy` | **MD5**, **2PH**, **NH** | Source-file copy, existence checks only, **no automated rollback** (restore by hand from `.bak-central-office-policy-<stamp>`). It predates the dist-patcher rule — and **it is the one package already live** |
| `c1-role-model` | **MD5** | Ships **no patchers at all** — whole-file replacement. This is audit defect D-8, and `c1-guard-dist` is the package written to fix it. **Use `c1-guard-dist`'s eleven-step table as the operative order for that lane, not `c1-role-model`'s seven-step one** |
| `audit-outcome`, `c12-structure-setups` | **NH** | Carry database migrations |
| `c12-service-half` | **NH** | Two reports a human must read and act on |

### The other shared-file trap

**`/opt/fs-xml-api-1.2.5/dialplan_service.py` is patched by five packages**:
`switch/c4` → `switch/c13` → `fs-xml-api/c12-caller-id-name` →
`fs-xml-api/c12-room-operators` → `c10-voicemail-levels/patch_fs_xml_api_group_mailbox.py`.
C13 hard-refuses without C4's marker; **every one after the first will find a
different md5 and refuse**, which is correct. C10's README says so outright:
*"Re-read the file, re-cut that patcher's anchors, and re-run its contract test
before applying."* One agreed sequence, re-cut at each step — not five
independent deploys.

---

## 6. ROLLBACK ORDER — the exact reverse

Roll back in the **exact reverse** of the order above, and never partially
within a package.

10 → 9 → 8.6 → 8.3 (**leave the migration columns**) → 7 (reverse of apply:
`group_mailbox` → `listen_grant` → `retention_sweep` → `pin_policy`) → 6.3 →
6.2 → 6.1 → 5.3 → 5.2 → 5.1 → 4.6 → 4.5 → 4.4 → 4.3 → 4.2 → 4.1 → **phase 3
steps 8 → 7 → 6 → 5 → 4 → 3 → 2 → 1** → 2.1 → 1.2 → 1.1.

Three things that bite:

- **`c1-guard-dist` rollback MUST be exactly reverse.** Rolling step 6 back
  while step 7 is still on `AuthController.js` **exits 3 and moves no bytes** —
  exercised, and correct.
- **A rolled-back file still runs the patched code until the process is
  restarted.** Every rollback needs its restart too.
- **Never roll the C12 migration back** once people have been given extensions
  through it. Roll the service back and leave the columns.

---

## 7. Open items

**Browser tests (3 of 13 Playwright `mocked` tests fail; 10 pass).**
`03-change-a-role` (×2): the "Change role" button resolves but never becomes
visible/enabled/stable, timing out after 60 s. `04-company-rule-blocks-a-person`:
the locked chip **is** visible but *"Set by your company, so you cannot change it
here."* is not rendered beside it. **A locked greeting that does not say why is
an honesty regression**, so that one matters more than the count suggests. Not
diagnosed to a cause and **not fixed** — fixing it could mean changing a lane's
own screen logic, which is not the assembler's call.

**`COMPANY_LOCK_WORDING` is now exported from two libraries** —
`src/lib/company-policy.ts:63` and `src/lib/settings-lock.ts:218` — with
identical text. A merge artefact: two lanes each gave the sentence a home.
Harmless today, and exactly how two wordings start.

**The byte-pinned twin's stale pointer** in `src/lib/extension-pool.ts`. Carried
as a self-expiring `KNOWN_STALE` exception in
`tests/backend-patch-paths-test.cjs`. **Needs fixing in BOTH twins plus a bundle
re-export, by the C12 lane.**

**An inherited backlog of older files whose COMMENTS name the reference
platform.** The naming test's scope was extended to UI strings in `src/` for the
product fix; the comment backlog is untouched and is carried as an explicit
exception list. The test's own run reports **18 of 23 files still open,
pre-existing on `origin/main`**, within the scope it sweeps; a wider count of
roughly 147 files on `main` was reported separately, so the two figures are
measuring different scopes and the larger one has not been reproduced here.

**The C12 twin-drift test depends on a scratchpad path**, so it is not portable
to another machine or to CI as it stands.

**`apply-audit-outcome-columns.sh` can no longer be piped over ssh.** Its
docstring documents `ssh host 'bash -s -- --check' < this-file`; the S0-6 guard
locates `patch-guard.sh` from `BASH_SOURCE`, which a piped script has not got.
That mode must copy the file **and the guard** to the host instead.

**`narrow-viewport-test.cjs` skips its jsdom render half** (18 passed, 1
skipped) — jsdom is not in `package.json`. Set `JSDOM_PATH` to run it. The skip
announces itself rather than passing silently, which is correct.

**55 test files in `tests/` are registered by nobody.** Pre-existing on the
integration branch (57 before these merges; two lanes registered two of them).
**Not a merge regression** — recorded so it is not lost.

**49 of 73 python suites cannot run on 215** (switch-host modules or
`/opt/fs-xml-api-1.2.5/…`). Every suite belonging to this programme passes.

**`useRebasedSave` on the Phone and Greetings screens** — follow-up (d), not
mechanical; see §3.

---

## 8. What an auditor should check first

1. Re-run every command in §4 and compare exit codes. The planted-error control
   matters most: **a compiler that is not there exits 0 against nothing.**
2. Confirm the registration set in `scripts/test-core-regressions.mjs` is the
   union — that every registered path exists, and that nothing a lane added has
   been dropped.
3. Confirm the conflict-marker zero **with its control**, not on its own.
4. Read the two blocking deploy notes in §5 — the **esl-manager field-name
   clash** and the **`UserController.js` / `AuthController.js` ordering trap** —
   and satisfy yourself that neither is deployable as it stands.
5. The three failing browser tests are the most likely place a real regression
   is hiding. Start with the company-lock wording.
