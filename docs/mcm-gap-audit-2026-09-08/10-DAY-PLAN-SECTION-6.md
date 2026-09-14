# Section 6. AI & chatbot (AI team; hand-offs only) — 10-day plan (14 Sep 2026)

Owned by the AI team, due end of this week. Listed so the PBX side knows what to hand over and what to expect back.

Five divisions, all running at the same time. Done for every row = its test script on the Cloud PBX Test Scripts page passes on production.

## The ten days

- **Day 1** — Prove. Run every test script for your rows; record pass/fail; agree hand-offs with the divisions named in your list.
- **Days 2–6** — Build. Smallest item first; one patch per change with anchors, backup and a test; daily merge in the shared services (router, call manager, campaign-api).
- **Day 7** — Ship what is ready to production with the zero-call gate; re-run your test scripts on production.
- **Days 8–9** — Regression. Run the whole module's scripts, not only your rows; fix what broke; update the audit row and its badge in the same change.
- **Day 10** — Hand over. Every row you own is WORKING with a passed script, or is on the after-day-10 list with a one-line reason.

## Division 6.1 — AI receptionist as a router target
Goal: A number or a menu key can point at the AI receptionist.

Audit rows:
- 13.4 AI receptionist / AI agents (voice + chat) [AHEAD] — None.

Also build / prove:
- Router AI branch (today the AI answers by its own path; the router has no AI target)

Hand-offs:
- Router work through 2.1

## Division 6.2 — Voicemail-to-text
Goal: Every voicemail carries a transcript.

Audit rows:
- 4.4 Voicemail transcription [PARTIAL] — STALE-CHECK 14 Sep resolved: the 8 Sep row checked asr-manager (inactive, never the route). The journal on 104 holds 19 'transcript=' lines; the two latest (14 Sep 09:36 and 09:57) are the owner's ow… Included transcription in every voicemail (ref 4.4): engine live; default-off for nearly everyone until an admin locks the company rule ON or uses Company > Bu…

Also build / prove:
- Verify the 10 Sep release; badge to Active

Hand-offs:
- Shared with 2.3

## Division 6.3 — AI monitoring & transcription flags
Goal: Coming-soon flags become real or stay honestly off.

Also build / prove:
- Live transcription, AI monitoring, recap: each either live or badged coming-soon

## Division 6.4 — AI usage meter
Goal: The AI meter stays the one working meter.

Also build / prove:
- Keep allowance → balance guard → lock behaviour; expose it in usage reports

Hand-offs:
- Billing team

## Division 6.5 — Chatbot → human hand-off
Goal: The chatbot can hand a visitor to a person.

Also build / prove:
- Hand-off into the queue MVP from 3.5

Hand-offs:
- Depends on 3.5

## Working alongside the other sections

One integrator per shared service: router = division 2.1, call-manager bundle = 1.4 and 3.3 in agreed order, campaign-api = 3.1. Hand changes to the integrator as a patch script with anchors and a test. Every change updates its audit row and screen badge in the same commit. Nothing is done without its test script passing on production; tests that need a phone, a fax line or an account are booked on day 1.
