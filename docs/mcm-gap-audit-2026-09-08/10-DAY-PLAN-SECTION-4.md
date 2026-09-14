# Section 4. Messaging: SMS, fax, chat & video — 10-day plan (14 Sep 2026)

Everything that is not a voice call.

Five divisions, all running at the same time. Done for every row = its test script on the Cloud PBX Test Scripts page passes on production.

## The ten days

- **Day 1** — Prove. Run every test script for your rows; record pass/fail; agree hand-offs with the divisions named in your list.
- **Days 2–6** — Build. Smallest item first; one patch per change with anchors, backup and a test; daily merge in the shared services (router, call manager, campaign-api).
- **Day 7** — Ship what is ready to production with the zero-call gate; re-run your test scripts on production.
- **Days 8–9** — Regression. Run the whole module's scripts, not only your rows; fix what broke; update the audit row and its badge in the same change.
- **Day 10** — Hand over. Every row you own is WORKING with a passed script, or is on the after-day-10 list with a one-line reason.

## Division 4.1 — SMS
Goal: Texting is compliant and provable end to end.

Audit rows:
- 7.2 A2P 10DLC registration [PARTIAL] — BUILT 8 Sep (staged, sms-api): SmsOptoutModel + helpers/optout.ts; both inbound webhooks (DIDWW+Telnyx) record STOP/START/HELP; both send paths block opted-out numbers (fail-closed on lookup error);… STOP/HELP keyword handling, per-number registration status column, published fee table (ref 7.2).

Also build / prove:
- Release STOP / HELP handling (built in sms-api, needs the build + reload)
- Prove one inbound and one outbound SMS end to end with a delivery receipt
- Usage line for messages (the wallet deducts without a ledger row)

Hand-offs:
- 10DLC status comes from the registry — hours to days, start day 1

## Division 4.2 — Fax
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

## Division 4.3 — Team chat
Goal: Channels behave like a modern team messenger.

Audit rows:
- 7.3 Team messaging (chat / channels) [PRESENT] — Run test 7.3. Public/private channels with irreversible privacy, unified SMS+chat composer (ref 7.3).

Also build / prove:
- Public/private channels with irreversible privacy
- Unified SMS + chat composer
- Prove two-user messaging and a third user's exclusion

## Division 4.4 — Video meetings
Goal: Meetings work for guests and phones, not only two browsers.

Audit rows:
- 7.4 Video meetings [PRESENT] — Run test 7.4. 150 participants / 5 h caps, PSTN dial-in, waiting room, guest join (ref 7.4).

Also build / prove:
- Prove schedule → join → recording from two browsers
- Guest join, waiting room, participant caps
- Phone dial-in (needs a number and the bridge)

After day 10:
- dial-in: PSTN dial-in: after day 10 unless the bridge exists

## Division 4.5 — Presence, paging & lamps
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

## Working alongside the other sections

One integrator per shared service: router = division 2.1, call-manager bundle = 1.4 and 3.3 in agreed order, campaign-api = 3.1. Hand changes to the integrator as a patch script with anchors and a test. Every change updates its audit row and screen badge in the same commit. Nothing is done without its test script passing on production; tests that need a phone, a fax line or an account are booked on day 1.
