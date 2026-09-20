# Lane P — the person-transfer endpoint, and the greetings backfill

**20 September 2026.** Status at the end of this lane: **TESTED**, not CONFIRMED.
Automated checks pass. Nothing has been deployed, restarted, migrated or
live-verified. A second party has to confirm this; I am not permitted to, and do
not.

---

## In plain English, for the owner

**Two things were broken. Both are fixed in code and neither has been switched
on yet.**

**One.** If you go to People, open somebody, and change which office they are
in, the screen says *"User details updated successfully."* It did not work. The
office is thrown away by the server. Nobody on this platform can move a person
between offices today, and everyone who has tried was told it worked.

Moving somebody is not just one thing to change. Their office is written down in
four places — on them, on their phone number, on their desk phone, and on every
call they have ever taken. Writing only the first one gives you a person who
works in Leeds whose phone number is still in London. So this is built as a
proper **move**, not as an edit: it checks you are allowed to move them **out of
where they are AND into where they are going** (today's rules only check the
first half, so a London manager could push somebody into an office they have
nothing to do with), it changes all three of the places that should change
together or none of them, and it writes down who did it and what moved. Their
past calls stay counted where they happened, because that is what actually
happened, and the record says so in as many words so nobody "tidies it up" later.

**Two.** In My Account › Greetings, the welcome greeting and the hold music were
saved under the wrong name. The phone system looks for one name and the screen
saved another. Six people picked a greeting, were told it was saved, and it has
never once played. A separate lane already fixed this for anything saved from
now on; this is the repair for the six already affected. The repair script is
written and checked but **has not been run**, and it will not be run without
your say-so.

**What I need from you:** nothing is live. When you are ready, someone
independent should check this, and then you decide whether to switch it on. The
greetings repair is the smaller and safer of the two — would you like that one
looked at first?

---

## Repository, branch and commits

| | |
|---|---|
| Repository | `bideptart/mycountrymobile-web` (GitHub, `origin`) |
| Branch | `build/lane-p-transfer-and-greetings-20260920` |
| **Base commit** | **`276d0e4`** — the tip of `build/lane-m-people-lifecycle-20260920` |
| Pushed | Yes, to `origin`, after every commit. Never force-pushed |
| Worktree | `.claude/worktrees/agent-a880aa445239e255f` on 215 |

Based on lane M because this lane **extends** lane M's `src/lib/person-transfer.ts`
rather than rewriting it. Lane M's 470 lines are untouched and its 75 assertions
still pass, now printed on their own line so a reviewer can see that separately.

`git merge-base` confirms lanes M and N were both cut from `e7723f0`, so a diff
of this branch against `276d0e4` is exactly this lane's work and nothing else.

### The five commits, feature separate from documentation

| Commit | What |
|---|---|
| `72b2ee87` | The scope rule: a transfer is in scope only when BOTH offices are |
| `e3deb574` | The dry run, the request uuid, and the rollback that fails |
| `a0bc4c3d` | The endpoint, as its own route — patch, rollback, parity test |
| `c825b657` | The greetings backfill, prepared and NOT run |
| `9ab11dfa` | The settings blob holds fourteen keys, not six; source twin and handover |

This document is committed separately from all five.

---

## The per-row table

| | Row P-1 | Row P-2 |
|---|---|---|
| **Sheet row** | Person transfer between offices | Personal greetings saved under an unread name |
| **URL** | `/admin-settings/people` | `/admin-settings/account/greetings` |
| **Original finding** | `UserController.js:1469` destructures ten keys; `site_uuid` is not among them. The screen posts it, the server discards it, and answers "User details updated successfully" | The screen saved `welcome` and `hold`; the switch reads `welcome_greeting` and `on_hold_music` |
| **Current finding** | Confirmed, and wider than stated. Writing `users.site_uuid` alone is not a transfer — the office lives in three more rows. And the scope rule authorizes only the office the person is **at**, never the one they are going **to** | Confirmed, with one correction: it is **nine slots across six people**, not nine records |
| **Status** | **TESTED** — endpoint written, patch rehearsed, unapplied | **TESTED** — migration written, rehearsed read-only, **UNRUN** |
| **Layer** | Backend (`default-api`) + the pure decision layer | Data (central `mycountrymobile_db`) |
| **Evidence + control + host** | See below — all from **104.194.8.181** | See below — all from **104.194.8.181** |
| **Dialpad URL + date** | https://help.dialpad.com/docs/manage-your-users — lane M, 20 Sep 2026. **Search-engine extract, not a page read in context** (`help.dialpad.com` returns 403 to this environment) | None. Nothing in the reference exposes a greeting's storage name |
| **Verified vs inference** | The defect, the counts and the scope gap are **verified** from the running system. The product rules are **inference** from an extract | **Verified** throughout. The counts, the rows and the update expression were all measured on 181 |
| **Branch** | `build/lane-p-transfer-and-greetings-20260920` | same |
| **Base commit** | `276d0e4` | `276d0e4` |
| **Feature commit** | `72b2ee87`, `e3deb574`, `a0bc4c3d`, `9ab11dfa` | `c825b657` |
| **Files** | listed below | listed below |
| **Tests + exits** | `npm run test:core` → **0**. 269 person-transfer assertions + 60 parity | `npm run test:core` → **0**. 99 rehearsal assertions |
| **Remaining work** | Wire the screen; apply and restart; Lane Q's `update()` refusal | Run it, with approval |
| **Dependencies** | Lane Q owns `UserController.js`. Lane B owns the `sites` side | Lane N fixed future saves; this is the other half |

---

# Row P-1 — the office-transfer endpoint

## What was wrong, measured

All evidence from **104.194.8.181** ("181"), 20 September 2026, read-only.

`/var/www/prod/default-api/dist/controllers/UserController.js`
(md5 `b346ec0601c72e79bf94fdd17a98aa4d`, 3,162 lines):

```js
let { first_name, last_name, profile, job_title, settings, greetings, caller_id,
      role_uuid = null, custom_role_uuid = null, call_forwarding, } = req.body;
```

`site_uuid` is absent. **Shape-matched control:** the same file accepts
`site_uuid` on the create path and uses it as a SELECT attribute four times, so
the name is known to the file and missing from exactly one place.

### The office lives in four rows, not one

Counted on the central database on 181, all with `deleted_at IS NULL`:

| Where | Coverage |
|---|---|
| `users.site_uuid` | 146 of 149 |
| `did_numbers.site_uuid` | **47 of 47** |
| `sip_devices.site_uuid` | 9 of 12 |
| `call_history.site_uuid` | in the 83 tenant databases, **not** central |

**Controls.** `call_history` exists in **0** schemas centrally against `users` at
**1** — the same query, the same shape. It exists in **83** tenant schemas, all
83 carrying `site_uuid`. Negative control (`did_numbers.site_uuid` = an invented
value) **0**.

**9 of 83 companies have more than one office** — and, not previously recorded,
**6 of those 9 have offices in more than one country.** The cross-border branch
that takes a number off somebody is therefore not hypothetical.

### The scope hole — the finding that changes the design

`dist/helpers/adminScope.js` already decides who an administrator may act on.
At `level: 'location'`:

```js
const site = String(target.site_uuid ?? "").trim();
if (!site) return { ok: false, reason: "no_location", ... };
return scope.location_uuids.includes(site)
  ? { ok: true, reason: "location" }
  : { ok: false, reason: "outside_location", ... };
```

It reads **one** office: the target's current one. For every other verb that is
the whole question. For a transfer it is half of it — **a London admin passes
that check on any Londoner, and the destination is never looked at.** They can
put a person on another manager's books.

`site_uuid` is already on that file's own `GROUP_IDENTITY_FIELDS` list, so a
**group** admin is refused outright. The hole is **location-scoped admins**, and
it is in the **destination**.

**So adding `site_uuid` to `update`'s destructure would not have been a fix.** It
would have produced a working transfer with no destination check, no audit entry
and no transaction. That is the reason this is an endpoint.

## What was built

### The decision — `src/lib/person-transfer.ts`, extended not rewritten

Lane M's `planTransfer` is the **plan**: advisory, allowed to be partial, a
half-loaded screen gets a partial answer. Lane P adds `decideOfficeTransfer`
beside it: the **decision**, which **fails closed** at every branch. Two
functions rather than one with a flag, because a permissive default is right for
a dialog and wrong for a write, and a shared flag is how the wrong one gets
picked.

The order of the checks is the contract, so the answer names the *first* thing
wrong: caller resolvable → request complete → **company** → role → not yourself
→ **scope, both ends** → plan → person's state → the money → freshness.

Company is checked before role so a signed-in stranger cannot tell an existing
uuid from an invented one by the wording of the refusal — both get *"That person
or office could not be found."* and a 404.

### The eight requirements

| | Requirement | Where it is met |
|---|---|---|
| 1 | Preview naming every affected resource | `previewTransfer` — the person, each number, the handset going **and** the handset staying, each queue, and history as a row of its own. Built from the same context as the write, and asserted against it |
| 2 | Authorize both the current **and** destination location | `source-outside-scope` and `destination-outside-scope`. The second is the new rule |
| 3 | Refuse a partial transfer | Every update compares affected rows to expected; a mismatch throws and the whole transaction rolls back |
| 4 | One transaction where the architecture permits | **It permits all of it** — see below |
| 5 | Preserve call-history attribution | `call_history` is never written, and the audit row **says so** |
| 6 | Record actor, person, old and new location, resources | `buildTransferAudit`, seven assertions |
| 7 | Idempotent retries | Client-minted `transfer_request_uuid`, checked **never** against state |
| 8 | Test same-location, unauthorized destination, concurrent, rollback failure | All four, each with a control |

### Requirement 4 — checked, not designed around

The instruction was to establish whether queue membership follows a person
**before** designing a saga. It does not.

`dist/models/QueueAgentModel.js` on 181 — the membership row — carries
`queue_uuid`, `status`, `state`, `contact` and counters, and **no `site_uuid`**.
The office lives on the **queue** (`dist/models/QueueModel.js:56 site_uuid`).
**Control for that zero:** the same search over the same two files finds
`site_uuid` once, in `QueueModel`.

So membership is queue-scoped, a transfer writes nothing in MongoDB, and there is
no cross-engine compensating action to get wrong. What remains is a *reporting*
consequence — somebody moved to Leeds can still be in a London queue — which is
lane M's `membership-other-office` line and appears in the preview.

**Nor does it need the outbox.** Three findings, each with a control:

- **The switch re-reads the office per call.** `lookup_user` in the **live**
  `/opt/fs-xml-api-1.2.5/dialplan_service.py` selects `u.site_uuid` directly. The
  caches beside it (`_display_number_cache`, `_site_caller_id_cache`) are keyed
  **by** `site_uuid`, so after a move the next lookup lands on a different key and
  is correct immediately.
- **The identity event carries no office.** `site_uuid` scores **0** in
  `services/identityProfileEvent.js` and `services/identityOutboxLogic.js`,
  against a control of `first_name` found at lines 9, 24 and 37 of the same file.
- **Lane F** (`3854c9c`) measured `office.policy.updated.v1` registered for `pbx`
  and `ai` with **zero** events ever sent, no replay path, and no reconciler for
  `video` or `ai`.

**Streams this endpoint depends on: none.** Emitting into a stream with no
consumer, no reconciler and no redrive would manufacture exactly the silent
half-success Lane F named. So the completion rule resolves as **(a), complete** —
the outcome (b) presupposes a dependency that does not exist. The transfer is
finished when MySQL commits.

> **A correction I have to record about myself.** My first grep said the live
> dialplan never reads `site_uuid`. It was wrong: `head` had truncated the output
> after the `.candidate.py` hits, and the live file has **52**. I only caught it
> by re-running with counts and a control. *A zero proves nothing until the same
> search finds a control* applies to the person running the search too.

**The transaction therefore holds four things:** `users.site_uuid`,
`did_numbers.site_uuid`, `sip_devices.site_uuid`, **and the audit row.**

The audit row is inside it deliberately, and **not** through the `AuditTrail`
middleware. That middleware writes after `res.finish` and does not await, so a
row written that way is not a ledger — two requests milliseconds apart could both
find nothing, which is precisely what the idempotency check must not do. Written
in the transaction, it is impossible to have moved the person without the record
or the record without the move. This is also why the route is **deliberately not
added to `PEOPLE_RULES`**: it records itself, and the middleware would double it.

### Requirement 7 — and why destination equality is not enough

There is no natural key. A person already sitting in the destination office is
**state-identical** to a completed retry. The client mints
`transfer_request_uuid` when the dialog opens and resends it unchanged; the check
is on that uuid and **never** on the resulting state. Four assertions exist only
to demonstrate the distinction, including one where a prior success wins even
though the state disagrees.

### The write order, and the failure that matters

The person's row is written **last**. A failure part-way then leaves numbers and
handsets at the new office with the person still at the old one — which reads,
correctly, as *"the move did not finish"*, and which repeating completes. The
other order leaves a person with no number, which reads as *"they have been
moved"* and is not recoverable by repeating.

The person's update carries `site_uuid = <the office they were in>` in its
`WHERE`. That is a compare-and-swap: a concurrent transfer that got there first
matches no row, so nothing is overwritten.

**When the rollback itself fails** — the only case that actually leaves data
wrong — the answer is never a success, never retryable, names the person, says
the rows may now disagree, and tells the admin **not to try again**. Control at
each stage: the same stage with a clean rollback says *"try again"* and asks for
nobody.

### The settings blob — absence, not an allowlist

The blob holds **fourteen** keys, which I re-measured on 181 rather than take on
trust:

```
role 4165  group 4165  recording 4165  voicemail_pin 4165
display_number 4165    operational_hours 4165
ai_call_monitoring 50  transcription 45  international_calling 11
away 1  profile_fields 1  ringtone 1  scim_external_id 1  vm_setting 1
```

The rare ones are the dangerous ones, which is the opposite of the intuition: a
key on 4,165 records is missed the day it vanishes, a key on **one** record is
missed in six months. `international_calling` is the only per-person key the
switch itself reads, so erasing it changes who can call abroad for eleven real
people.

**The transfer's defence is absence, not preservation.** It never holds the blob,
and it writes `users.site_uuid` as a named column, never through a full-record
path. That is strictly stronger than an allowlist because it cannot go out of
date when a fifteenth key appears. The tests assert both: none of the fourteen
appears, **and** the string `settings` appears nowhere in the request or the
audit record — with a control proving the check fires on a record that does carry
a PIN.

### Files

| File | |
|---|---|
| `src/lib/person-transfer.ts` | +872 on lane M's 470 |
| `tests/person-transfer-test.cjs` | 269 assertions (lane M's 75 unchanged) |
| `backend-patches/default-api/person-office-transfer/personOfficeTransfer.js` | the pure decision, as dist CommonJS |
| `backend-patches/default-api/person-office-transfer/PersonOfficeTransferController.js` | the handler |
| `backend-patches/default-api/person-office-transfer/patch_person_office_transfer.py` | `--check` is the default |
| `backend-patches/default-api/person-office-transfer/rollback-person-office-transfer.sh` | proves its own undo |
| `backend-patches/default-api/person-office-transfer/tests/parity.test.cjs` | 60 assertions |
| `backend-patches/default-api/person-office-transfer/SOURCE-TWIN.md` | |
| `backend-patches/default-api/person-office-transfer/HANDOVER-update-refusal.md` | for Lane Q |
| `scripts/test-core-regressions.mjs` | +18 |

**`dist/controllers/UserController.js` is not touched.** It is Lane Q's this
cycle, and the `:1469` finding is handed over with its exact anchor, the live
md5, and the one design choice left to resolve — with a recommendation and the
reason the simpler option is wrong.

### The patch, rehearsed

On a copy of `/var/www/prod/default-api/dist/routers/userRoute.js` confirmed
byte-identical to the live file (`ac41dd7ede656e708d5925be91fea952`):

| Step | Result |
|---|---|
| `--check` (the DEFAULT) | wrote nothing; md5 unchanged |
| `--apply` | `bdaedd8ddc34f57fd365a025d0bada95`, one backup taken, `node --check` ok |
| `--apply` again | *"Nothing to do: every part is already applied"* — md5 unchanged, **no second backup** |
| rollback `--apply` | `ac41dd7ede656e708d5925be91fea952` — byte-identical to the backup, compared with `cmp`, marker checked gone |

The anchor is matched **in full**, not as a regex, and the script stops without
writing if it does not appear exactly once. Live count **1**; negative control
(`office-transfer`) **0**.

> **The rehearsal caught a real bug, which is what rehearsals are for.** The first
> version decided "already applied" from a marker string. The marker is in the
> helper; the controller carries none, so the check never matched and the
> controller was re-installed and re-backed-up on every run. **The md5 was
> unchanged, which is exactly how that goes unnoticed.** Whole-file installs now
> compare bytes.

### Nine test categories

| Category | Covered by |
|---|---|
| Allowed | owner; location admin holding both ends; company-wide manager |
| Denied | agent; supervisor; unresolved role; removed person; plan excludes; moving yourself |
| Wrong company | person elsewhere; office elsewhere; **destination with no company established**; identical sentence for both |
| **Wrong office or group** | **destination outside scope** (the new rule); source outside scope; group admin refused by level |
| Missing permission | no scope; null scope; unknown level; empty location list; person with no office |
| **Stale / concurrent** | office moved; timestamp moved; no precondition; either half alone; permission named before staleness |
| Empty / default | no person; no destination; blank uuid; every refusal has a sentence; none leaks a column name |
| **Failure and recovery** | each stage; the person written last; **the rollback that fails** |
| Audit evidence | actor, person, from, to, resources, request uuid, the history sentence, codes not prose |

Every category carries a control. Where a loop asserts a refusal, the control is
the row outside it that passes.

## What is NOT proved

- **Nothing has been applied to 181, and nothing has been restarted.** No HTTP
  request has ever reached this code.
- **No write has been executed.** The transaction's behaviour under MySQL is
  reasoned and reviewed, not observed.
- **No screen calls it.** The pure module the screen needs is built and tested;
  the wiring is not done.
- **No real person has been transferred**, as required.
- The Dialpad rules are **search-engine extracts**, not pages read in context.

---

# Row P-2 — the greetings backfill

## What was wrong, measured

Over the 4,185 `users` rows with valid greetings JSON on 181:

| short name | | long name the switch reads | |
|---|---|---|---|
| `welcome` | 4,162 | `welcome_greeting` | **23** |
| `hold` | 4,162 | `on_hold_music` | **23** |
| `ring_tone` | 4,185 | `ring_tone` | 4,185 |
| `voicemail` | 4,185 | `voicemail` | 4,185 |

`ring_tone` and `voicemail` are the **control** — same query, same column, the
spellings both sides agree on, and the two slots that work. Negative control (an
invented slot name) **0**.

`/opt/fs-xml-api-1.2.5/dialplan_service.py` loops `call_audio_actions` over
`("ring_tone", "on_hold_music", "welcome_greeting")`, and `_first_greeting_block`
aliases only `voicemail`.

### The correction: nine SLOTS, six PEOPLE

The register says "nine existing records". Nine is the number of **slots** — five
welcome greetings and four hold-music choices. They sit on **six** people; three
have both. This matters because the script's row counts are per row, and an
auditor comparing 9 against 6 should know which is which before concluding the
script is wrong.

The six, by uuid: `223a8f6d` (hold), `480594db` (welcome), `6f690590` (both),
`c675ae56` (welcome), `d0443700` (both), `f663ba0f` (both).

## What was built

`backend-patches/default-api/migrations/greetings-backfill-20260920/backfill_greetings_slot_names.py`

**It copies, it does not rename.** The short names are on 4,162 records and are
still read by the greetings page's own hydration and by
`people/update-forwarding`. Renaming would fix the switch and break the screens —
the same trade this defect already made once, in the other direction. Copying
also makes the reverse clean: undoing removes a key rather than restoring one.

**Two statements, one per slot.** The first draft used a single `JSON_SET` with a
`CASE`, and the read-only proof showed why that is wrong: every row went from 4
keys to **six**, because the `ELSE` branch has to write *something* to the other
slot's key — so it wrote a JSON `null` under a key nobody asked for. Two
statements add exactly one key to exactly the rows that need it.

**Idempotent by construction, not by a marker.** Each `WHERE` is the negation of
its own post-condition: it selects rows where the long name is empty, and fills
the long name. After it runs, nothing matches it. There is no flag to get out of
step, because the data is the record of whether the work is done.

**`--check` is the default** and writes nothing: counts before, and the exact
rows with the exact key counts they would reach.

**The reverse is proven, not asserted.** `--apply` backs every affected row's
whole `greetings` column into `greetings_backfill_backup_20260920` **inside the
same transaction** as the update, so there can never be a changed row the script
cannot undo. `--reverse` restores and then **counts the rows that do not
byte-match the backup**, failing if that count is not zero.

The backup stores an **MD5 of `settings`**, never the blob — that column holds
`voicemail_pin`, and copying PINs into a second table to prove they were not
touched would be worse than the risk it checks. `--verify` fails if that hash
moves.

## What is rehearsed, and what is not

**Rehearsed, read-only against the real data on 181:**

- the row selection finds exactly those six, while the same query shape finds the
  controls as non-zero;
- **the update expression run as a `SELECT`**, so it wrote nothing: every affected
  row goes 4 keys → 5, `JSON_EXTRACT(after,'$.welcome_greeting') =
  JSON_EXTRACT(after,'$.welcome')` returns **1**, and `ring_tone` and `voicemail`
  come out unchanged (**1**) on every row;
- the whole `--check` mode executed end to end, naming all six rows and nine slots.

**Rehearsed as logic** over the six real blobs (`tests/live-fixture.json`, read
verbatim from 181): **99 assertions** — changes what it should, twice changes
nothing, reverses byte-identically, touches neither control. With a control
proving one of the six really does have a `ring_tone` to leave alone, so that
assertion is not comparing empty objects.

**NOT rehearsed: no write has been executed against a running MySQL server
anywhere.** There is no MySQL server on 215 and this account cannot reach docker,
and rehearsing on 181 would have broken read-only. **`--apply` and `--reverse`
have never run a single `UPDATE`.**

## **THE MIGRATION HAS NOT BEEN RUN**

Not on 181, not on a copy, not anywhere. It is prepared and unapplied.

---

## Gates

Each run alone, no pipe, into a writable log, as `ucaas`.

| Gate | Exit | |
|---|---|---|
| `npm run test:core` | **0** | 269 person-transfer, 60 parity, 99 rehearsal, plus the existing suites |
| `npx tsc -b` | **0** | log 0 bytes |
| `npx vite build --outDir <writable> --emptyOutDir` | **0** | 46.77 s, run as `ucaas` (`whoami` → `ucaas`), **not as root** |

`npx eslint` clean on `src/lib/person-transfer.ts`.

## 181 verified untouched, afterwards

Re-read at the end of the lane, and compared against the values recorded when I
first read them:

| | |
|---|---|
| `dist/routers/userRoute.js` | `ac41dd7ede656e708d5925be91fea952` — **unchanged** |
| `dist/controllers/UserController.js` | `b346ec0601c72e79bf94fdd17a98aa4d` — **unchanged** |
| `dist/helpers/personOfficeTransfer.js` | does not exist |
| `dist/controllers/PersonOfficeTransferController.js` | does not exist |
| `greetings_backfill_backup_20260920` | **0** tables (control: `users` → **1**) |
| rows still needing the backfill | **6** — unchanged |
| rows carrying `welcome_greeting` | **23** — unchanged |
| `company_audit_logs` rows with `action='people.office.transfer'` | **0** |

The root-build guidance is withdrawn per the handover register; `vite.config.ts:12`
reading a root-only `envDir` remains a build-pipeline defect for another lane, and
a non-root build must not be deployed until it is fixed.

## Hard limits — all observed

No deployment · no restart · **no migration executed** · no destructive test ·
no real call · no billable action · no role changes · **no real person
transferred, suspended or deleted** · **181 read-only throughout**. Own branch,
pushed after every commit, never force-pushed, `scripts/git-commit-nonroot.sh`.

`dist/controllers/UserController.js` was not edited, per the file-ownership
ruling.

## Remaining work and dependencies

| | Owner |
|---|---|
| `/api/user/update` refusal — written out with its anchor, not applied | **Lane Q** (owns `UserController.js`) |
| Wiring the People screen to the endpoint | Frontend, next lane |
| Applying the patch and restarting `default-api` | Owner's approval |
| Running the greetings migration | Owner's approval |
| Whether a plan entitlement should gate multi-office management | Open — no such key exists; the endpoint passes `true` and says so |
| Whether any consumer other than the switch caches a person's office | **Not proved.** Handed to the VoIP engineer |
| The `sites` side of a transfer | Lane B |

## Status

**TESTED.** Not CONFIRMED — I do not mark my own work confirmed. Not MERGED, not
DEPLOYED, not LIVE VERIFIED.
