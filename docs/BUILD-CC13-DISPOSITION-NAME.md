# CC-13 — who chose a wrap-up code is being silently dropped

**Builder:** fullstack engineer, 20 September 2026.
**Status:** **CLAIMED.** Prepared, tested offline, **not deployed**. Nothing has
been written to 181. The Auditor decides whether this becomes CONFIRMED; the
owner decides whether it is deployed.

---

## In plain English

When someone finishes a call, they pick a label for it — "Interested",
"Call back later". The system is supposed to save the label **and who picked it**.

It saves the label. It throws the person's name away, every single time, and has
done since at least August. All that is kept is their phone extension — a number
like 1001. If that extension is later given to somebody else, even the number
stops meaning anything.

Nobody typed this wrongly. The screen sends the name under one spelling, and the
part of the system that stores it is looking for a different spelling, so the
name falls between the two and is discarded without a word of complaint.

**The fix is one small change in one file on the server**, which translates one
spelling into the other at the single place that does the storing. No screen
changes. Nothing already saved is moved or renamed.

**What it does not do:** it cannot bring back the names that were already thrown
away. Those were never written down anywhere. See "Is a backfill worth asking
for?" at the end — the honest answer is mostly no.

---

## 1. Does the defect still exist? Yes. Re-derived from scratch, today.

Four "broken" findings last week turned out to be working, so none of the
earlier CC-13 work was taken on trust. Every leg below was measured again today,
with a control, and the controls are named.

### Leg 1 — what the live website actually sends

Fetched from the public site today, not from the source tree:

| | |
|---|---|
| Page | `https://unified.mycountrymobile.com/` → HTTP 200 |
| Chunk | `https://unified.mycountrymobile.com/assets/transcript-info-GSXrxLzy.js` |

```js
{disposition:{disposition:H, name:K, extension:…user_info.extension||"",
              uuid:(c?.uuid)||"", createdAt:new Date().toISOString(), _id:j},
 …, source:"QUEUE", serviceDetail:{…,type:"QUEUE",uuid:j}, wrap_time_sec:W, queueUuid:j}
```

**The deployed browser sends `name` and `uuid`.**
Control: `source:"QUEUEZZZ"` was searched across the same 419 files and found 0
times, while `source:"QUEUE"` found the chunk above — so the search works.

### Leg 2 — what the live server declares it will store

On **104.194.8.181** (`hostname` = `reliablesite`), file
`/var/www/prod/campaign-api/dist/src/index.js`, md5
**`b3638aed96c30ddef3a8bd8ba9a29397`**, mtime 19 Sep 14:58:

```js
const AgentDispositionSchema = new mongoose_1.Schema({
    _id:         { type: String, required: true },
    disposition: { type: String, required: true },
    fullName:    { type: String, required: true },
    extension:   { type: String, required: true },
    user_uuid:   { type: String, required: true },
    createdAt:   { type: Date, default: Date.now }
});
```

The parent schema is `strict: false`, but `AgentDispositionSchema` is its own
schema with default `strict`, so **unknown keys inside `disposition` are
removed.** Control: `grep -c zzznotamarker` over the same file = 0, while the
schema search above returned a hit.

### Leg 3 — the cast, run for real, against the running mongoose

The trap here is a harness that never reaches the cast. The previous attempt at
this defect first reported "nothing is dropped" for exactly that reason. So the
harness refuses to report anything unless an impossible ObjectId throws first.

Run on 181 against `/var/www/prod/campaign-api/node_modules/mongoose`, the copy
the live process has loaded — **nothing was written to 181**, the script was
piped to `node` over stdin:

```
mongoose 8.24.3
CONTROL  contactId "definitely-not-an-objectid" -> CastError (casting is genuinely running)
BROWSER SHAPE {disposition,name,extension,uuid,createdAt,_id} -> KEPT ["_id","createdAt","disposition","extension"]
  name  survived: false
  uuid  survived: false
  extension survived (positive control): true
FIXED   SHAPE {disposition,fullName,extension,user_uuid,createdAt,_id} -> KEPT ["_id","createdAt","disposition","extension","fullName","user_uuid"]
  fullName value : Ada Lovelace
  user_uuid value: c0ffee00-1111-2222-3333-444455556666
```

The identical run against mongoose 8.24.4 (the campaign-api checkout on 215)
gives the same result. (The earlier CC-13 note said 8.24.4 was what runs; the
running copy on 181 is **8.24.3**. It makes no difference to the outcome, but it
is recorded because the version was stated rather than measured.)

**Verdict: the defect is real and is losing data on every wrap-up save today.**

### Leg 4 — it is already visible in a report the owner deployed yesterday

`CallScriptRepository.aggregateScriptAnswers`, live since the 19 Sep 13:50
release, builds each sample as:

```js
agent: textOrNull(row.disposition?.fullName),
```

`textOrNull` returns `null` for a missing value. So **every row of the live
Script Answers report shows a blank agent**, and will until this is fixed. That
is not a hypothetical consequence; it is a deployed screen reading a field
nothing has ever written.

### How far back it goes

| Evidence | Says |
|---|---|
| Oldest deployed bundle still on 181, `index.js.bak-20260902-190359`, file date **13 Aug 2026** | already declares `fullName` |
| campaign-api source repo (`bitbucket.org:mycountry/campaign-api`), whole history | `fullName` since the initial commit, 31 Aug 2026 |
| Frontend repo, `git log -S"fullName:" -- src/` across **all** branches | one hit, and it is `getInitials(fullName: string)` in `src/lib/utils.ts`. **No frontend code has ever sent `fullName` inside a disposition.** Control: the same search for `queueDisposition` in the same file returns real commits, so `-S` is working. |

So: since at least 13 August the server has wanted `fullName` and no client has
ever sent it.

---

## 2. Which side should change — and why it is neither of the two that were offered

The brief framed this as writer-versus-schema. Measuring the middleware chain
turned up a third fact that settles it, and rules out one of the two options
outright.

### Every gate in front of the save, named

| Hop | What runs |
|---|---|
| `POST /api/call-queue/notes-disposition/save` (default-api, `routers/callQueueRoute.js` md5 `e409dee03a3ed6bf5bbe3fd772c090f4`) | `AuthMiddleware` → `catchErrors(saveCallNotesDisposition)`. The controller forwards `request.body` **verbatim**. No Joi at the gateway. |
| `POST /api/campaign/notes-disposition/save` (campaign-api, `./src/routes/api.ts` line 138) | `Auth_1.Auth` → **`Validator(notesDispositionSaveValidation,'body')`** → `asyncHandler(callNoteDispositionSave)` |
| `Auth` | reads the `x-user-*` headers the gateway sets and leaves `req.user` = `{company_uuid, user_uuid, role, first_name, last_name, username, email, extension, domain, connectionTenant}` |
| `Validator` | `await schema.validateAsync(req[property])` and **discards the result**, so Joi can reject a request but never rewrites the body the handler sees |

### The Joi schema is the deciding fact

`notesDispositionSaveValidation` declares:

```js
disposition: Joi.object({
    _id: required, disposition: required,
    name: required, extension: required, uuid: required,
    createdAt: required,
})
```

A Joi object rejects unknown keys by default. Run against the **live joi 17.13.4
on 181**:

```
what the live browser sends today              ACCEPTED
if the browser were changed to schema names    REJECTED 422: "disposition.name" is required
                                                           | "disposition.uuid" is required
                                                           | "disposition.fullName" is not allowed
                                                           | "disposition.user_uuid" is not allowed
CONTROL missing required `source`              REJECTED 422: "source" is required
CONTROL invented top-level key                 REJECTED 422: "zzznotafield" is not allowed
```

Two controls rejected, so an ACCEPT means something.

**Changing the browser to send `fullName`/`user_uuid` would 422 every wrap-up
save on the platform.** It would also need a frontend release, and `main` is 13
commits ahead of what is serving — that release carries the owner's sign-up
rewrite with it, which is the money path and the exact reason the `catalog.ts:155`
label fix was deferred on 19 Sep.

### Which shape do the stored documents actually use?

**Neither.** The agent's name is simply absent.

| Question | Answer | How it was established |
|---|---|---|
| How many writers are there? | **One.** `callNoteDispositionSave`. | `grep -rl "call_notes_with_disposition" /var/www/prod/*/dist` → exactly one file, `campaign-api/dist/src/index.js`. Control: the same search for `zzznotamarkerxyz` → 0 files. Inside campaign-api, the only other uses are reads (`CampaignRepository` line 5591, `CallScriptRepository` line 790, `dispositionReads` line 335). |
| Could a document hold `name` inside `disposition`? | **No.** Mongoose removes it before the update leaves the process. | Leg 3. |
| Could a document hold `fullName`? | **Only if some client ever sent it.** None ever has, and the validator would have rejected it anyway. | The history table above, plus the Joi run. |

So renaming the schema field to `name` would orphan nothing *in this collection*
— but it would break the live `fullName` reader in the Script Answers report,
and it would leave the platform with the same field spelled two ways in two
collections. Nothing is gained.

### The change made

**Map the wire's names onto the storage schema's names, on the server, at the one
place that writes them.**

```js
const textOf = (value) => (typeof value === "string" ? value.trim() : "");
const callerFullName = [textOf(userData?.first_name), textOf(userData?.last_name)]
    .filter(Boolean).join(" ").trim()
    || textOf(userData?.username) || textOf(userData?.email);
const namedDisposition = (() => {
    const given = requestData?.disposition;
    if (!given || typeof given !== "object" || Array.isArray(given)) return given;
    const out = { ...given };
    const agentName = textOf(out.fullName) || textOf(given.name) || callerFullName;
    const agentUuid = textOf(out.user_uuid) || textOf(given.uuid) || textOf(userData?.user_uuid);
    if (agentName) out.fullName = agentName;
    if (agentUuid) out.user_uuid = agentUuid;
    return out;
})();
```

and one field changes from `disposition: requestData.disposition` to
`disposition: namedDisposition`.

Why this and not the alternatives:

- **The wire contract does not move**, so no 422, no frontend release, no risk to
  the sign-up path.
- **Every client is fixed at once** — the browser and the separate React Native
  mobile app, which is in its own repository and also posts here.
- **Nothing is renamed**, so nothing stored is orphaned, and the two live readers
  (`CallScriptRepository`, and CC-3's `queueWrapupSummary` caveat) start working
  without being touched.
- **The authenticated caller is the last resort.** The gateway already proves who
  is calling; a client can no longer fail to attribute a label by omission.
- **It is a no-op for a client that already speaks the schema's names**, so if the
  browser is ever tidied up it costs nothing.

### What was deliberately NOT changed

| Thing | Why |
|---|---|
| `campaign_number.disposition`, written 40 lines later in the same method | It is declared `type: Object` — untyped, never cast, so it has always stored `name` and `uuid` intact. Its readers (`dispositionName` in `LeadOutcome`, used by `CallStatistics`, `Compliance` and `LiveCall`) expect that shape. Normalising it too would orphan real data. **The patcher refuses to apply if that line's count changes.** |
| `notesDispositionSaveValidation` | It is the published wire contract, and `name`/`uuid` being required is what stops an unattributable label being saved. |
| `AgentDispositionSchema` | Renaming a stored field for no gain. |
| `src/hooks/use-disposition-save.ts` in the frontend | Correct as it stands. Changing it would be rejected by the validator. |

**A side effect worth knowing:** because `campaign_number.disposition` keeps
`name`, a **campaign** call's agent name does survive on the lead row. A **queue**
call sends no `campaignNumberId`, so that block never runs and the name is lost
completely. The total loss is on queue calls; on campaign calls a copy survives
somewhere else. That is why the symptom shows up first in the queue wrap-up read.

---

## 3. How much data is already affected?

### The share: all of it

Every `disposition` in `call_notes_with_dispositions`, in every tenant, has no
agent name. That is not a sample — it follows from there being one writer, that
writer casting through a schema that removes the key, and no client ever having
sent the key the schema wants. Only `extension` was ever stored.

### The absolute number: not measured here, and this is why

Counting it needs a Mongo connection. `mongosh` on 181 answers `db.adminCommand({ping:1})`
but refuses `listDatabases` without authentication, and reading the credentials
out of `/var/www/prod/campaign-api/.env` was **refused by this environment's
policy** (the same boundary the earlier CC-13 work hit). I stopped there rather
than working around it.

**The nearest measured figure already on the board** is CC-16's, taken with DB
access in a previous session: `call_notes_with_dispositions.wrap_up_start_time`
set on **0 of 308 documents across 62 tenants**. So the collection held about
**308 documents across 62 tenants** at that point. That is the whole collection,
not only the rows carrying a disposition, so the disposition-bearing subset is
**308 or fewer**.

(The collection name is plural on disk: `ModelLoader` registers the model as
`call_notes_with_disposition` with two arguments, so mongoose pluralises it. The
CC-16 evidence used the plural name too, which corroborates it came from the real
collection.)

**To get the exact number**, run, read-only, with credentials:

```bash
mongosh "<campaign-api connection string>" --quiet \
  --file backend-patches/campaign-api/disposition-agent-name/count-affected.mongo.js
```

It reports, per tenant and in total: rows with a disposition (the positive
control), how many lack `fullName`, how many have it, how many store the agent
under the legacy `name` key, and how many could be backfilled from their own
note. From the code, the expected answer is `missing_name == with_disposition`,
`have_name == 0`, `legacy_name_key == 0` — **anything else means a second writer
exists and the reasoning above needs revisiting.**

### Is a backfill worth asking for?

**My recommendation: no, not as a piece of work on its own — but say yes to one
free part of it if the owner wants it.**

- The names were never written anywhere, so there is nothing to copy from for most
  rows. A backfill cannot invent them.
- There is **one** partial source. A row that also carries a **note** already has
  the agent's name and id, because `NoteEntrySchema` declares `name` and
  `user_uuid` and the browser sends exactly those — the same document that lost
  the name in one field kept it in another. For those rows, `disposition.fullName`
  can be copied from `notes[last].name`, safely, with no guessing. The count
  script's `recoverable` column says how many that is.
- At a ceiling of 308 documents platform-wide, even the best case is a small
  number of historical rows, and the wrong extension→person guess on a reassigned
  extension is exactly the error we are fixing.

So: **ship the fix, run the count, and only then decide.** If `recoverable` comes
back as a meaningful number, a backfill from the notes is a ten-line script and
worth asking about. If it is near zero, there is nothing to ask for.

---

## 4. Part (b) — wrap-up durations. Sized, not built.

Confirmed still true. The queue payload in the deployed browser sends
`wrap_time_sec` and does **not** send `wrap_up_start`/`wrap_up_end`. The
repository writes `wrap_up_start_time: requestData?.wrap_up_start || null`, so
both timestamps are null on every queue row — which is exactly what CC-16
measured: **0 of 308**.

**Out of scope, as the brief directed, and it should stay out.** CC-16 owns it.
Sizing, for the Phase 2 list:

| | |
|---|---|
| Where the clock would have to start | When the call ends and the agent enters wrap-up. The browser knows this, but so does the switch, and the two disagree by seconds. |
| Why it is not a small change | Recording it properly means writing on the **call path** — FreeSWITCH/ESL or the queue picker on `127.0.0.1:9006`, which already receives a `wrapup-end` post from this very method. That is a VoIP change with real risk, in the VoIP engineer's lane, not this one. |
| The cheap-looking option, and why it is a trap | The browser already sends `wrap_time_sec`. Storing that would give a duration tomorrow — but it is a **countdown snapshot taken on the agent's own machine**, not a measured interval, and it would silently become the number a supervisor manages people by. A wrong number that looks right is worse than the honest `null` CC-3 returns today. |
| What CC-3 does meanwhile | Returns `null`, never `0`, and states the reason in its `caveats` field. That stays correct after this fix; only the *agent-name* caveat becomes stale, and it becomes stale in the safe direction (too pessimistic). |

**One follow-up this fix creates:** once deployed, CC-3's caveat *"Agents are
identified by extension only…"* is no longer true for new rows. It is emitted
unconditionally. Correcting it is a second dist patch on the same file and is
**not** included here, because CC-3 is another builder's row and changing its
output text without them is the thing the one-builder-per-feature rule exists to
stop. Recorded as owed, and now carried on the board as **CC-18**, assigned to CC-3's
owner rather than to this row.

**One correction to the wording recommended above.** Scoping the caveat by deploy
date was this row's suggestion; measuring it is better, and CC-18 carries the
measured version instead. The aggregation in `queueWrapupSummary` never reads
`fullName`, so a `named` accumulator on the existing `$group`, emitting the caveat
only when `namedRows < rowsCounted`, needs no hardcoded date, matches the idiom of
the two caveats either side of it, and can be deployed **before** this row — with
no named rows it behaves exactly as it does today. A date-stamped sentence has to
wait for this deploy and has to be edited if the date moves.

---

## 5. What was built, and the proof

Everything is under
`/home/ucaas/mycountrymobile-web/backend-patches/campaign-api/disposition-agent-name/`.

| File | What it is |
|---|---|
| `patch_disposition_agent_name.py` | the patcher. `--check` is the **default** |
| `rollback_disposition_agent_name.sh` | `--check` default; proves its own undo |
| `deploy.sh` | `--check` default; `--apply` and `--reload` are separate flags |
| `verify-live.sh` | the behavioural proof, for after deployment. **It writes.** |
| `count-affected.mongo.js` | read-only count, for whoever has DB credentials |
| `tests/disposition-agent-name.test.cjs` | 26 checks, run against the patched bytes |
| `README.md`, `SOURCE-TWIN.md` | how to run it; what the source twin needs |

### Anchoring

Anchored on the real compiled bytes from 181, not on a source tree — the
campaign-api checkout on 215 is behind production (board P0-16) and carries 24
uncommitted files of another builder's dialler work.

| | |
|---|---|
| Anchor | `let notesDispositionUpdate = {\n … company_uuid … disposition: requestData.disposition,\n` — asserted to occur **exactly once** |
| Control, absent | an invented anchor string, asserted **0** times |
| Control, present | the `campaign_number` write line, count asserted **unchanged** after patching |

### Idempotence, proven

Run against a byte-identical copy of the live bundle:

```
md5 before  : b3638aed96c30ddef3a8bd8ba9a29397
anchor      : present exactly once
node --check: PASS
APPLIED   backup: …bak-dispositionagentname-20260920-031246
md5 after   : 2d160752c889ca949276b69f3b1078c9

=== SECOND RUN ===
ALREADY APPLIED (marker 'mcm:disposition-agent-name:v1' present); md5 unchanged: 2d160752c889ca949276b69f3b1078c9
backups created: 1
```

Second run is a no-op, md5 unchanged, exactly one backup. Backup and rewrite
happen in the same operation, so there is no window where only one exists.

### Dry run against the real live bundle on 181 — nothing written

```
target      : /var/www/prod/campaign-api/dist/src/index.js
md5 before  : b3638aed96c30ddef3a8bd8ba9a29397
control     : an invented anchor occurs 0 times (must be 0)
control     : campaign_number write present 1 time(s) (must be >= 1)
anchor      : present exactly once
node --check: PASS
md5 after   : 2d160752c889ca949276b69f3b1078c9 (predicted)
CHECK ONLY - nothing written.
```

The predicted md5 matches the local run exactly, which also proves the local
copy and the live file are the same bytes.

### Rollback, proven bit-for-bit

```
--check (default)  : CHECK ONLY — nothing changed.
--apply            : restored md5 b3638aed96c30ddef3a8bd8ba9a29397
                     PROVEN: marker gone, control 'notes-disposition/save' still found 3 time(s), md5 == backup
run again          : marker not present — already rolled back. Nothing to do.
```

The restored file is byte-identical to the original live bundle.

### Tests — 26 checks, all passed

The mapping code is **lifted out of the patched bundle**, not retyped, and then
run through the real mongoose schema cast. The controls that make it mean
something:

| Control | Result |
|---|---|
| an impossible ObjectId must throw `CastError`, or the cast is not running | PASS |
| the extension, which always survived, still does | PASS |
| the wrap-up code itself is unchanged | PASS |
| the incoming payload is **not mutated**, so the lead-row write is unaffected | PASS |
| a second, different call keeps its **own** agent and its own code | PASS |
| the live browser payload still passes the validator | PASS |
| an invented key **is** rejected by the validator (so the pass above means something) | PASS |
| sending the schema's names **is** rejected 422 (why the browser was not changed) | PASS |
| **before/after: WITHOUT the patch the name is lost — the suite can see the defect** | PASS |
| **before/after: without the patch the extension still survives, so the loss is specific** | PASS |

Run them with:

```bash
node backend-patches/campaign-api/disposition-agent-name/tests/disposition-agent-name.test.cjs \
     <patched-bundle.js> <unpatched-bundle.js>
```

The second argument is the before/after control. Without it a pass no longer
proves the assertions can see the defect at all.

### Frontend gate — run, and reported honestly

No file under `src/` was changed by this work, so the frontend is untouched.
`npm run build` was run anyway. Two of its three stages passed; the third could
not run, for a reason that is nothing to do with this change:

| Stage | Result |
|---|---|
| `npm run test:core` | **PASS** — "Core regression gate passed against freshly compiled source" |
| `tsc -b` | **PASS** — 0 `error TS` in the whole run |
| `vite build` | **✓ 5795 modules transformed**, then `EACCES: permission denied, rmdir '/home/ucaas/mycountrymobile-web/dist/assets'` |

The failure is the last step, emptying the output directory. `dist/` and
`dist/assets` are owned by **`root:root`** (19 Sep 13:52) and this session runs
as `ucaas`. That is board **P0-8**, it predates this work, and it would stop any
frontend build by this user regardless of what was changed. It was left alone
rather than chmod-ed around, because changing the ownership of the deploy output
is a production action, not a build fix.

So: **do not read this as "the build passes".** Read it as: the compiler and the
regression gate pass, and the bundler cannot write its output as this user.

---

## 6. Deploying it — the Change Card

> **What:** one change in one file on the API server, so the person who picks a
> call label is saved along with the label.
> **Why:** right now their name is thrown away every time. A supervisor reading
> back who labelled a call sees a number, and the Script Answers report the owner
> deployed yesterday shows a blank agent on every row.
> **Where:** server 181 (`104.194.8.181`), `campaign-api` only. Not the website.
> Not the phone system.
> **Customer effect:** none they can see straight away. New labels start carrying
> the name. Old ones do not change.
> **Risk:** low for the change; **medium for the restart.** `campaign-api` also
> runs the outbound dialler, so restarting it is customer-visible and should be
> done in a quiet window.
> **Testing:** 26 offline checks passed, including a before/after control.
> A live behavioural test is written and waiting (`verify-live.sh`).
> **Saving:** committed as `48d193e` and **pushed to GitHub** on its own branch,
> `cc13/disposition-agent-name` (remote SHA verified equal to local). It is not
> on `rescue/deployed-source` — see below.
> **Release:** **ready to deploy — not deployed.** Awaiting the owner, per
> occasion, as BUILD-SCOPE §4a requires.

### Where the work is saved, and why not on the usual branch

Committed locally as **`48d193e`** on `rescue/deployed-source`, touching ten
files and nothing else — the eight files of the patch, this document, and the
CC-13 board row.

Pushing it to `rescue/deployed-source` on GitHub was **rejected as
non-fast-forward**, and it was not forced. The branch has genuinely diverged:

| | |
|---|---|
| On the remote, not here | 5 commits — `f9a8cdf` CC-10 deployed, `27bcfeb` board sync, `d2647ba` CC-9 deployed, `aa7bb95` the bad number closed, `8b8f3dc` occupancy |
| Here, not on the remote | 2 commits — `48d193e` (this work) and `9f9cf52` (`fs-xml-api`, already present when this session started; not mine) |

Those five are other agents' deploys. Merging or rebasing them is not this
session's job, and the non-root commit workaround is explicitly **not proven for
merges** (WORKING-AGREEMENT §9). So the work was pushed to its own named branch
instead:

```
origin refs/heads/cc13/disposition-agent-name = 48d193e62967be466c239870422adeb3a6bef1a8
local  HEAD                                    = 48d193e62967be466c239870422adeb3a6bef1a8
```

Backed up off this disk, nothing forced, nobody's work touched. Whoever
reconciles `rescue/deployed-source` should pick it up from there.

### The live verification, and its one sharp edge

`verify-live.sh` is the real proof, and it **writes**. It saves two wrap-up
labels on numbers beginning `+99900000013…` — country code 999 is unassigned, so
no real call can produce them and no real row can be overwritten. Re-running
upserts the same two rows rather than accumulating.

**It must not be run with a real, on-duty agent's token.** The save also posts
`wrapup-end` to the queue picker on `127.0.0.1:9006` carrying the token holder's
extension, which can make a live agent available for a call they are not ready
for. Use a verification account that is signed out of every queue.

Its controls:

1. a number never written returns **0 rows** — so a row found later is real;
2. the **note's** name survived, as it always has — the field in the *same
   document* that was never broken. If that is missing, the read is broken, not
   the patch, and the script stops;
3. the extension survived, and the wrap-up code is unchanged;
4. **then** the assertion: `disposition.fullName` and `disposition.user_uuid`
   came back;
5. a **different** call carries its own agent, not the first one's, and the first
   call is re-read afterwards and is unchanged.

A 422 anywhere is treated as a validator refusal that never reached the handler,
and is reported as such rather than as a failure of the fix — the Q-2 lesson.

---

## 7. Questions for the owner

1. **May we deploy this to 181?** It is one file in `campaign-api`, and the
   restart is the customer-visible part. My recommendation: yes, in a quiet
   window, with the rollback script to hand.
2. **Do you want the exact count of affected records?** It needs a Mongo
   connection this session was not permitted to make. My recommendation: run the
   read-only count script once, because the `recoverable` column is what decides
   whether a backfill is worth anything at all.
3. **A backfill of the old records?** My recommendation: **not yet.** Ask again
   after the count. The names were never saved, so only rows that also carry a
   typed note can be recovered, and the whole collection is around 308 rows.

---

## 8. Honest limits of this work

- **Not deployed.** Nothing on 181 was modified. Every run against it was
  read-only or piped to `node`/`python3` over stdin.
- **No live Mongo read.** The exact number of affected documents is stated as a
  ceiling from CC-16's earlier measurement, not measured here. The policy
  boundary was respected, not worked around.
- **The live behavioural test has not been run**, because running it means
  writing to a tenant and the deploy has not been approved.
- **The source twin is written but not applied**, because the file it belongs in
  is one of 24 uncommitted files in another builder's checkout. See
  `SOURCE-TWIN.md`.
- **This row is CLAIMED, not CONFIRMED.** The builder does not confirm their own
  work.
