#!/usr/bin/env python3
"""Sign-up v2 on the API gateway: provision at sign-up, a status endpoint,
an opt-in human check, and honest tax errors.

Patches the LIVE default-api dist (no src on the box):
  dist/controllers/AuthController.js
    * signup() and signupOnTrial(): after the commit, build the company's own
      database off the request (databaseHandle(uuid)). Until now it was only
      built as a side effect of buying a number, so a sign-up that stopped
      before that step was unusable.
    * signupStatus() / signupProvisionRetry(): what the "Setting things up"
      screen polls and presses.
  dist/routers/authRoute.js
    * signupCaptchaGuard on /signup, /signup-on-trial, /send-otp-signup -
      a no-op unless CAPTCHA_SIGNUP=on in .env, so the current sign-up keeps
      working until the new flow is the only one.
    * GET /api/get-started/status, POST /api/get-started/provision-retry (auth).
  dist/helpers/CommonHelper.js
    * calculatePlanTax: configuration errors pass through, address complaints
      keep the address wording, anything else says what it was.

Source of truth: /root/UCAAS/mcm-repos/default-api/src (tsc clean on these
three files 11 Sep 2026); the snippets are tsc's own output.

    python3 patch_default_api_signup_v2.py            # dry run
    python3 patch_default_api_signup_v2.py --apply    # backup + write; then pm2 reload default-api
"""
import hashlib, os, shutil, sys, time

DIST = os.environ.get("DIST", "/var/www/prod/default-api/dist")
MARK = "[signup] workspace provisioning failed"

PROVISION = '''                    yield customerTxn.commit();
                    /* The company's own database used to be created only as a side
                       effect of buying a number (DidController), so a sign-up that
                       stopped before that step was left unusable. Build it now, off
                       the request, and let the sign-up status endpoint report it. */
                    const provisionCompanyUuid = String((_createCompany === null || _createCompany === void 0 ? void 0 : _createCompany.uuid) || "");
                    setImmediate(() => {
                        AuthController.databaseHandle(provisionCompanyUuid).catch((provisionError) => console.error("[signup] workspace provisioning failed:", (provisionError === null || provisionError === void 0 ? void 0 : provisionError.message) || provisionError));
                    });
'''
COMMIT = "                    yield customerTxn.commit();\n"

METHODS = '''    /* What the sign-up flow's "Setting things up" screen polls: is the
       company's own database built, does it have a number yet, is it a trial.
       Read with the token the sign-up handed back. */
    signupStatus(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const companyUuid = String(((_a = req === null || req === void 0 ? void 0 : req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid) || "");
            if (!companyUuid)
                return _super.sendError.call(this, res, "Unauthorized", 401);
            const company = yield Company_1.default.findOne({
                where: { uuid: companyUuid },
                attributes: ["uuid", "name", "db_name", "db_status", "is_trial", "plan_uuid", "plan_status", "licenses", "payment_verified", "created_at"],
                raw: true,
            });
            if (!company)
                return _super.sendError.call(this, res, "Company not found", 404);
            const numbers = yield DIDNumber_1.default.count({ where: { company_uuid: companyUuid, status: "A" } });
            return _super.sendSuccess.call(this, res, "Sign-up status", {
                company_uuid: company.uuid,
                company_name: company.name,
                workspace_ready: Number(company.db_status) === 1,
                numbers,
                is_trial: company.is_trial === "Y",
                plan_uuid: company.plan_uuid,
                plan_status: company.plan_status,
                licenses: company.licenses,
                payment_verified: Boolean(company.payment_verified),
                created_at: company.created_at,
            });
        });
    }
    /* Try the workspace build again for the caller's own company. Safe to
       call as often as the screen likes: databaseHandle only acts on
       db_status = 0 and createDatabase is idempotent. */
    signupProvisionRetry(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const companyUuid = String(((_a = req === null || req === void 0 ? void 0 : req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid) || "");
            if (!companyUuid)
                return _super.sendError.call(this, res, "Unauthorized", 401);
            yield AuthController.databaseHandle(companyUuid);
            const company = yield Company_1.default.findOne({ where: { uuid: companyUuid }, attributes: ["db_status"], raw: true });
            return _super.sendSuccess.call(this, res, "Provisioning attempted", { workspace_ready: Number(company === null || company === void 0 ? void 0 : company.db_status) === 1 });
        });
    }
'''
DBH = "    static databaseHandle() {\n"
BIND = "        this.signupOnTrial = this.signupOnTrial.bind(this);\n"

ROUTE_OLD = '''authRoute.post("/signup", signupAttemptGuard, SignupIdentityValidationGuard_1.signupIdentityValidationGuard, (0, responseHelper_1.catchErrors)(signup));
authRoute.post("/signup-on-trial", signupAttemptGuard, SignupIdentityValidationGuard_1.signupIdentityValidationGuard, (0, responseHelper_1.catchErrors)(signupOnTrial));
'''
ROUTE_NEW = '''/* Human check on the sign-up path. Off unless CAPTCHA_SIGNUP=on, so the
   current sign-up screens (which send no token) keep working; the new
   get-started flow sends captchaToken and the switch is flipped once it is
   the only public sign-up. CaptchaService itself honours CAPTCHA_BYPASS. */
const CaptchaService_signup = require("../services/CaptchaService");
const signupCaptchaGuard = (request, response, next) => __awaiter(void 0, void 0, void 0, function* () {
    if (String(process.env.CAPTCHA_SIGNUP || "").toLowerCase() !== "on")
        return next();
    try {
        yield CaptchaService_signup.CaptchaService.validateRequest(request.body, request);
        return next();
    }
    catch (error) {
        return response.status(400).send({ success: false, message: (error === null || error === void 0 ? void 0 : error.message) || "Captcha verification failed", error: { code: "CAPTCHA_FAILED" } });
    }
});
authRoute.post("/signup", signupCaptchaGuard, signupAttemptGuard, SignupIdentityValidationGuard_1.signupIdentityValidationGuard, (0, responseHelper_1.catchErrors)(signup));
authRoute.post("/signup-on-trial", signupCaptchaGuard, signupAttemptGuard, SignupIdentityValidationGuard_1.signupIdentityValidationGuard, (0, responseHelper_1.catchErrors)(signupOnTrial));
'''
OTP_OLD = '''authRoute.post("/send-otp-signup", (0, validator_1.validate)(AuthValidator_1.sendOtpSignupValidation), (0, responseHelper_1.catchErrors)(sendOtpOnSignUp));
'''
OTP_NEW = '''authRoute.post("/send-otp-signup", signupCaptchaGuard, (0, validator_1.validate)(AuthValidator_1.sendOtpSignupValidation), (0, responseHelper_1.catchErrors)(sendOtpOnSignUp));
/* The get-started flow's "Setting things up" screen. */
authRoute.get("/get-started/status", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(AuthController_1.default.prototype.signupStatus.bind(AuthController_1.default.prototype)));
authRoute.post("/get-started/provision-retry", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(AuthController_1.default.prototype.signupProvisionRetry.bind(AuthController_1.default.prototype)));
'''
TAX_OLD = '''                if (passthroughErrors.includes(errorMessage) ||
                    errorMessage.startsWith("Invalid plan type:")) {
                }
                throw new Error("Invalid address details. Please check your state, city, and ZIP code.");
'''
TAX_NEW = '''                /* Until 11 Sep 2026 this block was empty and every failure below -
                   a bad Stripe key, a broken plan row, a provider outage - was
                   reported as an address problem, which a corrected address can
                   never fix. Configuration errors are passed through as they are;
                   an address complaint from the tax provider keeps the address
                   wording; anything else says what it was. */
                if (passthroughErrors.includes(errorMessage) ||
                    errorMessage.startsWith("Invalid plan type:")) {
                    throw error;
                }
                if (/address|postal|zip|state|city|country|line1/i.test(errorMessage)) {
                    throw new Error("Invalid address details. Please check your state, city, and ZIP code.");
                }
                throw new Error(`We could not work out the tax for this order (${errorMessage || "tax provider error"}). Nothing was charged; please try again.`);
'''


def md5(p):
    return hashlib.md5(open(p, "rb").read()).hexdigest()


def patch_auth(src):
    if MARK in src:
        return None
    for fn in ("    signup(req, res) {\n", "    signupOnTrial(req, res) {\n"):
        i = src.index(fn)
        j = src.index(COMMIT, i)
        if j - i > 60000:
            raise SystemExit("commit anchor too far from " + fn.strip())
        src = src[:j] + PROVISION + src[j + len(COMMIT):]
    if src.count(DBH) != 1: raise SystemExit("databaseHandle anchor %d" % src.count(DBH))
    src = src.replace(DBH, METHODS + DBH)
    if src.count(BIND) != 1: raise SystemExit("bind anchor %d" % src.count(BIND))
    src = src.replace(BIND, BIND + "        this.signupStatus = this.signupStatus.bind(this);\n        this.signupProvisionRetry = this.signupProvisionRetry.bind(this);\n")
    for sym in ("Company_1.default", "DIDNumber_1.default", "AuthController.databaseHandle"):
        if sym not in src: raise SystemExit("symbol missing in live file: " + sym)
    return src


def patch_route(src):
    if "signupCaptchaGuard" in src:
        return None
    for old in (ROUTE_OLD, OTP_OLD):
        if src.count(old) != 1: raise SystemExit("route anchor %d: %r" % (src.count(old), old[:50]))
    src = src.replace(ROUTE_OLD, ROUTE_NEW).replace(OTP_OLD, OTP_NEW)
    for sym in ("AuthMiddleware_1.default", "AuthController_1.default"):
        if sym not in src: raise SystemExit("symbol missing in live route file: " + sym)
    return src


def patch_tax(src):
    if "We could not work out the tax" in src:
        return None
    if src.count(TAX_OLD) != 1: raise SystemExit("tax anchor %d" % src.count(TAX_OLD))
    return src.replace(TAX_OLD, TAX_NEW)


def main():
    apply = "--apply" in sys.argv
    plans = []
    for rel, fn, tag in (("controllers/AuthController.js", patch_auth, "signup-v2-provision"), ("routers/authRoute.js", patch_route, "signup-v2-routes"), ("helpers/CommonHelper.js", patch_tax, "signup-v2-tax")):
        path = os.path.join(DIST, rel)
        out = fn(open(path).read())
        print(path, "already patched" if out is None else "would patch", "(md5 %s)" % md5(path))
        if out is not None: plans.append((path, out, tag))
    if not apply:
        print("dry run; add --apply"); return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    for path, out, tag in plans:
        backup = "%s.bak-%s-%s" % (path, tag, stamp)
        shutil.copy2(path, backup)
        open(path + ".tmp", "w").write(out); os.replace(path + ".tmp", path)
        print("patched %s (backup %s)" % (path, backup))
    print("now: pm2 reload default-api")


if __name__ == "__main__":
    main()
