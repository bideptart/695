# -*- coding: utf-8 -*-
SHEET = "10 Analytics & reporting"
M = "10. Analytics & reporting"
PRR = "docs/performance-reports-research.md (2 Sep)"
DB = "Production DB today (read-only): 23 tenant DBs, 1,756 call_history rows since 1 Sep, 50 voicemail rows, 231 with recording_file, 111 with cost>0; cdr-ingest.timer active, last run 8 s before the check."

ROWS = [
[M, "Call logs / CDR", "PARTIAL",
 "Reports > Call History / Inbound / Outbound; Phone console call list; call_history per tenant (50+ columns incl. direction, forward_type/value, billsec, hangup_cause, recording_file, is_voicemail, sentiment, csat, hold_time).",
 "tenant-api /report/call-list, /report/inbound-calls (a DIFFERENT endpoint), /report/call-volume; /opt/cdr-ingest.py every 60 s.",
 "FreeSWITCH CDR XML → ingest. Every call that reaches FreeSWITCH is captured, WebRTC included.",
 "Yes.", "target_kind / target_id / entry_point / availability flag; per-target daily stats; 24-hour blind spot documented (ref 10.1).",
 "Numbers stored as the switch left them (77701 prefix, <ext>_web as caller; display_caller_number varchar(16) truncates); direction unreliable for browser-originated calls; internal (Local) calls excluded from every total silently; Inbound and Outbound do not share a code path.",
 "Defect", "cdr-ingest.py normalisation + one report path.", DB, "DB (today) + prior", 2, PRR + "; memory call-log-numbers-are-switch-rewritten"],

[M, "Real-time dashboards", "PARTIAL",
 "Dashboard > Live dashboard, AI wallboard, Call dashboard; Monitoring pages.",
 "tenant-api /report/live-dashboard; campaign-api live/snapshot; socket events.", "3 Sep: live_calls empty while 6 calls up. Not re-checked.", "Unknown.",
 "Agent status widget, service level %, drill-through, published refresh (ref 10.2).", "—", "Defect?", "socket-api / esl-manager live_calls feed.", "3 Sep status sheet.", "Not verified", 2, "docs/status-by-feature-2026-09-03.md"],

[M, "Historical & standard reports", "PRESENT",
 "Performance > Reports catalog: 24 report ids; 7 carry unavailableReason (agent-status-summary, wrapup-by-queue, skills-performance, language-performance, evaluation-summary, adherence-summary, forecast-vs-actual, survey-csat).",
 "tenant-api report endpoints; campaign-api analytics; sms report-summary.", "n/a", "Partly (the honest ones say why).",
 "Six standard CSV exports with published field definitions; text logs (ref 10.3).", "Catalogue is honest about unavailable reports — good pattern.", "Gap", "—",
 "catalog.ts read today.", "Code (today)", 3, "src/pages/performance/reports/catalog.ts"],

[M, "Queue analytics & KPI definitions", "BROKEN",
 "Queues Activity tab; queue-summary / queue-interval / abandon-insights reports; service level: no target on the queue.",
 "QueueRepository filters type:'QUEUE' in every query — campaign queues (type CAMPAIGN, same collection) are hidden: TestersCompany2 sees 1 of its 8 queues.",
 "DID 12568081021 routes to a queue id that exists in no collection (control: 8 other ids found the same way).",
 "Partly.", "ASA/AHT/SL/abandon definitions, short-abandon threshold, per-media SLA (ref 10.4).",
 "Two structural defects: the type filter, and a live number pointing at a non-existent queue (delete does not repoint). No KPI glossary.", "Defect",
 "campaign-api QueueRepository (drop the filter, carry type) — hours.", "Performance research 2 Sep (live counts).", "Prior live (2 Sep)", 2, PRR],

[M, "User & department performance", "PARTIAL",
 "Performance > agents tab; agent-summary, agent-queue-detail; agent-status-summary unavailable; role-scoped (agents see own extension only).",
 "tenant-api /report/agents, /report/agent/analytics; WFM: none.", "n/a", "Partly.",
 "Per-user daily stats, time-in-status leaderboard, adherence/occupancy (ref 10.5).", "Agent talk_time never written → least-talk-time strategy dead (see 2.10).", "Gap", "Hangup hook → agent record.",
 "Performance research 2 Sep.", "Prior audit", 3, PRR],

[M, "QoS / MOS monitoring", "MISSING",
 "No QoS dashboard, no per-call quality score, no user rating (grep: 'call quality' 0, 'quality-of-service' 0, 'jitter' 4 files; 'MOS' hits are word fragments; control 'duration' 155).",
 "call_history has remote_media_ip; no MOS/jitter columns.", "FreeSWITCH has rtp stats per call; nothing reads them.", "No.",
 "MOS bands, 1–5 rating, latency/jitter/loss explanations (ref 10.6).", "Ops has livetrace.sh (sngrep) — not a customer feature.", "Gap", "cdr-ingest (rtp_audio_in_* vars) + one report.",
 "Control-checked grep today.", "Code (today)", 3, "grep today"],

[M, "Call-path trace", "PARTIAL",
 "X-ForwardType / X-ForwardValue headers travel with the leg; forward_type / forward_value / bridge_uuid / b_leg_uuid columns; 'call path' cell in monitoring.",
 "call_history columns.", "Router logs every decision (journalctl); livetrace.sh for ops.", "Partly.",
 "One id for the whole interaction; entry_point/master ids; which device answered (ref 10.7).", "Direction unreliable; no target kind.", "Gap", "cdr-ingest.", "Routing-parity M.", "Prior audit 8 Sep", 3, "docs/routing-parity-audit-8sep2026/ours.py"],

[M, "Alerts", "MISSING",
 "No queue-size / wait-time / no-agents alerts. Security alerts: internalRoute /notifications/security-alert + /alerts/ingest exist (3 Sep: posted to a 404, 28 lost — not re-checked).",
 "notification-api send-email/push exist.", "n/a", "No.", "SL / duty / queue-size / wait alerts by email, SMS, Slack (ref 10.8).", "—", "Gap", "queue-agent-service threshold + notification-api.",
 "Grep today; 3 Sep status sheet.", "Code (today) + prior", 3, "docs/status-by-feature-2026-09-03.md"],

[M, "Scheduled reports", "MISSING", "Not built.", "None.", "n/a", "n/a", "Daily/weekly/monthly emailed or webhook-delivered exports (ref 10.9).", "—", "Gap", "notification-api cron + report endpoints.", "Grep today (no schedule report route).", "Code (today)", 3, "—"],

[M, "Data export & reporting API", "PARTIAL",
 "Export on contacts/leads (CSV); 'App Credentials' screen; Zapier triggers (5); webhooks screen; Swagger at /api-docs/ is publicly reachable (3 Sep security finding).",
 "ZapierRoute; manage-webhook; GET /contact/export.", "n/a", "Partly.",
 "Stats API with report_type, cursor pagination, rate limits, published OpenAPI (ref 10.10).", "Public Swagger without auth is an exposure, not a feature.", "Gap + security", "default-api.",
 "Endpoint inventory today; 3 Sep status sheet 'API docs hidden: BUILD'.", "Code (today)", 3, "docs/status-by-feature-2026-09-03.md"],

[M, "Metric-definition governance", "MISSING",
 "No glossary; two report code paths disagree; internal calls dropped silently; abandoned vs missed not defined on screen.", "—", "n/a", "n/a",
 "Published KPI dictionary + change log (ref 10.11).", "The KPI dictionary in docs/performance-reporting-billing-reference/kpi-dictionary.csv is a ready starting point.", "Gap", "Docs + one definitions module.",
 "Performance research 2 Sep §1, §3.4.", "Prior audit", 3, PRR],
]
