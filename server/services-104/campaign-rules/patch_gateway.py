#!/usr/bin/env python3
"""MCM_CAMPAIGN_RULES_V1 - let the gateway (default-api) forward the do-not-call
routes the website could not reach.

    python3 patch_gateway.py <campaignRoute.js> --check
    python3 patch_gateway.py <campaignRoute.js> --apply
    python3 patch_gateway.py <campaignRoute.js> --revert

default-api forwards /api/campaign/* to campaign-api route by route (no
catch-all), so a campaign-api route is unreachable from the website until it
is named here. One insertion, just before `exports.default = campaignRoute;`:

    POST /api/campaign/dnc/removal-log/list  -> campaign-api dnc/removal-log/list
    POST /api/campaign/dnc/stats             -> campaign-api dnc/stats
    POST /api/campaign/dnc/sync-ftc          -> campaign-api dnc/sync-ftc

each behind the gateway's AuthMiddleware, forwarding the signed-in identity
the same way live/snapshot and callbacks/* do. Who may do what (company scope,
owner / supervisor for the registry sync) is decided in campaign-api. The
existing dnc/add, dnc/list and dnc/remove forwarders already pass the whole
body, so the new request fields reach campaign-api without a change here.

The anchor must occur exactly once or nothing is written; the patched file is
checked with `node --check` before it is written. --revert takes exactly the
insertion out.
"""
import os
import subprocess
import sys
import tempfile

MARK = "MCM_CAMPAIGN_RULES_V1"
ANCHOR = "exports.default = campaignRoute;"

INSERT = r'''/* MCM_CAMPAIGN_RULES_V1 - do-not-call: removal log, figures, and the national-registry sync.
   campaign-api decides who may (its own Auth, company and role); the gateway only forwards. */
const McmRulesApi = require("../services/CampaignApiService");
const McmRulesResponse = require("../base/ResponseModel");
["dnc/removal-log/list", "dnc/stats", "dnc/sync-ftc"].forEach((name) => {
    campaignRoute.post("/" + name, AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
        try {
            const apiResponse = await McmRulesApi.CampaignApiService.callCampaignApi(name, "POST", request.body, request.auth);
            return response.status(200).json(apiResponse.data);
        }
        catch (error) {
            const isApiError = error instanceof McmRulesApi.CampaignApiError;
            return response.status(isApiError ? error.statusCode : 500).send(new McmRulesResponse.ResponseModel({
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
        print("STOPPING: anchor `%s` found %d times, expected 1" % (ANCHOR, n))
        return 1
    for need in ("AuthMiddleware_1", "responseHelper_1", "../services/CampaignApiService", "../base/ResponseModel"):
        if need not in text:
            print("STOPPING: %s is not in %s - not the file this patch was written for" % (need, path))
            return 1
    for route in ('"/dnc/removal-log', '"/dnc/stats"', '"/dnc/sync-ftc"'):
        if route in text:
            print("STOPPING: %s is already registered here" % route)
            return 1
    new = text.replace(ANCHOR, INSERT + ANCHOR, 1)
    ok, err = parses(new)
    if not ok:
        print("STOPPING: the patched router does not parse: " + err)
        return 1
    if mode == "--check":
        print("would patch %s: 1 insertion (3 forwarded routes), parses" % path)
        return 0
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(new)
    print("patched %s (1 insertion, parses)" % path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
