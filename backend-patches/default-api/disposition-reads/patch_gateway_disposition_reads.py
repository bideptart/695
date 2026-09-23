#!/usr/bin/env python3
"""CC-2 + CC-3 + CC-14: the default-api gateway lines that let the browser reach
four campaign-api reads.

The browser only ever talks to default-api (api2.mycountrymobile.com). campaign-api
is not public. So a read that exists in campaign-api and has no line here is dead
to the screen. That single cause accounts for all three items:

  CC-2   disposition/general-summary, general-single-summary  — absent from BOTH tiers
  CC-3   notes-disposition/summary                            — new read, new line
  CC-14  call-script/answers-report                           — ALREADY LIVE in
         campaign-api, never written down here, so Performance > Reports >
         Script Answers has been calling nothing.

A full diff of the two route tables (19 Sep, both read from 181) found 13 of
campaign-api's 100 routes with no gateway line. Only two of those are called by a
real screen: call-script/answers-report (fixed here) and
queue/agent/duty/idle-settings (NOT fixed — it is a WRITE, and it is reported in
docs/BUILD-CC2-CC3.md for the owner).

Four files, all read from the RUNNING tree on 104.194.8.181 ("181"):

  controllers/Campaign/campaignController.js      + dispositionGeneralSummary
                                                  + dispositionGeneralSingleSummary
                                                  + callScriptAnswersReport
  routers/campaignRoute.js                        + 3 POST routes
  controllers/CallQueue/CallQueueControllerNew.js + summaryCallNotesDisposition
  routers/callQueueRoute.js                       + 1 POST route

Idempotent: the marker is checked per file, every anchor is asserted to occur
EXACTLY once, and a second run prints ALREADY APPLIED with unchanged md5s.

--check is the DEFAULT and writes nothing. Writing requires --apply.
(Board P0-21.)

    python3 patch_gateway_disposition_reads.py
    python3 patch_gateway_disposition_reads.py --apply
    python3 patch_gateway_disposition_reads.py --apply --root /var/www/prod/default-api/dist
"""
import hashlib
import io
import os
import subprocess
import sys
import time

DEFAULT_ROOT = "/var/www/prod/default-api/dist"
MARK = "mcm:disposition-reads:v1"

# md5s of the four live files as read from 181 on 19 Sep 2026. A difference is
# reported, not refused — the anchors decide.
KNOWN_MD5 = {
    "controllers/Campaign/campaignController.js": "04c6b8fb599985e1f5d9491571bfce21",
    "routers/campaignRoute.js": "c9c898b8a52e22098e52e99c53c200ba",
    "controllers/CallQueue/CallQueueControllerNew.js": "11c12c8ab508b9b55ede9ab5ad5d91bb",
    "routers/callQueueRoute.js": "9cfae47f4c56daed47ef9f4da2153618",
}

# A string that must be in NONE of the files, so a zero from a search means something.
CONTROL_ABSENT = "zzz_not_a_real_marker_mcm"

# --- campaignController.js ----------------------------------------------------

CTRL_ANCHOR = "        this.dispositionDelete = (request, response) => __awaiter(this, void 0, void 0, function* () {"

CTRL_INSERT = """        /* mcm:disposition-reads:v1 — CC-14. Script Answers (Performance > Reports)
           calls /api/campaign/call-script/answers-report. campaign-api HAS that
           route and has had it for some time; this gateway never had the line, so
           the report has been dead for the same reason Disposition Logs was.
           One forward, in the same shape as callScriptList next door. */
        this.callScriptAnswersReport = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("call-script/answers-report", "POST", request.body || {}, req);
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
        /* mcm:disposition-reads:v1 — Disposition Logs (src/pages/auto-dialer/disposition-logs)
           was routed against these two endpoints and nothing answered them. Plain
           forwards to campaign-api, in the same shape as dispositionList above;
           campaign-api scopes both to the caller's company. */
        this.dispositionGeneralSummary = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("disposition/general-summary", "POST", request.body || {}, req);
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
        this.dispositionGeneralSingleSummary = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("disposition/general-single-summary", "POST", request.body || {}, req);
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
"""

# --- campaignRoute.js ---------------------------------------------------------

CAMP_ROUTE_ANCHOR = 'campaignRoute.post("/disposition/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.dispositionList));'

CAMP_ROUTE_INSERT = """
/* mcm:disposition-reads:v1 — the two reads the Disposition Logs screen has always
   called. The old commented-out lines a few screens down are the PREVIOUS
   generation of this router (validate(...) + auth + controller names that no
   longer exist in this bundle); they are not these routes switched off, and
   uncommenting them would reference undefined controller methods. */
campaignRoute.post("/disposition/general-summary", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("campaign.action.summary", mcmShadow), (0, responseHelper_1.catchErrors)(campaign.dispositionGeneralSummary));
campaignRoute.post("/disposition/general-single-summary", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("campaign.action.summary", mcmShadow), (0, responseHelper_1.catchErrors)(campaign.dispositionGeneralSingleSummary));
/* mcm:disposition-reads:v1 — CC-14. The line this gateway never had. campaign-api
   already serves call-script/answers-report; the sibling call-script/list,
   /detail, /upsert and /delete lines above are the control that proves a
   call-script route reaches it perfectly well once it is written down. */
campaignRoute.post("/call-script/answers-report", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("campaign.action.summary", mcmShadow), (0, responseHelper_1.catchErrors)(campaign.callScriptAnswersReport));"""

# --- CallQueueControllerNew.js ------------------------------------------------

QCTRL_ANCHOR = "    listCallNotesDisposition(request, response) {"

QCTRL_INSERT = """    /* mcm:disposition-reads:v1 — wrap-up code usage per queue. The existing
       notes/list next door can only answer for one exact contactPhone (its
       validator REQUIRES `phone`), so it can never say what a queue's codes
       were. This one can. */
    summaryCallNotesDisposition(request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("notes-disposition/summary", "POST", request.body || {}, req);
                return response.status(200).json(campaignApiResponse.data);
            }
            catch (error) {
                if (error instanceof CampaignApiService_1.CampaignApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
    }
"""

# --- callQueueRoute.js --------------------------------------------------------

QROUTE_ANCHOR = 'callQueueRoute.post("/notes/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.listCallNotesDisposition));'

QROUTE_INSERT = """
/* mcm:disposition-reads:v1 — read the queue's wrap-up codes back. */
callQueueRoute.post("/notes-disposition/summary", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.summaryCallNotesDisposition));"""


# One entry per file: (relative path, [(anchor, insert, before_or_after), ...])
PLAN = [
    ("controllers/Campaign/campaignController.js", [(CTRL_ANCHOR, CTRL_INSERT, "before")]),
    ("routers/campaignRoute.js", [(CAMP_ROUTE_ANCHOR, CAMP_ROUTE_INSERT, "after")]),
    ("controllers/CallQueue/CallQueueControllerNew.js", [(QCTRL_ANCHOR, QCTRL_INSERT, "before")]),
    ("routers/callQueueRoute.js", [(QROUTE_ANCHOR, QROUTE_INSERT, "after")]),
]


def node_check(text, name):
    import tempfile
    fd, p = tempfile.mkstemp(suffix=".js")
    try:
        with io.open(fd, "w", encoding="utf-8") as fh:
            fh.write(text)
        r = subprocess.run(["node", "--check", p], capture_output=True, text=True)
        return r.returncode == 0, (r.stderr or r.stdout).strip()
    finally:
        os.unlink(p)


def main(argv):
    apply_it = "--apply" in argv
    root = DEFAULT_ROOT
    if "--root" in argv:
        root = argv[argv.index("--root") + 1]

    print("root        : %s" % root)
    print("mode        : %s" % ("APPLY" if apply_it else "CHECK (default; nothing is written)"))

    planned = []      # (path, original, patched, md5_before, md5_after)
    already = []
    problems = []

    for rel, edits in PLAN:
        path = os.path.join(root, rel)
        if not os.path.exists(path):
            problems.append("%s: missing" % rel)
            continue
        original = io.open(path, encoding="utf-8").read()
        md5_before = hashlib.md5(original.encode("utf-8")).hexdigest()
        note = "" if KNOWN_MD5.get(rel) == md5_before else "  (differs from the file this was written against — anchors decide)"
        print("  %-48s %s%s" % (rel, md5_before, note))

        if CONTROL_ABSENT in original:
            problems.append("%s: the control string is present, so a zero proves nothing" % rel)

        if MARK in original:
            already.append(rel)
            continue

        text = original
        for anchor, insert, where in edits:
            n = text.count(anchor)
            if n != 1:
                problems.append("%s: anchor expected exactly once, found %d -> %s" % (rel, n, anchor[:70]))
                continue
            text = text.replace(anchor, (insert + anchor) if where == "before" else (anchor + insert), 1)

        if MARK not in text:
            problems.append("%s: the marker is not in the patched text" % rel)
            continue

        okay, err = node_check(text, rel)
        if not okay:
            problems.append("%s: node --check FAILED -> %s" % (rel, err.splitlines()[0] if err else "?"))
            continue

        planned.append((path, rel, original, text, md5_before, hashlib.md5(text.encode("utf-8")).hexdigest()))

    if already:
        print("ALREADY APPLIED in: %s" % ", ".join(already))
    if problems:
        print("REFUSED — nothing written:")
        for p in problems:
            print("  - %s" % p)
        return 2
    if not planned:
        print("Nothing to do: every file already carries the marker; md5s unchanged.")
        return 0

    print("node --check: PASS on all %d files to be written" % len(planned))
    if not apply_it:
        for _, rel, _, _, b, a in planned:
            print("  %-48s %s -> %s (predicted)" % (rel, b, a))
        print("CHECK ONLY — nothing written. Re-run with --apply to write.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    bad = 0
    for path, rel, original, text, b, a in planned:
        backup = "%s.bak-dispositionreads-%s" % (path, stamp)
        # Backup and rewrite in the same operation.
        io.open(backup, "w", encoding="utf-8").write(original)
        io.open(path, "w", encoding="utf-8").write(text)
        got = hashlib.md5(io.open(path, encoding="utf-8").read().encode("utf-8")).hexdigest()
        flag = "" if got == a else "  MISMATCH against prediction"
        if got != a:
            bad += 1
        print("  wrote %-42s %s -> %s%s" % (rel, b, got, flag))
        print("        backup: %s" % backup)
    print("APPLIED" if not bad else "APPLIED WITH MISMATCHES — check before reloading")
    return 0 if not bad else 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
