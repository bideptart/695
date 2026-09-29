# Live product baseline — company creation / company settings — 2026-09-28

## One-paragraph answer

The live product **broadly matches its own source code** (commit `c3cc5477`) for the
company-settings screens (Company Policies / Phone Rules / Greetings): the versioned
section-store API (`/api/tenant/user/company-settings/{list,get,save,history,policy}`)
is deployed on both ends, is mounted with `TenantAuthMiddleware` and an admin-only save
gate, and live data across every tenant that has used it (39 of 82 reachable tenant
databases) shows **zero** `company_settings.version` / `company_settings_history`
mismatches — saves persist and version correctly with no exceptions found. Two
previously-documented UI bugs in this area (**B-01** "Name field blocks Save on Company
Rules", **B-02** "false failure past 200 locations on Make Main") are both **fixed** in
source and the fix is confirmed present in the deployed chunks
(`company-rules-form-C2e-FmPu.js`, `index-Yx5JTHqd.js`). The one real, live divergence is
in **company creation, not company settings**: none of the three self-signup code paths in
`AuthController.js` on the backend (regular signup, signup-v2, SAML JIT) ever call the
`generateDefaultGeneralSetting`-style seeding the People→Add-Users path uses — the new
ADMIN user's `settings` column is left SQL `NULL`. This is confirmed live: **15 of 73**
non-deleted companies on the platform have a NULL-settings ADMIN user, including the most
recently created company on the whole platform (`Smart Education System`, created
2026-09-22) and at least one fully-verified, payment-verified, actively-trialing company
(`sushil`, id 82, created 2026-09-17) — this is not merely stale test data. A second,
smaller surprise found while tracing this: the backend's *compiled* `CompanySettingsController.js`
on 104.131.68.96 (running, `dist/`) contains an admin-password-redaction feature that the
*on-disk* `.ts` source next to it does **not** contain — the dist was hand-patched or
rebuilt from a newer source than what is checked in at that path, so a future rebuild
from that `.ts` would silently drop the redaction. Nothing was changed, applied, or
restarted to produce this report.

---

## Flow 1 — Company creation (self-signup / admin-created)

**SOURCE says** (backend, no `src/` on this host — deployed as compiled `dist/` only,
so "source" here is the running `dist/controllers/AuthController.js`, cross-checked
against the frontend repo's own design note):
- `docs/audit-2026-09-03/appendix-b-people-roles.md:125,376` (repo `c3cc5477`):
  *"`addMember` builds settings from `generateDefaultGeneralSetting` (`:1590-1607`)"* for
  the People→Add-Users path, but *"the server never reads the Company Default"* for a new
  person, and this doc never claims signup itself seeds anything — it only documents the
  add-member path.
- Backend `ssh mcm-backend-new`, `/var/www/prod/default-api/dist/controllers/AuthController.js`:
  three separate `User_1.default.create({...})` call sites build the new ADMIN row for
  (a) standard signup (`:1334`), (b) signup-v2 (`:1728`), (c) an OIDC/quick-signup path
  (`:3150`). All three set `first_name, role, role_uuid, last_name, phone, email,
  extension, company_uuid, site_uuid, status, created_by, password` — **none sets
  `settings`**. A fourth path, SAML JIT provisioning (`samlJitProvision`, `:478-492`),
  is even thinner (no `settings`, no `phone`, role forced to `AGENT`).

**DEPLOYED BACKEND**: is exactly what was read above — this *is* the running code
(`pm2 show default-api` → `script path /var/www/prod/default-api/dist/server.js`,
status `online`). `grep -n 'generateDefaultGeneralSetting\|seedNewUserSettings'
AuthController.js` → 0 hits anywhere in the file.

**DEPLOYED FRONTEND**: not in scope for this gap (it is server-side at account
creation, before any screen loads); not separately checked.

**LIVE DATA — is/isn't consistent, with control**:
```
mysql -N -e "
  SELECT (SELECT COUNT(*) FROM mycountrymobile_db.companies WHERE deleted_at IS NULL) total,
         (SELECT COUNT(DISTINCT c.id) FROM mycountrymobile_db.companies c
            JOIN mycountrymobile_db.users u ON u.company_uuid=c.uuid AND u.role='ADMIN'
          WHERE u.settings IS NULL AND c.deleted_at IS NULL) admin_null,
         (SELECT COUNT(DISTINCT c.id) FROM mycountrymobile_db.companies c
            JOIN mycountrymobile_db.users u ON u.company_uuid=c.uuid AND u.role='ADMIN'
          WHERE u.settings IS NOT NULL AND c.deleted_at IS NULL) admin_has;"
```
→ `total=73  admin_null=15  admin_has=58`.

Positive control (settings ARE populated when the flow works): company 78
(`Unified Testing 654`, uuid `1dccbdd9-…`, created 2026-09-15) — ADMIN
`ashrafdalal@ucaas.co.in`, `settings IS NULL` = 0, and the row contains a full
`{role, group, recording, ...}` JSON blob. Its tenant DB `mcm_1789467766626.company_settings`
also has 6 populated sections all at version 2 with matching `company_settings_history`
rows — proof the surrounding machinery works when a company is actually used.

Failing examples, not cherry-picked test noise:
- Company 82 `sushil` (uuid `508043ed-…`, created 2026-09-17 12:11:57):
  `is_trial=Y, plan_status=ACTIVE, email_verified=1, payment_verified=1` — a real,
  verified, paying-or-trialing account — its one ADMIN user `sushil@gmail.com` has
  `settings IS NULL`. Its tenant DB `mcm_1789647117826` also never got a
  `company_settings` table at all (12 tables only, vs. 16 for an active tenant),
  consistent with nobody's session ever having exercised the company-settings API for
  this tenant either.
- Company 85 `Smart Education System` (uuid `b9051fe0-…`, created 2026-09-22 12:11:29)
  — the newest company on the entire platform as of this audit — `email_verified=1,
  payment_verified=0`; ADMIN `gosedu91@gmail.com` has `settings IS NULL`.
- 13 more (mostly named `QA Trial …`, `Signup v2 test …`, `F2 Token …` — internal test
  signups, but the mechanism failing is the same one that failed for `sushil`).

**CONCLUSION: DIVERGES.** Company creation does not seed the new admin user's settings
the way the rest of the codebase's own documentation says a "new person" should get
company-shaped defaults; this is a genuine, live, reproducible gap in ~20% (15/73) of
real company records, not a documentation-only or historical issue — it reproduces on
the most recently created company on the platform.

---

## Flow 2 — Company Policies / Phone Rules / Greetings screens

**SOURCE says** — `src/pages/admin-settings/company/company-rules-form.tsx` (repo
`c3cc5477`, read via `git show c3cc5477:src/pages/admin-settings/company/company-rules-form.tsx`):
name field is hidden and forced: `useEffect(() => { setValue('name', COMPANY_DEFAULT_TEMPLATE_NAME) }, ...)`
with comment *"The company record has no user-facing name (the field is hidden on this
load — including after hydrate — so a blank name can never block Save.)"* — this is the
**fix** for previously-documented bug **B-01** (`docs/ADMIN_SETTINGS_BUILD_BRIEF.md:138-143`,
dated 2026-09-06: *"'Name' field on Company Rules blocks Save … Clearing it fails yup and
blocks Save."*). Save path: `src/lib/company-defaults.ts` → `saveCompanyDefaults` →
`src/lib/company-settings-api.ts` `saveSection` → `POST /api/tenant/user/company-settings/save`
(`src/services/api/routes.tsx:1070-1073`), with per-tenant table auto-creation and
version/409-conflict handling.

**DEPLOYED FRONTEND**: current-build chunk `assets/company-rules-form-C2e-FmPu.js`
(confirmed as the chunk the live entry bundle `index-CmbBHqkj.js` actually references —
found via `grep -o '"assets/[a-zA-Z0-9_-]*\.js"' index-CmbBHqkj.js | grep company-rules-form`,
not a bare glob). Contains `c("name",A)` (react-hook-form `setValue('name', COMPANY_DEFAULT...)`)
and passes `hideName:!0` into the rendered form — the B-01 fix is live. The entry bundle
itself (`index-CmbBHqkj.js`, grep count 2, not glob) inlines the route constants
`COMPANY_SETTINGS_LIST/GET/SAVE/HISTORY` with the exact URLs from source.

**DEPLOYED BACKEND** — `ssh mcm-backend-new`:
- Router: `/var/www/prod/tenant-api/src/routers/api.ts:490-514` mounts all five
  `user/company-settings/{list,get,save,history,policy}` routes behind
  `TenantAuthMiddleware`.
- Controller: `/var/www/prod/tenant-api/src/controllers/CompanySettingsController.ts`
  (177 lines) matches the source's documented contract exactly (list/get/history open to
  any signed-in user, save restricted to `role === 'ADMIN'`, section-name validation,
  version-conflict → 409 with `error.current`).
- Running process: `pm2 show tenant-api` → `script path
  /var/www/prod/tenant-api/dist/server.js`, status `online`, uptime 2D. The **compiled**
  `dist/controllers/CompanySettingsController.js` (205 lines, md5
  `1b993259940009c4baad87c1cce9bbfa`) is functionally a superset of the on-disk `.ts`
  (md5 `0ee1e395ed5b440d964bb06b230ffd1c`): it additionally redacts
  `desk_phones.admin_password` from `list`/`get`/`history`/`policy` responses for
  non-admin callers. `.ts` mtime = 2026-09-03 06:32; `.js` mtime = 2026-09-25 09:07 — the
  dist was rebuilt or hand-patched **after** the checked-in `.ts` was last touched, and
  the backend host has no git repository (`git status` → "not a git repository") so there
  is no way to reconcile this on-host; flagged, not chased further (see "surprising"
  below).
- Repository: `/var/www/prod/tenant-api/src/repositories/CompanySettingsRepository.ts` —
  `CREATE TABLE IF NOT EXISTS company_settings` / `company_settings_history` run lazily
  inside a shared `connect()` used by every public method (`list/get/save/history/effective`),
  so the table self-creates on first touch from *any* of the five endpoints, matching the
  documented design. The comment's claim that *"the migration file in default-api carries
  the same DDL for new tenants"* is **not actually true on this host** —
  `find /var/www/prod/default-api/migrations/tenant -iname '*company*settings*'` → no
  match, and `TenantDatabaseService.js` (the tenant-provisioning code) has zero references
  to `company_settings`. This does not cause a functional failure (lazy creation covers
  it) but the comment is stale/inaccurate against what is deployed.

**LIVE DATA**:
```
ssh mcm-backend-new: 82 tenant DBs carry a company_settings table (2 do not:
  mcm_1789647117826 "sushil" and mcm_1790079089214 "Smart Education System" — the same
  two companies flagged in Flow 1, consistent with "never touched any company-settings
  endpoint").
```
Positive control for B-01 being genuinely fixed, not just cosmetically: the deployed
chunk's save button leads to `mutationFn: D` → `saveCompanySettingsSection`; live tenant
`mcm_1789467766626` shows `phone_rules`-family sections (`operational_hours`, `recording`,
`display_number`, `transcription`, `ai_call_monitoring`) all saved at version 2, i.e. an
actual save round-tripped successfully with the name field hidden.

**CONCLUSION: MATCHES SOURCE.** B-01 is fixed in source and confirmed fixed in the exact
deployed chunk; the endpoints are correctly mounted and match the documented
authorization contract, with one accuracy caveat (stale migration-file comment) and one
operational caveat (dist ahead of its own `.ts`, both noted above, neither breaking the
flow).

---

## Flow 3 — Company-level policy, recording, calling-permission, caller-ID saves persist / version correctly

**SOURCE says** — `CompanySettingsRepository.ts` (backend, comment): *"`version` starts
at 1 and goes up by one on every save... A caller that read version N and sends
`version: N`... is refused with a conflict if the row has moved on."* Every save also
writes one row into `company_settings_history` (`insertHistory`, called from `save`).

**DEPLOYED BACKEND**: confirmed above (Flow 2) — `save()` calls `connect()` →
`insertHistory()` inside the same code path; not independently re-quoted here.

**LIVE DATA, at scale, with a real control loop** (not just one tenant):
```
for each of 82 tenant DBs with a company_settings table:
  if row count > 0 (39 tenants):
    compare company_settings.version to MAX(company_settings_history.version)
      grouped by section
```
Result: **`checked_tenants_with_rows=39  mismatched_tenants=0`.** Every section, in every
tenant that has ever saved one, has a `company_settings.version` exactly equal to the
highest version recorded in its own `company_settings_history`. Sample rows (tenant
`mcm_1789467766626`, company 78 `Unified Testing 654`):
```
section              version  history_count  history_max_version
ai_call_monitoring   2        2              2
display_number       2        2              2
greetings            1        1              1
operational_hours    2        2              2
recording            2        2              2
transcription        2        2              2
```
and tenant `mcm_1789541599300` (single-save case, a different control point — version 1
with exactly 1 history row, not 2):
```
break_reasons  1  1  1
greetings      1  1  1
```

**CONCLUSION: MATCHES SOURCE**, strongly — this was checked against every tenant that has
ever used the feature, not a single anecdote, and found zero exceptions.

---

## B-02 / B-03 (Company & Locations) re-check, since the task flagged "check whether
previously-documented defects are still present exactly as documented"

**B-02** ("Make main location reports a false failure past 200 locations",
`docs/ADMIN_SETTINGS_BUILD_BRIEF.md:140-144`, dated 2026-09-06) — **re-checked against
`c3cc5477` (2026-09-23) and found FIXED**, via a different implementation than the brief
suggested: `src/pages/admin-settings/company/index.tsx` (`c3cc5477`) now prefers the
mutation's own response, and when it does fall back to a re-read, an unmatched
row now defaults `moved = true` (success) rather than `false` (failure):
```
moved = row ? String(row?.is_default) === '1' : true;
```
Deployed chunk `assets/index-Yx5JTHqd.js` (found via `xargs grep -l "main location is
unchanged"` over the current-build chunk manifest extracted from `index-CmbBHqkj.js`,
not a bare glob) contains the identical string and the same `:"success":` /
`is_default` fallback logic. **CONCLUSION: fixed in source, fix confirmed deployed.**

**B-03** ("Multi-section company save is not atomic", `company-defaults.ts:272-299`) —
**not independently re-verified this session** beyond reading the same
`saveViaSections` loop shown in Flow 2/3 (still a sequential per-section loop with a
"tell the admin what landed" partial-failure message, not a real transaction) —
consistent with the brief's description of the *behaviour* (not atomic), though the
error messaging described in the brief has since been built (`partialSave` /
`savedNote` in `company-defaults.ts`). **COULD NOT FULLY DETERMINE** whether this still
counts as "the bug" B-03 described, since the brief's own "Build" step (name the
sections that saved vs failed) does appear to have landed — this needs a live 500-forcing
test to close out, which was out of scope for a read-only baseline.

**C5** (`docs/admin-audit-tracker.md:44`, ring-time header wording) — tracker itself
already records this as closed (*"Header corrected; three call sites confirmed
reading it"*) as of the source at `c3cc5477`; not re-litigated.

**"CA-B6"** — no ticket, docstring, filename, or tracker row spelled `CA-B6` (or `B6`) was
found anywhere in the repo at `c3cc5477` (`git grep -il "CA-B6"` and `"CA-B6\|CA-C5"`
both return nothing) or on the backend host. **COULD NOT DETERMINE** what specific defect
this label refers to — flagging so it can be resolved against whatever external tracker
assigned that ID, rather than guessing.

---

## Flow 4 — anything else found while tracing 1–3 (not chased exhaustively)

1. **Backend dist/src drift on tenant-api** (see Flow 2) — `dist/controllers/CompanySettingsController.js`
   (running) has an admin-password redaction feature the adjacent `src/…ts` lacks. The
   backend host has no git repo, so this can't be reconciled from here; a rebuild from
   the on-disk `.ts` would silently regress the redaction. Not chased further.
2. **`/var/www/prod/default-api/dist/controllers/Admin/CompanyController.js`** carries a
   backup file `CompanyController.js.bak-company-ops-20260928-111218` — dated **today**,
   11:12 UTC, i.e. very recent relative to this baseline. Not opened or compared; flagged
   only because "today" is close enough to this audit that the owner should know a
   company-admin-ops change landed same-day.
3. **`AuthController.js` has three same-day-ish backups** (`.bak-signup-sso-proof-20260925-130055`,
   `.bak-login-flow-20260925-125143`, `.bak-signup-email-first-20260925-120745`, all
   2026-09-25) — the signup surface has been actively patched in the days just before
   this baseline; the NULL-settings gap in Flow 1 was present in all three signup code
   paths as currently deployed, so it does not look like a fix regressed it — it looks
   like the gap predates and survived these patches (none of them touch `settings`).
4. **`default-api` pm2 process shows 313 restarts** total (current uptime only 16m at
   time of check). Not investigated — could be normal for this service's deploy cadence
   given the frequent `.bak-*` patching pattern observed everywhere on this host, or
   could indicate instability; flagged, not chased.

---

## What is NOT known / not verified in this session

- Whether the People→Add-Users path (`UserController.addMember`) still actually calls
  `generateDefaultGeneralSetting` as documented on 2026-09-03 — read from a prior audit
  doc only, **not independently re-grepped against the live `UserController.js` this
  session**.
- Whether the 13 "QA Trial / Signup v2 test / F2 Token" companies with NULL admin
  settings ever logged in or are dormant test fixtures vs. real usage — only `sushil`
  and `Smart Education System` were individually characterised as clearly non-synthetic.
- B-03 (atomic multi-section save) — read only, not forced-failure tested live (would
  require inducing a 500 on one section mid-save, which is a live mutation, out of scope
  for a read-only baseline).
- Whether the frontend Company Policies screen (`company-policies.tsx`,
  chunk `company-policies-Cyfllbgr.js`) round-trips correctly end to end was inferred
  from the shared `company-rules-form`/`company-settings-api` machinery it also uses, not
  independently exercised against its own chunk line-by-line.
- The two tenants without a `company_settings` table were confirmed to correlate with
  NULL-settings admin users and recent/never-touched status, but no attempt was made to
  reproduce a fresh signup live (would require creating a real company, out of scope for
  read-only verification).
- "CA-B6" ticket identity — unresolved, see above.
