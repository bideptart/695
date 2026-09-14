# Cloud PBX — 10-day delivery plan (14 Sep 2026)

Six sections, five divisions each, all running at the same time. Each division has its own rows from the audit, extra items, hand-offs, and an after-day-10 list. Definition of done for every row: its test script on the Cloud PBX Test Scripts page passes on production.

## The ten days

- **Day 1** — Prove. Run every test script for your rows; record pass/fail; agree hand-offs with the divisions named in your list.
- **Days 2–6** — Build. Smallest item first; one patch per change with anchors, backup and a test; daily merge in the shared services (router, call manager, campaign-api).
- **Day 7** — Ship what is ready to production with the zero-call gate; re-run your test scripts on production.
- **Days 8–9** — Regression. Run the whole module's scripts, not only your rows; fix what broke; update the audit row and its badge in the same change.
- **Day 10** — Hand over. Every row you own is WORKING with a passed script, or is on the after-day-10 list with a one-line reason.

## Section 1. Company, people, roles & locations
The admin side: who exists, what they may do, where they sit, what the company owns.

### Division 1.1 — People & roles
Goal: Every person, role and permission behaves as the screen says and as the market expects.

Audit rows:
- 9.3 Admin types & scope [PRESENT] — Run test 9.3. Regional admin over N sites; supervisor as promoted agent; IdP-admin inheritance rules (ref 9.3).
- 9.4 Role-based access control [PARTIAL] — P4 FIXED (verified on production 14 Sep): helpers/roleGuard.js is in the running build and UserController.updateUser calls decidePersonEdit + decideRoleChange (2 call sites) — an unresolvable caller… Permission per operation across the API; per-division grants (ref 9.4).
- 9.5 Per-user feature permissions [PRESENT] — Run test 9.5. Filter users by permission; proxy login (ref 9.5).
- 9.6 Templates & global group settings [PRESENT] — Run test 9.6. Picking a role applies its template; per-site / per-person policy scopes with inwards precedence (ref 9.6; roles-templates doc).

Also build / prove:
- Per-operation permission checks on the routers beyond the four guarded ones (from 9.4)
- Role → template link: picking a role applies its template (from 9.6)
- Template lock on the phone-settings screen (the last leaking screen)

After day 10:
- 9.8: SCIM: design only, build after day 10

Hand-offs:
- Hands the settings/phone screen change to 2.2 (user calling) if they touch it the same day

### Division 1.2 — Sites & company hours
Goal: Locations are real objects: their own hours, their own clock, one table to run them from.

Audit rows:
- 9.1 Company / site hierarchy (multi-site) [PRESENT] — Run test 9.1. Per-site billing, office maximums, transfer a person between sites (Pro+ in ref) — 'Move someone to another site: gap' (people sheet).
- 9.2 Centralized site management [PRESENT] — Run test 9.2. Per-location opening hours (today 'Right now' applies the COMPANY hours and holidays on the location's clock, and the card says so); inline toggles per site (r…
- 2.4 Business hours routing [WORKING] — Split hours (several open periods per day, e.g. a lunch break) LIVE on the production router since 10 Sep (patch_split_hours; `periods` list per weekday, single start/end days unchanged; verified on production 14 Sep). EDITOR BUILT 14 Sep: the shared business…
- 2.5 Holiday hours routing [WORKING] — REDUCED-HOURS HOLIDAYS BUILT 14 Sep: Company › Holidays gets 'Open with reduced hours' + Opens/Closes on a holiday (stored as open_from/open_until on the entry; Holiday apply carries them onto lines; the line save keeps them); the locations table's 'Right now…

Also build / prove:
- Hours editor that accepts several open periods per day (the router already honours them)
- Per-location opening hours stored on the site and read by the router
- Holiday list reusable across lines; reduced-hours holidays

Hand-offs:
- Router change for per-location hours goes through 2.1 (inbound routing) as one patch

### Division 1.3 — Numbers & ownership
Goal: A number knows what it belongs to; the pool, labels and main number all hold.

Audit rows:
- 1.1 Company main number (Main Line) [PRESENT] — Run test 1.1. A main line as a routing object (operators, own hours/greeting, hold queue, fallback) — ref rows 1.1, 2.16 (2.16 on hold).
- 1.2 DID assignment (direct number per user) [WORKING] — SWAP + CAP BUILT 14 Sep: Numbers › In use row action 'Swap Number' (assigns the spare number first, then takes the old one off the person; old number goes to Unused, not released); server refuses the 31st number per person (assignDid counts first, nothing cha…
- 1.3 Additional / secondary numbers on a line [WORKING] — Per-line cap (30), labels that survive re-forwarding, list-by-owner.
- 1.11 Number assignment target (user / dept / queue / room / main line) [PARTIAL] — ROOM PHONES FIXED (router read 14 Sep): the inbound EXTENSION branch bridges a room extension to the room handset's desk legs (room_phone_by_extension at the bridge), and an internal call to a room w… OWNER COLUMNS BUILT 14 Sep: did_numbers.owner_type (person/group/queue/menu/ai/outside/voicemail/none) + owner_uuid, derived from the routing blob and the assi…
- 1.12 Reserved / unassigned number pool [PARTIAL] — 14 Sep: ROOT CAUSE of 'release does not release at the carrier' (N1 / ledger D-4): DidwwControllerOwn.releaseNumber() POSTs the old wholesale `release` path against the v3 base URL -> 404 -> throws;… Reassign from the pool, cooling-off period, forwarding for a departed person's number (ref 1.12; routing-parity A 'Reserved-number forwarding: missing').
- 1.14 Number labels [PRESENT] — Run test 1.14. 
- 1.6 Toll-free numbers [NOT DETERMINED] — Toll-free billing per minute, credit dependency, shared-line-only rule (ref 1.6).
- 1.7 International numbers [PARTIAL] — PRICE FIXED 14 Sep (lib/number-price.ts, 4/4 unit: unknown price is said, never $0). SOURCE ABSORBED 14 Sep (mcm-repos/default-api a2d5252): every DID patch AND the whole DIDWW v3 migration that live… High-cost destination gating is a router rule (see 9.11).

Also build / prove:
- Owner type on a number (person / group / queue / menu / room / main) as a column, not derived from routing
- Swap and reassign-from-pool flows; cooling-off period
- Fold the five DID dist-only patches into default-api source so a rebuild cannot lose them

Hand-offs:
- Carrier release for the pool (1.12) needs the wholesale API contact — raise on day 1

### Division 1.4 — Security, sign-in & audit
Goal: Nobody gets in or changes something without it being controlled and recorded.

Audit rows:
- 9.9 SSO / SAML, MFA & sign-in security [PARTIAL] — A fixed shared master OTP code remains a live second-factor bypass from 17 addresses (policy, not code). Session timeout 30 days-class: not determined here. SAML with named IdPs, non-phishable MFA, session policy (ref 9.9).
- 9.10 Audit log (admin changes) [PARTIAL] — READER BUILT 14 Sep: Company Rules › Change log (src/pages/admin-settings/company/company-change-log.tsx, admin-only) lists every company_settings_history row for every section as one line per change… CSV/API audit of config changes and recording access (ref 9.10).
- 10.10 Data export & reporting API [PARTIAL] — API DOCS GATE LIVE on 104 (verified 14 Sep): nginx maps /api-docs through 00-apidocs-allow.conf (CF-Connecting-IP allowlist, same addresses as the master-OTP list) and returns 404 to everyone else; p… Stats API with report_type, cursor pagination, rate limits, published OpenAPI (ref 10.10).

Also build / prove:
- Retire the shared master OTP as a live second factor (policy decision + code)
- Admin change log screen over company_settings_history plus a generic write hook
- Auth on the API docs and a key/rate-limit story for the public API
- Put authentication on the call manager's transfer / hang-up / transcription endpoints (found 10 Sep, no auth at all)

After day 10:
- SAML IdPs: SAML is built and switched off; enabling it with named IdPs is after day 10

Hand-offs:
- Call-manager auth touches the same bundle as 3.3 (supervision) — coordinate patch order

### Division 1.5 — People lifecycle & bulk
Goal: Adding, removing and restoring people is safe and can be done in bulk.

Audit rows:
- 9.7 Bulk provisioning & bulk user actions [PARTIAL] — P10 FIXED and in the running build (verified 14 Sep: helpers/removalRouting.js present, 4 references in dist UserController.js): removing a person strips only that extension from numbers' routing and… Bulk delete / bulk admin access and the 72 h Removed-tab restore: BUILT (notes). Remaining vs reference: reserved numbers tab (ref 9.7; people sheet).
- 6.2 BYOD vs vendor-supplied handsets [PRESENT] — Run test 6.2. Purchase-from-us path and a per-device flag (ref 6.2).

Also build / prove:
- Removing a person must not wipe numbers' routing or repoint colleagues' forwards (P10)
- Deleted-people tab with 72-hour restore (two endpoints; data already kept)
- Bulk admin access, bulk delete
- BYOD flag on a device and the self-setup refusal server-side

Hand-offs:
- Removal routing fix interacts with 1.3 (number ownership) — agree the rule on day 1

## Section 2. Phone system
Routing, calling, voicemail, recording and devices: the PBX itself.

### Division 2.1 — Inbound routing
Goal: Every way a call can arrive lands where the admin said, including menus with the full set of key actions.

Audit rows:
- 2.1 Auto attendant / IVR menu [WORKING] — Key actions missing: outside number, recorded message that returns to menu, operator, AI agent as a real router target; dial-by-name; menus only match 4-digit extensions.
- 2.3 IVR forwarding to an external number [PRESENT] — Run test 2.3. 
- 2.6 Time-based precedence (open / closed / holiday / emergency) [WORKING] — Emergency override group (one switch diverts every flow) — ref 2.6; Genesys EmergencyGroup.
- 2.7 Geographic / location routing [PRESENT] — Run test 2.7. A company-level default centre (ref 2.7).
- 2.12 Queue priority across queues [PRESENT] — Run test 2.12. Ordered queue list / per-interaction priority (ref 2.12): queue-level priority built; per-interaction (per-caller) priority and VIP: gap.
- 2.13 Ring duration & missed-call routing [PARTIAL] — Stale finding alert: company-build-list (1 Sep) said ring time was hardcoded 30/60/30 and badged 'active' wrongly — the router now reads it. 14 Sep re-check: the My Phone page carries no per-setting… After-ring to OUTSIDE NUMBER, QUEUE and MENU DEPLOYED 10 Sep (patch_after_ring_targets.py, live + toll-fraud-guarded). Queue leg time DEPLOYED 10 Sep too (patc…

Also build / prove:
- Menu key actions: dial-by-name, operator, play-a-message-then-return, AI agent as a real target
- Company emergency-mode switch that diverts every flow
- Queue priority across queues in the engine (the card must not say Active before)
- Take the per-location hours router patch from 1.2

After day 10:
- 2.2: Flow builder: after day 10
- 2.15: Carrier failover: needs the carrier
- 2.17: API router: after day 10

Hand-offs:
- Owns router patches for the section; other divisions hand router changes to this person

### Division 2.2 — User calling
Goal: Everything a person does on a call works from the console and from a desk phone.

Audit rows:
- 3.5 Transfer to voicemail / personal hold queue [PARTIAL] — Star-code reuses the answer+greeting+save-voicemail.lua path. Direct-to-voicemail transfer (built); per-user claimable hold queue (still missing) (ref 3.5).
- 3.6 External / outside transfers [PARTIAL] — Now enforced on the switch (was Active-but-app-only). International sub-switch (transfers.allow_international) not yet read. Server/switch enforcement; international sub-switch (ref 3.6).
- 3.8 Call flip / switch between devices [MISSING] — Pull an active call to another device (ref 3.8).
- 3.9 Three-way / conference [PRESENT] — Run test 3.9. Participant limit, per-participant controls.
- 3.12 Call forwarding & simultaneous ring [PRESENT] — Run test 3.12. Verified outside forwarding numbers (up to 5) ringing in parallel with press-1 guard (ref 3.12).
- 3.13 Find-me / follow-me / sequential ring [PRESENT] — Run test 3.13. Sequential device ring; one next-hop after no-answer exists (ref 3.13).
- 3.15 Call blocking [PRESENT] — Run test 3.15. 
- 3.17 Presence & custom status [PARTIAL] — RESOLVED 14 Sep: the 3 Sep '2,063 online vs 11 registered' compared the availability ENUM default to registrations; 52 never-logged-in users read 'online' in that column because it cannot hold anythi… Custom free-text status with timer; yellow 'in a meeting' from calendar; Auto-DND (ref 3.17).
- 1.8 Caller ID number (outbound CID) [WORKING] — No office number to offer (no main line). *67/*82 per-call block: not built. Incoming-caller-ID display choice: not built.

Also build / prove:
- Personal claimable hold queue (the other half of 3.5)
- Call flip: pull a live call to another device
- Presence dot truthfulness + custom status with timer
- *67 / *82 per-call caller-ID block
- Prove 3.9, 3.12, 3.13, 3.15 with two phones (scripts exist)

After day 10:
- 3.14: Executive assistant: after day 10

Hand-offs:
- Sequential-ring and outside-number tests need a real mobile — book one

### Division 2.3 — Voicemail & recording
Goal: Voicemail and recording match what customers expect: PIN, email, transcripts, shared boxes, consent.

Audit rows:
- 4.1 Personal voicemail [WORKING] — Voicemail PIN (coming-soon badge), email notification rules, per-message forward/flag/star (ref 4.1).
- 4.2 Shared / group voicemail [MISSING] — Team mailbox with shared read state; desk-phone group-VM line key (ref 4.2).
- 4.4 Voicemail transcription [PARTIAL] — STALE-CHECK 14 Sep resolved: the 8 Sep row checked asr-manager (inactive, never the route). The journal on 104 holds 19 'transcript=' lines; the two latest (14 Sep 09:36 and 09:57) are the owner's ow… Included transcription in every voicemail (ref 4.4): engine live; default-off for nearly everyone until an admin locks the company rule ON or uses Company > Bu…
- 4.5 Voicemail management (assign / resolve) [PARTIAL] — Stored separate from call_history on purpose (that table has no migration path and is CDR-written). Resolution reports and an unresolve audit trail (ref 4.5) — the current row is state, not history.
- 4.6 Greetings (per user / line / menu) [WORKING] — TTS for greetings (Deepgram commented out); reusable prompt library.
- 4.7 Manual / on-demand recording [WORKING] — Download-all for transferred calls; pause/resume.
- 4.8 Automatic / always-on recording [WORKING] — Per-user automatic recording as an add-on; exception list; agent pause with company-level sync (ref 4.8).
- 4.9 Recording consent greeting / two-party consent [PARTIAL] — 14 Sep: the reference's model copied exactly (Dialpad 'Two-Party Consent Greeting': All calls vs All except One-Party Consent, inbound only, decided by the caller's US area code against its published… Area-code-driven two-party-consent skip; verified-greeting badge; transcribe-only wording (ref 4.9).

Also build / prove:
- Voicemail PIN, email notification rules, forward/flag per message
- Shared (group) mailbox with shared read state
- Verify voicemail-to-text (reported live 10 Sep) and set the badge
- Recording pause/resume; per-user automatic recording read by the router
- Two-party-consent skip by area code

After day 10:
- 4.11: Export to customer bucket: after day 10

Hand-offs:
- Router reads for per-user recording go through 2.1

### Division 2.4 — Devices & endpoints
Goal: Desk phones do what desk phones do: keys, BLF, park keys, hot-desking, reboot from the portal.

Audit rows:
- 6.3 Line keys, BLF & sidecars [MISSING] — Speed dial, BLF, group lines, park keys, EA keys, expansion modules (ref 6.3).
- 7.7 Busy lamp field [MISSING] — BLF keys (ref 7.7).
- 7.6 Shared line appearance [MISSING] — Group line keys (ref 7.6).
- 6.4 Guest login / hot-desking [MISSING] — PIN login on the handset with 24 h auto-logout (ref 6.4).
- 6.7 Mobile apps [BROKEN] — Native apps with data/carrier calling modes, E911 hand-off (ref 6.7).
- 6.9 ATA / analogue adapters [PARTIAL] — Tested ATA recipes, fax over ATA (ref 6.9).
- 6.10 Device administration & credentials [PARTIAL] — Calls to handsets are unencrypted (TCP signalling, RTP in the clear). Reboot from portal, firmware control, alerts, per-site update windows (ref 6.10).
- 6.1 Desk phone provisioning [WORKING] — Zero-touch via vendor RPS/ZTP; activation-code claim; firmware floor and push; generic SIP device type (ref 6.1/6.2).

Also build / prove:
- Provisioning templates: speed dial, BLF, park keys, group lines per vendor
- Hot-desking PIN login with 24 h auto-logout
- Mobile app: send the captcha token (login is broken today)
- Reboot / resync / firmware from the portal; device alerts
- Vendor RPS accounts for zero-touch (owner to open the accounts)

After day 10:
- 6.6: Native desktop apps: after day 10

Hand-offs:
- BLF for park and for presence needs the presence feed from 4.5 (messaging) — agree the SUBSCRIBE format on day 2

### Division 2.5 — Call records & switch quality
Goal: Every call leaves a truthful record; quality is visible.

Audit rows:
- 10.1 Call logs / CDR [PARTIAL] — 14 Sep re-check of the live ingest (9b9d85a9): the <ext>_web caller and the browser-originated direction are ALREADY normalised in cdr-ingest.py. Still stored raw: the carrier routing prefix on outbo… target_kind / target_id / entry_point / availability flag; per-target daily stats; 24-hour blind spot documented (ref 10.1).
- 10.6 QoS / MOS monitoring [MISSING] — MOS bands, 1–5 rating, latency/jitter/loss explanations (ref 10.6).
- 10.7 Call-path trace [PARTIAL] — 14 Sep measured: direction is fixed (ingest rules, see 10.1); the missing piece is the TARGET. Since 1 Sep across all tenants: 156 inbound rows with forward_type NULL, 2270 outbound NULL (ordinary di… One id for the whole interaction; entry_point/master ids; which device answered (ref 10.7).
- 2.9 Departments / ring groups [WORKING] — Group voicemail (none); real round-robin / longest-idle (see Ring strategies); 25-seat/500-seat tiering is not a concept here.
- 2.10 Ring strategies [PARTIAL] — A strategy the customer can pick and that does not do what it says (least talk time). Screen text now says so (performance research). Skills-based; queue simultaneous ring for contact-centre objects (ref 2.10).

Also build / prove:
- CDR normalisation: real numbers (no 77701 prefix / _web), direction, internal calls, target kind and id
- One interaction id across legs; which device answered
- Call-quality screen with MOS bands (values are captured already)
- Group voicemail and real rotation for ring groups

Hand-offs:
- Least-talk-time counters live in campaign-api — owned by 3.1

## Section 3. Contact centre & campaigns
Queues, agents, supervisors and the outbound dialer.

### Division 3.1 — Queue routing
Goal: Every ring strategy does what its name says; skills, last-agent and overflow are proven.

Audit rows:
- 2.8 Call queues / hold queue [PARTIAL] — TWO QUEUE ENGINES for one job (mod_callcenter loaded with empty config; real engine is queue-agent-service) — parked by owner (tracker F1). Members-tab copy trap RESOLVED by 14 Sep: the tab now says… UPDATE 10 Sep: wait-time announcement and the service-level target SHIPPED 9 Sep (ledger N-29); in-queue callback is BUILT and dispatch is ON on 104 since 11 S…
- 2.10 Ring strategies [PARTIAL] — A strategy the customer can pick and that does not do what it says (least talk time). Screen text now says so (performance research). Skills-based; queue simultaneous ring for contact-centre objects (ref 2.10).
- 2.11 Last-agent routing [PRESENT] — Run test 2.11. Reportability of the decision (ref 2.11).
- 2.14 Overflow (queue limits) & fallback options [PRESENT] — Run test 2.14. Overflow WHILE waiting on a threshold (conditional group routing); transfer-fallback voicemail auto-assign (ref 2.14).
- 8.7 Skills-based routing [PRESENT] — Run test 8.7. Named skills with proficiency (1–5 stars: built); per-interaction evaluation (ref 8.7): only the menu-key skill exists, no general per-call evaluation.

Also build / prove:
- Stop the queue save from wiping talk_time / calls_answered (two lines in campaign-api)
- Members-tab 'nothing to save' trap
- Overflow while waiting on a threshold
- Skills: proficiency levels; prove skills routing with a real call

Hand-offs:
- Shares campaign-api with 3.4 — one branch, daily merge

### Division 3.2 — Agent workday
Goal: Duty, breaks, wrap-up and dispositions behave like the reference platforms.

Audit rows:
- 8.1 Agent login / duty status [WORKING] — Auto-off-duty on a missed call (we have max_no_answer instead), global availability + per-queue Active split (ref 8.1).
- 8.2 Custom off-duty statuses (reason codes) [PARTIAL] — Office-level reason list with a time-in-status leaderboard (ref 8.2).
- 8.3 Wrap-up / after-call work [PARTIAL] — Screen badge coming-soon can move to Active once the wiring lands. DEPLOYED 10 Sep (patch_wrapup_modes.py): OPTIONAL / MANDATORY / MANDATORY_TIMEOUT / MANDATORY_FORCED_TIMEOUT / AGENT_REQUESTED honoured by the engine; unset =…
- 8.8 Call disposition codes [WORKING] — Two-level disposition:sub-disposition; enforce-before-release (ref 8.8).
- 10.5 User & department performance [PARTIAL] — 14 Sep: queue save no longer wipes talk_time/calls_answered (2.10 fix applied); Performance > Agents shows Occupancy ≈ (on calls / on duty, today) per person; adherence withheld until schedules exist… Per-user daily stats, time-in-status leaderboard, adherence/occupancy (ref 10.5).

Also build / prove:
- Disposition save posts wrap-up end; console badge to Active
- Auto-off-duty on missed call; global availability vs per-queue active
- Two-level dispositions; enforce-before-release
- Agent daily stats, adherence, occupancy from the duty history

Hand-offs:
- Wrap-up wiring touches the console — coordinate with 2.2 on stage-column changes

### Division 3.3 — Supervision & live view
Goal: Supervisors see and act on everything live.

Audit rows:
- 8.5 Monitor / whisper / barge / takeover [WORKING] — Per-action permissions; typed participant_type in the log (ref 8.5).
- 8.9 Live supervision (inbox, agents, live dashboard) [PARTIAL] — Root cause was a never-written collection, not two engines. Refresh cadence, service level %, drill-through, live metrics API (ref 8.9).
- 10.2 Real-time dashboards [PARTIAL] — Agent status widget, service level %, drill-through, published refresh (ref 10.2).
- 10.4 Queue analytics & KPI definitions [PARTIAL] — Two structural defects: the type filter, and a live number pointing at a non-existent queue (delete does not repoint). No KPI glossary. 14 Sep: filter RE-CHECKED on the live bundle (d344ab96) — still… ASA/AHT/SL/abandon definitions, short-abandon threshold, per-media SLA (ref 10.4).
- 10.8 Alerts [PRESENT] — Run test 10.8. SL / duty / queue-size / wait alerts by email, SMS, Slack (ref 10.8).

Also build / prove:
- Per-action permissions for listen/whisper/barge/take
- Service level %, drill-through, live metrics API
- Queue analytics: show campaign queues; KPI definitions (ASA/AHT/SL/abandon)
- Alerts that are measured, not just stored: SL, duty, queue size, wait

After day 10:
- 8.6: Screen capture: after day 10
- 8.10: Coaching teams: after day 10

Hand-offs:
- Bundle patches to the call manager go through one integrator with 1.4

### Division 3.4 — Outbound dialer
Goal: The campaign dialer is safe, truthful and complete.

Audit rows:
- 13.3 Outbound dialer with TCPA controls [AHEAD] — None.

Also build / prove:
- Server-side check that an agent has joined before a progressive campaign dials
- Consent / calling-window gate that does not starve agents silently (9 Sep finding)
- Campaign call records and outcomes end to end (ingest + emit)
- Answered-count and outcome bar from one source
- Authentication on the campaign routes found open (9-10 Sep audits)

Hand-offs:
- Shares campaign-api and esl-manager with 3.1 and 3.3

### Division 3.5 — Reports & omnichannel
Goal: Standard reports ship on schedule; the queue model is ready for chat and email.

Audit rows:
- 10.3 Historical & standard reports [PRESENT] — Run test 10.3. Six standard CSV exports with published field definitions; text logs (ref 10.3).
- 10.9 Scheduled reports [PRESENT] — Run test 10.9. Webhook delivery (ref 10.9).
- 10.11 Metric-definition governance [PRESENT] — Run test 10.11. Published KPI dictionary + change log (ref 10.11).
- 7.9 Digital channels (web chat, email, social) [PARTIAL] — Structural: queue model is telephony-only. One queue for voice + chat + email with per-channel capacity and SLAs (ref 7.9; omnichannel brief).

Also build / prove:
- Six standard CSV exports with published field definitions
- Release the scheduled-report trigger (built, not on production)
- KPI dictionary + change log
- Web chat → human agent hand-off (MVP: one queue with a channel field and capacity)

After day 10:
- 7.9 full: Full omnichannel model: after day 10

Hand-offs:
- Web-chat hand-off depends on the chatbot team (section 6)

## Section 4. Messaging: SMS, fax, chat & video
Everything that is not a voice call.

### Division 4.1 — SMS
Goal: Texting is compliant and provable end to end.

Audit rows:
- 7.2 A2P 10DLC registration [PARTIAL] — BUILT 8 Sep (staged, sms-api): SmsOptoutModel + helpers/optout.ts; both inbound webhooks (DIDWW+Telnyx) record STOP/START/HELP; both send paths block opted-out numbers (fail-closed on lookup error);… STOP/HELP keyword handling, per-number registration status column, published fee table (ref 7.2).

Also build / prove:
- Release STOP / HELP handling (built in sms-api, needs the build + reload)
- Prove one inbound and one outbound SMS end to end with a delivery receipt
- Usage line for messages (the wallet deducts without a ledger row)

Hand-offs:
- 10DLC status comes from the registry — hours to days, start day 1

### Division 4.2 — Fax
Goal: Send, receive, and bill a fax.

Audit rows:
- 7.5 Fax / eFax [PRESENT] — Run test 7.5. Local page allowance, per-page overage, fax line licence (ref 7.5).
- 6.9 ATA / analogue adapters [PARTIAL] — Tested ATA recipes, fax over ATA (ref 6.9).

Also build / prove:
- Prove send + receive with a real fax line
- Fax over an ATA (T.38 / pass-through)
- Usage line for fax pages; page allowance

Hand-offs:
- Needs a physical fax or a fax test service

### Division 4.3 — Team chat
Goal: Channels behave like a modern team messenger.

Audit rows:
- 7.3 Team messaging (chat / channels) [PRESENT] — Run test 7.3. Public/private channels with irreversible privacy, unified SMS+chat composer (ref 7.3).

Also build / prove:
- Public/private channels with irreversible privacy
- Unified SMS + chat composer
- Prove two-user messaging and a third user's exclusion

### Division 4.4 — Video meetings
Goal: Meetings work for guests and phones, not only two browsers.

Audit rows:
- 7.4 Video meetings [PRESENT] — Run test 7.4. 150 participants / 5 h caps, PSTN dial-in, waiting room, guest join (ref 7.4).

Also build / prove:
- Prove schedule → join → recording from two browsers
- Guest join, waiting room, participant caps
- Phone dial-in (needs a number and the bridge)

After day 10:
- dial-in: PSTN dial-in: after day 10 unless the bridge exists

### Division 4.5 — Presence, paging & lamps
Goal: People can see who is free and reach a room without dialling.

Audit rows:
- 7.8 Paging / intercom [MISSING] — Multicast or server-mediated paging groups (ref 7.8).
- 3.17 Presence & custom status [PARTIAL] — RESOLVED 14 Sep: the 3 Sep '2,063 online vs 11 registered' compared the availability ENUM default to registrations; 52 never-logged-in users read 'online' in that column because it cannot hold anythi… Custom free-text status with timer; yellow 'in a meeting' from calendar; Auto-DND (ref 3.17).

Also build / prove:
- Paging / intercom groups (multicast or server-mediated)
- Presence feed the desk phones can subscribe to (for BLF in 2.4)
- Custom status with timer; calendar-driven busy

Hand-offs:
- BLF format agreed with 2.4 on day 2

## Section 5. CRM, integrations & API
The product as a citizen of the customer's other tools.

### Division 5.1 — CRM connectors
Goal: A call shows up in the CRM and the CRM shows up on the call.

Audit rows:
- 11.1 CRM & business-app integrations [PRESENT] — Run test 11.1. Native call logging + screen pop per CRM with per-object config (ref 11.1).
- 11.2 Screen pop [PRESENT] — Run test 11.2. Six-step match/filter/sort pop with list fallback (ref 11.2).

Also build / prove:
- Prove HubSpot connect → call logged on the contact
- Native call logging + screen pop per CRM with per-object rules
- Zendesk / Microsoft 365 badged honestly until wired

### Division 5.2 — Public API & webhooks
Goal: A customer can build on the platform safely.

Audit rows:
- 11.3 REST API for customers [PARTIAL] — Public Swagger exposure (security). Rate limiting middleware exists (RateLimit.js). Published OpenAPI, scoped keys with expiry, per-endpoint rate limits (ref 11.3).
- 11.4 Webhooks / event subscriptions [PRESENT] — Run test 11.4. Signed (JWT) payloads, per-subscription secrets, event families, subscription caps (ref 11.4).
- 11.5 Websocket event delivery [PRESENT] — Run test 11.5. Customer websocket subscriptions (ref 11.5).

Also build / prove:
- API keys, scopes, rate limits, docs behind sign-in
- Signed webhook payloads, per-subscription secrets, event families
- Customer websocket subscriptions

Hand-offs:
- Docs-auth overlaps 1.4 — agree who ships it (suggest 1.4)

### Division 5.3 — Contacts & directory sync
Goal: Contacts come in clean and stay clean.

Audit rows:
- 11.7 Directory & contact sync [PARTIAL] — Google sync origin mismatch is an owner fix. Personal vs shared lists with 'share' action (owner decided 6 Sep; not built); LDAP to handsets; idempotent uid upsert (ref 11.7).

Also build / prove:
- Google contact sync origin mismatch (owner's Google console)
- Personal vs shared contacts
- Dedupe on re-upload

### Division 5.4 — Marketplace & automation
Goal: Zapier / Make style automation.

Audit rows:
- 11.8 Marketplace & app publishing [MISSING] — Marketplace + publish-your-app route (ref 11.8).

Also build / prove:
- Zapier app or generic automation hooks over the webhook layer

After day 10:
- 11.8: Marketplace listing: after day 10; ship the hooks

Hand-offs:
- Depends on 5.2

### Division 5.5 — Integration QA
Goal: Every integration path is run end to end before day 10.

Audit rows:

Also build / prove:
- Run every script in modules 7 and 11 on the test page; file defects against the owning division
- Regression on days 8-9 for sections 1-5

Hand-offs:
- Reports to all divisions; no build work

## Section 6. AI & chatbot (AI team; hand-offs only)
Owned by the AI team, due end of this week. Listed so the PBX side knows what to hand over and what to expect back.

### Division 6.1 — AI receptionist as a router target
Goal: A number or a menu key can point at the AI receptionist.

Audit rows:
- 13.4 AI receptionist / AI agents (voice + chat) [AHEAD] — None.

Also build / prove:
- Router AI branch (today the AI answers by its own path; the router has no AI target)

Hand-offs:
- Router work through 2.1

### Division 6.2 — Voicemail-to-text
Goal: Every voicemail carries a transcript.

Audit rows:
- 4.4 Voicemail transcription [PARTIAL] — STALE-CHECK 14 Sep resolved: the 8 Sep row checked asr-manager (inactive, never the route). The journal on 104 holds 19 'transcript=' lines; the two latest (14 Sep 09:36 and 09:57) are the owner's ow… Included transcription in every voicemail (ref 4.4): engine live; default-off for nearly everyone until an admin locks the company rule ON or uses Company > Bu…

Also build / prove:
- Verify the 10 Sep release; badge to Active

Hand-offs:
- Shared with 2.3

### Division 6.3 — AI monitoring & transcription flags
Goal: Coming-soon flags become real or stay honestly off.

Audit rows:

Also build / prove:
- Live transcription, AI monitoring, recap: each either live or badged coming-soon

### Division 6.4 — AI usage meter
Goal: The AI meter stays the one working meter.

Audit rows:

Also build / prove:
- Keep allowance → balance guard → lock behaviour; expose it in usage reports

Hand-offs:
- Billing team

### Division 6.5 — Chatbot → human hand-off
Goal: The chatbot can hand a visitor to a person.

Audit rows:

Also build / prove:
- Hand-off into the queue MVP from 3.5

Hand-offs:
- Depends on 3.5

## Can they all work at the same time?

Yes, with three rules. (1) Shared services have one integrator each: the router (division 2.1), the call manager bundle (1.4 and 3.3 agree order), campaign-api (3.1). Everyone else hands their change to the integrator as a patch script with anchors and a test. (2) Every change ships with its audit row and screen badge updated in the same commit. (3) Nothing is 'done' without its test script passing on production. Tests that need a phone or an account are booked on day 1.

## What will not fit in ten days

Flow builder (2.2), SCIM (9.8), native desktop apps (6.6), executive assistant (3.14), screen capture (8.6), coaching teams (8.10), the full omnichannel queue model (7.9), carrier failover (2.15), API-driven router (2.17), marketplace listing (11.8), and anything needing vendor accounts that are not open yet (zero-touch provisioning, fax line, 10DLC registry timing). They are listed inside the divisions as after-day-10 with a reason.
