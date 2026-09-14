# Section 3. Contact centre & campaigns — 10-day plan (14 Sep 2026)

Queues, agents, supervisors and the outbound dialer.

Five divisions, all running at the same time. Done for every row = its test script on the Cloud PBX Test Scripts page passes on production.

## The ten days

- **Day 1** — Prove. Run every test script for your rows; record pass/fail; agree hand-offs with the divisions named in your list.
- **Days 2–6** — Build. Smallest item first; one patch per change with anchors, backup and a test; daily merge in the shared services (router, call manager, campaign-api).
- **Day 7** — Ship what is ready to production with the zero-call gate; re-run your test scripts on production.
- **Days 8–9** — Regression. Run the whole module's scripts, not only your rows; fix what broke; update the audit row and its badge in the same change.
- **Day 10** — Hand over. Every row you own is WORKING with a passed script, or is on the after-day-10 list with a one-line reason.

## Division 3.1 — Queue routing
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

## Division 3.2 — Agent workday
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

## Division 3.3 — Supervision & live view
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

## Division 3.4 — Outbound dialer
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

## Division 3.5 — Reports & omnichannel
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

## Working alongside the other sections

One integrator per shared service: router = division 2.1, call-manager bundle = 1.4 and 3.3 in agreed order, campaign-api = 3.1. Hand changes to the integrator as a patch script with anchors and a test. Every change updates its audit row and screen badge in the same commit. Nothing is done without its test script passing on production; tests that need a phone, a fax line or an account are booked on day 1.
