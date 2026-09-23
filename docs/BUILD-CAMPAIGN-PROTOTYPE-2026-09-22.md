# Build brief — the Campaign prototype's New and Improved items

**Date:** 22 September 2026. **Source:** the Campaign prototype
(`docs/prototypes/campaign-prototype.html`, live at
`https://unified.mycountrymobile.com/reports/campaign-prototype.html`) and the
feature inventory behind it. **Continues** `docs/BUILD-OUTBOUND-CAMPAIGN-2026-09-21.md`
(items B1–B3, G1–G6, D1–D8, R1–R4) — **read that first**; its ground rules, its
"where everything lives" table and its "do not rebuild" list all apply here
unchanged. This brief adds items **P1–P17** and only cross-references the
earlier IDs where the prototype overlaps them.

Status words per `docs/WORKING-AGREEMENT.md`: OPEN → CLAIMED → TESTED →
CONFIRMED → MERGED → DEPLOYED → LIVE VERIFIED. A builder reports CLAIMED or
TESTED, never CONFIRMED.

---

## 1. Ground rules — in addition to §1 of the 21 Sep brief

1. **B1 gates everything in this brief.** Nine days of dialler source exist only
   in the running bundle on 181 (`/var/www/prod/campaign-api/dist/src/index.js`).
   Build from the mirror before B1 is done and you delete live features. Also:
   after ANY campaign-api bundle install, re-apply the duty-grace dist patch
   before restarting (see the `agent-workday-model` skill, "Deploy rule").
2. **campaign-api restarts take the whole dialler down.** Batch patches, restart
   once, prefer `pm2 reload campaign-api`, check `docker exec mcm-freeswitch
   fs_cli -x "show calls count"` first, and pick a quiet moment. (Same rule the
   owner set for default-api on 22 Sep.)
3. **One honesty pattern.** A control whose consumer is not in the same batch
   wears the existing "Coming soon" chip
   (`src/pages/auto-dialer/campaign/add-edit-campaign/settings-and-permission/index.tsx:33`).
   Never a second pattern, never a silent switch.
4. **Merge on shared records.** `dialerSetting` and `settings` on the campaign
   document: merge by key (the 21 Sep brief, rule 6). Company settings: by
   section (`src/lib/company-defaults.ts`, `company-settings-api.ts`). Queue
   settings: `readRouting` merge. Never read-modify-write the whole object.
5. **Every new Mongo field needs model AND repository** (strict schemas drop
   unknown keys silently). Read with a default; old documents will not carry it.
6. **Roles are strings under the hood; never rename one.** New capabilities get a
   permission key checked by one `requirePermission(key)` helper per backend;
   the frontend only hides what the server refuses.
7. **No reference-product names in the product** — not in UI text, code,
   comments, commit messages or migration names. This brief and the prototype's
   feature map are the only places they may appear.
8. **The dead second console** (`src/components/running-campaign-outer/index.tsx`
   and `campaign/agent-running-campaign/`) is to be **deleted**, not extended
   (21 Sep brief §7). Every agent item below lands in the dialpad path
   (`src/components/dialpad/components/dialpad-campaign-*.tsx`) or the
   workspace (`my-campaigns-list-standalone.tsx`).

---

## 2. Where the prototype's items live

| Area | Files (frontend unless stated) |
|---|---|
| Campaign list | `src/pages/auto-dialer/campaign/index.tsx`, `start-preflight.tsx`, `src/lib/campaign-preflight.ts`, `campaign-edit-locks.ts`, `campaign-pause-notice.ts` |
| Wizard | `src/pages/auto-dialer/campaign/add-edit-campaign/{basic-info,agents-list,settings,settings-and-permission,inbound,review}/index.tsx`, `consts.ts`, `src/lib/campaign-timers.ts`, `campaign-wizard-tabs.ts` |
| Live board | `src/pages/auto-dialer/campaign/campagin-summary/index.tsx`, `tab-{contacts,attempts,settings,history}.tsx`, `src/lib/campaign-dial-log.ts`, `campaign-live-activity.ts`, `campaign-history.ts` |
| Lists / DNC / scripts / dispositions | `src/pages/leads/**`, `upload-contacts.tsx`, `src/pages/auto-dialer/{dnc,call-scripts,dispositions}/` |
| Agent workspace and dialer | `src/components/running-campaign-outer/my-campaigns-list-standalone.tsx`, `src/components/dialpad/components/dialpad-campaign-{overview,contact-card,skip-panel,idle-workspace,lead-details}.tsx`, `dialpad-ended-screen.tsx`, `src/lib/{campaign-auto-join,campaign-join-state,campaign-leave,campaign-callback,agent-work-list,wrapup-rule,agent-duty,agent-day}.ts` |
| Company settings | `src/pages/admin-settings/company/company-campaign-timers.tsx`, `company-break-reasons.tsx`, `src/lib/break-reasons.ts` |
| Routes and guards | `src/router/index.tsx` (campaign block ~1769–1946), `src/router/protected-route.tsx`, `src/hooks/rbac` |
| Engine | `campaign-api/src/services/dialer/{DialerEngine,pacing,CampaignLiveState,areaCodeTimezone}.ts` on the `feat/outbound-dialer` mirror (`215:/home/ucaas/UCAAS/mcm-repos/campaign-api`) — **after B1** |
| Campaign record | `campaign-api/src/models/CampaignModel.ts` (`dialMethod`, `dialerSetting{preview_time, ringing_agent_time, wrapup_time, max_ring_time, default_retry_period(+_type), max_attempt_per_record, agent_contact_limit, answering_detection_machine, auto_answering}`, free-form `settings`), routes in `campaign-api/src/routes` (`list, upsert, delete, detail, analytics, change-state, member-based, member-leads, active/list, template/*, lead/validate-assignment`) |
| Switch | `181:/opt/fs-xml-api-1.2.5/dialplan_service.py`, `campaign_connect.py`; `esl-manager` for conference and eavesdrop; patches via `backend-patches/<service>/apply-*.sh` |
| Reports | `src/pages/auto-dialer/{campaign-logs,compliance,disposition-logs}/`, `campagin-summary/*` panels, `src/lib/agent-day*.ts` |

---

## 3. Items already briefed on 21 Sep — do not re-brief, just note the prototype's extra

| Prototype item | Existing ID | What the prototype adds |
|---|---|---|
| Agentless mode, disconnect message | **D1** | The wizard card copy and the list "Mode: Agentless"; nothing new to build |
| Wrap-up code mappings (contact/number uncallable, right party, business outcome) | **G4** | Two more flags: **schedules callback** and **adds to DNC list**; the outcome table on the Calling rules step (P7 below is only the UI and reporting on top of G4) |
| Contact-list filters and sort | **D5** | Read `ContactGroupModel.filterCriteria` first, as D5 says |
| Sequences | **D6** | The Sequences tab and the "always running" flag it needs (P4) |
| National DNC registry scrub, more than one source | **D7** | The three-tab DNC screen |
| Line ceiling, inbound protection, attempt caps | **G1–G3** | Shown on the Calling rules step; nothing new |
| Dead reports, wrap-up time, regulator report | **R1–R3** | P14 extends them |
| Voicemail drop file per campaign; transfer a machine to a flow | dev-spec §3 "Voicemail drop — GAP (Phase 2)" | The "When a machine answers" picker |

---

## 4. Phase A — the role split. Everything visible to agents depends on it.

### P1 — Agent / Supervisor / Admin are three jobs
**Class:** gap (both roles see the same campaign menu today).
**Today.** Every `/campaign/*` route is guarded by `campaign.action.view` only;
`/my-campaigns` has no guard; campaign-api has `add / pause / summary /
intercept` keys and a `RequireAdmin` with an `x-user-role` header fallback.
**Build.**
- Server: one `requirePermission(key)` helper in campaign-api; keys
  `campaign.view.list`, `campaign.manage` (create/edit/delete), `campaign.run`
  (start/pause/stop/recycle), `campaign.supervise` (live board, set duty, end
  wrap-up, end call, listen/whisper/barge), `campaign.pace` (P3),
  `campaign.rules` (P4), `campaign.reports.{own,team,all}`. Remove the
  `x-user-role` fallback first (it lets a client claim a role).
- Roles → keys: Agent = none of the above except `reports.own`; Supervisor =
  `view.list, run, supervise, pace, reports.team`; Admin = all.
- Frontend: the campaign sub-menu renders from the keys the server returned
  (`src/pages/auto-dialer/sidebar/index.tsx`); agents get Workspace, Callbacks
  (P12), My day (P14) only. Route guards in `src/router/index.tsx` use the same
  keys.
**Data.** Permission strings on the role document, exactly as the existing
`campaign.action.*` keys are stored; no new collection.
**Test.** Sign in as an agent: `/campaign/all-campaigns` redirects to the
dashboard and `POST campaign/change-state` returns 403. As a supervisor: the
list opens, Start works, the wizard's Save returns 403. Control: an admin still
saves. Evidence names the host (181) and the response code.

### P2 — Supervisor live actions: listen, whisper, barge; occupancy per campaign
**Class:** gap. Depends on P1 and on the esl-manager conference patch
(`50ed1861`, not installed on 181 as of 21 Sep).
**Today.** Live board offers "End call" and "End wrap-up" (both answer "not
installed on the server yet" on a 404). The Monitoring switch in the wizard is
labelled "Coming soon" and does nothing.
**Build.** esl-manager gains `monitor-call {uuid, mode: listen|whisper|barge,
supervisor_ext}` using the switch's eavesdrop application; campaign-api exposes
it under `campaign.supervise`; the live board's Calls-in-flight and Agents tabs
get the three buttons; the wizard's Monitoring switch becomes the campaign-level
on/off for them (its "Coming soon" chip is removed **in the same batch**, not
before). Occupancy = (on call + wrap-up) ÷ (on call + wrap-up + free on duty),
per agent per campaign, from the existing duty history rows.
**Data.** No new stored fields; monitoring on/off already lives at
`settings.monitoring` (read it with a default).
**Test.** On a real campaign call, a supervisor presses Listen and hears both
parties; Whisper is heard by the agent only (customer confirms silence); Barge
is heard by both. Control: an agent's session gets 403 on the same call. Agents
tab shows an occupancy that matches a hand calculation from the duty rows.

### P3 — Change pace without pausing
**Class:** gap. Depends on B1 (engine source).
**Today.** Mode, lines, calls per agent and the abandon cap are read at start;
changing them means pause → edit → start, and the mode cannot change at all.
**Build.** `POST campaign/pace {campaignId, lines?, calls_per_agent?,
abandon_cap?, dialMethod?}` under `campaign.pace`; the engine re-reads these
four on its next tick; mode changes allowed only between the paced modes
(progressive ↔ predictive ↔ power) and to preview; cap changes obey the clamp
(lower allowed, higher refused — 21 Sep brief §7). Each change writes a history
row (P8). The live board's "Pace controls" card is the UI.
**Data.** Same `dialerSetting` keys, merged by key.
**Test.** With the campaign running, lower calls per agent from 1.8 to 1.6; the
live dial log shows the new ratio within two ticks and no call is dropped.
Control: an increase of the abandon cap above the country cap is refused with
the existing reason text.

---

## 5. Phase B — the objects a campaign points at

### P4 — Rules (conditions → actions), and the "always running" flag
**Class:** gap. Depends on P3 (its actions are pace changes) and D6 (sequence
on/off actions).
**Build.** New collection `campaign_rules` in campaign-api:
`{ _id, companyId, name, enabled, appliesTo: [campaignId] | {all:true, mode?},
condition: {kind: progress|agents_on_duty|valid_attempts|contacts_attempted|
right_party|business_outcome|time_of_day|day_of_week|date|run_time|wait_time,
op, value, window?}, action: {kind: turn_on|turn_off|recycle|set_mode|
set_lines|set_calls_per_agent|set_priority|set_abandon_cap|change_queue|
sequence_on|sequence_off|notify, value?}, frequency: each|once_per_day,
lastFiredAt, createdBy }`. A scheduler in campaign-api evaluates enabled rules
every 60 s from the live board's numbers (`CampaignLiveState`) and the contact's
zone for time conditions; every firing writes a history row (P8) naming the
rule. Campaign document gains `settings.always_running: boolean` (no end date;
required for sequences and time rules). Screens: the Rules tab on the list and
the Rules & sequences page from the prototype.
**Test.** Rule "progress ≥ 90 % → set mode preview" on a campaign at 89 %: no
change; drive one more contact to completion: mode flips within 60 s and the
history shows "rule <name>". Control: the same rule disabled does nothing.

### P5 — Contactable time sets, per time zone
**Class:** gap. Today one window per campaign (team hours) plus the called
country's legal hours judged in the lead's local time — correct, keep it (21 Sep
brief §7); this adds per-zone windows for a campaign that calls several zones.
**Build.** Collection `contactable_time_sets`: `{ _id, companyId, name,
zones: {[iana_zone]: {mon:[start,end], … sun}} }`. Campaign gains
`settings.contactable_time_set_id`. The engine's per-lead window check
(`areaCodeTimezone.ts`) consults the set after the legal window: a contact whose
zone is missing from the set is **held** with reason `outside_time_set`, shown
in the contact list's hold reasons (`src/lib/campaign-contact-words.ts`).
Scheduled callbacks are exempt (P12). Screen: Lists & DNC › Contactable times.
**Test.** Set Asia/Dubai to 09:00–20:00 and a Dubai contact at 20:30 local: the
Contacts tab shows "Held: outside contactable times · until 09:00"; a Kolkata
contact in window is dialled. Control: remove the set from the campaign and
the Dubai contact is dialled.

### P6 — Contact lists: typed phone columns, time-zone column, unique ID, append, download
**Class:** gap, partly overlapping D5 (filters). Do D5's read-first step.
**Today.** Upload maps `firstName, lastName, email, phone, skill, consent`;
one phone per contact; zone derived from the number; export per group.
**Build.** Upload mapping UI (`src/pages/leads/upload-contacts.tsx`) with a
column → meaning table: up to 5 phone columns each with a type (cell, work,
home, other); optional `timezone` column (IANA or the product's country list)
that beats derivation; optional `external_id` used as the upsert key on
**Append**; other columns kept as list columns (already stored and shown to
the agent). `ContactModel` gains `phones: [{number, type, uncallable}]` while
keeping `contact.phone` as the primary for every existing reader; `tz`,
`external_id`. **Append** = upload into an existing group with upsert on
`external_id`, allowed while a campaign uses it. **Download** = the group with
each contact's attempts and last outcome (extends `export-contacts.tsx`).
Engine: "try the contact's other numbers before retrying the first" (Retries
card, prototype) reads `phones[]`.
**Test.** Upload a 3-row file with `cell, work, tz, customer_id`; the Contacts
tab shows two numbers per row and the given zone. Append a file with one
changed row and one new row: counts go 3 → 4 and the changed row updates.
Control: a file without `customer_id` appends as new rows (today's behaviour).

### P7 — Outcome table on the Calling rules step, callback and DNC flags (on top of G4)
**Class:** UI + two flags over G4. Build G4 first.
**Build.** The disposition table on the wizard (Code · Skip reason · Contact
uncallable · Number uncallable · Right party · Business outcome · Schedules
callback). `DispositionModel` gains `schedules_callback` and `adds_to_dnc` next
to G4's fields; when an agent picks a disposition with `adds_to_dnc` the number
goes on the personal DNC list with source "agent coded"; `schedules_callback`
opens the callback scheduler in wrap-up (already exists) and makes the callback
required to finish. Agent-side feedback in wrap-up: "mapped as right party ·
success: the campaign will not dial her other numbers".
**Test.** Pick "Do not call" on a real call: the number appears under DNC with
source "agent coded" and the contact is `ATTEMPT_LIMIT_EXHAUSTED`/uncallable.
Control: "Interested" adds nothing to DNC.

---

## 6. Phase C — the campaign list and the live board

### P8 — Copy, Recycle, Force stop, bulk pause; history of starts, pauses, stops and rule actions
**Class:** gap (the History tab says today "the platform keeps no log of starts,
pauses and finishes").
**Build.** campaign-api: `campaign/copy {id, name}` (deep copy minus results and
status); `change-state` gains `RECYCLE` (every contact back to callable, results
kept — differs from "Reset results", which also zeroes the figures) and
`FORCE_STOP` (COMPLETED + hang up every in-flight leg with hangup cause
`CAMPAIGN_FORCED_OFF`, coded as a system disposition); `change-state` accepts an
array for bulk pause. New collection `campaign_events`: `{campaignId, at, who
(user|rule|system), what: start|pause|stop|complete|recycle|force_stop|
pace_change|rule_fired|number_restored, detail}`; the History tab reads it
alongside the setting-change rows it already shows.
**Test.** Start, pause, recycle, force-stop a test campaign: four rows in
History with the right actor. Control: a Refresh press writes no row.

### P9 — The campaign number goes back on its own when the campaign stops
**Class:** regression of intent, gap stated in the UI
(`inbound/index.tsx:138`: "it does not go back on its own when the campaign
stops — put it back yourself"). The previous rule is already stored at
`settings.inbound.previous_business_hours`.
**Build.** On `change-state` → COMPLETED (and FORCE_STOP), if
`settings.inbound.route_number` is on, restore the DID's routing from
`previous_business_hours` through the same call the wizard uses to re-route,
then write a `number_restored` event (P8). Remove the warning sentence from the
Inbound step **in the same batch**.
**Test.** Route a number to a test campaign, stop the campaign, call the number:
it reaches its previous destination; the History tab shows "number restored".
Control: a campaign with `route_number` off writes no event.

### P10 — Health alerts
**Class:** gap. Depends on P8's events.
**Build.** The live board already computes health labels
(`HEALTH_LABEL`, keep them — 21 Sep §7). Add an alert row when health stays in
`Waiting for agents` / `At the line limit` / `Over the abandon cap` for 5 min,
when the list is < 5 % remaining, or when a number is flagged (P13): a bell
count in the header (`campaign-live-stats` socket already carries the board),
the "Health alerts" tab on the list, and a `notify` action available to P4.
**Test.** Set every agent off duty on a running campaign: within 5 min the
bell shows 1 and the tab lists "Waiting for agents · 5 min". Control: a healthy
campaign shows nothing.

---

## 7. Phase D — the agent's side

### P11 — Wrap-up rules that say they do nothing must do something
**Class:** inert control (`call-queue/constant.ts:117–123`: "no skip action
yet", "not in effect, gives no wrap-up", "behaves the same as above").
**Build.** In `src/lib/wrapup-rule.ts` and `dialpad-ended-screen.tsx`:
`OPTIONAL` gets a "Skip wrap-up" button that finishes with outcome
"unlabelled (skipped)"; `AGENT_REQUESTED` shows no timer and a "Start wrap-up"
button on the ended screen, otherwise goes straight to the next contact;
`MANDATORY_FORCED_TIMEOUT` closes the screen at 0:00 even with a note being
typed (the note is saved first). Update the five option labels to drop the
bracketed disclaimers.
**Test.** Set each rule on a test campaign and end one call under each: the
screen behaves as the label says. Control: `MANDATORY` still never closes on
its own.

### P12 — Callbacks & work list; callback policy
**Class:** gap (pieces exist: scheduling in wrap-up, `DialpadWorkList`,
`src/lib/campaign-callback.ts`, `agent-work-list.ts`).
**Build.** Agent page `/campaign/callbacks` (P1 key `reports.own`): one list of
promised callbacks, missed calls to return and follow-ups, with Due / Today /
This week / Done, "Call now" (dials with the campaign's caller ID and counts
against the campaign), "Move", "Take it" (claim an unattended callback).
Campaign gains `settings.callbacks: {owner: promiser|anyone, remind_minutes,
handover_after_minutes, exempt_from_hours: true}` (wizard step Inbound &
callbacks). Engine: a callback whose owner is off duty at due time + handover
minutes is offered to the team; callbacks ignore contactable times and P4
rules. End shift (`agent-duty.ts`) warns about callbacks due today and offers
"hand them to the team".
**Test.** Schedule a callback for +3 min, sign the agent out: at +3 min +
handover it appears on a second agent's list; taking it dials with the
campaign number. Control: with `owner: promiser` and no handover minutes it
stays with the first agent.

### P13 — Small agent and admin additions
Each is one file and one test; batch them.
- **Schedule instead** (preview card, `dialpad-campaign-contact-card.tsx`):
  opens the existing scheduler without calling; the lead becomes
  `CALLBACK_SCHEDULED`. Test: the Contacts tab shows the callback time.
- **Pause / resume recording** during a call (`dialpad` in-call bar): esl-manager
  `record-pause {uuid}` using the switch's record pause; the recording has a
  silent gap. Test: play the file; the paused seconds are silent. Control: an
  unpaused call has none.
- **Caller name (CNAM)** on the Campaign step: stored at
  `settings.caller_name`; passed as the outbound caller-ID name. **Needs the
  carrier to confirm CNAM is honoured** — owner question first. Until then the
  field wears the "Coming soon" chip.
- **Number reputation / auto-rotate-out**: per-number answer rate is already in
  `CampaignNumberTable`; add `numbers.flags[]` on the campaign filled by an
  admin (manual flag) now, by a carrier feed later; a flagged number leaves the
  rotation pool. Test: flag a number; the next 20 attempts use the other one.
- **External mode** (`dialMethod: EXTERNAL`): preview card with the number and
  "I dialled it" / "Skip"; no call is placed by the platform; wrap-up as normal.
  Test: a contact is completed with no row in the attempts log and a note
  "dialled externally". (Dev spec §1 "Manual / one-at-a-time touch dialling".)
- **Precise progressive**: engine flag `settings.pacing.precise` — reserve the
  agent before dialling. Test: with 1 agent, at most 1 leg is ever ringing.

---

## 8. Phase E — proof and reporting (extends R1–R3)

### P14 — Reports the prototype shows
**Class:** gap / partial. R1–R3 first.
**Build.**
- **Agent report grouped by campaign** (the panel footer today says "no report
  groups it by campaign yet"): campaign-api `report/agents {campaignId?, range}`
  from `campaign_call_logs` joined to the duty history; columns per prototype
  (calls, connects, talk, avg call, wrap-up avg, skips, callbacks kept,
  occupancy, on duty, breaks with over-allowance).
- **Performance summary/detail**: attempts, reached, connect, right party
  (G4), abandon, machine, talk, success/neutral/failure (G4), records left;
  hour-by-hour per campaign.
- **My day** for agents (P1 key `reports.own`) from the existing agent-day
  reports (`src/lib/agent-day*.ts`) — mostly a page over data that exists.
- **Scheduled exports**: add campaign summary, compliance per number and agent
  report to the existing Reports › Scheduled.
**Test.** Two agents on one campaign for an hour: the agent report's calls per
agent sum to the campaign's attempts; occupancy for an agent who took no
break and one 5-min call in 60 min reads ~8 %. Control: an agent not on the
campaign has no row.

### P15 — Real calls through every new path
The auditor, not the builder. Nothing in this brief is finished until: a
supervisor has listened, whispered and barged on a real campaign call (P2); a
rule has changed a running campaign's pace (P3, P4); a contact was held by a
contactable time set and released (P5); a callback was handed to a second
agent (P12); the campaign number went back on its own (P9). Each with the
UTC time and the host the evidence came from.

---

## 9. Do not rebuild these (in addition to the 21 Sep list)

- The **preview countdown that returns the lead to the pool** and never dials
  for the agent — a deliberate decision (ledger N-8). Keep.
- **Skip reasons = dispositions the admin ticked** — keep the model; P7 only
  adds columns beside it.
- **Auto-join, ring ownership per tab, the leave dialog, the duty axis and break
  reasons** — live since 9–14 Sep. Keep.
- **The campaign health vocabulary and the abandon-cap clamp** (21 Sep §7).
- **The country calling-rules card** on the Calling rules step and the "both
  windows must be open" rule — P5 adds a third window, it does not replace
  these.
- **The Start preflight** — keep; P8's bulk pause does not need a preflight.

---

## 10. What I did not verify

Observed: every frontend file named above was opened during the inventory of
22 Sep (labels quoted from source); the campaign record shape, routes and the
absence of a rules/sequence collection were read in the campaign-api mirror at
`/home/ucaas/UCAAS/mcm-backend/campaign-api` on 215.

Not verified, and it matters:
1. **The engine files** (`DialerEngine.ts`, `pacing.ts`, `CampaignLiveState.ts`)
   were not opened — they live on the `feat/outbound-dialer` mirror the 21 Sep
   brief names, and B1 says the running bundle is nine days ahead of it. P3–P5
   and P13's engine flags are designed against the 21 Sep description, not the
   code.
2. **The esl-manager eavesdrop path** (P2) and **record pause** (P13) were not
   traced; the switch supports both applications, the service wiring was not
   checked.
3. **No Mongo document was read** (credentials not used); field names for
   `settings.*` follow the frontend's writes, which were read.
4. **Dialpad's help pages block automated reading**; their part of the
   prototype comes from search excerpts and the project's 8 Sep research
   (`docs/campaign-feature-reference/_research`).
5. **Nothing here has been proven with a call.** P15 exists for that.

---

## 11. Suggested order

| Order | Items | Branch | Why |
|---|---|---|---|
| 0 | **B1** (21 Sep) | as named there | Gates every engine item |
| 1 | **P1** | `feat/campaign-roles-split` | Everything an agent sees depends on it; server keys first |
| 2 | **P9, P11, P13 (Schedule instead, External)** | `fix/campaign-honest-controls` | Small, each removes a stated gap or an inert control |
| 3 | **P8** | `feat/campaign-lifecycle-actions` | Events collection that P3, P4, P9, P10 write to |
| 4 | **G4 → P7** | `feat/campaign-outcome-mappings` | The dialler finishing on its own |
| 5 | **P3, P2** | `feat/campaign-supervise` | Needs B1 and the esl-manager conference patch installed |
| 6 | **P6, P5** | `feat/campaign-lists` | Read D5's `filterCriteria` before P6 |
| 7 | **P12** | `feat/campaign-callbacks` | Agent value; needs P1's key |
| 8 | **P4, D6, P10** | `feat/campaign-rules` | Last of the definitions; needs P3 and P8 |
| 9 | **P14** | `feat/campaign-reports` | After R1–R3 |
| 10 | **P15** | — | The auditor |
