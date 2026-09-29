#!/usr/bin/env python3
"""Email-first sign-up and the purchase-did login check, for the default-api on 104.131.68.96.

The website's sign-up pop-up asks for the work email alone, then sends a code. On this host
the first call, POST /validator/account {email}, answers 403 INVALID_PHONE_TYPE, so nobody
gets past the first box. The fix that ran on the old host (signup-v2/patch_default_api_signup_
lead_gate.py + _signup_captcha_shared.py + signup-v2-legacy-row-fix) cannot be replayed here:
this host's files are a different vintage and their anchors do not match. This patch is the
same change, re-cut against this host's own bytes.

WHOLE-FILE, md5-guarded (the host's file must be exactly the one measured, or nothing is written):
  routers/validatorRoute.js                   the old host's version: partial-body captcha guard
                                              and the optional-phone identity guard on /account
  middlewares/SignupIdentityValidationGuard.js the old host's version: adds the optional variant
  middlewares/SignupCaptchaGuard.js            NEW here: one captcha memo shared by both routers
  (each of the two replaced files differs from the host's only by those lead-gate lines -
   measured 2026-09-25 against the 22 Sep full read of the old host)
ANCHORED, re-cut against this host:
  controllers/ValidatorController.js  /account checks only what the body carries: the phone
                                      is matched only when sent, company and plan only when named
  routers/authRoute.js                /send-otp-signup, /signup, /signup-on-trial use the shared
                                      guard (the inline one here kept its own memo, so a token
                                      spent on /validator/account was refused a moment later);
                                      /purchase-did gets AuthMiddleware, as it had on the old host
  controllers/AuthController.js       a verified code counts for the sign-up window (2h), so a
                                      customer is not answered 410 after typing a card number

Usage:  <dist dir> --check    everything verified, nothing written
        <dist dir>            apply (every touched file backed up as *.bak-signup-email-first-<stamp>)
All-or-nothing: every guard and anchor is checked before the first byte is written."""
import sys, os, shutil, time, hashlib

d = sys.argv[1]; CHECK = "--check" in sys.argv[2:]
HERE = os.path.dirname(os.path.abspath(__file__))
TAG = "signup-email-first"; stamp = time.strftime("%Y%m%d-%H%M%S")
md5 = lambda b: hashlib.md5(b).hexdigest()
rd = lambda rel: open(os.path.join(d, rel), "rb").read()

WHOLE = {  # rel: (md5 the host file must have now, md5 of the file we install)
    "routers/validatorRoute.js": ("22818d4c1623175ea91407ebe6965b9e", None),
    "middlewares/SignupIdentityValidationGuard.js": ("0e14e6b9ad047705059178d4347ed24d", None),
    "middlewares/SignupCaptchaGuard.js": (None, None),  # must be absent
}
EDITS = {
 "controllers/ValidatorController.js": [
  ("""                    [sequelize_1.Op.or]: [
                        { email: normalizedEmail }, // Check for the provided email
                        { phone: normalizedPhone }, // Check for the provided phone
                    ],""",
   """                    // signup-email-first: the pop-up asks about the email on its own, so
                    // only what the body carries is looked up. An empty phone must not be
                    // matched against users whose phone column is empty.
                    [sequelize_1.Op.or]: normalizedPhone
                        ? [{ email: normalizedEmail }, { phone: normalizedPhone }]
                        : [{ email: normalizedEmail }],"""),
  ("""            const companyWhere = { name: company_name };
            if (normalizedWebsiteUuid) {
                companyWhere.website_uuid = normalizedWebsiteUuid;
            }
            let count = yield Company_1.default.count({ where: companyWhere });
            if (count > 0)
                return _super.sendError.call(this, res, authResponse_1.default.COMPANY_NOT_UNIQUE);
            let model = yield Plan_1.default.findOne({ where: { uuid: plan_uuid } });
            if (!model)
                return _super.sendError.call(this, res, userResponse_1.default.PLAN_UNAVAILABLE);
            // Seats never above the plan ceiling.
            if (Number(model.licenses) > 0 && Number((_b = req.body) === null || _b === void 0 ? void 0 : _b.licenses) > Number(model.licenses)) {
                return _super.sendError.call(this, res, `This plan holds up to ${model.licenses} seats.`, { code: "SEATS_ABOVE_PLAN" }, 422);
            }""",
   """            // signup-email-first: a company name and a plan are checked when the body
            // names them. The details screen sends both, and the sign-up itself checks
            // them again before it creates anything. The seat ceiling stays inside the
            // plan block - it reads `model`, which only exists there.
            if (company_name) {
                const companyWhere = { name: company_name };
                if (normalizedWebsiteUuid) {
                    companyWhere.website_uuid = normalizedWebsiteUuid;
                }
                let count = yield Company_1.default.count({ where: companyWhere });
                if (count > 0)
                    return _super.sendError.call(this, res, authResponse_1.default.COMPANY_NOT_UNIQUE);
            }
            if (plan_uuid) {
                let model = yield Plan_1.default.findOne({ where: { uuid: plan_uuid } });
                if (!model)
                    return _super.sendError.call(this, res, userResponse_1.default.PLAN_UNAVAILABLE);
                // Seats never above the plan ceiling.
                if (Number(model.licenses) > 0 && Number((_b = req.body) === null || _b === void 0 ? void 0 : _b.licenses) > Number(model.licenses)) {
                    return _super.sendError.call(this, res, `This plan holds up to ${model.licenses} seats.`, { code: "SEATS_ABOVE_PLAN" }, 422);
                }
            }"""),
 ],
 "routers/authRoute.js": [
  ("""const SignupTokenAuth_1 = require("../middlewares/SignupTokenAuth");
const authRoute = express_1.default.Router();""",
   """const SignupTokenAuth_1 = require("../middlewares/SignupTokenAuth");
/* signup-email-first: ONE captcha memo for both sign-up routers. The guard defined
   below kept its own, so a Turnstile token /validator/account had just spent with
   Cloudflare was refused a moment later on /send-otp-signup and the pop-up could not
   get past its first box. The local definition is kept, renamed and unused, so the
   diff stays small and a rollback is one file. */
const SignupCaptchaGuard_1 = require("../middlewares/SignupCaptchaGuard");
const signupCaptchaGuard = SignupCaptchaGuard_1.signupCaptchaGuard;
const authRoute = express_1.default.Router();"""),
  ("""const signupCaptchaGuard = (request, response, next) => __awaiter(""",
   """const signupCaptchaGuardInlineRetired = (request, response, next) => __awaiter("""),
  ("""authRoute.post("/purchase-did", (0, responseHelper_1.catchErrors)(purchaseDid));""",
   """/* signup-email-first: this places a real carrier order and had no login check here
   (the old host had one). nginx and the firewall already refuse it from outside;
   this makes the route itself refuse an anonymous caller. */
authRoute.post("/purchase-did", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(purchaseDid));"""),
 ],
 "controllers/AuthController.js": [
  ("""                latestOtpRecord.verified = 1;
                latestOtpRecord.login_attempt = 0;
                latestOtpRecord.blocked_until = null;
                latestOtpRecord.last_attempt_at = now;
                yield latestOtpRecord.save();
                return res.status(200).json({
                    success: true,
                    message: "OTP verified successfully.",""",
   """                latestOtpRecord.verified = 1;
                latestOtpRecord.login_attempt = 0;
                latestOtpRecord.blocked_until = null;
                latestOtpRecord.last_attempt_at = now;
                // signup-email-first: a code is good for ten minutes from when it was SENT,
                // and verifying never moved that; signup/signup-on-trial want an unexpired
                // verified row, so a customer who verified and then spent eleven minutes on
                // the details, plan and card was answered 410 after typing a card number.
                // The proof now counts for the sign-up window. It cannot be replayed as a
                // code: every code lookup filters verified:0.
                const SIGNUP_VERIFIED_WINDOW_MS = 2 * 60 * 60 * 1000;
                const verifiedUntil = new Date(now.getTime() + SIGNUP_VERIFIED_WINDOW_MS);
                if (!latestOtpRecord.expiry_time || new Date(latestOtpRecord.expiry_time) < verifiedUntil) {
                    latestOtpRecord.expiry_time = verifiedUntil;
                }
                yield latestOtpRecord.save();
                return res.status(200).json({
                    success: true,
                    message: "OTP verified successfully.","""),
 ],
}

problems, plan = [], []
for rel, (want, _) in WHOLE.items():
    p = os.path.join(d, rel); src = os.path.join(HERE, "files", rel)
    new = open(src, "rb").read()
    if want is None:
        if os.path.exists(p):
            if open(p, "rb").read() == new: print(f"  {rel}: already installed")
            else: problems.append(f"{rel}: exists and is not ours - not overwriting")
        else: plan.append((rel, new, "new file")); print(f"  {rel}: absent, will be created")
        continue
    cur = rd(rel)
    if cur == new: print(f"  {rel}: already installed"); continue
    if md5(cur) != want: problems.append(f"{rel}: md5 {md5(cur)} is not the measured {want} - the file moved; re-measure"); continue
    plan.append((rel, new, f"md5 {want} -> {md5(new)}")); print(f"  {rel}: md5 matches, will be replaced")
for rel, edits in EDITS.items():
    s = rd(rel).decode()
    if TAG in s: print(f"  {rel}: already patched"); continue
    for i, (a, b) in enumerate(edits, 1):
        n = s.count(a)
        if n != 1: problems.append(f"{rel}: anchor {i} found {n} times (want 1)")
        else: s = s.replace(a, b)
    plan.append((rel, s.encode(), f"{len(edits)} anchored edit(s)")); print(f"  {rel}: {len(edits)} anchor(s) found exactly once")

if problems:
    print("\nNOT SAFE - nothing written:"); [print("  - " + x) for x in problems]; sys.exit(1)
if CHECK:
    print("\n--check: every guard and anchor holds; nothing written"); sys.exit(0)
for rel, data, why in plan:
    p = os.path.join(d, rel)
    if os.path.exists(p): shutil.copy2(p, p + f".bak-{TAG}-{stamp}")
    open(p, "wb").write(data); print(f"  wrote {rel} ({why})")
print(f"\nsignup email-first: done. Backups: *.bak-{TAG}-{stamp}; new file to delete on rollback: middlewares/SignupCaptchaGuard.js")
