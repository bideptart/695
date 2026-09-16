#!/usr/bin/env python3
"""Plan entitlement guard (report mode) - closes the "browser-only gating" hole.

Installs helpers/PlanEntitlementGuard.js and hooks it into AuthMiddleware.js at the one
point every authenticated request passes: after the company is known, before next().
The company row loaded there gains "plan_features" so the check reads the company's own
entitlement map without another query.

Report mode unless PLAN_ENFORCE=enforce in .env. Idempotent, anchored, backed up.
Usage: <dist dir> <path to PlanEntitlementGuard.js>"""
import sys, os, shutil, time
d, helper_src = sys.argv[1], sys.argv[2]
stamp = time.strftime("%Y%m%d-%H%M%S")
TAG = "plan-entitlement-guard"

hp = os.path.join(d, "helpers/PlanEntitlementGuard.js")
src = open(helper_src).read()
if os.path.exists(hp) and open(hp).read() == src:
    print("helper already in place")
else:
    if os.path.exists(hp):
        shutil.copy2(hp, hp + f".bak-{TAG}-{stamp}")
    open(hp, "w").write(src); print("wrote", hp)

p = os.path.join(d, "middlewares/AuthMiddleware.js"); s = open(p).read()
if TAG in s:
    print("already patched", p); sys.exit(0)

old_req = 'const sequelize_1 = require("sequelize");\n'
new_req = old_req + f'const PlanEntitlementGuard_1 = require("../helpers/PlanEntitlementGuard"); // {TAG}\n'
assert s.count(old_req) == 1, ("require anchor", s.count(old_req))

old_attrs = """                                    "plan_uuid",
                                    "db_name",
                                    "website_uuid",
                                    "plan_status",
                                ],"""
new_attrs = f"""                                    "plan_uuid",
                                    "db_name",
                                    "website_uuid",
                                    "plan_status",
                                    "plan_features", // {TAG}
                                ],"""
assert s.count(old_attrs) == 1, ("attributes anchor", s.count(old_attrs))

old_next = """        catch (stampError) { }
        next();
"""
new_next = f"""        catch (stampError) {{ }}
        // {TAG}: does the company's plan include the module this route belongs to?
        // Report mode logs what it would refuse; PLAN_ENFORCE=enforce answers 403. Never throws.
        const planAnswer = yield PlanEntitlementGuard_1.planEntitlementCheck(req, res);
        if (planAnswer)
            return planAnswer;
        next();
"""
assert s.count(old_next) == 1, ("next() anchor", s.count(old_next))

shutil.copy2(p, p + f".bak-{TAG}-{stamp}")
open(p, "w").write(s.replace(old_req, new_req).replace(old_attrs, new_attrs).replace(old_next, new_next))
print("patched", p)
