#!/usr/bin/env python3
"""Directory > Blocked on the API gateway: the four block-list routes are
forwarded to contact-api, and a text from a blocked sender is not delivered.

Patches the LIVE default-api dist on the API box (no src there):
    dist/routers/contactRoute.js      + POST /api/contact/blocked/{list,add,update,remove}
    dist/controllers/SmsController.js + [SMS_BLOCKED] drop in getInboundSms
and needs, beside them:
    dist/lib/blockedNumbers.js        (copied by this script from ./dist/lib/)

Source of truth: /root/UCAAS/mcm-repos/default-api/src/{routers/contactRoute.ts,
controllers/SmsController.ts,lib/blockedNumbers.ts} (tsc --noEmit clean 10 Sep
2026); the snippets are tsc's own output with "@/lib/..." resolved.

    python3 patch_default_api_blocked_numbers.py            # dry run against the live files
    python3 patch_default_api_blocked_numbers.py --apply    # backup + write + copy lib; then pm2 reload default-api
"""
import hashlib, os, shutil, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.environ.get("DIST", "/var/www/prod/default-api/dist")
MARK_ROUTE = "/* blocked list (Directory > Blocked), 2026-09-10 */"
MARK_SMS = "[SMS_BLOCKED] inbound dropped"

ROUTE_ANCHOR = '''contactRoute.post("/phone/remove", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
    const apiResponse = await ContactApiService_phones.ContactApiService.callContactApi("contact/phone/remove", "POST", request.body, request.auth);
    return response.status((apiResponse && apiResponse.status) || 200).json(apiResponse.data);
}));
'''
ROUTE_NEW = ROUTE_ANCHOR + MARK_ROUTE + '''
for (const action of ["list", "add", "update", "remove"]) {
    contactRoute.post(`/blocked/${action}`, AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
        const apiResponse = await ContactApiService_phones.ContactApiService.callContactApi(`contact/blocked/${action}`, "POST", request.body, request.auth);
        return response.status((apiResponse && apiResponse.status) || 200).json(apiResponse.data);
    }));
}
'''

SMS_REQUIRE_ANCHOR = 'const smsMessagingRules_1 = require("../lib/smsMessagingRules");\n'
SMS_REQUIRE_NEW = SMS_REQUIRE_ANCHOR + 'const blockedNumbers_1 = require("../lib/blockedNumbers");\n'

SMS_ANCHOR = '''                if (owner && !owner.db_name && dbName)
                    owner.db_name = dbName;
'''
SMS_NEW = SMS_ANCHOR + '''                /* Directory > Blocked: a text from a blocked sender is not
                   delivered. The carrier is answered 200 (a refusal would only
                   make it retry), the raw payload stays in the webhooks table,
                   and the block's counter goes up so the screen can say so.
                   STOP/START above are still honoured first. */
                const block = dbName ? yield (0, blockedNumbers_1.blockFor)(dbName, companyUuid, decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_SRC_ADDR, String((owner === null || owner === void 0 ? void 0 : owner.uuid) || "")) : null;
                if (block) {
                    console.warn(`[SMS_BLOCKED] inbound dropped: sender is blocked company=${companyUuid} from=${decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_SRC_ADDR} to=${decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_DST_ADDR} block=${block === null || block === void 0 ? void 0 : block._id} kind=${block === null || block === void 0 ? void 0 : block.kind} line=${block === null || block === void 0 ? void 0 : block.line}`);
                    return response.status(200).json({ decodedData: decodedData, dropped: true, reason: "blocked" });
                }
'''


def md5(p):
    return hashlib.md5(open(p, "rb").read()).hexdigest()


def patched(path, marker, edits):
    src = open(path).read()
    if marker in src:
        return None
    for old, new in edits:
        n = src.count(old)
        if n != 1:
            raise SystemExit("%s: anchor found %d times: %r" % (path, n, old[:60]))
        src = src.replace(old, new)
    return src


def main():
    apply = "--apply" in sys.argv
    route = os.path.join(DIST, "routers", "contactRoute.js")
    sms = os.path.join(DIST, "controllers", "SmsController.js")
    lib_src = os.path.join(HERE, "dist", "lib", "blockedNumbers.js")
    lib_dst = os.path.join(DIST, "lib", "blockedNumbers.js")
    plans = [
        (route, patched(route, MARK_ROUTE, [(ROUTE_ANCHOR, ROUTE_NEW)]), "blocked-routes"),
        (sms, patched(sms, MARK_SMS, [(SMS_REQUIRE_ANCHOR, SMS_REQUIRE_NEW), (SMS_ANCHOR, SMS_NEW)]), "blocked-sms"),
    ]
    for path, out, tag in plans:
        print("%s: %s (md5 %s)" % (path, "already patched" if out is None else "would patch", md5(path)))
    print("%s: %s" % (lib_dst, "present" if os.path.exists(lib_dst) else "would copy from %s" % lib_src))
    if not apply:
        print("dry run; add --apply")
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    if not os.path.exists(lib_dst):
        shutil.copy2(lib_src, lib_dst)
        print("copied", lib_dst)
    for path, out, tag in plans:
        if out is None:
            continue
        backup = "%s.bak-%s-%s" % (path, tag, stamp)
        shutil.copy2(path, backup)
        with open(path + ".tmp", "w") as fh:
            fh.write(out)
        os.replace(path + ".tmp", path)
        print("patched %s (backup %s)" % (path, backup))
    print("now: pm2 reload default-api")


if __name__ == "__main__":
    main()
