# C12 — the schema behind the structure setups

**Status: TESTED. Not CONFIRMED, not MERGED, not DEPLOYED.** Nothing here has
been run on 181 or on any other live host. No migration has touched a real
database.

> ## THIS PACKAGE NO LONGER SHIPS FILES. READ THIS FIRST.
>
> It used to carry its own `c12-structure-setups.bundle` and `.patch`, with a
> **second copy** of the three C12 migrations and the two reports. Those bytes
> were **not** the same as `c12-service-half`'s copy of the same files, and the
> deploy order sent the operator here — to the broken one.
>
> **The migrations and the two reports now live in exactly one place:**
> `backend-patches/default-api/c12-service-half/`. Its bundle and patch carry
> them, `tests/c12-migration-index-test.cjs` asserts that exactly one package in
> the tree defines each of them, and the deploy order in
> `c12-service-half/README.md` §10 names that package at every step.
>
> This file stays because it explains WHY the schema is shaped the way it is.
> It is documentation now, not a deliverable.

## What went wrong, so it is written down rather than quietly fixed

`migrations/20260921100000-c12-extension-pool.js` in this package added a plain
`UNIQUE (company_uuid, extension)` on `users`. Measured on 181, read-only,
21 September 2026:

| | |
|---|---|
| `users` rows | 4190 |
| of which soft-deleted (`deleted_at IS NOT NULL`) | 4041 |
| of which live | 149 |
| duplicate `(company_uuid, extension)` groups among **live** rows | **0** |
| duplicate groups over **all** rows, which is what an index sees | **1815** |

The earlier "0 duplicates live, so it can still be added" was a true measurement
of the wrong thing. **A MySQL unique index has no `WHERE`.** It covers every row
in the table, soft-deleted included, and extensions are recycled the moment
somebody leaves. Reproduced on 215 against a replica of 181's real 4190 rows in
`mysql:8.4` (181 runs 8.4.11): the plain index fails with
`ERROR 1062 … Duplicate entry '828a44f5-1ac8-4181-bc3f-6444f4a15ef7-2051'`.

There was a second wrong reason in the same comment — *"NULL EXTENSIONS: MySQL
treats every NULL as distinct"*. `users.extension` is `varchar(6) **NOT NULL**`
on 181, so there are no NULLs for that to apply to. "No extension" is the empty
string, and a plain index would have collided **every** person who has none
against every other.

**The fix**, which is what `c12-service-half` ships: a virtual generated column
`c12_extension_guard`, `"<company>:<extension>"` for a live row with a non-blank
extension and `NULL` otherwise, with a unique index over it. NULLs never collide,
so soft-deleted rows and blank extensions are ignored and two live people in one
company cannot hold the same number.

## What is in the package you actually install

All of it is in `backend-patches/default-api/c12-service-half/`:

| File | What it does |
|---|---|
| `migrations/20260921100000-c12-extension-pool.js` | the company pool, the office prefix, and the unique index on the `c12_extension_guard` generated column |
| `migrations/20260921100100-c12-manager-and-caller-id-name.js` | `users.manager_uuid`, `companies.caller_id_name`, `did_numbers.caller_id_name` |
| `migrations/20260921100200-c12-default-office-guard.js` | the "exactly one default office" guard. **No new flag column** |
| `scripts/c12-extension-collisions.js` | read-only report: duplicates (three counts, see below), reserved codes, office range overlaps |
| `scripts/c12-default-office-report.js` | read-only report: companies with no default, or with two |
| `scripts/c12-rehearsal/rehearse-migrations.js` | the real-engine rehearsal, against a throwaway MySQL 8 |

```
git -C <a default-api checkout> fetch \
    backend-patches/default-api/c12-service-half/c12-service-half.bundle \
    c12/audit-fixes-20260921
```

## Two things the spec records as missing that already exist

All read on **181**, live, read-only, 21 September 2026. This matters because
the handover pack measured the **frontend** for these items, and the service
and the database disagree with it.

| Spec says | Actually |
|---|---|
| default-office flag **MISSING** | `sites.is_default` exists (`src/models/Site.ts`) and is populated: 83 flagged, 28 not over all rows (15 over live rows), and **every company with sites has exactly one today**. It is `varchar(50) NULL`, not a boolean, so a row inserted without it is `NULL` — neither flagged nor unflagged |
| extension **PARTIAL, needs the pool** | `users.extension` exists. The live table has **no unique index on (company_uuid, extension)** although `src/models/User.ts:269` declares one. Adding one is not free: see the section above |
| company caller-ID name **MISSING** | correct — but `sites.caller_id_name` exists and the switch already reads it, so this is a cascade with its middle already built |

## The column name C13 needs, and the one it must not find

The hours-and-routing lane (`build/c4-c13-hours-routing-20260921`) finds a
company's default office by probing `sites` for a column named
`is_default_office`, then `default_office`, then `is_default`.

**This lane adds no flag column.** `sites.is_default` already exists, is
already populated on 181, and is what C13's third probe finds. Renaming it
would mean migrating live data on 83 companies, changing `src/models/Site.ts`
and every reader of it, to end up where we already are.

The default-office guard does add a column, and it is called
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

## Run the reports FIRST, and read all three duplicate counts

```
node scripts/c12-extension-collisions.js
node scripts/c12-default-office-report.js
```

Neither has a write path and neither takes a `--fix`. Deciding which of two
people keeps 2001, or which of two offices is a company's home, changes whose
phone rings. That is the business's decision.

`c12-extension-collisions.js` prints **three** duplicate counts, because the
business and the index are asking different questions:

| Count | The question |
|---|---|
| live people, rooms and departments sharing a number | the BUSINESS question: two phones ring for one number, today |
| rows the migration's unique index covers | the MIGRATION question. **Must be 0** or `20260921100000` cannot build. The report exits **1** when it is not |
| all `users` rows, soft-deleted included | what a plain `UNIQUE (company_uuid, extension)` would have covered. 1815 on 181. A number here is expected, not a failure — it is the reason the index is on a generated column |

It states in its own output that **contact-centre queues are not in the
report** — they are in MongoDB, not MySQL. A zero from it is a zero for people,
room phones and departments only.

## Rehearsal, 21 September 2026

Two of them, and they answer different questions.

**Real engine.** `scripts/c12-rehearsal/rehearse-migrations.js` against a
throwaway `mysql:8.4` container on 215 — the same 8.4.11 that 181 runs — with a
minimal copy of the four tables in their live column shapes and with 181's DATA
shape (people who have left still holding the extensions live people now have):

```
IDEMPOTENT (second up changed nothing): true
MUTANT REFUSED  a plain UNIQUE (company_uuid, extension)  [ER_DUP_ENTRY]
REFUSED      a duplicate extension in the same company  [ER_DUP_ENTRY]
ACCEPTED     CONTROL: a free extension in the same company
ACCEPTED     CONTROL: the same extension in a DIFFERENT company
ACCEPTED     CONTROL: two people with no extension at all
ACCEPTED     CONTROL: a SOFT-DELETED person keeps an extension a live person now holds
ACCEPTED     CONTROL: soft-deleting a live holder frees the number for somebody else
ACCEPTED     CONTROL: and the freed number can then be given away
REFUSED      a second default office for the same company  [ER_DUP_ENTRY]
ACCEPTED     CONTROL: another NON-default office for the same company
ACCEPTED     CONTROL: a default office for a DIFFERENT company
ACCEPTED     CONTROL: a SOFT-DELETED default does not block a live one
REFUSED      the varchar shape 'true' counts as default too  [ER_DUP_ENTRY]
handover of the default inside one transaction: true
REVERSIBLE (down returns the shape to what it was): true
REHEARSAL PASSED
```

The **MUTANT** line is the load-bearing one: it attempts the OLD plain index
first and requires it to FAIL. If the fixture ever stops resembling 181 the
mutant succeeds and the suite says so instead of passing vacuously.

**In the core gate, with no database.** `tests/c12-migration-index-test.cjs`
runs inside `npm run test:core`. It asserts exactly one package defines each C12
migration, reconstructs `20260921100000` from the patch, reads the generated
column's SQL out of it, and applies MySQL's unique-index semantics to a fixture
carrying 181's shape. It is a **model of MySQL, not MySQL** — that is stated in
the file — so the container rehearsal above is still what has to be run before
the migration goes near a server.

Every refusal has a control of the same shape beside it, because a migration
that refused everything would pass a test that only checked the refusals.

## What is NOT here

The **service** half — validators, the transactional allocator, the picker
endpoints — is in `c12-service-half` together with everything else. The columns
and the guards were built first because getting the schema right is what makes
the rest small, and because `users.manager_uuid` added later means asking an
admin to set it by hand on every person they already have.

Until the service reads them, these columns are inert. Nothing regresses: every
column is nullable, and the two indexes refuse only what was already invalid.
