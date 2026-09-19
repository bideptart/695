#!/usr/bin/env python3
"""Plan status: active by default (closes the "new plan is invisible" bug).

The plans.status column defaults to "D" (Inactive). The admin-portal Plans
drawer never sent status on create, so a super-admin could tick "Show on the
pricing page", save, and the plan would still not appear - GET /api/plan/list
requires status = 'A'. The drawer itself carried a line admitting it:
"A new plan starts inactive on the pricing page until it is saved and
activated." That is backwards from every enterprise billing console (Stripe
Products, Chargebee Plans default new prices to active and require an
explicit action to archive one) and it is what this patch fixes.

Two independent layers:
  1. admin-portal now always sends status explicitly. That is a static-asset
     deploy, not compiled Node, and as of 18 Sep 2026 it is ALREADY LIVE -
     see the README's runbook. This script has nothing to do with it.
  2. This patch is the backstop for any OTHER caller of the admin API that
     creates a plan without naming a status: the column's own default moves
     from "D" to "A" (models/Plan.js), and the upsert validator now names
     status explicitly rather than silently letting it through via the
     Joi .unknown(true) escape hatch (controllers/Admin/PlansController.js).

The anchors below are byte-exact output of this repo's own tsc + tsc-alias
build (see the README, "Anchors", for exactly how they were produced and
re-verified) - not hand-typed, so a mismatch here means the deployed dist has
drifted from this source tree and the patch stops rather than guessing.

Never rebuild default-api's dist wholesale from src on 104 to get this fix in
- other live patches exist only as compiled files there and a source build
silently reverts them. This script edits the two compiled files it names and
nothing else.

Usage
-----
    python3 patch_plan_status_default.py --check [DIST_ROOT]
    python3 patch_plan_status_default.py [DIST_ROOT]

DIST_ROOT defaults to /var/www/prod/default-api/dist.
Idempotent; one backup per file it writes.
Restart after applying:  pm2 reload default-api --update-env
"""

import io
import os
import shutil
import sys
import time

DIST_DEFAULT = "/var/www/prod/default-api/dist"
APPLIED_MARKER = "plan-status-active-default"

# 1. models/Plan.js - the column default.
MODEL_REL = "models/Plan.js"
MODEL_OLD = '''    status: {
        type: sequelize_1.DataTypes.ENUM("A", "D"),
        allowNull: false,
        defaultValue: "D",
    },'''
MODEL_NEW = '''    status: {
        type: sequelize_1.DataTypes.ENUM("A", "D"),
        allowNull: false,
        // plan-status-active-default: a plan is sellable the moment it
        // exists, the way Stripe's Products and Chargebee's Plans both
        // default to active. A silent "D" default here is how a plan with
        // "Show on the pricing page" checked still never appeared on it.
        defaultValue: "A",
    },'''

# 2. controllers/Admin/PlansController.js - name status in the upsert
#    validator instead of leaving it to .unknown(true).
CONTROLLER_REL = "controllers/Admin/PlansController.js"
CONTROLLER_OLD = '''                credits: joi_1.default.number().min(0).optional(),
                /* Pricing-page controls. */
                show_on_pricing: joi_1.default.number().valid(0, 1).optional(),'''
CONTROLLER_NEW = '''                credits: joi_1.default.number().min(0).optional(),
                status: joi_1.default.string().valid("A", "D").optional(), // plan-status-active-default
                /* Pricing-page controls. */
                show_on_pricing: joi_1.default.number().valid(0, 1).optional(),'''

EDITS = [
    (MODEL_REL, MODEL_OLD, MODEL_NEW),
    (CONTROLLER_REL, CONTROLLER_OLD, CONTROLLER_NEW),
]


def main():
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv
    dist_root = args[0] if args else DIST_DEFAULT
    stamp = time.strftime("%Y%m%d-%H%M%S")

    # Read and validate every file BEFORE writing any of them, so a drifted
    # second file can never leave the first one half-patched.
    plan = []
    for rel, old, new in EDITS:
        path = os.path.join(dist_root, rel)
        if not os.path.exists(path):
            raise SystemExit("ABORT: missing file: %s" % path)
        text = io.open(path, encoding="utf-8").read()
        if APPLIED_MARKER in text:
            print("SKIP  %s - already applied" % rel)
            continue
        count = text.count(old)
        if count != 1:
            raise SystemExit(
                "ABORT: %s anchor matched %d times, expected exactly 1. "
                "Nothing written. The deployed dist has drifted from the source "
                "this anchor was cut from - re-cut it from a fresh scp of the "
                "live file before going further." % (rel, count)
            )
        print("OK    %s - anchor matched once" % rel)
        plan.append((path, rel, text, old, new))

    if check_only:
        print("\n--check: %d file(s) ready to patch, nothing written" % len(plan))
        return

    if not plan:
        print("\nNothing to do - both files already carry %s" % APPLIED_MARKER)
        return

    for path, rel, text, old, new in plan:
        backup = path + ".bak-plan-status-default-" + stamp
        shutil.copy2(path, backup)
        io.open(path, "w", encoding="utf-8").write(text.replace(old, new, 1))
        print("PATCHED %s  (backup: %s)" % (path, os.path.basename(backup)))

    print("\nDone. Restart required:  pm2 reload default-api --update-env")


if __name__ == "__main__":
    main()
