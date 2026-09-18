#!/usr/bin/env python3
"""Sign-up lead gate: the website now asks for the work email on its own, in a pop-up over
the welcome screen, and sends the code before anything else is asked. Three things on the
API have to move for that, and one of them is a bug the old order was already hitting.

 1. /validator/account checks only what the body carries. The pop-up sends the email alone,
    so the company, the mobile and the plan are not known yet; the full body still runs
    every check it ran before. Without this an email-only body was refused for a missing
    company and an unknown plan.
 2. /validator/account no longer demands a mobile number to answer. signupIdentityValidationGuard
    rejects a body whose phone is not a mobile - correct on /signup, but the pop-up has no
    phone yet, so the route gets a variant that skips the check when no phone was sent and
    is otherwise the same guard. /signup and /signup-on-trial keep the strict one.
 3. verifyOtp widens a verified row's expiry_time to the sign-up window (2h). A code lives
    for ten minutes from when it was SENT and verifying does not extend it, while
    signup/signup-on-trial refuse unless a verified row is still unexpired (410 "Session
    expired. Please reload the page and verify again."). So a customer who verified fine and
    then spent eleven minutes on the details, the plan and the card was thrown out after
    typing a card number. That was already reachable; asking for the code FIRST makes it the
    normal case. Only how long the proof counts changes. Two things make that safe, and the
    second is NOT what a first reading suggests:
      - no code-accepting lookup can match a verified row (they all filter verified:0), so a
        longer-lived one can never be replayed as a code; and
      - there are TWO readers of verified:1, not one. Besides the sign-up guard there is the
        login MFA shortcut, which looks up (email, device_id, verified:1) and does NOT read
        expiry_time at all - so changing that column provably cannot reach it.
    tests/signup-lead-gate-otp-window-test.cjs measures both against the dist rather than
    trusting this paragraph; it fails if a new reader ever starts constraining expiry_time.

Trade it knowingly: answering an email-only body turns /validator/account into an account
enumeration oracle - ask it about an address, learn whether it has an account. It largely
was one already (the email is checked first and short-circuits), but a valid mobile number
was the toll, and this removes that toll. So edit 4 puts a toll back: a PARTIAL body must
pass the same human check /signup enforces, while a full body is not asked for one, so the
current /sign-up flow is untouched. A probe of the live API on 18 Sep 2026 showed
CAPTCHA_SIGNUP is already on there (POST /api/signup answers 400 CAPTCHA_FAILED), so this
brake is live the moment the patch is - it is not waiting on a switch. Behind it sits the
per-IP limiter from patch_default_api_signup_hardening.py (10/min on /validator/account).
Every product that tells a returning customer "you already have an account, log in" at the
email step makes the same trade; the alternative is walking them through a form that cannot
succeed.

Idempotent, anchored. Usage:
    <dist dir>            apply
    <dist dir> --check    report whether every anchor is present, write nothing

--check first, always. These anchors were proven against an 11 Sep dist snapshot, and the
source tree and that snapshot are already known to be different vintages (the snapshot has
no verified:1 Otp.destroy that the source has). The live dist is a third thing. A missing
anchor means the compiled shape moved and the anchor needs re-cutting against the live
file - never loosen one to make it match."""
import sys, os, shutil, time

d = sys.argv[1]
CHECK = "--check" in sys.argv[2:]
stamp = time.strftime("%Y%m%d-%H%M%S")
MARK = "signup-lead-gate"
problems = []


def patch(rel, edits):
    """edits: list of (old, new). All must be present exactly once, or nothing is written."""
    p = os.path.join(d, rel)
    if not os.path.exists(p):
        problems.append(rel + ": file not found")
        print("MISSING FILE: " + rel)
        return
    s = open(p).read()
    if MARK in s:
        print("already patched: " + rel)
        return
    if CHECK:
        for i, (old, _new) in enumerate(edits):
            n = s.count(old)
            if n != 1:
                problems.append("%s: anchor %d found %d times (want 1)" % (rel, i + 1, n))
            print("   anchor %d/%d: %s (%s)" % (i + 1, len(edits), "OK" if n == 1 else "NOT FOUND", rel))
        return
    for old, new in edits:
        assert s.count(old) == 1, (rel, s.count(old), old[:70])
        s = s.replace(old, new)
    shutil.copy2(p, p + ".bak-" + MARK + "-" + stamp)
    open(p, "w").write(s)
    print("patched: " + rel)


# --- 1/2. the guard gets an "only if a phone was sent" variant ---------------
patch("middlewares/SignupIdentityValidationGuard.js", [(
"""exports.signupIdentityValidationGuard = signupIdentityValidationGuard;""",
"""exports.signupIdentityValidationGuard = signupIdentityValidationGuard;
// signup-lead-gate: the same guard, except that a body carrying no phone at all
// is let through. The sign-up pop-up asks about the email before the mobile is
// known; a phone that IS sent is still held to the same rule. /signup and
// /signup-on-trial keep the strict export above.
const signupIdentityValidationGuardOptional = (request, response, next) => {
    const raw = request.body && request.body.phone;
    if (raw === undefined || raw === null || String(raw).trim() === "") {
        return next();
    }
    return (0, exports.signupIdentityValidationGuard)(request, response, next);
};
exports.signupIdentityValidationGuardOptional = signupIdentityValidationGuardOptional;""",
)])

# --- 4. the new surface gets the same human check /signup already has --------
# A body carrying an email and nothing else is the one shape that can be used to
# ask "does this address have an account?" cheaply, and a 10/min per-IP limiter is
# a thin brake on that. A partial body must therefore also pass the captcha. A
# FULL body is not asked for one, so the current /sign-up flow - which sends no
# captchaToken to this route - keeps working exactly as it does today.
patch("routers/validatorRoute.js", [
(
"""const validatorRoute = express_1.default.Router();""",
"""const validatorRoute = express_1.default.Router();
/* signup-lead-gate: the human check, on partial bodies only. Same service and
   same CAPTCHA_SIGNUP switch as the guard authRoute puts on /signup; it lives
   here rather than being imported because authRoute keeps its copy private. */
const CaptchaService_leadgate = require("../services/CaptchaService");
const partialBodyCaptchaGuard = (request, response, next) => {
    const raw = request.body && request.body.phone;
    const isPartial = raw === undefined || raw === null || String(raw).trim() === "";
    if (!isPartial || String(process.env.CAPTCHA_SIGNUP || "").toLowerCase() !== "on") {
        return next();
    }
    return Promise.resolve()
        .then(() => CaptchaService_leadgate.CaptchaService.validateRequest(request.body, request))
        .then(() => next())
        .catch((error) => response.status(400).send({ success: false, message: (error && error.message) || "Captcha verification failed", error: { code: "CAPTCHA_FAILED" } }));
};""",
),
(
"""validatorRoute.post("/account", RateLimit_1.RateLimit, SignupIdentityValidationGuard_1.signupIdentityValidationGuard, (0, responseHelper_1.catchErrors)(account));""",
"""validatorRoute.post("/account", RateLimit_1.RateLimit, partialBodyCaptchaGuard /* signup-lead-gate */, SignupIdentityValidationGuard_1.signupIdentityValidationGuardOptional /* signup-lead-gate */, (0, responseHelper_1.catchErrors)(account));""",
),
])

# --- 1. the check reads only what it was given ------------------------------
patch("controllers/ValidatorController.js", [
(
"""            const userLookup = {
                where: {
                    [sequelize_1.Op.or]: [
                        { email: normalizedEmail }, // Check for the provided email
                        { phone: normalizedPhone }, // Check for the provided phone
                    ],
                },
            };""",
"""            // signup-lead-gate: the pop-up asks about the email on its own, so only
            // what the body carries is looked up. An empty phone must not be matched
            // against users whose phone column is empty.
            const identityOr = [{ email: normalizedEmail }];
            if (normalizedPhone)
                identityOr.push({ phone: normalizedPhone });
            const userLookup = {
                where: {
                    [sequelize_1.Op.or]: identityOr,
                },
            };""",
),
(
"""            const companyWhere = { name: company_name };
            if (normalizedWebsiteUuid) {
                companyWhere.website_uuid = normalizedWebsiteUuid;
            }
            let count = yield Company_1.default.count({ where: companyWhere });
            if (count > 0)
                return _super.sendError.call(this, res, authResponse_1.default.COMPANY_NOT_UNIQUE);
            let model = yield Plan_1.default.findOne({ where: { uuid: plan_uuid } });
            if (!model)
                return _super.sendError.call(this, res, userResponse_1.default.PLAN_UNAVAILABLE);
            // signup-hardening: seats never above the plan ceiling
            if (Number(model.licenses) > 0 && Number(req.body.licenses) > Number(model.licenses)) {
                return _super.sendError.call(this, res, `This plan holds up to ${model.licenses} seats.`, { code: "SEATS_ABOVE_PLAN" }, 422);
            }""",
"""            // signup-lead-gate: a company name and a plan are checked when the body
            // names them. The details screen sends both, and the sign-up itself
            // checks them again before it creates anything. The seat ceiling stays
            // INSIDE the plan block - it reads `model`, which only exists there.
            if (company_name) {
                const companyWhere = { name: company_name };
                if (normalizedWebsiteUuid) {
                    companyWhere.website_uuid = normalizedWebsiteUuid;
                }
                const count = yield Company_1.default.count({ where: companyWhere });
                if (count > 0)
                    return _super.sendError.call(this, res, authResponse_1.default.COMPANY_NOT_UNIQUE);
            }
            if (plan_uuid) {
                const model = yield Plan_1.default.findOne({ where: { uuid: plan_uuid } });
                if (!model)
                    return _super.sendError.call(this, res, userResponse_1.default.PLAN_UNAVAILABLE);
                // signup-hardening: seats never above the plan ceiling
                if (Number(model.licenses) > 0 && Number(req.body.licenses) > Number(model.licenses)) {
                    return _super.sendError.call(this, res, `This plan holds up to ${model.licenses} seats.`, { code: "SEATS_ABOVE_PLAN" }, 422);
                }
            }""",
),
])

# --- 3. a passed code counts for as long as the sign-up token ---------------
patch("controllers/AuthController.js", [(
"""                latestOtpRecord.verified = 1;
                latestOtpRecord.login_attempt = 0;
                latestOtpRecord.blocked_until = null;
                latestOtpRecord.last_attempt_at = now;
                yield latestOtpRecord.save();
                let responsePayload = {};""",
"""                latestOtpRecord.verified = 1;
                latestOtpRecord.login_attempt = 0;
                latestOtpRecord.blocked_until = null;
                latestOtpRecord.last_attempt_at = now;
                // signup-lead-gate: a code is good for ten minutes from when it was
                // SENT, and verifying it never moved that. signup/signup-on-trial
                // want a verified row that has not expired, so somebody who verified
                // and then spent eleven minutes on the details, the plan and the card
                // was answered 410 "Session expired" after typing a card number. The
                // proof now counts for the life of the sign-up token. It cannot be
                // replayed as a code: every code lookup filters verified:0. The only
                // other reader of verified:1 is the login MFA shortcut, which never
                // reads expiry_time, so this cannot reach it.
                const SIGNUP_VERIFIED_WINDOW_MS = 2 * 60 * 60 * 1000;
                const verifiedUntil = new Date(now.getTime() + SIGNUP_VERIFIED_WINDOW_MS);
                if (!latestOtpRecord.expiry_time || new Date(latestOtpRecord.expiry_time) < verifiedUntil) {
                    latestOtpRecord.expiry_time = verifiedUntil;
                }
                yield latestOtpRecord.save();
                let responsePayload = {};""",
)])

if CHECK:
    if problems:
        print("\nNOT SAFE TO APPLY - " + str(len(problems)) + " problem(s):")
        for x in problems:
            print("  - " + x)
        sys.exit(1)
    print("\nevery anchor present: safe to apply")
    sys.exit(0)
print("signup lead gate: done")
