"""Forward /api/call-queue/agent-day/{summary,intervals,breaks,preview} to campaign-api.

Applied to the COMPILED dist on the gateway (api2 / default-api):
    dist/routers/callQueueRoute.js
    dist/controllers/CallQueue/CallQueueControllerNew.js

Source of truth: default-api src/routers/callQueueRoute.ts and
src/controllers/CallQueue/CallQueueControllerNew.ts (agentDaySummary,
agentDayIntervals, agentDayBreaks, agentDayPreview), delivered as
stage4-agent-day-passthrough.src.patch next to this file. The blocks below
are that source as tsc emits it, shaped like the duty forwarders next to them
(patch_agent_duty_passthrough.py must already be applied: the controller
block reuses its forwardToCampaignApi).

Usage:  cd /var/www/prod/default-api && python3 patch_agent_day_passthrough.py [--check] [ROOT]
"""
import sys
from pathlib import Path

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
ROOT = Path(ARGS[0]) if ARGS else Path(".")
CHECK = "--check" in sys.argv
ROUTE_FILE = ROOT / "dist/routers/callQueueRoute.js"
CTRL_FILE = ROOT / "dist/controllers/CallQueue/CallQueueControllerNew.js"

# Anchored on the notes route (inserted before it) so it lands after the duty
# routes whatever shape the roles-stage patch gives them. Permission: the live
# dist has no workday guard yet, so the gateway only authenticates;
# campaign-api's RequirePermission("reports.agents.view") decides, and scopes
# an agent to their own day.
ROUTE_ANCHOR = 'callQueueRoute.post("/notes-disposition/save", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.saveCallNotesDisposition));\n'
ROUTE_BLOCK = '''/* Agent-day reports (where each person's day went, half-hour intervals, every
   break, preview figures per campaign) are read from the duty history by
   campaign-api; forwarded as they are. */
callQueueRoute.post("/agent-day/summary", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.agentDaySummary));
callQueueRoute.post("/agent-day/intervals", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.agentDayIntervals));
callQueueRoute.post("/agent-day/breaks", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.agentDayBreaks));
callQueueRoute.post("/agent-day/preview", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.agentDayPreview));
'''
CTRL_ANCHOR = '    forwardToCampaignApi(path, request, response) {\n'
CTRL_BLOCK = '''    /* Agent-day reports: forwarded verbatim to campaign-api, which holds the
       duty history. campaign-api decides who may read what (an agent sees
       their own day only). */
    agentDaySummary(request, response) {
        return this.forwardToCampaignApi("queue/agent-day/summary", request, response);
    }
    agentDayIntervals(request, response) {
        return this.forwardToCampaignApi("queue/agent-day/intervals", request, response);
    }
    agentDayBreaks(request, response) {
        return this.forwardToCampaignApi("queue/agent-day/breaks", request, response);
    }
    agentDayPreview(request, response) {
        return this.forwardToCampaignApi("queue/agent-day/preview", request, response);
    }
'''


def apply(path, anchor, block, marker, before=False):
    """Insert `block` after the anchor line (or before it, for a method that
    must sit beside its neighbour rather than inside it)."""
    src = path.read_text(encoding="utf-8")
    if marker in src:
        print(f"{path}: already applied")
        return
    if src.count(anchor) != 1:
        raise SystemExit(f"{path}: anchor matched {src.count(anchor)} times, expected 1 (is patch_agent_duty_passthrough.py applied?)")
    if CHECK:
        print(f"{path}: would apply")
        return
    path.write_text(src.replace(anchor, block + anchor if before else anchor + block), encoding="utf-8")
    print(f"{path}: applied")


apply(ROUTE_FILE, ROUTE_ANCHOR, ROUTE_BLOCK, '"/agent-day/summary"', before=True)
apply(CTRL_FILE, CTRL_ANCHOR, CTRL_BLOCK, "agentDaySummary(request, response)", before=True)
