# -*- coding: utf-8 -*-
SHEET = "08 Queue & contact centre"
M = "8. Queue / contact-centre"
RP = "docs/routing-parity-audit-8sep2026/ours.py (8 Sep)"
Q = "memory queue-save-put-everyone-on-break (6 Sep)"
G = "Live greps today in queue-agent-service / callcenter-queue.lua / queue_media.py (control strategy 28/23/14): "

ROWS = [
[M, "Agent login / duty status", "WORKING",
 "Agent status per queue: Available / On Break / on a call / wrapping-up / off-duty; suspended keeps the seat, never rung.",
 "campaign-api queue/agent/status, queue/member/state; default-api /api/call-queue/agent/status.",
 "queue-agent-service returns real strategy + duty state ('Nobody can take it right now — 2 signed out'). Queue save no longer resets everyone to On Break (fixed 6 Sep, proven).",
 "Yes.", "Auto-off-duty on a missed call (we have max_no_answer instead), global availability + per-queue Active split (ref 8.1).",
 "Trap: members-tab copy says 'nothing separate to save' but a tick only lives in the form until the wizard's Submit.", "Label", "—",
 "Proven 6 Sep 08:20 (no-change save kept 5541 Available); " + G + "max_no_answer svc=2.", "Live (prior 6 Sep) + grep today", 2, Q],

[M, "Custom off-duty statuses (reason codes)", "PARTIAL",
 "Break state exists; a company reason list: NOT DETERMINED.", "—", "Duty state includes 'on a break'.", "Break yes.",
 "Office-level reason list with a time-in-status leaderboard (ref 8.2).", "—", "Gap", "campaign-api + UI.", "Routing-parity E 'Agent duty states: proven'.", "Prior audit 8 Sep", 3, RP],

[M, "Wrap-up / after-call work", "PARTIAL",
 "Queue > After-call: wrap-up time 0–3600 s (live); wrap-up rule (5 modes) accepted by backend since 7 Sep, acted on by nothing.",
 "campaign-api after_call.wrapup_prompt accepted.", G + "wrapup svc=4 lua=8 media=7 (timer honoured); prompt modes not read.",
 "Timer yes; rule YES engine-side since 10 Sep.", "DEPLOYED 10 Sep (patch_wrapup_modes.py): OPTIONAL / MANDATORY / MANDATORY_TIMEOUT / MANDATORY_FORCED_TIMEOUT / AGENT_REQUESTED honoured by the engine; unset = old timer. Remaining: campaign-api posts wrapup-end on disposition save; console close handler; a Wrap-up button for AGENT_REQUESTED (ref 8.3).", "Screen badge coming-soon can move to Active once the wiring lands.", "Was gap, engine built", "Engine done; campaign-api + console wiring remain.",
 "Wrap-up with dispositions proven 6 Sep inbound queue call.", "Live (prior 6 Sep) + grep today", 3, Q + "; memory queue-extended-settings-stopgap-removed"],

[M, "In-queue callback", "PRESENT",
 "Queue > Routing: offer callback after N callers / minutes, max attempts, retry, expiry — all saved.",
 "campaign-api accepts settings.waiting.callback since 7 Sep.", G + "callback 0 / 0 / 0 — no callback logic anywhere on the switch side.",
 "No.", "Position-preserving callback with caller-number choice (ref 8.4).", "STALE-FINDING CORRECTION (verified live 10 Sep): the callback IS BUILT — queue_agent_service.py has the Mongo queue_callbacks ledger, a 3-second scheduler thread, position counting that includes pending callbacks, and NATS originate to esl-manager (campaignType=QUEUE_CALLBACK); the router has build_queue_callback_dialplan (press-1 then join at the front); the lua makes the offer. It is SWITCHED OFF: /opt/queue-agent-service/.env CALLBACK_DISPATCH=0. Genuinely left: calling-hours guard, per-queue allowlist, prompts, monitoring panel, and a live test after flipping the flag.", "Gap",
 "campaign-api scheduler + lua.", "Greps today.", "Grep today", 1, "docs/call-queues-audit-2026-09-01.md; " + RP],

[M, "Monitor / whisper / barge / takeover", "WORKING",
 "Monitoring pages (all calls, call queue, department, all users) and the live dashboard with Listen / Whisper / Barge / Intercept buttons; also on the pricing page.",
 "socket-api call-monitor event + POST /api/v1/monitor-call (internal) -> NATS callcenter.monitor -> esl-manager MonitorController -> FreeSWITCH eavesdrop / intercept.",
 "LIVE 10 Sep 17:03 UTC, proven on real channels with three software phones (2002/2003/2004 on the test tenant): listen, whisper and barge each put the supervisor leg on eavesdrop(<agent uuid>) with monitor_mode set, the agent call survived the supervisor leaving; takeover intercepted the agent's bridge partner and dropped the agent; a cross-tenant request and a self-monitor request were both refused. Two defects found only by the live run and fixed before sign-off: (1) the snippet called module 535 as the switch client, but that module exports {ESLController}, so every request failed with 'sw.api is not a function'; (2) originate splits '&intercept(-bleg <uuid>)' on the space, so intercept got '-bleg' and hung up the supervisor -- takeover now resolves bridge_uuid itself and calls intercept(<partner>).",
 "Yes -- deployed 10 Sep on BOTH boxes (production moved to 104.194.8.181 at ~16:33; re-applied there 17:10, identical md5s, NATS probe green): esl-manager bundle fe0d45b1 (rebuilt from the 8419e20e backup with the fixed patch, restarted at 0 channels), socket-api dist d00368d6 (pm2 restart), site build index-DrZbgOMy (all five screens now emit call-monitor; the star-code dial is gone from the bundle).",
 "Per-action permissions; typed participant_type in the log (ref 8.5).",
 "Fixed at the source: the control that dialled the carrier no longer exists.", "Was defect, now working",
 "backend-patches/esl-manager + socket-api patch_monitor_and_live_snapshot.py; tests/monitor.test.cjs (29) + snapshot.bundle.test.cjs; tests/monitor-e2e-live.py (the live proof).", "Live run 10 Sep 17:03 UTC: 9/9 checks; rollback = .bak-monitorv2-* / .bak-monitor-* beside each bundle, dist.rollback-165228 for the site.", "Live test (today)", 2, "docs/status-by-feature-2026-09-03.md; " + RP],


[M, "Agent screen capture", "MISSING", "Not built.", "—", "n/a", "n/a", "Screen recording alongside call recording (ref 8.6).", "—", "Gap", "New.", "No reference in repo.", "Code (today)", 3, "—"],

[M, "Skills-based routing", "MISSING",
 "Per-member 0–100 rating exists (feeds escalation); no named skills on agents or queues.",
 "campaign-api queue schema ACCEPTS a `skills` field that the website never sends (queue-vs-genesys sheet).", G + "skills 0 / 0 / 0.",
 "No.", "Named skills with proficiency; per-interaction evaluation (ref 8.7).", "Backend is ahead of the screen here — cheapest place to start.", "Gap",
 "campaign-api (model exists) + queue-agent-service selection + UI.", "Greps today; queue sheet 2 Sep.", "Grep today", 2, "docs/queue-vs-genesys-sheet.md"],

[M, "Call disposition codes", "WORKING",
 "Dispositions per queue (required, min 1) and per campaign; disposition logs page; agent + queue types; notes.",
 "campaign-api disposition/upsert/list; notes-disposition/save; call-queue notes.", "Wrap-up with the queue's dispositions proven 6 Sep.", "Yes.",
 "Two-level disposition:sub-disposition; enforce-before-release (ref 8.8).", "Wrap-up dead-end fixed 7 Sep (dispositionUnavailable flag) — source only per ledger.", "—", "—",
 "6 Sep inbound queue proof; ledger 8 Sep.", "Live (prior 6 Sep)", 3, Q + "; memory campaign-wrapup-deadend-trap"],

[M, "Live supervision (inbox, agents, live dashboard)", "PARTIAL",
 "Monitoring > All calls / Call queue / Department / All users; Dashboard > Live dashboard, AI wallboard, Call dashboard.",
 "tenant-api /report/live-dashboard; default-api /api/call-queue/monitoring; queue/agent/status.",
 "CONFIRMED BROKEN 10 Sep: live_calls collection has 0 docs; nothing writes it; event pipeline healthy (control). FIX BUILT: esl-manager liveSnapshot from tracked calls (cross-checked with show channels), socket-api falls back to it; 7/7 tests. Deploy pending owner go.", "Built, not yet deployed.", "Refresh cadence, service level %, drill-through, live metrics API (ref 8.9).",
 "Root cause was a never-written collection, not two engines.", "Was defect, now built", "esl-manager + socket-api patches (Lane B).", "Built 10 Sep; tests pass on copies; deploy awaiting owner go.", "Code (today)", 2, "docs/status-by-feature-2026-09-03.md"],

[M, "Coaching teams", "MISSING", "Not built (call scripts and playbooks exist for campaigns).", "—", "n/a", "n/a", "A third team type for training with its own recording/retention (ref 8.10).", "—", "Gap", "New.", "No reference in repo.", "Code (today)", 3, "—"],
]
