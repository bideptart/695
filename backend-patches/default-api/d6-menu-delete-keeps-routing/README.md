# D6 — deleting a menu or a department no longer destroys a number's routing

**Status: CLAIMED / TESTED. NOT DEPLOYED. Nothing here has been run on 181.**
No dist patcher is shipped yet — see **What is not here** at the bottom.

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

- **No dist patcher yet.** C7 and C14 ship one each; D6 does not. The source
  fix, its twins, the bundle, the patch and the tests are here, and the live
  bytes and md5s the patcher would anchor on are recorded above. Writing and
  exercising it is the next step, and it should not be deployed before then.
- **Not deployed, not live-verified.** Nothing applied, restarted or migrated.
  No menu has been deleted anywhere.
- **Neither delete is put in a transaction.** They were not in one before and
  making them transactional means re-ordering the tenant-api call, which is a
  bigger change than this item. It is recorded as still open.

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
