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
 "Timer yes; rule no.", "Mandatory / forced-timeout / agent-requested modes (ref 8.3).", "Screen badges the rule coming-soon — correct.", "Gap", "queue-agent-service + console.",
 "Wrap-up with dispositions proven 6 Sep inbound queue call.", "Live (prior 6 Sep) + grep today", 3, Q + "; memory queue-extended-settings-stopgap-removed"],

[M, "In-queue callback", "STORED-ONLY",
 "Queue > Routing: offer callback after N callers / minutes, max attempts, retry, expiry — all saved.",
 "campaign-api accepts settings.waiting.callback since 7 Sep.", G + "callback 0 / 0 / 0 — no callback logic anywhere on the switch side.",
 "No.", "Position-preserving callback with caller-number choice (ref 8.4).", "Needs a scheduler and a queue-depth counter that do not exist (queue audit §6).", "Gap",
 "campaign-api scheduler + lua.", "Greps today.", "Grep today", 1, "docs/call-queues-audit-2026-09-01.md; " + RP],

[M, "Monitor / whisper / barge / takeover", "BROKEN",
 "Monitoring pages (all calls, call queue, department, all users) with Listen / Whisper / Barge / Intercept buttons; also on the pricing page.",
 "socket-api; esl-manager.",
 "3 Sep: the buttons 'dial your carrier with a star code'. 8 Sep routing-parity: 'present in the monitoring screens; untested end to end'. " + G + "whisper 0 / 0 / 0.",
 "No evidence it works.", "Per-action permissions; typed participant_type in the log (ref 8.5).",
 "A control that claims to work and dials the carrier is worse than a missing one — badge or fix.", "Defect (label) + gap",
 "esl-manager eavesdrop/three-way on the agent leg.", "3 Sep status sheet; whisper grep today.", "Prior audit + grep today", 2, "docs/status-by-feature-2026-09-03.md; " + RP],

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
 "3 Sep: 'live_calls empty while 6 calls up'. Not re-checked.", "Unknown.", "Refresh cadence, service level %, drill-through, live metrics API (ref 8.9).",
 "Two engines and two data paths (see 2.8, 10.2).", "Defect?", "socket-api live_calls publisher.", "3 Sep status sheet; not re-tested.", "Not verified", 2, "docs/status-by-feature-2026-09-03.md"],

[M, "Coaching teams", "MISSING", "Not built (call scripts and playbooks exist for campaigns).", "—", "n/a", "n/a", "A third team type for training with its own recording/retention (ref 8.10).", "—", "Gap", "New.", "No reference in repo.", "Code (today)", 3, "—"],
]
