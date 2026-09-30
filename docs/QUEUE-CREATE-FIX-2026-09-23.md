# Nobody could create a call queue — what broke and what fixes it

**Status: DEPLOYED to 104.194.8.181 — part one 11:23 UTC, part two 11:41 UTC.
LIVE VERIFIED: the queue `Inbound - delete test` (extension 6279) was created
through the website at 12:28:04 UTC by an ADMIN account, after both deploys.**
Merged to `main`. Three faults in a row; parts two and three are below.

## What you saw

On **Phone system → Queues → New queue**, saving showed a red message:

> Say which contact centre this is about.

## Why

The "New queue" screen and the "Edit queue" screen send to the same address:
`POST /api/call-queue/save`. The two are told apart by one thing — an edit
sends the queue's id, a creation sends none, because the queue does not exist
yet.

On 22 September a security guard went onto that address on the live server
(104.194.8.181). It was set to **always** demand a queue id, and to refuse the
request when there is none. That is right for every other action: "I did not
say which contact centre" must never quietly become "so do it to all of them".
But on this one address it also refused every creation, from everybody,
**including the account owner**. Editing a queue still worked, which is why it
looked like a working guard.

## The evidence

Taken from **104.194.8.181** (`mcm-api-new`), which is the live platform.

* The guard on disk: `dist/middlewares/WorkdayPermissionGuard.js`, last written
  2026-09-22 12:54 UTC, and `dist/routers/callQueueRoute.js`, 2026-09-22 13:03
  UTC. The `default-api` process started 2026-09-23 09:59 UTC — **newer than
  both**, so the running process is the one that loaded them.
* Line 27 of that router asks for `queueMode: "required"` on `post("/save")`.
* Driving that exact guard file with the body the New Queue screen sends:
  **422 "Say which contact centre this is about."**
  Driving it with an edit-shaped body (a queue id present): **reaches the
  handler.** The pair is the proof; the refusal on its own would only say
  something was broken.

## The fix

The guard learns one more mode, `required-or-create`, and only the save address
uses it:

* the body names a queue → behaves **exactly** as before, including refusing a
  contact centre that is not yours;
* the body names none → that is a creation, and it is decided on reach instead.
  Somebody who covers the whole company (account owner, office admin) may
  create. Somebody attached only to particular contact centres may not create a
  new one — they keep changing the ones they are attached to.

Every other address keeps the old refusal, unchanged.

The rule lives in `src/lib/contact-center-roles.ts` (`decideQueueWrite`), which
is the half with the tests. The patch scripts mirror it.

## What is in the branch

| File | What it is |
|---|---|
| `src/lib/contact-center-roles.ts` | the rule, and the plan row for the save route |
| `tests/contact-center-queue-authz-test.cjs` | 13 new checks over the rule, each refusal paired with an allow |
| `tests/contact-center-connect-test.cjs` | the save route is the ONLY one allowed to mean "create" |
| `backend-patches/contact-center-authz/patch_queue_scope_guard.py` | a fresh install now emits the fixed mode |
| `backend-patches/contact-center-authz/patch_queue_create_scope.py` | upgrades a box that already carries the old guard — this is what 181 needs |
| `backend-patches/contact-center-authz/rollback-queue-create-scope.sh` | puts it back |
| `backend-patches/contact-center-authz/tests/verify-queue-create-scope.sh` | proves the defect on the live files, then proves the fix |

## Tested

* `bash backend-patches/contact-center-authz/tests/verify-queue-create-scope.sh`
  — 6 checks before (the defect, reproduced on the live files) and 6 after (the
  fix), 0 failed, plus parse, idempotence and rollback checks.
* `node tests/contact-center-queue-authz-test.cjs` — 179 checks.
* `node tests/contact-center-connect-test.cjs` — 362 checks.
* `node backend-patches/contact-center-authz/tests/lifecycle.test.cjs` — 109 checks.
* `node tests/patch-marker-rollback-test.cjs` — this patch/rollback pair passes
  (two failures elsewhere in the repo are older and untouched by this work).
* `npm run test:core` — passed.

None of that is evidence about the running platform. It becomes LIVE VERIFIED
when a queue is created through the real website.

## The deploy, as it happened

Owner approved it on 23 September. On **104.194.8.181**:

1. Pulled a replica of the live `dist` to 215 and applied the patch to the
   replica. `scripts/module-load-gate.cjs` then **loaded all 141 modules the
   service loads on start-up**: 0 failed. (Its `--control` run plants a fault in
   `routers/IdentityRoute.js` **inside the replica it is given**, not in a
   scratch copy as its header claims, and leaves it there. The replica was
   re-pulled clean before the real run. Worth fixing in that script; not touched
   here.)
2. `python3 patch_queue_create_scope.py --apply` wrote the two files, each
   behind a `.bak-queuecreate-20260923-112300` copy. The live bytes are
   byte-identical (md5 `4e612644…`, `d8237725…`) to the tree that was load-tested.
3. `pm2 reload default-api` at **11:23:55 UTC**. The files were written at
   11:23:00, so the process is **newer than the files it loaded**. Restarts
   234 → 235: one reload, no crash loop. Error log clean, route answering
   (`POST /api/call-queue/save` unauthenticated → 401 from the auth layer, which
   is the same answer its neighbour `/list` gives).

Still to do: **LIVE VERIFIED** — create a queue through the website. And this
branch is not merged into `main`.

## The commands, for the record

```bash
# 1. rehearse on a copy, and load every patched module before touching the live tree
python3 backend-patches/contact-center-authz/patch_queue_create_scope.py --root /some/copy --apply
node scripts/module-load-gate.cjs        # a file that parses can still throw on load

# 2. the live tree (writes two files, takes a .bak- copy of each, restarts nothing)
python3 patch_queue_create_scope.py                     # says what it would do
python3 patch_queue_create_scope.py --apply

# 3. the deploy itself
pm2 reload default-api

# 4. prove it through the website: create a queue on Phone system → Queues
```

**Rollback:** `bash rollback-queue-create-scope.sh --apply`, then
`pm2 reload default-api`. Rolling back means nobody can create a queue again —
it is the right move only if this change breaks something worse.


---

# Part two: the role that could not reach any contact centre

After part one went live, the same person saw a different message:

> You can change your own contact centres, but not create a new one.

## Why

That sentence is part one's refusal for somebody whose reach is limited to
particular contact centres. It fired because the guard did not recognise their
role at all.

The guard works out "which contact centres does this person reach" from a list
of roles: ADMIN, MANAGER, CONTACT-CENTER-ADMIN, SUPERVISOR. Anything else gets
an empty list, which is the right default for a role nobody has thought about.

**SUB-ADMIN was not on that list**, and SUB-ADMIN is one of this platform's
three administrator roles. The users table on 181 holds 84 ADMINs, 4,011
MANAGERs, **75 SUB-ADMINs** and 28 AGENTs. The live permission table gives
SUB-ADMIN the same column as MANAGER, so they passed the first half of the
check and were then refused every contact centre by the second.

So since **22 September** a SUB-ADMIN could not edit a queue either — they were
told "That contact centre is not one of yours" about queues they administer.
That was live for a day before anybody hit it, and it is not caused by part one.

Driven against the guard file the live process had loaded:

| Role | Create | Edit |
|---|---|---|
| ADMIN | reaches the handler | reaches the handler |
| MANAGER | reaches the handler | reaches the handler |
| **SUB-ADMIN** | **403** | **403** |
| AGENT | 403 (refused on the role — the control) | 403 (refused on the role) |

## The fix, and the widening it admits to

SUB-ADMIN joins ADMIN and MANAGER as company-wide for contact-centre decisions.

That is a genuine widening and it is stated rather than hidden. A SUB-ADMIN is
a department admin: their stored scope is a list of **groups**, and a MANAGER's
is a list of **locations**. A queue record carries neither, so "the queues in my
groups" is a question the data cannot answer today. The model already records
this for MANAGER (`MANAGER_QUEUE_SCOPE_IS_UNRESOLVED`); SUB-ADMIN now sits
beside it for the same reason. Closing it properly means giving a queue a
location or a group, which is a schema change and your decision.

Failing closed was tried by accident for a day: it refused the administrator,
not an attacker.

**Where the tenant boundary is.** This guard does not check which company a
named queue belongs to — for any company-wide role, including ADMIN, and that
has been true since the guard went on. The write is refused one layer down:
campaign-api's `queue/upsert` takes `company_uuid` from the verified token and
filters `{ _id, company_uuid }`, so another company's queue matches nothing.
Read off the live bundle and asserted in the harness for ADMIN and SUB-ADMIN
together, so it reads as a property of the layer rather than something
SUB-ADMIN gained.

## Tested

* `bash backend-patches/contact-center-authz/tests/verify-queue-role-reach.sh`
  — 6 checks before (SUB-ADMIN refused, the other three as expected) and 6
  after, 0 failed.
* 187 + 362 + 458 + 109 checks across the model, wiring, authorisation and
  lifecycle tests. `npm run test:core` passed. `tsc` clean.

## Deployed

`patch_queue_role_reach.py --apply` wrote the guard at **11:41:05 UTC** behind
`.bak-queuereach-20260923-114105`; `pm2 reload default-api` at **11:41:11 UTC**,
so the process is newer than the file. Restarts 235 → 236, no crash loop. The
file now running was then driven again: ADMIN, MANAGER and SUB-ADMIN all reach
the handler for create and edit; AGENT is still refused.

**Rollback:** `bash rollback-queue-role-reach.sh --apply` then
`pm2 reload default-api`. That would lock those 75 accounts out of contact
centres again.


---

# Part three: one extra field on a member killed every queue save

Reported straight after part two, from the Update Call Queue screen:

> "members[0].display_name" is not allowed #queue/upsert

## Why

Every member — and the manager — is checked against one schema in campaign-api
that lists the fields it knows: extension, name, email, role, user_uuid,
skills, timeout, tier, rating and a few more. Anything not on that list is
refused, and refusing one field fails the **whole** queue save, across all six
tabs. A queue must have at least one member, so this stopped every save on
every queue that had one.

The website sends the stored roster straight back on each save, so the moment
the people list started carrying `display_name`, saving died. This is the third
time this schema has done it: once when the greeting picker gained `uuid`
(`patch_queue_media_slot_unknown.py`), once when `tier` and `rating` were added,
and now this. The pattern is not "this field" — it is "the roster round-trips,
so unlisted keys must be tolerated".

## Who fixed it, and what was left to do

**Another session had already fixed it on the live server** at 13:26:52 UTC on
23 September and reloaded campaign-api at 13:26:56 (backup beside the file,
`index.js.bak-20260923-132649`). The running bundle now carries `.unknown(true)`
on that member schema, so the extra field is ignored instead of fatal. Nothing
was touched here — one builder per file.

What was missing is that the edit existed **only on the live disk**. campaign-api
on 181 is a hand-patched bundle, not a git checkout, so a rebuild would have
brought this failure straight back with no record of why it was ever fixed.

So the edit is now written down as
`backend-patches/campaign-api/patch_queue_member_unknown.py`, in the shape the
greeting-slot patcher beside it already uses. Proven both ways:

* run against the bundle **running now**: `ALREADY APPLIED`, nothing written;
* run against the bundle from **before** the hand-edit: produces md5
  `371d5569f3a2f71e0668ebe325126a2b` — **byte-identical to what 181 is running**.

So the script is that edit, exactly, and it is safe to run on any campaign-api
rebuild.
