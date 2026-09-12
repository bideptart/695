# Present → Working: the tests only a person can run

Written 10 Sep 2026. Each row below is BUILT (code, router, switch) but has no proof from a
real call, a real device or a real third-party account. Run the section, keep the evidence,
and move the audit row from PRESENT to WORKING only when the Expected AND the Control both
came out as written. Anything else is a NOT WORKING with the evidence attached — not a retry.

Conventions
- "Console" = the phone console at `/phone` (three columns: call list, stage, side panel).
  Transfer/park/merge live on the stage's control row: `Mute · Hold · Transfer · Add · Merge ·
  Keypad · Record · Park · Speaker · Script · Members · End call`.
- "My Phone" = `/admin-settings/account/phone` (`/settings/phone` redirects there).
- "Queue" = `/admin-settings/phone/queues/<id>/<tab>`, tabs `general | settings | after-call |
  members | routing | audio`.
- Router decisions: `journalctl -u fs-xml-api -f` on the switch box. The router caches a
  person's rules and company hours for 60 s — wait a minute after saving a rule.
- Call rows: `/reports/call-history` (columns Date · From · DID · To · Status · Duration) and
  the console call list (chips All · Inbound · Outbound · Missed). Rows are written by
  `/opt/cdr-ingest.py` on a 10 s timer; `journalctl -u cdr-ingest.service` shows the write.
- Two test people are assumed throughout: **Agent 1** (ext 1000, browser) and **Agent 2**
  (ext 1001, browser or desk phone), plus one **outside mobile** whose number you know.
- Use test destinations that cannot reach a real person: UK `+44 20 7946 0958` (Ofcom
  reserved drama range) for a call that should be refused; a number you own for anything
  that should connect.

---

## 3.4 Warm (attended) transfer — consult, complete; consult, cancel

Setup: Agent 1 and Agent 2 signed in to the console; the outside mobile.
Steps
1. Mobile dials Agent 1's number; Agent 1 answers in the console.
2. Agent 1: `Transfer` → search "1001" → `Ask first`. Banner reads
   `Asking <Agent 2> first. The caller is on hold.`
3. Agent 2 answers; the two agents talk. Agent 1 presses `Complete transfer`.
4. Repeat 1–3 with a fresh call, but at step 3 press `Cancel, back to caller`.
Expected: (3) mobile is talking to Agent 2, Agent 1's leg has ended, mobile heard hold music
during the consult. (4) mobile is back with Agent 1 within 2 s; Agent 2's leg ends.
Control: same call, `Transfer now` (blind) — no consult, Agent 2 rings straight away. If the
attended path fails and the blind path works, it is the REFER/Replaces path, not routing.
Evidence: `journalctl -u kamailio | grep "dropping unauthorized"` must show NOTHING new (the
5 Sep fix); FreeSWITCH log lines for the REFER with `Replaces`; two call-history rows per
call; a screenshot of the consult banner.

## 3.9 Three-way / conference — add a third party, merge, everyone hears everyone

Setup: as 3.4.
Steps
1. Mobile calls Agent 1; Agent 1 answers.
2. Agent 1: `Add` (sheet title becomes `Add to call`) → pick Agent 2 → `Add now`. Mobile
   goes on hold, Agent 2 rings and answers.
3. Agent 1 presses `Merge` (tooltip `Merge two calls into a conference`).
4. Each party says their name in turn.
Expected: after (3) all three hear each other; `Members` lists three; mobile's hold music
stopped at the merge. Hanging up Agent 2 leaves mobile + Agent 1 talking.
Control: before pressing Merge, confirm mobile hears hold music and cannot hear the two
agents (that is the pre-merge state, not the conference).
Evidence: `pm2 logs esl-manager` shows `addCallToConf` with two non-empty ids — a line
`__createConferenceFromBridgedCalls missing UUIDs` means the 5 Sep fix has regressed;
`fs_cli -x "conference list"` during the call; the Members panel screenshot.

## 3.7 Call park and pickup on a REAL outside call

Setup: Agent 1 in the console; Agent 2 on any phone in the same company; outside mobile.
Steps
1. Mobile calls Agent 1's number; Agent 1 answers.
2. Agent 1 presses `Park`. Toast: `Parking. Listen for the slot number, then a colleague
   dials *7 and that number to pick up.` Agent 1 hears the slot number (first free is 71),
   then their leg ends.
3. Wait 20 s. Listen on the mobile.
4. Agent 2 dials `*71`.
5. Desk-phone variant: with the call live, transfer it to `*70` — the router parks it in
   the first free slot 71–79 and reads the slot back.
Expected: (3) mobile hears hold music the whole time; (4) mobile and Agent 2 are talking
and the slot is empty again.
Control: Agent 2 dials an EMPTY slot (`*72`) — that PARKS Agent 2 there instead of picking
anything up (that is how valet parking works; note it, do not count it as a failure).
Evidence: `fs_cli -x "valet_info"` while parked (slot 71, `valet_hold_music=local_stream://moh`);
router log lines for `*70`/`*71`; call-history rows; a phone photo showing the mobile still
in-call during the hold.

## 3.12 Outside forwarding number rings in parallel, with the press-1 guard

Setup: Agent 1 in the console; Agent 1's own mobile as the outside number.
Steps
1. My Phone → `Call Rules` → `Incoming Calls` → ring mode `Ring all at once` → add a row,
   `Mobile or other number` = the mobile (hint under it: `Rings with your other devices;
   press 1 on that phone to take the call.`) → Save. Wait 60 s (router cache).
2. From the outside mobile #2 (or Agent 2), call Agent 1's number.
3. Answer on Agent 1's mobile; hear the prompt; press 1.
4. Repeat 2; answer on the mobile and press NOTHING for 10 s.
Expected: (2) browser and mobile ring at the same time; (3) call connects on the mobile,
browser stops ringing; (4) the mobile is NOT connected — the browser keeps ringing and the
call ends up in the person's MCM voicemail, not the mobile's own voicemail.
Control: turn the row's `Active` off — only the browser rings.
Evidence: router log for the call showing both legs dialled together; call-history row
(answered leg = the mobile); the "press 1" prompt heard (note the wording).

## 3.13 Sequential ring order honoured

Setup: as 3.12.
Steps
1. My Phone → `Incoming Calls` → ring mode `Ring in order`; two rows: browser first
   (`Ring For` = `6 times / 30 secs`), the mobile second. Drag with the handle to order them.
   Save, wait 60 s.
2. Call Agent 1's number from outside; answer nothing. Time it.
3. Drag the mobile to the top, save, wait 60 s, call again.
Expected: (2) browser rings alone for ~30 s, THEN the mobile rings; (3) the mobile rings
first and the browser only after it times out.
Control: (2) vs (3) — the order must flip with the drag. If both ring together, the mode
was saved as `Ring all at once`.
Evidence: two router log excerpts with timestamps for each leg; a screenshot of the ordered
rows; `Ring For` values.

## 2.11 Last-agent routing — the same caller reaches the same agent

Setup: a queue with Agent 1 and Agent 2 as members, both `Available`; the outside mobile;
a second outside number (Mobile B).
Steps
1. Queue → `routing` tab → `Who to prefer` → `Send them back to the person they spoke to
   last` = `Any agent who handled them`; `Only within (hours)` = 24. Save.
2. Make Agent 2 the longest-idle agent (Agent 1 takes and ends any short call first).
3. Mobile A calls the queue; note who rings. Talk 10 s, hang up.
4. Within 5 minutes Mobile A calls again.
5. Mobile B calls the queue.
Expected: (4) the SAME agent as (3) rings first even though the other agent has been idle
longer. (5) Mobile B goes to the longest-idle agent (normal strategy).
Control: set the rule to `Off`, repeat (3)–(4): the second call follows the normal strategy.
Evidence: `journalctl -u queue-agent-service` decision lines for the three calls (the line
that names the chosen agent, and any `last agent lookup failed` — which means NOT WORKING);
call-history rows showing the answering agent.

## 6.5 Room phone rings when its extension is dialled

Setup: one supported handset (MAC known) on the office LAN; Agent 2.
Steps
1. `/admin-settings/desk-phones` → tab `Room phones` → `Add room phone`: `Kind of phone` =
   `Room phone`, `MAC address`, `Room extension` = 2001, `Name` = "Reception". Submit.
2. Provision the handset (its setup guide is linked on the row). Wait for the `Registered`
   column to turn on.
3. Agent 2 dials `2001`.
4. Unplug the handset, wait 2 minutes, dial `2001` again.
Expected: (3) the room phone rings and the call connects on pick-up; caller sees "Reception".
(4) the call does not ring forever — it ends with a not-registered outcome (there is no
voicemail on a room phone).
Control: dialling a person's extension (1001) still rings that person, so the router path
for people is unaffected.
Evidence: `Registered` column screenshot; router log for `2001` (the `room_phone_by_extension`
lookup); call-history rows for both calls.

## 7.3 Team chat — create a team, two users message, a third cannot see it

Setup: three people signed in (Agent 1, Agent 2, and a third user C who is NOT a member).
Note: the `Public / Private` choice is not on the form today (it is commented out), so
"privacy" here means membership.
Steps
1. Agent 1: `/messenger` → `Create New Team` → `Team name` "QA room", `Members` = Agent 2,
   `Description (optional)` → create.
2. Agent 1 posts "ping"; Agent 2 replies "pong" from their own browser.
3. User C opens `/messenger`, searches "QA room".
Expected: (2) each message appears on the other side without a refresh, in order, with the
sender's name; (3) C does not see the team in the list or in search, and cannot open it by URL.
Control: add C as a member from `Edit Team`; C now sees the team AND the earlier messages.
Evidence: screenshots from all three browsers; `pm2 logs chat-api` around the two messages.

## 7.4 Video meeting — schedule, join from two browsers, recording appears

PRECONDITION: the site points at meet2, and meet2 serves Jitsi Meet today (checked 10 Sep
16:57: the page carries 75 Jitsi markers). Check `/video-console` → `New meeting` connects
before spending time on the rest; if it does not, record "meet2 unreachable" and stop.
Setup: Agent 1 and Agent 2 in two browsers (different machines, cameras on).
Steps
1. Agent 1: `/video-console` → `Schedule` → `Schedule a meeting`: `Title`, `Date`, `Start`
   (5 min ahead), `Duration`, `Invite` Agent 2 → `Schedule`.
2. At start time both press `Join` on the row (or `Join` → `Meeting ID or link`).
3. Agent 1 presses `Recording`; talk 60 s; stop; end the meeting.
4. Open `/video` → `recordings/all`.
Expected: both see and hear each other; the recording is listed and plays.
Control: a third browser with the ID but a wrong `Passcode` is refused.
Evidence: screenshot of both tiles; the recording row; the `Recording link copied` toast.

## 7.5 Fax — send one, receive one, and the wallet deduction

Setup: a company with a fax number and `send_fax` enabled; an outside fax line you control;
Billing → `Statement` open in another tab showing `Wallet balance`.
Steps
1. Note `Wallet balance` (Billing → Statement → "Available credit").
2. `/inbox` → tab `Fax` → `New fax` → `From:` pick the fax number → drop a 1-page PDF →
   send. Toast: `Fax sent successfully`.
3. From the outside fax line, send one page TO the company's fax number.
4. Reload the Statement.
Expected: (2) the outside line prints the page; (3) the inbound fax appears in the Fax tab
and opens; (4) `Wallet balance` dropped by the fax charge (the row carries `fax_cost`).
Note the Usage page does not itemise fax — the Statement/wallet figure is the evidence.
Control: a fax to an invalid number fails with `Failed to send fax` and does NOT deduct.
Evidence: both balances (before/after), the fax row, the outside line's received page.

## 11.1 CRM round-trip — HubSpot connected, a call logs to the contact

Setup: a HubSpot sandbox with one contact whose phone is the outside mobile; Agent 1.
Steps
1. `/integration/crm` → card `HubSpot` → `Connect` → complete the OAuth → back on the card
   the kebab shows `Manage`; `Manage` lists `Connected Account :` and `Connected Numbers`
   (tick Agent 1's number).
2. Call the mobile from the console; talk 20 s; hang up; fill any disposition.
3. Open the HubSpot contact's timeline.
Expected: a call activity on the contact with direction, duration and the disposition/note.
Control: call a number that matches NO HubSpot contact — nothing is written (or a new
contact, if the integration is set to create one; note which).
Evidence: HubSpot timeline screenshot; crm-integration-api `GET /crm/logs` output for the
call (`viewLogs`); the console call row.

## 11.2 Screen pop — an inbound call from a known contact opens the record

Setup: Directory → External Contacts: a contact "QA Caller" with the outside mobile's number.
Steps
1. Agent 1 in the console, idle.
2. Mobile calls Agent 1's number.
3. Answer; look at the stage and the right-hand panel.
Expected: the ringing card and the panel show "QA Caller" (name, not just digits) and the
contact's details/history before or as the call is answered.
Control: call from a number that is in no contact list — the card shows only the number.
Evidence: screenshot of the ringing card and of the side panel; the contact row.

## 11.4 Webhooks — configure an endpoint, fire a call event, the POST arrives

Setup: a fresh request bin (e.g. webhook.site) URL.
Steps
1. `/integration/data-reporting/manage-webhook` → `New webhook` → `Add Webhook path`:
   `Type` (pick the first), `Path` = the bin URL → `Submit`. It appears in the list.
2. Make one inbound and one outbound call, 20 s each.
3. Watch the bin for 2 minutes.
Expected: at least one POST per call with a JSON body naming the call (ids, from, to,
direction, duration).
Control: delete the webhook row, make one more call — no further POST.
Honesty note: the form has no event list and no "send test" button, and no generic
call-event dispatcher was found in the service source — a clean NO here is a real finding.
Evidence: the bin's request log (headers + body); the webhook row screenshot.

## 11.5 WebSocket — the live dashboard updates without a refresh

Setup: Agent 1 in the console; a supervisor browser on Dashboard → Live Dashboard.
Steps
1. Supervisor opens Live Dashboard and does not touch it.
2. Mobile calls the queue (a carrier call, not a browser-to-browser call: browser calls do
   not publish live-call records); Agent 1 answers, talks 30 s, hangs up.
3. Supervisor watches the tiles/rows during the call.
Expected: the call appears while ringing, moves to answered, and clears at hang-up — with
no page reload.
Control: DevTools → Network → set Offline on the supervisor tab, repeat (2): nothing moves;
back Online, the next call moves again.
Evidence: a screen recording of the tile changing; `pm2 logs socket-api` for the emits.

## 4.8 Automatic recording — company mode "all", one inbound + one outbound, both play

Setup: Company → Company Rules (`/admin-settings/company/phone-rules`) → card `Automatic &
On Demand Call Recording` → open it, enable Automatic (all calls), mark it Locked; Agent 1.
Steps
1. Mobile calls Agent 1's number; answer; talk 20 s; hang up.
2. Agent 1 calls the mobile; answer; talk 20 s; hang up.
3. Wait 60 s. Console → call list → tab `Recordings`; also `/reports/call-recording`.
Expected: both calls play the recording notice at answer; both rows carry `Play recording`
and the audio has both voices; Preferences shows the recording row greyed with "Set by your
company, so you cannot change it here."
Control: a company whose rule is Off — same two calls, no notice, no `Play recording`.
Evidence: FreeSWITCH log `upload_recording.lua` for both uuids; the two rows; the file names
(`/opt/call-recordings/...`); a note of the announcement wording.

## 9.11 International refusal — restricted to US, UK refused, US connects

Setup: a TEST company (not a customer); Agent 1 in it.
Steps
1. Type `/admin-settings/company/calling` (it is not in the menu) → `Calling other countries`
   → turn on `Only allow calls to the countries chosen below` → tick `United States` only →
   Save. Wait 60 s.
2. Dial `+44 20 7946 0958`.
3. Dial a US number you own.
Expected: (2) refused before or at dial: `Your company does not allow calls to United
Kingdom. The countries you can call are United States.` (or SIP 403 → `This destination is
barred for your account.`); (3) connects and rings.
Control: untick the toggle, wait 60 s, dial the UK number again — it now goes to the carrier
(hang up on ringback; the range is unallocated).
Evidence: router log line `call_blocked=international` for (2) and none for (3); the two
call-history rows (Status differs); screenshot of the refusal text.

## 2.14 Queue overflow — max 1 waiting, the second caller lands on the failover

Setup: a queue with ONE member (Agent 1); Mobile A and Mobile B.
Steps
1. Queue → `general` tab → `How long a caller waits` → `Most callers allowed to wait` = 1;
   `Failover Forward Type` = Voicemail (or an extension), `Failover Forward Value` set. Save.
2. Agent 1 goes on any call (so nobody can answer).
3. Mobile A calls the queue — it waits (1 in line).
4. Mobile B calls the queue.
Expected: B does NOT join the line: hears the failover (voicemail greeting or the extension
rings); A is still waiting with queue audio.
Control: set the limit to 2, repeat — B now waits behind A.
Evidence: `journalctl -u queue-agent-service` / router lines for B's call showing the
failover decision; two call-history rows (A queue, B failover).

## 8.4 In-queue callback — HOLD (built, switched off)

STATUS: HOLD. `/opt/queue-agent-service/.env` has `CALLBACK_DISPATCH=0`: the offer, the
ledger row and the place in line all work; NO return call is ever placed. Do not run the
live steps until the owner lifts the hold. Switch-on recipe (owner): set
`CALLBACK_DISPATCH_QUEUES=<test queue id>` (allowlist while the global stays 0) or
`CALLBACK_DISPATCH=1` in that `.env`, `systemctl restart queue-agent-service` between calls.
Setup: queue with Agent 1 only; Queue → `routing` tab → `While the caller waits` → `Offer to
call them back` on, `Offer it when more than this many are ahead` = 0, `Or once the wait
passes this many minutes` = 1, `Key to press` = 1, `Confirm the number first` on.
Steps: Agent 1 busy on a call → Mobile calls the queue → after 1 minute hears the offer →
presses 1 → confirms the number → hangs up. Agent 1 ends their call.
Expected (after switch-on): within ~3 s the mobile rings, "press 1", then Agent 1 rings with
caller name `Callback` and is connected to the mobile.
Control (with the hold in place): the Mongo `queue_callbacks` row stays `pending` and
`pm2 logs esl-manager` shows NO originate — that is the expected result today.
Evidence: the `queue_callbacks` row (`pending` → `finished`), the return-leg call-history
row with callback fields, the log lines.
