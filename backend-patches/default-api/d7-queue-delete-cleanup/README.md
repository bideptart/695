# D7 — deleting a contact centre empties the routing slots that named it

**Status: CLAIMED / TESTED. NOT DEPLOYED. Nothing here has been run on 181
except `SELECT` and `find`.**
Status ends at TESTED. An auditor, not the builder, decides CONFIRMED.

---

## The defect, in one statement

Deleting a contact centre cleans up **nothing**.

```js
// campaign-api QueueRepository.delete — the whole of it
const deleted = await QueueModel.findOneAndDelete({
    _id: new Types.ObjectId(String(requestData?.uuid)),
    company_uuid: String(userData?.company_uuid)
});
```

A hard delete of one Mongo document. No tombstone, no restore window, no
cascade. default-api's `removeCallQueue` forwarded to it and did nothing else.
Every number, menu key and fallback that named the queue was left pointing at
an id that no longer resolves, and the caller hears *"your call cannot be
completed as dialed"*.

This is the **opposite** of C7 and D6. Those deletes destroyed too much. This
one destroyed too little.

## Where a queue id can be stored

**Read the counts below as a measurement with a date on it, not as a fact
about today.** Numbers are bought, menus are edited and contact centres are
deleted every day, so every figure in this README moved between two runs eight
hours apart on the day it was written. Re-derive before quoting any of them:

```bash
ssh mcm-api-new 'bash -s' < backend-patches/default-api/d7-queue-delete-cleanup/repair-report.sh
```

That script is read-only, has no `--apply`, writes no file on the host and
prints a positive control of the same shape beside every count.

**As measured on 104.194.8.181 (`ssh mcm-api-new`), `SELECT` / `find` only,
21 September 2026 — first by the builder at 10:56 UTC, then re-derived
independently by the auditor at 12:17 UTC.** Where the two disagree, both are
shown: that disagreement IS the point of this section.

| # | Store | Path | Live rows naming a QUEUE | Control (same query, EXTENSION) |
|---|---|---|---|---|
| 1 | MySQL `mycountrymobile_db.did_numbers` | `forward_call_actions.call_handling.business_hours` | **4** at 10:56, **5** at 12:17, of 48 live | **36** at 10:56, **37** at 12:17 |
| 2 | MySQL `<tenant>.ivrs` | `ivr_option[].value` | **6** of 40 menus, both runs | **19** |
| 3 | MySQL `<tenant>.ivrs` | `generic_keys.timeout_action` / `.failure_action` | **0** of 40 — the builder's **1** did not survive re-derivation | `ivr_option` on the same 83 schemas: **6** |
| 4 | MySQL `<tenant>.ivrs` | `settings.operational_hours.*` | 0 of 40 | (9 DIDs carry the analogous key, so the path is real) |
| 5 | MySQL `<tenant>.ring_groups` | `forward_call_actions.call_handling.failover`, `.operational_hours.*` | 0 of 44, both runs | **2** |
| 6 | Mongo `queues` | `settings.operational_hours.*`, `settings.ring_strategy.max_wait_time.after_max_wait_time` | **1** of 193 | `ring_strategy` present on 190 |
| 7 | *(future)* any of the above | `routing_options.{open,closed}.{menu,fallback}` — the C13 shape | 0 | C13 is **not deployed** |

Row 3 is worth reading twice. `JSON_SEARCH` for `QUEUE` over `generic_keys` in
all 83 tenants returned 0; so did a raw `LOWER(generic_keys) LIKE '%queue%'`
and `generic_keys REGEXP '[0-9a-f]{24}'`. The same three searches over
`ivr_option` returned **6**, so the searches work and the zero is real. The
clean-up still empties that slot, because the path exists and nothing says it
will stay empty — but no live row used it on 21 September.

`JSON_SEARCH` over the whole `forward_call_actions` blob returned the same
count as row 1 in each run, so there is no fifth path on a number hiding
somewhere not named above. `call_handling.closed_hours` and
`call_handling.failover` do not exist on a single live number row.

**Two of the six live menu keys use the `"<queue id>~<skill id>"` form.** The
switch splits on the first `~` (`split_menu_skill`,
`/opt/fs-xml-api-1.2.5/dialplan_service.py:4615-4624` on 181), so a
whole-string compare misses them. Everything here splits before comparing.

**Queue ids are 24-hex Mongo ObjectIds. Menus and departments are 36-char
uuids.** Nothing here writes one matcher for both.

## The damage is already done

**As measured by `repair-report.sh` on 104.194.8.181 on 21 September 2026 at
10:56 UTC, and re-derived independently at 12:17 UTC the same day.** Run it
again before quoting any of this; the seat counts in particular move every day.

```bash
ssh mcm-api-new 'bash -s' < backend-patches/default-api/d7-queue-delete-cleanup/repair-report.sh
```

| | dangling | resolving (the control) |
|---|---|---|
| Numbers → person | 0 | 36 at 10:56, 37 at 12:17 |
| Numbers → menu | 0 | 4 |
| Numbers → group | 0 | 1 |
| Numbers → contact centre | 0 | 4 at 10:56, 5 at 12:17 |
| **Menu keys → contact centre** | **3** at both runs | **3** |
| Group fallbacks → contact centre | 0 | 0 (see the control below) |
| Contact centre → contact centre | 0 | 1 |
| **Agent seats → contact centre** | **95** at 10:56, **104** at 12:17 | 630 seats at 10:56, 644 at 12:17; 194 live queues at 10:56, 197 at 12:17 |

Every zero above has a non-zero control beside it, so every zero is a real
zero. The two that are not zero are this defect on live data:

- **3 menu keys**, in `mcm_1785312032037` (1) and `mcm_1789463620315` (2), send
  callers to contact centres that were deleted and never cleaned up. The same
  three, in the same two tenants, at both runs.
- **Roughly one agent seat in six** carries a `queue_uuid` that is gone — 95 of
  630 at 10:56, 104 of 644 at 12:17. That is **membership, not routing**, and
  this fix deliberately does not touch it — see *What is NOT done*.

The group-fallback row is 0 dangling and 0 resolving, which on its own proves
nothing, so the report prints a control of the same shape on a kind that **is**
present: **2** group fallbacks name an EXTENSION, in two named tenants. The
query works; no group names a queue today.

## What changed

Three source files added, one method rewritten.

| File | What it is |
|---|---|
| `src/helpers/routingSlots.ts` | The primitives every "empty the slots that named this thing" job shares. They were inside `removalRouting.ts`; moving them means the dist patch only ADDS files (see below). |
| `src/helpers/queueRemoval.ts` | Pure strip functions for a menu's three JSON columns, a group's `forward_call_actions` and another queue's `settings`. |
| `src/services/QueueReferenceCleanup.ts` | Reads all four stores, then writes. |
| `src/controllers/CallQueue/CallQueueControllerNew.ts` | `removeCallQueue` calls the clean-up **before** the campaign-api delete, and logs what was emptied. |

Only the slots that **name the queue** are emptied. A menu's greeting, a
group's members, a queue's hours and wrap-up time are never touched, and a
queue's `media.no_agent_available` / `media.all_agent_busy` are left alone
because they are **sound files, not destinations** — clearing them would
silence a greeting to fix a route.

A menu keypress that named the queue is **emptied, not removed**. The key
number is part of what the recorded greeting says out loud ("press 3 for
sales"); deleting the row would make that greeting lie in a way an admin
cannot see. An emptied key is one the editor shows as needing a destination.

## The ordering, and exactly what it does and does not guarantee

The previous builder recorded *"neither delete is put in a transaction"* as
still open. It is closed here, and in D6, **not by adding a transaction** —
three databases are involved and nothing spans them — but by the order and by
idempotence.

**The order.** Every store is READ before any store is WRITTEN, and the queue
is deleted LAST.

**What that guarantees.**

- A **read** that fails aborts before anything is written. The queue is still
  there. Nothing is lost and nothing dangles.
- A **write** that fails aborts before the queue is deleted. The queue is still
  there, some slots that named it are now empty, and an administrator can see
  both. Pressing delete again finishes the job, because emptying a slot that is
  already empty reports `changed: false` and is not written a second time.
- The state that exists on live data today — **the thing gone, the references
  dangling** — cannot be produced by a mid-way failure.

**What it does NOT guarantee.**

- **It is not atomic and cannot be.** If the campaign-api delete fails after the
  clean-up succeeded, the queue survives with nothing pointing at it. That is
  visible (the queue is in the list, its number pool is empty) and repairable
  (delete it again, or point the numbers back). It is not silent loss.
- It does not protect against two administrators deleting two things at once.
  Nothing here takes a lock.

**The same ordering was applied to D6's menu and group deletes**, which used to
call tenant-api first and clean up afterwards. See that package's README.

## The dist patcher

`patch_d7_queue_delete_cleanup.py`. `--check` is the default.

    PATCHED   dist/controllers/CallQueue/CallQueueControllerNew.js
              md5 b167051111bf02d3da9a78328516b755, removeCallQueue :112-115
    INSTALLED dist/helpers/routingSlots.js            (new file)
              dist/helpers/queueRemoval.js            (new file)
              dist/services/QueueReferenceCleanup.js  (new file)

The three `.js` files are compiled from the source twins by
`build-dist-files.cjs` and their md5s are pinned, so the shipped compiled form
is reproducible rather than hand-written. Run it with `--check` and the three
must come out the same or the patcher refuses to start.

**`dist/helpers/removalRouting.js` is NOT touched**, although its source twin
gained two things on this branch. The person delete and the menu delete both
run that file and a queue fix has no business changing them. Two consequences,
stated rather than left to be discovered:

- on the live dist a **number's** C13 `routing_options` is not emptied by this
  patch. C13 is not deployed and 0 of 193 live queues carry the field.
- on the live dist a **number** slot using the `"<id>~<skill>"` form is not
  matched. All 4 live queue-naming number rows use the plain form; the `~` form
  appears only on menu keys, and the installed `queueRemoval.js` carries its
  own split for those.

When C13 ships, `removalRouting.ts` already handles both and needs a dist patch
of its own.

## The tenant tables have no `deleted_at` column

Writing the repair report found a real defect in the clean-up before any of it
went near a live host.

**0 of 83** tenant schemas on 104.194.8.181 have a `deleted_at` column on
`ivrs` or on `ring_groups`, against a control of **83** schemas that have the
tables and **1** for `mycountrymobile_db.did_numbers.deleted_at`. The first
version of the clean-up said `WHERE deleted_at IS NULL` on both, so every menu
and group clean-up would have thrown `ERROR 1054` and the delete would have
500'd on live.

Menus and groups are hard-deleted, so there are no soft-deleted rows to leave
alone there. `did_numbers` **does** have the column and still filters on it —
that is the row the "soft-deleted rows left alone" rule is actually about. The
harness now throws if the query it is handed mentions `deleted_at` on either
tenant table, so the shape of the real table is asserted rather than
remembered.

The tenant schema name goes into SQL as an **identifier**, which cannot be a
bound parameter. It comes from the signed-in company's own row, and it is
checked against `[A-Za-z0-9_]{1,64}` anyway; a name that fails makes the tenant
half **skip**, never guess.

## The tests, and their controls

```
node backend-patches/default-api/d7-queue-delete-cleanup/tests/d7-queue-delete-cleanup-test.cjs
DEFAULT_API_REPO=<worktree> bash backend-patches/default-api/d7-queue-delete-cleanup/mutants.sh
bash backend-patches/default-api/d7-queue-delete-cleanup/exercise-d7-patcher.sh <workdir>
```

**The handler harness — 54 assertions, 54 passed, exit 0 on 215.** It lifts the
real `removeCallQueue` and the real clean-up service out of the real source,
compiles them and runs them against a fixture shaped like the live rows.

**Case 19 is the control.** It runs the **pre-fix** method — read from
`git show 8c7ef54:…`, or from the twin in `expected/` — through the same
harness and **requires the dangling reference to survive**: the number, the
menu key, the group's failover and the other queue's fallback must all still
name the deleted queue, and the queue must still be deleted. If the harness
cannot reproduce the defect, the other 48 assertions prove nothing.

**The mutants — 6 written, 6 killed, against an unmutated baseline that
passes.** Each one names the case that caught it.

| Mutant | Caught by |
|---|---|
| M1 the `~` skill form is no longer split | *the tilde form is matched and emptied* |
| M2 the queue being deleted is swept too | *the queue being deleted is not written to itself* |
| M3 rows are written as they are read | *NOTHING was written by that run* |
| M4 the queue is deleted before the clean-up | *the queue was deleted LAST* |
| M5 the tenant schema name is no longer checked | *the menus and groups were skipped, not injected* |
| M6 the welcome greeting goes with the slot | *the welcome greeting survives* |

**The patcher exercise — 53 assertions, 53 passed, exit 0 on 215**, run only on
local byte-identical copies of the real 181 files.

All three are in `npm run test:core` (the handler harness; the two shell
scripts need a worktree and a copy of the live tree, so they are run by hand).

## The website side

`src/lib/points-here.ts` and `src/components/mcm/points-here-warning.tsx`, with
`tests/points-here-test.cjs` (35 assertions) in `npm run test:core`.

Before this, the four delete dialogs said four different things:

| | before | now |
|---|---|---|
| Person | `RemovalWarning`, the richest of the four | unchanged |
| Menu | a hand-written amber box on that one screen | the shared component |
| Group | *"Are you sure, you want to delete this record?"* | the shared component |
| Contact centre | *"Are you sure, you want to delete this record?"* | the shared component |

The shared component reads the same react-query keys `RemovalWarning` already
pulls, so opening a dialog usually fetches nothing at all, and it only asks
once the dialog is open. It counts numbers, menu keys and other fallbacks —
the menu screen's old box could only see numbers.

**A lookup that failed is never reported as "nothing points here."** That is
its own branch with its own sentence, and the test asserts the two strings are
different and that the failure one does not contain the word "nothing".

The person dialog is left alone: `RemovalWarning` already does this job and
does more of it (last-administrator checks, queue seats, what happens to
voicemail). Replacing it would be a regression.

## Ambiguous items — NOT changed, and the owner's questions

These are three product questions, not three bugs. They are stated as one line
each because a builder should not answer them.

1. **`PaymentController.ts:1673`** (live `PaymentController.js:1199-1210`) sets
   `user_uuid`, `type`, `forward_call_actions` and `settings` to null for a
   **list** of users during a billing change, in a transaction but with **no
   `company_uuid` filter**.
   **Owner question: when a licence is removed in bulk during billing, should
   the numbers those people held keep their routing — the way C7 now makes a
   single removal keep it — or is losing it the intended effect of the billing
   change?**

2. **`CRMController.ts:296`** (live `CRMController.js:265-270`) is the dead
   second copy of the person delete, filed as D4. It has the same four-field
   null, no `company_uuid` in the `WHERE` at all, and three writes outside the
   transaction it opens. 0 importers of `controllers/CRMController` in the live
   dist, against a control of 3 for `controllers/UserController`.
   **Owner question: should the unreachable CRM copy of "delete a person" be
   deleted outright, or fixed and wired up — and if wired up, which screen is
   meant to reach it?**

3. **`DidController.release()`** (live `DidController.js:483`) nulls
   `forward_call_actions` for a number being released, which is arguably the
   point — but its `WHERE` is `{ uuid }` with **no `company_uuid`**.
   **Owner question: releasing a number clears its routing, which is probably
   right; but should the statement be scoped to the company that owns it, so a
   uuid from one company can never clear a row in another?**

## What is NOT done

- **Not deployed.** Not applied, not restarted, not migrated, not backfilled on
  any host. `SELECT` and `find` are the only things that touched 181.
- **Not live-verified.** No queue has been deleted anywhere and no call has been
  placed.
- **Queue MEMBERSHIP is not cleaned up.** Mongo `agents` (95 of 630 rows at 10:56 UTC
  on 21 September 2026, 104 of 644 at 12:17 — re-derive, do not quote; already
  orphaned), `tiers` and `members` (keyed on `extension@domain`, **not** the id,
  so a cascade keyed on `_id` would silently miss all 615) and
  `queue_last_agents` (145 rows). Those are seats, not routing. The repair
  report counts the agent rows so they are not forgotten. **It is a separate
  row and this package does not claim it.**
- **The existing 3 dangling menu keys are not repaired.** The report finds them;
  nothing here writes. Repairing one means an administrator choosing a new
  destination on the screen that owns it, which is the only place that knows
  what the destination should be.
- **No lock.** Two administrators deleting two things at once is not handled.

## Deploying it (NOT APPROVED — this is the procedure, not permission)

```bash
# 1. Look first. This writes nothing, on 181 or anywhere.
ssh mcm-api-new 'bash -s' < repair-report.sh

# 2. Prove the shipped .js is the compiled form of the shipped .ts.
node build-dist-files.cjs --check
#    The three md5s must match the ones pinned in the patcher.

# 3. Dry run on the live host. --check is the default; it writes nothing.
scp -r patch_d7_queue_delete_cleanup.py expected dist mcm-api-new:/root/d7/
ssh mcm-api-new 'cd /root/d7 && python3 patch_d7_queue_delete_cleanup.py --check'
#    Expect: anchor block 1 occurrence, and three "would install" lines.

# 4. Apply. Backups are written in the same step and node --check runs after.
ssh mcm-api-new 'cd /root/d7 && python3 patch_d7_queue_delete_cleanup.py --apply'
#    A second --apply prints ALREADY APPLIED and writes nothing.

# 5. Restart, then prove the PROCESS has it, not just the disk.
ssh mcm-api-new 'pm2 restart default-api'
ssh mcm-api-new 'pm2 describe default-api | grep uptime; stat -c %y /var/www/prod/default-api/dist/services/QueueReferenceCleanup.js'
#    The process start time must be NEWER than the file mtime.
```

No migration. No backfill. No new table and no new column: the clean-up writes
only to columns that already exist.

### Rollback

```bash
ssh mcm-api-new 'cd /root/d7 && python3 patch_d7_queue_delete_cleanup.py --rollback'
ssh mcm-api-new 'pm2 restart default-api'
```

Two phase: the backup **and** all three installed files are verified before
anything is undone, and a single file somebody else has edited makes the whole
rollback refuse with exit 3 and change nothing. The controller is restored
first, so nothing requires a file that is about to disappear.

## The post-deploy test, and its control — DISPOSABLE COMPANY ONLY

**Never run this against a real company.** Name the disposable company, in
writing, before you start.

**Setup.** In a disposable test company:
1. Create a contact centre — call it *Support*.
2. Point a number at it, and give that number opening hours, a holiday, a
   welcome greeting and hold music.
3. Point a **second** number's **closed-hours** action at the same contact
   centre.
4. Create a menu and point **key 3** at the same contact centre.
5. Record all three records:
   ```sql
   SELECT uuid, forward_call_actions FROM did_numbers WHERE did_number IN (...);
   SELECT uuid, ivr_option FROM `<tenant>`.ivrs WHERE uuid = '<the menu>';
   ```

**The test.** Delete the contact centre through the website. Then re-read all
three.

**Pass:**
- The dialog warned that 2 numbers and 1 menu option send calls here, named
  them, and said they would keep their settings.
- Both number records are **not NULL** and keep their hours, holiday, greeting
  and hold music. Only the slot that named the contact centre is `""`.
- The menu's key 3 has `value: ""` and `type: ""`, and the key is still there.
- Everything else in the menu — its greeting, its other keys — is unchanged.

**Fail:** any record comes back NULL, or the menu key still names the deleted
contact centre.

**The control that makes the pass mean something.** Do the same thing again in
the same disposable company, on a second contact centre, against the
**un-patched** code:

```bash
ssh mcm-api-new 'cd /root/d7 && python3 patch_d7_queue_delete_cleanup.py --rollback'
ssh mcm-api-new 'pm2 restart default-api'
# delete the second contact centre, then re-read
```

That run **must leave** the number and the menu key still naming the deleted
contact centre. If it does not, the environment is not reproducing the defect
and the pass above proves nothing. Then re-apply and restart.

**And the real live proof is a phone call.** Ring the number whose daytime slot
named the deleted contact centre, after hours ring the second one, and press 3
on the menu. Before the fix, and after it, a caller hears the same *"your call
cannot be completed as dialed"* — because an emptied slot and a dangling id
sound identical. **What the fix buys is not what the caller hears on the day.
It is that the number and the menu are recoverable**: hours, greeting, hold
music and every other key survive, so an administrator re-points one field
instead of rebuilding the record. That is the same honest limit C7 records.
