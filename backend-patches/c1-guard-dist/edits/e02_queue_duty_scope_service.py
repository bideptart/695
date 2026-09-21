"""default-api dist/services/QueueDutyScopeService.js - a NEW module.

Measured on 104.194.8.181 (`mcm-api-new`), 21 Sep 2026:

    services/QueueDutyScopeService.js   ABSENT
    services/AdminScopeService.js       PRESENT  md5 3cf64a4f187845b3426bc0b2a802c70d  <- control
    models/QueueModel.js                PRESENT  md5 eb00c81f968368819760cde17f50bee7

The file comes from install/, transpiled per file by esbuild from
src/services/QueueDutyScopeService.ts at 81d5cd9 (see exercise/build-install.sh).
Installing is a copy. There is no hand step.

The one thing the build does beyond transpiling: `require("@/models/QueueModel")`
becomes `require("../models/QueueModel")`. The `@/*` path alias is a tsconfig
fiction with no runtime behind it in the deployed dist, so a file left as tsc
emitted it throws MODULE_NOT_FOUND the first time the guard loads it.

Rollback removes the file, from the manifest, because nothing was overwritten
to create it.
"""

MARKER = "MCM_PE5_QUEUE_DUTY_SCOPE_V1"

SPEC = {
    "marker": MARKER,
    "service": "default-api (104.194.8.181, /var/www/prod/default-api/dist)",
    "target": None,
    "expected_md5": None,
    "anchors": [],
    "edits": [],
    "install": [("services/QueueDutyScopeService.js", "install/services/QueueDutyScopeService.js")],
    "guard_keys": [],
}
