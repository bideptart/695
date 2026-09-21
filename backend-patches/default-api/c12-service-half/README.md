# C12 — the service half of the structure setups

**Status: TESTED. Not CONFIRMED, not MERGED, not DEPLOYED.** Nothing here has
been installed, run or restarted on 181 or on any other host. No migration has
touched a real database. Every measurement below was read from
**104.194.8.181**, live, read-only, on 21 September 2026.

The previous lane delivered the decisions, the schema and two switch packages,
and screens that were deliberately read-only because no API existed. This is
that API.

---

## 1 · A defect in the migration that would have failed on 181

`migrations/20260921100000-c12-extension-pool.js` added a plain
`UNIQUE (company_uuid, extension)` on `users`. **It would have failed**, with
`ER_DUP_ENTRY`, on the first attempt.

| Measured on 181 | |
|---|---|
| `users` rows | 4189 |
| of which soft-deleted (`deleted_at IS NOT NULL`) | 4041 |
| of which live | 148 |
| duplicate `(company_uuid, extension)` groups among **live** rows | **0** |
| duplicate groups over **all** rows, which is what an index sees | **1815** |

The earlier "0 duplicates" was true, and it was measured with
`deleted_at IS NULL` in the `WHERE`. **A MySQL unique index has no such
`WHERE`.** It covers every row in the table, and extensions are recycled the
moment somebody leaves — company `828a44f5…` has extension `1348` on three
rows, all of them soft-deleted.

*Control for the 1815, same query shape:* restricted to live rows it returns 0,
and 148 groups exist in total. So the query does find groups when there are any.

**The fix** is the idiom this lane already chose for the default office: a
virtual generated column, `c12_extension_guard`, which is
`"<company>:<extension>"` for a live row with an extension and `NULL`
otherwise, with a unique index over it. NULLs never collide.

`users.extension` is `varchar(6) NOT NULL` live — the model says `INTEGER` —
so "no extension" is `''`, not `NULL`. A plain index would also have collided
every person who has none against every other. The expression excludes `''`.

**The rehearsal now carries 181's data shape and a mutant.** Against a
throwaway `mysql:8.0`:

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
... (the default-office controls, unchanged)
REVERSIBLE (down returns the shape to what it was): true
REHEARSAL PASSED
```

The mutant is the important line. It attempts the **old** index first and
requires it to fail. If the fixture ever stops resembling 181, the suite says
so instead of passing vacuously.

---

## 2 · The caller-ID name was being saved where no call would find it

The C12 screens saved the company caller-ID name into a `company_settings`
section called `company_caller_id_name`, in the **company's own tenant
database**. They said so on screen, honestly, because no endpoint existed.

The switch reads somewhere else.
`backend-patches/fs-xml-api/c12-caller-id-name/c12_caller_id_name.py`:

```python
"SELECT caller_id_name FROM companies WHERE uuid = %s LIMIT 1"

"SELECT caller_id_name FROM did_numbers "
"WHERE company_uuid = %s AND did_number IN (%s, %s) AND deleted_at IS NULL LIMIT 1"
```

Both are the **central** database, and both are columns that
`20260921100100-c12-manager-and-caller-id-name.js` adds.

**The switch side is right.** The screen's store was the wrong one, and a name
saved there would never have reached a call. `C12CompanyService` writes the two
columns the switch reads, and reads the old tenant section **once**, as a
fallback, so a name an admin already typed is not silently lost. It never
writes back there.

---

## 3 · Thirteen guards on shapes no permission tree contains

A permission key is a dot-path into `role_features.permission.plan_features`.
It only guards anything if that path is in the tree a real role carries. A key
that resolves nowhere is **not** "closed by default": the tree service cannot
find it, and `PERMISSION_ENFORCE` decides what happens next — which is
`report` on 181, so the guard logs and lets the request through, for every
role, forever.

Over all 51 `role_features` rows on 181 (27 have `permission` NULL; 24 carry a
tree):

| Shape used at a live call site | Resolves in |
|---|---|
| `virtual_numbers.access.VIRTUAL_NUMBER.action.update_forwarding` | **0 / 24** |
| *control* `virtual_numbers.action.update_forwarding` | 24 / 24 |
| `virtual_numbers.access.VIRTUAL_NUMBER.action.assign_number` | **0 / 24** |
| *control* `virtual_numbers.action.assign_number` | 24 / 24 |
| `phone_system_action.access.QUEUE.action.edit` | **0 / 24** |
| *control* `phone_system_action.action.edit` | 24 / 24 |
| `phone_system_action.access.DEPARTMENT.action.edit` | **0 / 24** |
| `account_setting.access.USER.action.edit` | 21 / 24 |
| `account_setting.access.SITE.action.edit` | 21 / 24 |

`phone_system_action.access.QUEUE` **is** in every tree — as a **boolean**,
meaning "this plan has queues". Walking through a boolean is what returns
nothing, which is why the dead shape looks plausible.

**C12 uses the shapes that resolve** (`src/constants/c12Permissions.ts`).

**The live guards are reported, not changed.** `didRoute.ts` and the
commented-out block in `callQueueRoute.ts` belong to other lanes, and in
`enforce` mode a key change starts refusing people who pass today. Somebody
should decide that on purpose.

**The gap C12 does not close:** 3 of the 24 trees store `account_setting`
**without** the `access` wrapper — `account_setting.USER.action.edit`. C12
matches the majority shape, which every existing user call site uses, rather
than inventing a third. On those three roles the people and office keys resolve
nowhere and behave exactly as the number keys do today. Repairing those rows is
a data change on 181 and is not this lane's to make.

---

## 4 · What was built, per item

| # | Item | State |
|---|---|---|
| 1 | Extensions: next-free, validation, one namespace, transactional allocation, reserved codes, office ranges, overlap refusal, MongoDB queues included | **built** |
| 2 | Manager: `PUT /api/user/:uuid/manager`, cycles of any length, office scope, Unassigned bucket, reports never deleted | **built** (server); the **picker** is not — see below |
| 3 | Caller-ID name: company column + per-number override, storage corrected to match the switch | **built** |
| 4 | Default office: successor named in the same transaction; first office becomes default | **built** |
| 5 | Licence on join: exact message, seat per person, freed on last membership | **built, in the proxy** — see below |
| 6 | Rooms as members: departments | **built**. Contact centres | **DEFERRED, with evidence** |
| 7 | Guards, scope, audit | **built** |

### 5 · Why the licence gate is in the proxy and not in campaign-api

campaign-api writes the roster and **has no SQL client at all.** Its
`package.json` carries mongoose, redis, nats and bullmq, and no
mysql / sequelize / knex. Its own live bundle comments say it reads tenant
MySQL *"through tenant-api over localhost because campaign-api has no MySQL
client"*. `companies.licenses` exists there as a mongoose field and is read
nowhere.

*Control for that zero:* the same grep over the same tree returns 278 hits for
`company_uuid`.

There is also **no "add one agent" endpoint** — `queue/upsert` replaces the
whole roster — so the question is never "may this one person join" but "may
this roster stand", which `planBulkJoin` answers.

So the gate is in default-api's `CallQueueControllerNew`, before the forward.
A refusal means campaign-api is never called, so **nothing partial is
written**. That is the atomicity available. **It is not a database
constraint**, and anything calling campaign-api directly still gets past it.

Separately, and not this lane's to fix: campaign-api's roster write is **not
transactional** — it `deleteMany`s every Tier and Agent row and re-inserts
them with no session, so a failure in between leaves a queue with a saved
roster and nobody to ring.

### 6 · Why rooms in a contact centre is deferred

Measured in campaign-api, repo and live bundle:

* `queue/upsert` validates its body with Joi **before** the handler. `userSchema`
  makes `extension`, `name`, **`email` (a real e-mail)**, `role` **and
  `user_uuid`** all `required()`, and the roster is `.unique('user_uuid')`. A
  room has no user, no mailbox and no e-mail: every such entry is refused 422
  before anything of ours runs.
* `setMemberState` finds a seat by `user_detail.user_uuid`, so such a member
  could never afterwards be suspended or removed.
* `carryMarkers` keys on `user_uuid ?? value` and **skips** an entry whose key
  is empty, so it would lose its markers on every re-save.

**The ring itself would work.** The Tier and Agent rows campaign-api derives
key on `member.extension` alone, `user_detail` is `Mixed`, and `DialerEngine`
already tolerates a null `user_uuid`. So this is a front-gate and bookkeeping
problem, not a model problem — four changes in a service this lane does not
own, on the path that rings every contact-centre call.

### 2 · What is missing on the manager screen

The endpoint is built and tested. The **picker** is not: it needs the company's
people list on the person form, and that form does not load one. Wiring a
select to a list it has not got is how a control offers somebody the server
will refuse. The field stays read-only and its note says exactly that. The next
builder has one job, behind `probeC12()` from `src/lib/c12-api.ts`, exactly as
`company-caller-id-name.tsx` now does it.

---

## 5 · The screens

`src/lib/c12-api.ts` probes the server once per page load. A 404 or 501 is "not
deployed"; **a 401 or 403 is "present"** — the caller is signed in and the route
plainly exists, this role just may not read it, so the ordinary permission
refusal is the truthful thing to show. A network failure reads as absent, on
purpose: a screen that understates itself is one somebody reloads.

`Company › Caller ID name` now saves through the endpoint when it is there and
through the old section when it is not. **Neither honesty label came off in the
same change as the fix.** The amber note narrows — from "this is a decision on
file" to "saved where a call would read it, and the last piece is not
installed" — because the switch package has still never been installed. The
carrier/CNAM caveat beneath it does not come off at all, ever.

---

## 6 · Tests

All three are in `npm run test:core`.

| File | What it drives |
|---|---|
| `tests/twin-drift.test.cjs` | the six decision modules exist in both repos; fails on the first byte of drift, and a mutant proves the comparison can fail |
| `tests/permission-keys.test.cjs` | C12's keys against `fixtures/role-feature-shapes.json`, the shapes of the 24 real trees from 181; 16 checks, every zero paired with a control, two mutants |
| `tests/drive-c12-services.test.cjs` | the three C12 services **compiled from their real TypeScript** by esbuild with fake models; 33 checks |

`drive-c12-services` is the one that matters. Every DENIED case has an ALLOWED
case of the same shape beside it through the same function, a refusal must
leave the write log **empty**, and the suite ends with a **mutant**: the licence
gate rebuilt against a decision module whose ceiling check has been removed,
which must let through the roster the real one refuses. If the mutant refused
too, the harness could not see the gate and nothing above it would be proof.

Exit codes are three-valued: `0` passed, `1` failed, `2` **could not run** —
never read a 2 as a pass.

```
c12 twin drift: 7 passed, 0 failed
c12 permission keys (against 24 real trees from 181): 16 passed, 0 failed
c12 services (real code): 33 passed, 0 failed, 33 checks
```

---

## 7 · There is NO dist patcher in this package, and that is deliberate

Earlier lanes shipped a Python patcher for the hand-patched live `dist` tree.
This one does not, because it cannot be written honestly yet.

**The default-api repository at this base does not compile.** `npx tsc --noEmit`
in the worktree returns **46 errors**, and they are almost all `TS2307` for
modules the *running* service depends on and the *repository* has not got:

```
src/middlewares/AuditTrail.ts       @/services/AuditLogService
src/middlewares/PermissionGuard.ts  @/services/PermissionTreeService
src/middlewares/PermissionGuard.ts  @/services/AdminScopeService
src/middlewares/PermissionGuard.ts  @/helpers/permissionTree
src/models/User.ts                  @/services/PersonRemovalHooks
src/routers/rolesRoute.ts           @/middlewares/RoleGuard
src/routers/sipDeviceRoute.ts       @/middlewares/RoleGuard
src/routers/callQueueRoute.ts       @/middlewares/WorkdayPermissionGuard
src/routers/didRoute.ts             ../middlewares/SignupTokenAuth
src/routers/contactRoute.ts         @/lib/blockReach
src/controllers/SipDeviceController.ts  ../lib/companySection
```

These are pre-existing and are not this lane's. They were committed on
`security/c1-c2-c3-role-scope-20260921` as *"Rescue: the guard code production
depends on, committed by file name"* — so the files exist, on another branch,
and this base predates it.

**Of the 46, none are in C12 files** except `c12Route.ts`'s `RoleGuard` import,
which is the same missing module three production routers already import. The
count was 48 before one genuine error of this lane's was fixed
(`IUser` had no `manager_uuid`, so `releaseReports`' `WHERE` did not typecheck).

So there is no compiled output to patch *with*. The alternative — hand-writing
compiled JavaScript for six new modules, four services, a controller, a router
and edits to nine existing files, none of it produced by a compiler and none of
it runnable here — is exactly the kind of change that should never be written
blind and shipped as if it had been verified.

**What a deployer does instead**, and what the live md5s to write a patcher
against are (read from `/var/www/prod/default-api/dist` on 181, 21 Sep 2026):

| File | md5 | C12 anchor, occurrences |
|---|---|---|
| `app.js` | `7d4da60a1866599cf12648bddf215aa6` | mount, beside `/api/site` |
| `controllers/CallQueue/CallQueueControllerNew.js` | `b167051111bf02d3da9a78328516b755` | `queue/upsert` × 1 |
| `controllers/Tenant/TenantDepartmentController.js` | `6e7c1a4bcca0d04609f722c5f2619c53` | `department/upsert` × 1 |
| `routers/userRoute.js` | `ac41dd7ede656e708d5925be91fea952` | the manager verb |
| `middlewares/AuditTrail.js` | `3fec0fc696f721ec319a2ce3bcb9ed72` | `C12_RULES` |

Both anchor counts are exactly 1, which is what a patcher requires.

**The route that does not need a patcher at all:** restore the eleven rescued
modules onto this branch (they are on
`security/c1-c2-c3-role-scope-20260921`), build normally, and deploy the build.
That is the smaller and safer piece of work, and it fixes a problem larger than
C12 — the repository currently cannot reproduce what is running.

---

## 8 · Deploy order

**Nothing below has been done. Deploy is not approved.**

1. **Reports first, and read them.** `node scripts/c12-extension-collisions.js`
   and `node scripts/c12-default-office-report.js`. Neither writes; neither
   takes a `--fix`. Deciding which of two people keeps 2001 is the business's
   decision.
2. **The C12 migrations** (`c12-structure-setups` package, unchanged except the
   extension index). Without them every column here is missing and every read
   returns nothing — which is safe and completely inert.
3. **This package's source**, as a repo commit, then a build. There is no dist
   patcher - see section 7 for why, and for what to do instead.
4. **Restart default-api.** *A patch on disk is not a patch in the running
   process:* compare the file's mtime to the process start time, and the
   process must be newer.
5. **The two switch packages** (`fs-xml-api/c12-caller-id-name`,
   `fs-xml-api/c12-room-operators`) and an `fs-xml-api` restart — separately,
   and only when somebody wants the name to reach a call.

Order 2 before 3: the service reads columns that do not exist yet otherwise.
Order 3 before 5: the switch reads columns nothing writes otherwise.

### Rollback

Every dist patcher ships `--rollback`, verifies the backup's md5, and refuses a
file it did not write. The migrations are reversible (`down` returns the shape
to what it was, proved in the rehearsal), but **rolling back the migration
after people have been given extensions through it loses those extensions** —
roll the service back first and leave the columns.

---

## 9 · The live pairs an auditor should run after deploy

Each one names its control. **A refusal on its own proves nothing.**

1. **Extensions.** Give somebody an extension another person already holds.
   The refusal must **name the holder**.
   *Control:* the number one higher, which is free, must save.
   *Second control:* the same taken number in a **different** company must save.
2. **The namespace.** Give somebody the extension of a **contact centre**
   (MongoDB) and of a **department** (the tenant database). Both must be
   refused by name.
   *Control:* a number held by nothing must save. If only the person check
   fires, the cross-database reads are silently failing and the allocator is
   guessing.
3. **Reserved.** `911` must be refused, and so must `9110`.
   *Control:* `9210` must save.
4. **The manager.** Build A → B → C, then make C the manager of A. Refused,
   naming the loop.
   *Control:* the same chain the other way round must save.
   *Second control:* re-read the person; `manager_uuid` must have changed and
   **nothing else on the record may have** — that is the whole reason this is
   not on `/api/user/update`.
5. **Reports are not deleted.** Suspend a manager with two reports. Both people
   must still exist, with `manager_uuid` now null.
6. **Licences.** With five licences and five people seated, save a queue with a
   sixth. The message must be exactly
   `No contact-centre licences left — 5 of 5 in use.`
   *Control:* buy a sixth licence and save the identical roster.
   *Second control:* put the same five people in a **second** queue — that must
   be free, because a seat follows the person.
7. **Rooms.** Give a room phone the supervisor role in a department. Refused.
   *Control:* a person given the same role in the same department must save.
   *Second control:* the same room with **no** role must save.
8. **The default office.** Delete the default without naming a successor.
   Refused. Delete it naming one: the successor must be the default
   **in the same reading**, with no moment in between where the company has
   none.
9. **The caller-ID name.** Set it, place an outbound call from a person at a
   location with **no** caller-ID rule, and read
   `effective_caller_id_name` **on the channel**, not on the receiving handset.
   *Control:* give the number its own name; `mcm_caller_id_name_source` must
   read `number` rather than `company`.
   *Second control:* set a location to `CUSTOM`; the location's name wins and
   this package adds nothing.
   **Reading it on the receiving handset proves nothing either way** — that is
   the carrier's decision, and in the US and Canada the name is not carried
   with the call at all.
10. **The guards.** With `PERMISSION_ENFORCE=report`, do each of the above as a
    role that should not be allowed and read the
    `permissionGuard: report mode, would have refused` line.
    *Control:* the same action as the account owner must produce no such line.
    Check the three roles whose tree stores `account_setting` without the
    `access` wrapper — for them **no line will appear**, and that is the
    uncovered gap named in §3, not a pass.
