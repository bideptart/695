# C12 — the structure setups, and how they are installed

**Status: TESTED. Not CONFIRMED, not MERGED, not DEPLOYED.** Nothing here has
been installed, run or restarted on 181 or on any other host. No migration has
touched a real database. Every measurement below was read from
**104.194.8.181**, live, read-only, on 21 September 2026.

Two lanes built this. The first delivered the decisions, the schema, two switch
packages and the API. This one makes it **installable**: the compiled files, an
installer that does every step, and the screens.

---

## 1 · There IS a dist patcher now, and why the earlier reasoning stopped short

The previous package said a dist patcher could not be written, because
`npx tsc --noEmit` in the default-api worktree returns **46 errors** — almost
all `TS2307` for eleven modules the *running* service has and the *repository*
has not got (`AuditLogService`, `PermissionTreeService`, `RoleGuard`,
`AdminScopeService`, `PersonRemovalHooks`, …). That count is real, it is
pre-existing, and it is not this lane's.

It is also not an obstacle. **`tsc -b` fails because it type-checks the whole
programme.** C12's own files are not what is broken — they merely *import* the
missing modules, the same way three production routers already do. Compiling a
file is not type-checking a programme.

So `build-install.cjs` transpiles each C12 file **on its own** with esbuild —
already a devDependency, and already what `drive-c12-services.test.cjs` uses to
compile the same services — erases the types, emits CommonJS, and rewrites the
`@/…` specifiers to relative paths exactly as `tsc-alias` does in the real
build. node then resolves those requires at run time against the live tree,
**where all eleven of those modules exist**.

That on its own would be a guess. What makes it evidence is
`tests/install-resolves.test.cjs`: it builds a tree out of the **real live
bytes**, drops the install files in, loads every one with **nothing stubbed**,
and checks every `require()` and every symbol taken through it against what
that live module really exports.

**It found one.** `routers/c12Route.ts` still imported `C12_RULES` from
`@/middlewares/AuditTrail`, which the live file does not export. That would
have thrown on the first request after a restart. It is fixed, and the check
that caught it runs in `npm run test:core`.

---

## 2 · What the installer touches, and what it leaves alone

`install_c12.py` copies **20 new files** and makes **five anchored edits**.

| File | The edit | Live md5 (pinned) |
|---|---|---|
| `app.js` | `require("./lib/c12/mount").mountC12(app);` beside `/api/site` | `7d4da60a1866599cf12648bddf215aa6` (21 Sep) **and** `b12a943227b451759deba7981ca3eee5` (22 Sep 07:58, after the 07:25 `ai2` CORS edit) |
| `routers/callQueueRoute.js` | the licence gate on `POST /save` | `e409dee03a3ed6bf5bbe3fd772c090f4` |
| `routers/TenantRouter/tenantDepartment.js` | the room gate on `POST /department/upsert/:uuid?` | `81c9edd3df649c1a48c857757d2348d4` |
| `services/DeletedUserService.js` | **two** changes: decide at the top (read-only), write inside the transaction | `5aa482d1d0080c5485ca901a376c6af1` |
| `controllers/UserController.js` | the restore route passes the opt-in, and the refusal's data | `b346ec0601c72e79bf94fdd17a98aa4d` |

The last two are §3.1 — the 72-hour restore, which this migration can otherwise
break. They are still **anchored, md5-pinned, marker-guarded and reversible**;
neither rewrites a controller, both insert terms into existing calls.
`DeletedUserService.js` takes **two** anchored operations rather than one,
because deciding and writing have to happen at different points in that method;
they are one entry in `EDITS` with an `ops` list, so the file is still read once
and written once, and its md5 is still pinned once.

The first package would have edited two whole **controllers**. The gates moved
into `middlewares/C12MembershipGuards.ts` and the rules into
`lib/c12/auditRules.ts`, so the package **adds modules** instead of rewriting
somebody else's compiled output. `middlewares/AuditTrail.js` and
`routers/userRoute.js` are not touched at all.

**The manager verb keeps its URL with no edit.** `PUT /api/user/:uuid/manager`
reaches `c12UserRoute` by falling through `userRoute`, which has no top-level
`/:param` route — checked against the live bytes, with a control that the same
reader does find `GET /me` among userRoute's registrations.

Every anchor is required to appear **exactly once inside a block**, with block
comments blanked first. That matters: `callQueueRoute.js` carries a whole
commented-out copy of its own routes, including a **second `/save`**, and a
naive count sees two. The test proves both readings.

### The modes

```
python3 install_c12.py --target /var/www/prod/default-api/dist            # dry run
python3 install_c12.py --target /var/www/prod/default-api/dist --apply
python3 install_c12.py --target /var/www/prod/default-api/dist --rollback
```

* **Dry run is the default** and writes nothing under the target. Proved by
  md5-ing every file in the tree before and after and requiring not one byte to
  differ.
* **`--apply`** takes its backup in the **same step**, `node --check`s every
  file it writes, and if anything fails to parse it **takes back everything
  this run wrote** rather than leaving a half-installed tree. (That path is not
  theoretical: the check caught a malformed insert during this work.)
* **Idempotent.** A second `--apply` writes nothing at all — not even a new
  timestamp in the state file, because rewriting it would lose the record of
  which files this package really added.
* **`--rollback` is two-phase.** Phase one verifies that each edited file is
  still byte-for-byte what the script left, each backup is byte-for-byte what
  was there before, and each installed file is still its manifest md5. Only if
  all of that holds does phase two write. It removes **only** the files the
  manifest says were installed — a file somebody else put at the same path is
  kept, and that is tested.
* **It refuses a foreign tree**, a changed byte in a pinned file (exit 3), and
  a rollback into a tree that is not what it left (exit 4).

Exit codes: `0` did what was asked · `2` could not run · `3` refused the
install · `4` refused the rollback.

---

## 3 · A defect in the migration that would have failed on 181

`migrations/20260921100000-c12-extension-pool.js` added a plain
`UNIQUE (company_uuid, extension)` on `users`. **It would have failed**, with
`ER_DUP_ENTRY`, on the first attempt.

| Measured on 181 | |
|---|---|
| `users` rows | 4190 |
| of which soft-deleted (`deleted_at IS NOT NULL`) | 4041 |
| of which live | 149 |
| duplicate `(company_uuid, extension)` groups among **live** rows | **0** |
| duplicate groups over **all** rows, which is what an index sees | **1815** |

The earlier "0 duplicates" was true, and it was measured with
`deleted_at IS NULL` in the `WHERE`. **A MySQL unique index has no such
`WHERE`.** It covers every row, and extensions are recycled the moment somebody
leaves — company `828a44f5…` has extension `1348` on three rows, all
soft-deleted.

*Control for the 1815, same query shape:* restricted to live rows it returns 0,
and 149 groups exist in total. So the query does find groups when there are any.
(4189 / 148 were the first reading; one person was added between it and the
re-read. The load-bearing numbers, 0 and 1815, are the same both times.)

**The fix** is a virtual generated column, `c12_extension_guard`, which is
`"<company>:<extension>"` for a live row with an extension and `NULL`
otherwise, with a unique index over it. NULLs never collide. `users.extension`
is `varchar(6) NOT NULL` live, so "no extension" is `''`, not `NULL`, and the
expression excludes `''` — otherwise a plain index would collide every person
who has none against every other.

The rehearsal carries 181's data shape and a **mutant** that attempts the
**old** index first and requires it to fail. If the fixture ever stops
resembling 181, the suite says so instead of passing vacuously. It needs a
MySQL, so it is not in `npm run test:core`; `tests/c12-migration-index-test.cjs`
is, and it does the same measurement with MySQL's index semantics modelled in
JavaScript — a model, and it says so — plus the assertion that **exactly one
package in the tree defines each C12 migration**. Two packages once shipped two
different versions of this file and the deploy order named the broken one.

### 3.1 · The same index can refuse a person's RESTORE

The guard column is `NULL` while a row is soft-deleted, so it cannot see a
clash until the moment of the restore. Give a removed person's extension to
somebody else inside the 72-hour window and `row.restore()` comes back as a raw
`ER_DUP_ENTRY`, which `DeletedUserService` hands to the admin as a **500 with a
driver string in it**. Reproduced on 215, `mysql:8.4.11`:

```
index built over a soft-deleted duplicate        ok
UPDATE users SET deleted_at = NULL WHERE uuid='gone'
  -> ERROR 1062 (23000): Duplicate entry 'c1:2001' for key
     'users_company_extension_unique'
CONTROL: move them to 2000 first, then the same UPDATE  -> both rows live
```

**4041 of 181's 4190 rows are soft-deleted**, so this is not a rare corner.

`services/C12RestoreService.js` runs before the write and refuses cleanly:

| | |
|---|---|
| code | `EXTENSION_TAKEN_SINCE_REMOVAL` (409, in `C12_CONFLICT_CODES`) |
| message | names **who holds the number now** and offers the next free one |
| `data.next_free_extension` | the number to offer, or `null` |
| `data.retry` | `{ use_next_free_extension: true }` — what to send back to take the offer |
| taking the offer | moves the soft-deleted row to the next free extension, in the same transaction as the un-delete |
| nothing free to offer | `NO_FREE_EXTENSION` (409), `retry` is `null` |

**A refused restore changes nothing, and that is the shape of the code rather
than a promise about it.** The service is deliberately two functions:

| | |
|---|---|
| `planRestore` | **read-only.** It decides and writes nothing — not on the refusal path and not on the accepted one. It runs at the very top of `DeletedUserService.restore`, where it *cannot* write |
| `applyMove` | the single `UPDATE`, taking the **caller's transaction**. It is called inside the same transaction as `row.restore()`, after the 404, the 410 and the licence check have each had their chance to refuse |

So every refusable check runs before the move, and a failure after it — the
unique index, a licence row, the un-delete itself — rolls the move back with
the un-delete. The first version of this did the move inside the guard, before
the licence check, and a restore then refused for want of a licence left the
removed person sitting on the new number. That was a refused action that changed
something, and it is gone.

The admin sees the new number in the restore's own response: `result.user` is
re-read after the commit and carries `extension`.

Ten pairs in `drive-c12-services.test.cjs` drive the real compiled service, each
with a control: a free extension is allowed, another company's holder does not
block, a person who was never removed is not this guard's business, and the
opt-in is only an opt-in in the shapes a form really sends. Three of them are
the all-or-nothing pair — **no licence free + offer taken → nothing is written
and the stored row is byte-identical to before**; *control*, with a licence
free the move writes exactly once inside the transaction; and a failure after
the move leaves no write behind. All three **fail** against a build whose
`planRestore` does the move itself, which is how the old behaviour behaved.

`install-patcher.test.cjs` is the other half of that proof: against the **real
live bytes** it asserts the inserted `applyMove` sits after the live handler's
own `No free licence:` return, inside the transaction, and before
`row.restore()`.

---

## 4 · The caller-ID name was being saved where no call would find it

The first C12 screens saved the company caller-ID name into a `company_settings`
section, in the company's own **tenant** database. The switch reads somewhere
else — `backend-patches/fs-xml-api/c12-caller-id-name/c12_caller_id_name.py`:

```python
"SELECT caller_id_name FROM companies WHERE uuid = %s LIMIT 1"
"SELECT caller_id_name FROM did_numbers WHERE company_uuid = %s AND did_number IN (%s, %s) AND deleted_at IS NULL LIMIT 1"
```

Both are the **central** database, and both are columns
`20260921100100-c12-manager-and-caller-id-name.js` adds. `C12CompanyService`
writes what the switch reads, and reads the old tenant section **once**, as a
fallback, so a name an admin already typed is not silently lost. It never
writes back there.

`install-http.test.cjs` asserts the column name **against the switch package's
own SQL**, so the two cannot drift apart without a test failing.

---

## 5 · Thirteen guards on shapes no permission tree contains

A permission key is a dot-path into `role_features.permission.plan_features`.
It only guards anything if that path is in the tree a real role carries. A key
that resolves nowhere is **not** "closed by default": the tree service cannot
find it, and `PERMISSION_ENFORCE` decides what happens next — which is `report`
on 181, so the guard logs and lets the request through, for every role, forever.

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

**C12 uses the shapes that resolve** (`src/constants/c12Permissions.ts`). The
live guards are **reported, not changed**: `didRoute.ts` and the commented-out
block in `callQueueRoute.ts` belong to other lanes, and in `enforce` mode a key
change starts refusing people who pass today. Somebody should decide that on
purpose.

**The gap C12 does not close:** 3 of the 24 trees store `account_setting`
**without** the `access` wrapper. C12 matches the majority shape, which every
existing user call site uses, rather than inventing a third. On those three
roles the people and office keys resolve nowhere and behave exactly as the
number keys do today. Repairing those rows is a data change on 181.

**No constants file in the live tree throws on an unknown key**, so C12's keys
need no registration anywhere. That zero has a control:
`constants/workdayPermissions.js` does keep a closed key list, and it answers
`false` rather than throwing — asserted in `install-resolves.test.cjs`.

---

## 6 · What was built, per item

| # | Item | Server | Screen |
|---|---|---|---|
| 1 | Extensions: next-free, validation, one namespace, transactional allocation, reserved codes, office ranges, overlap refusal | built | built |
| 2 | Manager: `PUT /api/user/:uuid/manager`, cycles of any length, office scope, Unassigned bucket, reports never deleted | built | built — picker, grouping |
| 3 | Caller-ID name: company column + per-number override | built | built — both |
| 4 | Default office: successor named in the same transaction | built | built |
| 5 | Licence on join: exact message, seat per person | built, in the proxy | built |
| 6 | Rooms as members: departments | built | built |
| 6b | Rooms as members: contact centres | **DEFERRED, with evidence** — §9 | |
| 7 | Guards, scope, audit | built | n/a |

Refusals now carry **409** where the world is in the way (`IN_USE`, `CYCLE`,
`NO_SUCCESSOR`, `LAST_OFFICE`, `IS_DEFAULT`, `ALREADY_DEFAULT`, `OVERLAP`,
`NO_LICENCES`) and **422** where the value is. `BaseController.sendError` sent
422 for everything, and a screen cannot tell "retype it" from "somebody else
has it" out of one code.

---

## 7 · The screens

`src/lib/c12-api.ts` probes the server once per page load. A 404 or 501 is "not
deployed"; **a 401 or 403 is "present"** — the caller is signed in and the route
plainly exists, this role just may not read it, so the ordinary permission
refusal is the truthful thing to show. A network failure reads as absent, on
purpose: a screen that understates itself is one somebody reloads.

All six screens are behind that probe. **Absent → today's honest read-only
label. Present → it saves for real.** Both states are tested.

**A second bug this lane found.** The shipped `readCompanyCallerIdName` and
`readNextFreeExtension` unwrapped the answer **one level too few**.
`BaseController.sendSuccess` answers `{ success, data: { message, result } }` —
the payload is two levels down — so every field came back `undefined` with no
error raised anywhere, and the company caller-ID screen would have shown an
empty field however many times the name had been saved. `c12Payload()` now does
the unwrap in one place, held to the real shape by `tests/c12-api-test.cjs`.

**No honesty label came off in the same change as its fix.** The caller-ID
carrier/CNAM caveat does not come off at all, ever: whether the person being
called sees the name is their phone company's decision, and in the US and
Canada the name is not carried with the call at all.

---

## 8 · Tests

All in `npm run test:core`.

| File | What it drives | Checks |
|---|---|---|
| `tests/twin-drift.test.cjs` | the six decision modules exist in both repos; a mutant proves the comparison can fail | 7 |
| `tests/permission-keys.test.cjs` | C12's keys against the shapes of the 24 real trees from 181 | 16 |
| `tests/drive-c12-services.test.cjs` | the C12 services compiled from their real TypeScript, with fake models; includes the all-or-nothing restore pairs of §3.1 | 42 |
| `tests/install-resolves.test.cjs` | every installed file loaded inside a replica of 181's live dist, **nothing stubbed**; every require path and every symbol; two mutants | 54 |
| `tests/install-patcher.test.cjs` | `install_c12.py` through every mode against a throwaway copy of that tree | 21 |
| `../../../tests/c12-migration-index-test.cjs` | one copy of each migration, and the index rehearsed over 181's data shape with the old one as the mutant | 17 |
| `tests/install-http.test.cjs` | the installed routes over a real socket through the real `RoleGuard`, `PermissionGuard`, `AdminScopeService` and `AuditTrail`; the ten pairs; a mutant | 14 |
| `../../../tests/c12-api-test.cjs` | the probe's status map and the envelope the screens read | 19 |
| `../../fs-xml-api/c12-*/tests/*.py` | the two switch packages, as the switch imports them | |

`live-bytes/` holds the 156 live files those tests run against, with their
`MD5SUMS`, read from `/var/www/prod/default-api/dist` on 104.194.8.181
read-only. `collect-live-bytes.cjs` rebuilds them from a fresh read, so an
auditor never has to trust the tarball — **and if the md5s differ, the live
tree has moved and the package must be re-measured before it is installed.**

Exit codes are three-valued: `0` passed, `1` failed, `2` **could not run** —
never read a 2 as a pass.

### They run on any machine now — `MCM_API_SRC` is an override, not a crutch

`twin-drift`, `drive-c12-services` and `build-install.cjs` all need default-api's
C12 TypeScript. They used to look for it at a session scratchpad path on one
developer's machine; anywhere else they exited **2** and 40 of the assertions
counted as evidence above could not be reproduced. An exit 2 fails the gate
rather than passing it, so nothing was ever laundered — but a test nobody else
can run is not a test anybody else can believe.

`api-source.cjs` now extracts that source from **this package's own patch**,
with `git apply` restricted to the paths the series creates, into a temp
directory cached by the patch's md5. No default-api checkout is needed.

```
MCM_API_SRC=/path/to/default-api npm run test:core   # compare against a real worktree instead
```

When `MCM_API_SRC` is set and does not carry `src/lib/c12/refusalStatus.ts`,
that is an **error**, not a fallback to something else. A silent fallback is the
defect this replaced.

### The bundle

```
git -C <a default-api checkout> fetch \
    backend-patches/default-api/c12-service-half/c12-service-half.bundle \
    c12/audit-fixes-20260921
```

Cut from `default-api` at `97553ab`. The three migrations and the two reports
are in here and **nowhere else in the tree** — `c12-structure-setups` used to
ship a second, different copy, and `tests/c12-migration-index-test.cjs` now
refuses that.

---

## 9 · Deferred, with the evidence, unchanged

### Rooms in a contact centre

A room phone cannot be a contact-centre member today, and this lane is not
making it one. Measured in campaign-api, repo and live bundle on 181:

* `queue/upsert` validates its body with Joi **before** the handler runs.
  `userSchema` makes `extension`, `name`, **`email` (a real e-mail)**, `role`
  **and `user_uuid`** all `required()`, and the roster is `.unique('user_uuid')`.
  A room has no user, no mailbox and no e-mail: every such entry is refused
  **422 before anything of ours is consulted**.
* `setMemberState` finds a seat by `user_detail.user_uuid`, so such a member
  could never afterwards be suspended or removed.
* `carryMarkers` keys on `user_uuid ?? value` and **skips** an entry whose key
  is empty, so it would lose its markers on every re-save.

**The ring itself would work.** The Tier and Agent rows campaign-api derives
key on `member.extension` alone, `user_detail` is `Mixed`, and `DialerEngine`
already tolerates a null `user_uuid`. So this is a front-gate and bookkeeping
problem, not a model problem — four changes in a service this lane does not
own, on the path that rings every contact-centre call.

The department member picker says so on screen. Rooms are **not** offered on
the contact-centre picker.

### The atomicity of the licence gate

campaign-api writes the roster and **has no SQL client at all**: mongoose,
redis, nats and bullmq, and no mysql / sequelize / knex. Its own live bundle
comments say it reads tenant MySQL *"through tenant-api over localhost because
campaign-api has no MySQL client"*. `companies.licenses` exists there as a
mongoose field and is read nowhere. *Control for that zero:* the same grep over
the same tree returns 278 hits for `company_uuid`.

There is also **no "add one agent" endpoint** — `queue/upsert` replaces the
whole roster — so the question is never "may this one person join" but "may
this roster stand", which `planBulkJoin` answers.

So the gate sits in default-api's proxy, **before the forward**. A refusal
means campaign-api is never called, so **nothing partial is written**. That is
the atomicity available. **It is not a database constraint**, and anything
calling campaign-api directly still gets past it. `install-http.test.cjs`
asserts the forward stub was **not called** on a refusal, and a mutant with the
gate removed must let the same roster through.

Separately, and not this lane's to fix: campaign-api's roster write is **not
transactional** — it `deleteMany`s every Tier and Agent row and re-inserts them
with no session, so a failure in between leaves a queue with a saved roster and
nobody to ring.

---

## 10 · THE DEPLOY ORDER, for all the C12 packages

**Nothing below has been done. Deploy is not approved.** Every step is on
104.194.8.181 unless it says otherwise.

| # | Step | Why here |
|---|---|---|
| 1 | **The two reports, and read them.** `node scripts/c12-extension-collisions.js` and `node scripts/c12-default-office-report.js` — they are checked in under `backend-patches/default-api/c12-service-half/scripts/` (**copy all four files in that directory**), with their md5s in `MANIFEST.md5`, and **§10.1 below says how to run them**. Both answer in **seconds**; neither can hang. `c12-extension-collisions.js` **exits 1** when the migration would fail, and prints three duplicate counts: live holders, the rows the index covers (must be 0), and all rows including soft-deleted (1815 on 181 — expected, and the reason the index is on a generated column). Neither writes; neither takes a `--fix`. | Both migrations add a unique index and **will fail** on data that already breaks the rule. Deciding which of two people keeps 2001 changes whose phone rings, and that is the business's decision, not a script's. `c12-extension-collisions.js` says in its own output that **contact-centre queues are not in the report** — they are in MongoDB. A zero from it is a zero for people, room phones and departments only. |
| 2 | **The three migrations**, checked in under `migrations/` in this package — it is the only one that carries them, and until 22 September it carried them only inside the bundle. **§10.2 below gives the exact invocation, and the pending-list check that has to come first.** | Without them every column here is missing and every read returns nothing — which is safe and completely inert. |
| 3 | **`install_c12.py --target /var/www/prod/default-api/dist`** (dry run). Read it. Then `--apply`. | The columns must exist first: the service reads them. The dry run is not optional politeness — it is the step that tells you whether the live tree still matches the pinned md5s. |
| 4 | **Restart default-api.** Then check the process start time is **newer** than the mtime of `dist/app.js`. | *A patch on disk is not a patch in the running process.* |
| 5 | **Deploy this app's build** (the frontend). | Until then the screens keep their read-only labels, which is honest and harmless. |
| 6 | **The two switch packages** — `backend-patches/fs-xml-api/c12-caller-id-name` and `c12-room-operators` — and an `fs-xml-api` restart. Separately, and only when somebody wants the name to reach a call. | The switch reads columns nothing writes until step 3. |

Order 2 before 3, 3 before 6. Step 5 may happen any time after 3.

### 10.1 · The runtime the two reports need, and the exact invocation

Both reports are plain CommonJS and `require("mysql2/promise")`. They are **not
self-contained**: they need that module and they need the database credentials
in the environment. They read `DB_HOST` (default `127.0.0.1`), `DB_PORT`
(default `3306`), `DB_USER`, `DB_PASSWORD` and `DB_NAME` (default
`mycountrymobile_db`). Neither writes, neither takes a `--fix`.

**Copy the WHOLE `scripts/` directory, all four files.** `report-runtime.js`
holds the timeouts and the exit discipline both reports use, and
`scripts/package.json` marks the directory CommonJS — without it node decides
from the nearest `package.json` going up and the report dies on `require`
before it opens a connection. All four md5s are in `MANIFEST.md5`.

Point Node at the service's modules and run the files where they are staged:

```
cd /var/www/prod/default-api
set -a; . ./.env; set +a          # never `echo` these, and never `cat` the file
NODE_PATH=/var/www/prod/default-api/node_modules \
  node /root/mcm-patches/c12/scripts/c12-extension-collisions.js
NODE_PATH=/var/www/prod/default-api/node_modules \
  node /root/mcm-patches/c12/scripts/c12-default-office-report.js
```

**EXPECTED RUNTIME: seconds.** On 181's data — 72 companies, ~4,100 users —
both answer in under ten seconds. If either is still running after a minute,
something is wrong with the connection, not with the size of the data.
Neither can hang any more: connect, every query and the whole run are on
timers (`C12_CONNECT_TIMEOUT_MS` 10000, `C12_QUERY_TIMEOUT_MS` 30000,
`C12_OVERALL_TIMEOUT_MS` 300000), and on any of them the connection is
destroyed and the process exits non-zero.

**Do not pipe them through `tail`.** They print a failure banner to stdout as
well as stderr precisely so a pipe cannot hide it, but a report is meant to be
read. On 22 September a `| tail -45` swallowed the one line that said the
collisions report had failed, and 43 minutes were spent on what looked like a
slow query and was a dead process holding a socket.

`set -a; . ./.env; set +a` exports the file's variables into this shell only.
Do not print them, do not pass a password on the command line (it lands in
`ps` and in the shell history), and do not leave the copies behind — the two
`rm -f` lines are part of the step, not tidying up afterwards.

### 10.2 · Step 2, the exact invocation — and the runner applies EVERYTHING pending

**Added 22 September 2026, and it is the same class of gap as §10.1.** Step 2
used to say only *"the three migrations, checked in under `migrations/`"*. It
gave no command, so on deploy day the mechanism had to be read off the host
instead of followed, and the step stopped for half an hour on a question the
document should have answered.

**181 uses `sequelize-cli`, and the convention is the directory.** Put the file
in `/var/www/prod/default-api/migrations/` and let the runner apply what is
pending. `mycountrymobile_db.SequelizeMeta` is the ledger.

```
cd /var/www/prod/default-api

# 1 · WHAT IS PENDING, BEFORE YOU RUN ANYTHING. Read this list.
./node_modules/.bin/sequelize db:migrate:status

# 2 · copy the three files in and verify them against the staged tree
#     77ed2c95  20260921100000-c12-extension-pool.js
#     a6623cb9  20260921100100-c12-manager-and-caller-id-name.js
#     73c47fea  20260921100200-c12-default-office-guard.js
md5sum migrations/20260921100*.js

# 3 · run
./node_modules/.bin/sequelize db:migrate
```

Reverse, newest first, one at a time:
`./node_modules/.bin/sequelize db:migrate:undo --name <file>`.

> **RC2's warning stands: never roll the C12 migration back once people have
> been given extensions through it. Roll the service back and leave the
> columns.**

#### THE RUNNER APPLIES EVERYTHING PENDING, NOT JUST YOURS

This is the part that stopped Stage 1, and it is why step 1 above is a step and
not a suggestion. `db:migrate` runs **every** pending migration in filename
order. `db:migrate --to <name>` does **not** narrow it — it still runs
everything that sorts earlier. There is no supported way to apply only your
three.

On 22 September 2026 the pending list on 181 was **five**, not three:

```
20260917123000-create-pbx-identity-receipts.js     <- the identity lane's, not C12's
20260917143000-create-billing-identity-receipts.js <- the identity lane's, not C12's
20260921100000-c12-extension-pool.js
20260921100100-c12-manager-and-caller-id-name.js
20260921100200-c12-default-office-guard.js
```

Both foreign ones sort **before** the C12 three, so they went first. They were
**self-guarding no-ops** — `pbx_identity_receipts` and
`billing_identity_receipts` already existed on 181 with about 147 rows each, and
both files open with
`const tables = await queryInterface.showAllTables(); if (tables.includes("…")) return;`.
They took **0.009s** and **0.005s**, which is the guard firing rather than work
being done. They changed no schema. What they DID change is the ledger:
**`SequelizeMeta` 65 → 70**, two of those five rows belonging to another lane.

So, before running step 3:

- **Read the pending list and account for every entry.** If anything on it is
  not one of your three, you are about to record — and possibly apply —
  somebody else's migration.
- **If a foreign migration is not a no-op, STOP** and let its own lane run it.
  Check by reading the file: a guard is `showAllTables()` plus an early
  `return`; anything that creates, alters or backfills is real work.
- **If it is a no-op, say so in the deploy log with the evidence** — that the
  table already exists, its row count, the guard quoted, and the sub-10ms run
  time — and record that the ledger moved by more rows than you own.

Neither of those is a deployer's call to make silently. It is a scope decision,
and it belongs in writing before the command is typed.

### The collisions report runs BEFORE its own migration, and that is now true

Until 22 September 2026 it did not. Its first query selected
`companies.extension_pool_start` and `extension_pool_end` — **two columns that
`migrations/20260921100000-c12-extension-pool.js` creates**, which is the
migration this report is the gate for. Step 1 could not be done before step 2,
and on 181 it died with `Unknown column 'extension_pool_start'`. Measured
there, with a control: those two columns in `information_schema.columns` = **0**;
the same query's other columns (`uuid`, `name`, `db_name`) = **3**.

All five columns the migration adds — the two on `companies`, and
`extension_prefix` / `extension_range_start` / `extension_range_end` on
`sites` — are now looked up in `information_schema` first and selected only if
present. Absent is reported as **"NO EXTENSION POOL CONFIGURED YET"**, with the
positive control printed beside it, and is the **expected** state at step 1.

What still works with the columns absent: all three duplicate counts (the ones
the migration's index actually cares about) and the reserved codes. What does
not: the office-range overlap check, which needs the three `sites` columns and
is printed as **`NOT RUN`** rather than as a zero — those are different
answers and the report says which one it is giving.

`backend-patches/default-api/c12-service-half/tests/c12-reports-preflight.test.cjs`,
in `npm run test:core`, drives both reports against a real MySQL 8.4 on 181's
pre-migration DDL and again after the migration, and has the failure banner and
the `| tail -1` case as its controls. It SKIPS, loudly, where docker or
`mysql2` is not available.

`c12-extension-collisions.js` **exits 1** when the index cannot be built over
the live rows, and 0 when it can, so it can gate the migration step.
`c12-default-office-report.js` exits 0 unless it threw — it is a report to
read, not a gate. Both also exit 1 on a connection or query error, so a 1 from
either means *stop and read the output*, never *proceed*.

The md5 of each of the seven runnables is in `MANIFEST.md5`, measured from this
package's own git bundle and cross-checked against `c12-service-half.patch`.
`backend-patches/default-api/tests/readme-runnables-exist.test.cjs`, in
`npm run test:core`, re-measures them.

### Rollback, in reverse

| From | Do |
|---|---|
| 6 | The switch packages' own `--rollback`, then restart `fs-xml-api`. |
| 5 | Redeploy the previous frontend build. |
| 4, 3 | `install_c12.py --target … --rollback`, then restart default-api. It verifies before it writes and refuses if the tree is not what it left. |
| 2 | `down` is reversible and proved in the rehearsal — **but rolling the migration back after people have been given extensions through it loses those extensions.** Roll the service back first (step 3) and **leave the columns**. They are inert without the service. |

---

## 11 · The ten live pairs an auditor should run after deploy

Each names its control. **A refusal on its own proves nothing.** Name the host
beside every result.

1. **Extensions.** Give somebody an extension another person already holds. The
   refusal must be **409** and must **name the holder**.
   *Control:* the number one higher, which is free, must save.
   *Second control:* the same taken number in a **different** company must save.
2. **The namespace.** Give somebody the extension of a **contact centre**
   (MongoDB) and of a **department** (the tenant database). Both must be refused
   **by name**.
   *Control:* a number held by nothing must save. If only the person check
   fires, the cross-database reads are silently failing and the allocator is
   guessing.
3. **Reserved.** `911` must be refused, and so must `9110`.
   *Control:* `9210` must save.
4. **The manager.** Build A → B → C, then make C the manager of A. Refused
   **409**, naming the loop.
   *Control:* the same chain the other way round must save.
   *Second control:* re-read the person; `manager_uuid` must have changed and
   **nothing else on the record may have** — that is the whole reason this is
   not on `/api/user/update`.
5. **Reports are not deleted.** Suspend a manager with two reports. Both people
   must still exist, with `manager_uuid` now null.
6. **Licences.** With five licences and five people seated, save a queue with a
   sixth. The message must begin exactly
   `No contact-centre licences left — 5 of 5 in use.`
   *Control:* buy a sixth licence and save the identical roster.
   *Second control:* put the same five people in a **second** queue — that must
   be free, because a seat follows the person.
7. **Rooms.** Give a room phone the supervisor role in a department. Refused
   **422**, naming the room.
   *Control:* a person given the same role in the same department must save.
   *Second control:* the same room with the operator role must save.
8. **The default office.** Delete the default without naming a successor.
   Refused **409**. Delete it naming one: the successor must be the default
   **in the same reading**, with no moment in between where the company has none.
9. **The caller-ID name.** Set it, place an outbound call from a person at a
   location with **no** caller-ID rule, and read `effective_caller_id_name`
   **on the channel**, not on the receiving handset.
   *Control:* give the number its own name; `mcm_caller_id_name_source` must
   read `number` rather than `company`.
   *Second control:* set a location to `CUSTOM`; the location's name wins and
   this package adds nothing.
   **Reading it on the receiving handset proves nothing either way** — that is
   the carrier's decision, and in the US and Canada the name is not carried with
   the call at all.
10. **The guards.** With `PERMISSION_ENFORCE=report`, do each of the above as a
    role that should not be allowed and read the
    `permissionGuard: report mode, would have refused` line.
    *Control:* the same action as the account owner must produce no such line.
    Check the three roles whose tree stores `account_setting` without the
    `access` wrapper — for them **no line will appear**, and that is the
    uncovered gap named in §5, not a pass.

## Running `install-resolves` and `install-http` by hand (22 Sep 2026)

Both suites DECLARE A SKIP inside `npm run test:core`, and a skip is not a pass.
They load default-api's live dist closure, which needs `express`, `sequelize`
and `mongoose`. None of the three is a dependency of this website; vendoring
them would be a bigger lie than the skip; and the gate's own rule — *no test
reads a checkout beside this repository at run time* — means the path cannot be
hard-coded in the test, or even quoted in its skip message. That rule is worth
more than turning one skip green, so the pointer lives here instead.

On server **215**:

```
MCM_API_NODE_MODULES=/home/ucaas/UCAAS/mcm-repos/default-api/node_modules \
  node backend-patches/default-api/c12-service-half/tests/install-resolves.test.cjs
MCM_API_NODE_MODULES=/home/ucaas/UCAAS/mcm-repos/default-api/node_modules \
  node backend-patches/default-api/c12-service-half/tests/install-http.test.cjs
```

Both directories are READ ONLY to these suites — each symlinks `node_modules`
into a scratch replica and never writes to the checkout.

Run on 215 on 22 September 2026, exit codes taken from the command and not
through a pipe:

| suite | exit | result |
|---|---|---|
| `install-resolves` | 0 | 54 passed, 0 failed — 20 install files, 72 require paths, 102 symbols, against 156 live files from 104.194.8.181 |
| `install-http` | 0 | 14 passed, 0 failed — ten allowed/denied pairs plus the mutant that must let the refused roster through |

That is a run, not a claim about the gate. **Inside `npm run test:core` these two
still print `GATE SKIP` and are still NOT RUN.**
