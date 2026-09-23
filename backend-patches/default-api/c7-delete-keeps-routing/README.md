# C7 — removing a person clears ownership and keeps the number's routing

**Status: CLAIMED / TESTED. NOT DEPLOYED. Nothing here has been run on 181.**
Status ends at TESTED. An auditor, not the builder, decides CONFIRMED.

---

## The defect, in one statement

`UserController.delete` ran this over every number the person held:

```js
// dist/controllers/UserController.js:817-828 on 104.194.8.181, read 21 Sep 2026
yield DIDNumber_1.default.update({
    user_uuid: null,
    type: "P",
    forward_call_actions: null,
    settings: null,
}, { where: { user_uuid: uuid, company_uuid }, transaction });
```

`forward_call_actions` and `settings` are the **number's** whole routing record —
opening hours, holidays, welcome greeting, hold music, voicemail, recording rules
and the destination. None of it is the person's ownership.

`helpers/removalRouting.ts` was written to stop exactly this and could not,
because the controller called it **after** that statement. Its protective SELECT
asks for `forward_call_actions IS NOT NULL AND ... LIKE`, and by then the numbers
it exists to protect had already been nulled. A colleague's number got the
careful path; the person's own number — which is what a company makes its main
number — got the blunt one.

**Counts, read on 104.194.8.181 (`ssh mcm-api-new`), `SELECT` only.**
Corrected 21 September after the audit re-derived them: the first version of
this README mixed the deleted and the live populations.

| Population | Rows | Carrying a `user_uuid` |
|---|---|---|
| Including soft-deleted | **70** | **55** |
| Live only (`deleted_at IS NULL`) | **47** | **36** |

The live figures are the population the specification's §10.1 describes
("35 of 47"). An earlier draft of this README said "70 rows and 57 of them",
which is not either count; it is withdrawn.

**Two more corrections the audit is right about, and they narrow the claim:**

- `removalRouting`'s SELECT did not fail for every number. It failed **for the
  numbers the removed person owned** — 30 of them — because those had already
  been nulled. It matched correctly for the other 12. An earlier sentence here
  said "its SELECT never matched", which is too broad.
- `settings` is **NULL on all 36** owned live numbers today, so the
  `settings: null` half of the destructive statement currently destroys nothing
  on live data. The live loss today is `forward_call_actions` on 30 numbers.
  Still worth fixing — `settings` can be populated at any time, and the screens
  write it — but the live loss is narrower than the first draft implied.

## What changed

Three changes, inside the delete transaction and nowhere else.

1. **`removalRouting` runs first**, before any ownership is touched, so the
   person's own numbers are inside the set it mends.
2. **The ownership statement sets `user_uuid` and `type` only.** It never names
   `forward_call_actions` or `settings` again.
3. **`owner_type` / `owner_uuid` are re-derived per row** from the routing the
   number kept, through the same derivation `models/DIDNumber` applies on every
   write (source commit `d306d98`). The bulk hook can only see the update's own
   values, so left alone it would settle every number at `"none"` however it
   actually routes.

## The decision this required: what an un-owned number's destination becomes

**Implemented:** the one slot that named the removed person is **emptied**
(`type: ""`, `value: ""`); every other part of the record is kept; the number
stays in the company's pool and its `owner_type` is re-derived from whatever
routing is left.

**Why not "fall back to the office default".** There is no office default to
fall back to. Evidence, all from 104.194.8.181:

- `mycountrymobile_db.sites` has no routing or destination column at all
  (`id, uuid, company_uuid, name, address, city, state, country, postal_code,
  caller_id_type, caller_id_name, timezone, is_default, created_at, updated_at,
  deleted_at`).
- The live router is `/opt/fs-xml-api-1.2.5/dialplan_service.py` (the systemd
  unit's `ExecStart`; the Go repo on 215 is **not** what runs).
  `OFFICE_POLICY_SECTIONS` at `:1781` is a closed list of six — voicemail_pin,
  recording, transcription, ai_call_monitoring, display_number,
  operational_hours — and none is a destination. `site_policy_sections` holds
  **0** rows.
- `grep -nE "default_destination|default_route|fallback_destination|inbound_default|company_default|office_default|main_route"` over that router returns **0**.
  *Control on the same file:* `grep -c "closed_hours"` returns **2**.
- `company_settings` → `numbers.main_did_number` exists, but
  `dialplan_service.py:253-299` uses it only for **outbound caller ID**.

Building one means a new table. The brief forbids inventing one and §10.8 defers
the Main Line for the same reason.

**Why not "fall back to a company mailbox".** A number cannot be pointed at a
mailbox without a person's extension. The dialplan would happily emit the
`VOICEMAIL` action (`dialplan_service.py:5727-5748`) and the recorder would write
the file, but **nothing can list, play, count or mark it read**: the inbox is
`WHERE vm_target_extension = %s` (`/opt/fs-xml-api-1.2.5/voicemail_inbox.py:40`),
message-waiting excludes an empty target
(`/opt/fs-xml-api-1.2.5/mwi.py:207-210`), and the web app rejects a non-numeric
extension outright (`dist/controllers/VoicemailProcess/index.js:168`). All 181.

**What a caller actually hears today — and the honest limit of this fix.** For
both an emptied slot and a NULL record, FreeSWITCH answers, waits 500 ms, plays
*"your call cannot be completed as dialed"* and hangs up with
`UNALLOCATED_NUMBER` (`/etc/freeswitch/dialplan/public.xml:14-23` on 181, reached
because the router returns `NOT_FOUND_TPL`). So it is an announcement, not
silence — but it is the **same** announcement either way.

**C7's gain is therefore not what the caller hears on the day. It is that the
number is recoverable.** Specifically:

- An emptied slot still routes **after hours**: `dialplan_service.py:5420-5434`
  applies `call_handling.closed_hours` regardless of the daytime route type. A
  NULL record returns at `:5304`, before closed-hours is even considered.
- An emptied slot keeps hours, holidays, greeting, hold music, recording rules
  and `settings`, so an administrator re-points **one field**. A NULL record has
  lost all of it and there is nothing to re-point.
- Journal evidence that both states occur in practice (`journalctl -u fs-xml-api`
  on 181, 30 days): `"unhandled route type"` with `route_type: ""` — **4**;
  `"no forward_call_actions for DID"` — **95**. *Control on the same journal:*
  `"inbound call"` — **2504**.

**Making a number with no destination answer during business hours is a
different item.** It needs an office-level default, which does not exist. This
patch does not claim it.

## Two things found on the way that this patch does NOT change

1. `dist/helpers/removalRouting.js:24` on 181 says *"An empty slot is what a
   freshly bought number has"*. **That is wrong.** A freshly bought number has
   `forward_call_actions` **NULL**
   (`dist/controllers/Stripe/PaymentController.js:752-767`, 181). The two states
   sound identical today but are not the same record, and the empty slot is the
   more recoverable. The comment is left as it is so the source twin stays
   byte-identical to the live bytes; correcting it is a separate change.
2. `removalRouting` blanks `condition.operational_hours.holidays[n].value` when
   it equals the removed extension, but the live router says plainly that a
   holiday's `value` is **not** a destination and is deliberately not read
   (`dialplan_service.py:2136-2141`, 181). Harmless — a date string rarely
   equals an extension — but it is a slot the switch does not have.

## What is here

| File | What it is |
|---|---|
| `patch_c7_delete_keeps_routing.py` | The dist patcher. `--check` is the default. |
| `verify-c7.sh` | Read-only. Reports what is on a host. Runs no mysql, restarts nothing. |
| `default-api-c7.bundle` | The source commit as a git bundle (`build/c7-20260921`, base `97553ab`). |
| `default-api-c7.patch` | The same commit as a `git am` patch. |
| `src/controllers/UserController.ts` | Source twin, post-fix. |
| `src/helpers/removalRouting.ts` | Source twin. Byte-identical to `backend-patches/people-roles/default-api/src/helpers/removalRouting.ts`. |
| `src/lib/numberOwner.ts` | Source twin of the owner derivation (`d306d98`), unchanged. |
| `expected/UserController.delete-block.before.js` | The exact 82 live lines the patcher replaces. md5 `1e47c2ffbca2d5477babe632deb843d3`. |
| `expected/UserController.delete-block.after.js` | What it replaces them with. |
| `expected/UserController.delete.before.ts` | The pre-fix source, for the test's control when git is not to hand. |
| `tests/c7-delete-keeps-routing-test.cjs` | The harness. 36 assertions, including the control. |

## The test, and its control

```
node backend-patches/default-api/c7-delete-keeps-routing/tests/c7-delete-keeps-routing-test.cjs
```

It lifts the **real** `delete` method out of the real source, compiles it and
runs it against an in-memory fixture behind stub models that apply `where`
clauses for real. Put `forward_call_actions: null` back and it fails.

**Case 9 is the control.** It runs the **pre-fix** method — read from
`git show 97553ab:src/controllers/UserController.ts`, or from the twin in
`expected/` — through the exact same harness and **requires** the data loss to
happen: `forward_call_actions` and `settings` must both come back `null`, and
the colleague's forwarding must come back repointed at the person doing the
removing. If the harness cannot reproduce the loss, it cannot prove the fix, and
cases 1-8 are vacuous.

Result on 215, 21 Sep 2026: **passed 36, failed 0**, exit code 0, with the
control read both from git and from the shipped twin.

It is also in the repository gate, so `npm run test:core` runs it.

## Deploying it (NOT APPROVED — this is the procedure, not permission)

Deploy is not approved. Nothing below has been run on any live host.

```bash
# 1. On 181, look first. This writes nothing.
ssh mcm-api-new 'bash -s' < verify-c7.sh

# 2. Dry run. --check is the default; it writes nothing.
scp patch_c7_delete_keeps_routing.py expected/*.js mcm-api-new:/root/c7/
ssh mcm-api-new 'cd /root/c7 && python3 patch_c7_delete_keeps_routing.py --check'
#    Expect: anchor block 1 occurrence(s), md5 1e47c2ffbca2d5477babe632deb843d3

# 3. Apply. The backup is written in the same step and node --check runs after.
ssh mcm-api-new 'cd /root/c7 && python3 patch_c7_delete_keeps_routing.py --apply'
#    A second --apply prints ALREADY APPLIED and writes nothing.

# 4. Restart, then prove the PROCESS has it, not just the disk.
ssh mcm-api-new 'pm2 restart default-api'
ssh mcm-api-new 'bash -s' < verify-c7.sh
#    The process start time must be NEWER than the file mtime.
```

No migration. No backfill. Nothing is added to any table: `owner_type` and
`owner_uuid` already exist on `did_numbers` (confirmed by `SELECT` on
`information_schema.columns`, 181, 21 Sep).

### Rollback

```bash
ssh mcm-api-new 'ls /var/www/prod/default-api/dist/controllers/UserController.js.bak-c7-delete-keeps-routing-*'
ssh mcm-api-new 'cd /root/c7 && python3 patch_c7_delete_keeps_routing.py --rollback <that file>'
ssh mcm-api-new 'pm2 restart default-api'
```

The rollback refuses a backup whose name does not carry this patch's tag,
refuses one that belongs to a different target path, refuses one that already
contains the marker, and refuses one that fails `node --check`. All four
refusals were exercised on 215 against a copy.

## The post-deploy destructive test — DISPOSABLE COMPANY ONLY

**Never run this against a real company.** Name the disposable company, in
writing, before you start, and use only numbers that belong to it.

**Setup.** In a disposable test company:
1. Create a person on a free extension — call it `1000`.
2. Assign that person a number.
3. On that number set: opening hours (Mon-Fri 09:00-17:00), one holiday, a
   welcome greeting, hold music, a closed-hours destination, and inbound
   recording on. Set the business-hours destination to extension `1000`.
4. Record the number's `forward_call_actions` and `settings` before you start:
   ```sql
   SELECT uuid, user_uuid, type, owner_type, owner_uuid,
          forward_call_actions, settings
   FROM did_numbers WHERE did_number = '<the disposable number>';
   ```

**The test.** Delete the person through the website. Then re-run that SELECT.

**Pass:**
- `user_uuid` is NULL and `type` is `P`.
- `forward_call_actions` is **not** NULL and `settings` is **not** NULL.
- Opening hours, the holiday, the greeting, the hold music and the recording
  rule are all still there, unchanged.
- `call_handling.business_hours.type` and `.value` are `""` — the one slot that
  named the removed person, emptied.
- `owner_type` is `none` (or, if you left another destination in place, the type
  that destination implies).

**Fail:** `forward_call_actions` or `settings` comes back NULL.

**The control that makes the pass mean something.** Do the same thing again in
the same disposable company on a **second** number and a **second** person,
against the **un-patched** file:

```bash
ssh mcm-api-new 'cd /root/c7 && python3 patch_c7_delete_keeps_routing.py --rollback <backup>'
ssh mcm-api-new 'pm2 restart default-api'
# delete the second person, run the SELECT
```

That run **must lose** `forward_call_actions` and `settings`. If it does not,
the environment is not reproducing the defect and the pass above proves nothing.
Then re-apply the patch and restart.

## What is NOT done

- **Not deployed.** Not applied, not restarted, not migrated, not backfilled on
  any host.
- **Not live-verified.** No call has been placed to a number after a removal.
- The source base `97553ab` predates the live dist, so this commit brings the
  delete region into step with the live bytes and applies the fix in the same
  change. It does **not** bring in `decidePersonDelete`, `DeletedUserService` or
  the rest of the uncommitted guard files of §10.9 — those are another lane's,
  and the live dist already runs them.
- The source twin still passes `logged_user_extension` to tenant-api's
  `department/delete-member-status` and `ivr/delete-member-status`; the live dist
  passes `null` there. That divergence predates this change and is not C7's.
- **Lane Q's deletion-protection piece was considered and NOT reused.**
  `backend-patches/main-line/patch_user_delete_main_line.py` only *excludes* main
  line numbers from the destructive statement, and depends on a `main_lines`
  table the owner has decided to drop. It still destroyed the routing of every
  other number. C7 supersedes it: no number's routing is destroyed, and no new
  table is read.

---

# After the audit of 21 September 2026

C7 was **CONFIRMED** by the independent audit
(`docs/AUDIT-C7-C9-C14-2026-09-21.md` on `origin/audit/c7-c9-c14-20260921`).
Three things were filed against it and are now closed here. Nothing about the
fix itself changed.

## D1 — the patcher assumed a symbol in another file · **P1, deploy safety**

The patched block derives a number's owner through
`DIDNumber_1.__mcmOwnerFromRouting`, which lives in
`dist/models/DIDNumber.js` — a file the patcher never read. It is there today
(1 occurrence, against a control of 1 for `exports.default = DIDNumber` from the
same grep, on 181). But a backup **without** it is sitting in the same
directory:

```
dist/models/DIDNumber.js                                → 1
dist/models/DIDNumber.js.bak-numberowner-20260914-...   → 0
dist/models/DIDNumber.js.bak-numbers-lane-20260915-...  → 1
```

Restore the 14 September one with C7 applied and, before this change, every
`UserController.delete` threw `TypeError: ... is not a function` inside the
transaction: **nobody in any company could be removed**, and it was a 500, not
a refusal.

**Both halves are now closed.**

1. **The patcher asserts it.** `--check` and `--apply` read
   `dist/models/DIDNumber.js`, require `exports.__mcmOwnerFromRouting` exactly
   once, and print a positive control (`exports.default = DIDNumber`) beside the
   count so a zero is a real absence rather than a broken grep. `--apply`
   **refuses with exit 3** when it is missing, and an already-applied run warns
   instead of passing quietly. Exercised both ways on byte-identical local
   copies of the real 181 bytes.
2. **The runtime cannot throw.** The patched block now reads
   `typeof DIDNumber_1.__mcmOwnerFromRouting === "function"` and, when it is
   not, derives the owner from the same rule written out inline. A missing
   symbol costs nothing; it certainly does not stop a removal.
   `verify-c7.sh` reports the dependency too, with the same control.

**The inline copy is a duplicate and is named as one.** If
`lib/numberOwner.ts` changes, that copy changes in the same commit. The test
drives both branches and asserts the fallback agrees with
`lib/numberOwner.ts` on every shape they share — the `room` type is the live
model's own and has no source twin yet, so it is excluded and said so.

## D3 — nothing pinned the ordering · **P2, test coverage**

The audit's mutation **M2** moved the protective block back after the ownership
update and the harness still passed 36/36. Four assertions now read the
extracted method's own text and fail when it is moved; re-running M2 gives
exit 1 with two named failures.

**And the audit is right that the ordering is belt-and-braces.** Once the
nulling is gone, reversing the order ends in the same place, because the strip's
own `DIDNumber.update` carries routing and the model hook re-derives the owner
either way. That is stated in the test beside the one assertion that passes
under M2, so nobody reads it as coverage it is not. The strip stays **before**
the ownership update, inside the same transaction, because that is the order
that does not depend on a hook in another file to come out right.

## D4 — a dead second copy of this delete · **filed, deliberately not touched**

`src/controllers/CRMController.ts:296-320` (live
`dist/controllers/CRMController.js:262-268`) holds the identical
`{ user_uuid: null, type: "P", forward_call_actions: null, settings: null }`
statement, plus a `User.destroy`, and passes **no transaction** to any of its
three writes although it opens one.

**It is unreachable today.** `crmRoute.js:8` imports
`../controllers/CRM/CRMController` — a different file, with no
`forward_call_actions` in it at all. Searching the whole live dist for anything
importing `controllers/CRMController` returns **0**, against a control of **3**
for `controllers/UserController` (`ScimService.js:23`, `userRoute.js:8`,
`Admin/UserController.js:53`) from the identical search. So the zero is a real
absence.

**It is left alone on purpose** — changing dead code is changing code nobody has
tested, and it is outside C7's brief. **For the owner's developer: this is a
landmine.** Whoever wires that controller up next inherits the exact defect C7
fixes, plus three writes that are not in a transaction. Fix it or delete it
before it is routed, not after.

## D5 — restore does not give the number back · **not a C7 regression**

`dist/services/DeletedUserService.js` restores the user row, the licence and
the queue seats, and never touches `did_numbers.user_uuid`. The screen already
says so honestly (`UserController.js:977`: *"Person restored. Any call routing
that pointed at them was not put back."*). Under C7 the loss on restore becomes
much smaller — hours, greeting, voicemail and recording rules all survive — but
the number is still un-owned and the emptied slot is still empty.
**State: HONEST.** The label is accurate, the capability is not built, and
C7's brief does not ask for it.
