#!/usr/bin/env python3
"""SVC-AUTH-1 STEP 2 of 2 - tenant-api starts REQUIRING the internal shared
secret, instead of trusting whatever headers a caller asserts.

*** DO NOT DEPLOY THIS BEFORE STEP 1 IS LIVE AND VERIFIED. ***
Step 1 is backend-patches/default-api/patch_tenant_client_auth_header.py, which
makes default-api send the header. Deploy this one first and every tenant-api
call default-api makes returns 401: reports, company settings, departments,
contacts, IVR, greetings, voicemail actions, coaching teams and screen
recordings stop for every tenant, at once.

THE HOLE THIS CLOSES

dist/middlewares/TenantAuthMiddleware.js today:

    const tenantDbName = req.headers["x-db-name"];
    const userUuid     = req.headers["x-user-uuid"];
    const companyUuid  = req.headers["x-user-company_uuid"];
    const roles        = req.headers["x-user-role"];
    if (!tenantDbName || !companyUuid || !userUuid || !roles) { return 400 }
    ... attach them to the request ...
    next();

It checks that four headers are PRESENT. It does not check that they are TRUE.
There is no token, no signature, no shared secret. `grep -c "jwt|verify|
jsonwebtoken"` over the whole middleware -> 0; control, the same grep over
default-api's AuthMiddleware.js -> 3. 114 of tenant-api's 116 routes sit behind
this, including writes: contact bulk upsert, department upsert and delete, IVR
upsert and delete, greeting delete, company-settings save, call-history delete.

So any caller that can open a TCP connection is whoever it says it is, with
whatever role it claims, against whatever tenant database it names.

THE THREE MODES, AND WHY THE DEFAULT IS ENFORCE

    TENANT_INTERNAL_AUTH unset / anything          -> enforce
    TENANT_INTERNAL_AUTH=report                    -> log and allow

Only the literal word "report" turns the gate off. This is deliberately the
same shape as B-NEW-4's mcmPermissionModeStrict in default-api: a security
control that a missing environment variable can silently disable is not a
security control. The rollout uses report mode as an OPERATIONAL step - set the
variable, watch the log, remove the variable - not as a code default.

ROLLOUT

    1. step 1 live on default-api, verified
    2. add TENANT_INTERNAL_AUTH=report to /var/www/prod/tenant-api/.env
    3. apply this patch, restart
    4. watch: grep 'tenantInternalAuth: report mode' in the pm2 log.
       Zero lines over a full business day means every real caller now presents
       the secret. Any lines name a caller nobody accounted for - stop and read
       them before going further.
    5. remove the TENANT_INTERNAL_AUTH line, restart. The gate is now closed.

WHAT IS DELIBERATELY NOT IN THIS PATCH

  * The two /webhook/* routes (webhook/send-voicemail,
    webhook/voicemail/send-email) have NO middleware at all - not even this one.
    They are reachable by anything that can reach the port, and they send email.
    Gating them means editing dist/routers/api.js, which another builder touched
    on 19 Sep (api.js.bak-agentcallseconds-20260919-145749). Separate change,
    separate owner, its own board row.
  * PrivateCallAuth's two /internal/* routes are untouched. They already do
    exactly this check and campaign-api already satisfies it.
  * The secret is shared by five services. Rotating it, or giving each caller
    its own, is the right next step and is not this patch.

USAGE
    python3 patch_tenant_internal_auth.py         <path>   # dry run. THE DEFAULT.
    python3 patch_tenant_internal_auth.py --apply <path>   # the only form that writes

`--check` is accepted and means the same as the default: nothing is written.

Idempotent: marker checked first, anchors asserted, a second run prints ALREADY
APPLIED with an unchanged md5. Backs up in the same operation that rewrites.
"""

import hashlib
import pathlib
import shutil
import sys
import time

MARKER = "MCM_TENANT_INTERNAL_AUTH_V1"

ANCHOR_HEAD = """exports.TenantAuthMiddleware = void 0;
const TenantAuthMiddleware = async (req, res, next) => {
    const globalReq = req;
"""

REPLACEMENT_HEAD = """exports.TenantAuthMiddleware = void 0;
/*%s*/
const mcmCrypto = require("crypto");
/* SVC-AUTH-1 step 2: only the literal word "report" turns this gate off.
   Unset, empty or a typo enforces. A security control a missing environment
   variable can silently disable is not a security control (B-NEW-4). */
const mcmInternalAuthMode = (raw) => String(raw !== null && raw !== void 0 ? raw : "").trim().toLowerCase() === "report" ? "report" : "enforce";
const mcmSecretMatches = (presented, expected) => {
    const a = Buffer.from(String(presented || ""), "utf8");
    const b = Buffer.from(String(expected || ""), "utf8");
    if (a.length === 0 || a.length !== b.length) {
        return false;
    }
    return mcmCrypto.timingSafeEqual(a, b);
};
const TenantAuthMiddleware = async (req, res, next) => {
    const globalReq = req;
    /*%s*/
    /* The headers below say who the caller is. Until this gate existed, nothing
       checked that the caller was entitled to say so. */
    const mcmMode = mcmInternalAuthMode(process.env.TENANT_INTERNAL_AUTH);
    const mcmExpected = process.env.PRIVATE_CALL_SECRET;
    const mcmPresented = String(req.headers["authorization"] || "").split(" ")[1];
    const mcmOk = Boolean(mcmExpected) && mcmSecretMatches(mcmPresented, mcmExpected);
    if (!mcmOk) {
        if (!mcmExpected) {
            /* Fail closed. An unconfigured secret must not mean "admit everyone",
               which is precisely the shape of the bug being fixed. */
            console.error("tenantInternalAuth: PRIVATE_CALL_SECRET is not set - refusing", JSON.stringify({
                route: `${req.method} ${req.originalUrl || req.url}`,
            }));
            return res.status(500).json({ message: "Internal authentication is not configured" });
        }
        if (mcmMode === "enforce") {
            return res.status(401).json({ message: "Unauthorized Access" });
        }
        console.warn("tenantInternalAuth: report mode, would have refused", JSON.stringify({
            route: `${req.method} ${req.originalUrl || req.url}`,
            db: req.headers["x-db-name"] || null,
            company: req.headers["x-user-company_uuid"] || null,
            role: req.headers["x-user-role"] || null,
            presented: mcmPresented ? "wrong" : "absent",
        }));
    }
""" % (MARKER, MARKER)

REQUIRED_SYMBOLS = {
    'req.headers["x-db-name"]': "the tenant database header this gate now protects",
    '"Tenant and User headers are required"': "the existing presence check, which stays",
    "exports.TenantAuthMiddleware = TenantAuthMiddleware;": "the export",
}

# The existing presence check and the request decoration must survive untouched.
INVARIANTS = [
    'if (!tenantDbName || !companyUuid || !userUuid || !roles) {',
    'globalReq.tenantDbName = tenantDbName;',
    '    next();',
]


def md5(path):
    return hashlib.md5(path.read_bytes()).hexdigest()


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    # Dry run is the DEFAULT. Writing needs --apply; --check is its old
    # spelling and still means the same thing.
    check_only = "--apply" not in sys.argv
    if not args:
        raise SystemExit(
            "usage: patch_tenant_internal_auth.py [--apply] <dist/middlewares/TenantAuthMiddleware.js>\n"
            "       without --apply this is a dry run and writes nothing"
        )

    path = pathlib.Path(args[0])
    if not path.is_file():
        raise SystemExit("ABORT: no such file: %s" % path)

    source = path.read_text()
    print("file:   %s" % path)
    print("md5:    %s" % md5(path))

    if MARKER in source:
        print("ALREADY APPLIED (marker %s present) - nothing to do" % MARKER)
        print("md5 unchanged: %s" % md5(path))
        return 0

    for symbol, why in REQUIRED_SYMBOLS.items():
        if symbol not in source:
            raise SystemExit("ABORT: %r not found - %s" % (symbol, why))

    n = source.count(ANCHOR_HEAD)
    if n != 1:
        raise SystemExit(
            "ABORT: expected the middleware header exactly once, found %d - the compiled file has drifted" % n
        )

    patched = source.replace(ANCHOR_HEAD, REPLACEMENT_HEAD, 1)
    if patched == source:
        raise SystemExit("ABORT: replacement produced no change")
    for inv in INVARIANTS:
        if source.count(inv) != patched.count(inv):
            raise SystemExit("ABORT: this patch changed %r; it must not" % inv)
    if patched.count("next();") != source.count("next();"):
        raise SystemExit("ABORT: the number of next() calls changed")
    if patched.index("const mcmSecretMatches") > patched.index("mcmSecretMatches(mcmPresented"):
        raise SystemExit("ABORT: mcmSecretMatches would be used before it is declared")

    if check_only:
        print("CHECK ONLY: anchor found exactly once; the patch fits. Nothing written.")
        print("            REMINDER: default-api must already be sending the header (step 1).")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = path.with_name(path.name + ".bak-internalauth-" + stamp)
    shutil.copy2(str(path), str(backup))
    path.write_text(patched)
    print("backup: %s" % backup)
    print("PATCHED. new md5: %s" % md5(path))
    print("Next: node --check %s   then restart (deploy step, owner approval)." % path)
    print("      Set TENANT_INTERNAL_AUTH=report in .env FIRST unless step 1 has already")
    print("      been proven live for a full business day.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
