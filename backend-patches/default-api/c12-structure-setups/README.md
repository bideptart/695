# C12 — the schema behind the structure setups

**Status: TESTED. Not CONFIRMED, not MERGED, not DEPLOYED.** Nothing here has
been run on 181 or on any other live host. No migration has touched a real
database.

> **The deploy order for EVERY C12 package is in one place:**
> `backend-patches/default-api/c12-service-half/README.md`, §10. This package is
> steps 1 and 2 of it — the two read-only reports, then these migrations — and
> it must not be run on its own without reading that section, because rolling
> the migration back after people have been given extensions through it loses
> those extensions.

## What is in the bundle

`c12-structure-setups.bundle` and `.patch` carry two commits on
`build/c12-structure-setups-20260921`, cut from `default-api` at `97553ab`.

```
git -C <a default-api checkout> fetch \
    backend-patches/default-api/c12-structure-setups/c12-structure-setups.bundle \
    build/c12-structure-setups-20260921
```

| File | What it does |
|---|---|
| `migrations/20260921100000-c12-extension-pool.js` | the company pool, the office prefix, the unique index on people's extensions |
| `migrations/20260921100100-c12-manager-and-caller-id-name.js` | `users.manager_uuid`, `companies.caller_id_name`, `did_numbers.caller_id_name` |
| `migrations/20260921100200-c12-default-office-guard.js` | the "exactly one default office" guard. **No new column** |
| `scripts/c12-extension-collisions.js` | read-only report: duplicates, reserved codes, office range overlaps |
| `scripts/c12-default-office-report.js` | read-only report: companies with no default, or with two |
| `scripts/c12-rehearsal/rehearse-migrations.js` | repeats the rehearsal below |

## Three things the spec records as missing that already exist

All read on **181**, live, read-only, 21 September 2026. This matters because
the handover pack measured the **frontend** for these items, and the service
and the database disagree with it.

| Spec says | Actually |
|---|---|
| default-office flag **MISSING** | `sites.is_default` exists (`src/models/Site.ts`) and is populated: 83 flagged, 28 not, and **every company with sites has exactly one today** |
| extension **PARTIAL, needs the pool** | `users.extension` exists. But the live table has **no unique index on (company_uuid, extension)** although `src/models/User.ts:269` declares one. 0 duplicates live, so it can still be added |
| company caller-ID name **MISSING** | correct — but `sites.caller_id_name` exists and the switch already reads it, so this is a cascade with its middle already built |

## The column name C13 needs, and the one it must not find

The hours-and-routing lane (`build/c4-c13-hours-routing-20260921`) finds a
company's default office by probing `sites` for a column named
`is_default_office`, then `default_office`, then `is_default`.

**This lane adds no flag column.** `sites.is_default` already exists, is
already populated on 181, and is what C13's third probe finds. Renaming it
would mean migrating live data on 83 companies, changing `src/models/Site.ts`
and every reader of it, to end up where we already are.

The guard below does add a column, and it is called
`c12_default_office_guard` **specifically so C13's probe cannot mistake it for
a flag** — not by exact name and not by a prefix match either. It is a virtual
generated column holding a `company_uuid`, not a boolean, and reading it as a
flag would be wrong in an interesting way.

## Why the default-office guard is a generated column

MySQL has no partial unique index. `UNIQUE (company_uuid, is_default)` would
also forbid a company having two **non**-default offices, which is the ordinary
case. So: a virtual generated column that evaluates to the `company_uuid` when
the row is a live default and to NULL otherwise, with a unique index over it.
NULLs never collide in a unique index, so any number of non-defaults are fine
and a second default is refused.

`is_default` is `varchar(50)` live rather than the model's BOOLEAN, so the
expression accepts `1`, `'1'`, `'true'` and `'y'` — the same four shapes
`isDefaultOffice()` accepts on both sides of the API. A soft-deleted default is
excluded, so a closed office cannot block a live one.

## Run the reports FIRST

Both migrations that add a unique index will **fail** on data that already
breaks the rule.

```
node scripts/c12-extension-collisions.js
node scripts/c12-default-office-report.js
```

Neither has a write path and neither takes a `--fix`. Deciding which of two
people keeps 2001, or which of two offices is a company's home, changes whose
phone rings. That is the business's decision.

`c12-extension-collisions.js` states in its own output that **contact-centre
queues are not in the report** — they are in MongoDB, not MySQL. A zero from it
is a zero for people, room phones and departments only.

## Rehearsal, 21 September 2026

Against a throwaway `mysql:8.0` container (181 runs 8.4.11), with a minimal
copy of the four tables in their live column shapes:

```
IDEMPOTENT (second up changed nothing): true
REFUSED      a duplicate extension in the same company  [ER_DUP_ENTRY]
ACCEPTED     CONTROL: a free extension in the same company
ACCEPTED     CONTROL: the same extension in a DIFFERENT company
ACCEPTED     CONTROL: two people with no extension at all
REFUSED      a second default office for the same company  [ER_DUP_ENTRY]
ACCEPTED     CONTROL: another NON-default office for the same company
ACCEPTED     CONTROL: a default office for a DIFFERENT company
ACCEPTED     CONTROL: a SOFT-DELETED default does not block a live one
REFUSED      the varchar shape 'true' counts as default too  [ER_DUP_ENTRY]
handover of the default inside one transaction: true
REVERSIBLE (down returns the shape to what it was): true
REHEARSAL PASSED
```

Every refusal has a control of the same shape beside it, because a migration
that refused everything would pass a test that only checked the refusals.

## What is NOT in this package

The **service** half — validators, the transactional allocator, the picker
endpoints — is not here. The columns and the guards are, because getting the
schema right first is what makes the rest small, and because
`users.manager_uuid` added later means asking an admin to set it by hand on
every person they already have.

Until the service reads them, these columns are inert. Nothing regresses: every
column is nullable, and the two indexes refuse only what was already invalid.
