#!/usr/bin/env python3
"""Sign-up on a plan with no monthly fee (Basic): no card is asked for, so switch
the company on at sign-up instead of leaving plan_status NULL (which the login
middleware refuses). Idempotent, anchored. Usage: <dist/controllers dir>"""
import sys, os, shutil, time
d = sys.argv[1]; stamp = time.strftime("%Y%m%d-%H%M%S")
p = os.path.join(d, "AuthController.js"); s = open(p).read()
if "free-plan-activation" in s:
    print("already patched"); sys.exit(0)
old = """                    requires_action: false,
                    payment_intent: null,
                };
                if (payment) {"""
new = """                    requires_action: false,
                    payment_intent: null,
                };
                // free-plan-activation: nothing to charge on a no-fee plan, so switch the company on here
                if (!payment && Number((plan_cost_obj && plan_cost_obj.original_price) || 0) === 0) {
                    yield Company_1.default.update({ plan_status: "ACTIVE", payment_status: 1 }, { where: { uuid: _createCompany.uuid } });
                    yield CompanyLicense_1.default.create({ user_uuid: _createUser.uuid, company_uuid: _createCompany.uuid });
                }
                if (payment) {"""
assert s.count(old) == 1, s.count(old)
shutil.copy2(p, p + ".bak-free-plan-" + stamp); open(p, "w").write(s.replace(old, new)); print("patched")
