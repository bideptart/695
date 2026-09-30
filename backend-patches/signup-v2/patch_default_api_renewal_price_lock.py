#!/usr/bin/env python3
"""Renewal price lock (grandfathering).

Until now a PAID renewal re-read the plan's CURRENT price, so editing a plan in
super-admin silently repriced every company already on it. A trial already used
the price stored on the company at purchase (purchase_plan_detail); this makes a
paid renewal do the same, but only while the company is still on the same plan
and the same billing cycle it bought. Change the plan or the cycle and the
current price applies again, which is what a plan change is for.

Idempotent, anchored. Usage: <dist dir>"""
import sys, os, shutil, time
d = sys.argv[1]; stamp = time.strftime("%Y%m%d-%H%M%S")
p = os.path.join(d, "controllers/CronController.js"); s = open(p).read()
if "renewal-price-lock" in s:
    print("already patched"); sys.exit(0)
old = """                                else {
                                    plan_cost_obj = yield CommonHelper_1.default.planPricing(plan_uuid, licenses, plan_duration);
                                }"""
new = """                            else {
                                    // renewal-price-lock: charge what they bought, while they are still on it
                                    const DURATION_TYPE = { 1: "MONTHLY", 3: "QUARTERLY", 6: "SIX_MONTH", 12: "YEARLY" };
                                    let bought = null;
                                    try {
                                        bought = typeof getLatestCompanyDetail?.purchase_plan_detail === "string"
                                            ? JSON.parse(getLatestCompanyDetail.purchase_plan_detail)
                                            : getLatestCompanyDetail?.purchase_plan_detail;
                                    }
                                    catch (e) { bought = null; }
                                    const samePlan = bought && String(bought.plan_uuid || "") === String(plan_uuid || "");
                                    const sameCycle = bought && String(bought.type || "") === DURATION_TYPE[Number(plan_duration)];
                                    const priced = bought && Number(bought.original_price) >= 0;
                                    if (samePlan && sameCycle && priced) {
                                        plan_cost_obj = bought;
                                        console.log(`CRON:- renewPlanCron company ${company?.uuid} charged its purchased price (${bought.type} ${bought.original_price}), not the plan's current price.`);
                                    }
                                    else {
                                        plan_cost_obj = yield CommonHelper_1.default.planPricing(plan_uuid, licenses, plan_duration);
                                    }
                            }"""
assert s.count(old) == 1, s.count(old)
shutil.copy2(p, p + ".bak-renewal-price-lock-" + stamp); open(p, "w").write(s.replace(old, new)); print("patched")
