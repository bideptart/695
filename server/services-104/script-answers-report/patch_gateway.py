#!/usr/bin/env python3
"""MCM_SCRIPT_ANSWERS_REPORT_V1 - let the gateway (default-api) forward
POST /api/campaign/call-script/answers to campaign-api.

    python3 patch_gateway.py <campaignRoute.js> --check
    python3 patch_gateway.py <campaignRoute.js> --apply

default-api forwards /api/campaign/* route by route, so a new campaign-api
route is unreachable from the website until it is named here. One insertion,
just before `exports.default = campaignRoute;`, behind the gateway's
AuthMiddleware, forwarding the signed-in identity like every campaign route.
Who may read what is decided in campaign-api. The anchor must occur exactly
once; the patched file is checked with `node --check` before it is written.
"""
import os
import subprocess
import sys
import tempfile

MARK = "MCM_SCRIPT_ANSWERS_REPORT_V1"
ANCHOR = "exports.default = campaignRoute;"

INSERT = r'''/* MCM_SCRIPT_ANSWERS_REPORT_V1 - Call scripts › Answers and the Leads drawer read the saved script answers.
   campaign-api decides who may read what (its own Auth, company and role); the gateway only forwards. */
const McmScriptAnswersApi = require("../services/CampaignApiService");
const McmScriptAnswersResponse = require("../base/ResponseModel");
campaignRoute.post("/call-script/answers", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
    try {
        const apiResponse = await McmScriptAnswersApi.CampaignApiService.callCampaignApi("call-script/answers", "POST", request.body, request.auth);
        return response.status(200).json(apiResponse.data);
    }
    catch (error) {
        const isApiError = error instanceof McmScriptAnswersApi.CampaignApiError;
        return response.status(isApiError ? error.statusCode : 500).send(new McmScriptAnswersResponse.ResponseModel({
            success: false,
            error: { message: error && error.message ? error.message : "Unknown error occurred", service: isApiError ? error.service : undefined },
        }));
    }
}));
'''


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("--check", "--apply"):
        print(__doc__)
        return 2
    path, mode = sys.argv[1], sys.argv[2]
    text = open(path, encoding="utf-8").read()
    if MARK in text:
        print("already patched (%s present)" % MARK)
        return 0
    n = text.count(ANCHOR)
    if n != 1:
        print("STOPPING: anchor `%s` found %d times, expected 1" % (ANCHOR, n))
        return 1
    for need in ("AuthMiddleware_1", "responseHelper_1", "../services/CampaignApiService", "../base/ResponseModel"):
        if need not in text:
            print("STOPPING: %s is not in %s - not the file this patch was written for" % (need, path))
            return 1
    if '"/call-script/answers"' in text:
        print("STOPPING: a /call-script/answers route is already registered here")
        return 1
    new = text.replace(ANCHOR, INSERT + ANCHOR, 1)
    fd, tmp = tempfile.mkstemp(suffix=".js")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(new)
        res = subprocess.run(["node", "--check", tmp], capture_output=True, text=True)
    finally:
        os.unlink(tmp)
    if res.returncode != 0:
        print("STOPPING: the patched router does not parse: " + (res.stderr or "").strip()[:400])
        return 1
    if mode == "--check":
        print("would patch %s: 1 insertion (1 forwarded route), parses" % path)
        return 0
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(new)
    print("patched %s (1 insertion, parses)" % path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
