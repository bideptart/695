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
| `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `390acb4386a1696ad8fb7ade24bd4449` |
| `/var/www/prod/default-api/dist/middlewares/VoicemailPinPolicy.js` | `770c85807b8ffa8b64c5a41bccf8a172` |
| `/var/www/prod/default-api/dist/routers/mediaRoute.js` | `460c4100ae346bbf650509a31f8d818e` |
| `/var/www/prod/default-api/dist/services/RetentionSweepService.js` | `a5a6899d99ba40c902a0b7999b9c4db6` |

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

**Not done.** The office rung of the greeting ladder. The switch has no office
greeting read until C4 lands, and a rung that silently did nothing would be
worse than an honest gap.

### 2 · `patch_default_api_voicemail_pin_policy.py`

**Today.** `VoicemailPinPolicy.js:58` is the whole rule: digits, and a length
window whose minimum comes from `company_policies.voicemail.min_pin_length` —
the company only. §9.3: the middle level of the voicemail cascade does not exist
in practice.

**After.** The target person's row is read first, for its `site_uuid`; the rule
resolves company → office, nearest level winning; and repeats, sequences, expiry
and lockout are checked as well as length. The refusal carries its own sentence
and names the level that set the rule.

**Nearest wins, not strictest.** C10 test 1 requires an office to be able to
except itself *downwards*: company 6, office 4, person in that office held to 4.
`src/lib/voicemail-pin-policy.ts`'s `resolvePinRule` implements the opposite
(strictest wins) for the lane T rollout screens and is left untouched. The
disagreement is written down in both headers and surfaced by
`pinMinimumDivergence()`.

**Not done.** The switch still judges PIN strength from the company minimum
alone (`dialplan_service.py:1912-1942`), and `verify-voicemail-pin.lua` compares
an MD5 and nothing else. So an office exception governs where the PIN is **set**
and not yet where it is **entered**.

### 3 · `patch_default_api_voicemail_listen_grant.py`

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

**Not done.** A contact centre's queue lives in MongoDB and is not read by the
snapshot, so a queue mailbox resolves at the office or company level.
`ring_groups` (departments) and `users` (people) are read. A `voicemail_legal_holds`
table does not exist yet; a missing one reads as no per-mailbox hold.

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
  6. patch_default_api_voicemail_listen_grant.py   needs 1, or it refuses all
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
   Evidence host: 181.
2. **Retention.** Company retention 30 days; a department's
   `settings.voicemail.retention` 365 days. Run the sweep in **dry run** and read
   the report: a 31-day-old message in that department is **not** in the "would
   remove" list. *Control:* a 31-day-old message in a personal mailbox **is**.
   Then place a hold and re-run: the report says `legal hold on mailbox <ext>`.
   Evidence host: 181. **Never switch `RETENTION_SWEEP_MODE` to `apply` to test
   this.**
3. **Department mailbox.** Give a department an extension, a mailbox and its own
   recording. Call its number with every member signed out. The caller hears the
   **department's** greeting. *Control:* it is not the account owner's, and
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
