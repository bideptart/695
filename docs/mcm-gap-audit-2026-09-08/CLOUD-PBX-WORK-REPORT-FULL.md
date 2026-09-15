# Cloud PBX work report — 14 Sep 2026

Every audited feature, including carrier, regulatory, billing and integration rows.

Grouped by what has to happen next. Test ids refer to the Cloud PBX Test Scripts page.

## A. Working at industry standard (6)
No task. Keep it covered by the test script when things change.

| Id | Feature | Area | Priority | Task | Where to work |
|---|---|---|---|---|---|
| 13.3 | Outbound dialer with TCPA controls | MCM-only | P2 | None. | campaign-api loadAgents (join check). |
| 13.4 | AI receptionist / AI agents (voice + chat) | MCM-only | P2 | None. | Router AI branch. |
| 13.5 | Honest status badges on settings | MCM-only | P2 | None. |  |
| 3.10 | Call waiting | User calling | P3 | None. |  |
| 13.1 | Regulatory identity & address verification | MCM-only | P3 | None. |  |
| 13.2 | Seven queue ring strategies + 11 timeout destinations + per-queue timezone | MCM-only | P3 | None. |  |

## B. Working, but short of industry standard (28)
It works today; the task is the gap listed, so it matches what customers expect from the market leaders.

| Id | Feature | Area | Priority | Task | Where to work |
|---|---|---|---|---|---|
| 2.1 | Auto attendant / IVR menu | Inbound routing | P2 | Key actions missing: outside number, recorded message that returns to menu, operator, AI agent as a real router target; dial-by-name; menus only match 4-digit extensions. | Router (ivr.conf template + AI branch). |
| 2.4 | Business hours routing | Inbound routing | P2 | Split hours (several open periods per day, e.g. a lunch break) LIVE on the production router since 10 Sep (patch_split_hours; `periods` list per weekday, single start/end days unchanged; verified on production 14 Sep). EDITOR BUILT 14 Sep: the shared business… | Router + hours editor. |
| 2.5 | Holiday hours routing | Inbound routing | P2 | REDUCED-HOURS HOLIDAYS BUILT 14 Sep: Company › Holidays gets 'Open with reduced hours' + Opens/Closes on a holiday (stored as open_from/open_until on the entry; Holiday apply carries them onto lines; the line save keeps them); the locations table's 'Right now… | Hours editor; no switch work. |
| 2.9 | Departments / ring groups | Inbound routing | P2 | Group voicemail (none); real round-robin / longest-idle (see Ring strategies); 25-seat/500-seat tiering is not a concept here. | Router (group mailbox). |
| 3.4 | Warm (attended) transfer | User calling | P2 | Recording continuity across the transfer (per leg today, same as ref). |  |
| 3.7 | Call park & pickup | User calling | P2 | Park timeout ring-back, desk-phone BLF for park (ref 3.7). |  |
| 4.8 | Automatic / always-on recording | Voicemail & recording | P2 | Per-user automatic recording as an add-on; exception list; agent pause with company-level sync (ref 4.8). | Router (person-level read). |
| 6.1 | Desk phone provisioning | Devices & endpoints | P2 | Zero-touch via vendor RPS/ZTP; activation-code claim; firmware floor and push; generic SIP device type (ref 6.1/6.2). | Vendor accounts (RPS) — blocked on accounts, not code. |
| 6.5 | Room / common-area phones | Devices & endpoints | P2 | Room licence, own hours/greeting/voicemail, main-line operator role (ref 6.5). | Router branch live. |
| 8.1 | Agent login / duty status | Queue & contact centre | P2 | Auto-off-duty on a missed call (we have max_no_answer instead), global availability + per-queue Active split (ref 8.1). |  |
| 8.5 | Monitor / whisper / barge / takeover | Queue & contact centre | P2 | Per-action permissions; typed participant_type in the log (ref 8.5). | backend-patches/esl-manager + socket-api patch_monitor_and_live_snapshot.py; tests/monito… |
| 9.11 | Dial-plan / international-dialling controls (class of service) | Admin & structure | P2 | Per-site pattern classification (national / toll-free / international / premium) (ref 9.11). | Nothing owed. Decided 14 Sep with the owner: the Calling row stays OFF the menu (customer… |
| 1.2 | DID assignment (direct number per user) | Numbers & identity | P3 | SWAP + CAP BUILT 14 Sep: Numbers › In use row action 'Swap Number' (assigns the spare number first, then takes the old one off the person; old number goes to Unused, not released); server refuses the 31st number per person (assignDid counts first, nothing cha… |  |
| 1.3 | Additional / secondary numbers on a line | Numbers & identity | P3 | Per-line cap (30), labels that survive re-forwarding, list-by-owner. |  |
| 1.8 | Caller ID number (outbound CID) | Numbers & identity | P3 | No office number to offer (no main line). *67/*82 per-call block: not built. Incoming-caller-ID display choice: not built. |  |
| 2.6 | Time-based precedence (open / closed / holiday / emergency) | Inbound routing | P3 | Emergency override group (one switch diverts every flow) — ref 2.6; Genesys EmergencyGroup. | Router + a company 'emergency mode' switch. |
| 3.1 | Extension dialing | User calling | P3 | Company-wide length setting; dial-by-extension from a menu for 5-digit tenants (ref 3.1). |  |
| 3.2 | Hold / resume | User calling | P3 | Hold music from a main line (no main line) — queue/company hold music exists. |  |
| 3.3 | Blind transfer | User calling | P3 | Transfer to external number scope control on the switch (app-only today). |  |
| 3.11 | Do Not Disturb | User calling | P3 | DND timer, Auto-DND from calendar/working hours, remote PIN toggle (ref 3.11). DND on a desk phone and in the portal are separate (desk-phone audit). |  |
| 4.1 | Personal voicemail | Voicemail & recording | P3 | Voicemail PIN (coming-soon badge), email notification rules, per-message forward/flag/star (ref 4.1). | notification-api (patch existed 3 Sep). |
| 4.3 | Visual voicemail | Voicemail & recording | P3 | Transcript beside the audio (see next row); mobile view (Voicemail Management not on mobile). |  |
| 4.6 | Greetings (per user / line / menu) | Voicemail & recording | P3 | TTS for greetings (Deepgram commented out); reusable prompt library. |  |
| 4.7 | Manual / on-demand recording | Voicemail & recording | P3 | Download-all for transferred calls; pause/resume. |  |
| 6.6 | Desktop app / softphone | Devices & endpoints | P3 | Native Mac/Windows apps, 30-day session policy, remote device logout (ref 6.6). | coturn config (tcp/tls listeners) — config only. |
| 6.8 | Browser / WebRTC calling & CTI | Devices & endpoints | P3 | Domain-allowlisted browser extension for arbitrary CRMs (ref 6.8). |  |
| 8.8 | Call disposition codes | Queue & contact centre | P3 | Two-level disposition:sub-disposition; enforce-before-release (ref 8.8). |  |
| 12.2 | Licence management | Billing & cost | P3 | Pay-for-unassigned rule wording, transfer licence between people (ref 12.2). |  |

## C. Built, needs proving (31)
The code is there; nobody has run it end to end. Task: run the test script named, record the result, fix what fails.

| Id | Feature | Area | Priority | Task | Where to work |
|---|---|---|---|---|---|
| 1.1 | Company main number (Main Line) | Numbers & identity | P1 | Run test 1.1. A main line as a routing object (operators, own hours/greeting, hold queue, fallback) — ref rows 1.1, 2.16 (2.16 on hold). | Next site build (blocked by another session's tsc error today). |
| 1.14 | Number labels | Numbers & identity | P1 | Run test 1.14.  |  |
| 9.3 | Admin types & scope | Admin & structure | P1 | Run test 9.3. Regional admin over N sites; supervisor as promoted agent; IdP-admin inheritance rules (ref 9.3). | Nothing owed for the defect. Remaining vs reference: regional admin over N sites; supervi… |
| 7.4 | Video meetings | Messaging & collab | P2 | Run test 7.4. 150 participants / 5 h caps, PSTN dial-in, waiting room, guest join (ref 7.4). | Join one meeting from two browsers. |
| 8.7 | Skills-based routing | Queue & contact centre | P2 | Run test 8.7. Named skills with proficiency (1–5 stars: built); per-interaction evaluation (ref 8.7): only the menu-key skill exists, no general per-call evaluation. | Run test 8.7 and move to WORKING; per-interaction evaluation only if wanted. |
| 9.5 | Per-user feature permissions | Admin & structure | P2 | Run test 9.5. Filter users by permission; proxy login (ref 9.5). | Nothing owed for the defect. Remaining vs reference only: filter users by permission; pro… |
| 9.6 | Templates & global group settings | Admin & structure | P2 | Run test 9.6. Picking a role applies its template; per-site / per-person policy scopes with inwards precedence (ref 9.6; roles-templates doc). | settings/phone only (greetings done 10 Sep) — roles-templates doc §A. |
| 2.3 | IVR forwarding to an external number | Inbound routing | P3 | Run test 2.3.  |  |
| 2.7 | Geographic / location routing | Inbound routing | P3 | Run test 2.7. A company-level default centre (ref 2.7). |  |
| 2.11 | Last-agent routing | Inbound routing | P3 | Run test 2.11. Reportability of the decision (ref 2.11). | Switch it on for one queue + repeat caller (test script in PRESENT-TO-WORKING-TESTS.md). |
| 2.12 | Queue priority across queues | Inbound routing | P3 | Run test 2.12. Ordered queue list / per-interaction priority (ref 2.12): queue-level priority built; per-interaction (per-caller) priority and VIP: gap. | Run test 2.12 (two queues, one Urgent, one free agent) and move to WORKING. |
| 2.14 | Overflow (queue limits) & fallback options | Inbound routing | P3 | Run test 2.14. Overflow WHILE waiting on a threshold (conditional group routing); transfer-fallback voicemail auto-assign (ref 2.14). | queue-agent-service. |
| 3.9 | Three-way / conference | User calling | P3 | Run test 3.9. Participant limit, per-participant controls. | Needs two people. |
| 3.12 | Call forwarding & simultaneous ring | User calling | P3 | Run test 3.12. Verified outside forwarding numbers (up to 5) ringing in parallel with press-1 guard (ref 3.12). | Built and live in person_endpoints.py; verification by call owed. |
| 3.13 | Find-me / follow-me / sequential ring | User calling | P3 | Run test 3.13. Sequential device ring; one next-hop after no-answer exists (ref 3.13). | Live in person_endpoints.py. |
| 3.15 | Call blocking | User calling | P3 | Run test 3.15.  |  |
| 6.2 | BYOD vs vendor-supplied handsets | Devices & endpoints | P3 | Run test 6.2. Purchase-from-us path and a per-device flag (ref 6.2). | BYOD FLAG BUILT 14 Sep: sip_devices.supplied_by ('customer' = they brought it, default; '… |
| 7.3 | Team messaging (chat / channels) | Messaging & collab | P3 | Run test 7.3. Public/private channels with irreversible privacy, unified SMS+chat composer (ref 7.3). |  |
| 7.5 | Fax / eFax | Messaging & collab | P3 | Run test 7.5. Local page allowance, per-page overage, fax line licence (ref 7.5). | Send one fax. |
| 8.6 | Agent screen capture | Queue & contact centre | P3 | Run test 8.6. Screen recording alongside call recording (ref 8.6) — built. No retention rule of its own (owner excluded retention). | Nothing to build. Run test 8.6 (a browser + one queue call) to move to WORKING. |
| 8.10 | Coaching teams | Queue & contact centre | P3 | Run test 8.10. A third team type for training with its own recording/retention (ref 8.10): team type + recording built; retention: none (owner excluded). | Nothing to build. Run test 8.10 (trainee call recorded, coach listens) to move to WORKING. |
| 9.1 | Company / site hierarchy (multi-site) | Admin & structure | P3 | Run test 9.1. Per-site billing, office maximums, transfer a person between sites (Pro+ in ref) — 'Move someone to another site: gap' (people sheet). | default-api. |
| 9.2 | Centralized site management | Admin & structure | P3 | Run test 9.2. Per-location opening hours (today 'Right now' applies the COMPANY hours and holidays on the location's clock, and the card says so); inline toggles per site (r… | Site record hours + router business_hours_state per site. |
| 10.3 | Historical & standard reports | Analytics & reporting | P3 | Run test 10.3. Six standard CSV exports with published field definitions; text logs (ref 10.3). |  |
| 10.8 | Alerts | Analytics & reporting | P3 | Run test 10.8. SL / duty / queue-size / wait alerts by email, SMS, Slack (ref 10.8). | queue-agent-service threshold + notification-api. STALE-CHECK 14 Sep: a Company > Alerts… |
| 10.9 | Scheduled reports | Analytics & reporting | P3 | Run test 10.9. Webhook delivery (ref 10.9). | default-api release (other session). |
| 10.11 | Metric-definition governance | Analytics & reporting | P3 | Run test 10.11. Published KPI dictionary + change log (ref 10.11). | Docs + one definitions module. |
| 11.1 | CRM & business-app integrations | Integrations & API | P3 | Run test 11.1. Native call logging + screen pop per CRM with per-object config (ref 11.1). | Test one CRM round-trip. |
| 11.2 | Screen pop | Integrations & API | P3 | Run test 11.2. Six-step match/filter/sort pop with list fallback (ref 11.2). |  |
| 11.4 | Webhooks / event subscriptions | Integrations & API | P3 | Run test 11.4. Signed (JWT) payloads, per-subscription secrets, event families, subscription caps (ref 11.4). | Fire one event to a request bin. |
| 11.5 | Websocket event delivery | Integrations & API | P3 | Run test 11.5. Customer websocket subscriptions (ref 11.5). |  |

## D. Partial: needs fixing (35)
Part works, part does not. Task: close the listed gap or defect, then run the test script.

| Id | Feature | Area | Priority | Task | Where to work |
|---|---|---|---|---|---|
| 1.11 | Number assignment target (user / dept / queue / room / main line) | Numbers & identity | P1 | ROOM PHONES FIXED (router read 14 Sep): the inbound EXTENSION branch bridges a room extension to the room handset's desk legs (room_phone_by_extension at the bridge), and an internal call to a room w… OWNER COLUMNS BUILT 14 Sep: did_numbers.owner_type (person/group/queue/menu/ai/outside/voicemail/none) + owner_uuid, derived from the routing blob and the assi… | default-api (owner_type migration, F2); router AI branch. |
| 2.8 | Call queues / hold queue | Inbound routing | P1 | TWO QUEUE ENGINES for one job (mod_callcenter loaded with empty config; real engine is queue-agent-service) — parked by owner (tracker F1). Members-tab copy trap RESOLVED by 14 Sep: the tab now says… UPDATE 10 Sep: wait-time announcement and the service-level target SHIPPED 9 Sep (ledger N-29); in-queue callback is BUILT and dispatch is ON on 104 since 11 S… | campaign-api + lua + queue-agent-service (callback sweep = queue-agent-service sweep_call… |
| 7.2 | A2P 10DLC registration | Messaging & collab | P1 | BUILT 8 Sep (staged, sms-api): SmsOptoutModel + helpers/optout.ts; both inbound webhooks (DIDWW+Telnyx) record STOP/START/HELP; both send paths block opted-out numbers (fail-closed on lookup error);… STOP/HELP keyword handling, per-number registration status column, published fee table (ref 7.2). | sms-api built; needs deploy (webpack build) + a live STOP/send test. |
| 9.4 | Role-based access control | Admin & structure | P1 | P4 FIXED (verified on production 14 Sep): helpers/roleGuard.js is in the running build and UserController.updateUser calls decidePersonEdit + decideRoleChange (2 call sites) — an unresolvable caller… Permission per operation across the API; per-division grants (ref 9.4). | default-api source (guard + role_uuid compare), then widen PermissionGuard past 6 routers. |
| 1.7 | International numbers | Numbers & identity | P2 | PRICE FIXED 14 Sep (lib/number-price.ts, 4/4 unit: unknown price is said, never $0). SOURCE ABSORBED 14 Sep (mcm-repos/default-api a2d5252): every DID patch AND the whole DIDWW v3 migration that live… High-cost destination gating is a router rule (see 9.11). | default-api (source must absorb the dist patches). |
| 1.12 | Reserved / unassigned number pool | Numbers & identity | P2 | 14 Sep: ROOT CAUSE of 'release does not release at the carrier' (N1 / ledger D-4): DidwwControllerOwn.releaseNumber() POSTs the old wholesale `release` path against the v3 base URL -> 404 -> throws;… Reassign from the pool, cooling-off period, forwarding for a departed person's number (ref 1.12; routing-parity A 'Reserved-number forwarding: missing'). | INSTALLED 14 Sep: renewal patch 12:56 (CronController.js.bak-renewal-20260914-125602), v3… |
| 2.10 | Ring strategies | Inbound routing | P2 | A strategy the customer can pick and that does not do what it says (least talk time). Screen text now says so (performance research). Skills-based; queue simultaneous ring for contact-centre objects (ref 2.10). | Hangup hook writes talk_time (upload_recording.lua fires at the right moment); department… |
| 2.13 | Ring duration & missed-call routing | Inbound routing | P2 | Stale finding alert: company-build-list (1 Sep) said ring time was hardcoded 30/60/30 and badged 'active' wrongly — the router now reads it. 14 Sep re-check: the My Phone page carries no per-setting… After-ring to OUTSIDE NUMBER, QUEUE and MENU DEPLOYED 10 Sep (patch_after_ring_targets.py, live + toll-fraud-guarded). Queue leg time DEPLOYED 10 Sep too (patc… | Nothing owed on the router. Run test 2.13: ring a person, let it time out to an outside n… |
| 3.5 | Transfer to voicemail / personal hold queue | User calling | P2 | Star-code reuses the answer+greeting+save-voicemail.lua path. Direct-to-voicemail transfer (built); per-user claimable hold queue (still missing) (ref 3.5). | Router + console button done; hold queue separate. |
| 3.6 | External / outside transfers | User calling | P2 | Now enforced on the switch (was Active-but-app-only). International sub-switch (transfers.allow_international) not yet read. Server/switch enforcement; international sub-switch (ref 3.6). | Router reads the company switch; verify with a desk-phone transfer. |
| 4.4 | Voicemail transcription | Voicemail & recording | P2 | STALE-CHECK 14 Sep resolved: the 8 Sep row checked asr-manager (inactive, never the route). The journal on 104 holds 19 'transcript=' lines; the two latest (14 Sep 09:36 and 09:57) are the owner's ow… Included transcription in every voicemail (ref 4.4): engine live; default-off for nearly everyone until an admin locks the company rule ON or uses Company > Bu… | FIX INSTALLED 14 Sep 14:40 (VoicemailProcess 97d9d603, backup .bak-vm-lock-20260914-14403… |
| 6.10 | Device administration & credentials | Devices & endpoints | P2 | Calls to handsets are unencrypted (TCP signalling, RTP in the clear) - a config decision with a known trap (SRTP-optional 488s). 14 Sep: 'switch resync did not act' resolved - there was no resync pat… Reboot from portal, firmware control, alerts, per-site update windows (ref 6.10). | Backend INSTALLED 14 Sep 14:02 (by the parallel session from the staged patch; POST /api/… |
| 7.9 | Digital channels (web chat, email, social) | Messaging & collab | P2 | Structural: queue model is telephony-only. One queue for voice + chat + email with per-channel capacity and SLAs (ref 7.9; omnichannel brief). | campaign-api queue model (channels[]) + agent capacity — staged plan exists. |
| 8.9 | Live supervision (inbox, agents, live dashboard) | Queue & contact centre | P2 | Root cause was a never-written collection, not two engines. Refresh cadence, service level %, drill-through, live metrics API (ref 8.9). | esl-manager + socket-api patches (Lane B). |
| 9.7 | Bulk provisioning & bulk user actions | Admin & structure | P2 | P10 FIXED and in the running build (verified 14 Sep: helpers/removalRouting.js present, 4 references in dist UserController.js): removing a person strips only that extension from numbers' routing and… Bulk delete / bulk admin access and the 72 h Removed-tab restore: BUILT (notes). Remaining vs reference: reserved numbers tab (ref 9.7; people sheet). | Nothing owed for the defect. Run test 9.7: remove a person who owns a number and is a col… |
| 9.9 | SSO / SAML, MFA & sign-in security | Admin & structure | P2 | A fixed shared master OTP code remains a live second-factor bypass from 17 addresses (policy, not code). Session timeout 30 days-class: not determined here. SAML with named IdPs, non-phishable MFA, session policy (ref 9.9). | SAML: default-api passport-saml; MFA: extend existing OTP. |
| 9.10 | Audit log (admin changes) | Admin & structure | P2 | READER BUILT 14 Sep: Company Rules › Change log (src/pages/admin-settings/company/company-change-log.tsx, admin-only) lists every company_settings_history row for every section as one line per change… CSV/API audit of config changes and recording access (ref 9.10). | SCREEN DEPLOYED 14 Sep 12:36 (Company > Change log, bundle index-BDsc6e_F; reads company_… |
| 10.1 | Call logs / CDR | Analytics & reporting | P2 | 14 Sep re-check of the live ingest (9b9d85a9): the <ext>_web caller and the browser-originated direction are ALREADY normalised in cdr-ingest.py. Still stored raw: the carrier routing prefix on outbo… target_kind / target_id / entry_point / availability flag; per-target daily stats; 24-hour blind spot documented (ref 10.1). | Nothing owed on the numbers. Remaining: internal (Local) calls in totals; the 9 session-t… |
| 10.2 | Real-time dashboards | Analytics & reporting | P2 | Agent status widget, service level %, drill-through, published refresh (ref 10.2). | socket-api / esl-manager live_calls feed. |
| 10.4 | Queue analytics & KPI definitions | Analytics & reporting | P2 | Two structural defects: the type filter, and a live number pointing at a non-existent queue (delete does not repoint). No KPI glossary. 14 Sep: filter RE-CHECKED on the live bundle (d344ab96) — still… ASA/AHT/SL/abandon definitions, short-abandon threshold, per-media SLA (ref 10.4). | INSTALLED 14 Sep (marker present in the live bundle f010300d; list() no longer filters ty… |
| 11.3 | REST API for customers | Integrations & API | P2 | Public Swagger exposure (security). Rate limiting middleware exists (RateLimit.js). Published OpenAPI, scoped keys with expiry, per-endpoint rate limits (ref 11.3). | default-api. |
| 12.4 | International calling & bundles | Billing & cost | P2 | 8,000-minute bundle, published overage table (ref 12.4). | Same as 12.3. |
| 12.6 | Messaging charges (SMS/MMS, A2P fees) | Billing & cost | P2 | Usage on the invoice/statement: BUILD. Segment billing, per-licence rate, A2P fee pass-through on invoice (ref 12.6). | default-api ledger write + counters. |
| 12.12 | Billing visibility & change tracking | Billing & cost | P2 | Two states only — works, or everyone locked out (no-dunning memory). PDF invoices, billing changelog, dunning + on-hold grace (ref 12.12). | default-api renewPlanCron/planInactive + a doc service. |
| 3.17 | Presence & custom status | User calling | P3 | RESOLVED 14 Sep: the 3 Sep '2,063 online vs 11 registered' compared the availability ENUM default to registrations; 52 never-logged-in users read 'online' in that column because it cannot hold anythi… Custom free-text status with timer; yellow 'in a meeting' from calendar; Auto-DND (ref 3.17). | Nothing owed on truthfulness. Remaining are builds vs reference: custom free-text status… |
| 4.5 | Voicemail management (assign / resolve) | Voicemail & recording | P3 | Stored separate from call_history on purpose (that table has no migration path and is CDR-written). Resolution reports and an unresolve audit trail (ref 4.5) — the current row is state, not history. | Backend on production; panel shipped with the 14 Sep site build. Next: resolution reports… |
| 4.9 | Recording consent greeting / two-party consent | Voicemail & recording | P3 | 14 Sep: the reference's model copied exactly (Dialpad 'Two-Party Consent Greeting': All calls vs All except One-Party Consent, inbound only, decided by the caller's US area code against its published… Area-code-driven two-party-consent skip; verified-greeting badge; transcribe-only wording (ref 4.9). | INSTALLED 14 Sep 14:44 (router 5e95d8ec -> 33bb44cf, backup .bak-consent-notice-20260914-… |
| 6.9 | ATA / analogue adapters | Devices & endpoints | P3 | Tested ATA recipes, fax over ATA (ref 6.9). | Test + fax path. |
| 8.2 | Custom off-duty statuses (reason codes) | Queue & contact centre | P3 | Office-level reason list with a time-in-status leaderboard (ref 8.2). | campaign-api + UI. |
| 8.3 | Wrap-up / after-call work | Queue & contact centre | P3 | Screen badge coming-soon can move to Active once the wiring lands. DEPLOYED 10 Sep (patch_wrapup_modes.py): OPTIONAL / MANDATORY / MANDATORY_TIMEOUT / MANDATORY_FORCED_TIMEOUT / AGENT_REQUESTED honoured by the engine; unset =… | Engine done; campaign-api + console wiring remain. |
| 10.5 | User & department performance | Analytics & reporting | P3 | 14 Sep: queue save no longer wipes talk_time/calls_answered (2.10 fix applied); Performance > Agents shows Occupancy ≈ (on calls / on duty, today) per person; adherence withheld until schedules exist… Per-user daily stats, time-in-status leaderboard, adherence/occupancy (ref 10.5). | Hangup hook → agent record. |
| 10.7 | Call-path trace | Analytics & reporting | P3 | 14 Sep measured: direction is fixed (ingest rules, see 10.1); the missing piece is the TARGET. Since 1 Sep across all tenants: 156 inbound rows with forward_type NULL, 2270 outbound NULL (ordinary di… One id for the whole interaction; entry_point/master ids; which device answered (ref 10.7). | INSTALLED 14 Sep 14:39 (cdr-ingest.py c64959c6, backup .bak-route-headers-20260914-143909… |
| 10.10 | Data export & reporting API | Analytics & reporting | P3 | API DOCS GATE LIVE on 104 (verified 14 Sep): nginx maps /api-docs through 00-apidocs-allow.conf (CF-Connecting-IP allowlist, same addresses as the master-OTP list) and returns 404 to everyone else; p… Stats API with report_type, cursor pagination, rate limits, published OpenAPI (ref 10.10). | default-api. |
| 11.7 | Directory & contact sync | Integrations & API | P3 | Google sync origin mismatch is an owner fix. Personal vs shared lists with 'share' action (owner decided 6 Sep; not built); LDAP to handsets; idempotent uid upsert (ref 11.7). | contact-api visibility field + owner uuid. |
| 12.7 | Fax charges | Billing & cost | P3 | Page allowance and per-page overage (ref 12.7). | Same. |

## E. Missing or broken: needs building (26)
Not built, or built wrong. Task: build it as described, with a test.

| Id | Feature | Area | Priority | Task | Where to work |
|---|---|---|---|---|---|
| 12.3 | Domestic calling — bundled vs metered | Billing & cost | P1 | Per-licence rating, included minutes, balance guard before dial (ref 12.3). The AI product already has the right pattern (allowance → balance guard → locked charge). | cdr-ingest (rate lookup) + router (balance guard, copy AIController's). |
| 12.9 | Credits, wallet & auto-recharge | Billing & cost | P1 | Company-scoped wallet, draw-down order, $5 default trigger (ref 12.9). | default-api cron: company scope + idempotency key + NODE_APP_INSTANCE on non-primary boxe… |
| 2.15 | Failover on platform outage | Inbound routing | P2 | Failover-to-PSTN per line + test (ref 2.15). | Carrier-side failover route + a settings screen. |
| 4.2 | Shared / group voicemail | Voicemail & recording | P2 | Team mailbox with shared read state; desk-phone group-VM line key (ref 4.2). | Router + a mailbox owner concept. |
| 6.3 | Line keys, BLF & sidecars | Devices & endpoints | P2 | Speed dial, BLF, group lines, park keys, EA keys, expansion modules (ref 6.3). | Provisioning templates (per-vendor key syntax). |
| 6.7 | Mobile apps | Devices & endpoints | P2 | Native apps with data/carrier calling modes, E911 hand-off (ref 6.7). | Mobile app release (send captchaToken) + router device leg. |
| 7.7 | Busy lamp field | Messaging & collab | P2 | BLF keys (ref 7.7). | Provisioning templates. |
| 11.6 | Call-control API | Integrations & API | P2 | Initiate / transfer / add-participant / hang-up with per-user rate limits (ref 11.6). | esl-manager app.ts — one line + set the token. |
| 1.6 | Toll-free numbers | Numbers & identity | P3 | Toll-free billing per minute, credit dependency, shared-line-only rule (ref 1.6). |  |
| 1.10 | Branded calling | Numbers & identity | P3 | Partner referral (ref 1.10) — not a build item. | Partner contract, no code. |
| 1.15 | Relay / shadow numbers (mobile carrier-mode) | Numbers & identity | P3 | Not applicable until a mobile calling mode exists. | Mobile app work. |
| 2.2 | Workflows (scripted / advanced IVR) | Inbound routing | P3 | Flow builder: menu/collect/play/branch/external API/transfer; versioning; TTS; ASR (ref 2.2). IVR sheet counts 14 gaps. | New service or Architect-style builder; versioning first. |
| 2.17 | API-driven call router | Inbound routing | P3 | Router object that asks a customer endpoint where to send each call (ref 2.17). | Router + default-api. |
| 3.8 | Call flip / switch between devices | User calling | P3 | Pull an active call to another device (ref 3.8). | esl-manager + console. |
| 3.14 | Executive assistant / delegation | User calling | P3 | Pairing, answer-on-behalf, EA caller ID (ref 3.14). | Router + people screen. |
| 4.11 | Recording backup / export | Voicemail & recording | P3 | Push to customer-owned bucket, 2-year backfill (ref 4.11). | media-api. |
| 6.4 | Guest login / hot-desking | Devices & endpoints | P3 | PIN login on the handset with 24 h auto-logout (ref 6.4). | Provisioning + directory. |
| 7.6 | Shared line appearance | Messaging & collab | P3 | Group line keys (ref 7.6). | Provisioning + line model. |
| 7.8 | Paging / intercom | Messaging & collab | P3 | Multicast or server-mediated paging groups (ref 7.8). | Router + templates. |
| 9.8 | SCIM user lifecycle | Admin & structure | P3 | IdP-driven create/update/deactivate (ref 9.8). | default-api SCIM endpoints. |
| 9.12 | Account / authorization codes | Admin & structure | P3 | Chargeback / forced auth codes (ref 9.12). |  |
| 10.6 | QoS / MOS monitoring | Analytics & reporting | P3 | MOS bands, 1–5 rating, latency/jitter/loss explanations (ref 10.6). | Install: bash /root/patches-staged/qos-loss-fix/install.sh then python3 /root/patches-sta… |
| 11.8 | Marketplace & app publishing | Integrations & API | P3 | Marketplace + publish-your-app route (ref 11.8). |  |
| 12.5 | Toll-free inbound charges | Billing & cost | P3 | Per-whole-minute inbound billing, credit dependency (ref 12.5). |  |
| 12.8 | Add-on licences | Billing & cost | P3 | Purchasable add-ons with prices (ref 12.8). | planRoute customize-plan exists. |
| 12.11 | BYOC / bring your own carrier | Billing & cost | P3 | Customer trunks per site (Genesys) — ref 12.11. | Kamailio per-tenant trunk routing. |

## F. Parked (owner's decision) (17)
On hold or excluded for now. No task until the owner reopens it.

| Id | Feature | Area | Priority | Task | Where to work |
|---|---|---|---|---|---|
| 2.16 | Main-line fallback / no-operator routing | Inbound routing | P1 | Follows from the missing main-line object. | After 1.1. |
| 8.4 | In-queue callback | Queue & contact centre | P1 | STALE-FINDING CORRECTION (verified live 10 Sep): the callback IS BUILT — queue_agent_service.py has the Mongo queue_callbacks ledger, a 3-second scheduler thre… | campaign-api scheduler + lua. |
| 12.10 | Taxes & regulatory fees | Billing & cost | P1 | Signup's calculatePlanTax masks errors as 'bad request' (signup memo). | Fee-line shape now; tax engine later. |
| 1.4 | Number porting — in | Numbers & identity | P2 | Content gap as much as product: reference publishes ~50 country guides. | default-api + DIDWW porting API (carrier work). |
| 1.5 | Number porting — out | Numbers & identity | P2 | Release never tells the carrier → we keep paying for released numbers (tracker N1 OPEN). | default-api DidController (wholesale path exists in DidwwHelper). |
| 3.16 | Spam filtering | User calling | P2 | Two problems hide in 'spam': inbound screening (B) and our own numbers being labelled spam (A) — we have nothing for A either. | Router (Kamailio can pass STIR/SHAKEN verstat) + a reputation lookup for A. |
| 5.2 | Personal working locations (nomadic E911) | Emergency calling | P2 | Parked. | After 5.1. |
| 5.4 | Emergency address per device (room / desk phones) | Emergency calling | P2 | Room phones cannot even be dialled today (see 1.11). | After 5.1. |
| 5.5 | Emergency call alerts & change-of-address notifications | Emergency calling | P2 | Kari's Law requires on-site notification. | Router hook + notification-api (small). |
| 1.9 | Caller ID name (CNAM) | Numbers & identity | P3 | Parked. | default-api + carrier CNAM API (DIDWW/Telnyx). |
| 1.13 | Vanity numbers | Numbers & identity | P3 | Honest limit stated in the box copy. | Frontend done; deeper search needs a carrier capability. |
| 4.10 | Recording storage, access window & retention | Voicemail & recording | P3 | EXCLUDED BY OWNER 10 Sep 2026 — parked by owner for now. Previous status: PARTIAL, previous priority: 1. X3 FIXED: the open-recording hole is closed (probed to… | default-api mediaRoute.ts (allow-list) — hours of work. |
| 5.1 | E911 registration (office / company address) | Emergency calling | P3 | EXCLUDED BY OWNER 10 Sep 2026 — emergency calling parked by owner. Previous status: STORED-ONLY, previous priority: 1. REGULATORY EXPOSURE (Kari's Law, RAY BAU… | Router + carrier (DIDWW/46 Labs emergency address API) + per-site model. |
| 5.3 | Dynamic E911 (auto location) | Emergency calling | P3 | Parked. | After 5.1/5.2. |
| 5.6 | E911 testing (933 readback) | Emergency calling | P3 | Parked. | Carrier feature once addresses are registered. |
| 7.1 | SMS / MMS business texting | Messaging & collab | P3 | EXCLUDED BY OWNER 10 Sep 2026 — will be proven separately, not in this build. Previous status: NOT DETERMINED, previous priority: 1. 3 Sep: '0 messages ever lo… | Needs one real send + one inbound. |
| 12.1 | Plan tiers & per-seat price | Billing & cost | P3 | EXCLUDED BY OWNER 10 Sep 2026 — pricing is handled by the super-admin portal (admin-unified.mycountrymobile.com), not this PBX build. Previous status: BROKEN,… | Delete the hardcoded catalogue; read /plan/list. |
