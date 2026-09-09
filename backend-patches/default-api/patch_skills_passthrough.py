"""Forward every /api/campaign/skills/* call to campaign-api.

Applied to the COMPILED dist on the gateway (api2 / default-api):
    dist/routers/campaignRoute.js
    dist/controllers/Campaign/campaignController.js

Why
---
The gateway hand-lists every campaign route. Routing skills (the catalogue
and each person's 1-5 star rating) are served by campaign-api under
/api/v1/campaign/skills/*; without a gateway line the website gets a 404.
One wildcard passthrough covers all of them, any verb, so the next skills
endpoint needs no gateway change.

Source of truth: default-api branch feat/campaign-calling-rules-passthrough,
src/routers/campaignRoute.ts + src/controllers/Campaign/campaignController.ts
(skillsPassthrough). The blocks below are that source compiled by tsc.

Usage
-----
    cd /path/to/default-api
    python3 patch_skills_passthrough.py            # applies, idempotent
    python3 patch_skills_passthrough.py --check    # reports, changes nothing
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent if len(sys.argv) < 3 else Path(sys.argv[2])
CHECK = "--check" in sys.argv

ROUTE_FILE = Path("dist/routers/campaignRoute.js")
CTRL_FILE = Path("dist/controllers/Campaign/campaignController.js")

ROUTE_ANCHOR = 'campaignRoute.delete("/disposition/delete", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.dispositionDelete));\n'
ROUTE_BLOCK = '''/* Routing skills (catalogue + per-person star ratings) live in campaign-api;
   one passthrough carries every skills/* call so a new endpoint there needs
   no new line here. */
campaignRoute.all("/skills/*", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.skillsPassthrough));
'''

CTRL_ANCHOR = '        this.dispositionDelete = (request, response) => __awaiter(this, void 0, void 0, function* () {\n'
CTRL_BLOCK = '''        /* Every /api/campaign/skills/* call, any verb, forwarded as-is to
           campaign-api. */
        this.skillsPassthrough = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const req = request.auth;
                const endpoint = `skills/${String((_a = request.params[0]) !== null && _a !== void 0 ? _a : "").replace(/^\\/+/, "")}`;
                let requestBody = request.body;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi(endpoint, request.method.toUpperCase(), requestBody, // Data if it's a POST request
                req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
'''


def patch(path: Path, anchor: str, block: str, marker: str, after: bool) -> str:
    text = path.read_text()
    if marker in text:
        return "already applied"
    if anchor not in text:
        return "ANCHOR NOT FOUND - not touched"
    if CHECK:
        return "would apply"
    new = text.replace(anchor, (anchor + block) if after else (block + anchor), 1)
    path.write_text(new)
    return "applied"


def main() -> int:
    base = Path.cwd()
    results = {
        str(ROUTE_FILE): patch(base / ROUTE_FILE, ROUTE_ANCHOR, ROUTE_BLOCK, 'campaignRoute.all("/skills/*"', after=True),
        str(CTRL_FILE): patch(base / CTRL_FILE, CTRL_ANCHOR, CTRL_BLOCK, "this.skillsPassthrough", after=False),
    }
    bad = 0
    for name, result in results.items():
        print(f"{name}: {result}")
        if "NOT FOUND" in result:
            bad = 1
    return bad


if __name__ == "__main__":
    sys.exit(main())
