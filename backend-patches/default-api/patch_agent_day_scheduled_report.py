"""Register the agent-day reports with Reports > Scheduled (report_schedules cron).

Applied to the COMPILED dist on the gateway (api2 / default-api):
    dist/services/ScheduledReportService.js
    dist/controllers/Tenant/TenantReportScheduleController.js

Source of truth: stage4-agent-day-scheduled-report.src.patch next to this
file. What changes: two report types, "agent-day" and "agent-breaks", whose
endpoint is prefixed "campaign:" and is called on campaign-api (which holds
the duty history) instead of tenant-api, as the company with an admin's reach and
its db_name (campaign-api resolves the tenant from it); the CSV rows come back
flattened.

Usage:  cd /var/www/prod/default-api && python3 patch_agent_day_scheduled_report.py [--check] [ROOT]
"""
import sys
from pathlib import Path

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
ROOT = Path(ARGS[0]) if ARGS else Path(".")
CHECK = "--check" in sys.argv
SVC_FILE = ROOT / "dist/services/ScheduledReportService.js"
CTRL_FILE = ROOT / "dist/controllers/Tenant/TenantReportScheduleController.js"

EDITS = {
    SVC_FILE: [
        # 1. the two types
        ('exports.REPORT_ENDPOINTS = {\n',
         'exports.REPORT_ENDPOINTS = {\n'
         '    /* Agent-day reports come from campaign-api (it holds the duty history). */\n'
         '    "agent-day": "campaign:queue/agent-day/summary",\n'
         '    "agent-breaks": "campaign:queue/agent-day/breaks",\n'),
        # 2. the call: campaign-api for "campaign:" endpoints
        ('    const response = yield TenantApiService_1.TenantApiService.callTenantApi(company.db_name, endpoint, "POST", Object.assign(Object.assign({}, filters), { from_date: period.from, to_date: period.to, page: 1, limit: 10000 }), \n'
         '    /* The cron has no signed-in person. It reports for the whole company, so\n'
         '       it presents itself as that company with an admin\'s reach. */\n'
         '    { company_uuid: company.uuid, role: "ADMIN", first_name: "Scheduled", last_name: "Report" });\n',
         '    /* The cron has no signed-in person. It reports for the whole company, so\n'
         '       it presents itself as that company with an admin\'s reach. */\n'
         '    const asCompany = { company_uuid: company.uuid, role: "ADMIN", first_name: "Scheduled", last_name: "Report" };\n'
         '    const response = endpoint.startsWith("campaign:")\n'
         '        ? yield CampaignApiService_1.CampaignApiService.callCampaignApi(endpoint.slice("campaign:".length), "POST", Object.assign(Object.assign({}, filters), { from_date: period.from, to_date: period.to, timezone: (filters === null || filters === void 0 ? void 0 : filters.timezone) || "UTC", flat: true }), Object.assign(Object.assign({}, asCompany), { db_name: company.db_name, userId: "scheduled-report" }))\n'
         '        : yield TenantApiService_1.TenantApiService.callTenantApi(company.db_name, endpoint, "POST", Object.assign(Object.assign({}, filters), { from_date: period.from, to_date: period.to, page: 1, limit: 10000 }), asCompany);\n'),
        # 3. the require (tsc-alias has already rewritten @/ to a relative path in the dist)
        ('const emailHelper_1 = require("../helpers/emailHelper");\n',
         'const emailHelper_1 = require("../helpers/emailHelper");\n'
         'const CampaignApiService_1 = require("../services/CampaignApiService");\n'),
    ],
    CTRL_FILE: [
        ('    "local-call-list": "Local call list",\n};\n',
         '    "local-call-list": "Local call list",\n'
         '    "agent-day": "Agent day (time in each state, breaks, occupancy)",\n'
         '    "agent-breaks": "Agent breaks (each break, over allowance)",\n};\n'),
    ],
}
MARKERS = {SVC_FILE: '"agent-day": "campaign:queue/agent-day/summary"', CTRL_FILE: '"agent-day": "Agent day'}


def apply(path, edits, marker):
    src = path.read_text(encoding="utf-8")
    if marker in src:
        print(f"{path}: already applied")
        return
    for old, _new in edits:
        if src.count(old) != 1:
            raise SystemExit(f"{path}: anchor matched {src.count(old)} times, expected 1:\n{old[:120]}")
    if CHECK:
        print(f"{path}: would apply")
        return
    for old, new in edits:
        src = src.replace(old, new, 1)
    path.write_text(src, encoding="utf-8")
    print(f"{path}: applied")


for path, edits in EDITS.items():
    apply(path, edits, MARKERS[path])
