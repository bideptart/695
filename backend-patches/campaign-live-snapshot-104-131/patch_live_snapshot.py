#!/usr/bin/env python3
"""default-api: forward POST /api/campaign/live/snapshot to campaign-api (live campaign monitor).

campaign-api on 104.131.68.96 serves `live/snapshot` (Auth, company from headers), but the
default-api gateway there has no route for it, so the portal's live campaign monitor gets
404 on every poll (23 of 36 real calls 25-26 Sep; the rest were 429/204). 104.194.8.181
added this exact route on 13 Sep for the same symptom (its comment: 379 polls, 0 successes).

Ported from 181's routers/campaignRoute.js with one difference: 181 wrapped it in
RequirePermission("campaign.action.summary", { mode: "report" }) — report mode logs and never
blocks, and the PermissionGuard shadow layer (MCM_PERM_SHADOW_V2) is not on this host. The
effective check on 181 was AuthMiddleware, and that is what this route carries.

--check is the DEFAULT. --apply writes, with a .bak alongside.   [--root DIST]
"""
import hashlib, io, os, subprocess, sys, time
REL = "routers/campaignRoute.js"
MARK = "mcm:campaign-live-snapshot:v1"
KNOWN_MD5 = "81714dfddb69ab293a300fa8ed27114a"   # 104.131.68.96, 2026-09-25 12:24:52Z
ANCHOR = "exports.default = campaignRoute;"
NEEDS = ['const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));',
         'const responseHelper_1 = require("../helpers/responseHelper");']
INSERT = '''/* mcm:campaign-live-snapshot:v1 — the live campaign monitor. campaign-api serves
   live/snapshot (Auth, company from the forwarded identity); the gateway only forwards.
   Ported from 104.194.8.181 (added there 2026-09-13), where RequirePermission ran in
   report mode and never blocked, so AuthMiddleware was the effective check. */
const McmLiveSnapshotApi = require("../services/CampaignApiService");
const McmLiveSnapshotResponse = require("../base/ResponseModel");
campaignRoute.post("/live/snapshot", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
    try {
        const apiResponse = await McmLiveSnapshotApi.CampaignApiService.callCampaignApi("live/snapshot", "POST", request.body, request.auth);
        return response.status(200).json(apiResponse.data);
    }
    catch (error) {
        const isApiError = error instanceof McmLiveSnapshotApi.CampaignApiError;
        return response.status(isApiError ? error.statusCode : 500).send(new McmLiveSnapshotResponse.ResponseModel({
            success: false,
            error: { message: error && error.message ? error.message : "Unknown error occurred", service: isApiError ? error.service : undefined },
        }));
    }
}));
'''
def md5(t): return hashlib.md5(t.encode("utf-8")).hexdigest()
def main(argv):
    apply_it = "--apply" in argv
    root = argv[argv.index("--root") + 1] if "--root" in argv else "/var/www/prod/default-api/dist"
    target = os.path.join(root, REL); original = io.open(target, encoding="utf-8").read()
    print("target      : %s\nmd5 before  : %s%s" % (target, md5(original), "" if md5(original) == KNOWN_MD5 else "  (anchors decide)"))
    if MARK in original: print("ALREADY APPLIED"); return 0
    problems = []
    if original.count(ANCHOR) != 1: problems.append("anchor %r found %d times" % (ANCHOR, original.count(ANCHOR)))
    for n in NEEDS:
        if n not in original: problems.append("missing binding %s" % n[:60])
    if '"/live/snapshot"' in original: problems.append("a /live/snapshot route already exists without the marker")
    for f in ("services/CampaignApiService.js", "base/ResponseModel.js"):
        if not os.path.exists(os.path.join(root, f)): problems.append("missing module %s" % f)
    if problems:
        print("REFUSED — nothing written:"); [print("  - " + p) for p in problems]; return 2
    patched = original.replace(ANCHOR, INSERT + ANCHOR, 1)
    assert patched.replace(INSERT, "", 1) == original
    tmp = os.path.join(root, "routers", ".mcm-check-%d.js" % os.getpid())
    io.open(tmp, "w", encoding="utf-8").write(patched)
    ok = subprocess.run(["node", "--check", tmp], capture_output=True).returncode == 0; os.unlink(tmp)
    print("node --check: %s" % ("PASS" if ok else "FAIL"))
    if not ok: return 2
    if not apply_it: print("md5 after   : %s (predicted)\nCHECK ONLY — nothing written." % md5(patched)); return 0
    backup = "%s.bak-livesnapshot-%s" % (target, time.strftime("%Y%m%d-%H%M%S"))
    io.open(backup, "w", encoding="utf-8").write(original); io.open(target, "w", encoding="utf-8").write(patched)
    print("APPLIED\nbackup      : %s\nmd5 after   : %s" % (backup, md5(io.open(target, encoding="utf-8").read()))); return 0
if __name__ == "__main__": sys.exit(main(sys.argv[1:]))
