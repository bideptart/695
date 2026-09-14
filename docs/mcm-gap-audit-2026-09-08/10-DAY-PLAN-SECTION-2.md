# Section 2. Phone system — 10-day plan (14 Sep 2026)

Routing, calling, voicemail, recording and devices: the PBX itself.

Five divisions, all running at the same time. Done for every row = its test script on the Cloud PBX Test Scripts page passes on production.

## The ten days

- **Day 1** — Prove. Run every test script for your rows; record pass/fail; agree hand-offs with the divisions named in your list.
- **Days 2–6** — Build. Smallest item first; one patch per change with anchors, backup and a test; daily merge in the shared services (router, call manager, campaign-api).
- **Day 7** — Ship what is ready to production with the zero-call gate; re-run your test scripts on production.
- **Days 8–9** — Regression. Run the whole module's scripts, not only your rows; fix what broke; update the audit row and its badge in the same change.
- **Day 10** — Hand over. Every row you own is WORKING with a passed script, or is on the after-day-10 list with a one-line reason.

## Division 2.1 — Inbound routing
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

## Division 2.2 — User calling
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

## Division 2.3 — Voicemail & recording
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

## Division 2.4 — Devices & endpoints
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

## Division 2.5 — Call records & switch quality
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

## Working alongside the other sections

One integrator per shared service: router = division 2.1, call-manager bundle = 1.4 and 3.3 in agreed order, campaign-api = 3.1. Hand changes to the integrator as a patch script with anchors and a test. Every change updates its audit row and screen badge in the same commit. Nothing is done without its test script passing on production; tests that need a phone, a fax line or an account are booked on day 1.
