#!/usr/bin/env python3
"""MCM_CAMPAIGN_TEAM_LEADS_V1 - let the gateway (default-api) forward the new
campaign-api routes.

    python3 patch_gateway.py <campaignRoute.js> --check
    python3 patch_gateway.py <campaignRoute.js> --apply
    python3 patch_gateway.py <campaignRoute.js> --revert

default-api forwards /api/campaign/* to campaign-api route by route (no
catch-all). One insertion, right after the line that registers
POST /join/upsert (an original line; MCM_CAMPAIGN_RULES_V1 inserts before
`exports.default = campaignRoute;`, so the two never touch the same text and
apply / revert in either order):

    POST /api/campaign/members/update        -> campaign-api members/update
    POST /api/campaign/members/move          -> members/move
    POST /api/campaign/members/join-self     -> members/join-self
    POST /api/campaign/lead/reset-attempts   -> lead/reset-attempts
    POST /api/campaign/lead/assign           -> lead/assign
    POST /api/campaign/lead/callback         -> lead/callback
    POST /api/campaign/lead/call-now         -> lead/call-now
    POST /api/campaign/lead/campaign-state   -> lead/campaign-state
    POST /api/campaign/import/list           -> import/list
    POST /api/campaign/dnc/prevented-today   -> dnc/prevented-today

each behind the gateway's AuthMiddleware, forwarding the signed-in identity
the way callbacks/* does, and passing campaign-api's status code through
(403 / 404 / 409 / 422 reach the website as they are). Who may do what is
decided in campaign-api. compliance/report is already forwarded with its
whole body. The anchor must occur exactly once or nothing is written; the
patched file is checked with `node --check` first. --revert takes exactly the
insertion out.
"""
import os
import subprocess
import sys
import tempfile

MARK = "MCM_CAMPAIGN_TEAM_LEADS_V1"
ANCHOR = 'campaignRoute.post("/join/upsert", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.campaignJoinUpsert));\n'
ROUTES = ["members/update", "members/move", "members/join-self", "lead/reset-attempts", "lead/assign",
          "lead/callback", "lead/call-now", "lead/campaign-state", "import/list", "dnc/prevented-today"]

INSERT = r'''/* MCM_CAMPAIGN_TEAM_LEADS_V1 - team changes without a re-save, lead actions, import history, DNC holds today.
   campaign-api decides who may (its own Auth, company and role); the gateway only forwards. */
const McmTeamLeadsApi = require("../services/CampaignApiService");
const McmTeamLeadsResponse = require("../base/ResponseModel");
["members/update", "members/move", "members/join-self", "lead/reset-attempts", "lead/assign", "lead/callback", "lead/call-now", "lead/campaign-state", "import/list", "dnc/prevented-today"].forEach((name) => {
    campaignRoute.post("/" + name, AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
        try {
            const apiResponse = await McmTeamLeadsApi.CampaignApiService.callCampaignApi(name, "POST", request.body, request.auth);
            return response.status(200).json(apiResponse.data);
        }
        catch (error) {
            const isApiError = error instanceof McmTeamLeadsApi.CampaignApiError;
            return response.status(isApiError ? error.statusCode : 500).send(new McmTeamLeadsResponse.ResponseModel({
                success: false,
                error: { message: error && error.message ? error.message : "Unknown error occurred", service: isApiError ? error.service : undefined },
            }));
        }
    }));
});
'''


def parses(text):
    fd, tmp = tempfile.mkstemp(suffix=".js")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(text)
        res = subprocess.run(["node", "--check", tmp], capture_output=True, text=True)
    finally:
        os.unlink(tmp)
    return res.returncode == 0, (res.stderr or "").strip()[:400]


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("--check", "--apply", "--revert"):
        print(__doc__)
        return 2
    path, mode = sys.argv[1], sys.argv[2]
    text = open(path, encoding="utf-8").read()
    if mode == "--revert":
        if MARK not in text:
            print("not patched (%s absent) - nothing to revert" % MARK)
            return 0
        n = text.count(INSERT)
        if n != 1:
            print("STOPPING: the insertion found %d times, expected 1 - cannot take it out exactly" % n)
            return 1
        new = text.replace(INSERT, "", 1)
        ok, err = parses(new)
        if not ok:
            print("STOPPING: the reverted router does not parse: " + err)
            return 1
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(new)
        print("reverted %s (insertion taken out)" % path)
        return 0
    if MARK in text:
        print("already patched (%s present)" % MARK)
        return 0
    n = text.count(ANCHOR)
    if n != 1:
        print("STOPPING: anchor `%s` found %d times, expected 1" % (ANCHOR.strip(), n))
        return 1
    for need in ("AuthMiddleware_1", "responseHelper_1", "../services/CampaignApiService", "../base/ResponseModel"):
        if need not in text:
            print("STOPPING: %s is not in %s - not the file this patch was written for" % (need, path))
            return 1
    for route in ROUTES:
        if '"/' + route + '"' in text:
            print("STOPPING: /%s is already registered here" % route)
            return 1
    new = text.replace(ANCHOR, ANCHOR + INSERT, 1)
    ok, err = parses(new)
    if not ok:
        print("STOPPING: the patched router does not parse: " + err)
        return 1
    if mode == "--check":
        print("would patch %s: 1 insertion (%d forwarded routes), parses" % (path, len(ROUTES)))
        return 0
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(new)
    print("patched %s (1 insertion, parses)" % path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
