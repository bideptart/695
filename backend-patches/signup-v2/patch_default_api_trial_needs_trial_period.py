#!/usr/bin/env python3
"""F-API-3: a trial is only for a plan that offers one.

POST /api/signup-on-trial never checked the plan. The expiry was
addDays(start, planInfo?.trial_period ?? 14): a plan with trial_period 0
(Professional today) got a trial that EXPIRED THE SAME DAY, a plan with no
value got 14 days, and any plan could be started "on trial".

Patches dist/controllers/AuthController.js, signupOnTrial(): 404 when the plan
is unknown, 422 {code: PLAN_HAS_NO_TRIAL} unless trial_period > 0 (the rule
the pricing page uses to show a trial link), and the expiry uses that number.

NOTE: after this, the trial path needs a plan with trial_period > 0; today no
plan has one, so which plan offers a trial is the owner's decision
(UPDATE plans SET trial_period = <days> WHERE uuid = '<plan>').

Source of truth: /root/UCAAS/mcm-repos/default-api/src/controllers/AuthController.ts
(tsc clean 11 Sep 2026); the snippet is tsc's own output.

    python3 patch_default_api_trial_needs_trial_period.py            # dry run
    python3 patch_default_api_trial_needs_trial_period.py --apply    # backup + write; then pm2 reload default-api
"""
import hashlib, os, shutil, sys, time

DIST = os.environ.get("DIST", "/var/www/prod/default-api/dist")
FILE = os.path.join(DIST, "controllers", "AuthController.js")
MARK = "PLAN_HAS_NO_TRIAL"
OLD = '''                let plan_start_date = (0, utils_1.formatDate)();
                let plan_expiration_date = (0, utils_1.addDays)(plan_start_date, (_b = planInfo === null || planInfo === void 0 ? void 0 : planInfo.trial_period) !== null && _b !== void 0 ? _b : 14);
'''
NEW = '''                /* A trial is only for a plan that offers one. Until 11 Sep 2026 any
                   plan could be started "on trial": a plan with trial_period 0 got a
                   trial that expired the same day, and a plan with no value got 14
                   days. The rule is the pricing page's own - a trial link is shown
                   only when trial_period > 0 - and the expiry uses that number. */
                if (!planInfo) {
                    return _super.sendError.call(this, res, "Plan not found.", null, 404);
                }
                const trialDays = Number((_b = planInfo.trial_period) !== null && _b !== void 0 ? _b : 0);
                if (!Number.isFinite(trialDays) || trialDays <= 0) {
                    return _super.sendError.call(this, res, "This plan does not offer a free trial.", { code: "PLAN_HAS_NO_TRIAL" }, 422);
                }
                let plan_start_date = (0, utils_1.formatDate)();
                let plan_expiration_date = (0, utils_1.addDays)(plan_start_date, trialDays);
'''


def main():
    src = open(FILE).read()
    print(FILE, "(md5 %s)" % hashlib.md5(src.encode()).hexdigest())
    if MARK in src:
        print("already patched"); return
    if src.count(OLD) != 1:
        raise SystemExit("anchor found %d times" % src.count(OLD))
    i = src.index(OLD)
    fn = src.rfind("    signupOnTrial(req, res) {\n", 0, i)
    if fn < 0 or i - fn > 20000:
        raise SystemExit("anchor is not inside signupOnTrial")
    if "var _a, _b" not in src[fn:i]:
        raise SystemExit("temp var _b not declared in signupOnTrial")
    out = src.replace(OLD, NEW)
    if "--apply" not in sys.argv:
        print("would patch; add --apply"); return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-trial-needs-trial-period-%s" % (FILE, stamp)
    shutil.copy2(FILE, backup)
    open(FILE + ".tmp", "w").write(out); os.replace(FILE + ".tmp", FILE)
    print("patched %s (backup %s)" % (FILE, backup))
    print("now: pm2 reload default-api")


if __name__ == "__main__":
    main()
