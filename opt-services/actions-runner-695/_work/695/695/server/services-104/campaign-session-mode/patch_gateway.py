#!/usr/bin/env python3
"""MCM_CAMPAIGN_SESSION_MODE_V1 - gateway part (default-api, routers/userRoute.js).

    python3 patch_gateway.py <dist/routers/userRoute.js> --check
    python3 patch_gateway.py <dist/routers/userRoute.js> --apply
    python3 patch_gateway.py <dist/routers/userRoute.js> --revert

One edit: two lines inserted right after the update-status route (same
router, same AuthMiddleware, same catchErrors wrapper), so the new route is
reachable at /api/user/campaign-session exactly like /api/user/update-status
(app.js mounts this router at /api/user). The handler is the separate module
dist/mcm-campaign-session.js, installed by the kit script.
"""
import sys
from pathlib import Path

MARK = "MCM_CAMPAIGN_SESSION_MODE_V1"

ANCHOR = (
    'userRoute.post("/update-status", AuthMiddleware_1.default, '
    '(0, responseHelper_1.catchErrors)(Main.updateUserStatus));\n'
)
INSERT = (
    '/* MCM_CAMPAIGN_SESSION_MODE_V1: Protected campaign session, own row only (dist/mcm-campaign-session.js) */\n'
    'userRoute.post("/campaign-session", AuthMiddleware_1.default, '
    '(0, responseHelper_1.catchErrors)(require("../mcm-campaign-session").campaignSession));\n'
)
NEW = ANCHOR + INSERT

REQUIRED = [
    'const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));',
    'const responseHelper_1 = require("../helpers/responseHelper");',
    'const userRoute = express_1.default.Router();',
    'exports.default = userRoute;',
]


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("--check", "--apply", "--revert"):
        print(__doc__)
        return 2
    path, mode = Path(sys.argv[1]), sys.argv[2]
    text = path.read_text(encoding="utf-8")

    if mode == "--revert":
        if MARK not in text:
            print("   userRoute.js: not patched - nothing to revert")
            return 0
        if text.count(NEW) != 1:
            print("STOPPING: the inserted lines are not there exactly once - cannot take them out")
            return 1
        out = text.replace(NEW, ANCHOR, 1)
        if MARK in out:
            print("STOPPING: the marker is still present after taking the lines out")
            return 1
        path.write_text(out, encoding="utf-8")
        print("   userRoute.js: reverted (2 lines)")
        return 0

    if MARK in text:
        print("   userRoute.js: already patched (%s present) - refusing to patch again" % MARK)
        return 0 if mode == "--check" else 3
    if '"/campaign-session"' in text:
        print("STOPPING: userRoute.js already has a /campaign-session route (not this kit's) - not touching it")
        return 1
    missing = [r for r in REQUIRED if r not in text]
    if missing:
        print("STOPPING: userRoute.js lacks %s - not the build this patch was written for" % "; ".join(missing))
        return 1
    n = text.count(ANCHOR)
    if n != 1:
        print("STOPPING: the update-status route found %d times, expected 1 - not the build this patch was written for" % n)
        return 1
    if text.find(ANCHOR) > text.find('exports.default = userRoute;'):
        print("STOPPING: the update-status route is not above the router's export")
        return 1
    out = text.replace(ANCHOR, NEW, 1)
    if mode == "--check":
        print("   userRoute.js: would patch (2 lines after the update-status route)")
        return 0
    path.write_text(out, encoding="utf-8")
    print("   userRoute.js: patched (2 lines)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
