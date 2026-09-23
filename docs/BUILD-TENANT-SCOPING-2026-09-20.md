# Tenant scoping and read guards on default-api — build, 20 September 2026

**Status: CLAIMED. Nothing has been applied, reloaded or deployed.**
Three patches are prepared, proven against the live compiled bytes on a local
copy, and waiting for the owner's approval. The Auditor confirms; the builder
never does.

| | |
|---|---|
| Builder | Full-Stack Engineer (Claude) |
| Lane | Missing **tenant conditions** and **read guards** in default-api's routers and controllers |
| Explicitly NOT in this lane | `PermissionGuard.js`, any guard's **mode**, service bind addresses, role aliases in `src/`, the frontend Company Rules screens |
| Host all evidence came from | **`104.194.8.181` ("181", hostname `reliablesite`)** — the only box running this product's API. `142.93.121.121` is RETIRED and appears nowhere below. |
| Evidence read on | 20 September 2026, from `/var/www/prod/...` on 181, not from a mirror |
| Branch | `fix/tenant-scoping-site-and-company-settings` |

---

## Plain English first

Two problems were reported. **Both are real.** I checked them by reading the
actual code that is running right now on the live server, not a copy.

1. **Anybody can delete anybody's office.** The platform has 82 different
   companies on it. If someone signed in to Company A knows the ID number of an
   office belonging to Company B, they can rename it or delete it. Nothing
   stops them. It is one missing line in four places.

2. **Everybody can read their company's security settings.** Not just the
   bosses — every single person signed in to a company can read that company's
   security rules, the full history of who changed them, *and* a scrambled copy
   of the password-like token that lets an outside system create staff accounts.

I have written the fixes. **I have not switched any of them on.** I also found
one thing that would have gone badly wrong if I had done the obvious fix for
problem 2 — see "The trap" below.

---

## FINDING 1 — offices can be deleted across companies. **HOLDS.**

### The evidence

`/var/www/prod/default-api/dist/controllers/SiteController.js` on **181**,
md5 `8cb9768767e92020f6e18a276e8d2362`:

| Line | What it does | Scoped by company? |
|---|---|---|
| 32 | `where: Object.assign({ company_uuid }, …)` — list | **YES** ← control |
| 62 | `where: { name, address, postal_code }` — duplicate check | **NO** |
| 78 | `{ where: { uuid }, returning: true }` — update | **NO** |
| 100 | `Site.destroy({ where: { uuid } })` — delete | **NO** |
| 113 | `company_uuid: req.auth?.company_uuid` — site user list | **YES** ← control |

**Two positive controls in the same file, same ORM, same request object.** The
absence at 62, 78 and 100 is real, not a grep artefact.

`uuid` is the primary key of `sites` and is global across all 82 tenant
databases, so nothing narrows those three queries to the caller's own company.

`/var/www/prod/default-api/dist/routers/siteRoute.js`, md5
`628695f002cbc64388e27a6b0134f9f0`:

```
:19  upsert  AuthMiddleware + RequirePermission(…, {mode:"report"})
:20  delete  AuthMiddleware + RequirePermission(…, {mode:"report"})
:23–36  every /policy/* route ALSO carries RequireAdminRole    ← control
```

Report mode logs and does not refuse, so in practice those two routes are
"signed in" and nothing that says no. Fourteen routes below them in the same
file carry `RequireAdminRole`, so the router demonstrably knows how to gate a
route when it wants to.

**Net: any signed-in user of any company can rename or delete any office of any
of the 82 tenants, given its uuid.**

### Two corrections to the report, in the project's favour and against it

**Against the report — the duplicate check is worse than "not scoped".** It is
also a cross-tenant information leak the other way round. A customer trying to
create an office called "Head Office, 1 High Street, EC1A 1BB" gets a 422 saying
one already exists — when it belongs to a different customer entirely. The 422
confirms the other company's office. It is simultaneously a data leak and a
functional bug (a legitimate creation is blocked by a stranger's record).

**In the project's favour — "irreversible" is too strong.** `models/Site.js`
line 121 is `paranoid: true` with `deletedAt: 'deleted_at'`, so `Site.destroy`
writes a timestamp rather than removing the row. A cross-tenant delete is
**recoverable by clearing `deleted_at`**. It is still a serious outage for the
victim — the office vanishes from their account and every number carrying that
`site_uuid` is orphaned until somebody fixes it by hand — but the data is not
gone. This matters for how urgently it must be fixed and for what the rollback
has to undo, so it is recorded rather than left as stated.

### Not proven, and deliberately not attempted

**No cross-tenant delete was attempted against a real customer.** The auditor
did not, and neither did I. The finding is proven from the compiled code plus
the two positive controls in the same file. The destructive case is written into
the post-deploy test and is gated behind `--throwaway`, which requires a
disposable tenant.

---

## FINDING 2 — company settings readable by everyone. **HOLDS, and it is worse than reported.**

### The evidence

`/var/www/prod/default-api/dist/routers/TenantRouter/tenantCompanySettings.js`
on **181**, md5 `f4e1d0f0608908409aad6fab15b8f291`:

| Line | Route | Guards |
|---|---|---|
| 14 | `list` | `AuthMiddleware` and nothing else |
| 15 | `get` | `AuthMiddleware` and nothing else |
| 18 | `save` | `AuthMiddleware` + `RequirePermission` + `RequireCompanySectionPermission` ← **control** |
| 19 | `history` | `AuthMiddleware` and nothing else |
| 20 | `policy` | `AuthMiddleware` and nothing else |

The `save` line sitting between them, carrying two guards, is the control.

**It is deliberate.** `/var/www/prod/tenant-api/dist/controllers/CompanySettingsController.js`
(md5 `cfaa558e6bff3ea943f2a7da9a59eea0`) says so in its own header, lines 4–9 —
"list … everyone signed in", "get … everyone signed in", "history … everyone
signed in", "policy … everyone signed in", against "save … ADMIN only". Being
deliberate is not the same as being safe.

`company_security` is a valid section name: it matches tenant-api's
`SECTION_NAME_RE = /^[a-z][a-z0-9_]{1,63}$/`
(`helpers/companySettingsSections.js:27`).

### The escalation the report did not have

`dist/services/ScimService.js` on 181 names exactly what lives in that one
section (lines 5–8, 34, 39, 43, 58):

| Field | What it is |
|---|---|
| `provisioning.scim.token_hash` | **sha256 of the SCIM bearer token** — an offline-crackable credential that, when matched, returns the company owner's auth context |
| `allowed_domains` | which e-mail domains may sign in |
| `idle_timeout` | `{enabled, seconds}` |
| IP allowlist + break-glass windows | `services/IpAllowlistService.js`, `lib/ip-allowlist.js` |

`list` returns every section unfiltered, so **an ordinary agent already receives
the SCIM token hash and the IP allowlist today**, and `history` returns every
previous version of them with the name of whoever changed it. An attacker who
has one agent account learns which IP addresses bypass the allowlist and gets a
hash to work on offline.

### One precision the report should carry

This is **not** a cross-tenant hole. `TenantCompanySettingsController.js` takes
`db_name` from `req.auth` (line 33) and every read goes to the caller's own
tenant database. It is a **within-company privilege** problem: every member of
the company, not every member of the platform. That distinction changes the
severity and it should not be blurred.

### The 8-tenant figure is the auditor's, not mine

The report's "8 tenants have a `company_security` row today, against a control
of 330 `company_settings` rows across 82 tenant databases" is **carried from the
auditor and not independently re-derived here**. Reading the database
credentials on 181 was refused by this session's sandbox (`Production Reads`).
I did not work around the refusal. It is attributed rather than claimed.

---

## The trap: a read guard **does** break a legitimate screen

The brief asked me to establish this before proposing a guard. **It does, and
the obvious fix would have been a platform-wide outage.**

`list` is not an admin read. It is the load-bearing read of the entire website.
`src/lib/company-settings-api.ts` → `listSections()` is called by
`fetchCompanyDefaults` in `src/lib/company-defaults.ts`, and
`fetchCompanyDefaults` has **roughly sixty call sites**. Two settle it:

| Call site | Who it runs for |
|---|---|
| `src/layout/auth-layout.tsx:34` → `useIdleTimeout()` | **every signed-in page, every user** |
| `src/components/custom/company-logo-mark.tsx:26` | the header logo, every page |

plus `use-recording-access.ts`, `use-transfer-permissions.ts`,
`use-messaging-permissions.ts`, `use-voicemail-retention.ts`,
`use-group-caller-id-options.ts`, `use-setup-progress.ts` and `lib/company-policy.ts`.

**An administrators-only `list` would leave every non-administrator on the
platform with no header logo, no idle timeout, no recording-access rule, no
transfer permissions and no messaging permissions.** That is an outage, not a
fix. It is the same class of near-miss the `B-NEW-4` note in `RELEASE-LOG.md`
records: a change that looks one line wide and is platform wide.

`get` cannot be blanket-guarded either. Its non-admin callers are:

| Call site | Section | Who needs it |
|---|---|---|
| `src/hooks/use-agent-duty.ts:172` | `duty_policy` | every agent — the duty control in the header |
| `src/hooks/use-agent-duty.ts:184` | `break_reasons` | every agent — the break menu |
| `src/hooks/use-campaign-timers.ts:22` | `campaign_timers` | every agent on the preview dialer |
| `src/pages/admin-settings/company/company-queue-grace.tsx:30` | `queue` | — |
| `src/pages/admin-settings/numbers/number-list/index.tsx:221` | `main_number` | — |

**None of them asks for `company_security`.** Checked with the control that the
same search does find `company_security` where it genuinely is read
(`use-idle-timeout.ts:55`, `authentication.tsx:40`, `company-security.tsx:97`).

`history` has exactly one caller — `company-change-log.tsx:75`, an admin screen.
`policy` has **no caller at all**: no entry in `src/services/api/routes.tsx` and
no import anywhere in `src/`.

### So the fix is by shape, not by route name

| Shape | Routes | Rule |
|---|---|---|
| Returns **everything** | `list`, `policy` | **Redact** for a non-administrator. Never refuse. |
| Names **one section** | `get`, `history` | Refuse **only** when that section is sensitive. |
| Writes **one section** | `save` | Refuse **only** when that section is sensitive. |

`save` is included on purpose. Without it, a caller who was redacted on read and
then saved the screen back would overwrite the SCIM token hash and the IP
allowlist with their reduced copy. Read and write are gated by one rule so that
cannot happen.

A non-administrator keeps `company_security.idle_timeout` and nothing else from
that section — an **allowlist, not a denylist**, so a sensitive key added to
that section next month is hidden by default rather than exposed by default.
`idle_timeout` stays because the hook on every page needs it, it is not a
secret, and the timeout is enforced server-side in `AuthMiddleware.js:154–164`
regardless of what any browser reads.

**Answer to the brief's question: yes, an ordinary user genuinely needs `list`
and needs `get` for five sections. The fix is scoped to the one section that
matters rather than blanket-guarding all four routes.**

---

## What was built

Three patches. **They are separate on purpose** — see TS-1b.

| Ref | What | Files on 181 | Approve separately? |
|---|---|---|---|
| **TS-1** | Tenant scoping on office duplicate-check, update and delete | `dist/controllers/SiteController.js` | the security fix |
| **TS-1b** | `RequireAdminRole` on office upsert and delete | `dist/routers/siteRoute.js` | **a product decision, not a security fix** |
| **TS-2** | Company-settings read guard + redaction | `dist/middlewares/CompanySettingsReadGuard.js` (new), `dist/routers/TenantRouter/tenantCompanySettings.js`, `dist/controllers/Tenant/TenantCompanySettingsController.js` | the security fix |

### Files added to this repository

```
backend-patches/default-api/patch_site_tenant_scope.py
backend-patches/default-api/apply-site-tenant-scope.sh
backend-patches/default-api/rollback-site-tenant-scope.sh
backend-patches/default-api/patch_site_admin_role.py
backend-patches/default-api/apply-site-admin-role.sh
backend-patches/default-api/rollback-site-admin-role.sh
backend-patches/default-api/patch_company_settings_read_guard.py
backend-patches/default-api/apply-company-settings-read-guard.sh
backend-patches/default-api/rollback-company-settings-read-guard.sh
backend-patches/default-api/CompanySettingsReadGuard.dist.js                the new middleware, as shipped
backend-patches/default-api/src/middlewares/CompanySettingsReadGuard.ts     its source twin
backend-patches/default-api/src-twin-site-tenant-scope.diff                 source twin for TS-1 and TS-1b
backend-patches/default-api/tests/verify-site-tenant-scope.sh               post-deploy
backend-patches/default-api/tests/verify-company-settings-read-guard.sh     post-deploy
backend-patches/default-api/tests/company-settings-redaction-test.cjs       unit test, runs now
```

### TS-1b is separate, and approving TS-1 does not approve it

TS-1 closes the cross-tenant hole **on its own**: once the controller scopes by
company, no uuid from another tenant can be renamed or deleted, whatever role
the caller holds. TS-1b answers a different question, inside one company: *may a
non-administrator who has been given the SITE box on the Roles screen manage the
company's offices?* That changes what the product is, which under
`docs/BUILD-SCOPE.md` §4a rule 4 comes back to the owner. It ships as its own
script with its own approval.

---

## Proof, run — not claimed

Every line below was executed against the **exact live bytes** pulled from 181,
in a scratch copy. Nothing on 181 was written.

### Idempotency and md5

| File | md5 live (181) | md5 after patch | Second run |
|---|---|---|---|
| `SiteController.js` | `8cb9768767e92020f6e18a276e8d2362` | `91403457accfbac9c1e3993eb1df7b11` | `ALREADY APPLIED`, md5 unchanged |
| `siteRoute.js` | `628695f002cbc64388e27a6b0134f9f0` | `1db9325d5a3a927c94892acaae4ebca2` | `ALREADY APPLIED`, md5 unchanged |
| `tenantCompanySettings.js` | `f4e1d0f0608908409aad6fab15b8f291` | `c1c80479d7dd0de756af9e2f485f614c` | `ALREADY APPLIED`, md5 unchanged |
| `TenantCompanySettingsController.js` | `e7f7c803d3c9f4b59d0782cb8d840a9b` | `339db4a962fff8b204fcea7423db27d6` | `ALREADY APPLIED`, md5 unchanged |
| `CompanySettingsReadGuard.js` (new) | — | `6517a01c8865cdd41e06b536d211be09` | installed only if absent |

The "after" column is a **prediction for 181**: same input bytes through the
same patcher give the same output. The apply scripts print both and the
verification compares them, in the style of the Q-2 deploy that predicted its
own md5 exactly.

- `--check` is the **default** for all three apply scripts (board P0-21). Proven:
  a `--check` run left the md5 untouched.
- `node --check` passes on all five files after patching.
- Each patcher writes its `.bak-…-<timestamp>` **in the same operation as the
  rewrite** (`shutil.copy2` immediately before the write).
- Each patcher asserts **every anchor appears exactly once** and aborts
  otherwise, and asserts named **controls are unmoved** afterwards.

The marker-count assertion earned its place during this build: the first run of
`patch_site_tenant_scope.py` **aborted before writing** because it expected four
markers and found three. That was a real off-by-one in my own patcher, caught by
the patcher rather than by the live server.

### The rollback proves its own undo

Restoring the newest backup returned **every file bit-for-bit to its live md5**:

```
PASS  controllers/SiteController.js                     -> 8cb9768767e92020f6e18a276e8d2362
PASS  routers/siteRoute.js                              -> 628695f002cbc64388e27a6b0134f9f0
PASS  routers/TenantRouter/tenantCompanySettings.js     -> f4e1d0f0608908409aad6fab15b8f291
PASS  controllers/Tenant/TenantCompanySettingsController.js -> e7f7c803d3c9f4b59d0782cb8d840a9b
```

with `node --check` passing after each restore, `MCM_SITE_ADMIN_ROLE_V1` back to
0 occurrences, and — the control that says the undo was surgical — the two
**pre-existing** markers `MCM_PERM_SHADOW_V1` and `MCM_AUDIT_TRAIL_V1` still
present in `siteRoute.js`.

The TS-2 rollback restores the router **before** removing the new middleware, so
a reload landing in between never finds a `require()` pointing at a file that is
gone.

### Unit test

`node backend-patches/default-api/tests/company-settings-redaction-test.cjs` —
**17 assertions, all passing**, against the shipped bytes
(md5 `6517a01c8865cdd41e06b536d211be09`). Every removal assertion is paired with
a control, because "the secret is not in the output" also passes when the
function returns nothing at all:

| Proven gone | Paired control |
|---|---|
| SCIM `token_hash` | `idle_timeout` still `{enabled:true, seconds:900}` |
| `allowed_domains` | `version` still 4 |
| IP allowlist entry | an **administrator still sees the token hash** |
| break-glass window | `break_reasons` section entirely untouched |
| `updated_by` / `updated_by_name` | section flagged `redacted: true` |

Also proven: the redaction works when the section was stored as a **JSON
string** rather than an object, which is the other shape that genuinely turns up
(tenant-api's `helpers/companySettingsSections.js:31` says so).

### Build gates

I changed **no file under `src/`**, so there is nothing of mine for ESLint to
check.

**Corrected. An earlier draft of this document said `npm run build` exited 0.
That was wrong, and it was wrong in the way this project keeps getting caught
by.** The command had been run as `npm run build 2>&1 | tail -30`, and the exit
code of a pipeline is the exit code of `tail`, not of `npm`. I read `tail`
succeeding as the build succeeding. Re-run without a pipe:

```
npm run build > build.log 2>&1
REAL npm exit code: 1
```

**`npm run build` FAILS for the `ucaas` account, and did so before this change.**
It fails at the third stage:

```
✓ 5796 modules transformed.
✗ Build failed in 43.09s
error during build:
EACCES: permission denied, rmdir '/home/ucaas/mycountrymobile-web/dist/assets'
```

`dist/` is `drwxr-xr-x root root`, and `ucaas` is not in sudoers. The same
root-owned-artefacts problem as board **P0-8**.

What is therefore genuinely proven, and what is not:

| Stage | Result | Strength |
|---|---|---|
| `test:core` | `38 passed, 0 failed`, "Core regression gate passed against freshly compiled source" | **proven** — the tool said so in its own words, not via an exit code |
| `tsc -b` | no diagnostics emitted | **proven enough** — tsc prints its errors |
| `vite build` | **FAILS: EACCES writing `dist/`** | pre-existing environment fault, not a code fault |

The control that it is not mine: the failure is `EACCES` on a *directory*, after
`✓ 5796 modules transformed` — every module compiled. And this change touches
**zero files under `src/`**, so there is nothing of mine in that bundle.

**Consequence worth acting on: the build gate in
`.claude/agents/fullstack-engineer.md` — "npm run build … all three pass before
you claim anything" — is currently UNMEETABLE by any agent running as `ucaas`.**
Nobody can satisfy it until someone with root runs
`chown -R ucaas:ucaas /home/ucaas/mycountrymobile-web/dist`. Raised here rather
than quietly skipped.

**None of this is a statement about my work either way.** This checkout carries
45 modified `src/` files belonging to other builders, so what the first two
stages exercised was their code, not mine.

---

## What I could NOT verify, stated as owed rather than assumed

### 1. `sites` rows with a NULL owner — **blocks TS-1 approval**

`models/Site.js:27–30` declares `company_uuid` as `allowNull: true`. Any
`sites` row whose `company_uuid` is NULL becomes **unreachable to its own
administrator** the moment TS-1 lands, because no caller's `company_uuid` can
equal NULL. Before approving, run against each tenant database:

```sql
SELECT COUNT(*) FROM sites WHERE company_uuid IS NULL AND deleted_at IS NULL;
```

Expected: 0. If it is not 0, those rows need an owner first, or a security fix
becomes an outage for those customers.

### 2. Non-admin roles holding the SITE permission — **blocks TS-1b approval**

Whether any custom role on any of the 82 tenants grants
`account_setting.access.SITE.action.edit` to someone who is not ADMIN, MANAGER
or SUB-ADMIN. If zero, TS-1b is pure hardening. If not zero, it removes
something real people can do today.

**Both of these are database reads, and this session's sandbox refused to read
the database credentials on 181 (`Production Reads`). I did not work around the
refusal.** They need either an owner-granted read or a human with DB access.

### 3. The mobile app

`policy` has no caller in this website. It is **redacted rather than gated** for
that reason: the mobile app lives in its own repository this session cannot see,
and a redacted reply keeps an unknown caller working while still closing the
leak. If the mobile app needs the full security section, that is a product
decision, not a bug in this patch.

---

## The post-deploy tests I would run

### `tests/verify-site-tenant-scope.sh`

**Every middleware in front of what it tests is named in the script header**, in
order — because a Q-2 verification once reported three false failures when the
requests died at a validator and never reached the gate:

```
POST /api/site/upsert/:uuid?
  1. AuditTrail(SITE_RULES)                    router-level .use()
  2. AuthMiddleware                            401; also idle timeout + IP allowlist
  3. RequireAdminRole                          only if TS-1b shipped
  4. RequirePermission(…, {mode:"report"})     LOGS, NEVER REFUSES
  5. catchErrors(upsert) -> SiteValidator      *** 422 HAPPENS HERE ***
  6. the tenant scoping TS-1 added
```

Step 5 is this route's version of the Q-2 trap. Joi requires `name`, `address`,
`state`, `city`, `country` **and** `timezone`, and rejects any key it does not
know. **A 422 means the test body is wrong, not that the fix works.** Every
request in the script sends exactly those six keys, and row 0 asserts a complete
body returns 201 — proving the test gets past the validator before any
conclusion is drawn from a refusal.

| Row | Test | Want |
|---|---|---|
| 0 | no token; a complete body is not a 422 | 401; 201 — **the test discriminates** |
| 1 | **attack:** B renames A's office | 404 (not 403 — do not confirm it exists) |
| 2 | **control:** A renames A's own office, and the rename shows in A's list | 201, and the new name present |
| 3 | A creates an office matching B's name+address | 201 — the cross-tenant duplicate leak is closed |
| 4 | **attack:** cross-tenant delete | **only with `--throwaway`, against a disposable tenant** |
| 4 | **control:** the owner deletes its own office | 200 |
| 5 | clean-up: no test office left behind | 0 |

Row 2 is the row that matters most. A fix that scopes so tightly nobody can edit
their own offices is a different outage, and row 2 is what catches it.

**Without `--throwaway` the destructive row is SKIPPED, and a skip is not a
pass.** The script says so in its own output.

### `tests/verify-company-settings-read-guard.sh`

| Row | Test | Want |
|---|---|---|
| 0 | **control:** an agent can still `list` | 200 — if this ever fails, the platform is broken for every non-admin |
| 1 | agent's `list`: token hash gone, `allowed_domains` gone, **`idle_timeout` kept**, flagged `redacted` | redacted, not refused |
| 2 | **control:** the admin's `list` is *not* redacted | without this, row 1 passes on a company that never stored a security section and proves nothing |
| 3 | agent `get`/`history` of `company_security`; admin same | 403 / 403; 200 / 200 |
| 4 | agent `get` of `break_reasons`, `duty_policy`, `campaign_timers`, `queue` | 200 or 404 — **never 403**; these are what agents work with |
| 5 | agent `save` of `company_security`, then agent `save` of a section they *may* save | 403, then not-403 — **this is what proves the new guard refused, not one of the three guards in front of it** |
| 6 | agent `policy` | no token hash |

Row 5 exists because `save` has three guards ahead of the new one, so a bare 403
proves nothing about which one fired.

**Row 5's admin control carries a warning in the script**: a save *replaces* the
section, so running it against a real company with an empty `settings` object
would wipe the SCIM token, the allowlist and the domains. The script tells the
operator to write the company's current section to a file first or skip the row
and say so.

---

## Out of my lane — handed over, not fixed

Found while sweeping, deliberately **not touched**:

1. **`dist/routers/Admin/siteRoute.js` has no `AuthMiddleware` at all** on
   `/site-list`, `/site/upsert/:uuid?` and `/site/delete/:uuid`, and
   `Admin/SiteController.js:113` destroys by uuid with no company condition.
   Whether that router is publicly mounted was **not** determined here. This
   looks like the board's **P0-5** ("a live no-credential hole for anything on
   181") and belongs to the security engineer. **Flagged, not investigated.**

2. **`dist/controllers/DID/DidController.js`** has several `where: { uuid }`
   writes with no company condition (lines 483, 861, 877, 1700, 1925). Commit
   `92fcceb` ("Numbers audit: … six write paths ignore the tenant") already
   covers this ground; not duplicated here.

3. **`dist/controllers/CRMController.js:260,263`** — same pattern, unassessed.

**Scope of the sweep, stated honestly:** `grep 'where: { uuid }'` across
`dist/controllers`, which does **not** catch a WHERE clause spread over several
lines. Control: the same grep returns 52 hits inside `Admin/` (where unscoped is
by design for a platform operator), so the search works. Among the
tenant-facing controllers, **`SiteController.js` is the only one with an
unscoped `destroy`**.

---

## Change card

> **What:** Make office edit/delete only work inside your own company, and stop
> ordinary staff reading their company's security settings and the token that
> creates staff accounts.
>
> **Why:** Today anyone signed in to any of the 82 companies can rename or
> delete any other company's office if they know its ID, and any member of staff
> can read their company's security rules, the full change history, and a
> scrambled copy of the provisioning token.
>
> **Where:** Server **181** (`104.194.8.181`), `/var/www/prod/default-api/dist`.
> Branch `fix/tenant-scoping-site-and-company-settings`. Five files: one new,
> four patched.
>
> **Customer effect:** Administrators notice nothing. Staff who are not
> administrators stop seeing the company security section in full — they keep
> the automatic sign-out setting, which is the only part any screen of theirs
> uses. Nobody loses a screen they use today.
>
> **Risk:** Medium, and it is honest about why. The office fix is small and
> tightly asserted. The settings fix touches the read that **every page of the
> website** depends on, which is exactly why it redacts instead of refusing —
> and why the first row of its test is "an agent can still list".
>
> **Testing:** Patchers proven idempotent with predicted md5s; rollback proven
> bit-for-bit; 17 unit assertions with paired controls; two post-deploy scripts
> with the middleware chain written into them.
>
> **Saving:** Pushed to GitHub on a named branch. Saving is not releasing.
>
> **Release:** **Saved only.** Nothing applied, nothing reloaded, nothing
> deployed. Two database questions must be answered before TS-1 and TS-1b can
> be approved, and this session was not permitted to answer them.

---

## Status table

| Ref | Item | Status | Evidence |
|---|---|---|---|
| TS-1 | Office update/delete/duplicate scoped to the caller's company | **CLAIMED** | this document; patcher proven on the live bytes; NOT applied |
| TS-1b | `RequireAdminRole` on office upsert/delete | **CLAIMED — needs an owner decision first** | this document; product decision under §4a rule 4 |
| TS-2 | Company-settings read guard + redaction | **CLAIMED** | this document; 17 unit assertions; NOT applied |
| TS-3 | `sites` rows with NULL `company_uuid` | **OPEN — blocks TS-1** | DB read refused to this session |
| TS-4 | Non-admin roles holding the SITE permission | **OPEN — blocks TS-1b** | DB read refused to this session |
| TS-5 | `Admin/siteRoute.js` has no `AuthMiddleware` | **OPEN — security engineer's lane** | read on 181; mounting not determined |

**No row here may be promoted by the builder.** The Auditor confirms.
