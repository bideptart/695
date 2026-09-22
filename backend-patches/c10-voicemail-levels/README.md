# C10 — voicemail at every level it belongs at

Built 21 September 2026. **Status: TESTED. Nothing in this package has been
applied, installed, restarted or run on any live host.** Deploy is not approved.

§6.1 of `docs/SECTION-06-DEVELOPER-SPEC-2026-09-21.md` lists six voicemail
settings across four levels. This package is the server and switch half of
closing that. The browser half is on the same branch under `src/lib/voicemail-*`
and `src/components/mcm/`.

---

## What is in here

| File | Installs at | What it does |
|---|---|---|
| `src/group_mailbox.py` | `/opt/fs-xml-api-1.2.5/group_mailbox.py` | which mailbox a group's unanswered call lands in, and whose greeting plays |
| `src/voicemailPinRules.js` | `dist/lib/voicemailPinRules.js` | the PIN rule, resolved company → office, checked in one place |
| `src/voicemailGrants.js` | `dist/lib/voicemailGrants.js` | configuring a mailbox and listening to it, as two keys |
| `src/voicemailRetentionRules.js` | `dist/services/voicemailRetentionRules.js` | retention per mailbox, and the legal hold that beats it |
| `patchers/patch_fs_xml_api_group_mailbox.py` | `dialplan_service.py` | the DEPARTMENT branch prefers the group's own mailbox |
| `patchers/patch_default_api_voicemail_pin_policy.py` | `dist/middlewares/VoicemailPinPolicy.js` | the office level, and rules beyond length |
| `patchers/patch_default_api_voicemail_listen_grant.py` | `dist/routers/mediaRoute.js` | one more guard, for voicemail audio only |
| `patchers/patch_default_api_retention_sweep.py` | `dist/services/RetentionSweepService.js` | the purge asks each message's own mailbox |
| `bundles/default-api-c10.bundle` / `.patch` | — | the default-api SOURCE commits, from my own worktree at base `97553ab` |
| `live/` | — | the exact bytes every patcher was written against, with their md5s |
| `tests/group_mailbox_test.py` | — | C10 test 3 and its control, 29 assertions |
| `tests/patcher_contract_test.py` | — | all four patchers, 80 assertions |

Both test files are registered in `npm run test:core`
(`scripts/test-core-regressions.mjs`). They are Python because what they test is
Python; `python3` is a hard requirement of the gate, not a soft one.

---

## The live bytes these were written against

Read from **181** (`ssh mcm-api-new`, 104.194.8.181) read-only on
**21 September 2026**. `live/MD5SUMS` holds these, and every patcher refuses a
file whose md5 is not its own.

| File on 181 | md5 |
|---|---|
| `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `22be917025c0fb7b5d84f815a3f76630` (**re-cut 21 Sep 16:52 UTC**, AUDIT D-11) |
| `/var/www/prod/default-api/dist/middlewares/VoicemailPinPolicy.js` | `770c85807b8ffa8b64c5a41bccf8a172` |
| `/var/www/prod/default-api/dist/routers/mediaRoute.js` | `460c4100ae346bbf650509a31f8d818e` |
| `/var/www/prod/default-api/dist/services/RetentionSweepService.js` | `a5a6899d99ba40c902a0b7999b9c4db6` |

**AUDIT D-11 — THE SWITCH PIN WAS ALREADY DEAD ONCE.** Another session patched
`dialplan_service.py` on 181 at **14:02:59 UTC on 21 September**, so the
`390acb43…` this package first pinned stopped matching the same day it was cut.
The group-mailbox patcher now pins today's bytes AND carries `--accept-md5`,
which every other switch patcher in the chain already had. **On deploy day every
pin in this package is re-cut**: read the file, run the chain, and give each
patcher the hash the PREVIOUS step printed. That is not a blanket override —
every anchor is still exact and the required-marker check is untouched by it.
`exercise/run-switch-chain.sh` does the whole thing on local copies.

**Where the group-mailbox patch sits in the chain.** Step **3.5**: after
`switch/c14-switch-policy-parity` (which is what puts the `voicemail` key on the
department record — this patcher now REFUSES with exit 3 if its marker is
absent) and before the two C12 packages. Run locally on today's bytes, the chain
produces `871cb888…` → `4fee6366…` → `688521d7…` → **`996deef8…`**, and the
fully chained file compiles.

**The live dist is ahead of every repository.** These patchers are written
against the bytes above and not against any source tree. If an md5 has moved,
re-read the file and re-cut the anchors; do not force a patch onto a file
nobody has looked at.

## The source side, and where it is not

**default-api has source, and it is in `bundles/`.** Two commits on
`c10/voicemail-levels-20260921` over base `97553ab` in a worktree of
`/home/ucaas/UCAAS/mcm-repos/default-api`: a BACKUP commit of three
deployed-only files that had never been committed at all
(`VoicemailPinPolicy.ts`, `RetentionSweepService.ts`, `companySection.ts`), and
then the change. Exported as a bundle and a patch because these repositories
cannot be pushed from 215.

**Where the two disagree, the deployed bytes are what runs.** The source is
visibly behind: the deployed `VoicemailPinPolicy.js` carries a `/^\d+$/` digits
test, a `|| 4` fallback and different refusal wording that the TypeScript never
had, and the deployed `mediaRoute.js` registers `/default/:type/:file_name`
before the greedy pattern while the source does not.

**The switch has no source at all.** `/opt/fs-xml-api-1.2.5` is Python;
`mcm-repos/fs-xml-api` is a different, Go program. So `src/group_mailbox.py` in
this package IS the source for the switch half — there is no twin to keep in
step, and the dialplan edit is patch-only by necessity rather than by choice.

---

## What each patch changes, and what it deliberately does not

### 1 · `patch_fs_xml_api_group_mailbox.py`

**Today.** The DEPARTMENT branch (`dialplan_service.py:5670-5674`) hands the
group's failover to `person_after_ring_actions`, which deposits to
`route["value"]` and plays `greeting_file_for` → `person_record`. A department
has no row in `users`. So a caller who reaches an unanswered department hears
some *person's* greeting, or — with no failover set — the number's own no-answer
rule, which on most accounts is the account owner's mailbox.

**After.** The group's own mailbox wins over its failover. The deposit is filed
under the group's own extension and the greeting is the group's own recording,
then the company default, then the stock prompt. A group with no mailbox falls
through to exactly the route that runs today; an empty answer is never a hang-up.

**An extension is refused, not half-built.** `voicemail_inbox.py:54-57` returns
`[]` for an empty extension, `mwi.py:209` excludes those rows from the sweep, and
`mwi.py:50` returns `""` for the SIP address. A message with no
`vm_target_extension` is stored and then invisible forever.

**Done since the audit (D-5, D-12).** The office rung is no longer dead at its
call site. `department_record` now selects `ring_groups.site` — a text column
holding `{"label","value"}` whose value is a central `sites.uuid`, present in
all 83 tenant schemas — and normalises it onto the record as `site_uuid`. The
greeting ladder reads the office's greetings through
`site_policy_section(company_uuid, site_uuid, "voicemail_pin")`, the same office
section C10's other office rungs use. `site_policy_sections` holds 0 rows
platform-wide, so the ladder answers exactly as it does today; the difference is
that the rung is alive rather than hard-coded to `None`, and it starts working
the day an office greeting is saved.

**Also done (D-12).** A department can now BE given a mailbox. It is stored at
`ring_groups.forward_call_actions.voicemail`, written by the Departments editor
(`src/lib/department-mailbox.ts` and the Greeting & notification step), and its
extension goes through C12's own `checkExtension` rather than a second set of
rules. Absent stays absent: a department that never touches the control is
stored byte-identically to today.

**NOT DONE — MWI for a group mailbox.** This was missing from this list and the
audit was right to say so. A person's message-waiting indicator keys on
`users.extension`; a department has no `users` row, so telling a phone that a
department's mailbox has a new message needs a second subscriber source AND a
rule for who is told. The spec says the listen-grant holders, and that grant is
minted by another lane. So the screen's promise — "only the people named here
may play them back", plus a notification that follows the same list — **has no
notification half**, at either level, and nothing in this package pretends
otherwise.

### 2 · `patch_default_api_voicemail_pin_policy.py`

**Today.** `VoicemailPinPolicy.js:58` is the whole rule: digits, and a length
window whose minimum comes from `company_policies.voicemail.min_pin_length` —
the company only. §9.3: the middle level of the voicemail cascade does not exist
in practice.

**After.** The target person's row is read first, for its `site_uuid`; the rule
resolves company → office, nearest level winning; and **repeats, sequences and
length** are checked. The refusal carries its own sentence and names the level
that set the rule.

**CORRECTED (AUDIT D-1). This paragraph used to say "repeats, sequences, expiry
and lockout are checked as well as length". Two of those four are checked by
NOTHING** — not at set time and not at entry. On 181: `grep -rln
"lockout_attempts|expiry_days|pin_expires"` over the live dist → **0 files**,
CONTROL `min_pin_length` → **4 files**; `grep -nE "lockout|attempts|expiry"` on
`/etc/freeswitch/scripts/verify-voicemail-pin.lua` → **0**, CONTROL `pepper` →
**7**. `pinHasExpired()` and `pinIsLockedOut()` existed, were correct, and were
called by their own test file and nothing else; both are deleted. A stored
expiry or lockout value is still READ — an admin's saved number is not silently
discarded — but `describePinPolicy` now says a change every N days "is saved
here, but nothing asks for it yet" and a lock after N tries "but nothing counts
the tries yet, so no mailbox locks". No control promises either.

**ONE RULE, NOT TWO (AUDIT D-1).** C10 test 1 requires an office to be able to
except itself *downwards*: company 6, office 4, person in that office held to 4.
`resolveRequiredPinLength`, `describeRequiredPinLength` and
`pinMinimumDivergence()` implemented and explained the opposite — strictest
wins, under which that test cannot pass — and **none of the three had a consumer
anywhere in `src/` outside its own test file**. All three are deleted. Nearest
wins is the only minimum-length rule on the platform now, and
`describePinRequirement()` is the sentence a screen shows: "At least 4 digits —
set by the Head office office." `useCompanyPolicy` resolves it through that one
rule and the person's Voicemail PIN card reads it, so an office exception
finally reaches the screen where somebody types a PIN. `resolvePinRule` is NOT
a second length rule and stays: it resolves the LOCK over a ladder.

**Not done.** The switch still judges PIN strength from the company minimum
alone (`dialplan_service.py:1912-1942`), and `verify-voicemail-pin.lua` compares
an MD5 and nothing else. So an office exception governs where the PIN is **set**
and not yet where it is **entered**.

### 3 · `patch_default_api_voicemail_listen_grant.py` — **SKIPPED-BY-DESIGN**

> **NOT APPLIED IN STAGE 1, 22 September 2026, and the reason is an outage.**
> The guard below is a bare `RequirePermission`: it has **no `scopeMode()` and
> reads no `*_ENFORCE` variable**, so unlike `RecordingScopeGuard` and unlike
> `c10-voicemail-access`'s `VoicemailScopeGuard` there is no report mode and no
> switch to soften it. And the key it asks for is minted nowhere. Measured on
> **181**, `mycountrymobile_db.role_features`, 51 rows:
> `permission LIKE '%mailbox_listen%'` → **0**;
> `permission LIKE '%voicemail%'` → **0**;
> *positive control* `permission LIKE '%reports%'` → **24**. The control proves
> the query shape works, so the zeros are real. Applying this and reloading
> would refuse **every voicemail playback for every customer on the platform**.
>
> **Precondition to un-skip:** step 1 below — the role-tree migration has minted
> `voicemail.action.mailbox_listen` (or `voicemail.action.listen`; the guard's
> partner module accepts either) somewhere it is allowed to land, and it has
> been read back from the database with the same positive control. The owner's
> standing decision is that no role migration runs on 181, so this cannot be
> un-skipped there today.
>
> **Nothing is left unguarded by the skip.** `c10-voicemail-access` guards the
> same one route — `mediaRoute.get("/:uuid/:type/:file_name")`, where
> `catchErrors)(getMediaFile)` appears exactly once — with
> `VoicemailScopeGuard("listen", "file")`, report-first, and five more routes
> besides. The route-by-route table is in
> `docs/RELEASE-CANDIDATE-RC2-2026-09-21.md` §3 Step 8. The key half is not lost
> either: `voicemailScope.mayListenKey()` reads both spellings and folds the
> grant into `decideVoicemailAccess`, behind `VOICEMAIL_SCOPE_ENFORCE`.
>
> **The skip is re-insertable and that is proved, not asserted.**
> `scripts/prove-deploy-chains.sh` still applies this patcher in the main
> ladder (`b00e2893` → `c6c9abae`) and separately proves the position the skip
> creates on a copy (`c10-voicemail-access` at `b00e2893` → `f1f503c2`). Putting
> the rung back needs no pin re-cut.

**Today.** `mediaRoute.js:27` gates on `reports.action.call_recording_listen`
only `when` the media type is `"recording"`. `voicemail` is a separate media
type (`mediaOwnership.js:32`), takes the short-circuit at
`PermissionGuard.js:129-130`, and `MediaController.js:244` then checks only that
the company uuid in the path is the caller's. Same company, same audio.

**After.** One more guard beside the existing one, asking
`voicemail.action.mailbox_listen` when the type is voicemail. The recording
guard keeps its key, its `when` and its place.

**Not done, and measured.** These voicemail routes ask for no key at all today
and this package does not touch them — the wiring lane
`origin/security/c2-recordings-wiring-20260921` owns that shape of change:

| Route | Declared at | State |
|---|---|---|
| `POST /api/tenant/report/call-list` | `tenantRoute.js:34` | no key; scoped only by extension, never by mailbox |
| `POST /api/tenant/local-call-list` | `tenantRoute.js:33` | no key, and no ownership test of any kind |
| `POST /api/tenant/report/history/:uuid` | `tenantRoute.js:46` | no key; `where {sipcall_id, is_deleted}`; returns `recording_file_url` |
| `DELETE /api/tenant/report/call-list/delete/:uuid` | `tenantRoute.js:45` | no key, no ownership test |
| `POST /api/tenant/voicemail/action(s)` | `tenantRoute.js:70-72` | no key |

**The per-mailbox list is recorded, not enforced.** `mayListen` requires the key
AND the mailbox's own list; this route has a file name rather than a mailbox, so
only the key half is enforced here. The browser says exactly that through
`LISTEN_GRANT_PENDING_NOTE`.

### 4 · `patch_default_api_retention_sweep.py`

**Today.** One rule and one hold per company
(`RetentionSweepService.js:90, :116, :136, :199`). §9.4: a company cannot say
"the contact centre keeps messages for a year, everyone else for thirty days."

**After, for voicemails only.** The company's whole picture is read once —
offices, departments, people, holds — four queries per company rather than four
per message. Selection uses the **shortest** retention anybody set, because the
company's own cutoff cannot see a level below it that keeps *less* and those
rows would never reach the batch. `vm_target_extension` joins the SELECT. Each
row is judged against its own mailbox, and every skip carries its reason into
the summary and into `retention_sweep_log`.

**Call recordings are byte-for-byte unchanged**, including their own
company-wide `legalHoldFor` check.

**Fail closed, everywhere.** A missing table contributes nothing; a query that
fails for any other reason becomes a company-wide hold for voicemails. The
existing comment on `legalHoldFor` is the rule this follows.

**Dry run stays the default.** `RETENTION_SWEEP_MODE` on 181 is `dry-run`
(`.env:107`), so this job deletes nothing today and this patch does not change
that. What it changes is that the dry-run report is now worth reading before
anybody ever does. **Never run this job by hand.**

**Corrected since the audit (D-13).** `ring_groups` (departments) and `users`
(people) ARE read — **at the columns that exist**. The first cut of this package
selected `ring_groups.settings` and `ring_groups.site_uuid`, and NEITHER column
exists in any of the 83 tenant schemas on 181 (`information_schema` returns them
in 0 schemas, against a control of 83 each for `extension` and
`forward_call_actions`). The resulting `Unknown column` was swallowed by a
predicate meant for a missing table, so the department rung read as "this
company has no departments" AND the fail-safe never fired. The reader now uses
`forward_call_actions` and `site`, and `noSuchTable()` matches ONLY
ER_NO_SUCH_TABLE / 1146 — every other error holds.

**Corrected since the audit (D-2).** The people query had no `deleted_at IS
NULL` and no `ORDER BY`, so the last row for an extension won arbitrarily. On
181 there are 4191 rows with an extension and 150 live ones, and every duplicate
extension belongs to a soft-deleted person — so a deleted person could shadow a
live DEPARTMENT. Live rows only now, with an explicit `OWNER_PRECEDENCE`, and
two LIVE holders of one extension make that mailbox **contested**: it is held,
nothing is purged from it, and the report says which two claim it.

**THE HOLD TABLES DO NOT EXIST (D-3), AND THAT NOW STOPS EVERYTHING.** Neither
`voicemail_legal_holds` (C10's new per-mailbox table) nor `retention_policies`
(the **pre-existing company-wide** one the live sweep has always read) exists in
any schema on 181: `information_schema.tables` returns 0 rows for both
`%retention%` and `%hold%`, against a control of 4 rows for `%voicemail%`. So
the company legal hold the Retention screen has always offered **has never held
anything**. A missing hold table is now UNKNOWN, never "no holds", so until
`migrations/2026-09-21-voicemail-holds.sql` is deployed this sweep **holds every
company's voicemails** rather than purging them under a hold nobody can see.
That migration is additive, idempotent, reversible and **HAS NOT BEEN RUN**.

**On the Company › Data retention screen** the sentence "Nothing is removed
while a legal hold is set" is now feature-detected. Until the table is there the
card says a hold cannot be placed yet and that the nightly cleanup holds
everything instead. Absent means not available, the same rule the listen and
routing capabilities use.

**Still not done.** A contact centre's queue lives in MongoDB and is not read by
this snapshot, so a queue mailbox resolves at the office or company level. The
`build/governed-writers-20260921` lane chains after this patch and adds that
reader; its retest needs D-13 fixed first, which it now is.

---

## Deploy order

**Nothing here may be applied without the owner's explicit approval.** When it
is approved, the order is set by what each patch depends on.

```
  1. c1-role-model            mints voicemail.action.mailbox_listen in the role
                              trees. WITHOUT THIS, step 4 refuses every
                              voicemail playback for everybody.
  2. c4 office-policy         the office level has to be able to SAVE before
                              anything reads it. site_policy_sections held 0
                              rows platform-wide on 21 Sep.
  3. c5-settings-resolver     the shared resolver and its server twin.
  ---- C10 starts here ----
  4. patch_default_api_voicemail_pin_policy.py     needs 2 and 3
  5. patch_default_api_retention_sweep.py          needs 2; restart required
  6. patch_default_api_voicemail_listen_grant.py   SKIPPED-BY-DESIGN in Stage 1
                              (22 Sep 2026). It needs 1, and 1 has not run
                              anywhere; see section 3 for the measurement and
                              the precondition to un-skip it.
  7. patch_fs_xml_api_group_mailbox.py             independent of 1-6
  8. c13 routing_options                           may go before or after 7;
                                                   they touch different
                                                   branches of the same file,
                                                   so whoever goes second
                                                   re-reads the md5 first
  9. the frontend build                            after 4-7, never before
```

Steps 4, 5 and 6 all patch `default-api` and share one restart. Step 7 patches
the switch and needs its own.

**Steps 7 and 8 both edit `dialplan_service.py`.** Whichever is applied second
will find a different md5 and will refuse, which is correct. Re-read the file,
re-cut that patcher's anchors, and re-run its contract test before applying.

## The patcher contract, in full

Every one of the four holds all of this, and
`tests/patcher_contract_test.py` asserts all of it — 100 assertions against
local copies of the real live bytes.

| | |
|---|---|
| `--check` is the default | it reads and reports; **no new file appears anywhere under the target root**, not only at the file it would patch. `PYTHONDONTWRITEBYTECODE` is set so a stray `__pycache__` beside a live service cannot happen, and `py_compile` writes its cfile into a temporary directory |
| `--apply` | writes the backup **in the same operation, before** the change; `node --check` / `py_compile` the result before it replaces anything; restores the backup if the new file it installs does not parse |
| a foreign file | **exit code 3**, not 1 — "this is not the file I was written for" is a different answer from "I broke", and a deploy script has to tell them apart without reading English |
| idempotence | a second `--apply` finds the marker, changes nothing, writes no second backup |
| `--rollback` | **two phases, both checked**: the BACKUP's own md5 before a byte moves (exit 3 if it is not the file this patcher replaced), and the RESTORED file's md5 against the backup's afterwards, plus the marker proven gone |
| no hand steps | nothing in this package asks anybody to edit a file, copy a line or run a command that is not in a patcher |

## Rollback

Each patcher takes `--rollback`. It restores the newest backup of its own
prefix, **verifies that backup's md5 first**, removes the file it installed, and
refuses to claim success if its marker is still in the file or if the restored
bytes are not the backup's.

```
python3 patchers/patch_default_api_voicemail_pin_policy.py     --rollback
python3 patchers/patch_default_api_retention_sweep.py          --rollback
python3 patchers/patch_default_api_voicemail_listen_grant.py   --rollback
python3 patchers/patch_fs_xml_api_group_mailbox.py             --rollback
```

Roll back in the reverse of the apply order, then restart. A rolled-back file
still runs the patched code until the process is restarted — a patch on disk is
not a patch in the running process.

## The live pairs an auditor should run after a deploy

Each one names the host. Each has a control, and **the control is the test**.

1. **PIN cascade.** Set the company minimum to 6 (Company › Policies). Save a
   `voicemail_pin` office policy with `pin_policy.min_length = 4` for ONE office.
   For a person in that office, `POST /api/user/update/:uuid` with a four-digit
   PIN → **200**. *Control:* the same call for a person in a **different** office
   → **422**, with `min_pin_length: 6` and `pin_rule_source: "company"`.
   **Run the SAME pair against `POST /api/auth/update-user-setting` as well**
   (AUDIT D-8): `VoicemailPinPolicy` is mounted on TWO routers — `userRoute.js:52`
   and `authRoute.js:104` — and a middleware that is right on one mount and wrong
   on the other is exactly the shape this programme keeps finding. The patcher
   patches the middleware file, so one edit governs both; that is the claim this
   second pair checks. **And confirm the PIN is actually CHANGING**: the
   unchanged-PIN bypass sits above the policy check, so re-saving an existing
   weak PIN returns 200 under any rule. Evidence host: 181.
2. **Retention.** Company retention 30 days; a department's
   `forward_call_actions.voicemail.retention` 365 days — **that path, not
   `settings.voicemail.retention`, which is a column that does not exist**
   (D-13). Run the sweep in **dry run** and read the report: a 31-day-old
   message in that department is **not** in the "would remove" list. *Control:*
   a 31-day-old message in a personal mailbox **is**. Also make a duplicate
   extension deliberately — one live person and one live department on the same
   number — and check the report holds that mailbox and names both claimants
   (D-2). **The legal-hold leg cannot be run until
   `migrations/2026-09-21-voicemail-holds.sql` is deployed** (D-3); before that
   the report will say it is holding everything for this company, which is the
   correct answer and not a fault. Evidence host: 181. **Never switch
   `RETENTION_SWEEP_MODE` to `apply` to test this.**
3. **Department mailbox.** Give a department an extension, switch its mailbox on
   in Departments › Greeting & notification, and choose its own recording. Call
   its number with every member signed out. The caller hears the **department's**
   greeting. (Before this lane there was no writer at all, so this test needed a
   hand-edited `ring_groups` row — D-12. There is one now, and it needs
   c14-switch-policy-parity applied first or the mailbox can never switch on.) *Control:* it is not the account owner's, and
   `call_history.vm_target_extension` for that message is the **department's**
   extension, not a person's. Evidence host: 181, and a real phone call.
4. **Two grants.** A person with configure and not listen:
   `GET /api/media/<company>/voicemail/<file>` → **403**. *Control:* the same
   call by somebody holding `voicemail.action.mailbox_listen` → **302** to the
   audio. Evidence host: 181.

**A zero proves nothing without a control of the same shape.** Every pair above
is two calls that differ in exactly one thing.

## One thing that is in the browser and is NOT a server change

**Which clock a retention date is shown in.** `retentionTimezone` in
`src/lib/voicemail-retention.ts` follows C13's order — the object's own, then
`sites.timezone` for its office, then the company's, then the server's — and it
is used for the SENTENCE a person reads, never for the arithmetic.

The arithmetic is deliberately timezone-free and stays that way. The running
sweep compares `start_stamp` against `now - days * 86400 * 1000`
(`RetentionSweepService.js:110`), and a day is 86,400,000 milliseconds in every
timezone. Moving the browser to a local-midnight boundary would put it out of
step with the job that actually deletes the file. Asserted in
`tests/voicemail-retention-cascade-test.cjs` §6 so nobody "fixes" it later
without reading why.

## What an auditor should NOT accept

- A patcher's `--check` output as evidence that anything is installed.
- A file mtime newer than the process start time as evidence that the process is
  running the new code. Compare them; the process must be newer.
- Any claim about the retention sweep that does not name
  `RETENTION_SWEEP_MODE`.
- Any claim about the listen grant that does not show the **200/302 control** as
  well as the 403.
