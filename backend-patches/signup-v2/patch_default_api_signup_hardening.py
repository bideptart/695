#!/usr/bin/env python3
"""Sign-up hardening (12 Sep 2026 security pass):
 - seats never above the plan ceiling (validator/account, /signup, /signup-on-trial)
 - a trial on a card-required plan (plans.trial_requires_card != 'N') refuses to start without a card
 - per-IP limiter (10/min, middlewares/RateLimit) on /send-otp-signup and /validator/account
Idempotent, anchored, backs up as .bak-signup-hardening-<stamp>. Usage: <dist dir>"""
import sys, os, shutil, time
d = sys.argv[1]; stamp = time.strftime("%Y%m%d-%H%M%S")
def patch(rel, edits, marker="signup-hardening"):
    p = os.path.join(d, rel); s = open(p).read()
    if marker in s: print(rel, "already patched"); return
    for old, new, n in edits:
        c = s.count(old); assert c == n, (rel, old[:70], c)
        s = s.replace(old, new)
    shutil.copy2(p, p + ".bak-signup-hardening-" + stamp); open(p, "w").write(s); print(rel, "patched")
SEATS = """                // signup-hardening: seats never above the plan ceiling
                if (planInfo && Number(planInfo.licenses) > 0 && Number(licenses) > Number(planInfo.licenses)) {
                    return _super.sendError.call(this, res, `This plan holds up to ${planInfo.licenses} seats.`, { code: "SEATS_ABOVE_PLAN" }, 422);
                }
"""
patch("controllers/AuthController.js", [
 ("""                        "ai_call_free_minutes",
                    ],
                });
                let plan_start_date = (0, utils_1.formatDate)();
                const plan_expiration_date = _super.calculateExpirationDate.call(this, plan_duration);
                // Calculate Prorated cost
                const plan_cost_obj = yield CommonHelper_1.default.planPricing(plan_uuid, licenses, plan_duration, "SIGNUP");
""", """                        "ai_call_free_minutes",
                        "licenses",
                    ],
                });
""" + SEATS + """                let plan_start_date = (0, utils_1.formatDate)();
                const plan_expiration_date = _super.calculateExpirationDate.call(this, plan_duration);
                // Calculate Prorated cost
                const plan_cost_obj = yield CommonHelper_1.default.planPricing(plan_uuid, licenses, plan_duration, "SIGNUP");
""", 1),
 ("""                if (payment && !payment.payment_method_id) {
                    return _super.sendError.call(this, res, userResponse_1.default.METHOD_REQUIRED);
                }
""", """                if (payment && !payment.payment_method_id) {
                    return _super.sendError.call(this, res, userResponse_1.default.METHOD_REQUIRED);
                }
                // signup-hardening: the admin's per-plan rule - a trial needs a card on file unless switched off
                if (planInfo.trial_requires_card !== "N" && !(payment && payment.payment_method_id)) {
                    return _super.sendError.call(this, res, "This trial needs a card on file. Nothing is charged until the trial ends.", { code: "TRIAL_NEEDS_CARD" }, 422);
                }
""" + SEATS, 1),
])
patch("controllers/ValidatorController.js", [
 ("""            if (!model)
                return _super.sendError.call(this, res, userResponse_1.default.PLAN_UNAVAILABLE);
""", """            if (!model)
                return _super.sendError.call(this, res, userResponse_1.default.PLAN_UNAVAILABLE);
            // signup-hardening: seats never above the plan ceiling
            if (Number(model.licenses) > 0 && Number(req.body.licenses) > Number(model.licenses)) {
                return _super.sendError.call(this, res, `This plan holds up to ${model.licenses} seats.`, { code: "SEATS_ABOVE_PLAN" }, 422);
            }
""", 1),
])
patch("routers/authRoute.js", [
 ("""authRoute.post("/send-otp-signup", signupCaptchaGuard, (0, validator_1.validate)""",
  """authRoute.post("/send-otp-signup", signupCaptchaGuard, RateLimit_1.RateLimit /* signup-hardening */, (0, validator_1.validate)""", 1),
])
patch("routers/validatorRoute.js", [
 ("""const SignupIdentityValidationGuard_1 = require("../middlewares/SignupIdentityValidationGuard");
""", """const SignupIdentityValidationGuard_1 = require("../middlewares/SignupIdentityValidationGuard");
const RateLimit_1 = require("../middlewares/RateLimit"); // signup-hardening
""", 1),
 ("""validatorRoute.post("/account", SignupIdentityValidationGuard_1.signupIdentityValidationGuard,""",
  """validatorRoute.post("/account", RateLimit_1.RateLimit, SignupIdentityValidationGuard_1.signupIdentityValidationGuard,""", 1),
])
