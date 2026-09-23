#!/usr/bin/env python3
"""Renewal charges the price the customer bought at, not the price the plan row
says tonight.

THE BUG. `calculatePlanTax` takes a `cost` argument and its own comment says it is
"Prioritizing coming cost obj from function call":

    if (cost) { plan_cost_obj = cost; }   // Prioritizing coming cost obj from function call

It then reaches the typed branch and throws that away unconditionally:

    else if (type) {                      // SIGNUP | PLAN_UPGRADE | TRIAL_PLAN_UPGRADE | RENEWAL
        plan_cost_obj = yield CommonHelper.planPricing(plan_uuid, licenses, plan_duration, type);

`planPricing` reads the `plans` row as it stands at that moment. `renewPlanCron`
passes type 'RENEWAL', so every renewal is priced from the live plan row and the
snapshot is discarded.

patch_default_api_signup_v2 / renewal_price_lock (15 Sep) already builds the correct
locked object in CronController and logs "charged its purchased price ... not the
plan's current price". That log line is not true of the amount charged: the object
it describes is the `cost` argument, and this function discards it one call deeper.
The fix is present, firing, and ineffective. This patch makes it effective.

WHAT IT CHANGES. Exactly one thing: for type 'RENEWAL', a `cost` supplied by the
caller is used instead of being recomputed. SIGNUP, PLAN_UPGRADE and
TRIAL_PLAN_UPGRADE are deliberately untouched - a new customer must pay today's
price, and an upgrade must be priced on the plan being moved to. The prorated
branch (type empty) is untouched; it already reads purchase_plan_detail.

When no snapshot is supplied, renewal still prices from the live row exactly as it
does today, so a company with no purchase_plan_detail cannot break. On production
all 79 legacy-plan companies and all 4 current-ladder companies have one.

WHY IT MATTERS RIGHT NOW, measured on production 19 Sep 2026:
  - Business phone Standard's live MONTHLY row carries discount_enabled:true,
    discount:95, discount_price:1 against original_price:20. getPlanCost honours
    discount_enabled unconditionally, so renewal charges 1.00. Three of the four
    companies on that plan hold snapshots saying discount_enabled:false,
    original_price:20 - they agreed to 20 and would be billed 1.
  - Conversely, Ultimate's row reads 2.00 while two holders' snapshots say 49.99
    and one says 42.00. The same defect underbills in one direction and would
    overbill in the other the moment anyone corrects a price.

Idempotent, anchored, all-or-nothing. Usage:
    <dist dir>            apply
    <dist dir> --check    report whether the anchor is present, write nothing

--check first, always. The anchor was cut from the deployed bytes of
helpers/CommonHelper.js (168606 bytes, md5 51ad62d5530a...) on 19 Sep 2026. If it
does not match, the compiled shape has moved: re-cut it from a fresh scp. Never
loosen an anchor to make it match."""
import sys, os, shutil, time

d = sys.argv[1]
CHECK = "--check" in sys.argv[2:]
stamp = time.strftime("%Y%m%d-%H%M%S")
MARK = "renewal-honours-snapshot"
REL = "helpers/CommonHelper.js"

OLD = """                else if (type) {
                    // PLAN_UPGRADE | TRIAL_PLAN_UPGRADE | SIGNUP | RENEWAL
                    const allowedTypes = [
                        "SIGNUP",
                        "PLAN_UPGRADE",
                        "TRIAL_PLAN_UPGRADE",
                        "RENEWAL",
                    ];
                    if (!allowedTypes.includes(type)) {
                        throw new Error(`Invalid plan type: ${type}`);
                    }
                    plan_cost_obj = yield CommonHelper.planPricing(plan_uuid, licenses, plan_duration, type);
                    plan_cost = yield CommonHelper.getPlanCost(plan_cost_obj);"""

NEW = """                else if (type) {
                    // PLAN_UPGRADE | TRIAL_PLAN_UPGRADE | SIGNUP | RENEWAL
                    const allowedTypes = [
                        "SIGNUP",
                        "PLAN_UPGRADE",
                        "TRIAL_PLAN_UPGRADE",
                        "RENEWAL",
                    ];
                    if (!allowedTypes.includes(type)) {
                        throw new Error(`Invalid plan type: ${type}`);
                    }
                    /* renewal-honours-snapshot: a renewal charges what the customer
                       bought at. `cost` is the locked object the caller supplies -
                       the line above already says it is "Prioritizing coming cost
                       obj from function call", and until now this branch discarded
                       it, so every renewal was repriced from the live plans row.
                       Only RENEWAL is spared: a SIGNUP must pay today's price and
                       an upgrade must be priced on the plan being moved to. With no
                       snapshot supplied the behaviour is unchanged. */
                    const lockedForRenewal = type === "RENEWAL" && plan_cost_obj ? plan_cost_obj : null;
                    plan_cost_obj = lockedForRenewal || (yield CommonHelper.planPricing(plan_uuid, licenses, plan_duration, type));
                    plan_cost = yield CommonHelper.getPlanCost(plan_cost_obj);"""

p = os.path.join(d, REL)
if not os.path.exists(p):
    print("MISSING FILE: " + REL); sys.exit(1)
s = open(p).read()
if MARK in s:
    print("already patched: " + REL); sys.exit(0)
n = s.count(OLD)
if CHECK:
    print("   anchor: %s (%s, found %d)" % ("OK" if n == 1 else "NOT FOUND", REL, n))
    if n != 1:
        print("\nNOT SAFE TO APPLY. Re-cut the anchor from a fresh scp of the live file."); sys.exit(1)
    print("\nanchor present: safe to apply"); sys.exit(0)
assert n == 1, (REL, n)
shutil.copy2(p, p + ".bak-" + MARK + "-" + stamp)
open(p, "w").write(s.replace(OLD, NEW, 1))
print("patched: " + REL)
print("renewal honours snapshot: done")
