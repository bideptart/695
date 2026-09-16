#!/usr/bin/env python3
"""Make the compiled renewal cron renew held add-ons after a successful plan renewal.

    python3 patch_addon_cron.py <in: dist/controllers/CronController.js> [<out>]

Two anchored edits, idempotent:
  1. require ../helpers/AddonRenewal next to the stripe helper;
  2. after the "has renewed successfully" log line inside renewPlanCron, call
     chargeHeldAddons with the variables already in scope there (company, the
     Stripe paymentMethod just charged, customerId, today, plan_duration, card).
The helper catches everything itself, so the renewal loop cannot be broken by it.
"""
import sys

src_path = sys.argv[1]
out_path = sys.argv[2] if len(sys.argv) > 2 else src_path
src = open(src_path, encoding="utf-8").read()
if "AddonRenewal_1" in src:
    print("CronController.js: already patched, nothing to do")
    sys.exit(0)

REQ_ANCHOR = 'const stripeHelper_1 = require("../helpers/stripeHelper");'
LOG_ANCHOR = "console.log(`CRON:- renewPlanCron company ${company === null || company === void 0 ? void 0 : company.uuid} has renewed successfully.`);"
for a in (REQ_ANCHOR, LOG_ANCHOR):
    if src.count(a) != 1:
        print("anchor not found exactly once: " + a)
        sys.exit(2)

src = src.replace(REQ_ANCHOR, REQ_ANCHOR + '\nconst AddonRenewal_1 = require("../helpers/AddonRenewal");')
i = src.find(LOG_ANCHOR)
line_start = src.rfind("\n", 0, i) + 1
indent = src[line_start:i]
call = (indent + "/* Add-ons held on the plan renew on the same card, as their own charge (backend-patches/plans-billing/addons). */\n"
        + indent + "yield AddonRenewal_1.chargeHeldAddons({ company: getLatestCompanyDetail || company, paymentMethod, customerId, today, plan_duration, userUuid: card === null || card === void 0 ? void 0 : card.user_uuid });\n")
end = i + len(LOG_ANCHOR) + 1  # after the newline
src = src[:end] + call + src[end:]
open(out_path, "w", encoding="utf-8").write(src)
print("CronController.js: add-on renewal call inserted -> " + out_path)
