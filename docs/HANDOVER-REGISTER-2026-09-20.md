# Branch handover register — FROZEN, final. 20 September 2026

**Source build programme complete.** Every lane finished. Nothing is CONFIRMED —
that is the auditor's word, not the builder's. Nothing merged, nothing deployed.

`integration/all-lanes-20260920` **must not be merged.** It combines only part of
the programme and can hide dependencies. After individual audits pass, build a new
integration candidate from the reviewed commits only.

---

## 0. WITHDRAWALS — claims made in this programme that turned out to be wrong

Recorded first, because an auditor reading older messages will otherwise act on them.

| Claim | Status | What is actually true |
|---|---|---|
| "Skill routing is broken — the caller's skill is thrown away in the Go service" | **WITHDRAWN** | The chain is **built and live, in Python, across four components**: `split_menu_skill` (2) and `cc_selected_skill` (2) in the live dialplan, `skill=` in `callcenter-queue.lua`, `caller_skills` (18) in `queue-agent-service`; negative control 0. The "0 of 13,466" figure is the **expected** result — only **2 of 31** IVR menus carry a `~skill` key. The Go `fs-callcenter` source on 215 is stale relative to live. |
| "Admin scope has no persistence anywhere" | **WITHDRAWN — my error** | It lives at `users.settings.admin_scope` (nested). I searched the top level, got 0, and inverted a correct finding. Truth: storage defined, 4 files use it, **0 of 4,166 users have one set**. So `queue_uuids` needs **no DDL and no backfill**. |
| "The location save fix was never deployed" | **WITHDRAWN — my error** | File written 18 Sep 13:27:31, process started 20 Sep 07:46:19, fix present at `:218`. **Deployed but never exercised.** |
| "The settings blob holds six keys" | **CORRECTED** | **Fourteen.** The eight omitted are the rare, dangerous ones — `international_calling` (11 rows) is the only per-person key the switch reads. **Do not allowlist.** |
| "Three location rules were created and deleted" | **DISPROVED** | Zero row events ever in the binlogs. `AUTO_INCREMENT=4` records **three save transactions that rolled back**. |
| "Split hours are missing" | **CORRECTED** | Live since `dialplan_service.py:2271`. **0 of 47** numbers use them (control `business_hours` 46 in `forward_call_actions`). |
| "A company lock refuses nothing today" | **CORRECTED** | Code default is `report`, but the live `.env:74` sets `COMPANY_POLICY_LOCK=enforce`. It does refuse. |
| "Build the frontend as root" | **WITHDRAWN** | An environment fault, not a reason to escalate. Build as `ucaas` to a writable `--outDir`. |
| "Nothing purges deleted users" | **CORRECTED** | 4,034 of 4,036 are tombstoned. Two stragglers. |
| "Nine greetings records need repair" | **CORRECTED** | **Nine slots across six people** — three have both broken. |

**The rule these produced, written once:** a zero proves nothing until the same
search finds a control **of the same shape** — same column, same nesting depth,
same table, same host. **A blank is never a zero.** Six withdrawals in this
programme came from a well-formed query aimed at the wrong shape.

---

## 1. Branch register

| Branch | Tip | Base | Status |
|---|---|---|---|
| `fix/policy-gate-person-fallback` | `790e397` | `main` | **DEPLOYED**, not LIVE VERIFIED |
| `docs/shared-decisions-20260920` | `20fac12` | `main` | **CONFIRMED** (documentation only) |
| `fix/recording-badge-truth` | `6815012` | `main` | TESTED |
| `sheet/lane-a-identity-rows-10-18` | `fd8e23e` | — | TESTED |
| `build/lane-b-company-locations-20260920` | `fc56532` | — | TESTED — **modules now wired by lane O** |
| `security/lane-c-people-access-20260920` | `ae29c53` | — | TESTED — **S-1 fix is `f01817c`** |
| `worktree-agent-a7b5dd73335e4b974` | `562c4d3` | — | TESTED (lane D) |
| `claude/sheet-lane-e-channels-20260920` | `2819dcf` | — | TESTED |
| `lane-f-foundations-20260920` | `3854c9c` | — | TESTED |
| `security/lane-g-role-model-20260920` | `438fa93` | — | CLAIMED — **SQL never met a MySQL server** |
| `build/lane-h-apply-and-crm-20260920` | `a5d8440` | — | TESTED — **S-2 fix**, planner unwired |
| `build/lane-i-location-tier-20260920` | `83badf8` | — | TESTED |
| `build/lane-j-main-line-20260920` | `ab15261` | — | **PARTIAL** |
| `security/lane-k-tenant-isolation-20260920` | `35e20a2` | — | TESTED |
| `security/lane-l-roles-contact-center-20260920` | `2a5a7e4` | `2a5a7e4` | TESTED — **S-3 fix** |
| `build/lane-m-people-lifecycle-20260920` | `276d0e4` | — | TESTED |
| `build/lane-n-auth-and-account-20260920` | `321318b` | — | TESTED — **frozen under audit** |
| `build/lane-o-company-rules-20260920` | `f8076a1` | `3fe5044f` | TESTED — feature `caea2e08`, patches `7ea133be`, `67c16b5e` |
| `build/lane-p-transfer-and-greetings-20260920` | `66d35df` | `276d0e4` | TESTED — 5 feature commits from `72b2ee87` |
| `build/lane-q-main-line-20260920` | `6a6edb6` | `ab15261` | **PARTIAL** — 5 feature commits from `8b2e2500` |
| `security/lane-r-contact-center-authz-20260920` | `204d0f6` | `2a5a7e4` | TESTED — features `e28df08e`, `27165344` |
| `build/lane-s-build-and-isolation-20260920` | `d848749` | `321318b` | TESTED — features `5ecb21d7`, `28cef361` |
| `build/lane-t-pin-and-phone-rules-20260920` | `e4a3a5a` | `e7723f07` | TESTED — feature `16231fb6` |
| `build/lane-u-remaining-rows-20260920` | `58610d2` | `e7723f07` | TESTED — features `1c13c88b`, `5fd5bcf5` |
| `security/service-hardening-20260920` | `7bef619` | — | TESTED — **order is not optional** |
| `fix/tenant-scoping-site-and-company-settings` | `7b1f8ba` | — | TESTED — **fix written, NOT running** |
| `build/company-rules-save-guard-20260920` | `14aab8e` | — | TESTED |
| `fix/role-alias-tier-reversal` | `c9637d3` | — | TESTED + all board documents |
| `integration/all-lanes-20260920` | `eed8a61` | — | **DO NOT MERGE** |

**Not on this remote:** `compliance/sms-stop-start-help-20260920` (`75c4a6e`) is in
the `sms-api` repository, which pushes to Bitbucket. This machine does not trust
that host key and none was added. Delivered as a verified git bundle.

---

## 2. Security handover — smallest reviewable commits

**A branch diff is not the fix.** These branches were cut from points already
carrying other work: `diff main..branch` returns 7,040 / 25,162 / 17,186
insertions. The reviewable unit is a single commit.

### S-1 · Unauthenticated tenant-information endpoint — commit `f01817c`
Branch `security/lane-c-people-access-20260920`. (`ae29c53` is the tip and holds
only board rows.) **7 files.**

`POST /api/user/info/via/email` has no auth middleware; one email returns that
company's `db_name`, payment status, plan, address and seat count. Pairs with
`tenant-api`, which authenticates nobody and needs only a `db_name`.

```
npm run test:core
python3 backend-patches/default-api/patch_people_access_holes.py    # --check is the DEFAULT
bash backend-patches/default-api/tests/verify-people-access-holes.sh
```
Evidence: **422** from inside the handler with no token vs `user/list` **401** and
an invented route **404**. Safe to close: **0** frontend callers, **2** log hits in
8 days (control **201,248**). **No dependencies.**

### S-2 · Cross-tenant CRM overwrite — commit `a5d8440`
Branch `build/lane-h-apply-and-crm-20260920`. **15 files.**

Reads are private; the **write** matches on `_id` and `type` alone, so any caller
with an integration id can overwrite it **in any company**. The frontend hands
that id back.

```
npm run test:core
python3 backend-patches/crm-integration-api/patch_crm_owner_scope.py   # --check default
bash backend-patches/crm-integration-api/tests/verify-crm-owner-scope.sh
```
**Reviewer warning:** this commit also carries the settings read-only lock and
`company-apply-push.ts`, the overwrite planner — **unwired, unmerged, undeployed**,
switch defaulting to `keep`. The CRM fix is `patch_crm_owner_scope.py` and its
tests only. **No dependencies**; does not touch `isConnected`.

### S-3 · Live-call monitoring authorization — commit `2a5a7e4`
Branch `security/lane-l-roles-contact-center-20260920`. **6 files.**
**Connection layer:** `security/lane-r-contact-center-authz-20260920`, `e28df08e`.

Listen, whisper, barge and hang-up have **no server-side role check**. Not an HTTP
route — browser → socket `call-monitor` → NATS → esl-manager — which is why every
route audit missed it.

```
npm run test:core     # contact-center-roles 458 assertions + lane R 361
# verify-contact-centre-authz.sh is deliberately UNFIRED
```
Evidence: in `socket-api`, `SUPERVISOR`/`ADMIN`/`MANAGER`/`AGENT`/`permission`/
`RequirePermission` **all 0**; positive controls `ensureVerifiedUser` 1,
`call-monitor` 2; negative 0. The tree **grants** AGENT `barge`, `hangup`,
`listen`, `wishper` over `ALL_CALLS`. **Within a company, not across.**

**NOT PROVED BEHAVIOURALLY** — firing it joins a real call on a real handset.
**DEPENDS ON** lane G (`438fa93`, `8fce287`, `0ef1695`, `70d7483`) and lane C
(`ae29c53`, `f01817c`). Cannot be reviewed in isolation. Lane G's contact-centre
comments are **known stale**; lane R wrote the correction as a note (its §8) for
one commit after the audit.

**Review order: S-1 → S-2 → S-3.**

---

## 3. The thirteen URLs

| URL | Status | Lane / commit | Remaining |
|---|---|---|---|
| `/people` | TESTED | M `276d0e4`, P `66d35df` | Transfer endpoint built; `UserController` refusal handed to Q |
| `/roles` | TESTED | G `438fa93`, L `2a5a7e4`, R `204d0f6` | Two role rows + `queue_uuids` are **one change** |
| `/admin-scope` | TESTED | L, R | **0 of 4,166 users have a scope set** |
| `/authentication` | TESTED | N `321318b` | `allowed_domains` read in one file only |
| `/account/profile` | TESTED | A `fd8e23e`, S `d848749` | — |
| `/account/preferences` | TESTED | N, O `f8076a1` | Recording note rewritten after P1-9 |
| `/account/phone` | TESTED | N, S | `dnd` owned here; `status` must not be touched |
| `/account/notifications` | **PARTIAL** | S `28cef361` | Helper built, **not wired** |
| `/account/greetings` | **PARTIAL** | N, P, O `67c16b5e` | **Backfill prepared, NOT RUN** — 9 slots / 6 people |
| `/account/security` | TESTED | N | The only page whole end to end |
| `/company` | TESTED | B `fc56532`, O | Lane B's modules now wired |
| `/company/phone-rules` | TESTED | O `caea2e08`, T `16231fb6` | Footer asserted the opposite of behaviour; fixed |
| `/company/voicemail-pin-rollout` | TESTED | T `16231fb6` | Switch genuinely enforces; 4 backend changes specified |

---

## 4. Sheet rows — every row accounted for

**Already working, closed with a control (17):** 10, 11, 13, 17, 18, 20, 21, 22,
23, 30, 32, 35, 36, 38, 40, 44, 56.

**Fixed this programme (13):** 12, 24, 26, 27, 28, 29, 31, 33, 37*, 41, 46, 49, 57.
*37 was **withdrawn as a defect** — the chain is live; a contract test was added.

**Still open (12):** 14, 15, 16, 19, 25†, 34, 39, 42, 43†, 45, 55, 58.
†25 and 43 are **BLOCKED** — provider access; owner decision. 15, 39 and 55 each
need a migration this programme may not run.

**Owner's lane, untouched (7):** 47, 48, 50, 51, 52, 53, 54.

---

## 5. Dependencies, overlaps, rollback

- **Order not optional:** `service-hardening` — default-api sends the header
  **before** tenant-api requires it, or every tenant-api call 401s for 82 tenants.
- **Must not be split:** the SMS bundle's four files. HEAD honestly declares
  `subscriberOptout:false`; shipping the registry flag alone tells the carrier
  registry something untrue.
- **One change, not three:** lane R's two role rows + `queue_uuids`.
- **Frozen under audit:** `role-model.ts` (lane G) and lane N's seven screens.
  Corrections written as notes, not applied.
- **Known stale:** lane G's contact-centre comments; lane U flags that the shim's
  docstring on 181 says the Go service has no source, which is now false.
- **Merge conflict, every lane:** the three lists in
  `scripts/test-core-regressions.mjs`. Resolve as the union.
- **Rollback:** every dist patch defaults to `--check`, writes its backup in the
  same operation, and ships a rollback that asserts the restored md5 against the
  backup's own filename. Migrations ship a proven reverse. **None has been run.**

### Two caveats on the exit codes
1. **`tsc -b` may be contaminated.** Worktrees symlink the shared `node_modules`,
   so `tsbuildinfo` is shared across every worktree while several sessions build
   concurrently. Treat a green incremental typecheck as weak; `tsc -b --force` is
   the strong form (lane K ran it).
2. **`node --check` decides module format from the extension**, so checking a
   backup named `…js.bak-<stamp>` fails `ERR_UNKNOWN_FILE_EXTENSION` — which reads
   as "your backup is corrupt". It bit three lanes. Copy to a `.js` name first.

---

## 6. The six lists

### 1 · Ready for independent audit
`f01817c` (S-1) · `a5d8440` (S-2) · `2a5a7e4` + `e28df08e` (S-3) · lanes A, C, D,
E, F, I, K, M, N, O, R, S, T, U · `tenant-scoping` · `company-rules-save-guard` ·
`role-alias-tier-reversal` · `recording-badge-truth`.

### 2 · Partial or blocked
- **Main Line — PARTIAL.** Lane Q built persistence, API, ownership, deletion
  protection, assignment, greetings/hours. **Screen built but deliberately not
  routed** (the API is on no server). Operators/room phones partial. One item
  UNRESOLVED: whether a room phone can be a queue operator — MongoDB on 181 needed
  auth the lane did not have.
- **`/account/notifications`** — isolation helper built, **not wired**.
- **Lane G** — migration SQL has never met a MySQL server; no sandbox existed.
- **Sheet rows 25, 43** — BLOCKED: provider access; owner decision.
- **The stale save** — measured, closed nowhere. Every builder starts from a record
  read minutes ago; nothing is deleted so **no erasure guard fires**.
  `rebaseOwnedKeys` built and tested; no screen re-reads before sending.
- **Dialpad sourcing** — `help.dialpad.com` returns **403** to direct fetches.
  Everything from it is a search extract labelled **inference**. One page was
  fetched in full and is labelled **verified**:
  `developers.dialpad.com/docs/access-control-policies` (200, 2026-09-20) names
  the levels **company, office, callcenter — not user** and states **no
  precedence**. It **contradicts** the relayed "user > office > company" claim.
  **Left unresolved deliberately.**

### 3 · Requires migration or backfill approval
Greetings backfill (9 slots / 6 people) · lane G's permission migration · lane Q's
`main_lines` table · rows 15, 39, 55. **None has been run anywhere.**

### 4 · Requires real-call, handset or destructive-test approval
The recording test (plan fully bounded, **not approved**; negative control needs
its own approval) · proving the monitoring exposure (two handsets, disposable
tenant) · lane K's and lane C's unfired attack/control scripts · row 37's
end-to-end skill call.

### 5 · Requires merge approval
Everything. **Do not merge `integration/all-lanes-20260920`.**

### 6 · Requires deployment approval
Everything. Only `790e397` is deployed, approved separately, and it is
**DEPLOYED, not LIVE VERIFIED**.

---

## 7. Still owed and not claimable from a terminal

The recording fix executes — its log line went **0 → 5** — but every resolution was
decided by the company lock. **No call has yet shown a person's own preference
deciding.** Across all 83 tenant databases there has been **one** answered call
since it went live, under an "off" policy.

**The fix is running. It is not proven. Those are different things.**
