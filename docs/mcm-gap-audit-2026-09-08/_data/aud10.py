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
 "Two structural defects: the type filter, and a live number pointing at a non-existent queue (delete does not repoint). No KPI glossary. 14 Sep: filter RE-CHECKED on the live bundle (d344ab96) — still there in list(), plus the upsert duplicate checks, templateList and getQueueInvolvement (5 sites). FIX STAGED, NOT INSTALLED: /root/patches-staged/queue-list-type on 104 — list() drops the filter and projects `type`; the website Queues page badges campaign queues 'Campaign' and keeps them read-only ('Managed by its campaign'), so a running campaign cannot be edited or deleted from there. The other 4 filter sites are left alone on purpose (they change what saves and what an agent's 'my queues' means). Dangling DID→queue untouched.", "Defect",
 "Install: bash /root/patches-staged/queue-list-type/install.sh (patches whatever build is live; refuses unless both anchors are found once; backup + rollback line printed). Then re-run the TestersCompany2 count (expect 8 of 8) and move to PARTIAL. Dangling-queue repoint and KPI glossary remain.",
 "Performance research 2 Sep (live counts); 14 Sep live-bundle grep + patch dry-run (anchors 1/1, syntax OK, diff = the two intended lines).", "Prior live (2 Sep) + code (14 Sep)", 2, PRR],

[M, "User & department performance", "PARTIAL",
 "Performance > agents tab; agent-summary, agent-queue-detail; agent-status-summary unavailable; role-scoped (agents see own extension only).",
 "tenant-api /report/agents, /report/agent/analytics; WFM: none.", "n/a", "Partly.",
 "Per-user daily stats, time-in-status leaderboard, adherence/occupancy (ref 10.5).", "Agent talk_time never written → least-talk-time strategy dead (see 2.10).", "Gap", "Hangup hook → agent record.",
 "Performance research 2 Sep.", "Prior audit", 3, PRR],

[M, "QoS / MOS monitoring", "MISSING",
 "No QoS dashboard, no per-call quality score, no user rating (grep: 'call quality' 0, 'quality-of-service' 0, 'jitter' 4 files; 'MOS' hits are word fragments; control 'duration' 155).",
 "call_history has remote_media_ip; no MOS/jitter columns.", "FreeSWITCH has rtp stats per call; nothing reads them.", "No.",
 "MOS bands, 1–5 rating, latency/jitter/loss explanations (ref 10.6).", "Ops has livetrace.sh (sngrep) — not a customer feature.", "Gap", "cdr-ingest (rtp_audio_in_* vars) + one report. STALE-CHECK 14 Sep: the values ARE captured since 9 Sep (qos-mos-now-captured); what is missing is the screen and the bands.",
 "Control-checked grep today.", "Code (today)", 3, "grep today"],

[M, "Call-path trace", "PARTIAL",
 "X-ForwardType / X-ForwardValue headers travel with the leg; forward_type / forward_value / bridge_uuid / b_leg_uuid columns; 'call path' cell in monitoring.",
 "call_history columns.", "Router logs every decision (journalctl); livetrace.sh for ops.", "Partly.",
 "One id for the whole interaction; entry_point/master ids; which device answered (ref 10.7).", "Direction unreliable; no target kind.", "Gap", "cdr-ingest.", "Routing-parity M.", "Prior audit 8 Sep", 3, "docs/routing-parity-audit-8sep2026/ours.py"],

[M, "Alerts", "MISSING",
 "No queue-size / wait-time / no-agents alerts. Security alerts: internalRoute /notifications/security-alert + /alerts/ingest exist (3 Sep: posted to a 404, 28 lost — not re-checked).",
 "notification-api send-email/push exist.", "n/a", "No.", "SL / duty / queue-size / wait alerts by email, SMS, Slack (ref 10.8).", "—", "Gap", "queue-agent-service threshold + notification-api. STALE-CHECK 14 Sep: a Company > Alerts rules screen exists and says 'stored but not measured yet' — honest; the measuring side is the build.",
 "Grep today; 3 Sep status sheet.", "Code (today) + prior", 3, "docs/status-by-feature-2026-09-03.md"],

[M, "Scheduled reports", "PRESENT", "Reports > Scheduled: choose a report, cadence and time, recipients; 'send it to me now'. Built by another session 12-13 Sep.", "tenant-api /report/schedules/{types,list,get,create,update} (rows + next_run_at); default-api ScheduledReportService + scheduledReportCore build the CSV and email it; default-api app.js 5-minute cron calls runDueScheduledReports (registered on production 14 Sep, app.js 3df4787e -> 6f9f4009).", "n/a", "Screen + rows + sender + cron trigger all on production since 14 Sep 10:47 UTC. No tenant has created a schedule yet, so end-to-end delivery is still to be seen once.", "Webhook delivery (ref 10.9).", "Deployed end to end 14 Sep; first real schedule still to be created and observed (last_run_at must advance within 5 min).", "Was gap, now built", "default-api release (other session).", "14 Sep 10:47: app.js now requires ScheduledReportService and calls runDueScheduledReports every 5 min in try/catch with a '[cron] scheduled reports: tick ok' line; test_10.9_scheduled_reports.sh.", "Code + dist check (14 Sep)", 3, "tenant-api ReportScheduleRepository.ts; default-api services/ScheduledReportService.ts"],

[M, "Data export & reporting API", "PARTIAL",
 "Export on contacts/leads (CSV); 'App Credentials' screen; Zapier triggers (5); webhooks screen; Swagger at /api-docs/ is publicly reachable (3 Sep security finding).",
 "ZapierRoute; manage-webhook; GET /contact/export.", "n/a", "Partly.",
 "Stats API with report_type, cursor pagination, rate limits, published OpenAPI (ref 10.10).", "API DOCS GATE LIVE on 104 (verified 14 Sep): nginx maps /api-docs through 00-apidocs-allow.conf (CF-Connecting-IP allowlist, same addresses as the master-OTP list) and returns 404 to everyone else; public probe = 404. The exposure is closed. Remaining: published spec, cursor pagination, per-key rate limit.", "Gap + security", "default-api.",
 "Endpoint inventory today; 3 Sep status sheet 'API docs hidden: BUILD'.", "Code (today)", 3, "docs/status-by-feature-2026-09-03.md"],

[M, "Metric-definition governance", "MISSING",
 "No glossary; two report code paths disagree; internal calls dropped silently; abandoned vs missed not defined on screen.", "—", "n/a", "n/a",
 "Published KPI dictionary + change log (ref 10.11).", "The KPI dictionary in docs/performance-reporting-billing-reference/kpi-dictionary.csv is a ready starting point.", "Gap", "Docs + one definitions module.",
 "Performance research 2 Sep §1, §3.4.", "Prior audit", 3, PRR],
]
