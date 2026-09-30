#!/usr/bin/env python3
"""The get-started status routes verify the sign-up token themselves.

The sign-up answer carries a plain JWT and no device session; the ordinary
auth middleware answers "Your session has been logged out" to it. These two
routes only read and retry the caller's own company's provisioning, so they
check the token directly. Applies on top of patch_default_api_signup_v2.py.

    python3 patch_default_api_signup_token_auth.py            # dry run
    python3 patch_default_api_signup_token_auth.py --apply    # backup + write; then pm2 reload default-api
"""
import os, shutil, sys, time

DIST = os.environ.get("DIST", "/var/www/prod/default-api/dist")
FILE = os.path.join(DIST, "routers", "authRoute.js")
MARK = "const signupTokenAuth ="
OLD = '''authRoute.get("/get-started/status", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(AuthController_1.default.prototype.signupStatus.bind(AuthController_1.default.prototype)));
authRoute.post("/get-started/provision-retry", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(AuthController_1.default.prototype.signupProvisionRetry.bind(AuthController_1.default.prototype)));
'''
NEW = '''/* The sign-up answer carries a plain JWT and no device session, which the
   ordinary auth middleware refuses. These two routes read and retry the
   caller's OWN company's provisioning, nothing else, so they verify the
   token directly. */
const jsonwebtoken_signup = require("jsonwebtoken");
const User_signup = require("../models/User");
const signupTokenAuth = async (request, response, next) => {
    const token = String(request.headers.authorization || "").replace(/^Bearer\\s+/i, "").trim();
    if (!token)
        return response.status(401).json({ message: "Authorization header missing" });
    try {
        const decoded = jsonwebtoken_signup.verify(token, String(process.env.JWT_SECRET || ""));
        const user = await User_signup.default.findOne({ where: { uuid: String((decoded && decoded.uuid) || "") }, attributes: ["uuid", "company_uuid", "role", "email"], raw: true });
        if (!user)
            return response.status(401).json({ message: "Unknown user" });
        request.auth = { uuid: user.uuid, company_uuid: user.company_uuid, role: user.role, email: user.email };
        return next();
    }
    catch (error) {
        return response.status(401).json({ message: "Invalid token" });
    }
};
authRoute.get("/get-started/status", signupTokenAuth, (0, responseHelper_1.catchErrors)(AuthController_1.default.prototype.signupStatus.bind(AuthController_1.default.prototype)));
authRoute.post("/get-started/provision-retry", signupTokenAuth, (0, responseHelper_1.catchErrors)(AuthController_1.default.prototype.signupProvisionRetry.bind(AuthController_1.default.prototype)));
'''

def main():
    src = open(FILE).read()
    if MARK in src:
        print(FILE, "already patched"); return
    if src.count(OLD) != 1:
        raise SystemExit("anchor found %d times" % src.count(OLD))
    out = src.replace(OLD, NEW)
    if "--apply" not in sys.argv:
        print(FILE, "would patch; add --apply"); return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-signup-token-auth-%s" % (FILE, stamp)
    shutil.copy2(FILE, backup)
    open(FILE + ".tmp", "w").write(out); os.replace(FILE + ".tmp", FILE)
    print("patched %s (backup %s)" % (FILE, backup))

if __name__ == "__main__":
    main()
