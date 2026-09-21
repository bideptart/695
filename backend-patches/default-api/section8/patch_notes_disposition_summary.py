#!/usr/bin/env python3
"""D16 - the one report route the gateway still lacks: notes-disposition/summary.

Dist patch for the deployed default-api (plain tsc output, two files). Measured
on 181, 21 Sep 2026, through the public API: call-script/answers-report 401,
disposition/general-summary 401, disposition/general-single-summary 401 (all
three already live - mcm:disposition-reads:v1), notes-disposition/summary 404,
control call-script/unicorn 404. campaign-api serves the route; the gateway
never had the line, so the wrap-up-codes report always got 404.

Same guard, same error shape and the same style as its deployed siblings.
Idempotent. Each anchor must appear exactly once.

    python3 patch_notes_disposition_summary.py --check <default-api/dist>
    python3 patch_notes_disposition_summary.py --apply <default-api/dist>
"""
import io, os, sys, time

MARK = "MCM_NOTES_DISPOSITION_SUMMARY"
ROUTE_FILE = "routers/campaignRoute.js"
CTRL_FILE = "controllers/Campaign/campaignController.js"

ROUTE_ANCHOR = 'campaignRoute.post("/disposition/general-single-summary", '
ROUTE_LINE = ('/* MCM_NOTES_DISPOSITION_SUMMARY: the wrap-up-codes read campaign-api already serves. */\n'
              'campaignRoute.post("/notes-disposition/summary", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("campaign.action.summary", mcmShadow), (0, responseHelper_1.catchErrors)(campaign.notesDispositionSummary));\n')

CTRL_ANCHOR = "        this.dispositionGeneralSingleSummary = (request, response) => __awaiter(this, void 0, void 0, function* () {\n"
CTRL_METHOD = '''        /* MCM_NOTES_DISPOSITION_SUMMARY */
        this.notesDispositionSummary = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("notes-disposition/summary", "POST", request.body || {}, req);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof CampaignApiService_1.CampaignApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof CampaignApiService_1.CampaignApiError ? error.service : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: { message, service },
                }));
            }
        });
'''


def main(argv):
    if len(argv) != 3 or argv[1] not in ("--check", "--apply"):
        print(__doc__); return 2
    mode, dist = argv[1], argv[2]
    rp, cp = os.path.join(dist, ROUTE_FILE), os.path.join(dist, CTRL_FILE)
    r, c = io.open(rp, encoding="utf-8").read(), io.open(cp, encoding="utf-8").read()
    if MARK in r and MARK in c:
        print("already applied"); return 0
    if MARK in r or MARK in c:
        print("HALF APPLIED - one file carries the mark and the other does not; stop and look"); return 3
    # the route goes in front of the line that starts with the anchor; that line must be unique
    lines = [l for l in r.splitlines(True) if l.startswith(ROUTE_ANCHOR)]
    if len(lines) != 1:
        print(f"route anchor line found {len(lines)} times, expected 1"); return 2
    if c.count(CTRL_ANCHOR) != 1:
        print(f"controller anchor found {c.count(CTRL_ANCHOR)} times, expected 1"); return 2
    if mode == "--check":
        print("check ok: both anchors found once; nothing written"); return 0
    stamp = time.strftime("%Y%m%d-%H%M%S")
    for path, text in ((rp, r), (cp, c)):
        io.open(f"{path}.bak-notes-disposition-summary-{stamp}", "w", encoding="utf-8").write(text)
    io.open(rp, "w", encoding="utf-8").write(r.replace(lines[0], ROUTE_LINE + lines[0]))
    io.open(cp, "w", encoding="utf-8").write(c.replace(CTRL_ANCHOR, CTRL_METHOD + CTRL_ANCHOR))
    print(f"applied; backups: *.bak-notes-disposition-summary-{stamp}"); return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
