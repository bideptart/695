# D6 — deleting a menu or a department no longer destroys a number's routing

**Status: CLAIMED / TESTED. NOT DEPLOYED. Nothing here has been run on 181.**

*Updated 21 September: the dist patcher is here now, the clean-up runs BEFORE
the delete rather than after it, and the dialog's hand-written warning box has
become the shared one. See **After the second pass** at the bottom.*

---

## The defect, re-derived on the live bytes before anything was changed

The same shape as C7, on two other triggers. All evidence from
**104.194.8.181** (`ssh mcm-api-new`), read-only.

### The menu

`dist/controllers/Tenant/TenantController.js`, md5
`11feac22cf68cb5936042a59c4bfab0f`. `ivrDelete` occupies **1336–1384**; the
statement is **1352–1364**:

```js
yield DIDNumber_1.default.update({ forward_call_actions: null }, {
    where: {
        company_uuid,
        forward_call_actions: { [Op.ne]: "", [Op.not]: null },
        [Op.or]: [ /* $.call_handling.business_hours.value === the deleted uuid */ ],
    },
});
```

Reached by `DELETE /api/tenant/ivr/delete` (`dist/routers/tenantRoute.js:61`).
Source on **215** at `src/controllers/Tenant/TenantController.ts`, and source
and live dist **agree**, modulo TypeScript lowering. (The audit's `:1476` is
right against `git show HEAD`; the working tree has drifted +18 lines from
unrelated hunks, so the same statement is at `:1493` there.)

### The department

`dist/controllers/Tenant/TenantDepartmentController.js`, md5
`6e7c1a4bcca0d04609f722c5f2619c53`. `remove` at **110**, the statement at
**118–134** — a raw `UPDATE did_numbers SET forward_call_actions = NULL`.
Reached by `DELETE /department/delete/:uuid`. Source and live agree.

### Why it is the same bug

`forward_call_actions` is the **number's** whole routing record, not the menu's
and not the department's. On the rows actually exposed to this today it carries
**five** top-level keys:

```
["media", "did_info", "condition", "geo_routes", "call_handling"]
```

`media` is the welcome greeting and the hold music. `condition` is the opening
hours, the holidays and the closed-hours action. All of it was destroyed to
clear one string at `$.call_handling.business_hours.value`.

**Neither is in a transaction**, and both run *after* the tenant-api call has
already succeeded — so a failure leaves the menu gone and the numbers pointing
at a uuid that no longer exists. (Control for that zero: the same `transaction`
grep over `UserController.js:700-900` returns **10**.)

### Live exposure — 181, `mycountrymobile_db.did_numbers`, SELECT only

| Destination | Rows | Live (`deleted_at IS NULL`) |
|---|---|---|
| EXTENSION | 57 | 38 |
| **IVR** | **4** | **4** |
| **QUEUE** | **4** | **4** |
| AI | 2 | 1 |
| **DEPARTMENT** | **1** | **1** |

`did_numbers` exists in `mycountrymobile_db` only — it is in **no** `mcm_*`
tenant database (`SELECT COUNT(*) … TABLE_SCHEMA LIKE 'mcm%'` → 0) — so this is
the complete picture. **tenant-api never touches it**: 0 files in its live dist
reference `did_numbers`, against a control of a `departments` grep that finds
`DepartmentRepository.js` in the same tree.

Each of the four IVR-pointing numbers is currently the **only** number its
company owns, so the company-wide `WHERE` is not amplifying the damage today.
That is an accident of this dataset, not of the code.

## What changed

Both deletes now read the affected numbers, empty **only the slots that named
the deleted thing** through `helpers/removalRouting.ts`, and write the rest of
the record back untouched — exactly what C7 does for a person.

Two things improve beyond parity with C7:

- **The closed-hours slots are covered.** Neither old statement looked at them,
  so a number whose after-hours branch answered through the menu was left
  pointing at a dead uuid. The test asserts the old behaviour left it broken
  and the new one mends it.
- **Soft-deleted rows are left alone.** The menu statement had no `deleted_at`
  filter and rewrote them too.

`stripExtensionFromNumberRouting` is renamed **`stripTargetFromNumberRouting`**,
because the matching was always on the slot's `value` and a person's extension
is just one kind of destination. The old name is kept as an alias, so nothing
that imports it has to change.

## The delete dialog now warns

`src/pages/admin-settings/phone-systems/ivr-menus/index.tsx` passed
`AlertConfirm` only four props, so it fell through to the component's default
string — *"Are you sure, you want to delete this record?"*. It did not name the
menu, did not mention numbers, and gave no hint that any routing would change.

It now lists the numbers that answer through the menu, says how many are
daytime and how many after hours, and says what deleting it leaves behind. The
read is client-side from the numbers the company already owns (`allNumbersList`
through `fetchAllPages`, sharing the `['numbersByLine']` cache the numbers
screens use) and is only fetched once the dialog opens — there is no server
endpoint for "which numbers use this menu", and this needs none.

**If that read fails the dialog says so** rather than showing a reassuring
blank. A failed lookup is not "no numbers".

`src/lib/menu-numbers.ts`, `tests/menu-numbers-test.cjs`.

## The sweep the brief asked for

### Clearly the same bug — fixed here

| Where | Host |
|---|---|
| `TenantController.ts` `ivrDelete` → live `TenantController.js:1352-1364` | 215 / 181 |
| `TenantDepartmentController.ts:130-148` → live `:118-134` | 215 / 181 |

### Ambiguous — listed, not fixed

- **`src/controllers/Stripe/PaymentController.ts:1673`** (live
  `PaymentController.js:1199-1210`). The identical four-field null over
  `user_uuid IN (...)` during a billing change — in a transaction, but with no
  `company_uuid` filter. Whether a held number should keep its routing when its
  owner is removed **in bulk** is the same product question C7 answered for one
  user. Not mine to answer for billing. **Needs the owner's decision.**
- **`src/controllers/CRMController.ts:296-320`** (live
  `CRMController.js:265-270`) — the dead second copy already filed as **D4**.
  C7 exactly, both columns, and **no `company_uuid` in the WHERE at all**.
  Unreachable today: 0 importers of `controllers/CRMController` in the live
  dist, against a control of **3** for `controllers/UserController`
  (`ScimService.js:23`, `userRoute.js:8`, `Admin/UserController.js:53`). The
  HTTP route that would reach it could **not** be determined. Left alone, and
  recorded in the C7 README as a landmine.
- **`src/controllers/DID/DidController.ts:390`** (live `DidController.js:483`)
  — `release()` nulls `forward_call_actions` for a number being released, which
  is arguably the point. But its `WHERE` is `{ uuid }` with **no
  `company_uuid`**. Flagged, not touched.

### A different defect, found on the way

**Deleting a CALL QUEUE cleans up nothing.** Queue deletion does not touch
`did_numbers` in default-api or in campaign-api — 0 files reference it in
campaign-api's live dist, against a control of 5 files in default-api's. So the
**4 live numbers** pointing at a queue are left routing to a dead uuid when
their queue goes. That is the opposite of D6 and deserves its own row.

### Clean

- **Device / desk-phone deletion.** `SipDeviceController` has 0 references to
  `did_numbers`, against a control of 8 in `UserController.js`.
- `DidwwController.js:505`, `DidwwControllerOwn.js:1450` and
  `PaymentController.js:577-584` null the columns **alongside `deleted_at =
  NOW()`** — the row is being deleted anyway. Different, not the bug.
- `PaymentController.js:764-765` nulls them in a `create()` — a new number
  starts unrouted. Correct.

## The test, and its control

```
node backend-patches/default-api/d6-menu-delete-keeps-routing/tests/d6-menu-delete-keeps-routing-test.cjs
```

It lifts the **real** `ivrDelete` and `remove` out of the real controllers,
compiles them and runs them against a fixture shaped like the live rows — all
five top-level keys.

**The last section is the control.** It runs the **pre-fix** methods through the
same harness and requires the loss: the whole routing record must come back
`null` for both the menu and the department case, and the closed-hours number
must come back still pointing at the dead menu. If the harness cannot reproduce
that, it proves nothing.

24 assertions, 24 passed, exit 0. Website side: 24 more in
`tests/menu-numbers-test.cjs`, whose control is that numbers on a *different*
menu, on a queue, on a person and on nothing are all left out — otherwise the
warning would fire on every delete and be ignored. Both are in
`npm run test:core`.

## What is not here

- **Not deployed, not live-verified.** Nothing applied, restarted or migrated.
  No menu has been deleted anywhere.
- **Neither delete is in a transaction, and neither can be** — two stores, and
  nothing spans them. What replaces it is the ordering and idempotence
  described under *After the second pass*.

## The post-deploy test, and its control — DISPOSABLE COMPANY ONLY

1. In a disposable company, create a menu. Point a number at it, and give that
   number opening hours, a holiday, a welcome greeting and hold music.
2. Point a **second** number's **closed-hours** action at the same menu.
3. Record both `forward_call_actions` values.
4. Delete the menu through the website.

**Pass:** the dialog warned that 2 numbers answer through the menu and named
them; afterwards both records are **not null**, both keep their hours, holiday,
greeting and hold music, and only the slot that named the menu is `""`.

**Fail:** either record comes back `NULL`.

**The control:** do the same in the same disposable company against the
**un-patched** code. The first number's whole record must come back `NULL`, and
the second must come back still pointing at the deleted menu. If it does not,
the environment is not reproducing the defect and the pass proves nothing.


---

# After the second pass — 21 September 2026

Three things the first pass left open are closed here. Nothing about what the
fix *does to the data* changed.

## The dist patcher is here

`patch_d6_delete_keeps_routing.py`, with `exercise-d6-patcher.sh` beside it.
Written against and exercised ONLY on local byte-identical copies of the real
bytes read from 104.194.8.181. Nothing was run on 181.

    dist/controllers/Tenant/TenantController.js            94401c96656ef50d715616d13465ed97 -> aec06e5478f28dacf8a93c0fbe3b7ca4  (:1348-1364)
    dist/controllers/Tenant/TenantDepartmentController.js  6e7c1a4bcca0d04609f722c5f2619c53 -> d5ba3a0743a484b1ddde7e2b27717ebe  (:115-134)

### THE ORDER, and why the menu pin is not the live md5

RC2 §3 step 3 runs `contact-center-authz/patch_tenant_queue_series_scope.py` on
`TenantController.js` — **this package's own file** — and this package is step
5c. So the bytes handed to D6 are `94401c96`, not the pristine `11feac22` the
file carries on 181 today. The pin is a SET of positions and names that one.
Running D6 on the pristine bytes now exits **3** and prints which package to
run first; it does **not** print "re-cut the pin", because the pin is right.

Nothing was re-cut to make this fit. Queue-series edits `callQueueSeries`
around line 606, D6 edits `ivrDelete` around line 1348, and the `ivrDelete`
block still matches by content **exactly once** on `94401c96` — measured on
215 against a replica of 181's bytes, not assumed.

**`--rollback` accepts a wider set than `--apply`, deliberately.** D6 was
applied on 181 at 10:49 on 22 September from the pristine bytes, before the
order was corrected, so the backup there is on `11feac22` and the rollback has
to verify it. A backup is evidence of where a file *was*, not of where the
order says it should have been. `--apply` still refuses `11feac22`, so the
mistake cannot be repeated.

- `--check` is the DEFAULT and writes **nothing** under the target tree: no
  backup, no temp file, no `node --check` probe (that copy goes to a system
  temp directory), no `__pycache__`. Snapshot-tested — every path's name and
  size before and after must be identical.
- `--apply` pins the **whole-file md5 per file** and refuses anything else with
  exit 3. Each backup is written in the same step as its file.
- A second `--apply` is a no-op and writes no third backup.
- A half-applied tree (one file patched, one not) is named as `PART APPLIED`,
  and `--apply` finishes the remaining file.
- `--rollback` is **two phase**: every backup is verified first — name tag,
  owning target, md5 equals the pinned pre-patch md5, marker absent,
  `node --check` — and nothing is written unless **all** of them pass. The
  harness corrupts one of the two backups and asserts the good file was **not**
  restored. After restoring, each md5 is checked again.
- The marker `--rollback` refuses on is the single `MARKER` constant `--apply`
  writes, asserted in the harness.
- The cross-file dependency on `helpers/removalRouting.js` is asserted with a
  positive control (`exports.parseJsonObject`) on the same file, so a zero is a
  real absence. The patched blocks take **either** export name, so a rename
  cannot break a delete; a tree with neither is refused with exit 3.

**61 assertions, 61 passed, exit 0 on 215.** `node --check` passes on both
patched outputs. There are no hand steps.

## The clean-up now runs BEFORE the delete

The first pass called tenant-api first and cleaned up afterwards, so a failure
in the clean-up left the menu **gone** and the numbers pointing at a uuid that
no longer resolves. That is now reversed in both methods.

**What the ordering guarantees.** A failure leaves the menu or group **alive**
and the numbers repairable, with an administrator able to see both. Pressing
delete again finishes the job, because emptying a slot that is already empty
reports `changed: false` and writes nothing.

**What it does not guarantee.** It is not atomic. If the tenant-api delete
fails after the clean-up succeeded, the menu survives with nothing pointing at
it — visible and repairable, not silent loss. Two stores, no transaction spans
them, and no lock is taken.

The harness's stubs now record which store was touched first. Cases 4b and 6b
require clean-up before delete; **case 9 is their control** and requires the
PRE-FIX methods to delete first. Without it, 4b and 6b are vacuous.
**27 assertions, 27 passed, exit 0.**

## The dialog's warning is now the shared one

`src/components/mcm/points-here-warning.tsx` and `src/lib/points-here.ts`
replace the hand-written amber box this screen carried. The group and
contact-centre dialogs, which both said *"Are you sure, you want to delete this
record?"*, now say the same thing. It counts **menu keys and other fallbacks**
as well as numbers, which the numbers-only read could not see. A lookup that
failed is still its own branch and still never reads as "nothing points here".

`tests/points-here-test.cjs`, 35 assertions, in `npm run test:core`.
`src/lib/menu-numbers.ts` and its test are untouched.

## Two things the shared helper gained, which this package's dist patch carries

- `removalRouting.ts` now splits a destination on the first `~` before
  comparing. A menu key that also requests a skill stores its target as
  `"<uuid>~<skill id>"` (`split_menu_skill` in `dialplan_service.py` on 181) and
  a whole-string compare misses it.
- `removalRouting.ts` now empties the C13 `routing_options` open/closed pair
  where a record carries one, read defensively: C13 is **not deployed**, 0 of
  193 live queues carry the field, and there is deliberately no server-side
  schema for it, so an absent or malformed half is skipped rather than guessed.

The shared primitives moved into a new `src/helpers/routingSlots.ts` so that
D7's dist patch could use them without having to rewrite
`dist/helpers/removalRouting.js`, which the person delete already runs.
`removalRouting.ts` re-exports all of them, so nothing that imports it changed.

**The live `dist/helpers/removalRouting.js` has neither yet.** This package's
dist patcher does not rewrite that file, so on the live dist the menu and group
deletes still compare the whole value and still ignore `routing_options`.
Neither matters today — 0 live records carry `routing_options`, and no
did_numbers row uses the `~` form — but when C13 ships, that file needs a dist
patch of its own.

## The queue delete is its own package

The "deleting a call queue cleans up nothing" row this package filed is built
in `backend-patches/default-api/d7-queue-delete-cleanup/`, with the read-only
repair report and the three owner questions.
