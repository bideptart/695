# Lane C — people, roles and access. Parity sheet rows 29–33

**Builder:** Security Engineer. **Branch:** `security/lane-c-people-access-20260920`.
**Date:** 20 September 2026.
**Status: CLAIMED.** Nothing here is CONFIRMED — that is the Auditor's word, and
nothing in this document has been deployed.

**Every host is named.** Runtime evidence is from **`104.194.8.181`**, hostname
confirmed `reliablesite` by `hostname` at the start of the session, running
`node /var/www/prod/default-api/dist/app.js` as **pid 2089285**, started
**Sat 19 Sep 2026 13:50:20**. Source evidence is from this repository on
**`134.119.214.215`**. **Nothing came from `142.93.121.121`**, which is retired.

---

## In plain English, first

We were asked to check five things about people, roles and who is allowed to see
what. Here is what we found, without the jargon.

1. **There is a door with no lock on it, and it is open to the whole internet
   right now.** Anybody, anywhere, with no password and no account, can type one
   person's e-mail address at our public web address and get back that person's
   company: its name, its postal address, whether it has paid, which plan it is
   on, how many seats it has — and the private name of that company's own
   database. We proved it, and we proved it is not something a screen or a
   customer uses, so closing it breaks nothing. **A fix is written and ready.**
2. **Two of the five roles the owner wants already work properly, one is only a
   label, and one does not exist at all.** The "Supervisor" role — somebody who
   watches a team but changes nothing — has been fully written into the software
   for eleven days. It simply has no entry in the list of roles, so nobody can
   ever be given it. Adding that entry is a small, well-understood job.
3. **The rule "a custom role can never do more than the role it is based on" is
   written down but nothing checks it.** All sixteen custom roles on the platform
   break it. We built the missing check, with tests.
4. **The permission settings cannot tell an agent from a manager.** On most
   plans their permission lists are literally the same file. So turning the
   permission checks on today would not protect anything — the settings behind
   them have to be corrected first. That is a data job and we have described it.
5. **The seats screen is a second, unlocked way to read the staff directory.**
   Any signed-in person can list every colleague's name, e-mail, phone number and
   role through it, and any signed-in person can take a colleague's seat away.

Nothing has been deployed. Everything is saved on GitHub. The questions at the
end are for the owner.

---

## Row-by-row verdict

| Row | Area | Verdict |
|---|---|---|
| 29 | People directory | **PARTLY** — the main list is guarded; two unguarded side doors, one of them unauthenticated |
| 30 | Invitations / provisioning | **ALREADY WORKS** for SCIM and invites; **GENUINELY MISSING** the two lifecycle states the owner named |
| 31 | Roles / permissions | **PARTLY** — the *code* implements the owner's model well; the *data* behind it does not |
| 32 | Admin scope / divisions | **ALREADY WORKS as code, not yet as behaviour** — complete and running, in report mode |
| 33 | Licences / seats | **GENUINELY MISSING** — there is no permission separation on seats at all |

Two of the five rows needed no building on the parts we checked. That is worth
as much as building one.

---

## Row 29 — People directory. **PARTLY**

### What already works, proven

`POST /api/user/list` is properly constructed. Live chain on 181, read from
`dist/routers/userRoute.js`:

```
AuditTrail(PEOPLE_RULES) → AuthMiddleware → RequirePermission("account_setting.access.USER.action.view")
  → ScopeListFilter({ label: "people", mode: "report" }) → Main.list
```

`GET /api/user/detail/:uuid` is tenant-scoped in the handler — the `findOne`
carries `company_uuid` from `req.auth`, so one company cannot read another's
person by uuid. **Checked in the code and not merely assumed**; the handler is
`UserController.js:428`.

### FINDING C-1 — a live, unauthenticated data exposure. **URGENT**

`POST /api/user/info/via/email` is mounted with **no authentication middleware
at all** (`dist/routers/userRoute.js:37`). It takes an e-mail address and returns
that user's company record.

**Proven live, 20 Sep 2026 07:27 UTC, against `https://api2.mycountrymobile.com`,
with no token:**

| Request | Result |
|---|---|
| **Attack** — an address that is not a user | **HTTP 422**, `Cannot read properties of null (reading 'company_uuid')` — it reached the handler and threw. Not an auth refusal. |
| **Attack** — the account owner's own address (their own data, deliberately; no third party's was used) | **HTTP 200** |
| **Control** — `POST /api/user/list`, same client, same minute, no token | **HTTP 401** `Authorization header missing` |

The control is the point: the wall exists and answers 401 elsewhere, so the 422
is not the wall. What came back for the 200:

```
company_info: uuid, payment_status, db_name "mcm_1788249250757",
              plan_uuid, amount, plan_duration, plan_start_date,
              plan_expiration_date, plan_status, address, total_licenses
plan_info:    plan_name, cost, trial period, did_count,
              inbound/outbound/sms/mms/fax rate-card uuids, call_countries…
```

`db_name` is the worst of it. 181 runs **87 MySQL databases, one per tenant**;
this hands an outsider the internal name of a named company's database, keyed on
one e-mail address. It is also an account-existence oracle: 422 means "not a
user here", 200 means "yes, and here is their company".

**Closing it breaks nothing, and that is measured, not assumed:**

| Check | Result | Control |
|---|---|---|
| `grep -rn "info/via/email\|infoViaEmail" src/` | **0 files** | the same grep for `user/list` → **3+ files**, so the grep works |
| `grep "/api/user/info/via/email"` across `logs/requests-2026-09-1{3..9}.log` and `-20` on 181 | **2 hits**, both this session's own two probes above, timestamped 07:27:05 and 07:27:51 | `/api/user/list` in the same files → **201,248 hits** |

Eight days of live traffic, no real caller. **Fix built** — see "What was built".

> This is flagged to the owner the same session it was found, as a live
> exposure, per the security lane's standing rule. It does not become harmless
> because the tenants behind it are staging: the endpoint is on the public API,
> and the record it returned was the owner's own.

### FINDING C-2 — the seats screen is an unguarded second directory

`POST /api/user/licenses` carries `AuthMiddleware` and **nothing else**. Its
handler (`UserController.companyLicenseList`) is correctly tenant-scoped, but it
returns, for every licensed colleague:

> `uuid, role, extension, first_name, last_name, email, phone, profile`
> plus the joined `role_data` and the **full `custom_role_data.permission` JSON**

to **any signed-in person in the company, an AGENT included**. It has no
permission guard, and no `ScopeListFilter`. So whatever the scope filter on
`/api/user/list` would hide — the owner has now decided it must hide it — this
route hands over anyway. Fix built, in report mode; see below for why not
enforced yet.

---

## Row 30 — Invitations and provisioning. **ALREADY WORKS**, with two named gaps

### What already works — do not rebuild it

`services/ScimService.js` on 181 (10,704 bytes, mtime 18 Sep 2026) is a real,
careful SCIM 2.0 implementation:

- `ServiceProviderConfig`, `ResourceTypes` and `Schemas` public (the standard
  says so); **everything else behind a bearer token**.
- `authenticateToken` requires `provisioning.scim.enabled === true`, compares
  `sha256(secret)` with `crypto.timingSafeEqual`, and **fails closed** — the
  policy read returns `{}` on error, so `enabled !== true` and the answer is 401.
- **Every** query is scoped: `listUsers`, `getUser`, `createUser`, `patchUser`,
  `deleteUser` all carry `company_uuid: auth.company_uuid`.
- Create, patch and delete **reuse the very same controller paths** a person
  clicking Admin › People goes through, so provisioning can never do what an
  administrator could not.

`UserInviteService.js` (16,859 bytes, 17 Sep) and `ProvisioningService.js` exist
and are wired. **This row does not need building.**

### FINDING C-3 — the "Pending" state is enforced but never set

`helpers/roleGuard.js` on 181 has `isPendingStatus()` and refuses a role change
to a `PENDING` target with a written customer message. The owner's required
lifecycle — invited → **Pending** → Active — is therefore *guarded*.

But the state is never reached. Live, 181, `users` where `deleted_at IS NULL`:

| status | live people |
|---|---|
| ACTIVE | 139 |
| INACTIVE | 9 |
| SUSPENDED | 1 |
| **PENDING** | **0** |

Control: the query returned three distinct values, so the grouping discriminates.
**The guard is real and the state it guards is unreachable.** Whoever owns the
invite path must set `status = 'PENDING'` on creation and clear it on first
sign-in, or the guard is decoration.

### FINDING C-4 — "recoverable for 72 hours" has no expiry behind it

The route comment on `/api/user/list-deleted` says *"Removed in the last 72
hours"*. Live, 181:

| | |
|---|---|
| soft-deleted users | **4,036** |
| of those, older than 72 hours | **4,034** |
| oldest | **2026-07-31 07:39:28** |
| newest | 2026-09-18 05:30:07 |
| live users | 149 |

Nothing purges. Every person ever removed is still in the table, with their
name, e-mail and phone, seven weeks on. The 72 hours is a screen filter, not a
retention rule. That is a data-protection question as much as a product one.

### Measured, not touched — another agent owns this

`company_security` holds `provisioning.scim.token_hash`, and
`ScimService.ownerAuthFor` builds **the company owner's auth context** from it.
So that one hash is, in effect, the owner's credentials. Four company-settings
reads carry `AuthMiddleware` and nothing else. **That fix belongs to
`fix/tenant-scoping-site-and-company-settings` and those files were not opened.**

One thing to hand that owner: **`/scim/v2` is mounted outside `/api/`** in
`dist/app.js:190`, and the rate limiter only runs when the path starts with
`/api/`. So `/scim/v2/*` is unrated while `/api/scim/v2/*` is rated — the same
router, two different protections. The token is long and compared timing-safely,
so this is not urgent; it is a difference nobody intended.

---

## Row 31 — Roles and permissions. **PARTLY**

### The owner's five-role model, and a second independent route to the same answer

| Owner's role | Stored key | Scope the server enforces |
|---|---|---|
| Company Admin | `ADMIN` | whole company |
| Location Admin | `MANAGER` | assigned locations |
| Group Admin | `SUB-ADMIN` | assigned groups |
| Supervisor | *(nothing)* | — |
| User / Agent | `AGENT` | themselves |

**Four of five already exist and the owner's model matches `adminScope.js`
exactly.** That matters beyond the mapping: the tier correction on
`fix/role-alias-tier-reversal` was settled from the *code* on 181 because the
database could not settle it. The owner has now stated the same hierarchy
independently, from the product side. **Two unrelated routes, one answer.** The
correction is right.

### What already works — the guard layer is good

`helpers/roleGuard.js` on 181 is the single place the rules live, and it is
well made. Read directly, not from its comments:

- **"Only a Company Admin may create another Company Admin" — ALREADY WORKS.**
  `decideRoleChange`: `if (isOwnerRole(requested.systemRole) && !isOwnerRole(caller.systemRole)) refuse(OWNER_GRANT)`.
  `decideNewMemberRole` carries the identical clause for a brand-new person.
- **"The last Company Admin cannot be removed, suspended or downgraded" —
  ALREADY WORKS, and more strongly than asked.** There is no "last admin" count
  anywhere in the dist (control: the same grep found `GROUP_ADMIN_LEVEL` in
  `helpers/adminScope.js`, and an invented marker found 0 — so the zero is real).
  It is not needed, because the invariant is reached a different way:
  - `decidePersonDelete` refuses **any** ADMIN target outright (`OWNER_DELETE`);
  - `decidePersonSuspend` refuses **any** ADMIN target outright (`OWNER_SUSPEND`);
  - `decideRoleChange` refuses a non-owner changing an owner, and refuses
    **everyone** changing their own role (`OWN_ROLE`).

  So the only actor who could downgrade the last admin is that admin, and they
  are refused. **We could not construct a path to zero admins through these
  three routes.** Recorded as an argument, not as a proof: the honest test is
  3a/3c in the verification script, on a throwaway tenant.
- Authorisation never reads the free-text `users.role` column first.
  `RoleResolverService` resolves `custom_role_uuid → parent → roles.name`, and a
  custom role whose parent is missing deliberately refuses to fall back to the
  text — because a custom role once named `ADMIN` made its holder the owner.

### FINDING C-5 — the custom-role ceiling is intended and not enforced

The owner's rule: *"custom roles may never exceed their parent role."* It is
enforced for **role-guard** decisions (who may delete, suspend, change a role),
because those resolve through the parent system role. It is **not enforced for
the permission tree**, which is what the ~100 route guards actually read.

`controllers/Roles/index.js` on 181, `upsertCustomRole`, checks four things —
not editing your own role, the name is not a built-in name, the parent is a
built-in role, the row is your company's — and then writes
`requestObj.permission = permission` **verbatim**. Nothing compares it with the
parent. `services/PermissionTreeService.js` then reads `custom_roles.permission`
**first**, ahead of the plan tree and `roles.permission`.

Live, 181: **16 custom roles across 13 companies, and every one carries a tree
that is not its parent's.** Worked example, the custom role named
"Company Admin" whose parent is `MANAGER` (company `33e9281b-…`), compared leaf
by leaf against the MANAGER and ADMIN rows:

| | |
|---|---|
| leaves in the custom tree / granted | 173 / 168 |
| leaves in MANAGER and in ADMIN / granted | 140 / 133 each |
| granted by the custom role, **switched off** in the parent | **2** — `chat.access.DIRECT_MESSAGE`, `integration.access.ZOHO` (both also off in ADMIN's own tree) |
| granted by the custom role, **not present at all** in the parent | **129** |

**Controls, because this is exactly where a query lies.** The brief warned that
`$.account_setting.access.SITE.action.edit` returned NULL for all four roles and
read as "nobody has it", while the negative control also returned NULL — so the
query could not discriminate. The trees carry a **`plan_features` wrapper**.
Re-run through the wrapper:

| control | result |
|---|---|
| positive: `plan_features.chat.action.edit` | **True** in all three trees — the reader works |
| the brief's wrong path: `account_setting.access.SITE.action.edit` | `<ABSENT>` in all three — the wrapper was the whole problem |
| invented: `plan_features.zzz_invented.action.edit` | `<ABSENT>` in all three — absence is real |

And the 129 are **not** all privilege escalation. That distinction is
load-bearing and is kept in the fix: the custom tree carries whole modules the
built-in trees have never heard of — `campaign`, `ai`, `agent_workday`,
`monitoring_features` — while the built-ins carry `auto_dialer` and
`phone_system_services` which the custom tree lacks. **The seeded built-in trees
predate the campaign, AI and agent-workday features entirely.** That is a
different defect wearing the same clothes, and it is the next finding.

### FINDING C-6 — the permission data cannot tell an agent from a manager

This is the root cause of row 31, and it is why "enforce action coverage" cannot
be delivered by flipping guards.

`roles.permission`, live on 181 — four rows, all `company_uuid = 'PREDEFINED'`,
no `SUPERVISOR` (control: `%AGENT%` → 1 row):

| name | md5 of `permission` | length |
|---|---|---|
| ADMIN | `cba7d75bcf685e57b8ee8344b9cdae6d` | 3443 |
| AGENT | `58d14521348f1ce18c031d9bcfb22a83` | 3443 |
| MANAGER | `58d14521348f1ce18c031d9bcfb22a83` | 3443 |
| SUB-ADMIN | `58d14521348f1ce18c031d9bcfb22a83` | 3443 |

AGENT, MANAGER and SUB-ADMIN are byte-identical, which was already known. What
is new is **how little ADMIN differs**. Compared leaf by leaf, ADMIN and MANAGER
differ in exactly **two** places, both about call-log reports:

```
plan_features.reports.access.CALL_LOG.call_report_permission.all      ADMIN=true  MANAGER=false
plan_features.reports.access.CALL_LOG.call_report_permission.himself  ADMIN=false MANAGER=true
```

Zero keys exist in one and not the other. **The built-in permission trees do not
express the owner's five-role model at all.** Every distinction the product
actually enforces comes from `roleGuard.js` and `adminScope.js` — from code, not
from data.

The effective layer is `role_features`, per (plan, role). Live:

- **51 rows, 17 plans, 3 roles.** There is **no ADMIN row and no SUPERVISOR
  row** in `role_features` at all.
- Comparing the three trees plan by plan: **2 plans** differentiate all three
  roles, **1 plan** differentiates only SUB-ADMIN, **5 plans** have all three
  byte-identical, and **9 plans** have rows whose `permission` is NULL.

Against live customers:

| Plan | companies | live people | AGENT vs MANAGER tree |
|---|---|---|---|
| Ultimate | 49 | 117 | different |
| Professional | 17 | 21 | different |
| Starter | 7 | 1 | **identical** (both 3,968 bytes) |
| Basic | 6 | 6 | **no `role_features` rows at all** → falls through to `roles.permission`, where they are byte-identical |
| Business phone Standard | 4 | 4 | **identical** (all three, 3,662 bytes) |

**17 of the 82 companies have no permission difference whatsoever between an
agent and a location admin.** On those companies, flipping the ~100 report-mode
guards to enforce refuses an agent exactly what it refuses a location admin, and
protects nothing. The 799 AGENT refusals in the 9.5-day log are real, but they
would fall identically on a MANAGER.

**Conclusion: the ~100 guards cannot be enforced until the trees are corrected.
That is a data migration, and it is described below — not smuggled into a route
patch.**

### FINDING C-7 — SUPERVISOR: built everywhere except the one row that makes it real

This is the owner's named gap, and it is smaller and better-defined than it looks.

**Already written and running on 181:**

| File | What it already does for SUPERVISOR |
|---|---|
| `helpers/roleGuard.js` | in `SYSTEM_ROLE_KEYS`; **deliberately excluded from `ADMIN_ROLES`**, so every administrative decision refuses them; `decideNewMemberRole` explicitly permits creating one |
| `helpers/adminScope.js` | **always group level, always the groups they BELONG to**; `defaultsToMemberGroups`; scope cannot be set by hand (`SUPERVISOR_TARGET`); refused `account_setting.access.USER.action.edit` via `SUPERVISOR_CONFIGURE_KEYS`; refused every identity key |
| `services/RoleResolverService.js` | resolves it |
| `services/AdminScopeService.js`, `services/scimMapping.js`, `constants/workdayPermissions.js`, `lib/blockReach.js`, `services/alerts/QueueAlertService.js` | all handle it |

Control: an invented marker `SUPERVISORZZZ` found **0** files; `SUPERVISOR`
found **8**. The zero is real and so is the eight.

**The owner's defining constraint — "monitor a group, no administration" — is
therefore already implemented, in code, on the live box.**

**The single blocker**, found exactly: `RoleResolverService.systemRoles()` loads
only rows from `roles` where `company_uuid = 'PREDEFINED'`. There is no
SUPERVISOR row. So `resolveRequestedRole({ role: "SUPERVISOR" })` normalises the
key, fails `byKey.get("SUPERVISOR")`, and returns the server's own sentence:

> `System role SUPERVISOR is not configured on this platform.`

**What creating it properly requires** (this is the scoping that was asked for):

1. **One row in `roles`**: `company_uuid='PREDEFINED'`, `name='SUPERVISOR'`,
   `description`, `display`, and a `permission` tree.
2. **The tree.** "Monitor, not administer" means: `monitoring` and `reports`
   view on; `agent_workday.action.duty_others` available but off by default (it
   is already a company switch in `constants/workdayPermissions.js`); and
   **nothing** under `account_setting.access.USER.action.add/edit/delete`, no
   `phone_system_action` writes, no `billing`. Deriving it from MANAGER's tree by
   subtraction is wrong — MANAGER's tree is the near-identical one in C-6. It
   should be authored against the live capability list.
3. **17 rows in `role_features`**, one per plan — or accept the
   `roles.permission` fallback and inherit C-6's problem on day one. Note that
   ADMIN has no `role_features` rows either, so there is precedent for the
   fallback; it is a decision, not an oversight to copy blindly.
4. **Position.** Not an admin. `ADMIN_ROLES` already excludes it, and must
   continue to. It sits beside AGENT in authority and above it in visibility.
5. **Backfill: nobody.** Live on 181, users whose stored role label mentions
   "supervis": **0**. Control: labels mentioning "admin": **102**. So there is no
   population to migrate. Whether any of the 13 MANAGERs or 49 SUB-ADMINs are
   *doing* a supervisor's job is a question for each company, not something the
   data can answer. The one place to look is `role-presets.ts`, whose "Group
   supervisor" preset already falls back to `MANAGER` — anyone created from that
   preset was meant to be a supervisor.

### Noticed in passing, not a security defect

Six live people hold a custom role **named "Company Admin" whose parent system
role is `MANAGER`**. The server resolves them correctly as location admins — so
this is not an escalation — but their screen calls them a Company Admin while
the server does not. Against the owner's five-role model that name is now wrong.
The custom-role name check reserves the four built-in *keys*, not their display
names.

---

## Row 32 — Admin scope and divisions. **ALREADY WORKS as code, not as behaviour**

`helpers/adminScope.js` (26,147 bytes, mtime 15 Sep 2026 — older than the
process, so the running process loaded it) is a complete implementation:
`effectiveScope` per role, `levelFitsRole`, `decideScopeChange`,
`GROUP_IDENTITY_KEYS`, `SUPERVISOR_CONFIGURE_KEYS`, and customer-facing refusal
sentences. `middlewares/ScopeListFilter.js` exists and is wired onto
`/api/user/list`.

**It is running in report mode.** It refuses nobody and logs what it would have
hidden. Measured over 9.5 days (`/root/.pm2/logs/default-api-error-23.log`, on
181) and re-stated here to size the change now that the owner has decided it:

| Route | List | Requests | Rows hidden | Users / companies |
|---|---|---|---|---|
| `POST /api/user/list` | people, scope `none` | 18,000 | **66,656** | 27 / 12 |
| `POST /api/tenant/report/agents` | report-agents, scope `none` | 4,729 | 9,533 | 22 / 11 |
| `POST /api/user/list` | people, scope `users` | 2,326 | 10,449 | 3 / 3 |
| `POST /api/tenant/report/agents` | report-agents, scope `sites` | 525 | 1,894 | 8 / 4 |
| `POST /api/tenant/report/agents` | report-agents, scope `users` | 198 | 956 | 3 / 3 |
| **total** | | | **89,488 of 120,435 rows — 74%** | 31 / 13 |

**The owner has decided this, in writing: "All lists, searches, reports and
exports will respect the administrator's scope."** So the figure above is
descriptive — it sizes the change, it is not a reason to soften it.

Two things the decision makes explicit and the current wiring does not yet cover:

- **Scope must govern what an admin can SEE, not only what they can change.**
  `ScopeListFilter` is on three list routes. It is **not** on
  `POST /api/user/licenses` (finding C-2), which returns the same staff data.
  Every list, search, report and export needs the same treatment, and that set
  has to be enumerated before the flag is turned on — otherwise the filter is
  on the front door while C-2 stands open.
- **Turning it on is `ADMIN_SCOPE_ENFORCE`**, which `middlewares/PermissionGuard.js`
  reads separately from `PERMISSION_ENFORCE` precisely so the scope question can
  be enforced on its own. That separation is already built.

**Cross-scope negative tests: written, not fired.** They change data, so they are
written as post-deploy tests naming the throwaway tenant they need — part 3 of
`backend-patches/default-api/tests/verify-people-access-holes.sh`. Staying
read-only on 181 this session was the standing instruction and it was kept.

---

## Row 33 — Licences and seats. **GENUINELY MISSING**

Row 33 is entitlement / permission / seat **separation**. Today there is none.

| Route | Guards today | What it does |
|---|---|---|
| `POST /api/user/licenses` | `AuthMiddleware` only | returns every colleague's identity and permission tree (C-2) |
| `POST /api/user/revoke-license` | `AuthMiddleware` only | revokes any seat in the company; re-points a seat at any `user_uuid` |
| `POST /api/user/buy-license` | `AuthMiddleware` only | a purchase — **owner's lane, not touched** |
| `POST /api/company-license/list` | `AuthMiddleware` only | tenant-scoped, read-only |

So **any signed-in person — an AGENT — can take a colleague's seat away.** There
is no role guard and no permission guard on the path.

**And `revoke-license` writes `user_uuid` without checking the company.** The
`findAll` and the `update` are both scoped to `company_uuid`, but the value
written comes straight from the body:

```js
if (license.user_uuid !== undefined) update_payload.user_uuid = license.user_uuid;
```

Nothing verifies that person is in the caller's company. A seat in company A can
be pointed at a person in company B. That is a cross-tenant write of a foreign
key and it corrupts seat accounting on both sides.

**No destructive proof was fired.** Revoking a seat destroys something. It is
written as post-deploy test 3b, gated behind a throwaway tenant, with its
control.

**The three entitlement layers are genuinely distinct in the code and should
stay that way** — `PlanEntitlementGuard` (what the plan sold),
`PermissionGuard`/`PermissionTreeService` (what the role may do),
`CompanyLicense` (which named person occupies a seat). The defect is not that
they are confused; it is that the third has no guard in front of it.

---

## What was built

**Branch `security/lane-c-people-access-20260920`. Committed and pushed. Not
merged, not deployed, not live verified.**

### 1. `backend-patches/default-api/patch_people_access_holes.py`

A dist patch for `dist/routers/userRoute.js` on 181. One enforcing change, two
measuring ones.

| Route | Change | Mode |
|---|---|---|
| `POST /api/user/info/via/email` | add `AuthMiddleware` | **enforced** — zero frontend callers, zero real live callers in 8 days |
| `POST /api/user/licenses` | add `RequirePermission("account_setting.access.USER.action.view")` | **report** |
| `POST /api/user/revoke-license` | add `RequirePermission("account_setting.access.USER.action.edit")` | **report** |
| `POST /api/user/buy-license` | **untouched** | billing is the owner's lane |

Report mode rather than enforcement is deliberate and is finding C-6: on 17 of
82 companies the key `account_setting.access.USER.action.view` is held equally
by AGENT and MANAGER, so enforcing it today would refuse nobody who matters.
The guards log `permissionGuard: report mode, would have refused` so the
developer can read the real answer from real traffic first.

**The middleware chain is named**, because a Q-2 test once reported three false
failures when requests died at a validator and never reached the gate:

```
helmet → express-mongo-sanitize → hpp → AppRateLimit (/api/* only)
  → Logger → AuditTrail(PEOPLE_RULES) → AuthMiddleware
  → RequirePermission({mode:"report"}) → handler
```

There is **no `validate()`** on any of these four routes, so nothing can die at
a 422 before reaching the gate. That was checked, not assumed.

**Proven in a sandbox built from the exact live bytes** — the sandbox copy and
the live file both hash `ac41dd7ede656e708d5925be91fea952`:

| | |
|---|---|
| default run (no flags) | **check only**, `EXIT=0`, file md5 unchanged — `--check` is the default, board P0-21 |
| `--apply` | applied, `node --check` passed before replacing, backup written in the same operation |
| **`--apply` a second time** | **`ALREADY APPLIED … nothing changed`**, `EXIT=0`, md5 `2072e129…` before and after — **idempotent, proven, unchanged** |
| `node --check` on the patched file | `EXIT=0` |
| `--rollback` | restored md5 **`ac41dd7ede656e708d5925be91fea952`** — the exact preimage — and **proves its own undo**: marker gone, all three anchors back exactly once |

**Nothing on 181 was written to. Every access to 181 in this work was read-only.**

### 2. `backend-patches/default-api/tests/verify-people-access-holes.sh`

The post-deploy proof. Every check is an attack/control pair, because a 401 on
its own could mean the endpoint is broken rather than protected.

Run against the live API **today, before the patch**, it behaves exactly as it
must: the attack **FAILS** (422, the hole is open) while its control **PASSES**
(401 on `/api/user/list`). It is not a vacuous test. After deploy the attack
must flip to 401 while the token-bearing control still reaches the handler.

Part 3 holds the destructive and cross-tenant proofs — seat revoke by an agent,
cross-tenant seat re-point, and the row 32 scope negatives — written out with
their controls and deliberately not fired.

### 3. `src/lib/custom-role-ceiling.ts` + `tests/custom-role-ceiling-test.cjs`

The missing enforcement from finding C-5, as a pure tested module, wired into
`scripts/test-core-regressions.mjs`.

`capToParent(proposed, parent)` returns the proposal with every over-reach
switched off, plus a list of what was taken away — and it keeps the two reasons
apart, because they need different fixes:

- `denied-by-parent` — the parent has the box and it is off. A role-design question.
- `absent-from-parent` — the parent has never heard of the box. That is C-6: the
  seeded tree predates the feature.

It handles the real shapes measured on 181: the `plan_features` wrapper on
either side or neither, `true` / `"true"` / `1` all meaning granted, and
`IS_SHOW` carried through as display rather than permission. Boxes are switched
**off** rather than deleted, so the saved tree keeps the shape every screen
expects.

**50 assertions, 0 failed** — and the suite was proved to discriminate: a
deliberately broken build that collapses `absent-from-parent` into
`denied-by-parent` fails **3** assertions and exits 1; restoring it returns to
50 passed, exit 0.

### Gates

All three measured without a pipe, so the exit code is the command's own.

| Gate | Command | Exit |
|---|---|---|
| 1 | `npm run test:core` | **0** — now carries the 50 new assertions |
| 2 | `npx tsc -b` | **0** |
| 3 | `npx vite build --outDir <writable scratch>` | **0**, built in 52.56 s |

Gate 3 is run into a writable directory on purpose. The repo's own `dist/` is
`drwxr-xr-x root root`, mtime 2026-09-19 13:52 — a day before this branch — so a
plain `npx vite build` as the `ucaas` user fails `EACCES` at `emptyDir` after
compiling successfully. That is board **P0-8** (root-owned build output), not a
defect in this change, and it is recorded rather than dressed up.

---

## What needs an owner decision rather than a patch

Three things. Two of them are no longer open, and are recorded here so the next
reader does not reopen them.

1. **SETTLED — the scope filter.** *"All lists, searches, reports and exports
   will respect the administrator's scope."* Build it. The 66,656 rows / 18,000
   requests / 27 people / 12 companies figure now sizes the work, nothing more.
   **The remaining question is narrower and is a real one: which routes count.**
   `ScopeListFilter` is on three. `POST /api/user/licenses` returns the same
   staff data and has no filter. Someone has to enumerate every list, search,
   report and export before `ADMIN_SCOPE_ENFORCE` goes on, or the filter guards
   the front door while a side door stands open.

2. **OPEN — the permission trees are the real row-31 decision.** Finding C-6.
   The built-in roles do not encode the owner's five-role model; ADMIN and
   MANAGER differ by two booleans, and AGENT, MANAGER and SUB-ADMIN are
   byte-identical. **Correcting this is a schema-and-data job, not a patch**, and
   it is a product decision because it decides what each of the five roles may
   actually do. Our recommendation: author four trees from the owner's five-role
   definitions, add the fifth for SUPERVISOR, and treat the existing rows as
   replaceable. The owner has confirmed twice that the 82 tenants are staging, so
   no compatibility shim is needed — but the migration should still be written
   down and reversible, because "replaceable" is not the same as "disposable".

3. **OPEN — retention.** Finding C-4. 4,034 of 4,036 removed people are older
   than the 72 hours the product promises, the oldest by seven weeks, and nothing
   purges. Whether a removed person's name, e-mail and phone should survive
   indefinitely is the owner's call, not ours.

---

## Deploy handover

**For a developer who was not in this conversation.** Read this section on its
own; it does not depend on anything above.

### What you are deploying

One Python patch against one compiled file on one host. It adds a login
requirement to an endpoint that has none, and adds two logging-only permission
checks. **It does not refuse anybody anything except on the first route.**

### Before you start

| | |
|---|---|
| Host | **`104.194.8.181`**, hostname must read `reliablesite` |
| File | `/var/www/prod/default-api/dist/routers/userRoute.js` |
| Expected preimage md5 | `ac41dd7ede656e708d5925be91fea952` |
| Branch | `security/lane-c-people-access-20260920` |
| Approval | **The owner must approve this deployment explicitly.** Nothing here is pre-approved. |
| Not this host | `142.93.121.121` is retired. Evidence from it proves nothing. |

Confirm you are on the right box and nobody else is mid-deploy:

```bash
ssh root@104.194.8.181 'hostname; ps -o pid,lstart,cmd -p $(pgrep -f "dist/app.js")'
```

### Step 1 — check, and change nothing

```bash
python3 patch_people_access_holes.py /var/www/prod/default-api/dist
```

It writes nothing. `--check` is the default. Expect:

```
CHECK ONLY (pass --apply to write). Target: …/routers/userRoute.js
  preimage md5 : ac41dd7ede656e708d5925be91fea952
  marker       : absent
  anchors      : all 3 found exactly once
nothing was written
```

**If the md5 differs**, do not stop — the anchors are what decide, and another
patch may have landed on this file first. **If an anchor count is not 1, stop**
and come back to the author. Exit 3 means refuse.

### Step 2 — apply

```bash
python3 patch_people_access_holes.py --apply /var/www/prod/default-api/dist
```

It runs `node --check` on the staged file **before** replacing anything, and
writes `userRoute.js.bak-peopleaccess-<timestamp>` in the same operation. Note
that filename down.

### Step 3 — restart, and prove the process is newer than the file

A patch on disk is not a patch in the running process.

```bash
pm2 restart default-api
ssh root@104.194.8.181 'stat -c "file mtime: %y" /var/www/prod/default-api/dist/routers/userRoute.js; \
  ps -o lstart= -p $(pgrep -f "dist/app.js")'
```

**The process start time must be later than the file mtime.** If it is not, the
restart did not take and nothing below is meaningful.

### Step 4 — prove it behaviourally, with a control

```bash
./backend-patches/default-api/tests/verify-people-access-holes.sh
```

Run today, before the patch, this script **fails its first check** (422 — the
hole is open) and **passes its control** (401 on `/api/user/list`). After a
correct deploy the first check must read **PASS 401** and the control must still
read PASS.

Then, with a throwaway account's token, run the check that proves you protected
the route rather than broke it:

```bash
TOKEN=<a token from a throwaway account> ./backend-patches/default-api/tests/verify-people-access-holes.sh
```

The token-bearing call to `/api/user/info/via/email` must reach the handler —
**422 or 200, not 401**. Without that control, a 401 could simply mean the route
is dead. Delete the throwaway account afterwards. Never use a real customer's
credentials for this.

### Step 5 — read what the report-mode guards said

Leave it a few days, then:

```bash
ssh root@104.194.8.181 "grep 'report mode, would have refused' /root/.pm2/logs/default-api-error-23.log \
  | grep -c 'account_setting.access.USER.action'"
# CONTROL, same file, a guard family known to be busy:
ssh root@104.194.8.181 "grep -c 'planGuard' /root/.pm2/logs/default-api-error-23.log"
```

A zero from the first proves nothing until the second is non-zero. **Do not flip
those two guards to enforce on the strength of a quiet log alone** — read finding
C-6 first. On 17 of 82 companies the key is held equally by an agent and a
location admin, so the log will be quiet for the wrong reason.

### If it goes wrong

```bash
python3 patch_people_access_holes.py --rollback /var/www/prod/default-api/dist
pm2 restart default-api
```

The rollback proves its own undo: it refuses to restore a backup that already
carries the marker, and afterwards it verifies the marker is gone and all three
original anchors are back exactly once. Proven in a sandbox to restore md5
`ac41dd7ede656e708d5925be91fea952` exactly.

### What is NOT in this deploy

- `POST /api/user/buy-license` — billing, owner's lane, untouched.
- Any change to the `roles`, `role_features`, `custom_roles` or `users` tables.
  **No customer's role or permission was read-modified anywhere in this work.**
- Turning on `ADMIN_SCOPE_ENFORCE` or flipping `PERMISSION_ENFORCE`.
- The SUPERVISOR role row. That is a data migration and a separate decision.
- The unchecked `user_uuid` write in `revokeCompanyLicense`. It is a handler fix
  in a 163 KB controller and belongs in its own patch with its own proof.

---

## Board rows to add

`docs/PROGRAM-BOARD.md` was **not edited from this worktree** — several agents
are working in parallel and a concurrent edit to the shared board would collide.
These rows are written out so the programme lead can transcribe them. Per the
board's own rule, a row with a blank Evidence cell is OPEN whatever the State
cell says, so each carries its evidence.

| # | Item | Owner | State | Evidence |
|---|---|---|---|---|
| **C-1** | **Unauthenticated people lookup leaks a tenant's database name.** `POST /api/user/info/via/email` has no auth middleware; with no token it returns a named company's uuid, `db_name`, payment status, plan, address and seat count, keyed on one e-mail address. **Live exposure on the public API.** | security | **CLAIMED** | Live 20 Sep 07:27 UTC against `api2.mycountrymobile.com`: attack with no token → 422 *from inside the handler*; control `POST /api/user/list` same minute → 401. Owner's own address → 200 with `db_name: mcm_1788249250757`. Safe to close: 0 callers in `src/` (control: `user/list` → 3+ files); 2 hits in 8 days of `logs/requests-2026-09-1{3..9}.log` on 181, both this session's own probes (control: `/api/user/list` → 201,248). Patch `backend-patches/default-api/patch_people_access_holes.py`, proven idempotent + rollback in a sandbox at the live md5 `ac41dd7e…`. |
| **C-2** | **`POST /api/user/licenses` is an unguarded second People directory.** `AuthMiddleware` only — no permission guard, no `ScopeListFilter`. Returns every colleague's uuid, role, extension, name, e-mail, phone and full custom-role permission JSON to any signed-in person, an AGENT included. | security | **CLAIMED** (report-mode guard added; not enforced) | `dist/routers/userRoute.js:68` on 181; handler `UserController.companyLicenseList`. Enforcement blocked by C-6. |
| **C-3** | **The PENDING lifecycle state is guarded but never set.** `roleGuard.isPendingStatus` refuses role grants to a PENDING target, but no user is ever in that state. | fullstack | **OPEN** | 181, `users` where `deleted_at IS NULL`: ACTIVE 139, INACTIVE 9, SUSPENDED 1, **PENDING 0**. Control: the grouping returned three distinct values. |
| **C-4** | **"Recoverable for 72 hours" has no expiry behind it.** Nothing purges soft-deleted people; removed names, e-mails and phones persist indefinitely. | fullstack | **OPEN** | 181: 4,036 soft-deleted, **4,034 older than 72 h**, oldest 2026-07-31 07:39:28, against 149 live. |
| **C-5** | **The custom-role ceiling is stated and not enforced.** `upsertCustomRole` writes `custom_roles.permission` verbatim; `PermissionTreeService` reads it first. All 16 custom roles across 13 companies exceed their parent. | security | **CLAIMED** (frontend module + tests built; server-side cap not yet written) | 181 leaf-by-leaf comparison with the `plan_features` wrapper and three controls (positive `plan_features.chat.action.edit` → True; the brief's wrong path → ABSENT; invented → ABSENT). "Company Admin"/parent MANAGER grants 2 leaves its parent and ADMIN both deny, plus 129 the parent lacks. `src/lib/custom-role-ceiling.ts`, 50 assertions, mutation-checked. |
| **C-6** | **The permission data cannot tell an agent from a location admin.** Blocks enforcing the ~100 report-mode guards. Needs a schema-and-data decision, not a patch. | owner | **OPEN** | 181: `roles.permission` AGENT = MANAGER = SUB-ADMIN md5 `58d14521…`; ADMIN differs from MANAGER in exactly **2** leaves (`reports…call_report_permission.all` / `.himself`), 0 keys present in one and not the other. `role_features`: 51 rows, 17 plans, **3 roles — no ADMIN row, no SUPERVISOR row**; 5 plans identical across all three, 9 plans NULL trees. **17 of 82 companies** (Starter 7, Basic 6, Business phone Standard 4) have no agent/manager difference at all. |
| **C-7** | **SUPERVISOR exists in code and has no row in `roles`, so it can never be assigned.** The owner's fifth role. | fullstack | **OPEN** | 181: `roles` holds exactly 4 PREDEFINED rows, `%SUPERV%` → **0** (control `%AGENT%` → 1). `SUPERVISOR` handled in **8** live dist files (control: invented `SUPERVISORZZZ` → 0). Blocker located: `RoleResolverService.systemRoles()` loads only `company_uuid='PREDEFINED'`, so `resolveRequestedRole` answers *"System role SUPERVISOR is not configured on this platform."* Backfill population **0** (control: 102 users carry an admin label). |
| **C-8** | **`revokeCompanyLicense` writes `user_uuid` without checking the company.** A seat in company A can be pointed at a person in company B. | fullstack | **OPEN** | `UserController.revokeCompanyLicense` on 181: `findAll` and `update` are scoped to `company_uuid`, but `update_payload.user_uuid = license.user_uuid` comes straight from the body unvalidated. **No destructive proof fired** — written as post-deploy test 3b behind a throwaway tenant. |
| **C-9** | **`/scim/v2` is mounted outside `/api/`, so the rate limiter does not run on it** — while `/api/scim/v2`, the same router, is rated. Not urgent; hand to the SCIM owner. | security | **OPEN** | `dist/app.js:190-191` and the `isApiRoute` test at `dist/app.js:164`. |
