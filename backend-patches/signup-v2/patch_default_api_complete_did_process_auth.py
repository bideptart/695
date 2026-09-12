#!/usr/bin/env python3
"""F-API-2: complete-did-process needs a login and may only act on the caller's company.

POST /api/did/complete-did-process had only a rate limit. A body with
did_process.payment_succeeded = true made CommonHelper.buyDidProcess place a
REAL carrier order for did_ids and file the number under
did_process.company_uuid. Nothing on the website calls it any more.

Patches dist/routers/didRoute.js: the route gets the ordinary `auth`
middleware and ownCompanyDidProcess (body company must equal the token's).
Needs patch_default_api_number_purchase_auth.py applied first - that script
creates dist/middlewares/SignupTokenAuth.js, which carries ownCompanyDidProcess.

    python3 patch_default_api_complete_did_process_auth.py            # dry run
    python3 patch_default_api_complete_did_process_auth.py --apply    # backup + write; then pm2 reload default-api
"""
import hashlib, os, shutil, sys, time

DIST = os.environ.get("DIST", "/var/www/prod/default-api/dist")
FILE = os.path.join(DIST, "routers", "didRoute.js")
MW = os.path.join(DIST, "middlewares", "SignupTokenAuth.js")
RL_REQ = 'const RateLimit_1 = require("../middlewares/RateLimit");\n'
STA_REQ = 'const SignupTokenAuth_1 = require("../middlewares/SignupTokenAuth");\n'
OLD = 'didRoute.post("/complete-did-process", RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(completeDidProcess));\n'
NEW = ('/* Places a real carrier order: login required, own company only. */\n'
       'didRoute.post("/complete-did-process", RateLimit_1.RateLimit, AuthMiddleware_1.default, SignupTokenAuth_1.ownCompanyDidProcess, (0, responseHelper_1.catchErrors)(completeDidProcess));\n')


def main():
    src = open(FILE).read()
    print(FILE, "(md5 %s)" % hashlib.md5(src.encode()).hexdigest())
    if "SignupTokenAuth_1.ownCompanyDidProcess" in src:
        print("already patched"); return
    if not os.path.exists(MW) or "ownCompanyDidProcess" not in open(MW).read():
        raise SystemExit("apply patch_default_api_number_purchase_auth.py first (middleware missing)")
    if src.count(OLD) != 1: raise SystemExit("anchor found %d times" % src.count(OLD))
    if "AuthMiddleware_1.default" not in src: raise SystemExit("AuthMiddleware_1 missing in live file")
    if STA_REQ not in src:
        if src.count(RL_REQ) != 1: raise SystemExit("RateLimit require anchor %d" % src.count(RL_REQ))
        src = src.replace(RL_REQ, RL_REQ + STA_REQ)
    out = src.replace(OLD, NEW)
    if "--apply" not in sys.argv:
        print("would patch; add --apply"); return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-complete-did-process-auth-%s" % (FILE, stamp)
    shutil.copy2(FILE, backup)
    open(FILE + ".tmp", "w").write(out); os.replace(FILE + ".tmp", FILE)
    print("patched %s (backup %s)" % (FILE, backup))
    print("now: pm2 reload default-api")


if __name__ == "__main__":
    main()
