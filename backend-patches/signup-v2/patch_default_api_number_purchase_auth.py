#!/usr/bin/env python3
"""F-API-1: the sign-up number purchase must prove who is buying.

POST /api/did/buy-virtual-did had only a rate limit. The controller took
company_uuid and uuid from the BODY, never read the Authorization header the
page sends, and with type "login" answered with a fresh session for that uuid.

Patches the LIVE default-api dist (no src on the box):
  dist/middlewares/SignupTokenAuth.js   NEW - the sign-up JWT check that
      authRoute.js carried inline, plus signupPurchaseAuth (token required,
      body.company_uuid / body.uuid must be the token's own) and
      ownCompanyDidProcess (used by the F-API-2 script).
  dist/routers/didRoute.js              /buy-virtual-did gets signupPurchaseAuth.
  dist/routers/authRoute.js             the two /get-started routes use the
      shared middleware instead of the inline copy (same behaviour).

Every hand-off into /phone-lines already carries a token (payment-success
popup, login, get-started numberScreenState), and login tokens carry the same
`uuid` claim, so the old flow and the /phone-lines-auth purchase keep working.

Source of truth: /root/UCAAS/mcm-repos/default-api/src (middlewares/
SignupTokenAuth.ts, routers/didRoute.ts, routers/authRoute.ts; tsc clean on
these files 11 Sep 2026). The middleware file is tsc's own output.

    python3 patch_default_api_number_purchase_auth.py            # dry run
    python3 patch_default_api_number_purchase_auth.py --apply    # backup + write; then pm2 reload default-api
"""
import hashlib, os, shutil, sys, time

DIST = os.environ.get("DIST", "/var/www/prod/default-api/dist")
TAG = "number-purchase-auth"

MIDDLEWARE = r'''"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ownCompanyDidProcess = exports.signupPurchaseAuth = exports.signupTokenAuth = void 0;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const User_2 = __importDefault(require("../models/User"));
/* The sign-up answer carries a plain JWT (generateToken({uuid})) and no device
   session, which the ordinary `auth` middleware refuses with "Your session has
   been logged out". The routes the get-started flow calls before the customer
   has logged in - the status screen and the number purchase - verify that
   token directly and only ever act on the caller's OWN company.

   Login tokens carry the same `uuid` claim, so a logged-in caller (the
   /phone-lines-auth "login" purchase) passes too. */
const signupTokenAuth = (request, response, next) => __awaiter(void 0, void 0, void 0, function* () {
    const token = String(request.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
    if (!token)
        return response.status(401).json({ message: "Authorization header missing" });
    try {
        const decoded = jsonwebtoken_1.default.verify(token, String(process.env.JWT_SECRET || ""));
        const user = yield User_2.default.findOne({ where: { uuid: String((decoded === null || decoded === void 0 ? void 0 : decoded.uuid) || "") }, attributes: ["uuid", "company_uuid", "role", "email"], raw: true });
        if (!user)
            return response.status(401).json({ message: "Unknown user" });
        request.auth = { uuid: user.uuid, company_uuid: user.company_uuid, role: user.role, email: user.email };
        return next();
    }
    catch (error) {
        return response.status(401).json({ message: "Invalid token" });
    }
});
exports.signupTokenAuth = signupTokenAuth;
/* Number purchase at sign-up (POST /api/did/buy-virtual-did). Until 11 Sep
   2026 the route had only a rate limit: the controller took company_uuid and
   uuid from the body, never looked at the token the page sends, and with
   type "login" answered with a fresh session for that uuid. Now the token is
   required and the body must name the token's own user and company. */
const signupPurchaseAuth = (request, response, next) => (0, exports.signupTokenAuth)(request, response, () => {
    var _a, _b;
    const auth = request.auth || {};
    const bodyCompany = String(((_a = request.body) === null || _a === void 0 ? void 0 : _a.company_uuid) || "").trim();
    const bodyUser = String(((_b = request.body) === null || _b === void 0 ? void 0 : _b.uuid) || "").trim();
    if (bodyCompany !== String(auth.company_uuid || "") || bodyUser !== String(auth.uuid || "")) {
        return response.status(403).json({ success: false, message: "This number purchase belongs to a different account." });
    }
    return next();
});
exports.signupPurchaseAuth = signupPurchaseAuth;
/* POST /api/did/complete-did-process: `did_process.payment_succeeded` from the
   body makes the server place a real carrier order and file the number under
   `did_process.company_uuid`. Runs after `auth`; the body must name the
   caller's own company. */
const ownCompanyDidProcess = (request, response, next) => {
    var _a, _b;
    const auth = request.auth || {};
    const bodyCompany = String(((_b = (_a = request.body) === null || _a === void 0 ? void 0 : _a.did_process) === null || _b === void 0 ? void 0 : _b.company_uuid) || "").trim();
    if (!bodyCompany || bodyCompany !== String(auth.company_uuid || "")) {
        return response.status(403).json({ success: false, message: "This purchase belongs to a different account." });
    }
    return next();
};
exports.ownCompanyDidProcess = ownCompanyDidProcess;
'''

RL_REQ = 'const RateLimit_1 = require("../middlewares/RateLimit");\n'
STA_REQ = 'const SignupTokenAuth_1 = require("../middlewares/SignupTokenAuth");\n'
BUY_OLD = 'didRoute.post("/buy-virtual-did", RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(buyVirtualDid));\n'
BUY_NEW = ('/* Sign-up number purchase: the token the sign-up handed back is required and\n'
           '   the body must name that token\'s own user and company (SignupTokenAuth). */\n'
           'didRoute.post("/buy-virtual-did", RateLimit_1.RateLimit, SignupTokenAuth_1.signupPurchaseAuth, (0, responseHelper_1.catchErrors)(buyVirtualDid));\n')

AUTH_START = '/* The get-started flow\'s "Setting things up" screen. */\n'
AUTH_END = 'authRoute.post("/get-started/provision-retry", signupTokenAuth, (0, responseHelper_1.catchErrors)(AuthController_1.default.prototype.signupProvisionRetry.bind(AuthController_1.default.prototype)));\n'
AUTH_NEW = ('/* The get-started flow\'s "Setting things up" screen. The sign-up answer\n'
            '   carries a plain JWT and no device session, which the ordinary `auth`\n'
            '   middleware refuses; signupTokenAuth (middlewares/SignupTokenAuth) verifies\n'
            '   that token directly. */\n'
            'const SignupTokenAuth_1 = require("../middlewares/SignupTokenAuth");\n'
            'authRoute.get("/get-started/status", SignupTokenAuth_1.signupTokenAuth, (0, responseHelper_1.catchErrors)(AuthController_1.default.prototype.signupStatus.bind(AuthController_1.default.prototype)));\n'
            'authRoute.post("/get-started/provision-retry", SignupTokenAuth_1.signupTokenAuth, (0, responseHelper_1.catchErrors)(AuthController_1.default.prototype.signupProvisionRetry.bind(AuthController_1.default.prototype)));\n')


def md5(p):
    return hashlib.md5(open(p, "rb").read()).hexdigest() if os.path.exists(p) else "absent"


def patch_middleware(src):
    return None if src == MIDDLEWARE else MIDDLEWARE


def patch_did_route(src):
    if "SignupTokenAuth_1.signupPurchaseAuth" in src:
        return None
    if src.count(BUY_OLD) != 1: raise SystemExit("buy-virtual-did anchor %d" % src.count(BUY_OLD))
    if STA_REQ not in src:
        if src.count(RL_REQ) != 1: raise SystemExit("RateLimit require anchor %d" % src.count(RL_REQ))
        src = src.replace(RL_REQ, RL_REQ + STA_REQ)
    return src.replace(BUY_OLD, BUY_NEW)


def patch_auth_route(src):
    if "SignupTokenAuth_1.signupTokenAuth" in src:
        return None
    if src.count(AUTH_START) != 1 or src.count(AUTH_END) != 1:
        raise SystemExit("authRoute anchors %d/%d" % (src.count(AUTH_START), src.count(AUTH_END)))
    i = src.index(AUTH_START); j = src.index(AUTH_END) + len(AUTH_END)
    block = src[i:j]
    if "const signupTokenAuth =" not in block or len(block) > 3000:
        raise SystemExit("authRoute inline block not as expected (%d chars)" % len(block))
    return src[:i] + AUTH_NEW + src[j:]


def main():
    apply = "--apply" in sys.argv
    plans = []
    for rel, fn in (("middlewares/SignupTokenAuth.js", patch_middleware), ("routers/didRoute.js", patch_did_route), ("routers/authRoute.js", patch_auth_route)):
        path = os.path.join(DIST, rel)
        cur = open(path).read() if os.path.exists(path) else ""
        if not cur and rel != "middlewares/SignupTokenAuth.js": raise SystemExit("missing live file " + path)
        out = fn(cur)
        print(path, "already patched" if out is None else ("would create" if not cur else "would patch"), "(md5 %s)" % md5(path))
        if out is not None: plans.append((path, out, bool(cur)))
    if not apply:
        print("dry run; add --apply"); return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    for path, out, existed in plans:
        if existed:
            backup = "%s.bak-%s-%s" % (path, TAG, stamp)
            shutil.copy2(path, backup)
        else:
            backup = "(new file)"
        os.makedirs(os.path.dirname(path), exist_ok=True)
        open(path + ".tmp", "w").write(out); os.replace(path + ".tmp", path)
        print("patched %s (backup %s)" % (path, backup))
    print("now: pm2 reload default-api")


if __name__ == "__main__":
    main()
