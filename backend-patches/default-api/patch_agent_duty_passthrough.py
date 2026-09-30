"""Forward /api/call-queue/agent/duty and /agent/duty/list to campaign-api.

Applied to the COMPILED dist on the gateway (api2 / default-api):
    dist/routers/callQueueRoute.js
    dist/controllers/CallQueue/CallQueueControllerNew.js

Source of truth: default-api src/routers/callQueueRoute.ts and
src/controllers/CallQueue/CallQueueControllerNew.ts (setAgentDuty, listAgentDuty,
forwardToCampaignApi). The blocks below are that source as tsc emits it,
shaped like the existing setAgentQueueStatus forwarder next to them.

Usage:  cd /var/www/prod/default-api && python3 patch_agent_duty_passthrough.py [--check]
"""
import sys
from pathlib import Path

ROOT = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(".")
CHECK = "--check" in sys.argv
ROUTE_FILE = ROOT / "dist/routers/callQueueRoute.js"
CTRL_FILE = ROOT / "dist/controllers/CallQueue/CallQueueControllerNew.js"

ROUTE_ANCHOR = 'callQueueRoute.post("/agent/status", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.setAgentQueueStatus));\n'
ROUTE_BLOCK = '''/* The duty axis (on duty / on break / off duty) lives in campaign-api;
   both calls are forwarded as they are. */
callQueueRoute.post("/agent/duty", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.setAgentDuty));
callQueueRoute.post("/agent/duty/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.listAgentDuty));
'''
CTRL_ANCHOR = '    setAgentQueueStatus(request, response) {\n'
CTRL_BLOCK = '''    /* Duty (start / break / end shift, ready again) and the duty list: forwarded
       verbatim to campaign-api, which owns the queue-agent rows. */
    setAgentDuty(request, response) {
        return this.forwardToCampaignApi("queue/agent/duty", request, response);
    }
    listAgentDuty(request, response) {
        return this.forwardToCampaignApi("queue/agent/duty/list", request, response);
    }
    forwardToCampaignApi(path, request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi(path, "POST", request.body, req);
                return response.status(200).json(campaignApiResponse.data);
            }
            catch (error) {
                if (error instanceof CampaignApiService_1.CampaignApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({ success: false, error: { message: error === null || error === void 0 ? void 0 : error.message, service: error === null || error === void 0 ? void 0 : error.service } }));
                }
                return response.status(500).send(new ResponseModel_1.ResponseModel({ success: false, error: { message: `${error === null || error === void 0 ? void 0 : error.message}` } }));
            }
        });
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
        raise SystemExit(f"{path}: anchor matched {src.count(anchor)} times, expected 1")
    if CHECK:
        print(f"{path}: would apply")
        return
    path.write_text(src.replace(anchor, block + anchor if before else anchor + block), encoding="utf-8")
    print(f"{path}: applied")


apply(ROUTE_FILE, ROUTE_ANCHOR, ROUTE_BLOCK, '"/agent/duty"')
apply(CTRL_FILE, CTRL_ANCHOR, CTRL_BLOCK, "setAgentDuty(request, response)", before=True)
