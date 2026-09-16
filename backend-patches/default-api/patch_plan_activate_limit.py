#!/usr/bin/env python3
"""Activating a plan was refused at three while the message promised four.

Applied to the COMPILED dist on BOTH runtime hosts:
    dist/controllers/Admin/PlansController.js
(104.194.8.181 serves customers; 142.93.121.121 runs the same code against its
own database - see the production-has-its-own-local-datastores note. Both
register the same routes, so both get the patch.)

What was wrong
--------------
    const countActivePlans = yield Plan.count({ where: { status: "A" } });
    if (countActivePlans >= 3) {
        return this.sendError(res, "Cannot activate plan. Maximum of 4 active plans allowed.");
    }

The check stops at three; the sentence says four. Measured on 12 Sep 2026,
12:17-12:18 UTC in the api2 access log: an operator deactivated Professional
(200), tried to re-activate it five times (422, 422, 422, 422, 422), gave up,
deactivated Basic (200), and only then could re-activate Professional (200).
Four plans had been active all week; the rule only bites once you toggle one.
The 422 body is toasted verbatim by the portal, so what the operator read was
"Maximum of 4 active plans allowed" with three active - which is why it was
reported as "cannot save plan updates".

The fix
-------
One constant, used by both the comparison and the message, so they cannot
drift apart again; the message also says which plans are active, so the
operator knows what to deactivate instead of guessing.

The same edit is made in the TypeScript source at
/root/UCAAS/mcm-repos/default-api/src/controllers/Admin/PlansController.ts.

Usage
-----
    python3 patch_plan_activate_limit.py --check [DIST_ROOT]
    python3 patch_plan_activate_limit.py [DIST_ROOT]

DIST_ROOT defaults to /var/www/prod/default-api/dist
Restart after applying:  pm2 reload default-api
"""

import io
import os
import sys

DIST_DEFAULT = "/var/www/prod/default-api/dist"
TARGET_REL = "controllers/Admin/PlansController.js"
APPLIED_MARKER = "MAX_ACTIVE_PLANS"

OLD = """            if (status == "A") {
                const countActivePlans = yield Plan_1.default.count({ where: { status: "A" } });
                if (countActivePlans >= 3) {
                    return this.sendError(res, "Cannot activate plan. Maximum of 4 active plans allowed.");
                }
            }
"""

NEW = """            if (status == "A" && model.status !== "A") {
                /* One number for the rule and the sentence. This used to stop at
                   three while telling the operator four were allowed. */
                const MAX_ACTIVE_PLANS = 4;
                const activePlans = yield Plan_1.default.findAll({ where: { status: "A" }, attributes: ["plan_name"], order: [["plan_name", "ASC"]] });
                if (activePlans.length >= MAX_ACTIVE_PLANS) {
                    const names = activePlans.map((p) => p.plan_name).join(", ");
                    return this.sendError(res, `Cannot activate this plan: ${activePlans.length} of ${MAX_ACTIVE_PLANS} allowed plans are already active (${names}). Deactivate one first.`);
                }
            }
"""


def main() -> None:
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv
    dist_root = args[0] if args else DIST_DEFAULT
    path = os.path.join(dist_root, TARGET_REL)

    if not os.path.exists(path):
        raise SystemExit("missing file: %s" % path)

    text = io.open(path, encoding="utf-8").read()

    if APPLIED_MARKER in text:
        print("SKIP  %s - already applied" % TARGET_REL)
        return

    count = text.count(OLD)
    if count != 1:
        raise SystemExit("ABORT: anchor matched %d times, expected exactly 1. Nothing written." % count)

    print("OK    %s - anchor matched once" % TARGET_REL)
    if check_only:
        print("\n--check: ready to patch, nothing written")
        return

    io.open(path, "w", encoding="utf-8").write(text.replace(OLD, NEW, 1))
    print("PATCHED %s" % path)
    print("\nDone. Restart required:  pm2 reload default-api")


if __name__ == "__main__":
    main()
