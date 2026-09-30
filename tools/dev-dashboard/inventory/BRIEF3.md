# API-based module inventory + missing features — 28 Sep 2026

The owner wants the audit to cover EVERY module the platform really has, as defined by its APIs, and every feature that
is missing entirely. You are one of six auditors. Work only on your slice. READ-ONLY.

## Inputs
- Current module list and feature names (from the 26 Sep audit): /tmp/claude-0/-home-ucaas-mycountrymobile-web/3325778f-9d62-4170-8fbe-c2206dab4f54/scratchpad/audit3/current_modules.json
  Module keys: onb co ppl rbac pbx num camp cc crm inbox ai sms notif bill meet rep dash mob sa sec hostsec data rel relia comp
- Previous detailed audit (scores, state, missing): /home/ucaas/mycountrymobile-web/tools/dev-dashboard/audit-2026-09-26/g*.py
- LIVE BACKEND 104.131.68.96 (ssh alias mcm-backend-new): APIs in /var/www/prod/<svc>/dist (compiled JS; routers in dist/routers or dist/src/index.js
  bundles), /opt/* python/go services. Request logs: /var/www/prod/default-api/logs/requests-YYYY-MM-DD.log (large; use grep -c / awk, never cat),
  nginx logs /var/log/nginx/*access.log*. Use these for REAL USAGE counts (last 7 days where available).
- Source on 215: /home/ucaas/UCAAS/mcm-repos/<svc>, frontend /home/ucaas/mycountrymobile-web/src (router: src/router/index.tsx, API calls in
  src/services, src/lib, src/pages), admin console source /home/ucaas/UCAAS/mcm-repos/admin-portal/src, docs /home/ucaas/mycountrymobile-web/docs
  (useful: CONTACT-CENTRE-FEATURE-RESEARCH-2026-09-21.md, STRUCTURE-COMPARISON-AND-CORRECTIONS-2026-09-21.md, mcm-gap-audit-2026-09-08/,
  numbers-reference/, performance-reporting-billing-reference/, SECTION-*.md, AUDIT-*.md).

## Rules
1. READ-ONLY. No edits, restarts, deploys, git writes, DB writes, real calls/SMS/email, no POST/PUT/DELETE to anything.
2. SSH to 96 with connection sharing and batch commands (few connections, fail2ban):
   ssh -o ControlMaster=auto -o ControlPath=/tmp/cm-96-%r@%h -o ControlPersist=15m -o BatchMode=yes mcm-backend-new '...'
   Pipe scripts with `python3 -` instead of creating files on 96. Never print secrets (don't grep .env values).
3. Name the host for evidence. A zero needs a positive control.
4. Plain English for descriptions. No time estimates.

## Scoring for any NEW feature row (same scale as the audit)
0 missing · 25 screen/stub only or route exists but does nothing useful · 50 built but switched off/broken/unused ·
75 works end-to-end in code and is being used (real traffic in logs) · 100 only if proven working live with evidence.
FE = frontend (customer app or admin console screen), BE = backend. weight 2 = needed at launch.

## Output: write ONE JSON file /tmp/claude-0/-home-ucaas-mycountrymobile-web/3325778f-9d62-4170-8fbe-c2206dab4f54/scratchpad/audit3/<yourkey>.json with this shape
{
 "api_groups": [   // API slices only (k1..k4)
   {"service":"default-api","group":"didRoute","mount":"/api/did","routes":37,"no_login":3,"requests_7d":1234,
    "purpose":"plain words","module":"<existing key or NEW:<newkey>>","new_module_name":"<only if NEW>",
    "frontend_used":"yes|no|admin-only|unknown","features":["feature names this group implements"]}
 ],
 "new_features": [  // features that EXIST in the platform (some code) but are NOT in current_modules.json
   {"module":"<key or NEW:<newkey>>","new_module_name":"","feature":"name","fe":0-100|null,"be":0-100|null,"weight":1|2,
    "state":"what it does today","missing":"what is missing to reach 100%","evidence":"host + file/route/count"}
 ],
 "missing_features": [ // features that do NOT exist at all (k6 mainly; others add any they notice)
   {"module":"<key or NEW:<newkey>>","new_module_name":"","feature":"name","priority":"P0|P1|P2","why":"why a customer or the owner needs it",
    "reference":"which competitors have it / doc source"}
 ],
 "new_modules": [ {"key":"newkey","name":"Module name","purpose":"what it should do","why_new":"which APIs/screens show it exists"} ]
}
Use short lowercase keys for new modules (e.g. "voicemail", "wfm", "integrations", "devapi", "whitelabel", "mobile", "partner").
Only propose a NEW module when the API clearly forms its own area; otherwise map to an existing key.
Validate: python3 -c "import json;json.load(open('/tmp/claude-0/-home-ucaas-mycountrymobile-web/3325778f-9d62-4170-8fbe-c2206dab4f54/scratchpad/audit3/<yourkey>.json'))". Final message: 10-line plain summary + counts.
