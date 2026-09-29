# Lane V — Create an office

**Status: CLAIMED.** Not confirmed. The Auditor confirms; the builder never does.

| | |
|---|---|
| Repository | `bideptart/mycountrymobile-web` (`origin`) |
| Branch | `lane-v-create-office-20260929` |
| Base commit | `fceb9e73` — *Database backups to Google Drive for all four platforms* |
| Feature commits | `4ae867a4` (the flow), plus the evidence commit recorded at the end of this file |
| Canonical source | `/home/ucaas/UCAAS/mcm-repos/default-api`, commit `754081a` on `lane-v-site-contacts-20260929`, delivered as a bundle and a patch — **not pushed to Bitbucket** |
| Screen | `/admin-settings/company` → locations, and `/directory/locations` |

> **The branch could not be named `build/lane-v-…`.** `.git/refs/heads/build/` on
> 215 is `drwxr-xr-x root root`, and this session runs as `ucaas`, which is not
> in sudoers. Creating a ref under it fails with `Permission denied`. The branch
> is therefore at the top level. Same class as board P0-8. Raised, not worked
> around silently.

---

## 0. Every figure here was re-measured. None came from the board.

**`104.194.8.181` is no longer the backend.** `ssh root@104.194.8.181` →
`Permission denied (publickey,password)`.

**Everything below was measured on `104.131.68.96`, hostname `Unified-Backend`,
on 29 September 2026**, over root SSH to the bare host, read-only.

| What | Old box, 20 Sep | **`104.131.68.96`, 29 Sep** |
|---|---|---|
| Live offices (`sites`, `deleted_at IS NULL`) | 98 | **99** |
| Companies owning at least one | — | **84** |
| Offices with a NULL `company_uuid` | 0 | **0** |
| People carrying an office | 146 of 149 | **4,195 of 4,198** |
| Numbers carrying an office | 47 of 47 | **67 of 69** |
| Tenant databases | 83 | **84** (control: `call_history` in 84 schemas) |

---

## 1. What the guided flow now does

Before: two panels — details, then a read-only summary. Billing contact and
emergency address did not appear anywhere in the flow.

Now: **four panels.**

| Step | Panel | What it does |
|---|---|---|
| 1 | **Office details** | Name, address, timezone, caller ID, extension prefix. Unchanged behaviour. |
| 2 | **Billing contact** | Who we name on paperwork for this office. Defaults to *use the company contact*, which is the honest default because billing really is company-level. |
| 3 | **Emergency address** | Street address and callback number for this office. Skippable in one click. **Says plainly that it does not route emergency calls.** |
| 4 | **Review** | Everything, including what will *not* happen. |

The capability and the workflow match what an established business phone system
offers. **None of the wording is theirs.**

### The order, and why saving happens twice

Both new records are keyed by the office's uuid, and a new office has no uuid
until the backend gives it one. So the review step saves in two moves:

1. `POST /site/upsert` → the office row and its uuid
2. the company settings record, section `office_contacts`, keyed by that uuid

If move 1 fails, nothing is saved. **If move 2 fails, the office EXISTS and the
contacts do not — and the admin is told exactly that, in those words**, rather
than a single red failure that leaves them guessing whether to retry the lot.

### A defect fixed on the way past

The office-details fields were validated only when `$currentStep === 1`. That
was correct while details was step 1 of 2. With two steps in between, an admin
could go back, break a required field, and jump forward to a save the schema no
longer looked at. The gate is now `$validateDetails`, set true on the details
step **and** on the review step, so the office row is re-checked immediately
before it is written. If it fails there, the admin is returned to step 1 rather
than shown a form that will not submit and does not say why.

---

## 2. Where the billing contact lives

### The question was answered first, not assumed

**`sites` has no column for a billing contact and no column for an emergency
address.** 20 columns, read from `information_schema` on `104.131.68.96`:

```
id  uuid  company_uuid  name  address  city  state  country  postal_code
caller_id_type  caller_id_name  timezone  extension_prefix
extension_range_start  extension_range_end  is_default
created_at  updated_at  deleted_at  c12_default_office_guard
```

Two candidate homes were measured, not guessed.

| | `site_policy_sections` | `user_template` "Company Default" |
|---|---|---|
| Right columns? | **Yes** — `company_uuid`, `site_uuid`, `section`, `settings` JSON, `version`, `updated_by`, `updated_by_name` | Free-form `settings` JSON |
| Rows today | **0** | in use |
| Schemas it exists in | **1** (`mycountrymobile_db`, the shared one) | **84** — one per tenant |
| Deployed code that reads it | **0 `.js` files** under `/var/www/prod/default-api/dist` | live: `templateList` / `upsertTemplate` |

> **Control for that zero.** The literal `"sites"` was searched the same way, in
> the same tree, with `.bak` and `.candidate` excluded: **3 files**
> (`models/Site.js`, `helpers/adminScope.js`, `services/AdminScopeService.js`).
> The search discriminates, so the zero for `site_policy_sections` is real.

**Decision: the per-tenant company settings record, under a new section
`office_contacts`, keyed by office uuid.**

Three reasons, in order of weight:

1. **Tenant isolation.** `user_template` is in each tenant's own database;
   `sites` and `site_policy_sections` are one shared table for all 84. Given
   the office-scoping hole in §4 is still open on the live backend, putting a
   named person's email and a building's street address into the shared table
   would widen that hole from "rename somebody's office" to "read somebody's
   emergency address".
2. **It works against the running backend.** No deploy, no migration, nothing
   inert.
3. **It is the established pattern in this exact file.** Per-office opening
   hours already do it — `src/lib/site-hours.ts`, key `site_hours`, keyed by
   site uuid.

On the newer per-section store each top-level key becomes its own row with its
own version, so `office_contacts` is one versioned section and a second tab
holding an older copy is refused rather than allowed to overwrite.

### The proper home, written and NOT RUN

`backend-patches/default-api/migrations-lane-v/migrate_site_contacts.py` and the
Sequelize migration `migrations/tenant/20260929120000-create-site-contacts-table.js`
create a **per-tenant `site_contacts` table** — real columns, a unique key on
`site_uuid`, a `version` for concurrency, `updated_by` / `updated_by_name` for
audit, and a `CHECK` pinning `emergency_routed` to `0`.

**Neither has been run. Nothing was connected to.**

- `--check` is the **default**. It connects to nothing and says so.
- `--apply` and `--reverse` both refuse without `MCM_MIGRATION_I_MEAN_IT=1`,
  and then refuse again: execution is deliberately not implemented, because the
  owner's developer runs migrations.
- **The reverse is total, and `--check` proves it structurally before anything
  may run:** every forward step must be additive, every step must have an
  inverse in the opposite order, and the forward backfill must only *read*
  `user_template`, never write it. Because the forward run never consumes its
  source, `DROP TABLE site_contacts` restores the starting state exactly.

> **The guard caught its own author.** The first version of the "does the
> forward run write to the blob?" check was
> `(UPDATE|DELETE)[^;]*user_template` over the joined SQL. It **failed the
> migration** — matching `ON UPDATE CURRENT_TIMESTAMP` in the `CREATE` and
> running on across a statement boundary into the backfill's `user_template`.
> A false positive, and it is recorded in the file rather than quietly
> tightened away: a guard written the other way round would have passed a real
> write.

Run twice, exit 0 both times, identical output:

```
OK    the reverse is total: every forward step is additive and has an inverse
OK    the CHECK pinning emergency_routed to 0 is present
--check: the migration is well formed.
NOTHING CONNECTED, NOTHING RUN, NO DATABASE TOUCHED.
```

---

## 3. Exactly what the emergency address does — and does not — do

### It does

- Capture a street address, suite/floor, city, state, postal code, country and
  a callback number, **per office**.
- Validate it: required fields, length limits, an ISO country code, a callback
  number that is digits with an optional leading `+`, and **a refusal of PO
  boxes** — responders cannot be sent to a mailbox. `PO Box`, `P.O. Box`,
  `post office box` and `PMB #12` are all caught; `4 Poplar Road` is not.
- Store it against that office, with who saved it and when.

### It does NOT

- **It is not registered with any carrier.**
- **Nothing in the call path reads it.**
- **Dialling an emergency number does not send responders to it.**
- Saving it does not make a US account compliant with Kari's Law or the RAY
  BAUM'S Act.

Real E911 registration needs provider access nobody on this programme has. It
is recorded as **BLOCKED (sheet row 25)** and nothing here implies otherwise.

### How the screen is kept honest

This is not a routine caveat. Module 1 found the sign-up screen *already*
telling customers their address is where emergency calls are sent, while
nothing registers it. Six things stop that happening again:

1. **The warning is above the first field, not under it.** Somebody who fills
   the form in and only then reads what it does has already been misled once.
2. **`routed` is a hard-wired literal `false`.** Never computed, never copied
   from the draft. A stored record that somehow says `routed: true` is **read
   back as `false`** — asserted in the tests.
3. **The acknowledgement tick box is mandatory**, and is checked *before* field
   validation, so an admin who has not been told the address does not route is
   never sent off to fix a postcode first.
4. **One constant, three places.** The form, the review and the save toast all
   read `EMERGENCY_COPY` from `src/lib/office-contacts.ts`, so the wording
   cannot drift apart between them.
5. **The review repeats it** — that is the screen somebody screenshots.
6. **The tick box is never pre-ticked when editing.** An admin re-saving an
   existing address has to read the warning again.

The save toast says: *"Emergency address saved for this office. It is stored,
not registered."*

### Where the database was checked for an existing home

```
information_schema, all 85 schemas on 104.131.68.96
  column_name LIKE '%emergency%' OR LIKE '%e911%'   ->  0
  table_name  LIKE '%emergenc%'  OR LIKE '%e911%'   ->  0

CONTROLS, same shape, same tables, same host:
  column_name LIKE '%address%'                      -> 22 columns
  table_name  LIKE '%address%'                      ->  2 tables
  table_name  LIKE '%site%'                         ->  6 tables
```

A blank is never a zero. These are zeros: the same queries, aimed at the same
columns of the same information_schema tables, find plenty.

---

## 4. Guarding the create path

The sibling defect is real and **still open on the new backend**.

`/var/www/prod/default-api/dist/controllers/SiteController.js` on
`104.131.68.96`, md5 **`c7e578de3a12958863ec55f128079322`**, file dated
25 Sep 2026:

| Line | What | Scoped? |
|---|---|---|
| 45 | `list` — `where: Object.assign({ company_uuid }, …)` | **yes** (control) |
| 74–76 | duplicate check — `where: { name, address, postal_code }` | **NO** |
| 91 | update — `{ where: { uuid }, returning: true }` | **NO** |
| 113 | delete — `Site.destroy({ where: { uuid } })` | **NO** |
| 126 | `siteUserList` — `company_uuid: req.auth?.company_uuid` | **yes** (control) |

Two positive controls in the same file, same ORM, same request object, scope
correctly. The absences are real, not a grep artefact.

**The marker is 0 on this host**, so the fix is not deployed:

```
grep -c MCM_SITE_TENANT_SCOPE_V1  SiteController.js   ->  0
CONTROL grep -c company_uuid                          ->  6
CONTROL grep -c MCM_ZZZ_NOSUCH_MARKER                 ->  0
```

### The existing fix still fits, and no competing patch was written

`backend-patches/default-api/patch_site_tenant_scope.py` was written against md5
`8cb9768767e92020f6e18a276e8d2362`. The live file has **drifted since** — it has
gained a constructor that binds its own methods, which moved every line number.
The patch was re-checked against the new bytes anyway:

```
python3 patch_site_tenant_scope.py <local copy of the live file>
  md5 before: c7e578de3a12958863ec55f128079322
  OK    all four anchors matched exactly once
  OK    all three controls present before patching
  OK    post-conditions: 0 unscoped writes left, 3 markers, controls unmoved
  --check: the patch fits. NOTHING WRITTEN, NOTHING RELOADED.
```

**Idempotency, proven on the new host's own bytes** (on a local copy in a
scratch directory — the backend was never written to):

| | md5 |
|---|---|
| live bytes | `c7e578de3a12958863ec55f128079322` |
| after run 1 `--apply` | `000968a471a876028b9097531bfa699b` |
| `node --check` | exit 0 |
| **run 2 `--apply`** | `ALREADY APPLIED - marker found 3 time(s). Nothing written.` md5 **unchanged** |

**Rollback proving its own undo**, same local copy:

```
marker MCM_SITE_TENANT_SCOPE_V1 (want 0):  0
CONTROL scoped list (want 1):              1
CONTROL unscoped destroy is back (want 1): 1
md5:  c7e578de3a12958863ec55f128079322   <- byte-identical to the live file
```

### Two things handed over rather than changed

**(a) `rollback-site-tenant-scope.sh` points at a dead machine.** Line 11 is
`HOST="${HOST:-root@104.194.8.181}"`. That host now refuses SSH, so running the
rollback today fails at the first `ssh`. It is overridable with `HOST=`, but the
default is the retired backend.

> **Integration instruction, exact anchor.** In
> `backend-patches/default-api/rollback-site-tenant-scope.sh`, the single line
> `HOST="${HOST:-root@104.194.8.181}"` becomes
> `HOST="${HOST:-root@104.131.68.96}"`. The identical line appears in
> `apply-site-tenant-scope.sh` and `apply-site-admin-role.sh` — check all three.
> Not changed here because that lane owns those files and the instruction was
> to build on it, not write over it.

**(b) The duplicate-check leak cannot be demonstrated from data, and the reason
matters.** Offices sharing a `(name, address, postal_code)` across two different
companies: **0**, against a control of **99** distinct groups. That zero is the
*consequence* of the bug, not evidence against it — the unscoped check refuses
to create the second one. The leak is proved by reading the running bytes, not
by counting rows, and this is written down so nobody later reads the 0 as an
all-clear.

---

## 5. The tested module and the nine categories

`src/lib/office-contacts.ts` is pure and holds every rule and refusal.
`tests/office-contacts-test.cjs` is wired into `scripts/test-core-regressions.mjs`
and runs inside `npm run test:core`. **108 assertions, 0 failures.**

The office uuids in the test are **real rows** read from
`mycountrymobile_db.sites` on `104.131.68.96`, and two of them belong to
**different companies on purpose** — because `sites.uuid` is a primary key
shared by all 84 tenants, so an office uuid on its own proves nothing about who
owns it.

| Category | What is asserted | Control of the same shape |
|---|---|---|
| **allowed** | a complete save is permitted; email lower-cased, phone separators stripped, country upper-cased to ISO; `routed` is `false`; saving one part leaves the other untouched | — |
| **denied** | no acknowledgement → refused, and the acknowledgement **outranks field errors**; PO box refused; malformed email refused; whitespace-only name refused | `4 Poplar Road` is **not** a PO box |
| **wrong company** | an office owned by another company is refused even when it is in the list; a tampered `company_uuid` is refused; **the refusal reads identically to "no such office"** so existence is never confirmed | the owner of the same office **is** allowed |
| **wrong office** | an office not in my list is refused; no office chosen is its own refusal; one office's contacts never reach another's | two offices, two contacts, exactly two keys stored |
| **missing permission** | a read-only admin is refused, nothing written, no audit row; **permission is checked before the office is resolved**, so a refusal cannot be used to enumerate offices | the same call with `can_edit: true` is allowed |
| **stale / concurrent save** | a moved version is refused with "reload and try again"; a server that reports no version does not block; a `409` is classified identically and is **not retryable** | the same version on both sides is allowed |
| **empty / default** | empty, missing, `null` and unparseable blobs all read as an empty record and never throw; a save with nothing to save is an allowed no-op; the **company-level** emergency address and unrelated keys survive untouched; a stored `routed: true` reads back `false` | — |
| **failure and recovery** | network / denied / absent / server each classified with a plain-English message and a correct `retryable`; the *absent* message admits **"the office itself was saved; the contact details were not"**; retrying an unchanged draft produces the identical payload | — |
| **audit evidence** | action, office uuid and name, company, person, time, parts and `based_on_version` recorded; a second save reports **only the field that moved**; the stored records carry their own author and time | **the email, the callback number and the street do NOT appear in the audit row** — field names only |

---

## 6. Gates — each run alone, no pipe, into its own log

| Gate | Command | Exit |
|---|---|---|
| 1 | `npm run test:core` | **0** |
| 2 | `npx tsc -b` | **0** |
| 3 | `npx vite build --outDir <scratch> --emptyOutDir` | **0** |
| 4 | `npx eslint <the 6 touched files>` | **0** |

Gate 1 log: `office-contacts: 108 passed, 0 failed`, then
`Core regression gate passed against freshly compiled source.`
Gate 2 produced **no diagnostics** (a zero-line log).
Gate 3: `5,877 modules transformed`, `built in 50.19s`, run **as `ucaas`**, into
a writable `--outDir`, never as root.

### Gate 3 needed an honest workaround, and here it is

`npx vite build` first **failed, exit 1**, at `configResolved` — before a single
module was transformed:

```
BUILD STOPPED: the build environment is completely empty.
Not one VITE_ variable resolved from /etc/mycountrymobile-web.
```

`/etc/mycountrymobile-web` is `drwxr-x--- root:mcmbuild`. This session runs as
`ucaas`, which is not in `mcmbuild`, so it cannot read the directory. The guard
in `vite.config.ts` is doing its job: a build that reads nothing would otherwise
succeed and ship a bundle whose every API call answers 405.

**The first control was wrong and is recorded rather than deleted.** The same
build run from the main checkout exited 0 — which looked like proof the failure
was mine. It was not: the main checkout is on a different branch whose
`vite.config.ts` has **no env guard at all** (`grep -c mcm-build-env-guard` → 0
there). A control has to be the same shape, and that one was not.

The gate was then met with `MCM_ENV_DIR` pointed at a scratch directory holding
a single synthetic line, `VITE_API_BASE_URL=https://build-gate.invalid/api`.
**No real environment file was read, opened or committed.** The resulting bundle
carries a deliberately invalid API origin and **must not ship**; it exists only
to prove the source compiles. The real build needs `ucaas` added to `mcmbuild`,
or the public env directory that `vite.config.ts` already looks for
(`/etc/mycountrymobile-web/public`) to be created. That is a server
administrator's action.

---

## 7. Files changed

| File | |
|---|---|
| `src/lib/office-contacts.ts` | **new** — the pure module: validation, tenant scope, stale save, acknowledgement, audit, failure classifier, step model |
| `tests/office-contacts-test.cjs` | **new** — 108 assertions, nine categories, real uuids from `104.131.68.96` |
| `scripts/test-core-regressions.mjs` | wired the above into the gate |
| `.../new-site-steps/index.tsx` | two panels → four; two-move save; honest failure messages |
| `.../new-site-steps/billing-contact/index.tsx` | **new** — step 2 |
| `.../new-site-steps/emergency-address/index.tsx` | **new** — step 3 |
| `.../new-site-steps/summary/index.tsx` | review: both new blocks, and what will not happen |
| `.../new-site-steps/schema.ts` | `$currentStep === 1` → `$validateDetails` |
| `backend-patches/default-api/migrations-lane-v/migrate_site_contacts.py` | **new** — dry-run default, proven-total reverse, **NOT RUN** |
| `deliverables/lane-v/*.bundle` / `*.patch` | the canonical-source commit |

**Not touched:** `AuthController.js` (Q-2 lane), `adminScope.js` and anything to
do with office administrators or scope enforcement (lane W), and the three
`*-site-tenant-scope*` files (that lane's, built on rather than rewritten).

---

## 8. Canonical source — delivered, verified, not pushed

`/home/ucaas/UCAAS/mcm-repos/default-api` → `git@bitbucket.org:mycountry/default-api.git`.
The owner has not confirmed that remote, so **nothing was pushed to it.**

| | |
|---|---|
| Base | `97553ab` — *Add-ons: super-admin catalogue control (foundation phase)* |
| Commit | `754081a` on `lane-v-site-contacts-20260929` |
| Bundle | `deliverables/lane-v/default-api-lane-v-site-contacts-20260929.bundle` |
| Patch | `deliverables/lane-v/default-api-lane-v-site-contacts-20260929.patch` |

Both were verified against a **fresh clone** of the canonical repo, not assumed:

- `git bundle verify` → *"is okay"*, names the ref and its one prerequisite.
- `git fetch <bundle>` → the commit lands, 1 file, 130 insertions.
- `git apply --check` → exit 0; `git apply` → exit 0.
- `node --check` on the applied file → exit 0, against two existing migrations
  as controls.

---

## 9. What is still owed

- **An independent retest.** This is CLAIMED. Nobody has verified it.
- **A real browser pass.** No screen in this lane has been opened in a browser;
  the flow is proven by tests and by compilation, not by use.
- **TS-1 is still not deployed.** Marker 0 on `104.131.68.96`. The patch fits,
  is idempotent and rolls itself back — but a patch on disk is not a patch in a
  running process, and this lane may not deploy.
- **The rollback's default host** (§4a) — one line, in another lane's file.
- **The migration** has never been executed, so its reverse is proven
  structurally and by test, **not by running it**. That distinction is real and
  is not being blurred.
- **`ucaas` cannot run the real build** (§6) and cannot create a branch under
  `refs/heads/build/`. Both are server-administrator actions.
- **`country` is stored inconsistently on `sites`** — real rows read on
  `104.131.68.96` hold `India`, `IN`, `CO`, `NG`. The office-details step stores
  a country *name*; the emergency address stores an ISO code. Noted, not fixed:
  normalising the existing column is its own change with its own migration.
