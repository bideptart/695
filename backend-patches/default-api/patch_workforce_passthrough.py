"""Forward /api/call-queue/workforce/* (schedules, time off, coverage) to campaign-api.
People module stage 5 (11 Sep 2026). Applied to the COMPILED dist on the gateway:
    dist/routers/callQueueRoute.js
    dist/controllers/CallQueue/CallQueueControllerNew.js
Shaped like the agent-day forwarders next to them (patch_agent_day_passthrough.py
must already be applied: the blocks anchor on its route and method). The gateway
only authenticates; campaign-api's RequirePermission decides (reads need
reports.agents.view with an agent scoped to themselves, writes need duty.others,
a time-off request is duty.own on yourself).
Usage:  cd /var/www/prod/default-api && python3 patch_workforce_passthrough.py [--check] [ROOT]
"""
import sys
from pathlib import Path
ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
ROOT = Path(ARGS[0]) if ARGS else Path(".")
CHECK = "--check" in sys.argv
ROUTE_FILE = ROOT / "dist/routers/callQueueRoute.js"
CTRL_FILE = ROOT / "dist/controllers/CallQueue/CallQueueControllerNew.js"
ROUTES = [
    ("schedule/list", "workforceScheduleList"), ("schedule/save", "workforceScheduleSave"), ("schedule/publish", "workforceSchedulePublish"),
    ("timeoff/list", "workforceTimeOffList"), ("timeoff/request", "workforceTimeOffRequest"), ("timeoff/decide", "workforceTimeOffDecide"),
    ("coverage", "workforceCoverage"),
]
ROUTE_ANCHOR = 'callQueueRoute.post("/agent-day/preview", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.agentDayPreview.bind(callQueue)));\n'
ROUTE_BLOCK = "/* Workforce: schedules, time off and coverage live in campaign-api next to\n   the duty history they are measured against; forwarded as they are. */\n" + "".join(
    f'callQueueRoute.post("/workforce/{p}", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.{m}.bind(callQueue)));\n' for p, m in ROUTES)
CTRL_ANCHOR = '    agentDaySummary(request, response) {\n'
CTRL_BLOCK = "    /* Workforce: forwarded verbatim to campaign-api, which decides reach. */\n" + "".join(
    f'    {m}(request, response) {{\n        return this.forwardToCampaignApi("queue/workforce/{p}", request, response);\n    }}\n' for p, m in ROUTES)
def apply(path, anchor, block, marker, before=False):
    src = path.read_text(encoding="utf-8")
    if marker in src:
        print(f"{path}: already applied")
        return
    if src.count(anchor) != 1:
        raise SystemExit(f"{path}: anchor matched {src.count(anchor)} times, expected 1 (is patch_agent_day_passthrough.py applied?)")
    if CHECK:
        print(f"{path}: would apply")
        return
    path.write_text(src.replace(anchor, block + anchor if before else anchor + block), encoding="utf-8")
    print(f"{path}: applied")
apply(ROUTE_FILE, ROUTE_ANCHOR, ROUTE_BLOCK, '"/workforce/schedule/list"')
apply(CTRL_FILE, CTRL_ANCHOR, CTRL_BLOCK, "workforceScheduleList(request, response)", before=True)
