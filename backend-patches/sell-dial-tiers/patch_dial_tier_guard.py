#!/usr/bin/env python3
"""sell-dial-tiers: enforce the Sell dialling tiers on POST /api/campaign/upsert.

Installs helpers/DialTierGuard.js and inserts it into routers/campaignRoute.js on the
upsert route, after the permission check and before the controller. Only tiered Sell
plans are decided; every other plan passes as before (see the helper's header).

Idempotent, anchored, backed up.  Usage: <dist dir> <DialTierGuard.js> [--check]"""
import sys, os, shutil, time
d, helper_src = sys.argv[1], sys.argv[2]
CHECK = "--check" in sys.argv
TAG = "sell-dial-tiers"
stamp = time.strftime("%Y%m%d-%H%M%S")

route = os.path.join(d, "routers/campaignRoute.js")
s = open(route).read()
old_req = 'const campaignController_1 = require("../controllers/Campaign/campaignController");\n'
new_req = old_req + (
    f'const DialTierGuard_1 = require("../helpers/DialTierGuard"); // {TAG}\n'
    f'const mcmDialTier = (0, DialTierGuard_1.dialTierGuard)({{ Plan: require("../models/Plan").default, CampaignApiService: require("../services/CampaignApiService").CampaignApiService }}); // {TAG}\n'
)
old_route = 'campaignRoute.post("/upsert", AuthMiddleware_1.default, mcmAddOrEdit("campaign.action", (req) => !!(req.body && (req.body.campaignId || req.body.uuid))), (0, responseHelper_1.catchErrors)(campaign.campaignUpsert));\n'
new_route = 'campaignRoute.post("/upsert", AuthMiddleware_1.default, mcmAddOrEdit("campaign.action", (req) => !!(req.body && (req.body.campaignId || req.body.uuid))), mcmDialTier, (0, responseHelper_1.catchErrors)(campaign.campaignUpsert));\n'

hp = os.path.join(d, "helpers/DialTierGuard.js")
src = open(helper_src).read()
patched = TAG in s
if not patched:
    assert s.count(old_req) == 1, ("require anchor", s.count(old_req))
    assert s.count(old_route) == 1, ("upsert route anchor", s.count(old_route))
for dep in ("models/Plan.js", "services/CampaignApiService.js", "middlewares/AuthMiddleware.js"):
    assert os.path.exists(os.path.join(d, dep)), ("missing", dep)
auth = open(os.path.join(d, "middlewares/AuthMiddleware.js")).read()
assert '"plan_features", // plan-entitlement-guard' in auth, "AuthMiddleware does not load plan_features onto req.auth"

if CHECK:
    print("--check: route", "already patched" if patched else "anchors found exactly once",
          "| helper", "in place" if os.path.exists(hp) and open(hp).read() == src else "to install",
          "| req.auth carries plan_features: yes")
    sys.exit(0)

if not (os.path.exists(hp) and open(hp).read() == src):
    if os.path.exists(hp):
        shutil.copy2(hp, hp + f".bak-{TAG}-{stamp}")
    open(hp, "w").write(src); print("wrote", hp)
else:
    print("helper already in place")
if patched:
    print("route already patched"); sys.exit(0)
shutil.copy2(route, route + f".bak-{TAG}-{stamp}")
open(route, "w").write(s.replace(old_req, new_req).replace(old_route, new_route))
print("patched", route)
