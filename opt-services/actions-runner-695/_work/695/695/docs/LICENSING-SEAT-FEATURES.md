# Features follow the seat's plan: design (not implemented)

Status: design only, 27 Oct 2026. Read-only study of live code. Nothing has been patched.
Companion: `docs/LICENSING-CONTRACT.md` §8 ("Entitlements still follow companies.plan_uuid") and
`docs/LICENSING-DB-ASSUMPTIONS-VERIFIED.md`.

The prototype and guide say a person gets the features of the plan on their seat. Today the server and the
portal both decide features from the **company's** plan. A seat's plan changes only what the seat costs.

---

## 1. Where the decision is made today

`default-api` = `/var/www/prod/default-api/dist`. Every path below reads the plan through
`companies.plan_uuid` or `companies.plan_features`.

| # | Decision | Where | Source today | Enforced? |
|---|---|---|---|---|
| A | Session context. `req.auth` = user columns + company columns `plan_uuid`, `plan_features`, `plan_status`, `amount` | `middlewares/AuthMiddleware.js:104-131`, `:281-288` | company | — (every request) |
| B | Module gate by route prefix (`/api/campaign` → `campaign.IS_SHOW`, ai, video, omni, call-queue, crm…) | `helpers/PlanEntitlementGuard.js:13-35`, `:88-102`, called at `AuthMiddleware.js:316` | `auth.plan_features`, else `plans.features` of `auth.plan_uuid` | **report only**: `PLAN_ENFORCE` is not set in `.env`, and `permissionTree.permissionMode` defaults to `report` |
| C | Person's permission tree (what a non-owner may do) | `services/PermissionTreeService.js:141-175` `contextForCaller`: custom role → `role_features(auth.plan_uuid, role)` → role row → `users.permission` → default plan. Owner (ADMIN) passes everything | role_features keyed by the **company plan** | **enforced**: `PERMISSION_ENFORCE=enforce` (`middlewares/PermissionGuard.js`) |
| D | Custom-role ceiling: a custom role is clamped to the plan **when it is saved** | `controllers/Roles/index.js:245-266`, `:286-327` `planCeilingForCompany` | role_features(company plan, ADMIN), then `companies.plan_features` | at save time |
| E | Sell dial tiers (Progressive/Predictive) | `helpers/DialTierGuard.js:37-41`, `:88`, wired at `routers/campaignRoute.js:12` | `auth.plan_features` / company plan | enforced unless `DIAL_TIER_ENFORCE=report` |
| F | What the portal is told: `user_info.role_data.permission` = role_features(**company plan**, role); `company_info.plan_features` | `controllers/UserController.js:110-135`, `:195-221`, `:264-285` (same again at `:564-600`, `:754-757`) | company | — |
| G | Video features shown to the client | `controllers/VideoController.js:193-200`, `:290-295` | `companies.plan_features.video` | — |
| H | Live-call controls (listen/whisper/barge…) | `socket-api/dist/src/mcm-call-control-guard.js:449-454` (owner → `companies.plan_features`), `:379-396` (others → role_features(**company plan**, role)) | company | enforced |
| I | Call-log report reach / AI report reach | `tenant-api/dist/repositories/CallListRepository.js:216-221` (and `:604`, `:2418`); `default-api/services/ai/AiAccessScope.js:92` | the role tree the caller passes (`permission.plan_features.reports…`) | enforced |
| J | Add-on switches: buying an add-on with `entitlement_key` writes `true` into **`companies.plan_features`** | `helpers/AddonCatalogue.js:184-191` (`entitlementPatch`), `helpers/AddonRenewal.js` | company-wide | — |
| K | Allowances, kept as **company pools**: `call_duration(_used)`, `free_sms/mms` (`helpers/SmsAllowanceHelper.js`), `credits` (`CompanyUsageBillingHelper.js:55-67`), `ai_call_free_minutes` / `ai_message_free_reply` (`controllers/Ai/AIController.js:2040-2060`, `:3930-3943`), storage `free_storage + extra_storage_space` vs `used_storage` (`controllers/Media/MediaController.js:76-120`), `allow_*_countries`, numbers `did_count` + per-user `users.did_entitlement_total/used` | company row (filled from the plan at sign-up / upgrade / renewal) | enforced |
| L | Rate cards (outbound/inbound/SMS/MMS/fax) | `plans.*_ratecard_uuid` of the company plan: `SmsController`, `FaxController`, `helpers/faxLicence*.js`, `PlanController`, `UserController` | company plan | enforced |
| M | Call concurrency | `/opt/fs-xml-api-1.2.5/dialplan_service.py:2042-2071`, `:5649`: `companies.licenses` | company | enforced on every call |

Portal (`/home/695-licensing/src`):

* `hooks/rbac.tsx:54-75` `useCompanyFeatures`: `IS_ADMIN` → `company_info.plan_features`. Anyone else →
  `custom_role_data.permission ?? role_data.permission ?? user_info.permission`. `companyFeatures`
  is **always** the company plan.
* `lib/feature-gate.ts:1-60` (ProtectedRoute + menu): the plan gate (`IS_SHOW`) is "always answered from
  the COMPANY plan, never the role tree". The permission gate comes from the role tree.
* `context/user-context.tsx:60-75` loads all of this from `getUserDetails` (= F), refetched on the TURN
  interval. `context/organization-context.tsx` only loads main-site info and has no feature data.
* `lib/settings-features.ts` is the company/office/person **policy-settings** precedence table
  (POLICY_REGISTRY v4). It does not decide plan entitlements, and nothing in it needs to change.

**Today's server-side plan gate (B) only logs.** What is actually enforced per person is the role tree
(C, H, I), which comes from `role_features` keyed by the company's plan. PlansController seeds
`role_features` rows for every plan (`controllers/Admin/PlansController.js:322`, `:1098`), so a tree for
"plan X, role Y" exists for every seat plan. That is what makes the change small.

---

## 2. Design: the minimal, safest change

### 2.1 One resolver: "the plan for this person"

New helper `dist/helpers/licensing/seatPlan.js` (installed by the licensing kit, marker
`MCM_LICENSING_SEAT_FEATURES_V1`):

```
seatPlanFor(company_uuid, user_uuid) ->
  { plan_uuid, source: 'seat' | 'company', seat_status }
  = SELECT plan_uuid, seat_status FROM company_licenses
      WHERE company_uuid = ? AND user_uuid = ? AND COALESCE(seat_status,'assigned') NOT IN ('revoked')
        AND plan_uuid IS NOT NULL
      ORDER BY id DESC LIMIT 1
    -> the seat's plan, if that plan row exists, status 'A', not deleted
    -> otherwise companies.plan_uuid (source 'company')
```

* 60-second cache per `company:user`. The cache is cleared by the licensing service on assign / reassign
  / revoke / plan change applied, and by `PermissionTreeService.clearCache(company)` (already called by
  the kit's `setPersonRole`).
* Any error → `source: 'company'`. **Fail to today's behaviour, never to "no features".**
* The **owner (ADMIN) always resolves to the company plan**, and the kit keeps the owner's seat plan
  equal to `main_plan_uuid` = `companies.plan_uuid`, which needs the write-back in
  LICENSING-DB-ASSUMPTIONS-VERIFIED.md §7.
* A person with no seat row (older companies, invite not accepted) → company plan, i.e. as today.

### 2.2 Use it only where a *person's* features are decided

Add **new** fields to `req.auth`. **Do not overwrite `req.auth.plan_uuid`**: dozens of company-level
paths (rate cards, DIDs, storage, billing, `UserController.info`) read it and must stay on the company
plan.

| Point | Patch | Effect |
|---|---|---|
| A `AuthMiddleware.js` after `:288` | `req.auth.seat_plan_uuid = (await seatPlanFor(...)).plan_uuid` (only when the flag is on; cached) | one cached lookup per request |
| C `PermissionTreeService.contextForCaller` `:164` | `const plan_uuid = auth.seat_plan_uuid \|\| auth.plan_uuid` | non-owner role tree = role_features(**seat plan**, role) |
| C custom role | after choosing `custom_role` tree, `clampTreeToPlan(tree, role_features(seat plan, ADMIN))` (`helpers/permissionTree.js` already exports `clampTreeToPlan`) | a custom role saved under a higher company plan cannot exceed a lower seat plan |
| B `PlanEntitlementGuard.js:97-101` | for a non-owner with `seat_plan_uuid`, use `planTree(seat_plan_uuid)` instead of `auth.plan_features` | module gate per seat (still report-mode unless PLAN_ENFORCE) |
| E `DialTierGuard.js:88` | same: the seat plan's tree for the campaign creator | Sell tiers per seat |
| F `UserController.js:207` (and `:585`) | `RoleFeature.plan_uuid = seat plan`; add `user_info.seat_plan = { uuid, plan_name, source }` and `user_info.seat_plan_features = unwrap(plans.features of seat plan) + this person's add-on keys` | the portal gets the person's own trees |
| G `VideoController.js:199`, `:294` | `videoFeatures` from the seat plan's tree for a non-owner | video limits per seat |
| H `socket-api …/mcm-call-control-guard.js:385-386` | same resolver (a small SQL copy, cached; same flag) | live-call controls per seat |
| J add-on keys | keep writing `companies.plan_features` (the owner's view, unchanged). For a non-owner, overlay only the `entitlement_key`s of add-ons **assigned to that person** (`licensing_addon_assignments` ⨝ `addon_catalogue.entitlement_key`) onto the seat-plan tree; for `per: 'account'` add-ons, overlay for everyone | per-person add-ons without touching the company row |

Portal (two small changes, behind the same switch, read from the server and never decided in the browser):

* `hooks/rbac.tsx`: `companyFeatures` = `user_info.seat_plan_features ?? company_info.plan_features`
  for a non-admin. The admin is unchanged.
* `lib/feature-gate.ts`: change the comment and contract to "plan gate = the person's seat plan, falling
  back to the company plan". No logic change beyond what `rbac.tsx` passes in.
  `tests/feature-gate-test.cjs` gets one case each for seat higher, seat lower, and no seat.

### 2.3 What stays company-level (do not move)

| Stays on the company | Why |
|---|---|
| Rate cards (L) | CDRs and SMS/fax billing are rated per company. Per-seat rates need per-user rating in cdr-ingest/sms-api, a separate project |
| Wallet, credits, `call_duration`, `free_sms/mms`, AI free minutes/replies (K) | pooled allowances. Phase 2 option: at each licensing renewal, set the pool = Σ over seats of each seat plan's allowance (yearly ×12, as `getPlanAiFreeMinutes` does). That is a kit renewal change, not an entitlement change |
| Storage pool (`free_storage` + extra) | one pool per company; same Σ rule possible in phase 2 |
| Numbers: `did_count`, `allow_did_countries`, DID pricing, `users.did_entitlement_*` | numbers belong to the company. The per-user DID entitlement already exists and is separate |
| `allow_country` / `allow_sms_countries` / `allow_fax_countries` | entitlement lists the switch deliberately does not use as rules (`dialplan_service.py:3911-3917`) |
| Concurrency (`companies.licenses`) (M) | must equal the bought seats; the kit must write it (assumptions doc §7) |
| Fax licence | already its own per-line licence (`helpers/faxLicence*.js`) |
| The owner's features | owner = company plan = main plan |

---

## 3. Kill switch (off by default)

* **Global env** in default-api and socket-api: `LICENSING_SEAT_FEATURES=off|report|on`, default `off`.
  * `off`: the resolver is never called and behaviour is byte-for-byte today's.
  * `report`: compute the seat tree as well, **use the company tree**, and log one JSON line when they
    differ (`seatFeatures: would differ {company, user, key, company_value, seat_value}`). This is the
    same pattern as PLAN_ENFORCE / PERMISSION_ENFORCE.
  * `on`: use the seat tree.
* **Per company**: `licensing_settings.seat_features TINYINT NOT NULL DEFAULT 0` (additive column in a
  `002_seat_features.sql`). `on` applies only to companies with `1` **and** a licensing subscription. A
  pilot org can go first, and turning one org back is a single row.
* Rollback = set the env back to `off` + `pm2 restart` (default-api, socket-api). No data to undo; the
  patched files carry `.bak-licensing-seat-<STAMP>`. Use plain `pm2 restart`, **not**
  `--update-env` (see memory: pm2 --update-env pollution).

---

## 4. Risks to live calls and logins

| Risk | Where | Mitigation |
|---|---|---|
| Extra DB read on **every** authenticated request | A | read only when the flag is on; 60 s cache; one indexed query (`company_licenses (company_uuid, plan_uuid)` exists from 001; add `(company_uuid, user_uuid)` in 002); any error → company plan |
| A person loses a screen or an action mid-shift when their seat is moved to a lower plan | C, F | downgrades apply only at renewal (kit rule), so it never happens mid-cycle. Report mode first shows exactly who would lose what |
| Live-call control refused (supervisor cannot barge) | H | socket-api change ships last, after report-mode logs are clean; the guard's own fail-open behaviour is kept |
| Login lockout | AuthMiddleware | the resolver never blocks: it only adds fields. **The real lockout risk is the `plan_status` / `plan_expiration_date` write-back** (assumptions doc §7), which must land before any of this |
| Custom role broader than the seat plan suddenly narrowed | C | report mode lists them; the Roles screen already shows "N permissions are not on your plan" (`Roles/index.js:247-266`) |
| Owner misidentified → owner gets a seat-plan tree | resolver | owner by resolved system role (RoleResolverService), never `users.role` text |
| Seat plan deleted or set to `D` | resolver | falls back to the company plan |
| Dialplan / FreeSWITCH | M | **untouched** by this design |
| `seat_status='suspended'` still signs in | — | out of scope here; a separate guard in AuthMiddleware (deny when suspended), with its own flag |

---

## 5. Files that would be patched (by a future kit, not now)

`default-api/dist`: `middlewares/AuthMiddleware.js`, `services/PermissionTreeService.js`,
`helpers/PlanEntitlementGuard.js`, `helpers/DialTierGuard.js`, `controllers/UserController.js`,
`controllers/VideoController.js`, new `helpers/licensing/seatPlan.js`.
`socket-api/dist/src/mcm-call-control-guard.js`.
Kit: `migrations/002_seat_features.sql`, `lib/licensingService.js` (cache clear on seat/plan changes),
`patch_dist.py` (anchors as today: exact text, exactly once, stop on drift).
Portal: `src/hooks/rbac.tsx`, `src/lib/feature-gate.ts` (+ test).
Unchanged: `src/lib/settings-features.ts`, `src/context/organization-context.tsx`, tenant-api (it already
receives the role tree from the caller), the dialplan.

---

## 6. Test plan

**Unit (kit, `node --test`):** resolver: seat plan / no seat / revoked seat / plan `D` / deleted plan /
DB error → company plan; owner always the company plan; add-on overlay only for assigned people; `per:
'account'` overlay for all; custom-role clamp to a lower seat plan; flag `off` never calls the store.

**DB integration (the kit's docker MySQL, `test/db-integration.test.cjs`):** two plans with different
`role_features` (Basic: `video.IS_SHOW=false`; Pro: true). Org on Basic, agent seat on Pro:
`contextForCaller` gives the Pro tree with the flag on and the Basic tree with it off; `report` gives
Basic and logs one "would differ" line.

**Portal:** `tests/feature-gate-test.cjs` for seat higher than, lower than, and absent against the company
plan; Playwright in `mcr.microsoft.com/playwright:v1.55.0-noble` at 1365×615: agent on a Pro seat in a
Basic org sees Video in the menu and route, and an agent on a Basic seat in a Pro org does not.

**Staging (owner's yes, report mode first):**
1. `LICENSING_SEAT_FEATURES=report` on default-api only, for 24 h. Read `seatFeatures: would differ`
   lines and confirm every difference is an intended one.
2. One pilot org: `seat_features=1`, env `on`. Sign in as an agent on each plan, then check the menu,
   route 403s (PERMISSION_ENFORCE), video features and a campaign in a tiered dial mode.
3. Real call on the pilot org: inbound, outbound, transfer, supervisor listen/whisper/barge with socket-api
   still `off`; then socket-api `report`, then `on`. Calls must be seen in the logs
   (memory: smoke must be seen in logs).
4. Flip back to `off` and confirm the trees match the company plan again within 60 s.
