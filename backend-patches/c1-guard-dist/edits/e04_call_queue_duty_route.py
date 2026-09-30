"""default-api dist/routers/callQueueRoute.js - name the contact centre.

One edit: POST /agent/duty passes `queue: (req) => req.body?.queue_uuid` to
RequireWorkdayPermission, so the guard reads THAT contact centre's switch
instead of one company-wide answer.

WHY THIS IS A SURGICAL EDIT AND NOT A REBUILD. Diffed against the project's own
tsc output for this file at 81d5cd9, the live copy on 104.194.8.181 carries
three routes and two permission guards the source does not have:

    POST /callbacks/list                     live only
    POST /callbacks/cancel                   live only
    POST /notes-disposition/summary          live only
    mcmAddOrEdit(...) on POST /save          live only  (MCM_PERM_SHADOW_V2)
    RequirePermission(...) on DELETE /remove live only

and the fresh build requires `@/controllers/...`, an unresolved path alias that
throws MODULE_NOT_FOUND on load. Copying a rebuild over this file would delete
three working routes, two permission guards, and start the service into a
crash loop. Hence: one string, replaced.

THE KEYS THIS ROUTE NAMES are checked against the live constants file before
anything is written. RequireWorkdayPermission throws at MODULE LOAD on a key
the box does not know, so getting that wrong is an outage, not a bug.
"""

MARKER = "MCM_PE5_ROUTE_V1"

OLD = 'othersKey: "duty.others" })'
NEW = ('othersKey: "duty.others", /*' + MARKER + '*/ queue: (req) => { var _a; '
       'return (_a = req.body) === null || _a === void 0 ? void 0 : _a.queue_uuid; } })')

SPEC = {
    "marker": MARKER,
    "service": "default-api (104.194.8.181, /var/www/prod/default-api/dist)",
    "target": "routers/callQueueRoute.js",
    "expected_md5": "e409dee03a3ed6bf5bbe3fd772c090f4",
    "anchors": [
        ('callQueueRoute.post("/agent/duty", AuthMiddleware_1.default,', 1),
        ('WorkdayPermissionGuard_1.RequireWorkdayPermission)("duty.own"', 1),
        ("const callQueueRoute = express_1.default.Router();", 1),
        (OLD, 1),
    ],
    "edits": [("queue option on POST /agent/duty", OLD, NEW, 1)],
    "install": [],
    "guard_keys": ["duty.own", "duty.others", "reports.agents.view"],
}
