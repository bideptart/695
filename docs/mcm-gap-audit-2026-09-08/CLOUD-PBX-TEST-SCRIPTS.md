# Cloud PBX test scripts — every audited feature

Written 10 Sep 2026 from `_data/aud01.py` and `_data/aud02.py`. One section per audit row, in
file order. Conventions are those of `../PRESENT-TO-WORKING-TESTS.md` and are repeated here so
this file stands on its own. Move a row only when the Expected AND the Control both came out
as written; anything else is NOT WORKING with the evidence attached, not a retry.

Conventions
- "Console" = the phone console at `/phone` (three columns: call list, stage, side panel).
  Transfer/park/merge live on the stage's control row: `Mute · Hold · Transfer · Add · Merge ·
  Keypad · Record · Park · Speaker · Script · Members · End call`.
- "My Phone" = `/admin-settings/account/phone` (`/settings/phone` redirects there).
- "Queue" = `/admin-settings/phone/queues/<id>/<tab>`, tabs `general | settings | after-call |
  members | routing | audio`.
- "Menu" = `/admin-settings/phone/ivr/<id>/<tab>`, tabs `general | settings | audio | keys`.
- "Numbers" = the sidebar group `Numbers`: `All numbers` (`/admin-settings/numbers/all`),
  `Identities & addresses`, `Numbers in use`, `Numbers by line`, `Unused numbers`
  (`/inventory`), `Released numbers`, `Call Coverage`. The list page carries tab chips
  `All numbers · By line · In use · Unused · Released`. Row actions are icon buttons with
  tooltips: `Assign Number · Set Forwarding · Update Forwarding · Remove Forwarding ·
  Remove Assignment · Edit Label · Release Number`.
- "Set Forwarding drawer" = the wizard opened by `Set Forwarding` / `Update Forwarding`
  (steps: DID info → Condition → Call handling → Media → Summary → `Submit`). Destination
  types read `Send to Voicemail · Play an Announcement · Forward to Extension · Forward to
  External Number · Forward to IVR · Forward to Call Queue · Forward to Group · Send to
  Message · Hangup · Forward to AI`.
- Company rules: `Company → Company Rules` = `/admin-settings/company/phone-rules`; sections
  `Phone rules · Greetings · Emergency address · Holidays · Messaging · Policies · …`.
  `/admin-settings/company/calling` (Calling permissions) is NOT in the menu — type the URL.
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
- DB checks are on the platform MySQL: `did_numbers` (`forward_call_actions` JSON,
  `user_uuid`, `did_name`, `is_deleted`), `users.caller_id`. Single-quote every literal.

---


Written 10 Sep 2026 from `_data/aud03.py` (17 rows) and `_data/aud04.py` (11 rows). One section
per row, numbered by the row's position in the file. Sections 3.4, 3.7, 3.9, 3.12, 3.13 and 4.8
are copied verbatim from PRESENT-TO-WORKING-TESTS.md. The Conventions block there applies here
unchanged (Console `/phone` three columns; control row `Mute · Hold · Transfer · Add · Merge ·
Keypad · Record · Park · Speaker · Script · Members · End call`; My Phone =
`/admin-settings/account/phone`; Queue tabs `general | settings | after-call | members | routing |
audio`; router `journalctl -u fs-xml-api -f` with a 60 s rule cache; call rows via
`journalctl -u cdr-ingest.service` on a 10 s timer; Agent 1 = ext 1000 browser, Agent 2 = ext 1001
browser or desk phone, one outside mobile; safe refusal number `+44 20 7946 0958`).

Two extra conventions for these modules
- Voicemail pipeline journals: `journalctl -u recording-upload.service` (the 60 s
  `recording-upload.timer` ships `msg_*.wav` and links the row) and FreeSWITCH log lines from
  `save-voicemail.lua`. The message file lands under
  `/opt/call-recordings/storage/voicemail/default/<company_uuid>/msg_<uuid>.wav`.
- BEFORE ANY ROUTER-DEPENDENT SECTION (3.5, 3.6, 3.11, 3.15, 4.1, 4.8, B): production moved to
  104.194.8.181 on 10 Sep and a stale router overwrite was found the same afternoon. Check the
  marker on the box that actually serves the call, e.g.
  `grep -c "transfer to voicemail" /opt/fs-xml-api-1.2.5/dialplan_service.py` (0 = the patch is
  not there; stop and record "router not patched", do not run the calls).

How to read a section
- WORKING: a re-proof; PRESENT: the run that moves it to WORKING; PARTIAL / BROKEN /
  STORED-ONLY: what works plus the known failure, marked "Expected today: … (this is the
  defect)" — recognise it, record it, do not retry; MISSING: confirm honestly absent;
  EXCLUDED / HOLD: not tested.

---


Written 10 Sep 2026 from `_data/aud05.py` … `aud08.py` (35 rows). Same rules as
`PRESENT-TO-WORKING-TESTS.md`: run the section, keep the evidence, and change the audit
row only when the Expected AND the Control both came out as written. Anything else is a
NOT WORKING with the evidence attached — not a retry. Sections that already exist in that
file (6.5, 7.3, 7.4, 7.5, 8.4) are copied here verbatim.

Conventions
- "Console" = the phone console at `/phone` (three columns: call list, stage, side panel).
  Transfer/park/merge live on the stage's control row: `Mute · Hold · Transfer · Add · Merge ·
  Keypad · Record · Park · Speaker · Script · Members · End call`.
- "My Phone" = `/admin-settings/account/phone` (`/settings/phone` redirects there).
- "Queue" = `/admin-settings/phone/queues/<id>/<tab>`, tabs `general | settings | after-call |
  members | routing | audio`. The list page button is `New queue`; the wizard saves on `Submit`.
- "Desk phones" = `/admin-settings/desk-phones` (tabs `User phones` / `Room phones`; buttons
  `Add user phone` / `Add room phone` / `Add many desk phones`). Company-wide handset settings
  = `/admin-settings/company/desk-phone-settings` (Company › Desk phones).
- Router decisions: `journalctl -u fs-xml-api -f` on the switch box. The router caches a
  person's rules and company hours for 60 s — wait a minute after saving a rule.
- Queue engine: `journalctl -u queue-agent-service -f`. Phone registrations:
  `docker exec mcm-freeswitch fs_cli -x "show registrations"`. Park: `fs_cli -x "valet_info"`.
- Call rows: `/reports/call-history` (columns Date · From · DID · To · Status · Duration) and
  the console call list (chips All · Inbound · Outbound · Missed). Rows are written by
  `/opt/cdr-ingest.py` on a 10 s timer; `journalctl -u cdr-ingest.service` shows the write.
- Two test people are assumed throughout: **Agent 1** (ext 1000, browser) and **Agent 2**
  (ext 1001, browser or desk phone), plus one **outside mobile** whose number you know.
  Module 08 adds a **Supervisor** browser (a role with `monitoring.action.view`).
- Use test destinations that cannot reach a real person: UK `+44 20 7946 0958` (Ofcom
  reserved drama range) for a call that should be refused; a number you own for anything
  that should connect.
- ⚠️ 10 Sep 17:08: production api2/sip2/socket2 moved to 104.194.8.181 (the website is still served
  from 215). As of 14 Sep 01:41 the live host carries every build named in these scripts: the
  monitor + live-snapshot build (esl-manager `fe0d45b1…`, socket-api `d00368d6…`), wrap-up modes,
  the queue member ring time and the queue leg timeout (ported 10 Sep 17:30), the outside-number
  save rule (13 Sep) and the menu-key guard (14 Sep). Each dependent section still says what to grep
  first, so a later rollback is caught rather than mis-scored.

---


Written 10 Sep 2026 from `_data/aud09.py` … `aud13.py` (48 rows). One section per audit row,
numbered by the row's position in its file. Every label below was grepped from `src/` today;
anything that could not be found says so. Run the section, keep the evidence, and move the row
only when Expected AND Control both came out as written. Anything else is NOT WORKING with the
evidence attached — not a retry.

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
- Added for these modules:
  - "Admin" = `/admin-settings/...`; "Company Rules" = `/admin-settings/company/<section>`
    (sections: Phone rules · Greetings · Emergency address · Holidays · Messaging · Policies ·
    Break reasons · Duty policy · Campaign timers · Alerts · Security · Desk phones; `calling`
    and `voicemail` open only when typed).
  - "Billing" = `/admin-settings/billing/<section>` (Summary · Usage · Plan · Licences &
    resources · Credit & payment · Invoices · Statement · Modules & access · Add-ons · Cost centres).
  - "Performance" = `/performance`, tabs `dashboards · campaign-activity · agents · interactions
    · flows · callbacks · reports`; "Reports" = `/reports/<page>`.
  - API calls: sign in through the site, DevTools → Application → Local Storage → key
    `ucaas-public-token` is the bearer token. Use the api2 host name only
    (`https://api2.mycountrymobile.com`). Never paste the token into a ticket.
  - Server commands run on whichever box api2 resolves to TODAY — it moved on 10 Sep
    (`dig +short api2.mycountrymobile.com` first; a change made on the old box is not live).
  - DB reads are read-only `SELECT`s on the tenant database; single-quote every literal
    (the server runs with ANSI_QUOTES).
  - A "TEST company" means a tenant with no customer traffic; billing tests that could
    charge a card are marked and need the owner's explicit yes.

---


# 01 Numbers & identity

## 1.1 Company main number (Main Line) — PRESENT
PRECONDITION: site build after 14 Sep (the numbers list shows a `Make main number` action) and
`grep -c "def company_main_number" /opt/fs-xml-api-1.2.5/dialplan_service.py` = 1 on the live host.
Setup: an admin of a company with two or more numbers (N1 older, N2 newer); Agent 1 with an
outside-number row (3.12) switched on with the outside mobile's number; N2 forwarded to Agent 1.
Steps
1. Numbers → `All numbers`: no row carries the `MAIN` badge yet. Press the star action
   `Make main number` on N2. Toast `<N2> is now the main number.`; N2 shows `MAIN`.
2. Wait 60 s (rule cache). From another phone call N2; let it ring through to the mobile.
3. Press `Make main number` on N1; wait 60 s; call N2 again.
4. Release N1 (or re-assign it away) and call N2 once more.
Expected: (2) the outside mobile's display shows N2 as the caller (router line
`origination_caller_id_number=<N2>`); (3) it shows N1; (4) N1 is no longer owned, so the
switch falls back to the oldest active number — the call still rings, nothing breaks.
Control: a company that never chose a main number: the mobile shows the company's oldest
number, exactly as before 14 Sep.
Evidence: screenshots of the badge; the mobile's display in 2-4; router lines; `SELECT settings
FROM <tenant>.company_settings WHERE section='numbers'`.

## 1.2 DID assignment (direct number per user) — WORKING
Swap (built 14 Sep): Numbers › In use → a person's number → row action `Swap Number` → pick a
spare → `Swap`: the person now holds the new number (People drawer / All numbers) and the old one
is in `Unused`. Cap (server half staged): a person holding 30 numbers is refused the 31st with
`… already has 30 numbers …` and nothing changes.

Setup: one unassigned number in `Unused numbers`; Agent 2 in the console; outside mobile.
Steps
1. Numbers → `Unused numbers` → on the row press `Assign Number` (tooltip). Dialog:
   `You have selected this DID:` shows the number; search box `Search` → pick Agent 2 →
   confirm. Toast, then the row moves to `Numbers in use` with `Assigned to` = Agent 2.
2. Wait 60 s. Mobile dials that number.
3. Agent 2 answers; talk 10 s; hang up.
4. Numbers → `Numbers in use` → row → `Remove Assignment` → dialog `Remove DID Assignment`
   → confirm. Wait 60 s; mobile dials again.
Expected: (2) only Agent 2 rings (browser + desk phone if both registered); (3) a call-history
row From = mobile, DID = the number, To = 1001; (4) the number no longer rings Agent 2 —
the router answers not-found / the number's own forwarding, not a person.
Control: Agent 1's own number still rings Agent 1 before and after — the assignment moved
one number, not the person lookup.
Evidence: router lines for the DID showing the person resolved by extension (the
`person_call_plan` lookup for 1001) in (2) and NO person in (4); the two call-history rows;
`SELECT user_uuid FROM did_numbers WHERE did_number='<number>';` before/after.

## 1.3 Additional / secondary numbers on a line — WORKING
Setup: two numbers (A and B) both free; Agent 1; outside mobile.
Steps
1. Numbers → `All numbers` → number A → `Set Forwarding` → DID info `Name` "Line A" →
   Call handling: `Forward to Extension` → Agent 1 → `Submit` (toast `Forwarding updated
   successfully!`).
2. Repeat for number B with the same target.
3. Numbers → `Numbers by line`: both A and B sit under Agent 1's line (columns Phone number ·
   Label · Type · Texting).
4. Wait 60 s. Mobile calls A; Agent 1 answers; hang up. Mobile calls B; same.
Expected: both calls ring Agent 1 identically; call-history shows two rows with different
`DID` and the same `To`.
Control: number B → `Remove Forwarding` (toast `Forwarding removed. You still have this
number.`), wait 60 s, call B — it no longer reaches Agent 1; A still does.
Evidence: the two router log excerpts (the bridge strings for A and B should be identical
apart from the DID); `Numbers by line` screenshot; the three call-history rows.

## 1.4 Number porting — in — MISSING
HOLD — owner hold on porting; not tested. Would need a port-request screen, an LOA upload,
carrier port API calls and status tracking; today `port` matches nothing in `didRoute.ts`
and no page under `src/pages/admin-settings/numbers/` mentions it.

## 1.5 Number porting — out — MISSING
HOLD — owner hold on porting; not tested. Would need a port-out PIN and a carrier
notification. Note for the tester of 1.12: the `Release Number` dialog now says the number
is "given back to the carrier" — that claim is checked there, not here.

## 1.6 Toll-free numbers — NOT DETERMINED
Setup: an admin with a funded wallet; Numbers → `All numbers` → `Add Number` (drawer title).
Steps
1. Step `Select Number(s)`: `Location` = United States; open `Number Type`. Note whether a
   `Toll Free` entry is offered (the list is built from the carrier's group types).
2. Pick `Toll Free`; wait for `Available DID Number`; note the count and whether any price is
   shown per number (only the checkout total `$…` exists on the `Checkout` step today).
3. Buy ONE toll-free number; finish `Checkout`.
4. Numbers → `All numbers`: the new row; open `Set Forwarding` → DID info `Number type`
   reads `Toll Free`; forward it to Agent 1; wait 60 s; mobile calls it.
Expected: (1) `Toll Free` present for US/CA/GB; (3) the number appears with `did_type='T'`
(`SELECT did_type FROM did_numbers WHERE did_number='<n>'`); (4) rings Agent 1 like any DID.
Control: `Location` = a country with no toll-free inventory — the `Toll Free` choice is
absent, not broken.
Evidence: screenshots of the type list and the available list; the DB row; the call-history
row; the wallet line for the purchase (Billing → Statement). This is what moves the row
from NOT DETERMINED to WORKING or PARTIAL (per-minute toll-free billing is NOT checked here).

## 1.7 International numbers — PARTIAL
Setup: a TEST company with wallet credit; an identity document to hand (PDF/JPG).
Steps
1. Numbers → `All numbers` → `Add Number` → `Location` = a non-US country that needs an
   identity (e.g. Germany); `Number Type` = Local; `State/Province`; `Area Code` list — count
   its entries (must exceed 100 for a large country: the old cap was lifted to 200).
2. Pick an area code; the prefix table appears. Read the `Monthly price` column and the
   sentence above the table ("Each number costs $X a month. For the N days left in this
   billing period you pay $Y per number…").
3. Tick 3 numbers (the old 2-per-order cap must not fire) → `Next` → `Create Identity`
   (`Type`, `First Name`, `Last Name`, `Contact Email`, `Country of Residence`, document
   upload) → `Create Address` → `Checkout`: `Monthly DID Cost` and `Prorated Charge for a
   DID` must match $X and $Y from step 2 → pay.
4. Numbers → `Identities & addresses` → tabs identities / addresses / verifications: the new
   identity is listed with its carrier status.
Expected: (2) a real price per number, the same one the checkout charges in (3) — never `$0`;
if the price is unknown the column reads `Not available yet` and the sentence is absent.
Purchase completes; three rows appear in `All numbers`; identity row exists.
Expected today: the five DID patches live in the production dist only, so after any
default-api rebuild this test must be re-run before the row is trusted.
Control: a country whose carrier requires an address you do not supply — the flow stops at
`Create Address` with a field error, not a 422 after payment.
Evidence: screenshots of the price column and the checkout summary; the area-code list length;
the identity tab; `pm2 logs default-api` for the order call; the three `did_numbers` rows.

## 1.8 Caller ID number (outbound CID) — WORKING
Setup: Agent 1 with two numbers assigned (N1, N2); outside mobile; a location with a site
caller-ID rule (Company → `Company & Locations` → the location → caller-ID rule
MAIN / CUSTOM / BLANK).
Steps
1. My Phone → `Outgoing Calls` → `Default Caller ID` → pick N2 → Save. Wait 60 s.
2. Console: call the mobile; note the number displayed on the mobile; hang up.
3. Change `Default Caller ID` to N1; save; wait 60 s; call again.
4. Set the location rule to BLANK (or CUSTOM with a fixed number); wait 60 s; call again.
Expected: (2) mobile shows N2; (3) shows N1; (4) shows the site rule's result, overriding
the person's choice — router log line `site caller-id rule applied`.
Control: with `/admin-settings/company/calling` → `Outbound caller ID` → `Allow team members
to use the office number or group numbers …` OFF, the picker offers only numbers assigned to
Agent 1 (the card badges `Not active yet`, so do not test the group-number case).
Evidence: three phone photos of the incoming display; `SELECT caller_id FROM users WHERE
extension='1000'`; router log lines with `caller_id` for the three calls; call-history rows.

## 1.9 Caller ID name (CNAM) — MISSING
HOLD — owner hold on CNAM; not tested. Would need a CNAM request endpoint and carrier
submission (`cnam` matches nothing in `didRoute.ts` today).

## 1.10 Branded calling — MISSING
Confirm honestly absent.
Setup: an admin.
Steps
1. Numbers → every tab; `/admin-settings/company/calling`; My Phone → `Outgoing Calls`.
2. Browser find (Ctrl+F) "brand" on each screen.
Expected: no control, card or badge offers branded calling; nothing promises it.
Evidence: a note of the screens opened; `grep -ri branded src/` → 0 hits (run on the repo).

## 1.11 Number assignment target (user / dept / queue / room / main line) — PARTIAL
Owner columns (built 14 Sep; staged as patch_number_owner.py + backfill): after the restart and
`node /root/patches-staged/backfill_number_owner.js`, `SELECT did_number, owner_type, owner_uuid
FROM did_numbers` shows every row settled (person for an assigned number, queue/menu/group for a
forwarded one, none for a spare). Point a spare number at a queue → its row reads owner_type=queue,
owner_uuid=<queue id>; assign it to a person → person/<user uuid>; remove the assignment → none.
Numbers › By line groups it from those columns.

Setup: one free number N; a queue "QA queue" with Agent 1; a group with Agent 2; a room
phone "Reception" at extension 2001 (`/admin-settings/desk-phones` → `Room phones`);
outside mobile.
Steps
1. Numbers → N → `Set Forwarding` → Call handling `Forward to Call Queue` → QA queue →
   `Submit`. Wait 60 s; mobile calls N. Then `Update Forwarding` → `Forward to Group` →
   the group; wait; call. Then `Forward to Extension` → Agent 2; wait; call.
2. `Update Forwarding` → `Forward to Extension` → type 2001 (the room). Wait; call.
3. `Update Forwarding` → `Forward to AI` → any receptionist. The field shows the tooltip
   `The call switch cannot hand a call to an AI receptionist yet. A number saved this way
   drops its callers.` Save anyway; wait; call.
4. Numbers → `Numbers by line`: read the amber banner and the marked lines.
Expected: (1) queue rings Agent 1; group rings Agent 2; extension rings Agent 2 — three
router lines choosing QUEUE / DEPARTMENT / EXTENSION.
Expected today: (2) the room extension resolves to nothing — the call ends without ringing
the handset (this is the defect: no `room_phone_by_extension` branch on the number path);
(3) the AI call is dropped and the by-line banner reads `Some of these routes are stored
but not yet carried out.` (this is the defect, and the screen says so — do not retry).
Control: dialling `2001` from Agent 1's console DOES ring the room phone (internal path
works; only number→room is missing).
Evidence: five router excerpts; five call-history rows (two with a failed/short status);
screenshot of the by-line banner; `forward_call_actions.call_handling.business_hours` JSON.

## 1.12 Reserved / unassigned number pool — PARTIAL
Cooling-off (built 14 Sep; server half staged as patch_number_pool.py): Numbers › All → a spare
number → `Release` → confirm. It vanishes from All/Unused; Numbers › `Released` shows it under
`Leaving the account soon` with `Goes back on <date> (30 days left)` → `Bring back` → it is back in
`Unused`, unassigned, no forwarding. `SELECT deleted_at FROM did_numbers WHERE did_number=…` shows
the timestamp while pending and NULL after Bring back.

Setup: a cheap TEST number you are willing to lose; carrier portal login for the DIDWW
account; a person (User X) who owns a number and is about to be removed.
Steps
1. Numbers → `Unused numbers`: the test number is listed with description `Numbers you own
   that are not assigned to anyone and have no call forwarding set.`
2. Row → `Assign Number` → User X → confirm (reassign-from-pool). Then `Remove Assignment`.
3. Row → `Release Number` → dialog text starts `Give this number back to the carrier?` →
   confirm → toast `Number released. It has been given back and will not be billed again.`
4. Numbers → `Released numbers`: the row is there. Open the carrier portal: is the number
   still on the account?
5. People → remove User X (who still owns a number). Numbers → `Unused numbers`.
Expected: (1)–(2) pool listing and re-assign work; (4) `Released numbers` archive is correct.
Expected today: (4) the carrier portal STILL lists the number (tracker N1 — release never
told the carrier; the toast is newer than the backend, so treat the toast as a claim, not
proof; this is the defect). (5) the departed person's number has NO forwarding and no
"cooling-off" state — it simply appears unused (this is the gap).
Control: cancel the release dialog — the number stays in `Unused numbers` (no soft delete
without confirm).
Evidence: carrier-portal screenshot after step 3; `SELECT is_deleted FROM did_numbers WHERE
did_number='<n>'`; `pm2 logs default-api | grep -i release` around the click.

## 1.13 Vanity numbers — PARTIAL
HOLD — owner hold on vanity; not tested. What exists: `Add Number` → `Available DID Number`
→ box `Search digits (e.g. 1234)` filters the page the carrier returned; a carrier-side
pattern search would need a carrier capability the API does not offer.

## 1.14 Number labels — PARTIAL
Setup: a number N forwarded to Agent 1 (from 1.3); an admin; `curl` on a box that reaches
the API host.
Steps
1. Numbers → `All numbers` → N → `Edit Label` → dialog `Edit label`, field `Label`
   (placeholder `Accounting voicemail`, hint `Shown beside this number wherever numbers are
   listed.`) → type "QA label" → save. The `Label` column now reads "QA label".
2. `curl -s -o /dev/null -w '%{http_code}' -X PATCH https://<api>/api/did/<uuid>` with no
   auth → must be `401` (route bound); `…/api/did/bogus/nothing` → `404` (control).
3. `SELECT did_name, JSON_EXTRACT(forward_call_actions,'$.did_info.did_name') FROM
   did_numbers WHERE did_number='<N>';` — note which of the two carries "QA label".
4. N → `Remove Forwarding` → confirm. Reload `All numbers`.
Expected: (1) label shows; (2) 401 / 404; (3) `did_name` column = "QA label" (the durable
route was used); (4) the label SURVIVES the removal.
Expected today: if (3) shows the label only inside `forward_call_actions` and (4) shows the
column reverting to the old name / `Add label`, the site build still writes the blob via the
fallback (this is the defect — the column route ships with the next site build; do not
retry, record which build you are on from the page footer / `dist` date).
Control: the `Name` field inside the Set Forwarding drawer's DID info step — changing it
there and submitting must NOT be the only way the list label changes.
Evidence: the SQL row before/after step 4; both curl codes; two screenshots of the `Label`
column.

## 1.15 Relay / shadow numbers (mobile carrier-mode) — MISSING
Confirm honestly absent.
Setup: Agent 1 in the browser; My Phone.
Steps
1. My Phone → `Incoming Calls`: the device rows are the browser, desk phones and `Mobile or
   other number` (an outside number that is DIALLED, not a carrier-mode app leg).
2. Look for any "mobile app", "carrier mode" or "shadow number" control on My Phone, the
   console and `/admin-settings/company/calling`.
Expected: none exists and nothing promises one; the only mobile path is the outside-number
row tested in `PRESENT-TO-WORKING-TESTS.md` 3.12.
Evidence: screenshot of the `Incoming Calls` device rows.

---


# 02 Inbound routing

## 2.1 Auto attendant / IVR menu — WORKING
Setup: a greeting in `Phone System → Media Files`; a queue with Agent 1; Agent 2; a number N;
outside mobile.
Steps
1. `Phone System → IVR Menus` → `New IVR menu` → `general`: `IVR Name` "QA menu", `IVR
   Extension` 8001 → `audio`: pick the greeting for `welcome`, `Menu IVR`, `invalid` →
   `keys`: card `What each key does`: `Caller presses` 1 / `Then` `Forward to Call Queue` /
   `Where` the queue; key 2 → `Forward to Extension` → Agent 2; key 3 → `Send to Voicemail`.
   Card `When the caller does not choose`: `They press nothing` → Hang up; `They press a key
   that is not set up` → `Play this menu again`. Save.
2. Numbers → N → `Set Forwarding` → `Forward to IVR` → QA menu → `Submit`. Wait 60 s.
3. Mobile calls N: hear the greeting; press 1 (queue → Agent 1 rings); hang up; call, press 2
   (Agent 2 rings); call, press 9 three times; call, press nothing for 3 plays.
4. Agent 1 dials `8001` from the console.
Expected: greeting plays; 1 → Agent 1; 2 → Agent 2; 9 → invalid prompt then replay; silence →
hang-up after three plays; (4) internal dial reaches the same menu. Router lines with
`route_type == 'IVR'` / `application ivr` for each call.
Control: a key set to `Forward to AI` (if offered in `Then`) — the call is DROPPED, not
routed; that is the known defect (tracker F4), note it, do not count it against this row.
Evidence: router excerpts per call; five call-history rows; `fs_cli -x "xml_locate
configuration ivr.conf"` showing the menu's keys; screenshot of the `keys` tab.

## 2.2 Workflows (scripted / advanced IVR) — MISSING
Confirm honestly absent.
Setup: an admin; a menu from 2.1.
Steps
1. Menu → `keys`: the only building blocks are `Caller presses` → `Then` → `Where`, plus the
   two no-choice cases and `Pressing #` / `Pressing *`. No collect-digits, branch, variable,
   API step, text-to-speech, draft/publish or simulate control anywhere on the four tabs.
2. Edit a key and save: it is live at once — no `Publish`, no draft state.
Expected: no control or badge promises a flow builder; the sidebar has no "Workflows" entry.
Evidence: screenshot of the `keys` tab; the sidebar `Phone System` group
(`Call Queues · Skills · Groups · IVR Menus · Media Files`).

## 2.3 IVR forwarding to an external number — PRESENT
PRECONDITION: the switch-side guard must be live — on the live host
`grep -c menu_key_outside_refusal /opt/fs-xml-api-1.2.5/dialplan_service.py` = 1 AND the router
was restarted after it (file mtime older than `systemctl show -p ActiveEnterTimestamp fs-xml-api`).
Without it, steps 1-3 still pass (the path itself has been live for weeks) but 4-5 will bridge.
Setup: an admin; a menu from 2.1 pointed at by a number; the outside mobile; a UK test number
(`+44 20 7946 0958`, reserved, never answers).
Steps
1. Type `/admin-settings/company/calling` → card `Sending a caller out of a phone menu` →
   `Let a menu key forward to an outside number` ON, `Only to numbers in your own country` OFF. Save.
2. Menu → `keys` → key 3 → `Then` = `Forward to External Number`, value = the outside mobile. Save.
3. Call the menu from another phone, press 3.
4. Turn `Only to numbers in your own country` ON, save; set key 4 to the UK number; wait 60 s
   (rule cache); call the menu, press 4.
5. Turn `Let a menu key forward to an outside number` OFF, save; wait 60 s; call, press 3.
Expected: (3) the mobile rings and connects; router log `menu key transfer … route_type=PHONE`
then a `forward-<number>` extension. (4) the caller hears "I'm sorry… cannot be completed as
dialed" and the call ends; router `menu key to an outside number refused … reason="…own
country"`; call row Status rejected with `call_blocked=menu-external-abroad`. (5) same
treatment for key 3, reason "does not let a menu key reach an outside number".
Control: with both switches back at step 1's state, key 3 connects again. A key pointing at an
extension is never affected by either switch.
Evidence: the three router lines; the call-history rows for 3, 4, 5; screenshots of the two
switches with their notes ("the call switch refuses it").

## 2.4 Business hours routing — WORKING
Setup: number N forwarded to Agent 1; Agent 1's mailbox greeting known; outside mobile;
know the number's timezone (Set Forwarding → Condition → regional `Timezone`).
Steps
1. Numbers → N → `Update Forwarding` → Condition → `Business Hours` → open the hours dialog:
   choose `Weekly`; set today's `start`/`end` so that NOW is OUTSIDE the window (e.g. end
   = 10 minutes ago); closed-hours action = `Send to Voicemail` → Agent 1's mailbox. Submit.
   Wait 60 s.
2. Mobile calls N.
3. Edit again: widen today's window so NOW is inside. Submit; wait 60 s; call.
4. Edit again: set the type to `24 Hours`; submit; wait 60 s; call.
Expected: (2) no ring — straight to Agent 1's voicemail greeting; router line
`business_hours_state` = closed and the `closed_hour_action` taken; (3) and (4) Agent 1 rings.
Control: (2) vs (3) differ only by the clock; if (2) rings, check the stored type is
`weekly` and `closed_hour_action.enabled` is true (both are required).
Note: split days (two open periods in one day) are a STAGED router patch with no editor —
do not test them here.
Evidence: three router excerpts; three call-history rows (one to voicemail); the JSON
`forward_call_actions.settings.operational_hours` for N.

## 2.5 Holiday hours routing — WORKING
Reduced-hours holiday (built 14 Sep; router half staged as patch_holiday_hours.py): Company ›
Holidays → Add holiday "Eve" today → `Open with reduced hours` on, Opens 09:00, Closes 13:00 →
save → Holiday apply → tick a number → apply. Call the number at 10:00 local: rings; at 14:00:
the closed-hours destination. Company › Locations › management: the location's `Right now`
reads "Open until 13:00 … reduced hours for Eve" / "Closed — Eve, open 09:00–13:00 only".

Setup: as 2.4 with N on `Weekly` hours that are OPEN now, closed action = voicemail.
Steps
1. Company → Company Rules → `Holidays` → `New holiday`: `Name` "QA day", `First day` =
   today, `Last day` = today (`Same day`) → `Add` → `Save` (toast `Company holidays saved.`).
2. Same page → `Choose lines` → group `Numbers` → tick N → apply. Result text on the line
   (e.g. `Already had these holidays.` or the applied outcome). Wait 60 s.
3. Mobile calls N.
4. Remove "QA day" (row `Remove QA day`) → `Save`; re-apply to N; wait 60 s; call.
Expected: (3) voicemail, no ring — router line `holidays` match in the number's own
timezone; (4) rings Agent 1.
Control: a line the apply step SKIPPED (`Skipped — this number has no call handling yet…`)
must keep ringing on the holiday.
Evidence: the two router excerpts; the number's `operational_hours.holidays[]` JSON
(`from`, `to`); the apply-result screenshot; two call-history rows.

## 2.6 Time-based precedence (open / closed / holiday / emergency) — WORKING
Setup: N as in 2.5 (weekly OPEN now); a second number M set to `24 Hours`; both forwarded
to Agent 1 with closed action = voicemail; outside mobile.
Steps
1. Add a company holiday for today and apply it to BOTH N and M (2.5 steps 1–2). Wait 60 s.
2. Call N; call M.
3. Remove the holiday from both (re-apply after deleting it). Set N's weekly hours CLOSED
   now. Wait 60 s. Call N; call M.
4. In N's regional settings pick a deliberately wrong/empty `Timezone` (if the form allows
   it) with weekly hours; call N. Restore it afterwards.
Expected: (2) both go to voicemail — holiday beats `Weekly` AND `24 Hours`; (3) N →
voicemail (weekly closed), M rings (24 h); (4) router logs `unknown` for the hours state and
the call CONNECTS (fail-open).
Control: (2) vs (3) on M — the same number flips from voicemail to ringing when only the
holiday changes.
Evidence: router lines `business_hours_state` for each of the five calls; five call-history
rows.

## 2.7 Geographic / location routing — PARTIAL
Setup: number N forwarded to Agent 1; Agent 2; outside mobile (know its first 4 digits with
country code, e.g. `1415`); a second outside number with a different prefix (Mobile B).
Steps
1. Numbers → N → `Update Forwarding` → Call handling → block "callers whose number starts
   with these digits": `Number starts with` = the mobile's prefix; `Send them to` =
   `Forward to Extension`; `Destination` = Agent 2. In `Try a caller number` type the full
   mobile number — the probe must name Agent 2. `Submit`. Wait 60 s.
2. Mobile calls N. Mobile B calls N.
3. On the switch box: `grep -c geographic_route /opt/fs-xml-api/*.py` (or the live router
   path) to see whether `backend-patches/switch/patch_geographic_routing.py` is applied.
Expected: (2) mobile → Agent 2 rings (router line naming the geo match and the longest
prefix); Mobile B → Agent 1 (normal route).
Expected today: if step 3 returns 0 the patch is STAGED, not live — both calls ring Agent 1
even though the rule saved and the probe box agrees (this is the defect: router not
deployed; record it and stop).
Control: remove the rule row, wait 60 s, call from the mobile — Agent 1 rings.
Evidence: `forward_call_actions.geo_routes` JSON for N; the grep count; two router excerpts;
screenshot of the probe result.

## 2.8 Call queues / hold queue — PARTIAL
Setup: queue "QA queue" with Agent 1 only; number N → `Forward to Call Queue` → QA queue;
Mobile A and Mobile B.
Steps
1. Queue → `general` → card `How long a caller waits`: `Most callers allowed to wait` = 5,
   `Longest anyone waits (seconds)` = 120, failover = `Send to Voicemail`; `audio` tab:
   welcome + hold media chosen; `routing` → card `While the caller waits` → `Tell them
   where they are in the line` ON, `Tell them roughly how long` ON. Save each tab.
2. `members` tab: tick Agent 2 as well, then close the drawer WITHOUT saving; reopen.
3. Agent 1 on another call. Mobile A calls N; listen 90 s. Then Agent 1 hangs up.
4. Agent 1 is free; Mobile B calls N.
Expected: (3) welcome, then hold music, a position announcement ("first"/"1") and a
wait-time estimate, then Agent 1 rings on becoming free and the call connects; (4) Agent 1
rings at once. `journalctl -u queue-agent-service` shows the enqueue, the announcements and
the agent offer.
Expected today: (2) Agent 2's tick is DISCARDED — the members tab needs its own save (this
is the copy trap the audit names; note it); there is no agent whisper before connect and no
overflow-while-waiting threshold (absent, not broken); the callback offer is switched off
(see 8.4 in `PRESENT-TO-WORKING-TESTS.md`).
Control: `Tell them where they are in the line` OFF, repeat (3) — no position spoken.
Evidence: queue-agent-service lines for both calls; the `announce_position` lua line in
the FreeSWITCH log; two call-history rows (A with the queue wait, B answered fast).

## 2.9 Departments / ring groups — WORKING
Setup: Agent 1 and Agent 2 registered; a free number N; outside mobile.
Steps
1. `Phone System → Groups` → `New group`: `Name` "QA group", `Extension` 3001, `Ring time
   per person (sec)` 20, `If no one answer` = `Send to Voicemail` → Agent 1; members Agent 1
   and Agent 2; ring strategy `Ring All`; media `welcome` / `on hold music` optional. Save.
2. Numbers → N → `Set Forwarding` → `Forward to Group` → QA group → `Submit`. Wait 60 s.
3. Mobile calls N; nobody answers for 25 s.
4. Mobile calls N; Agent 2 answers.
5. Agent 1 dials `3001`.
Expected: (3) both browsers (and desk phones) ring together, then the failover voicemail;
(4) Agent 2 connects and Agent 1 stops ringing; (5) the group rings via the extension.
Router lines: `DEPARTMENT` branch with each member dialled as browser + desk legs;
`internal_target_by_extension` for 3001.
Control: remove Agent 2 from the group, save, wait 60 s, call — only Agent 1 rings.
Evidence: router excerpts for (3)–(5); call-history rows; screenshot of the group row
(`Group · Extension · Manager · Location · People`).

## 2.10 Ring strategies — PARTIAL
Setup: queue with Agent 1 and Agent 2; number N → the queue; the group from 2.9; mobile.
Steps
1. Queue → `routing` → ring strategy select → `Agent With Least Talk Time`. Save. Make one
   queue call answered by Agent 1 for 60 s. Then on the service DB read both agents'
   `talk_time` (Mongo, queue-agent-service) — Agent 1 should be ~60, Agent 2 0.
2. Call again: Agent 2 (least talk) must ring first.
3. Open the queue, change nothing, press Save on any tab. Re-read `talk_time`.
4. Call again.
5. Group from 2.9 → strategy `Round Robin` (if offered) → save; make three calls, answering
   none.
Expected: (2) Agent 2 rings first; (1) counters non-zero after the call.
Expected today: (3) BOTH counters read 0 after the save — campaign-api's queue save wipes
`talk_time`/`calls_answered` — and (4) the strategy falls back to the first agent (this is
the defect; do not retry). (5) the group rings ALL or in plain list order every time — no
rotation (departments have no rotation state; this is the gap).
Control: strategy `Longest Idle Agent` — (2)-style test picks the agent idle longest and
survives a save.
Evidence: the two Mongo reads (before/after save); queue-agent-service lines naming the
strategy (`strategy=`) and the chosen agent; router excerpts for the three group calls.

## 2.11 Last-agent routing — the same caller reaches the same agent — PRESENT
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

## 2.12 Queue priority across queues — MISSING
Confirm honestly absent.
Setup: an admin; a queue.
Steps
1. Queue → `routing` → card `Priority between queues` → `This queue's priority`: options
   `Low · Normal · High · Urgent`. Read the row's badge with `Normal` and again after
   choosing `Urgent` (do not leave it saved).
2. On the service: `grep -c priority /opt/queue-agent-service/*.py` (or the live tree).
Expected: the row is badged `Coming soon` / `In this app only`, or the card is absent. If
the badge reads active after choosing `Urgent` while step 2 finds no priority logic, that
is a screen promise with nothing behind it — record as a defect on this row.
Evidence: screenshot of the card in both states; the grep count.

## 2.13 Ring duration & missed-call routing — PARTIAL
Setup: Agent 1 with number N; Agent 1's own mobile as the outside number; Mobile B to call
from; queue from 2.8 with Agent 1 as member.
Steps
1. Company Rules → `Phone rules` → card `Ring time` → `Ring for` = 15 s → `Save settings`
   (toast `Company ring time saved`). My Phone → `Incoming Calls` → Agent 1's device row
   `Ring For` = 6 times / 30 s. Wait 60 s. Mobile B calls N; time the ring.
2. My Phone → `If Busy / Unanswered / Unreachable` → `Forward to External Number` → Agent
   1's mobile → save; wait 60 s; Mobile B calls N; answer nothing in the browser.
3. Same rule → `Forward to Call Queue` → QA queue; wait; call; do not answer the browser.
4. Queue → `routing` → `Call Queue Members` table → Agent 1 `Ring For` = 10 s; save; call
   the queue's number; do not answer.
Expected: (1) ringing stops at ~15 s (shorter of person/company wins); (2) after ring-out
the mobile rings; (3) after ring-out the queue takes the call; (4) the queue's leg to Agent
1 gives up at ~10 s, not 45.
Expected today: the My Phone description under `If Busy / Unanswered / Unreachable` still
says an outside number / queue / menu "is not followed after one" — that copy predates the
10 Sep router patch; if (2) or (3) FAILS, the patch is not on this switch (record
`patch_after_ring_targets.py` as not applied); if they pass, the copy is stale (defect on
the screen, not the switch).
Control: rule back to `Send to Voicemail` — ring-out lands in Agent 1's mailbox.
Evidence: router lines `ring_seconds` / `company_seconds` and the after-ring branch taken;
timings; four call-history rows; the queue lua leg-timeout line.

## 2.14 Queue overflow — max 1 waiting, the second caller lands on the failover — PRESENT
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

## 2.15 Failover on platform outage — MISSING
Confirm honestly absent.
Setup: an admin.
Steps
1. Numbers → any number → `Set Forwarding` / `Update Forwarding`: every step. Look for a
   "failover number", "if the platform is unreachable" or "carrier fallback" field.
2. `/admin-settings/company/calling`, Company Rules `Phone rules`, `Call Coverage`.
Expected: none exists; `Call Coverage` describes gaps in YOUR routing, not platform
outage, and promises nothing about it.
Evidence: screenshots of the drawer steps; the `Call coverage` page header.

## 2.16 Main-line fallback / no-operator routing — MISSING
HOLD — owner hold (follows 1.1); not tested. Would need the main-line object first, then a
company-level fallback with no-operator vs operators-missed branches; today only per-number
closed/after-ring fallbacks exist (tested in 2.4 and 2.13).

## 2.17 API-driven call router — MISSING
Confirm honestly absent.
Setup: an admin.
Steps
1. Set Forwarding drawer → Call handling → the destination list: no "ask my server" / webhook
   / API destination among the types listed in Conventions.
2. `/admin-settings/integration/data-reporting/manage-webhook`: read the form — it is for
   outgoing event posts (`Type`, `Path`), not a routing decision.
Expected: no control promises routing by API; nothing in the router log ever calls a
customer URL (`grep -c http /opt/fs-xml-api/*.py` shows only the platform's own hosts).
Evidence: screenshot of the destination list and the webhook form.

---

Rows covered: 32 / full scripts: 19 / honesty checks: 8 / holds: 5.


# 03 User calling features

## 3.1 Extension dialing — WORKING
Setup: Agent 1 and Agent 2 in the console; know one menu extension and one group extension
from `/admin-settings/phone/ivr` and `/admin-settings/phone/departments`; a spare unused
extension (e.g. 1999) confirmed absent from Directory → `People` (`Extension` column).
Steps
1. Agent 1: console dial field (`Search contacts or dial a number`) → type `1001` → the
   directory row shows `<Agent 2> · ext 1001` → press `Call`. Agent 2 answers, talk 5 s, end.
2. Dial the menu extension; press one key on `Keypad`. Dial the group extension.
3. Dial `1999`.
Expected: (1) Agent 2 rings and the stage shows `Connected`; (2) the menu greeting plays and
the key is taken; the group members ring; (3) the call ends quickly with a not-found outcome
(no ringing, no voicemail).
Control: (3) vs (1) — an unknown extension must not fall into anyone's voicemail; if 1999
reaches a mailbox, the internal context is matching too loosely.
Evidence: router lines for the four calls (`internal` context; the `ivr <uuid>` / group bridge
lookups for step 2); four call-history rows (`/reports/call-history`, To = the extension); a
screenshot of the `ext 1001` directory row under the dial field.

## 3.2 Hold / resume — WORKING
Setup: Agent 1 in the console; the outside mobile.
Steps
1. Mobile calls Agent 1's number; answer. Both talk.
2. Agent 1 presses `Hold` (status pill turns `On hold`). Wait 20 s. Speak on both sides.
3. Agent 1 presses `Resume` (pill back to `Connected`). Speak on both sides.
4. Repeat 2–3 twice more on the same call, then `End call`.
Expected: (2) the mobile hears hold music and neither side hears the other; (3) two-way audio
returns within 1 s; (4) each cycle behaves the same; the call does not drop at any point.
Control: during (2) `Mute`/`Unmute` must still toggle independently — Hold is not a mute.
Evidence: `pm2 logs esl-manager` hold/unhold lines with the call uuid; FreeSWITCH log showing
the re-INVITE per toggle; one call-history row whose Duration covers the whole call; note the
hold-music heard (queue/company media, since there is no main line).

## 3.3 Blind transfer — WORKING
Setup: Agent 1 in the console; Agent 2 signed in; a third person (ext 5541 or any extension
with NO registered device); the outside mobile.
Steps
1. Mobile calls Agent 1; answer. `Transfer` → search `1001` → `Transfer now`.
2. Agent 2 answers; confirm the mobile is talking to Agent 2 and Agent 1's stage is idle.
3. New call from the mobile to Agent 1; `Transfer` → type the offline extension →
   `Transfer now`.
4. Wait; listen on the mobile.
Expected: (2) hand-off with no consult and no hold music longer than ~1 s; (3–4) the mobile
hears the offline person's voicemail greeting and can leave a message — the call is NOT
dropped (`transfer fallback → VOICEMAIL <ext>` in the router).
Control: step 1 repeated with `Ask first` instead — Agent 2 must NOT ring straight away
(that path is 3.4).
Evidence: router lines `transfer` context + the fallback line for the offline case;
`journalctl -u kamailio | grep "dropping unauthorized"` shows nothing new; call-history rows
(two legs for step 1; a `Voicemail`-tagged row for step 4); screenshot of the transfer sheet.

## 3.4 Warm (attended) transfer — consult, complete; consult, cancel (SIP path proven 14 Sep with three software phones; this is the console click-through) — WORKING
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

## 3.5 Transfer to voicemail / personal hold queue — PARTIAL
Setup: Agent 1 in the console; Agent 2 signed in (so 1001 is reachable — the point is that it
must NOT ring); the outside mobile. Router marker check from the header first.
Steps
1. Mobile calls Agent 1; answer. `Transfer` → type `1001` (a plain 3–5 digit extension makes
   the third button appear) → press `To voicemail`.
2. Listen on the mobile; leave a 10 s message; hang up.
3. Desk-phone variant: Agent 2 on a handset, with a live call, transfers it to `*991000`.
4. Wait 90 s. Agent 2 opens console → `Voicemails` tab.
5. Look for any "hold queue" / "claim" control anywhere in the console (there is none).
Expected: (1–2) Agent 2's phone never rings; the mobile hears Agent 2's voicemail greeting,
then the beep; (4) a row tagged `Voicemail` from the mobile's number, `Play recording` works.
Expected today: step 5 finds no personal hold queue — that half of the row is still missing
(this is the defect; nothing to retry).
Control: the same transfer with `Transfer now` rings Agent 2 — proves the `*99` prefix, not
luck, chose the mailbox.
Evidence: router line `transfer to voicemail src=1000 dst=1001`; `save-voicemail.lua` in the
FreeSWITCH log; `journalctl -u recording-upload.service` shipping `msg_<uuid>.wav`;
call-history row `is_voicemail=1`, `vm_target_extension=1001`; screenshot of the `To voicemail`
button.

## 3.6 External / outside transfers — PARTIAL
Setup: a TEST company; Agent 1 in the console; Agent 2 on a desk phone; the outside mobile
and a second number you own (Mobile B). Router marker: `grep -c "external transfer refused by
company policy" …dialplan_service.py`.
Steps
1. Type `/admin-settings/company/calling` (not in the menu) → card `Transferring a call
   outside the company` → turn OFF `Allow team members to transfer calls outside of the
   company` → Save. Wait 60 s.
2. Mobile calls Agent 1; answer; `Transfer` → type Mobile B's full number → `Transfer now`.
3. Agent 2 (desk phone) takes a call from the mobile and transfers it to Mobile B from the
   handset's own transfer key.
4. Turn the switch back ON, wait 60 s, repeat 2.
5. With the switch ON and `Allow transfers to international numbers` OFF, transfer to
   `+44 20 7946 0958`.
Expected: (2) refused in the app: `This transfer is not allowed.`; (3) refused on the switch —
the caller stays with Agent 2 or ends with a rejected cause, Mobile B never rings; (4) Mobile B
rings. Expected today: (5) goes through to the carrier — the international sub-switch is not
read by the router yet (this is the defect; hang up on ringback).
Control: an internal transfer (to 1001) works in every state of the switches.
Evidence: router line `external transfer refused by company policy` for (3) and none for (4);
call-history rows with different Status; screenshot of the two switches; the app alert text.

## 3.7 Call park & pickup — proven with three software phones 14 Sep; a human re-run with the console — WORKING
Setup: two web consoles A and B in one tenant; an outside phone.
Steps
1. Outside → the tenant's number; A answers; A presses `Park`. Toast: "Parking. The slot shows in
   the Parked calls bar; a colleague presses Pick up there, or dials * and the slot number (for
   example *71)."
2. Within 5 s, B's console (and A's) shows the amber `Parked call · 71 · <caller> · 0:0N · Pick up`.
3. B presses `Pick up`.
4. Park a second call from A; on B dial the slot the bar shows (e.g. `*72`) by hand.
Expected: (1) the caller hears hold music; (2) the strip names the caller's number (or "Number
withheld") and the wait time climbs each second; (3) B is talking to the caller, the strip
disappears within 5 s; `docker exec mcm-freeswitch fs_cli -x valet_info` showed the slot while
parked and is empty after. (4) manual pick-up works too.
Control: with nothing parked the strip is absent (no empty bar). Dialling a slot that is EMPTY
parks YOU in it (switch design, verified 14 Sep) — so only dial a slot the bar shows.
Evidence: screenshots of the strip on both consoles; `valet_info` before/after; call-history rows.

## 3.8 Call flip / switch between devices — MISSING
Confirm honestly absent. Agent 1 on a live call in the console with a desk phone also
registered to 1000. Look at the control row and the `⋯`/panel tabs (`Copilot · Summary ·
Transcript · Notes · History · Contact`): there must be no "flip", "move to my desk phone"
or "switch device" control, and nothing on My Phone promises one. Dialling `*` codes for a
flip is not documented anywhere on screen. Evidence: screenshot of the control row during the
call. (No "flip" label exists in source — expected.)

## 3.9 Three-way / conference — add a third party, merge, everyone hears everyone — PRESENT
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

## 3.10 Call waiting — proven 14 Sep with software phones; this is the console click-through — WORKING
PRECONDITION: on the live host `grep -c "def busy_action_route" /opt/fs-xml-api-1.2.5/dialplan_service.py` = 1
(present since 10 Sep 18:01).
Setup: Agent 1 in the console; the outside mobile and Mobile B; Agent 1's number.
Steps
1. My Phone → `Call Rules` → `When Already On A Call` switched OFF (reads "Call waiting"). Save.
2. Mobile calls Agent 1; Agent 1 answers. Mobile B calls Agent 1's number.
3. Agent 1 answers the second card; then switches back; then ends both.
4. Switch `When Already On A Call` ON ("Second calls sent away"), destination = Agent 1's
   voicemail. Save; wait 60 s. Repeat step 2.
Expected: (2) a second incoming card appears in the console while the first call is up, with
its own caller name; (3) the first call is held while the second is taken, both end cleanly,
two rows in call history. (4) Mobile B never rings the console: it hears Agent 1's voicemail
greeting; router log `busy rule applied` (person_on_call over `show channels`), call row tagged.
Control: with Agent 1 NOT on a call, the rule in (4) does nothing — Mobile B rings normally.
Evidence: screenshots of the second card and of the Call Rules switch in both states; the two
router lines; the four call-history rows.

## 3.11 Do Not Disturb — WORKING
Setup: Agent 1 (browser, `Available`) and Agent 2; the outside mobile; a queue with Agent 1 as
a member and Agent 1 on duty.
Steps
1. Agent 1: avatar menu (top right) → presence chip → pick `Do not disturb` (tooltip: `Calls
   to you go to your voicemail, inside and outside. Queue calls still reach you.`). Wait 60 s.
2. Mobile calls Agent 1's number. Agent 2 dials `1000`.
3. Mobile calls the queue number.
4. Switch to `Busy` (tooltip: `Colleagues go to your voicemail. Calls from outside still ring
   you.`). Wait 60 s. Repeat 2.
5. Back to `Available`; wait 60 s; mobile calls Agent 1 once more.
Expected: (2) neither call rings the browser; both hear Agent 1's voicemail greeting; (3) the
queue call DOES ring Agent 1 (by design); (4) the mobile rings Agent 1, Agent 2 gets voicemail;
(5) rings normally.
Control: (5) vs (2) — the only change is the chip. If (2) rings, the router is not reading
`call_forwarding.status`/`dnd`, or the 60 s cache has not expired.
Evidence: router lines naming the rule (`dnd` / `busy` → voicemail) for each call in (2)
and (4); DB `call_forwarding.status` = `dnd` then `busy` then `online` for Agent 1;
call-history rows tagged `Voicemail`; screenshot of the chip in each state.

## 3.12 Call forwarding & simultaneous ring — outside number rings in parallel, with the press-1 guard — PRESENT
PRECONDITION (13 Sep): the API save rule must be live — `grep -c normaliseForwardingRows /var/www/prod/default-api/dist/controllers/AuthController.js` on the live host = 1. Extra control: save the outside-number row switched ON with the number field EMPTY → after reload the row shows OFF (the server switched it off); save it with `+1 (415) 555-0100` → the stored number is `14155550100`.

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

## 3.13 Find-me / follow-me / sequential ring — sequential ring order honoured — PRESENT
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

## 3.14 Executive assistant / delegation — MISSING
Confirm honestly absent. Open `/admin-settings/people` → edit Agent 1 → every step (`Call
Rules`, `Greetings`, skills): no "assistant", "answer on behalf", "shared line" or
"delegate" control; Directory → `People` row details show `Extension` and `Status` only.
The console `Transfer`/`Add` sheets offer no "answer for" option. Evidence: screenshots of the
person editor steps. (No matching label exists in source — expected.)

## 3.15 Call blocking — PRESENT
Setup: Agent 1 in the console; the outside mobile (the number to block); Mobile B; a phone
that can withhold its number (dial `*67` / "Show my caller ID" off). Router lines:
`blocked caller` with `call_blocked=<treatment>-<kind>`.
Steps
1. Directory → `Blocked` (`/directory?view=blocked`) → `Block a number` → `Who to block` =
   `A number`, `Number` = the mobile, `What to stop` = `Calls and faxes`, `What the caller
   gets` = `Send to voicemail`, `Whose numbers` = `My numbers`, `Reason` = `Telemarketing` →
   `Block this number`. Toast `Blocked.`; the row appears. Wait 60 s.
2. Mobile calls Agent 1's number. Mobile B calls Agent 1's number. Mobile calls Agent 2's number.
3. New entry for Mobile B with `What the caller gets` = `Block everything`, `Whose numbers` =
   `Every number the company owns`. Wait 60 s. Mobile B calls Agent 1, then Agent 2.
4. New entry `Who to block` = `Anonymous callers`, treatment `Block everything`. Wait 60 s.
   Call Agent 1 with the number withheld.
5. New entry `Who to block` = `A prefix` (the mobile's first 4 digits), `What to stop` =
   `Texts`. Call from the mobile.
Expected: (2) the mobile never rings Agent 1 and lands in voicemail (row `call_blocked=
voicemail-number`), the row's `Stopped` count goes up; Mobile B rings; the mobile still
rings Agent 2 (My numbers = Agent 1's line only). (3) Mobile B hears three rising tones and
the call drops before ringing anyone, on both numbers (`call_blocked=reject-number`, 603).
(4) the withheld call gets the same tones (`reject-anonymous`). (5) a texts-only entry
does NOT stop the call — the mobile is still treated by the entry from step 1.
Control: `Unblock` each row (toast `Unblocked.`), wait 60 s, call — everything rings again.
Evidence: router lines for 2-4; call-history rows with their Status; screenshot of the
block rows with `Stopped` counts.

## 3.16 Spam filtering — MISSING
Confirm honestly absent. Mobile calls Agent 1 from a number in no contact list and not on the
block list: the ringing card shows the number only — no score, no "likely spam" label. Open
`/reports/call-history`: the `Status` filter offers `Spam`, but that value only appears on
rows whose block-list treatment was `Mark as spam` (see 3.15) — nothing scores a call.
Directory → `Blocked` → `Who to block` = `Callers who withhold their number` exists but, per
3.15, is not enforced. Evidence: the ringing-card screenshot; the empty `Spam` filter result.

## 3.17 Presence & custom status — PARTIAL
Setup: Agent 1 and Agent 2 in two browsers; a third browser (User C) on Directory → `People`
(`/directory?view=people`) with the `Presence` column visible.
Steps
1. Agent 1: avatar menu → presence chip → `Busy`. User C watches the `Presence` cell for
   Agent 1 (no reload).
2. Agent 1 → `Do not disturb`, then `Available`.
3. Agent 2 makes a call; User C watches Agent 2's cell.
4. Agent 2 closes the browser entirely; wait 2 minutes.
5. Look for a free-text status / "in a meeting" / timer control on the chip.
Expected: (1–2) the cell changes to `Busy`, `Do Not Disturb`, `Available` within a few
seconds; (3) `On Call` during the call and back after; the routing side of each state is
proved in 3.11. Expected today: (4) may stay `Available` instead of `Offline` — the 3 Sep
finding (no offline value) is unverified (record what you see; this is the defect if it does
not clear); (5) there is no custom status, timer or calendar state (this is the defect).
Control: the People `Presence` filter set to `Busy` lists Agent 1 only during step 1.
Evidence: screenshots of the People row per state; `pm2 logs socket-presence-api` /
`/user-activity-list` output; DB `call_forwarding.status` values.

---


# 04 Voicemail & recording

## 4.1 Personal voicemail — WORKING
Setup: Agent 2 signed OUT everywhere (no registration for 1001); Agent 1 in the console; the
outside mobile; Agent 2's `Greetings` slot `Voicemail` set to a recorded greeting
(`/admin-settings/account/greetings`, flag `Voicemail: Active`).
Steps
1. Mobile calls Agent 2's number; listen; after the beep leave a 15 s message; hang up.
2. Agent 1 dials `1001`; leave a 5 s message.
3. Wait 90 s. Agent 2 signs in → console → `Voicemails` tab → open the top row.
4. `/reports/voicemail`: find the same two rows (`Date · From · DID · To · Status · Duration`).
5. Check Agent 2's email inbox for 5 minutes.
Expected: (1) Agent 2's own greeting, not the stock one; (3) two rows tagged `Voicemail`,
`Play recording` plays both voices' messages, `Download recording` saves the wav;
(5) NO email arrives — `/admin-settings/account/notifications` carries the banner `Voicemail
and missed-call alerts have stopped.` and Company → Voicemail (typed URL
`/admin-settings/company/voicemail`) says `Saved here, but nothing sends the email yet.`
That silence is the documented state, not a failure of this row.
Control: Agent 2 signed in and answering — no `Voicemail` tag on that row.
Evidence: FreeSWITCH log `save-voicemail.lua` for both uuids; `journalctl -u
recording-upload.service` lines shipping `msg_<uuid>.wav`; `journalctl -u cdr-ingest.service`
write; DB `call_history.is_voicemail=1`, `recording_file=msg_…wav`, `vm_target_extension=1001`.

## 4.2 Shared / group voicemail — MISSING
Confirm honestly absent. `/admin-settings/phone/departments` → edit a group → the after-ring
choice offers `Send to Voicemail` of a PERSON (the `Select` box lists people), an extension, a
number or hang up — no group mailbox. Console `Voicemails` tab has no group filter; a message
left after a group ring shows under the chosen person only. Evidence: screenshot of the group
after-ring picker; one such voicemail row showing `vm_target_extension` = that person.

## 4.3 Visual voicemail — WORKING
Setup: the two messages from 4.1 exist; the mobile's number saved as contact "QA Caller" in
Directory → `Contacts`; Agent 2 in the console.
Steps
1. Console → call list → tab `Voicemails`. Read the row: name, number, time, tag.
2. Click the row → call record opens on the right; press `Play recording`; press it again
   (`Hide player`); press `Download recording`.
3. `/reports/voicemail` → `Action` → `Play` on the same call; filter `Contact Name` =
   "QA Caller".
4. Open the same list on a phone-sized window (≤ 480 px).
Expected: (1) the row reads "QA Caller" (not `Not in contacts`), tag `Voicemail`, message
length as Duration; (2) audio plays with both voices, the file downloads as `msg_<uuid>.wav`;
(3) the report finds the row by contact name and plays it; (4) the list and the player remain
usable (note any clipping — the row's own limit says mobile is thin).
Control: the `Calls` tab shows the same call WITHOUT the `Voicemail` tag only if it was
answered — a voicemail must not appear twice with different tags.
Evidence: screenshots of both lists; the media URL that played
(`/api/media/<company>/recording/msg_<uuid>.wav` → 200 audio/wav in DevTools → Network).

## 4.4 Voicemail transcription — coming-soon / AI item — MISSING
HOLD — not tested. It would need asr-manager (Deepgram) running on this portal
(`systemctl is-active asr-manager` is `inactive`) and the transcript written next to the
message. Honesty check only: Company → Voicemail (typed URL) card `Voicemail to text` is
badged `Active` in source with the note "Read for every new message" — that over-promises
against this row (0 transcripts ever); log it as a label defect. A voicemail row must show
`No transcript stored` on `Open transcript`.

## 4.5 Voicemail management (assign / resolve) — PARTIAL
Setup: a voicemail row from 4.1; Agent 2 (owner) and Agent 1 in two browsers. Precondition:
find out whether tenant-api carries the voicemail-action routes on the box that serves the
site (`curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer <token>"
"$API/api/tenant/voicemail/actions"` — 404 = not deployed).
Steps
1. Agent 2: console → `Voicemails` → open the row. Panel `Voicemail follow-up` shows `Not
   reviewed yet`.
2. `Assigned to` = Agent 1; `Note` = "Called back, left a message"; `Save`.
3. Agent 1 reloads, opens the same row; ticks `Resolved`; `Save`.
4. Agent 2 reloads, opens the row.
5. Look for a "mark unheard" or "heard" toggle (there is none — heard state is set on the
   switch when `*97` plays the message; label not found in source).
Expected: (2) toast `Voicemail updated.`; (3) header shows `Resolved by <Agent 1>`; (4) Agent 2
sees the assignment, the note and the resolved mark with no refresh beyond the reload.
Expected today (if the precondition returned 404): the panel shows `There is nothing to fetch
for this voicemail right now — follow-up isn't available yet.` and `Save` reports `Could not
save. The voicemail workflow may not be enabled yet.` (this is the defect — backend release
owed; do not retry).
Control: a non-voicemail call record shows no `Voicemail follow-up` panel at all.
Evidence: screenshots per step; `GET /api/tenant/voicemail/action?call_uuid=<uuid>` body
(assigned_to, resolved, resolved_by, note); `pm2 logs tenant-api` for the POST.

## 4.6 Greetings (per user / line / menu) — WORKING
Setup: Agent 2 signed out (so calls to 1001 reach voicemail); a queue and a menu you can
call; Agent 1 as admin; the outside mobile.
Steps
1. Agent 2: `/admin-settings/account/greetings` → slot `Voicemail` → pick a recording you
   made (or upload one with a recognisable phrase) → `Save greetings`. Reload the page.
2. Mobile calls Agent 2's number; listen.
3. Admin: `/admin-settings/people` → Agent 2 → `Greetings` step → switch the `Voicemail`
   slot to the stock default → `Save changes`. Reload. Call again.
4. Queue → `audio` tab: set the welcome and hold media; call the queue with nobody available.
5. Menu (`/admin-settings/phone/ivr`) greeting: call the menu number.
Expected: (1) after reload the same file is still selected (the 5 Sep `is_default`/uuid
regression check); (2) the phrase from step 1; (3) the stock greeting; (4) welcome then hold
media; (5) the menu greeting.
Control: a slot the company has locked shows `Set by your company, so you cannot change it
here.` and is greyed — and the call plays the company's file.
Evidence: router lines `fetch_greeting` / `welcome` per call; the saved greeting JSON on the
person (uuid + is_default present after each save); screenshots before/after reload.

## 4.7 Manual / on-demand recording — WORKING
Setup: a company whose Company → Phone rules recording mode is on-demand only (automatic
off); Agent 1 in the console with `reports.action.call_recording_listen`; the outside mobile.
Steps
1. Mobile calls Agent 1; answer; talk 10 s; press `Record` (button reads `Recording`); talk
   20 s; `End call`.
2. Agent 1 calls the mobile; answer; do NOT press Record; talk 10 s; end.
3. Wait 90 s. Console → tab `Recordings`; open the first call → `Play recording` →
   `Download recording`.
4. `/reports/call-recording` → `Action` → `Play`; `/reports/call-history` → the same row.
5. `/admin-settings/account/preferences` → card `Automatic & On Demand Call Recording`.
Expected: (1) the recording notice plays when Record is pressed; the row carries `Recorded`
and the audio holds both voices from the press onward; (2) no `Recorded` tag, `No recording`
tooltip; (3–4) the same file plays in all three places and downloads; (5) the card carries
`Saved, not applied yet. Your company's rule is what the switch follows today.`
Control: a person WITHOUT the listen permission sees `Your plan does not allow listening` /
no `Play` — and the API row for them has no `recording_file`.
Evidence: FreeSWITCH log `ondemand_recording=true` + `upload_recording.lua`;
`journalctl -u recording-upload.service` "stored and linked"; DB `recording_file` set on row
1 and NULL on row 2; the file under `/opt/call-recordings/`.

## 4.8 Automatic / always-on recording — company mode "all", one inbound + one outbound, both play — WORKING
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

## 4.9 Recording consent greeting / two-party consent — PARTIAL
Setup: the company from 4.8 (automatic recording on); admin on `/admin-settings/company/policies`
→ card `Call recording notice`; a US number you own in a two-party-consent state (e.g. a
California 415 number) and one elsewhere; Agent 1.
Steps
1. Policies → `Announce recording to callers` ON → Save. Wait 60 s. Mobile calls Agent 1;
   listen before the connect. Agent 1 calls the mobile; listen after answer.
2. Set a custom wording on the card (if the audio maker is offered) → Save; call again.
3. Turn `Announce recording to callers` OFF → Save; wait 60 s; call again.
4. Call the 415 number and the other number from the console; listen to both.
Expected: (1) the stock notice plays inbound before connect and outbound at answer; (2) your
wording replaces the stock file; (3) no notice but the call is still recorded (`Recorded`
tag). Expected today: (4) both calls get the SAME treatment — there is no area-code list that
skips or forces the notice, and no "verified greeting" badge on the card (this is the defect).
Control: the company with recording OFF plays no notice in any state of the toggle.
Evidence: router `recording_mode` lines showing the notice action present/absent; the four
call rows; screenshot of the card in each state; note the exact wording heard.

## 4.10 Recording storage, access window & retention — EXCLUDED
EXCLUDED by the owner on 10 Sep 2026 — not tested. What it would need: a per-target
retention window with a live purge (Policies → `Data retention` → `Days to keep` is saved,
and the nightly 03:40 UTC sweep only reports until switched to live mode), an access window,
and customer-managed keys. Access itself is fine to spot-check in passing: `GET
/api/media/direct/<co>/recording/x.wav` without a token must return 401 (the X3 hole closed).

## 4.11 Recording backup / export — MISSING
Confirm honestly absent. Company → `Policies` and `/reports/call-recording`: no "export all",
"backup to my storage" or bucket/credential field anywhere; the only per-call actions are
`Play` and the console's `Download recording`; the report page's download icon exports the
CSV of rows, not audio. Evidence: screenshots of the report toolbar and the Policies page;
media-api endpoint list (7 endpoints, none named backup).

---


# 05 Emergency calling

## 05.1 E911 registration (office / company address) — EXCLUDED
EXCLUDED BY OWNER — not tested. The screen at `/admin-settings/company/emergency-address`
(fields `Street address (line 1)`, `Postal code`, `Emergency callback number`, tick "I understand
this address is only written down…", `Save settings`, toast `Emergency address saved. It is
recorded, not routed.`) is honest and stays as is. Would need: a carrier address API
(DIDWW / 46 Labs), a per-site model, and a router branch for 911 (ref 5.1).

## 05.2 Personal working locations (nomadic E911) — (held with the module) — STORED-ONLY
HOLD — not tested. No person-level address field was found in `people/update-forwarding`
(the only "address" there is the sign-in email). Would need: up to 10 saved locations per
person, a picker in My Phone, and 5.1 first (ref 5.2).

## 05.3 Dynamic E911 (auto location) — (held with the module) — MISSING
HOLD — not tested; nothing to check honestly absent beyond `grep -ri "nomadic\|working location"
src/` = 0 files. Would need network-keyed location detection for the browser softphone,
after 5.1/5.2 (ref 5.3).

## 05.4 Emergency address per device (room / desk phones) — (held with the module) — MISSING
HOLD — not tested. The add-phone form has `Location` (a site pick) but no dispatchable
address; `sip_devices` has no address column. Would need a per-device address / ELIN zone
and 5.1 first (ref 5.4).

## 05.5 Emergency call alerts & change-of-address notifications — (held with the module) — MISSING
HOLD — not tested. Company › Alerts (`/admin-settings/company/alerts`) is queue-metric alerts
only; no rule type for "911 dialled". Would need a router hook on 911/emergency plus
notification-api email/SMS (ref 5.5). Regulatory: Kari's Law on-site notification.

## 05.6 E911 testing (933 readback) — (held with the module) — MISSING
HOLD — not tested. `933` in the router today = nothing (the only "933" hits in src are a
pricing dropdown and a blocking helper). Would need the carrier's test number once 5.1
registers addresses (ref 5.6).

---


# 06 Devices & endpoints

## 06.1 Desk phone provisioning — WORKING
**Setup**: one supported handset (Yealink T4x/T5x, Poly VVX, Cisco SPA5xx or Grandstream), factory
reset, on the office LAN, MAC read off its label; Agent 2 as its owner; Agent 1 in the console.
**Steps**
1. Desk phones → `User phones` → `Add user phone`: `What kind of phone` = `User phone`, `Vendor`,
   `Model` (the picker is grouped by product line, e.g. `Desk phones (T series)` /
   `VVX desk phones` / `SPA300 and SPA500 series` — pick from a group, not by typing a code),
   `MAC address` (format `80:5E:C0:A1:B2:C3`), `Belongs to` = Agent 2 → save. Toast `<MAC> added.`
2. Open the row's credentials dialog (Actions column; button label not found in source): copy
   `Provisioning URL`, `Login`, `Secret`. In a terminal: `curl -u <Login>:<Secret> <Provisioning URL>`.
3. On the handset's web page enter the URL as its `Server URL` (Yealink) / `Server Address`
   (Poly) / `Config Server Path` (Cisco) with the same login; reboot it.
4. Watch the list (`Checked just now` refreshes every 20 s) until `State` = `Registered`.
5. Agent 1 dials 1001. Answer on the handset. Press the handset's Hold key, then resume.
6. Same call: handset blind-transfers to 1000 (Transfer → 1000 → Transfer); then a fresh call
   attended-transfers (Transfer → 1000 → wait for answer → Transfer).
7. Mobile leaves Agent 2 a voicemail; look at the handset's message light.
**Expected**: (2) the curl returns the vendor config (account, NTP, admin password, expiry 300);
(4) `Registered`, `Last seen` populated; (5) hold music on Agent 1's side, talk resumes; (6) both
transfers land on Agent 1, no dropped leg; (7) the light comes on, and goes off after the
voicemail is heard (`*97` from the handset).
**Control**: add a second phone with a made-up MAC — it stays `Ready to register`, never
`Registered`; `curl` with a wrong `Secret` returns 401.
**Evidence**: `fs_cli -x "show registrations"` line for `1001_p1`; `journalctl -u kamailio | grep
"dropping unauthorized"` shows nothing new for the transfers (the 10 Sep BYE fix); two
call-history rows; NOTIFY line `Messages-Waiting: yes` in the FreeSWITCH log; screenshot of
the row in `Registered` state.

## 06.2 BYOD vs vendor-supplied handsets — PRESENT
**Setup**: a handset the customer bought themselves (any catalogue model), factory reset.
**Steps**
1. Add it as in 06.1 steps 1–4.
2. Look at the add form and the edit form (`Save changes`) for any field that says where the
   phone came from.
3. Company › Desk phones → `Self setup` → `People may set up their own desk phone` on →
   `Save desk phone settings`. Sign in as Agent 2 → My Phone → `Add a desk phone` (MAC + make and
   model) → `Add phone`; toast `… added. Plug it in and it will pick up its settings.`
4. Turn `Self setup` off, repeat step 3 as Agent 2.
**Expected**: (1) the customer's own phone provisions exactly like ours — that is what BYOD
means here; (3) the phone appears under `Your desk phones` and in the admin list with
`Belongs to` = Agent 2; (4) the server refuses the add (error shown under the form).
**Control**: step 2 finds NO "supplied by" / purchase field (label not found in source — that is
the gap versus ref 6.2, not a failure); step 4 must refuse, otherwise the `Self setup` switch is
screen-only (the 8 Sep finding) and the row stays PRESENT.
**Evidence**: screenshots of both forms; the 403/422 body from step 4 (DevTools → Network);
the admin list row.

## 06.3 Line keys, BLF & sidecars — MISSING
**Confirm honestly absent**: `grep -ri "BLF\|line key\|speed dial" src/pages src/lib` = 0
product hits (one `Line key` string is a Captain chat helper, unrelated). On a registered
handset from 06.1, the line keys show only the account label; no key is pushed for park
(`*71`), a colleague or a group. Handset check: press an unused key — nothing happens.
**Control**: the phone's own web page can still set a BLF key locally; that proves the handset
can, and the platform does not (ref 6.3).

## 06.4 Guest login / hot-desking — MISSING
**Confirm honestly absent**: `grep -ri "hot desk\|guest login" src/pages` hits only
`pages/pricing` and the video guest screen — no PIN login on a handset. On the 06.1 handset there
is no login/logout soft key; changing the owner needs Desk phones → row → `Belongs to`.
**Control**: the row edit works (owner changes, phone re-registers as the new person's login) —
that is admin reassignment, not hot-desking (ref 6.4).

## 06.5 Room / common-area phones — (copied verbatim; room-phone extras HOLD) — WORKING
**Setup**: one supported handset (MAC known) on the office LAN; Agent 2.
**Steps**
1. `/admin-settings/desk-phones` → tab `Room phones` → `Add room phone`: `Kind of phone` =
   `Room phone`, `MAC address`, `Room extension` = 2001, `Name` = "Reception". Submit.
2. Provision the handset (its setup guide is linked on the row). Wait for the `Registered`
   column to turn on.
3. Agent 2 dials `2001`.
4. Unplug the handset, wait 2 minutes, dial `2001` again.
**Expected**: (3) the room phone rings and the call connects on pick-up; caller sees "Reception".
(4) the call does not ring forever — it ends with a not-registered outcome (there is no
voicemail on a room phone).
**Control**: dialling a person's extension (1001) still rings that person, so the router path
for people is unaffected.
**Evidence**: `Registered` column screenshot; router log for `2001` (the `room_phone_by_extension`
lookup); call-history rows for both calls.
HOLD: room-phone extras (own hours / greeting / voicemail, operator role — ref 6.5) are on hold
per owner 8 Sep; not tested.

## 06.6 Desktop app / softphone — WORKING
**Setup**: Agent 1 in the console on the office network; a second laptop on a strict network
(guest Wi-Fi that blocks UDP, or a phone hotspot with a VPN); the 06.1 handset registered for
Agent 2 while Agent 2 is ALSO signed in to the console.
**Steps**
1. Agent 1 calls the outside mobile from the console; talk 30 s both ways; hang up.
2. Mobile calls Agent 2's number.
3. Answer on the handset; hang up. Call again; answer in Agent 2's browser.
4. Move Agent 1 to the strict network, sign in, repeat step 1.
**Expected**: (1) two-way audio, the call survives past 15 s and 120 s; (2) the browser AND the
handset ring together (two registrations for one person: `1001_web` and `1001_p1`); (3) whichever
answers takes the call and the other stops ringing.
**Expected today (this is the defect)**: (4) on the strict network the call connects and stays
SILENT or drops at ~15 s — TURN is UDP-only, no TCP/TLS fallback.
**Control**: step 4 back on the office network works again — proves it is the relay, not the account.
**Evidence**: `fs_cli -x "show registrations"` showing both `1001_web` and `1001_p1`; router log for
step 2 dialling both legs; `chrome://webrtc-internals` on the strict network showing no `relay`
candidate pair; call-history rows.

## 06.7 Mobile apps — BROKEN
**Setup**: the iOS or Android app installed; Agent 2's login; the web login open beside it.
**Steps**
1. Sign in on the web at `/login` (the Turnstile widget must pass before `Sign in` enables).
2. Sign in with the same details in the mobile app.
3. Have the mobile call the queue or Agent 2's number while the app is open.
**Expected**: (1) web login works.
**Expected today (this is the defect)**: (2) the app's login fails — it sends no `captchaToken`
and the server has required one since 3 Sep; (3) nothing rings on the app, and the router log
shows no mobile leg (only `_web` / `_p1`).
**Control**: DevTools → Network on the web login shows `captchaToken` in the POST body; the app's
request (proxy or server access log) has none — that is the whole cause.
**Evidence**: the app's error screenshot; the server-side 4xx line for the app's login;
router log excerpt for step 3.

## 06.8 Browser / WebRTC calling & CTI — WORKING
**Setup**: Agent 1 in the console; the outside mobile; a HubSpot sandbox if 11.1 is set up.
**Steps**
1. Console → keypad → dial the mobile → `End call` after 20 s. Console → `Inbound` chip after
   the mobile calls back and Agent 1 answers.
2. Mid-call press `Mute`, `Hold`, `Keypad` (send `1`), `Record`, `Speaker` in turn.
3. Open `/hubspot-dialer` and `/crm-widget` in new tabs; place one call from each.
**Expected**: (1) both calls connect with two-way audio and appear in the call list under the
right chip; (2) each control acts (hold music heard on the mobile, DTMF heard, `Recording`
label toggles); (3) both embedded dialers place a call that shows in the same call list.
**Control**: a browser with the microphone blocked cannot place the call (permission error
shown) — proves the audio path is the browser's, not the switch's.
**Evidence**: `fs_cli -x "show channels"` during a call; call-history rows for all four calls;
screenshot of the control row; "Chrome extension: NOT DETERMINED" stays until one is found.

## 06.9 ATA / analogue adapters — PARTIAL
**Setup**: a Cisco SPA112 or SPA122 with an analogue handset on port 1 (and a fax machine on
port 2 if you have one); Agent 2 as the owner.
**Steps**
1. Desk phones → `Add user phone` → `Vendor` = Cisco → `Model` = `SPA112` (group
   `SPA300 and SPA500 series` — if SPA112 is not listed there, note where it is) → MAC → save.
2. Provision it from the credentials dialog (`Profile Rule` row for Cisco); wait for `Registered`.
3. Agent 1 dials 1001; answer on the analogue handset; hang up.
4. Fax port: send a 1-page fax from the machine to an outside fax line you control.
**Expected**: (2) registers; (3) two-way audio.
**Expected today (this is the defect)**: (4) no T.38 / fax pass-through is configured for the ATA
— the fax either fails or is unreliable; record the result either way.
**Control**: the same 1-page fax sent from `/inbox` → `Fax` → `New fax` (7.5 path) arrives — proves
the outside line works and the ATA fax path is the gap (ref 6.9).
**Evidence**: `show registrations` line for the ATA; call-history row; the fax machine's report.

## 06.10 Device administration & credentials — PARTIAL
**Setup**: the 06.1 handset registered; a packet capture point (the handset's own pcap page or
`tcpdump` on the switch box).
**Steps**
1. Credentials dialog → manual section: read `Transport` and `Port`.
2. `fs_cli -x "show registrations"`; then `fs_cli -x "sofia status profile internal reg"` for
   `1001_p1` and read the contact URI.
3. Place a call to the handset; on the switch `fs_cli -x "uuid_dump <uuid>" | grep -i "srtp\|secure"`.
4. Credentials dialog → `Issue a new password` → toast `New SIP password issued. Update the phone
   with the new details.` Watch `State`.
5. Desk phones → row → `Remove` (`Remove this desk phone?`) → toast `Desk phone removed.`
6. Look for a reboot/resync button on the row and for any registration alert under
   Company › Alerts.
**Expected**: (1) `Transport` = `TLS`, `Port` = 5061 (default transport tls since 9 Sep);
(2) contact `transport=tls`; (3) `rtp_secure_media` / SRTP `AES_CM_128…` on both legs;
(4) the phone drops to `Offline` until it re-fetches, then `Registered` (its next check-in is
within the hour, or reboot it); (5) the registration disappears from `show registrations`.
**Expected today (this is the defect)**: (6) no reboot/resync control exists (label not found in
source) and Company › Alerts has no "phone went offline" rule type (ref 6.10). If (1)–(3) still
show `TCP`, the 8 Sep unencrypted finding stands — record it, do not move the row.
**Control**: a phone provisioned with `Transport` forced to TCP on its own web page must still
register (fallback) but shows no SRTP — the difference is the proof.
**Evidence**: the `show registrations` lines before/after rotate and remove; the `uuid_dump`
grep; a screenshot of the credentials dialog; `journalctl -u fs-xml-api` fetch line for the
re-provision.

---


# 07 Messaging & collab

## 07.1 SMS / MMS business texting — EXCLUDED
EXCLUDED BY OWNER 10 Sep — to be proven separately, not here. Would need: one real outbound
send from `/inbox` (Telnyx or DIDWW keys live in sms-api `.env`), one inbound to a company
number, and a Mongo count of the message store (not reachable from 215 this pass) (ref 7.1).

## 07.2 A2P 10DLC registration — PARTIAL
**Setup**: a company with a US texting number; a US mobile you own; sms-api reachable
(`pm2 logs sms-api`). Note: the STOP/HELP build is staged in sms-api source, NOT deployed.
**Steps**
1. `/admin-settings/compliance/brands` → `Create 10DLC Brand` → fill and submit; then
   `/admin-settings/compliance/brands/campaigns` → `Create 10DLC Campaign` → submit.
2. Read the brand row: columns `Brand Name · Brand ID · Registration On · Entity Type · Country ·
   Identity Status · TCR Status`.
3. From the US mobile text `STOP` to the company number; then send that mobile a message
   from `/inbox`.
4. Text `HELP` to the company number.
**Expected**: (1) both submit and (2) `TCR Status` moves from pending to a registered value
within TCR's window (hours).
**Expected today (this is the defect)**: (3) the message after STOP is still delivered — nothing
records the opt-out on the live build; (4) no HELP reply (Company › Messaging → `HELP message`
card is badged coming-soon). After the staged sms-api deploy, (3) must be blocked and (4) must
reply with the HELP text.
**Control**: a number that never sent STOP still receives normally — proves send works.
**Evidence**: `pm2 logs sms-api` lines for the inbound STOP webhook and the blocked/allowed send;
the two brand/campaign rows; the mobile's screenshots. Gap kept: no per-number registration
status column (ref 7.2).

## 07.3 Team chat — create a team, two users message, a third cannot see it — PRESENT
**Setup**: three people signed in (Agent 1, Agent 2, and a third user C who is NOT a member).
Note: the `Public / Private` choice is not on the form today (it is commented out), so
"privacy" here means membership.
**Steps**
1. Agent 1: `/messenger` → `Create New Team` → `Team name` "QA room", `Members` = Agent 2,
   `Description (optional)` → create.
2. Agent 1 posts "ping"; Agent 2 replies "pong" from their own browser.
3. User C opens `/messenger`, searches "QA room".
**Expected**: (2) each message appears on the other side without a refresh, in order, with the
sender's name; (3) C does not see the team in the list or in search, and cannot open it by URL.
**Control**: add C as a member from `Edit Team`; C now sees the team AND the earlier messages.
**Evidence**: screenshots from all three browsers; `pm2 logs chat-api` around the two messages.

## 07.4 Video meeting — schedule, join from two browsers, recording appears — PRESENT
PRECONDITION: the site points at meet2, and meet2 serves Jitsi Meet today (checked 10 Sep
16:57: the page carries 75 Jitsi markers). Check `/video-console` → `New meeting` connects
before spending time on the rest; if it does not, record "meet2 unreachable" and stop.
**Setup**: Agent 1 and Agent 2 in two browsers (different machines, cameras on).
**Steps**
1. Agent 1: `/video-console` → `Schedule` → `Schedule a meeting`: `Title`, `Date`, `Start`
   (5 min ahead), `Duration`, `Invite` Agent 2 → `Schedule`.
2. At start time both press `Join` on the row (or `Join` → `Meeting ID or link`).
3. Agent 1 presses `Recording`; talk 60 s; stop; end the meeting.
4. Open `/video` → `recordings/all`.
**Expected**: both see and hear each other; the recording is listed and plays.
**Control**: a third browser with the ID but a wrong `Passcode` is refused.
**Evidence**: screenshot of both tiles; the recording row; the `Recording link copied` toast.

## 07.5 Fax — send one, receive one, and the wallet deduction — PRESENT
**Setup**: a company with a fax number and `send_fax` enabled; an outside fax line you control;
Billing → `Statement` open in another tab showing `Wallet balance`.
**Steps**
1. Note `Wallet balance` (Billing → Statement → "Available credit").
2. `/inbox` → tab `Fax` → `New fax` → `From:` pick the fax number → drop a 1-page PDF →
   send. Toast: `Fax sent successfully`.
3. From the outside fax line, send one page TO the company's fax number.
4. Reload the Statement.
**Expected**: (2) the outside line prints the page; (3) the inbound fax appears in the Fax tab
and opens; (4) `Wallet balance` dropped by the fax charge (the row carries `fax_cost`).
Note the Usage page does not itemise fax — the Statement/wallet figure is the evidence.
**Control**: a fax to an invalid number fails with `Failed to send fax` and does NOT deduct.
**Evidence**: both balances (before/after), the fax row, the outside line's received page.

## 07.6 Shared line appearance — MISSING
**Confirm honestly absent**: `grep -ri "shared line" src/pages` hits only the pricing page and
the numbers/departments list wording ("shared line" = a number shared by a group, not a bridged
appearance). On the 06.1 handset there is no second line key that lights when Agent 1 is on a
call. Numbers → a number assigned to a group rings the group; nobody can "pick up" an
in-progress call from a key.
**Control**: the group ring works — that is group routing (module 02), not SLA (ref 7.6).

## 07.7 Busy lamp field — MISSING
**Confirm honestly absent**: same grep as 06.3 (`BLF` = 0). Put Agent 1 on a call; look at the
06.1 handset — no key shows Agent 1 busy. The console presence chip (Available / Busy / Do
not disturb) changes on the web only.
**Control**: `fs_cli -x "show subscriptions"` (or `sofia status profile internal`) lists NO
`dialog` / `presence` SUBSCRIBE from `1001_p1` — only `message-summary` (MWI) (ref 7.7).

## 07.8 Paging / intercom — MISSING
**Confirm honestly absent**: `grep -ri "paging\|intercom" src/pages src/lib` = 0. From the 06.1
handset dial `*80`, `*81`, `700` — each must end in `unknown-extension` in
`journalctl -u fs-xml-api` (NO_ROUTE_DESTINATION), not auto-answer anywhere.
**Control**: `*71` (park pickup) still resolves — the star-code path itself works (ref 7.8).

## 07.9 Digital channels (web chat, email, social) — PARTIAL
**Setup**: one website widget from `/admin-settings/captain/widgets` embedded on a test page
(snippet via the `Copy` button); an inbox at `/admin-settings/captain/inboxes` with an AI
assistant; Agent 1 as a queue member with `Start shift` pressed.
**Steps**
1. On the test page open the widget and ask a question the assistant can answer.
2. Ask "I want to talk to a person" and wait 2 minutes.
3. Supervisor: `/admin-settings/captain/inboxes/<id>/conversations` → open the thread →
   `End conversation`.
4. Queue → `routing` tab: look for any channel / chat setting. `/agent-chat` as Agent 1.
**Expected**: (1) the AI replies within seconds; (3) the thread shows and closes.
**Expected today (this is the defect)**: (2) no human is rung — the queue record has no channel
field and the agent picker has no capacity concept; `/agent-chat` may show the 10-minute SLA
notice ("No agent accepted this chat…") but no queue member was ever offered it; (4) no
channel setting exists on the queue (label not found in source) (ref 7.9).
**Control**: a phone call to the same queue at the same moment rings Agent 1 — voice queueing
works, chat queueing does not.
**Evidence**: widget transcript screenshot; `journalctl -u queue-agent-service` showing NO
offer for the chat; Mongo `omni_chat_lists` count before/after (was 0 on 2 Sep).

---


# 08 Queue & contact centre

## 08.1 Agent login / duty status — WORKING
**Setup**: Agent 1 and Agent 2 in the console; Supervisor browser; Company › Duty policy →
`Agents may change their own duty` on.
**Steps**
1. Queues (`/admin-settings/phone/queues`) → `New queue` → `general`: `Name` "QA queue",
   `Extension` 5541, `Most callers allowed to wait` 5 → `members`: tick Agent 1 and Agent 2
   (`Who this queue rings`; the copy says the tick is kept when you press Submit) → `routing`:
   `Select ring strategy` = `Ring All` → `Submit`.
2. Agent 1: header duty chip → `Start shift`. Agent 2 leaves it at `Off duty`.
3. Mobile calls 5541. Note who rings. Hang up.
4. Agent 1: chip → `Take a break` → pick `Lunch`. Mobile calls 5541 again.
5. Agent 1: `Back from break`; Agent 2: `Start shift`. Mobile calls 5541 a third time.
6. Re-open the queue → change `Description` only → `Submit`. Look at both agents' chips.
7. Agent 1: `End shift`.
**Expected**: (3) only Agent 1 rings; (4) nobody rings — the engine says the queue has nobody on
duty (`Nobody can take it right now — 1 on a break, 1 signed out`) and the caller gets the
`Hold callers when no one is on duty` behaviour; (5) both ring; (6) NEITHER chip changes —
the 6 Sep "save put everyone on break" defect must not return; (7) chip reads `Off duty`.
**Control**: with `Agents may change their own duty` OFF, Agent 1's chip is read-only and only
Performance › Agents (`Change this person's duty` → `Set on duty`) moves it.
**Evidence**: `journalctl -u queue-agent-service` decision lines for the three calls (the one
that names who rings and the "signed out / on a break" count); Reports → agent day tabs
showing start shift · Lunch · end shift; screenshot of the chip `On break · Lunch`.

## 08.2 Custom off-duty statuses (reason codes) — PARTIAL
**Setup**: Company › Break reasons (`/admin-settings/company/break-reasons`); Agent 1 on shift.
**Steps**
1. Add a row: `Reason` "Training", `Allowance (min)` 5, `Max per day` 2 → save → toast
   `Break reasons saved`. Note `Lunch` and `Break` are built in ("can be renamed, not removed").
2. Agent 1: chip → `Take a break` → `Training`. Stay on it 7 minutes.
3. Take `Training` twice more in the day.
4. Look for a company-wide time-in-status leaderboard: Performance → Agents tab; Dashboard.
**Expected**: (2) chip reads `On break · Training`; at 5 min a notice `Your training allowance
is 5 minutes.`; the agent-day report shows the break with the reason and marks the overrun
("going over is shown and counted, never enforced"); (3) the third break is still allowed
(the cap is reported, not enforced — by design).
**Expected today (this is the defect)**: (4) no ranked time-in-status view exists (label not found
in source) — only per-agent day rows (ref 8.2).
**Control**: a break with no reason picked shows plain `On break`.
**Evidence**: screenshot of the reasons table; `journalctl -u queue-agent-service` duty-change
line with `reason_id`; the agent-day report rows.

## 08.3 Wrap-up / after-call work — PARTIAL
**Setup**: "QA queue" with Agent 1 only, on shift; mobile. Engine build with wrap-up modes
(deployed to 121 on 10 Sep; on the live host confirm `grep -c MANDATORY_FORCED_TIMEOUT
/opt/queue-agent-service/queue_agent_service.py` ≥ 1, else everything below is "after deploy").
**Steps**
1. Queue → `after-call`: `Wrap-up time` 30, `Wrap-up rule` = `Optional — the agent may skip it`;
   `How agents label a call` → `Add a label` "Sold" → `Submit`.
2. Mobile calls 5541; Agent 1 answers, talks 10 s, `End call`. Stage shows the `Wrap-up` chip and
   `Disposition & wrap-up` with the `Queue Wrap-up Time` ring. Press `Close wrap-up` at once.
   Mobile calls again immediately.
3. Set `Wrap-up rule` = `Required, and forced closed when time runs out`, time 20 → `Submit`.
   Repeat the call; do NOT pick a label; wait.
4. Set `Wrap-up rule` = `Required — no time limit`. Repeat; pick "Sold" → save. Call again.
5. Set `Wrap-up time` 0 (none). Repeat: call ends → call again straight away.
**Expected**: (2) the second call rings Agent 1 at once (optional = skippable); (3) hint `Wrap-up
time is over. Pick an outcome and save it to finish this call.` and the engine forces the agent
back at 20 s (next call rings); (4) the engine holds the agent until the label is saved, then the
next call rings; (5) no wrap-up screen at all.
**Expected today (this is the defect)**: in (4) the engine may keep the agent in wrap-up AFTER the
label is saved (campaign-api does not yet post wrap-up-end on disposition save), and there is no
`Wrap-up` button for `Only when the agent asks for it` (label not found in source) (ref 8.3).
**Control**: Agent 2 (no wrap-up rule change) takes calls back-to-back.
**Evidence**: `journalctl -u queue-agent-service | grep -i wrapup` showing the mode and the
release reason (timer / disposition / forced); console screenshots of the ring and the hint;
the disposition on the call row.

## 08.4 In-queue callback — (built, switched off) — copied verbatim — HOLD
STATUS: HOLD. `/opt/queue-agent-service/.env` has `CALLBACK_DISPATCH=0`: the offer, the
ledger row and the place in line all work; NO return call is ever placed. Do not run the
live steps until the owner lifts the hold. Switch-on recipe (owner): set
`CALLBACK_DISPATCH_QUEUES=<test queue id>` (allowlist while the global stays 0) or
`CALLBACK_DISPATCH=1` in that `.env`, `systemctl restart queue-agent-service` between calls.
**Setup**: queue with Agent 1 only; Queue → `routing` tab → `While the caller waits` → `Offer to
call them back` on, `Offer it when more than this many are ahead` = 0, `Or once the wait
passes this many minutes` = 1, `Key to press` = 1, `Confirm the number first` on.
**Steps**: Agent 1 busy on a call → Mobile calls the queue → after 1 minute hears the offer →
presses 1 → confirms the number → hangs up. Agent 1 ends their call.
**Expected** (after switch-on): within ~3 s the mobile rings, "press 1", then Agent 1 rings with
caller name `Callback` and is connected to the mobile.
**Control** (with the hold in place): the Mongo `queue_callbacks` row stays `pending` and
`pm2 logs esl-manager` shows NO originate — that is the expected result today.
**Evidence**: the `queue_callbacks` row (`pending` → `finished`), the return-leg call-history
row with callback fields, the log lines.

## 08.5 Monitor / whisper / barge / takeover — WORKING
LIVE on production since 17:14 UTC (esl-manager `fe0d45b1…`, socket-api `d00368d6…`; the identical bytes
were proven with three phones at 17:03). Still run the md5 check first; on `8419e20e` record "not deployed", stop.
**Setup**: Agent 1 on shift in "QA queue"; Supervisor in a second browser; mobile; a second
company's admin for the control.
**Steps**
1. Mobile calls 5541; Agent 1 answers; keep talking.
2. Supervisor: `/monitoring/all-calls` → Agent 1's row → tooltip `Listen`. Supervisor's phone
   rings; answer; say "test" — then hang up the supervisor leg.
3. Row → `Whisper`; say "only the agent hears this".
4. Row → `Barge`; say "everyone hears this".
5. Row → `Intercept`.
6. Repeat step 2 from `/monitoring/call-queue`, `/monitoring/all-extensions`, `/monitoring/department`
   and Dashboard → Live Dashboard (tab label not found in source; page `dashboard/live-dashboard`).
**Expected**: (2) supervisor hears both, neither hears them, and the agent call SURVIVES the
supervisor hanging up; (3) agent hears it, mobile does not; (4) all three hear; (5) supervisor
is bridged to the mobile and Agent 1 is dropped; (6) same result from every screen.
**Control**: Supervisor tries to monitor their OWN call → refused; the other company's admin
sends `call-monitor` for this call uuid → refused (nothing rings).
**Evidence**: `pm2 logs esl-manager | grep -i "monitor_mode\|eavesdrop\|intercept"` (one line per
step, with the agent uuid); `pm2 logs socket-api` for the `call-monitor` event; `fs_cli -x
"show channels"` during step 4 (three legs); call-history rows for the supervisor legs.

## 08.6 Agent screen capture — MISSING
**Confirm honestly absent**: `grep -ri "screen capture\|screen recording" src/` = 0. Console →
`Record` records audio only; `/reports/call-recording` rows carry one audio file and no video.
No permission key for it in Roles (`/admin-settings/roles`) either.
**Control**: audio recording (4.8) works on the same call — the gap is video (ref 8.6).

## 08.7 Skills-based routing — (row looks stale — the screens exist; run this and re-status) — MISSING
**Setup**: "QA queue" with Agent 1 and Agent 2 on shift; `/admin-settings/phone/skills`.
**Steps**
1. Skills → add: `Category` = Language, `Name` "Spanish", `Language code (optional)` es. Row →
   `People` → rate Agent 1 ★★★★★, Agent 2 ★☆☆☆☆ (or leave Agent 2 off).
2. Queue → `routing` → `Skills this queue needs` → `Requirement` row: `Category` Language,
   `A person needs` "Spanish", minimum 3 stars, `While the caller waits` = `Hold for the whole
   wait`; `Who rings first` = `Best rated first` → `Submit`.
3. Mobile calls 5541. Hang up. Set `While the caller waits` = `Drop to 1 star after a while`,
   `After (seconds)` 15 → `Submit` → call again, let it ring 20 s.
4. Ring strategies: `Select ring strategy` = `Longest Idle Agent`, then `Round Robin`, then
   `Agent With Least Talk Time` — one call each, note who rings.
5. Least talk time: Agent 1 takes a 60 s call, Agent 2 a 5 s call; call again (Agent 2 should
   ring). Now re-open the queue, change `Description`, `Submit`, call again.
**Expected**: (3) first call rings Agent 1 only; second call rings Agent 1 for 15 s then adds
Agent 2; (4) each strategy changes who rings first as its name says; (5) before the save Agent 2
rings first.
**Expected today (this is the defect)**: after the save in (5) the talk-time / calls-answered
counters are wiped, so the strategy restarts from zero and Agent 1 may ring first again (the
carry-over at QueueRepository ~260-266 is not done).
**Control**: remove the requirement row → both ring under `Ring All`.
**Evidence**: `journalctl -u queue-agent-service` lines naming the qualifying set and the chosen
agent per call (`skill`/`stars` fields); the queue's `skills` JSON in campaign-api Mongo before
and after the save; screenshots of the routing tab.

## 08.8 Call disposition codes — WORKING
**Setup**: "QA queue" with labels "Sold" and "Call back" (after-call tab, `Add a label`);
`/admin-settings/dispositions` (campaign list) open; Agent 1 on shift.
**Steps**
1. Mobile calls 5541; Agent 1 answers; `End call`. In `Disposition & wrap-up` tick "Sold", type a
   note, save.
2. Open `/admin-settings/disposition-logs`; find the row.
3. Open `/reports/call-history` → the same call.
4. Queue → `after-call` → remove BOTH labels → `Submit` → call again → end it.
**Expected**: (1) saved, wrap-up closes; (2) row shows queue, agent, "Sold", the note; (3) the
call row carries the disposition; (4) the wrap-up screen offers no labels and does not dead-end
(the 7 Sep `dispositionUnavailable` fix) — `Close wrap-up` works.
**Control**: a campaign call gets the CAMPAIGN's list, not the queue's — the two lists are separate.
**Evidence**: the disposition-logs row; `pm2 logs campaign-api | grep -i disposition` for the
save; screenshot of the empty-label wrap-up in step 4. Gap kept: no sub-disposition level (ref 8.8).

## 08.9 Live supervision (inbox, agents, live dashboard) — PARTIAL
**Setup**: Supervisor on Dashboard → Live Dashboard and `/performance`; Agent 1 on shift; mobile.
Queue → `routing` → `Answering target`: `Set a target for answering` on, `Answer this share of
calls (%)` 80, `Within this many seconds` 20, `Ignore hang-ups faster than (seconds)` 5 → `Submit`.
**Steps**
1. Mobile calls 5541 (a carrier call, not browser-to-browser); Agent 1 lets it ring 30 s, answers,
   talks 30 s, hangs up. Repeat twice, answering within 5 s.
2. Watch Live Dashboard during each call; then `/performance` KPIs `Waiting`, `Longest wait`,
   `Service level`, `On queue agents`, `On a call now`; then `/monitoring/call-queue`.
3. Company › Alerts: add a rule "service level drops below 80% over the last 15 minutes".
**Expected**: (1)–(2) the call appears while ringing, moves to answered, clears at hang-up, with
no reload; `Service level (…/20)` reads 2/3 = 67% after the three calls (the 30 s one missed the
20 s target); `/monitoring/call-queue` shows the waiting caller.
**Expected today (this is the defect)**: on a host without the live-snapshot build (md5
`8419e20e`), Live Dashboard and Monitoring show NOTHING during the call — `live_calls` has 0 docs
and nothing writes it. Company › Alerts shows "This is stored but not measured yet" on the rule.
**Control**: DevTools → Network → Offline on the supervisor tab during a call — nothing moves;
Online again, the next call moves.
**Evidence**: screen recording of the tile; `pm2 logs socket-api` emits; `mongo … db.live_calls.count()`
before/after; the KPI values; Reports → `Service Level by Interval` row for the hour (ref 8.9).

## 08.10 Coaching teams — MISSING
**Confirm honestly absent**: `grep -ri "coaching team" src/` = 0 (the two "Coaching" hits are a
break-reason example and a console copilot string). `/admin-settings/phone/departments` and
Groups offer no team type; recording retention is one company rule, not per team.
**Control**: call scripts (`Call script` on the queue's after-call tab) and campaign playbooks
exist — that is scripting, not a coaching team (ref 8.10).

---

Rows covered 35 / full scripts 20 (6.1 6.2 6.5 6.6 6.7 6.8 6.9 6.10 7.2 7.3 7.4 7.5 7.9 8.1 8.2 8.3 8.5* 8.7 8.8 8.9* — *monitor build live on production since 17:14) / honesty checks 7 (6.3 6.4 7.6 7.7 7.8 8.6 8.10) / holds 8 (05.1–05.6 7.1 8.4).


# 09 Admin & structure

## 9.1 Company / site hierarchy (multi-site) — PRESENT
Setup: Admin signed in as Account owner; a TEST company with one existing location; Agent 1.
Steps
1. Admin → `Company & Locations` (`/admin-settings/company`) → `New location` → step
   `Company Info`: `Location Name` "QA Dubai", `Country`, `State`, `City`, `Postal Code`,
   `Timezone` = Asia/Dubai, `Outbound caller ID` = a company number, `Name to show` → step
   `Summary` → `Submit Site`.
2. Open the new card: rows `Timezone` and `Outbound caller ID` show what was chosen.
3. `Manage all locations` → table `Location management`: the row shows the timezone.
4. Admin → `People` → edit Agent 1 → `Location` = "QA Dubai" → save. Wait 60 s.
5. Agent 1 dials the outside mobile.
Expected: (1) the card appears with the right timezone; (5) the mobile shows the location's
outbound caller-ID number (the site caller-ID rule is enforced on outbound).
Expected today (defects): the `Company Info` step says "What a person shows when calling out is
currently taken from their own record, not from their location" — if (5) shows Agent 1's own
number, the site rule is stored-only; note which. `Location management` carries a `Coming soon`
card ("opening hours set per location"). There is no "move person to another site" action
beyond editing `Location`; per-site billing does not exist (gap vs ref 9.1).
Control: move Agent 1 back to the first location, wait 60 s, dial again — caller ID follows.
Evidence: router log line for the call showing the chosen caller ID; `POST /api/site/upsert`
response; screenshots of the card and the table row; the mobile's screen.

## 9.2 Centralized site management — PARTIAL
Per-location hours (built 14 Sep; router half staged as patch_site_hours.py): Company › Locations ›
management → the location's `Hours` cell (`Company hours`) → set Mon–Fri 09:00–12:00 + 13:00–17:00 →
`Save hours` → the cell reads `Own hours` and `Right now` follows it on the location's clock. Point a
number at that location (People/Numbers › location) and call it at 12:30 local: closed-hours
destination once `patch_site_hours.py` is live; `Use company hours instead` clears it.

Setup: a TEST company with at least three locations (make them with 9.1).
Steps
1. `Company & Locations` → `Manage all locations` (`Location management`).
2. Tick two rows → `Timezone` picker → pick Europe/London → `Apply to 2 locations`.
3. Reload the page.
4. Company Rules → typed `/admin-settings/company/bulk-settings` (`Choose what to change` /
   `Choose who this applies to`): tick `How long a phone rings`, pick everyone, save.
Expected: (3) both rows show Europe/London and the toast said `Timezone set on 2 locations.`
Expected today (this is the defect): the table's "Right now" column is computed from COMPANY
hours, not per-location hours (the `Coming soon` card says so); the bulk-settings page marks
every row `Coming soon` — the values are written but the switch does not read them. There is
no inline per-site toggle table (ref 9.2).
Control: untick both rows — `Apply to 0 locations` is disabled.
Evidence: screenshot of the table before/after; `POST /api/site/upsert` calls (one per row) in
DevTools; the `Coming soon` badges.

## 9.3 Admin types & scope — PRESENT
Setup: TEST company with two locations (A, B). Three people: Owner (ADMIN), **Sub** = a Group
admin (SUB-ADMIN) whose scope is location A only, and Agent 2 sitting in location B.
Steps
1. Owner → `Roles` (`/admin-settings/roles`): the four built-ins read `Account owner` ·
   `Location admin` · `Group admin` · `Agent` (plus `Supervisor`). `New Role` → `Enter Role
   Name` "QA custom" → pick preset `People admin` (its parent is SUB-ADMIN) → `Create role`.
2. Owner → `Admin scope` (`/admin-settings/admin-scope`) → `Who administers what` → pick Sub
   → `How far … reaches` = `Chosen locations` → `Locations they manage` = A → `Save scope`.
3. Sign in as Sub. `People` → edit Agent 2 (location B) → change `Job Title` → save.
4. Same as Sub, with the token: `curl -s -o /dev/null -w '%{http_code}' -H "Authorization:
   Bearer $T" -X POST https://api2.mycountrymobile.com/api/person/suspend -d
   '{"uuid":"<Agent 2 uuid>"}' -H 'Content-Type: application/json'`.
Expected: (3) the People list greys Agent 2 out with the reason (the UI refuses before a 403);
(4) HTTP 403 — `RequireInScope` on the person-state router.
Expected today: the guard is mounted on only 4 routers (user / media / sipDevice / personState).
A route outside those four (e.g. a queue edit) is auth-only — Sub can still edit a queue that
belongs to location B. Record which route let it through; that is the gap, not a failure of (4).
Control: widen Sub's scope to `Whole company`, repeat (4) → 200.
Evidence: the two HTTP codes; `pm2 logs default-api | grep -i "scope"` for the refusal line;
screenshot of the greyed row; `POST /api/person/scope` payload.

## 9.4 Role-based access control — PARTIAL
Shadow guards (built 14 Sep; staged as patch_permissions_shadow.py after patch_number_pool.py): as
an AGENT whose role tree has virtual_numbers…assign_number = false, assign a number from Numbers ›
Unused → it still succeeds (shadow mode) and `/root/.pm2/logs/default-api-out.log` gains
`permissionGuard: report mode, would have refused` with key
`virtual_numbers.access.VIRTUAL_NUMBER.action.assign_number`, the role and the route. As ADMIN
nothing is logged. Same for a location save (SITE.add/edit), a contact save (contact.action.*)
and a queue save (QUEUE.add/edit).

Setup: as 9.3; Agent 2 signed in with their own token `$A`; the Owner's token `$O`.
Steps
1. Agent 2 opens `Roles`, `Admin scope`, `People` — the sidebar hides them or the page refuses.
2. As Agent 2, with `$A`: `curl -s -H "Authorization: Bearer $A" -X POST
   https://api2.mycountrymobile.com/api/user/update/<Agent 2 own uuid> -H 'Content-Type:
   application/json' -d '{"role_uuid":"<ADMIN role uuid>"}'` (path `userRoute /update/:uuid`).
3. As the Owner: the same call against the Owner's own uuid with the AGENT role uuid.
4. As the Owner: `DELETE`/suspend the Owner's own account from People.
5. Owner → `Roles` → `Capability matrix` and `Default permissions`: read the badges.
Expected: (2) 403 `You cannot change your own role. Ask another administrator to do it.`, role
unchanged; (3) 403, same rule — nobody changes their own role, even the Owner; (4) refused:
`The account owner cannot be removed.` / `cannot be suspended`. (5) `Capability by role` and
`What each kind of person should get` carry `In this app only`; `What a role cannot say here`
is `Coming soon` — that is the remaining gap (per-operation permissions outside the four
guarded routers), not the escalation.
Control: the Owner changing AGENT 2's role via the same route succeeds (200) and the badge
updates — so a 403 in (2)-(4) is the guard (helpers/roleGuard.js), not a broken route.
Evidence: the HTTP code and body of (2), (3), (4); `SELECT role, role_uuid FROM users WHERE
uuid='<Agent 2>'` before and after; `pm2 logs default-api` around the calls.

## 9.5 Per-user feature permissions — PRESENT
Setup: TEST company with `Calling other countries` OFF at company level; Agent 1.
Steps
1. Owner → `People` → edit Agent 1 → `Preferences` (or Agent 1's own `My Account` →
   `Preferences`) → card `Calling other countries` → `International calling` = blocked → save.
2. Wait 60 s. Agent 1 dials `+44 20 7946 0958`.
3. Set `International calling` = allowed → save → wait 60 s → dial again.
4. Change any unrelated field on the same Preferences page (e.g. language) → save → reopen.
Expected: (2) refused — `This destination is barred for your account.` (router
`international_refusal`, log `call_blocked=international`); (3) reaches the carrier (hang up
on ringback); (4) `International calling` is still "allowed" — the save preserved
`settings.international_calling` (P7 fixed 5 Sep, pinned by `preferences-payload.test`).
Expected today: the other toggles on the drawer (recording access, analytics) are app-only —
they change what the app shows, nothing on the switch reads them. Company → `Policies` →
`International calling` (`Blocked for new users (recommended)`) only sets the default for new
people; the switch reads the per-person key.
Control: a second person with no per-user rule follows the company/Policies default.
Evidence: two router log lines; `SELECT JSON_EXTRACT(settings,'$.international_calling') FROM
users WHERE uuid='<Agent 1>'` after (3) and after (4); two call-history rows.

## 9.6 Templates & global group settings — PRESENT
Setup: Owner; Agent 1 signed in in another browser; a TEST company.
Steps
1. Owner → `/admin-settings/templates/user-settings` → `Add User Settings Template` → `Name`
   "QA locked" → card `Call recording` → `What gets recorded` = automatic → tick `Give this to
   everyone` and `Lock it` → save. Also Company Rules → `Greetings`: mark the welcome slot locked.
2. Agent 1 → `My Account` → `Preferences`: find the recording row. → `Greetings`: the welcome slot.
3. Agent 1 → `My Phone` (`/admin-settings/account/phone`): try to change the same rule there.
4. Agent 1, with their token: POST the personal settings save with the locked key flipped.
5. Company Rules → `Holidays` → `Add holiday` (`Name`, `First day`, `Last day`) → `Copy these
   holidays onto your lines` → `Choose lines` → tick a queue and a number → `Apply to 2 lines`.
Expected: (2) both rows are greyed with `Set by your company, so you cannot change it here.`;
(4) the server keeps the company value (`COMPANY_POLICY_LOCK=enforce`, material-value compare);
(5) the holiday appears in both lines' hours dialogs.
Expected today: (3) `My Phone` shows no company-governed control at all (it carries devices,
forwarding, ring order, after-ring, busy and caller ID — none of them lockable), so there is
nothing to grey out; record 'not applicable'. Role→template: Admin › People › Default permissions → card `Which settings template a role
starts with` → pick "QA locked" for Agent → `Save templates`; then People → Add people with
role Agent: the row says `Starts with the "QA locked" template.` and, after Submit, the new
person's Preferences show the template's recording rule (all template fields once
`patch_seed_explicit_settings.py` is live on 104; the governed rules alone before it).
Control: untick `Lock it` → Agent 1's row is editable and the save sticks.
Evidence: screenshots of (2) and (3); the (4) response body; `GET
/api/tenant/user/company-settings/history` showing the lock edit; the two lines' hours after (5).

## 9.7 Bulk provisioning & bulk user actions — PARTIAL
Setup: Owner; a TEST company; two spare extensions; a spare desk-phone MAC (any valid MAC).
Steps
1. `People` → `Add people` → step `Add user info`: fill `First name`, `Last name`, `Email`,
   `Role`, `Extension`, `Location`; `Add another person` for a second row → step `Setup
   options` (`Password` / `Confirm password`) → `Submit`.
2. Tab `Pending` shows `Invite sent, not accepted yet`; `Resend` works.
3. Tick both new rows → `Change role` → `New role` = Agent → `Apply`. Then `Suspend` → `Yes,
   suspend`. Then `Remove` → `Yes, remove` (`Remove these people (restorable for 72 hours)?`).
4. Tab `Removed` → `Restore` on one of them.
5. `Export CSV` on the People list.
6. `/admin-settings/desk-phones` → `Add many` → `Download template` → `Choose CSV file` with
   two rows → submit.
Expected: (3) toasts `Suspended. Their sessions have ended.` then `Removed. They can be
restored for 72 hours.`; (4) the person is back with extension, e-mail and role; (6) two
handset rows appear.
Expected (P10 fixed, in the running build since before 14 Sep): before (3), point a number at
one of the two people and note a colleague's forward; after (3) the number keeps its hours,
media and other targets with only that extension gone, and the colleague's forward is not
repointed at you. There is no bulk delete of numbers (ref 9.7).
Control: `Restore` after the 72-hour window is gone from the row (`Restore within` empty).
Evidence: the CSV file; `POST /api/user/restore` response; the number's routing before/after;
`SELECT email, deleted_at FROM users WHERE email='<removed>'`.

## 9.8 SCIM user lifecycle — MISSING
Confirm honestly absent (4 lines):
1. `grep -ri scim src/` → 0 hits (control: `grep -ri password src/ | wc -l` → 50+).
2. `curl -s -o /dev/null -w '%{http_code}' https://api2.mycountrymobile.com/scim/v2/Users`
   → 404 (control: `/api/site/list` with a token → 200/401, not 404).
3. Company Rules → `Security` has no provisioning card. Row stays MISSING (ref 9.8).

## 9.9 SSO / SAML, MFA & sign-in security — PARTIAL
Setup: Owner on a TEST company; a second network you can sign in from (phone hotspot).
Steps
1. Company Rules → `Security` → card `IP allowlist / blocklist` → `Only allow sign-in from
   these networks` on → `Use my IP` → `Add` (label "Head office") → save.
2. Sign out; sign in from the hotspot.
3. Back on the office network: `Show recent activity (N)` under the card.
4. Card `Idle timeout` (`In this app only`): `Sign people out when idle` on, `Idle timeout
   (minutes)` = 1; leave the console untouched for 90 s.
5. Cards `Require MFA for password sign-in`, `MFA exception list`: read the badge.
6. Card `Single sign-on (SAML)`: `Use SAML single sign-on` on → fill `IdP Entity ID (Issuer)`,
   `IdP SSO URL`, certificate → save → sign out → look for an SSO button on the sign-in page.
Expected: (2) refused with the allowlist message and an audit entry in (3)
(`company_security_audit_logs`); (4) signed out at ~60 s.
Expected today: (5) both MFA cards are `Coming soon` (`MFA_ENFORCEMENT_LIVE` false); (6) the
SAML card is `Active` and saves, but sign-in does not offer SSO — SAML is built and switched off
(memory: things-are-built-but-switched-off); the fixed master OTP code is still a bypass from
17 addresses (policy). Record all three as-is.
Control: turn the allowlist off — the hotspot sign-in succeeds.
Evidence: the refusal screenshot; `SELECT * FROM company_security_audit_logs ORDER BY id DESC
LIMIT 3`; `pm2 logs default-api | grep -i allowlist`; the sign-in page after (6).

## 9.10 Audit log (admin changes) — PARTIAL
Setup: Owner; a TEST company.
Steps
1. Company Rules → `Policies` → change `Default language` → save. Then `Security` → add an
   allowlist entry → save.
2. Look for a screen listing admin changes: Company Rules sections, `Roles`, `Billing`.
3. With the token: `curl -s -H "Authorization: Bearer $T" -X POST
   https://api2.mycountrymobile.com/api/tenant/user/company-settings/history -d '{}' -H
   'Content-Type: application/json' | head -c 600`.
4. `Security` → `Show recent activity (N)`.
Expected: (2) Company Rules › `Change log` lists the Policies edit as one line per changed field
with before/after and your name, and the allowlist entry from Security; `Export CSV` downloads
the same rows; (3) returns the Policies edit as a history row; (4) lists the IP-allowlist
decision. Once `patch_audit_trail.py` is live on 104: edit a person's Job Title, change a role,
label a number and play a recording — each appears in the Change log under People / Roles /
Numbers / Recordings with your name, the entity and the new value (before reads `not recorded`
for these rows); `GET /api/audit/log` with the token returns the same rows. Before the patch the
screen says those edits are not on this server build.
Control: an edit to a person's Job Title produces no row anywhere — that is the gap, not noise.
Evidence: the (3) JSON; `SELECT section, changed_at FROM company_settings_history ORDER BY id
DESC LIMIT 3`; screenshot of (4).

## 9.11 International refusal — restricted to US, UK refused, US connects — WORKING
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

Row status WORKING (canary 10 Sep). Label defect to note while there: the badge on `Countries
your team can call` still says no call is stopped by it yet — it is.

## 9.12 Account / authorization codes — MISSING
Confirm honestly absent (4 lines):
1. `grep -rin "authorization code\|account code\|auth code" src/pages | wc -l` → 0
   (control: `grep -rin "caller id" src/pages | wc -l` → many).
2. From the console dial `*` followed by any 4 digits then a number — the router treats it as an
   unknown feature code, never as a code prompt (`journalctl -u fs-xml-api` shows the attempt).
3. Neither reference offers it either (ref 9.12) — record as industry-wide gap and stop.

---


# 10 Analytics & reporting

## 10.1 Call logs / CDR — PARTIAL
Setup: Agent 1 and Agent 2 in the console; the outside mobile; a queue with Agent 1 as member.
Steps
1. Make four calls: mobile → Agent 1 (answer 20 s); Agent 1 → mobile (answer 20 s); Agent 1 →
   ext 1001 (internal, answer 10 s); mobile → the queue (hold 30 s, answer).
2. Wait 60 s. `Reports` → `Call History` (`/reports/call-history`): filter icon → `Call Type`,
   `Contact Name`, `Contact Phone Number`, `Status`; the date dropdown; `Search`.
3. Download icon (CSV). Open it.
4. Read the `Wait Time` column on the queue row and on the Agent-1→mobile row.
5. `Reports` → `Inbound` and `Outbound`; compare the counts with the `Total Calls` / `Answered
   Calls` / `Outgoing Calls` / `Missed Calls` tiles on Call History.
Expected: four rows within 60 s; filters narrow the list; the CSV has the same rows and
columns; (4) the queue row shows the switch's own `waitsec` (~00:30) and the outbound row a
dash or 00:00 — never the talk time (the 9 Sep "four meanings" fix).
Expected today (this is the defect): `From` on browser-originated calls reads `<ext>_web`,
`To` may carry the `77701` prefix; the internal call is missing from every total; `Inbound`
and `Outbound` pages use a different endpoint and may not agree with the tiles.
Control: the same four calls in `SELECT direction, caller_id_number, destination_number,
billsec, waitsec FROM call_history ORDER BY id DESC LIMIT 4` — that is what the screen should
have shown.
Evidence: the CSV; the SELECT; `journalctl -u cdr-ingest.service --since "-5 min"`; screenshots.

## 10.2 Real-time dashboards — PARTIAL
Setup: supervisor browser on `/dashboard/live-dashboard`; Agent 1 in the console; the mobile.
Steps
1. Read the tiles: `Active Calls`, `Calls Waiting`, `In IVR`, `Abandoned`, `Missed`,
   `Callbacks`, `Avg Speed Answer`, `Avg Handle Time`, `Max Wait Time`, `Logged In`.
2. Mobile calls the queue (carrier call, not browser-to-browser); wait 20 s; Agent 1 answers;
   talk 30 s; hang up. Do not touch the supervisor tab.
3. Also open `Performance` → `dashboards` (`Waiting`, `Longest wait`, `Service level`,
   `Answered`, `Abandon rate`, `On queue agents`) and `Monitoring` → `all-calls`.
Expected: `Calls Waiting` 0→1→0, `Active Calls` 0→1→0, `Logged In` counts Agent 1, all without
a reload (socket-api emits); `Monitoring › all-calls` lists the call while it is up.
Expected today (this is the defect if seen): `live_calls` empty while a call is up (3 Sep);
Lane B's `liveSnapshot` fix was applied on the old box on 10 Sep — if the tiles stay at 0 on the
new api2 box, the fix is not live there (ledger 17:08). Record the box.
Control: DevTools → Network → Offline on the supervisor tab, repeat (2): nothing moves; Online
again, the next call moves.
Evidence: screen recording of the tiles; `pm2 logs socket-api | grep -i live` during the call;
`db.live_calls.countDocuments()` in Mongo while the call is up.

## 10.3 Historical & standard reports — PRESENT
Setup: a company with a week of calls; Owner.
Steps
1. `Performance` → tab `reports`: the catalogue groups `Queues · Agents · Interactions ·
   Routing & IVR · Outbound · Quality & WEM` (24 ids).
2. Open `Queue Summary`, `Agent Summary`, `Direction Summary`, `Campaign Performance`: each
   renders rows for the date range; `Export CSV` downloads them.
3. Hover/open the seven greyed ones: `Agent Status Summary`, `Wrap-up by Queue`, `Skills
   Performance`, `Language Performance`, `Evaluation Summary`, `Adherence Summary`, `Forecast
   vs Actual`, `Survey Results (CSAT)`.
4. `Performance` → tab `campaign-activity` → `Export CSV` (tiles `Attempts`, `Connected`,
   `Connect rate`, `Abandon rate`, `Over the cap`, `Answering machines`, `Talk time`).
Expected: (2) real numbers that match 10.1's rows; (3) each greyed card shows its
`unavailableReason` in place of a description — e.g. `Skills Performance`: "Queues here route by
membership, not by skill…" and `Evaluation Summary`: "No quality-management module is
connected…". THAT honest text is the pass; a greyed card with no reason is a fail.
Note: `agent-status-summary` now carries a `build` in `catalog.ts` — if it renders, the "7
unavailable" count in the audit is 6; record which.
Control: a report with no calls in range shows an empty table, not an error.
Evidence: two CSVs; screenshots of two `unavailableReason` texts; the catalogue count.

## 10.4 Queue analytics & KPI definitions — BROKEN
Setup: a company that has both a normal queue and a campaign (campaign queues share the
collection with `type: CAMPAIGN`); a DID pointed at a queue.
Steps
1. `Performance` → tab `dashboards` → Queues activity table (`Queue · Waiting · Longest ·
   Members · Offered · Handled · Abandoned · SL today · ASA · AHT · Abandon`). Count the rows.
2. Count queues the company owns: `Call Queues` list + campaigns list.
3. `Numbers` → `All numbers` → the DID's routing target; open that queue by id.
4. Hover `SL today`: the tooltip reads `Answered within <N>s`.
Expected: every queue the company owns is in (1); (3) opens a queue that exists.
Expected today (this is the defect): (1) shows only `type:'QUEUE'` — campaign queues are
hidden (one tenant sees 1 of 8); a DID may point at a queue id that exists in no collection
(delete does not repoint). No KPI glossary anywhere on screen (ASA/AHT/abandon undefined).
Control: `db.queues.countDocuments({company_uuid:'<c>'})` vs `…, type:'QUEUE'` — the difference
is the hidden count.
Evidence: the two Mongo counts; the DID's `forward_value` vs `db.queues.findOne({_id:…})`
returning null; screenshot of the table.

## 10.5 User & department performance — PARTIAL
Setup: Agent 1 does a shift: start shift, one queue call, one break with a reason, end shift.
Steps
1. `Reports` → `Agent Reports` (`/reports/agent-reports`): columns `Name · Total Calls ·
   Outgoing Calls · Answered Calls · Time on Calls (mm:ss) · Incoming Calls · Incoming Answered
   Calls · Time on Incoming Calls (mm:ss)`; the agent-day tabs → `CSV` (files `agent-day_…`,
   `agent-breaks_…`).
2. `Performance` → tab `agents`; `Queue` → `Agent Summary` / `Agent Queue Detail`.
3. Sign in as Agent 1 and open the same report.
4. Queue → `general` → ring strategy `Agent With Least Talk Time`; make two queue calls.
Expected: (1) the day shows signed-in time, the break by reason, and the call; (3) Agent 1 sees
only their own extension (role-scoped).
Expected today (this is the defect): agent `talk_time` is never written, so (4) the
least-talk-time strategy cannot rank anyone — both calls ring the same order as `Ring All`
(see 2.10). No adherence/occupancy against a schedule (no WFM).
Control: switch the strategy to `Longest Idle Agent` — the order now alternates.
Evidence: the two CSVs; `journalctl -u queue-agent-service` decision lines for (4);
`db.agents.findOne({extension:'1000'}).talk_time` (absent or 0).

## 10.6 QoS / MOS monitoring — MISSING
Confirm honestly absent (6 lines):
1. Console stage → open a live call's details: the panel's own note reads "MOS and jitter need
   WebRTC stats piped through the SIP layer — not wired yet" (`stage-column.tsx`).
2. `Reports` → `Call History` row → no quality badge (the only badge is the sentiment
   `Call monitoring: how the call read overall`).
3. `SHOW COLUMNS FROM call_history LIKE '%mos%'` and `LIKE '%jitter%'`: memory 9 Sep says the
   ingest now stores RTP stats — if columns exist and are non-null the row is STORED-ONLY, not
   MISSING; write down which. Either way nothing on screen reads them (ref 10.6).

## 10.7 Call-path trace — PARTIAL
Setup: a number → menu (IVR) → queue → Agent 1 path; the mobile.
Steps
1. Mobile calls the number, presses the menu key for the queue, Agent 1 answers, then does a
   blind `Transfer` to Agent 2, who answers.
2. `Monitoring` → `all-calls` during the call: the "call path" cell.
3. After 60 s: `SELECT uuid, forward_type, forward_value, bridge_uuid, b_leg_uuid, direction
   FROM call_history WHERE created_at > NOW() - INTERVAL 5 MINUTE`.
4. `journalctl -u fs-xml-api --since "-5 min"` for the same call.
Expected: (2) the path reads number → menu → queue → Agent 1; (3) the legs share a
`bridge_uuid` and the transfer leg carries `b_leg_uuid`; (4) one router decision per hop.
Expected today (this is the defect): there is no single interaction id tying every leg
together — you join them by uuid by hand; `direction` on the Agent-1→Agent-2 leg may be wrong;
no "which device answered" field (ref 10.7).
Control: a plain mobile → Agent 1 call has one row and an empty `b_leg_uuid`.
Evidence: the SELECT; the router log excerpt; the monitoring screenshot.

## 10.8 Alerts — MISSING
Confirm honestly absent (6 lines) — the screen exists, the trigger does not:
1. Company Rules → `Alerts` → `Add rule`: metric (`Service level`, `Abandon rate`, `Average
   speed of answer`, `Agents on duty`, `Longest wait right now`, `Calls waiting right now`),
   condition (`drops below` …), window (`last 5 minutes` …), e-mail, optional SMS → `Save`.
2. The row carries the note "This is stored but not measured yet; it will never fire until
   the server can see live queues."
3. Make the condition true (e.g. `Calls waiting right now` `is at or above` 1, then hold a
   caller in the queue for 6 minutes). No e-mail arrives — that is the expected result today.
   Record the rule and the absence (ref 10.8).

## 10.9 Scheduled reports — (audit) / screen and routes now in source — MISSING
Setup: Owner; an inbox you control. Note: the audit row predates `/reports/scheduled` and the
seven `/api/tenant/report/schedules/*` routes in today's source — this is the live check.
Steps
1. `Reports` → `Scheduled` (`/reports/scheduled`) → `New schedule`: name "Weekly queue
   summary", `Choose a report`, cadence `Every day` / `Every week` / `Every month`, time, zone,
   recipient `name@company.com` → save.
2. Row action `Run now`.
3. Toggle the row (`On` / `Paused`); `Delete` → `Delete this schedule?`.
Expected (to move the row to PRESENT/WORKING): (1) the row reads "Every … at HH:MM <zone>";
(2) an e-mail with the CSV arrives within 2 minutes; the scheduled time also delivers.
Expected today: if `Choose a report` is empty (`/schedules/types` 404) or `Run now` sends
nothing, the routes are not on the live box — record the HTTP code; the row stays MISSING.
Control: a paused schedule sends nothing at its time.
Evidence: the e-mail headers; `pm2 logs tenant-api | grep -i schedule`; the `/schedules/list`
JSON.

## 10.10 Data export & reporting API — PARTIAL
Setup: Owner; the token; a request bin URL.
Steps
1. Directory → External Contacts → export (`GET /api/contact/export`) — file downloads.
2. `Integration` → `General Settings` (`/admin-settings/integration/data-reporting/general-settings`)
   → `App Credentials`: `Client Secret` → `Copy`.
3. `Integration` → `Zapier`: the trigger list (Google Contacts / Google Sheets / Pipedrive /
   HubSpot, each `Ucaas → X`, `X → Ucaas`, `X → Ucaas (Send SMS)`).
4. In a logged-OUT browser open `https://api2.mycountrymobile.com/api-docs/`.
5. With the token, call `/api/tenant/report/call-list` twice with different page sizes.
Expected: (1) CSV; (5) JSON with the same rows the screen shows.
Expected: (4) returns 404 — the nginx gate on 104 (`00-apidocs-allow.conf`) shows Swagger only
to the allowlisted addresses and 404 to everyone else (public probe 14 Sep = 404). Record the
code. No published customer spec, no cursor pagination, no
per-key rate limit (ref 10.10).
Control: the same `/api-docs/` URL on the 695 portal host — compare.
Evidence: HTTP code + screenshot of (4); the (5) JSON headers (look for any `X-RateLimit-*`).

## 10.11 Metric-definition governance — MISSING
Confirm honestly absent (5 lines):
1. `Performance` → `dashboards` tiles `Service level`, `Abandon rate`, `Avg handle time`: hover —
   only `SL today` explains itself (`Answered within <N>s`); no glossary link anywhere.
2. `Reports` → `Call History` tiles vs `Inbound`/`Outbound` pages for the same day: note any
   disagreement — that is the two-code-path finding.
3. `docs/performance-reporting-billing-reference/kpi-dictionary.csv` exists in the repo but is
   not on screen. Row stays MISSING (ref 10.11).

---


# 11 Integrations & API

## 11.1 CRM round-trip — HubSpot connected, a call logs to the contact — PRESENT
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

List check (added, row 11.1 PRESENT): on `/integration/crm` the cards `HubSpot · Zoho · Pipedrive
· SalesForce · MS Teams · Monday · EspoCRM · Odoo` show `Connect`; `Zendesk` and `Microsoft 365`
show `Coming Soon` and do not open OAuth. Any card that says `Connect` but returns an error page
is a finding.

## 11.2 Screen pop — an inbound call from a known contact opens the record — PRESENT
Setup: Directory → External Contacts: a contact "QA Caller" with the outside mobile's number.
Steps
1. Agent 1 in the console, idle.
2. Mobile calls Agent 1's number.
3. Answer; look at the stage and the right-hand panel.
Expected: the ringing card and the panel show "QA Caller" (name, not just digits) and the
contact's details/history before or as the call is answered.
Control: call from a number that is in no contact list — the card shows only the number.
Evidence: screenshot of the ringing card and of the side panel; the contact row.

## 11.3 REST API for customers — PARTIAL
Setup: Owner; the token; a logged-out browser.
Steps
1. `Integration` → `General Settings` → `App Credentials` → `Copy` the `Client Secret`.
2. Logged out: `https://api2.mycountrymobile.com/api-docs/`.
3. With the token: `for i in $(seq 1 40); do curl -s -o /dev/null -w '%{http_code}\n' -H
   "Authorization: Bearer $T" https://api2.mycountrymobile.com/api/site/list; done | sort |
   uniq -c` (read-only route, 40 calls).
4. Try the Client Secret from (1) as a bearer on the same route.
Expected (to move to WORKING): (2) asks for sign-in; (3) shows a 429 after the limit
(`RateLimit.js` exists); (4) a scoped key works on a documented customer surface.
Expected today (this is the defect): (2) Swagger is public; (3) all 200 (no per-endpoint limit
observed) — record the count; (4) there is no customer key contract: the credentials screen
exists but no published spec says what they open (ref 11.3).
Control: no token at all → 401 on (3), so auth itself is fine.
Evidence: screenshot of (2); the `uniq -c` output; the (4) response body.

## 11.4 Webhooks — configure an endpoint, fire a call event, the POST arrives — PRESENT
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

## 11.5 WebSocket — the live dashboard updates without a refresh — PRESENT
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

## 11.6 Call-control API — (security) — BROKEN
Setup: shell on the api box AND a laptop outside the network; NO live customer calls (use a
TEST tenant call between Agent 1 and the mobile). Do not transfer or hang up anyone else's call.
Steps
1. On the box: `grep -c ESL_MANAGER_API_TOKEN /opt/esl-manager/.env` and `ss -ltnp | grep 5555`.
2. From the laptop: `curl -s -m 5 -o /dev/null -w '%{http_code}' http://<api box IP>:5555/testing`.
3. From the box (loopback): the same URL; then `curl -s -X POST http://127.0.0.1:5555/transfer-uuid
   -H 'Content-Type: application/json' -d '{}'` (empty body — a probe, not a transfer).
4. Console: Agent 1 `Transfer` to Agent 2 (the legitimate path through socket-api).
Expected (to move to WORKING): (2) connection refused or 401; (3) 401 without the shared
secret; (4) still works because socket-api sends the secret.
Expected today (this is the defect): (1) the token line is absent (`registrationsAuthorised()`
fails OPEN); (3) `/transfer-uuid`, `/start-trans`, `/testing` answer 200-class with NO auth —
anyone who reaches :5555 can move or end any call. If (2) is refused, only ufw stands in front.
Control: (4) must keep working after the token is set — otherwise the callers (socket-api,
campaign-api, queue-agent-service) were not given the secret.
Evidence: the three HTTP codes; `journalctl -u esl-manager --since "-5 min"`; `ufw status
numbered | grep 5555`.

## 11.7 Directory & contact sync — PARTIAL
Setup: Owner; Agent 2; the outside mobile; Mobile B.
Steps
1. Directory → External Contacts → add "QA Shared" with two phones (the mobile + Mobile B),
   tag `VIP`; add "QA Block" with tag `BLOCK` = a third number you control.
2. Sign in as Agent 2: open External Contacts — "QA Shared" is visible (the list is
   company-wide).
3. Wait 60 s; call from the `BLOCK`-tagged number.
4. `Integration` → `CRM` → Google Contacts sync → `Connect`.
5. Export the list (`/api/contact/export`) and re-upload the same CSV.
Expected: (2) visible; (3) refused by the router (tag enforced, proven 6 Sep); (5) no
duplicates after re-upload.
Expected today (this is the defect): (4) Google sync fails on an origin mismatch (owner fix);
there is no personal-vs-shared list or `share` action — every contact is company-wide (ref
11.7); (5) may create duplicates if the uid upsert is not idempotent — count rows before/after.
Control: remove the `BLOCK` tag, wait 60 s — the call rings.
Evidence: router log line for (3); `db.contacts.countDocuments({company_uuid:'<c>'})` before
and after (5); the Google OAuth error text.

## 11.8 Marketplace & app publishing — MISSING
Confirm honestly absent (5 lines):
1. `Integration` → `Zapier` (`/admin-settings/integration/data-reporting/zapier`): the page
   says "Send console events into Zapier…" and lists the four trigger families — that is the
   whole third-party surface.
2. `grep -rin "marketplace\|oauth app\|register.*app" src/pages | wc -l` → 0 (control: `grep
   -rin zapier src/pages | wc -l` → >0).
3. No developer-portal route, no app-registration form. Row stays MISSING (ref 11.8).

---


# 12 Billing & cost

## 12.1 Plan tiers & per-seat price — EXCLUDED
Plan-tier pricing is handled by the super-admin portal (owner decision 10 Sep), not this build.
Would need: one price source (drop `src/lib/plan-catalogue.ts`, read `/api/plan/list`) and a
price-change audit trail there. Nothing to run here; `Billing` → `Plan` → `Upgrade Now` stays out
of scope.

## 12.2 Licence management — WORKING
Setup: Owner on a TEST company with a saved card and at least one spare seat.
Steps
1. `Billing` → `Licences & resources` → tab `Licences`: read `Number of Licenses`, the idle
   warning ("You are paying for N seats that…"), and the per-period cost.
2. `Billing` → `Plan` → license management: buy one seat (`/api/user/buy-license`).
3. `Remove seats` on the new seat → it is marked to end at the cycle; then revert (`Restore`).
4. Tab `Storage` (`Storage Usage`): `<used> GB of <total> GB used`; buy 1 GB if a per-GB price
   shows (if it says "The price per GB is not available yet" — record it and skip).
5. `Billing` → `Summary`: `Licences on the bill`, `Next bill`, `Per licence`.
Expected: (2) the count rises by one and an invoice row appears; (3) `Remove seats` schedules
the removal and `Restore` cancels it before the cycle end; (4) toast "Storage purchased
successfully, Storage will be updated in few minutes" and the total grows; (5) figures agree
with (1).
Control: revoking a seat that is assigned to a person is refused until the person is removed.
Evidence: `/api/user/licenses` JSON before/after; the invoice row; `SELECT total_license FROM
billing ORDER BY id DESC LIMIT 1`.

## 12.3 Domestic calling — bundled vs metered — BROKEN
Setup: TEST company; Agent 1; the mobile; Owner on `Billing` → `Usage` in another tab.
Steps
1. `Usage` → `This period`: read `Charged`, `Calls`, `Talk time`; `What your plan includes`.
2. Agent 1 calls the mobile, 2 minutes. Wait 2 minutes.
3. Reload `Usage`; `Statement` → `Call minutes` meter; the call's `Charge` column on Call History.
4. `SELECT billsec, cost FROM call_history ORDER BY id DESC LIMIT 1`; `SELECT call_duration,
   call_duration_used FROM companies WHERE uuid='<c>'`.
5. Set the TEST company's balance to $0 and status EXPIRED (super-admin portal) → Agent 1 dials
   the UK test number.
Expected (to move to WORKING): (3) the meter moved by 2 minutes and the row carries a charge;
(4) `call_duration_used` grew; (5) refused for lack of balance.
Expected today (this is the defect): `call_duration_used` is read in 3 places and written in
none (stays 0); `cost` is set on some rows and 0 on others (111 of 1,756 since 1 Sep) — which
path rates them is NOT DETERMINED; (5) the router has no balance check — the call goes to the
carrier (`grep -c balance /opt/fs-xml-api-1.2.5/dialplan_service.py` → 0).
Control (the working meter): AI → `Sessions` → run one AI call → the session row shows `Cost`
and the wallet drops — allowance → balance guard → locked charge exists for AI, not for voice.
Evidence: the two SELECTs; the router log for (5); the AI session row's `Cost`.

## 12.4 International calling & bundles — PARTIAL
Setup: TEST company with `Calling other countries` restricted to US + UK; Agent 1; a UK number
you own (or the drama-range number for the refusal half).
Steps
1. `SMS/Calling Rates` → `Rate Details` (`/admin-settings/calling-rates/outbound-rates`):
   look up `44`; `Destinations`: the UK row.
2. Agent 1 calls the UK number you own, 1 minute.
3. Wait 2 minutes: Call History `Charge` column; `SELECT billsec, cost FROM call_history
   ORDER BY id DESC LIMIT 1`.
4. Dial `+91` any number (India is not ticked).
Expected: (3) `cost` = rate × minutes from (1); (4) refused (`call_blocked=international`).
Expected today (this is the defect): (3) may be 0 — rating is partial (same root as 12.3);
there is no bundle (no "8,000-minute" style allowance) and no published overage table
(ref 12.4).
Control: the same call from an unrestricted TEST tenant is bridged and rated (or not) the same
way — the refusal and the rating are independent.
Evidence: the rate row screenshot; the SELECT; the router log for (4).

## 12.5 Toll-free inbound charges — NOT DETERMINED
Would need: a toll-free number on a TEST tenant, one 90-second inbound call, then `SELECT
billsec, cost FROM call_history` for it and the `Usage` breakdown — to see whether inbound
toll-free is rated per whole minute at all (ref 12.5). No toll-free-specific billing was seen
in source; nothing to run until a toll-free number is provisioned.

## 12.6 Messaging charges (SMS/MMS, A2P fees) — PARTIAL
SMS/MMS end-to-end delivery proof is EXCLUDED (owner). The deduct-without-ledger half can be
checked without a carrier:
Setup: TEST company with a texting-enabled number; Owner on `Statement`.
Steps
1. `Statement` → `Wallet balance` and the `SMS` meter (`<used> of <total> messages`).
2. `/inbox` → send one SMS to the mobile.
3. Reload `Statement`; `Usage` → `Where the charges went`.
4. `SELECT * FROM billing_ledger ORDER BY id DESC LIMIT 3` (or whatever the ledger table is
   named on this tenant — `SHOW TABLES LIKE '%ledger%'`).
Expected today (this is the defect): (3) `Wallet balance` dropped by the segment price but the
`SMS` meter did not move (`sms_used` is not a column) and (4) shows no row for the message —
deducts, does not report. `Usage` does not itemise messaging (ref 12.6).
Control: an SMS to an invalid number fails and deducts nothing.
Evidence: two balances; the meter before/after; the SHOW TABLES / SELECT output.

## 12.7 Fax charges — PARTIAL
Setup: as 7.5 (a fax number, `send_fax` on, an outside fax line); `Statement` open.
Steps
1. Note `Wallet balance`.
2. `/inbox` → `Fax` → `New fax` → 1 page → send (toast `Fax sent successfully`).
3. Reload `Statement`; `Usage`.
4. `SELECT fax_cost FROM …` on the fax row (table per `faxRoute`; `SHOW TABLES LIKE '%fax%'`).
Expected today (this is the defect): the balance drops by the page charge and the row carries
`fax_cost`, but no ledger row and no `Usage` line exist — same shape as 12.6 (ref 12.7).
Control: a fax to an invalid number → `Failed to send fax`, no deduction.
Evidence: two balances; the fax row; the SELECT.

## 12.8 Add-on licences — STORED-ONLY
Setup: Owner.
Steps
1. `Billing` → `Add-ons`: the card `What this page can and cannot tell you` carries `Coming soon`.
2. Try to buy any add-on card: no `Buy` action; prices come from `src/lib/addons.ts`.
3. `Billing` → `Modules & access` — read whether any module can be switched on from here.
Expected today (this is the defect): a catalogue only — nothing purchasable, nothing charged;
`planRoute customize-plan` exists but no screen calls it (ref 12.8).
Control: `Licences & resources` → `Storage` IS purchasable — that is what an add-on should do.
Evidence: screenshot of the badge; DevTools Network on the page (no purchase call available).

## 12.9 Credits, wallet & auto-recharge — BROKEN
Setup: a TEST company (never a customer tenant) with ONE person, a saved test card, and the
owner's explicit yes for at most ONE real Stripe charge of the smallest amount. Without that
yes, run steps 1–4 only (dry read).
Steps
1. `Billing` → `Credit & payment`: the balance bar; `Statement` → `Wallet balance` /
   `Available credit`.
2. `Low balance settings`: `Alert me when my balance drops below`, `Recharge when my balance
   drops below`, `Charge this amount`, `To card` — read the values and the summary sentence
   (e.g. "Alert at $25.00, then charge $50.00 automatically at $15.00.").
3. Dry read on the box: `grep -n "autoRechargeLowBalanceHandler" -A40
   /opt/default-api/dist/controllers/CronController.js | grep -n "idempotency\|forEach\|users"`;
   `pm2 ls` on every box that runs default-api (`NODE_APP_INSTANCE` in each `.env`).
4. `Top-up Now` → pick an amount (options `$20` … `$200`) → `Pay $20.00` — ONLY with the yes.
5. (Owner-approved only) set `Recharge when my balance drops below` = current balance + $1,
   `Charge this amount` = the minimum → save (`Low balance settings saved`) → wait 3 minutes.
6. Stripe dashboard → payments for the TEST customer.
Expected (to move to WORKING): (4) the balance rises once; (5) exactly ONE charge, then the
balance is above the threshold and no further charge in the next 10 minutes.
Expected today (this is the defect): the handler iterates ALL users, tops up the COMPANY
balance per user, in parallel, with no Stripe idempotency key — on a company with N people and
≥2 cron boxes you can see N×boxes charges. Never run (5) on a multi-user tenant. Nightly renewal
writes 3–4 duplicate billing rows (cron on ≥2 servers).
Control: (2) with `Recharge` OFF and the same threshold → the balance-bar text reads "Alert at
… — top-ups stay manual." and nothing is charged at (6).
Evidence: `/api/user/update-auto-recharge-settings` payload; `pm2 logs default-api | grep -i
recharge` on EVERY box; the Stripe payment list; `SELECT * FROM billing WHERE company_uuid='<c>'
ORDER BY id DESC LIMIT 5`.

## 12.10 Taxes & regulatory fees — (MISSING) — HOLD
On hold pending the tax-vendor decision (Stripe Tax has no telecom code). Would need: a fee-line
shape on the invoice (e911 per line, USF, TRS, CRF, state/local) and a rating engine behind
`/api/plan/calculate-tax`. Check today: `Invoices` → `View Invoice` on any invoice shows no tax
line (0 of 143 ever did) — record and stop.

## 12.11 BYOC / bring your own carrier — MISSING
Confirm honestly absent (4 lines):
1. `Numbers`, Company Rules, `Billing`: no trunk/carrier screen (`grep -rin "sip trunk\|bring
   your own\|byoc" src/pages | wc -l` → 0).
2. `SELECT name, add_prefix FROM providers` — one platform carrier (prefix 77701); router log
   `outbound provider:` names it on every call. Not a customer concept (ref 12.11).

## 12.12 Billing visibility & change tracking — PARTIAL
Setup: Owner on a TEST company; one number bought on it; a card that will decline (Stripe test
card `4000 0000 0000 0341` on a TEST tenant only).
Steps
1. `Billing` → `Invoices`: columns `Date · Invoice number · Amount · Description · Paid with ·
   Status · Action`; `View Invoice`; header icon `Download as CSV`.
2. `Billing` → `Plan` → DIDs list: `DID Number · Duration · DID Cost ($)` for the number — the
   per-number renewal date/price ("Renew" per number: label not found in source; only the plan
   `Renew` button and "You cannot add numbers until your subscription is renewed." exist).
3. `Cost centres`: `Coming soon` — add one, archive it.
4. Replace the card with the declining one; wait for the nightly renewal (or the 2-minute cron).
5. Next morning: sign in as any person on the tenant.
Expected (to move to WORKING): (1) a PDF per invoice; (4) a failure e-mail and a grace period;
(5) people can still sign in during grace.
Expected today (this is the defect): no PDF (CSV only); no billing change log; (4) NO e-mail
(78 failed charges, zero e-mails); (5) after the 7-day cliff every user is deactivated hourly —
two states only, works or everyone locked out (ref 12.12). Dunning = MISSING.
Control: put a valid card back — the next renewal succeeds and everyone is active again.
Evidence: `View Failure Description` on the failed row; `SELECT status, created_at FROM billing
WHERE company_uuid='<c>' ORDER BY id DESC LIMIT 3`; `pm2 logs default-api | grep -i
"renewPlan\|planInactive"`; the sign-in result.

---


# 13 MCM-only (ahead)

## 13.1 Regulatory identity & address verification — AHEAD
Proof (the references push this to support; MCM does it on-product):
Setup: Owner; a TEST company; a real proof document (redacted is fine).
Steps
1. `Numbers` → `Identities & addresses` (`/admin-settings/numbers/identities`): add an identity
   (personal vs business), upload proof (`Edit Identity` drawer, proof type + supporting docs).
2. Tab addresses → `Add New Address` → `Edit Address` → upload proof.
3. `Numbers` → `All numbers` → a number in a country with `needs_registration` — read
   `verification_status` on the row; submit the verification.
Expected: the carrier call happens (`WholesaleApiLog` row; `pm2 logs default-api | grep -i
identity`) and the number's status changes to pending/verified.
Label note: two unrelated things are called "address" here (regulatory holder vs `Emergency
address (E911)` under Company Rules) — record the confusion (numbers audit F7).
Evidence: the log rows; screenshots of both status values.

## 13.2 Seven queue ring strategies + 11 timeout destinations + per-queue timezone — AHEAD
Proof:
Setup: a queue with Agent 1 and Agent 2; the mobile.
Steps
1. Queue → `general`: ring strategy options `Ring All · Longest Idle Agent · Round Robin · Top
   Down · Agent With Least Talk Time · Agent With Fewest Calls · Random` (7; ref offers 5).
2. Set `Round Robin`; two calls → the answering order alternates. Set `Top Down` → Agent 1 first
   both times.
3. `Failover Forward Type`: count the destination types (voicemail, extension, queue, menu,
   number, AI agent, … — 11 in the audit); pick the AI agent and let a call time out.
4. The queue's timezone override (label not found in source — set it from the `general` tab if
   present, else record "not on screen") and the `Required dispositions` options (`Optional —
   the agent may skip it` … `Only when the agent asks for it`).
Expected: (2) orders as stated; (3) the AI agent answers the timed-out call.
Known: `Agent With Least Talk Time` is dead (see 10.5 / 2.10) — 6 of 7 real.
Evidence: `journalctl -u queue-agent-service` decision lines; the failover call's router line.

## 13.3 Outbound dialer with TCPA controls — AHEAD
Proof (ref 13.3: the reference dialer is progressive-only with no abandon cap):
Setup: a TEST campaign with 5 leads that are your own numbers; Agent 1 joined.
Steps
1. Campaign form: mode `Preview` / `Progressive` / `Predictive` / `Inbound`; settings `Line
   ceiling (0 = no limit)`, `Max calls per free agent`, `Counts as abandoned after (seconds
   waiting)`, `Agents needed before dialling ahead`, `Country you are calling`, AMD `Answer
   after (seconds)`, retry rules `After attempt N` (`Busy · No answer · Answering machine ·
   Abandoned (answered, no agent free)`).
2. Run `Progressive`; watch the board state (`Dialling normally`, `Waiting for agents`, `Over
   the abandon cap`, `Outside calling hours`).
3. Let two calls be answered with no agent free → the board flips to `Over the abandon cap`
   (hard clamp 3%) and pacing slows.
Expected: the states above appear as stated; a lead outside its area-code calling window is
not dialled (`Outside calling hours`).
Known defect: the engine does not check campaign join server-side — a progressive campaign with
NOBODY joined still dials (campaign-join memory); prove it by un-joining and watching `Attempts`.
Evidence: `pm2 logs campaign-api | grep -i "abandon\|pace"`; the monitor screenshots; the
campaign's `Export CSV` on `campaign-activity`.

## 13.4 AI receptionist / AI agents (voice + chat) — AHEAD
Proof:
Setup: Owner; a number on a TEST company; the mobile.
Steps
1. `AI Tools` → `AI Receptionists` → `Create AI Receptionist` → build → assign the number
   (`Not assigned` → the number) → save.
2. Mobile calls the number; hold a 60-second conversation; hang up.
3. `AI Tools` → `Sessions`: the row (`Channel Voice · Duration · Cost · Outcome · Sentiment`);
   `Billing` → `Usage` → `AI voice minutes` / `AI agent replies`.
4. `Numbers` → point a DIFFERENT number's routing at the receptionist as a call-flow target.
Expected: (2) the receptionist answers and holds the conversation; (3) one session row with a
non-zero `Cost` and the allowance meter moved (this is the one meter that works — 12.3).
Known gap (ref 13.4): (4) the ROUTER has no AI branch — a number whose routing target is an AI
agent fails; AI calls appear in no call report (different DB). Record both.
Evidence: `db.livekit_agent_sessions.find().sort({_id:-1}).limit(1)`; the `Usage` line; the
router log for (4).

## 13.5 Honest status badges on settings — AHEAD
Proof (neither reference labels inert controls):
Setup: Owner.
Steps
1. Open Company Rules → `Policies`, `Security`, `Alerts`, `Bulk settings` (typed), `Billing` →
   `Add-ons`, `Cost centres`, `Roles` → `Capability matrix`: every card carries one of `Active ·
   In this app only · Coming soon · Off` (`setting-card.tsx`; 45 coming-soon + 17 app-only
   across 21 files today).
2. Pick three `Coming soon` cards, change the value, save, and act on the setting (e.g. bulk
   ring time → call a person): nothing changes on the switch — the badge told the truth.
3. Pick three `Active` cards and do the same: the behaviour follows the value.
Expected: (2) and (3) exactly as stated.
Known drift to check while there: `Calling other countries` badge says no call is stopped (it
is — 9.11); voicemail-to-text is `In this app only` (transcription went live 10 Sep — should be
Active); handset admin password `Coming soon` (but pushed); transfer switches `Active` (app-only).
Each mismatch is a one-line fix in the same commit as the behaviour.
Evidence: screenshots of the six cards with their badges; the router log for (2)/(3).

---

Rows covered: 48 (09: 12, 10: 11, 11: 8, 12: 12, 13: 5) / full scripts: 37 (+2 supplements) /
honesty checks (MISSING): 8 / holds and exclusions (EXCLUDED, NOT DETERMINED, HOLD): 3.
