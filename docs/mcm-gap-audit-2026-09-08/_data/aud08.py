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
 "14 Sep: time-in-status leaderboard LIVE - Performance > Agents columns 'Time in State' and 'Today so far' sort on header click (TableManager gained opt-in column sorting); reason list already company-level. test_8.2_10.5_leaderboard.sh 2/2. Break state exists; a company reason list: NOT DETERMINED.", "—", "Duty state includes 'on a break'.", "Break yes.",
 "Office-level reason list with a time-in-status leaderboard (ref 8.2).", "—", "Gap", "campaign-api + UI.", "Routing-parity E 'Agent duty states: proven'.", "Prior audit 8 Sep", 3, RP],

[M, "Wrap-up / after-call work", "PARTIAL",
 "Queue > After-call: wrap-up time 0–3600 s (live); wrap-up rule (5 modes) accepted by backend since 7 Sep, acted on by nothing.",
 "campaign-api after_call.wrapup_prompt accepted. 14 Sep: a disposition save now POSTs wrapup-end to the picker (campaign-api dist d7666c60 -> 1c9b1b10, backup .bak-wrapup-end-20260914-110335; test_8.3_wrapup_end.sh 4/4) so wrapup_ended_at reaches the duty row.", G + "wrapup svc=4 lua=8 media=7 (timer honoured); prompt modes not read.",
 "Timer yes; rule YES engine-side since 10 Sep.", "DEPLOYED 10 Sep (patch_wrapup_modes.py): OPTIONAL / MANDATORY / MANDATORY_TIMEOUT / MANDATORY_FORCED_TIMEOUT / AGENT_REQUESTED honoured by the engine; unset = old timer. Remaining: campaign-api posts wrapup-end on disposition save; console close handler; a Wrap-up button for AGENT_REQUESTED (ref 8.3).", "Screen badge coming-soon can move to Active once the wiring lands.", "Was gap, engine built", "Engine done; campaign-api + console wiring remain.",
 "Wrap-up with dispositions proven 6 Sep inbound queue call.", "Live (prior 6 Sep) + grep today", 3, Q + "; memory queue-extended-settings-stopgap-removed"],

[M, "In-queue callback", "PRESENT",
 "Queue > Routing: offer callback after N callers / minutes, max attempts, retry, expiry — all saved.",
 "campaign-api accepts settings.waiting.callback since 7 Sep.", G + "callback 0 / 0 / 0 — no callback logic anywhere on the switch side.",
 "No.", "Position-preserving callback with caller-number choice (ref 8.4).", "STALE-FINDING CORRECTION (verified live 10 Sep): the callback IS BUILT — queue_agent_service.py has the Mongo queue_callbacks ledger, a 3-second scheduler thread, position counting that includes pending callbacks, and NATS originate to esl-manager (campaignType=QUEUE_CALLBACK); the router has build_queue_callback_dialplan (press-1 then join at the front); the lua makes the offer. It is SWITCHED OFF: /opt/queue-agent-service/.env CALLBACK_DISPATCH=0. Genuinely left: calling-hours guard, per-queue allowlist, prompts, monitoring panel, and a live test after flipping the flag.", "Gap",
 "campaign-api scheduler + lua.", "Greps today.", "Grep today", 1, "docs/call-queues-audit-2026-09-01.md; " + RP],

[M, "Monitor / whisper / barge / takeover", "WORKING",
 "14 Sep 12:32: typed participant_type in the log LIVE - socket-api writes one JSON monitor-action line per listen/whisper/barge/takeover {participant_type:'supervisor', mode, supervisor_extension, target_call_uuid, domain, requested_by} (bundle ab089e15 -> b498adbd; test_10_take_call_8.5_log.sh 5/5). 14 Sep verified: per-action flags already exist as plan_features.monitoring_features.action.{listen, whisper, barge, intercept, hangup} on 38 of 44 companies and the Monitoring pages gate whisper/barge by them; no migration needed. Typed participant_type in the log still open. Monitoring pages (all calls, call queue, department, all users) and the live dashboard with Listen / Whisper / Barge / Intercept buttons; also on the pricing page.",
 "socket-api call-monitor event + POST /api/v1/monitor-call (internal) -> NATS callcenter.monitor -> esl-manager MonitorController -> FreeSWITCH eavesdrop / intercept.",
 "LIVE 10 Sep 17:03 UTC, proven on real channels with three software phones (2002/2003/2004 on the test tenant): listen, whisper and barge each put the supervisor leg on eavesdrop(<agent uuid>) with monitor_mode set, the agent call survived the supervisor leaving; takeover intercepted the agent's bridge partner and dropped the agent; a cross-tenant request and a self-monitor request were both refused. Two defects found only by the live run and fixed before sign-off: (1) the snippet called module 535 as the switch client, but that module exports {ESLController}, so every request failed with 'sw.api is not a function'; (2) originate splits '&intercept(-bleg <uuid>)' on the space, so intercept got '-bleg' and hung up the supervisor -- takeover now resolves bridge_uuid itself and calls intercept(<partner>).",
 "Yes -- deployed 10 Sep on BOTH boxes (production moved to 104.194.8.181 at ~16:33; re-applied there 17:10, identical md5s, NATS probe green): esl-manager bundle fe0d45b1 (rebuilt from the 8419e20e backup with the fixed patch, restarted at 0 channels), socket-api dist d00368d6 (pm2 restart), site build index-DrZbgOMy (all five screens now emit call-monitor; the star-code dial is gone from the bundle).",
 "Per-action permissions; typed participant_type in the log (ref 8.5).",
 "Fixed at the source: the control that dialled the carrier no longer exists.", "Was defect, now working",
 "backend-patches/esl-manager + socket-api patch_monitor_and_live_snapshot.py; tests/monitor.test.cjs (29) + snapshot.bundle.test.cjs; tests/monitor-e2e-live.py (the live proof).", "Live run 10 Sep 17:03 UTC: 9/9 checks; rollback = .bak-monitorv2-* / .bak-monitor-* beside each bundle, dist.rollback-165228 for the site.", "Live test (today)", 2, "docs/status-by-feature-2026-09-03.md; " + RP],


[M, "Agent screen capture", "PRESENT",
 "Built 10 Sep, in the browser: the agent shares their screen ONCE per shift from a pill beside the dialpad, then every qualifying call is recorded (getDisplayMedia + MediaRecorder, 5 fps WebM). Rule: a queue with settings.screen_capture, or a coaching team with record_screen for a trainee (src/lib/screen-capture.ts). Viewer: Phone > console call record 'Screen' button, gated by the recording-listen permission.",
 "tenant-api screen_recordings (sync-created); /api/v1/screen-recording/{save,list} live 10 Sep 17:54 (patch_screen_recording_routes.py). Upload rides the media presign path the company logo uses (type recording, <callid>_screen.webm).",
 "n/a — browser side. Call id = the agent leg's x-cid SIP header (cdr-ingest stores it as call_history.sipcall_id), JsSIP id as fallback.",
 "Yes once the shift share is on; predictive auto-answered calls included.",
 "Screen recording alongside call recording (ref 8.6) — built. No retention rule of its own (owner excluded retention).",
 "STALE-CHECK 14 Sep: the 8 Sep row said 'Not built' (BUILD-PLAN had called it impossible without a desktop agent — it costs one click per shift). ScreenCaptureController is mounted in dialpad-global-overlay.tsx.",
 "Was gap, now built", "Nothing to build. Run test 8.6 (a browser + one queue call) to move to WORKING.",
 "14 Sep: src/components/dialpad/screen-capture-controller.tsx + src/lib/screen-capture.ts present and mounted; rule unit test; routes answered 10 Sep. NOT yet proven with a real call.",
 "Code (14 Sep) + routes (10 Sep)", 3, "memory agent-screen-capture-live"],

[M, "Skills-based routing", "PRESENT",
 "Phone System > Skills (catalogue); Skills tab in the person drawer (1–5 stars, star-rating.tsx); queue Routing tab 'Skills this queue needs' (required_skills, min_stars, ALL|ANY) and Members tab stars per required skill; a menu key can name the skill a caller needs (<queue uuid>~<skill id>, src/lib/menu-target.ts).",
 "campaign-api SkillRepository: tenant Mongo skills + user_skills; /api/campaign/skills/{upsert,list,delete,user/get,user/set,users/get} through one gateway wildcard campaignRoute.all('/skills/*'). Queue members carry a copy (user_detail.skills, skill_stars, skill_names) refreshed on save, rating, rename, delete and presence.",
 "LIVE picker /opt/queue-agent-service/queue_agent_service.py reads settings.routing: offers only holders, best rated first, waits for a busy holder, drops the requirement only when nobody on the queue holds it; widening lowers the bar one notch per round (patch_required_skills.py, patch_widen_skills.py, tests/required_skills_test.py).",
 "Yes — since 9 Sep (ledger N-21).",
 "Named skills with proficiency (1–5 stars: built); per-interaction evaluation (ref 8.7): only the menu-key skill exists, no general per-call evaluation.",
 "STALE-CHECK 14 Sep resolved: the 8 Sep 'skills 0 / 0 / 0' greps predate the 9 Sep build. The hard-coded ['en'] is gone from QueueRepository.",
 "Was gap, now built (per-interaction evaluation: gap)",
 "Run test 8.7 and move to WORKING; per-interaction evaluation only if wanted.",
 "9 Sep: picker unit tests + live picker patched. 14 Sep: src/hooks/use-queue-skills.ts, ring-preview.tsx, team-skill-requirements.tsx present; Skills page routed. A live call through a skills-gated queue is still owed.",
 "Code + picker tests (9–14 Sep)", 2, "docs/queue-vs-genesys-sheet.md; memory queue-routing-skills-step1-live"],

[M, "Call disposition codes", "WORKING",
 "14 Sep verified: enforce-before-release EXISTS as the queue's wrap-up rule (Required / Required-then-timeout / Required-forced / Agent-requested; default Required-then-timeout), honoured by the picker (wrap_mode) and by the wrap-up screen, which holds the agent until an outcome under a required rule (test_8.8_enforce_web.sh 3/3). 14 Sep: two-level dispositions LIVE - Dispositions form has 'Belongs to (optional)'; the outcome keeps `parent` (campaign-api dist 4970895c -> 518ccccc, backup .bak-disposition-parent-20260914-112312); wrap-up shows 'Parent > Child' grouped under the parent. test_8.8_dispositions.sh 3/3 + test_8.8_web.sh 3/3. Enforce-before-release still open. Dispositions per queue (required, min 1) and per campaign; disposition logs page; agent + queue types; notes.",
 "campaign-api disposition/upsert/list; notes-disposition/save; call-queue notes.", "Wrap-up with the queue's dispositions proven 6 Sep.", "Yes.",
 "Two-level disposition:sub-disposition; enforce-before-release (ref 8.8).", "Wrap-up dead-end fixed 7 Sep (dispositionUnavailable flag) — source only per ledger.", "—", "—",
 "6 Sep inbound queue proof; ledger 8 Sep.", "Live (prior 6 Sep)", 3, Q + "; memory campaign-wrapup-deadend-trap"],

[M, "Live supervision (inbox, agents, live dashboard)", "PARTIAL",
 "14 Sep 13:50: supervisor rescue (cancel half) LIVE - the campaign Overview's in-flight rows carry 'End call' for the take-over permission; socket-api pins tenant/requester on a rescue hang-up and logs a rescue-action line (e1238451). Force-wrap and transfer from the board still open. 14 Sep: live_calls now WRITTEN by the campaign engine on every board push (campaign-api dist 1c9b1b10 -> 4970895c, backup .bak-live-calls-20260914-110826; 26 campaign rows present within minutes; test_8.9_live_calls.sh 4/4). Monitoring > All calls / Call queue / Department / All users; Dashboard > Live dashboard, AI wallboard, Call dashboard.",
 "tenant-api /report/live-dashboard; default-api /api/call-queue/monitoring; queue/agent/status.",
 "CONFIRMED BROKEN 10 Sep: live_calls collection has 0 docs; nothing writes it; event pipeline healthy (control). FIX BUILT: esl-manager liveSnapshot from tracked calls (cross-checked with show channels), socket-api falls back to it; 7/7 tests. Deploy pending owner go.", "Built, not yet deployed.", "Refresh cadence, service level %, drill-through, live metrics API (ref 8.9).",
 "Root cause was a never-written collection, not two engines.", "Was defect, now built", "esl-manager + socket-api patches (Lane B).", "Built 10 Sep; tests pass on copies; deploy awaiting owner go.", "Code (today)", 2, "docs/status-by-feature-2026-09-03.md"],

[M, "Coaching teams", "PRESENT",
 "Built 10 Sep: Phone System > Coaching Teams (coaches + trainees, record_calls off|all|inbound|outbound) and a /coaching hub (rail item; presence + live call per trainee; Listen/Whisper/Barge via requestMonitorSession). src/pages/admin-settings/phone-systems/coaching-teams/, src/pages/coaching/.",
 "tenant-api coaching_teams per tenant (sync-created); /api/v1/coaching-team/{list,mine,:uuid,save} + DELETE; default-api gateway pass-through tenantCoaching (applied on 104 and 121, 10 Sep 18:05).",
 "Router coaching_recording_mode(db, ext) OR-ed into build_user_dialplan (outbound) and the inbound EXTENSION branch; reads the tenant table (60 s cache; missing table = off); never weakens the company policy.",
 "Yes — a trainee's own calls are recorded per the team rule.",
 "A third team type for training with its own recording/retention (ref 8.10): team type + recording built; retention: none (owner excluded).",
 "STALE-CHECK 14 Sep: the 8 Sep row said 'Not built'; both pages are routed (router/index.tsx 'coaching-teams', 'coaching'). Monitor buttons depend on the esl-manager/socket-api monitor patch, live since 10 Sep (row 8.5). Trap: sync() never ALTERs — a later column needs the table recreated or a manual ALTER.",
 "Was gap, now built", "Nothing to build. Run test 8.10 (trainee call recorded, coach listens) to move to WORKING.",
 "Proven live 10 Sep: same company, the trainee's outbound lookup carries start_record.lua, a non-trainee's does not. 14 Sep: pages and routes present in source.",
 "Live lookup (10 Sep) + code (14 Sep)", 3, "backend-patches/coaching-teams/README.md; memory coaching-teams-live"],
]
