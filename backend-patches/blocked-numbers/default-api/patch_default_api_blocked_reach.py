#!/usr/bin/env python3
"""Reach on the block list: who may block for which numbers (v2 of the
blocked-numbers gateway patch; needs v1 applied first).

  * dist/lib/blockReach.js      (new) reach calculator + gate
  * dist/lib/blockedNumbers.js  (replaced) shared-line matching for texts
  * dist/routers/contactRoute.js  POST /api/contact/blocked/reach; /blocked/add gated by reach
  * dist/controllers/SmsController.js  blockFor(..., SMS_DST_ADDR)

    python3 patch_default_api_blocked_reach.py            # dry run
    python3 patch_default_api_blocked_reach.py --apply    # backup + write + copy libs; then pm2 reload default-api
"""
import hashlib, os, shutil, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.environ.get("DIST", "/var/www/prod/default-api/dist")
MARK_V2 = "/* blocked list reach, 2026-09-10 v2 */"

ROUTE_OLD = '''/* blocked list (Directory > Blocked), 2026-09-10 */
for (const action of ["list", "add", "update", "remove"]) {
    contactRoute.post(`/blocked/${action}`, AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
        const apiResponse = await ContactApiService_phones.ContactApiService.callContactApi(`contact/blocked/${action}`, "POST", request.body, request.auth);
        return response.status((apiResponse && apiResponse.status) || 200).json(apiResponse.data);
    }));
}
'''
ROUTE_NEW = MARK_V2 + '''
const blockReach_1 = require("../lib/blockReach");
for (const action of ["list", "update", "remove"]) {
    contactRoute.post(`/blocked/${action}`, AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
        const apiResponse = await ContactApiService_phones.ContactApiService.callContactApi(`contact/blocked/${action}`, "POST", request.body, request.auth);
        return response.status((apiResponse && apiResponse.status) || 200).json(apiResponse.data);
    }));
}
contactRoute.post("/blocked/reach", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
    return response.status(200).json({ success: true, data: await (0, blockReach_1.blockReachFor)(request.auth) });
}));
contactRoute.post("/blocked/add", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
    const line = String((request.body && request.body.line) || "personal");
    if (line === "company" || line === "shared") {
        const verdict = (0, blockReach_1.reachAllows)(await (0, blockReach_1.blockReachFor)(request.auth), line, request.body && request.body.dids);
        if (!verdict.ok)
            return response.status(403).json({ success: false, error: { message: verdict.message } });
    }
    const apiResponse = await ContactApiService_phones.ContactApiService.callContactApi("contact/blocked/add", "POST", request.body, request.auth);
    return response.status((apiResponse && apiResponse.status) || 200).json(apiResponse.data);
}));
'''
SMS_OLD = '''const block = dbName ? yield (0, blockedNumbers_1.blockFor)(dbName, companyUuid, decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_SRC_ADDR, String((owner === null || owner === void 0 ? void 0 : owner.uuid) || "")) : null;'''
SMS_NEW = '''const block = dbName ? yield (0, blockedNumbers_1.blockFor)(dbName, companyUuid, decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_SRC_ADDR, String((owner === null || owner === void 0 ? void 0 : owner.uuid) || ""), decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_DST_ADDR) : null;'''


def md5(p):
    return hashlib.md5(open(p, "rb").read()).hexdigest()


def main():
    apply = "--apply" in sys.argv
    route = os.path.join(DIST, "routers", "contactRoute.js")
    sms = os.path.join(DIST, "controllers", "SmsController.js")
    rsrc = open(route).read(); ssrc = open(sms).read()
    plans = []
    if MARK_V2 in rsrc:
        print(route, "already patched")
    else:
        if rsrc.count(ROUTE_OLD) != 1: raise SystemExit("contactRoute v1 block found %d times" % rsrc.count(ROUTE_OLD))
        plans.append((route, rsrc.replace(ROUTE_OLD, ROUTE_NEW), "blocked-reach"))
    if SMS_NEW in ssrc:
        print(sms, "already patched")
    else:
        if ssrc.count(SMS_OLD) != 1: raise SystemExit("SmsController blockFor line found %d times" % ssrc.count(SMS_OLD))
        plans.append((sms, ssrc.replace(SMS_OLD, SMS_NEW), "blocked-shared-sms"))
    for path, _, tag in plans: print(path, "would patch (md5 %s)" % md5(path))
    print("libs: blockReach.js (new), blockedNumbers.js (replace)")
    if not apply:
        print("dry run; add --apply"); return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    for name in ("blockReach.js", "blockedNumbers.js"):
        dst = os.path.join(DIST, "lib", name)
        if os.path.exists(dst): shutil.copy2(dst, "%s.bak-blocked-reach-%s" % (dst, stamp))
        shutil.copy2(os.path.join(HERE, "dist", "lib", name), dst); print("copied", dst)
    for path, out, tag in plans:
        backup = "%s.bak-%s-%s" % (path, tag, stamp)
        shutil.copy2(path, backup)
        open(path + ".tmp", "w").write(out); os.replace(path + ".tmp", path)
        print("patched %s (backup %s)" % (path, backup))
    print("now: pm2 reload default-api")


if __name__ == "__main__":
    main()
