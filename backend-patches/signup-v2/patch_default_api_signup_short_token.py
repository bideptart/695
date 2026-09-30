#!/usr/bin/env python3
"""F2 (12 Sep 2026): the sign-up answers with a two-hour sign-up token, not the 30-day session.

POST /api/signup and /api/signup-on-trial handed back generateToken({uuid}) - the
ordinary 30-day session JWT - and SignupTokenAuth (GET /api/get-started/status,
POST /api/get-started/provision-retry, POST /api/did/buy-virtual-did) accepted any
token with a uuid. A leaked sign-up token therefore unlocked number purchase for a
month.

Patches the LIVE default-api dist (no src on the box):
  dist/helpers/authHelper.js            + generateSignupToken(uuid): {uuid, purpose:"signup"}, 2h
  dist/controllers/AuthController.js    signup + signupOnTrial answer with that token
  dist/middlewares/SignupTokenAuth.js   REPLACED (tsc output of src/middlewares/SignupTokenAuth.ts):
      signupTokenAuth accepts ONLY purpose "signup" (a session token gets 401
      SIGNUP_TOKEN_REQUIRED); an expired sign-up token gets 401
      {code:"SIGNUP_SESSION_EXPIRED", message:"Your set-up session has expired. ..."}.
      signupPurchaseAuth (buy-virtual-did) sends a sign-up token through that check
      and anything else through the ordinary `auth` (device session required), so
      the logged-in /phone-lines-auth purchase keeps working; the body must still
      name the token's own user and company.

Source of truth: /root/UCAAS/mcm-repos/default-api/src (helpers/authHelper.ts,
controllers/AuthController.ts, middlewares/SignupTokenAuth.ts).

    python3 patch_default_api_signup_short_token.py            # dry run
    python3 patch_default_api_signup_short_token.py --apply    # backup + write; then pm2 reload default-api --update-env
Rollback: copy each *.bak-signup-short-token-<stamp> back over its file, pm2 reload default-api --update-env.
"""
import os, shutil, subprocess, sys, time

DIST = os.environ.get("DIST", "/var/www/prod/default-api/dist")
TAG = "signup-short-token"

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
exports.ownCompanyDidProcess = exports.signupPurchaseAuth = exports.signupTokenAuth = exports.looksLikeSignupToken = exports.SIGNUP_TOKEN_REQUIRED = exports.SIGNUP_SESSION_EXPIRED = void 0;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const User_2 = __importDefault(require("../models/User"));
const AuthMiddleware_1 = __importDefault(require("./AuthMiddleware"));
const authHelper_1 = require("../helpers/authHelper");
/* The sign-up answer carries a two-hour token with a `purpose: "signup"`
   claim (generateSignupToken) and no device session. The ordinary `auth`
   middleware refuses it ("Your session has been logged out"), and this
   middleware refuses everything else: a 30-day session token, even a valid
   one, is not a sign-up token. The routes it guards - the "Setting things
   up" status screen, the provisioning retry and the number purchase - only
   ever act on the caller's OWN company.

   Until 12 Sep 2026 the sign-up handed back the ordinary 30-day session
   token and this check accepted any token with a `uuid`, so a leaked
   sign-up token unlocked number purchase for a month. */
exports.SIGNUP_SESSION_EXPIRED = {
    code: "SIGNUP_SESSION_EXPIRED",
    message: "Your set-up session has expired. Log in to finish choosing your number.",
};
exports.SIGNUP_TOKEN_REQUIRED = {
    code: "SIGNUP_TOKEN_REQUIRED",
    message: "This step needs the token the sign-up handed back.",
};
const bearerToken = (request) => String(request.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
/** An unverified look at the purpose claim. Only ever used to pick which
    check runs; access is decided by jwt.verify below. */
const looksLikeSignupToken = (token) => {
    try {
        const decoded = jsonwebtoken_1.default.decode(token);
        return Boolean(decoded) && decoded.purpose === authHelper_1.SIGNUP_TOKEN_PURPOSE;
    }
    catch (_a) {
        return false;
    }
};
exports.looksLikeSignupToken = looksLikeSignupToken;
const signupTokenAuth = (request, response, next) => __awaiter(void 0, void 0, void 0, function* () {
    const token = bearerToken(request);
    if (!token)
        return response.status(401).json({ message: "Authorization header missing" });
    let decoded;
    try {
        decoded = jsonwebtoken_1.default.verify(token, String(process.env.JWT_SECRET || ""));
    }
    catch (error) {
        /* An expired sign-up token gets a code the website can act on (the
           account exists; the number can be added after log in). Anything
           else, expired or not, is just refused. */
        if ((error === null || error === void 0 ? void 0 : error.name) === "TokenExpiredError" && (0, exports.looksLikeSignupToken)(token)) {
            return response.status(401).json(exports.SIGNUP_SESSION_EXPIRED);
        }
        return response.status(401).json({ message: "Invalid token" });
    }
    if ((decoded === null || decoded === void 0 ? void 0 : decoded.purpose) !== authHelper_1.SIGNUP_TOKEN_PURPOSE) {
        return response.status(401).json(exports.SIGNUP_TOKEN_REQUIRED);
    }
    let user;
    try {
        user = yield User_2.default.findOne({ where: { uuid: String((decoded === null || decoded === void 0 ? void 0 : decoded.uuid) || "") }, attributes: ["uuid", "company_uuid", "role", "email"], raw: true });
    }
    catch (error) {
        return response.status(500).json({ message: "The account could not be read just now." });
    }
    if (!user)
        return response.status(401).json({ message: "Unknown user" });
    request.auth = { uuid: user.uuid, company_uuid: user.company_uuid, role: user.role, email: user.email };
    return next();
});
exports.signupTokenAuth = signupTokenAuth;
/* Number purchase (POST /api/did/buy-virtual-did). Two callers: the sign-up
   flows, with the two-hour sign-up token, and the logged-in /phone-lines-auth
   purchase (a company that has no number yet), with its session token. A
   sign-up token goes through signupTokenAuth; anything else goes through the
   ordinary `auth`, which needs a live device session behind the token. Either
   way the body must name the token's own user and company.

   Until 11 Sep 2026 the route had only a rate limit: the controller took
   company_uuid and uuid from the body and never looked at the token. */
const signupPurchaseAuth = (request, response, next) => {
    const token = bearerToken(request);
    const guard = token && !(0, exports.looksLikeSignupToken)(token) ? AuthMiddleware_1.default : exports.signupTokenAuth;
    return guard(request, response, () => {
        var _a, _b;
        const authInfo = request.auth || {};
        const bodyCompany = String(((_a = request.body) === null || _a === void 0 ? void 0 : _a.company_uuid) || "").trim();
        const bodyUser = String(((_b = request.body) === null || _b === void 0 ? void 0 : _b.uuid) || "").trim();
        if (bodyCompany !== String(authInfo.company_uuid || "") || bodyUser !== String(authInfo.uuid || "")) {
            return response.status(403).json({ success: false, message: "This number purchase belongs to a different account." });
        }
        return next();
    });
};
exports.signupPurchaseAuth = signupPurchaseAuth;
/* POST /api/did/complete-did-process: `did_process.payment_succeeded` from the
   body makes the server place a real carrier order and file the number under
   `did_process.company_uuid`. Runs after `auth`; the body must name the
   caller's own company. */
const ownCompanyDidProcess = (request, response, next) => {
    var _a, _b;
    const authInfo = request.auth || {};
    const bodyCompany = String(((_b = (_a = request.body) === null || _a === void 0 ? void 0 : _a.did_process) === null || _b === void 0 ? void 0 : _b.company_uuid) || "").trim();
    if (!bodyCompany || bodyCompany !== String(authInfo.company_uuid || "")) {
        return response.status(403).json({ success: false, message: "This purchase belongs to a different account." });
    }
    return next();
};
exports.ownCompanyDidProcess = ownCompanyDidProcess;
'''

HELPER_ANCHOR = "exports.generateToken = generateToken;\n"
HELPER_ADD = HELPER_ANCHOR + '''/* The token the sign-up answers with (12 Sep 2026). It only has to last
   until the customer has chosen a number, so it lives two hours instead of
   the 30-day session, and it carries a purpose claim so the set-up routes
   (SignupTokenAuth) can tell it from a session token and refuse the latter.
   The ordinary `auth` middleware never accepts it: there is no device
   session behind it. */
exports.SIGNUP_TOKEN_PURPOSE = "signup";
exports.SIGNUP_TOKEN_VALIDITY = "2h";
const generateSignupToken = (uuid) => {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
        throw new Error("JWT secret is not defined in environment variables");
    }
    return jsonwebtoken_1.default.sign({ uuid, purpose: exports.SIGNUP_TOKEN_PURPOSE }, secret, {
        expiresIn: exports.SIGNUP_TOKEN_VALIDITY,
    });
};
exports.generateSignupToken = generateSignupToken;
'''

CTRL_SIGNUP_OLD = '''                    token: (0, authHelper_1.generateToken)({
                        uuid: _createUser.uuid,
                    }),
                    requires_action: false,'''
CTRL_SIGNUP_NEW = '''                    /* Two-hour sign-up token, not the 30-day session (SignupTokenAuth). */
                    token: (0, authHelper_1.generateSignupToken)(_createUser.uuid),
                    requires_action: false,'''
CTRL_TRIAL_OLD = '''                    token: (0, authHelper_1.generateToken)({
                        uuid: _createUser.uuid,
                    }),
                };
                if (payment && (payment === null'''
CTRL_TRIAL_NEW = '''                    /* Two-hour sign-up token, not the 30-day session (SignupTokenAuth). */
                    token: (0, authHelper_1.generateSignupToken)(_createUser.uuid),
                };
                if (payment && (payment === null'''


def plan():
    """Returns [(relative path, new content)] or raises when an anchor is off."""
    out = []
    helper = os.path.join(DIST, "helpers", "authHelper.js")
    src = open(helper).read()
    if "generateSignupToken" in src:
        print("  helpers/authHelper.js already patched")
    else:
        if src.count(HELPER_ANCHOR) != 1:
            raise SystemExit("authHelper.js anchor found %d times" % src.count(HELPER_ANCHOR))
        out.append(("helpers/authHelper.js", src.replace(HELPER_ANCHOR, HELPER_ADD)))

    ctrl = os.path.join(DIST, "controllers", "AuthController.js")
    src = open(ctrl).read()
    if "generateSignupToken" in src:
        print("  controllers/AuthController.js already patched")
    else:
        if src.count(CTRL_SIGNUP_OLD) != 1 or src.count(CTRL_TRIAL_OLD) != 1:
            raise SystemExit("AuthController.js anchors found %d / %d times" % (src.count(CTRL_SIGNUP_OLD), src.count(CTRL_TRIAL_OLD)))
        out.append(("controllers/AuthController.js", src.replace(CTRL_SIGNUP_OLD, CTRL_SIGNUP_NEW).replace(CTRL_TRIAL_OLD, CTRL_TRIAL_NEW)))

    mw = os.path.join(DIST, "middlewares", "SignupTokenAuth.js")
    src = open(mw).read()
    if "SIGNUP_SESSION_EXPIRED" in src and src == MIDDLEWARE:
        print("  middlewares/SignupTokenAuth.js already patched")
    else:
        if "exports.signupPurchaseAuth" not in src:
            raise SystemExit("SignupTokenAuth.js is not the 11 Sep middleware; refusing to replace it")
        out.append(("middlewares/SignupTokenAuth.js", MIDDLEWARE))
    return out


def main():
    changes = plan()
    if not changes:
        print("nothing to do"); return
    if "--apply" not in sys.argv:
        for rel, _ in changes:
            print("  would patch", rel)
        print("dry run; add --apply"); return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    for rel, content in changes:
        path = os.path.join(DIST, rel)
        backup = "%s.bak-%s-%s" % (path, TAG, stamp)
        shutil.copy2(path, backup)
        tmp = path[:-3] + ".new-%s.js" % TAG  # node --check wants a .js name
        open(tmp, "w").write(content)
        r = subprocess.run(["node", "--check", tmp], capture_output=True, text=True)
        if r.returncode != 0:
            os.remove(tmp)
            raise SystemExit("node --check failed for %s:\n%s" % (rel, r.stderr))
        os.replace(tmp, path)
        print("patched %s (backup %s)" % (rel, backup))
    print("now: pm2 reload default-api --update-env")


if __name__ == "__main__":
    main()
