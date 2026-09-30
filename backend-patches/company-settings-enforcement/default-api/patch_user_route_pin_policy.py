#!/usr/bin/env python3
"""Company > Policies > Voicemail policy > minimum PIN length becomes real.

Adds the VoicemailPinPolicy middleware (dist/middlewares/VoicemailPinPolicy.js,
copy it in first) to POST /api/user/update/:uuid? in the LIVE
dist/routers/userRoute.js, after CompanyPolicyLock. A changed PIN shorter
than the company's rule is refused with 422 and the field name.

    python3 patch_user_route_pin_policy.py            # dry run
    python3 patch_user_route_pin_policy.py --apply    # backup + write
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _patchlib import run

REPLACEMENTS = [
    (
        "require the middleware",
        'const CompanyPolicyLock_1 = require("../middlewares/CompanyPolicyLock");\n',
        'const CompanyPolicyLock_1 = require("../middlewares/CompanyPolicyLock");\n'
        'const VoicemailPinPolicy_1 = require("../middlewares/VoicemailPinPolicy");\n',
    ),
    (
        "guard the update route",
        "CompanyPolicyLock_1.CompanyPolicyLock, (0, responseHelper_1.catchErrors)(Main.update)",
        "CompanyPolicyLock_1.CompanyPolicyLock, VoicemailPinPolicy_1.VoicemailPinPolicy, (0, responseHelper_1.catchErrors)(Main.update)",
    ),
]

if __name__ == "__main__":
    run("/var/www/prod/default-api/dist/routers/userRoute.js", REPLACEMENTS, "pin-policy")
