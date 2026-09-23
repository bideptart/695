"""default-api dist/routers/tenantRoute.js - the call-report routes have no permission key.

Reported by the UI re-audit; verified here on the live bytes, read-only, with a
control. 104.194.8.181 (`mcm-api-new`, `hostname` = `reliablesite`),
21 Sep 2026, md5 37524bfa48a28e9d5a3dd9634c81bb16, 88 lines.

Every route that RETURNS call-report data carries `AuthMiddleware` and nothing
else, so any signed-in person can ask for the whole company's call reports:

    /call-history  /local-call-list  /report/call-list  /report/phone-call-list
    /report/call-analytics  /report/inbound-calls  /report/call-volume
    /report/call-queue  /report/call-queue/list  /report/call-queue/series
    /report/history/:uuid  /report/sms-list  /calls/graph
    DELETE /report/call-list/delete/:uuid

POSITIVE CONTROL, so the absence is a real absence and not a bad search:
`RequirePermission` appears **7** times in the SAME file - the greeting and IVR
management routes at :51,:52,:55,:56,:57,:61 all carry it, and the helper at
:13 builds one. NEGATIVE CONTROL: `zzqqnothing` -> 0. Two of the report routes
(`/report/agents`, `/report/agent/analytics`) already carry
`ScopeListFilter({mode:"report"})`, so report-mode narrowing is already the
house pattern in this very file. The management routes are guarded and the
reads are not.

THE KEY. `reports.action.call`, which is one of exactly two `reports.action.*`
keys named anywhere in the live dist (the other is
`reports.action.call_recording_listen`, used by `routers/mediaRoute.js:27`).
Positive control for that search: the same shape finds
`settings.action.greeting.add|edit|delete`, which are the keys the seven
guarded lines in this file use. Negative control: an invented namespace -> 0.

REPORT MODE, EXPLICITLY, AND WHY IT MATTERS HERE MORE THAN USUAL.
`PERMISSION_ENFORCE` is `enforce` on 181 today, and
`middlewares/PermissionGuard.js` `mcmPermissionModeStrict` treats unset, empty
and a typo as ENFORCE. A guard added with the default mode would therefore
start refusing customers on the next restart. This edit passes the file's OWN
`mcmShadow` constant (`{ mode: "report" }`, already declared at :12 and already
used by all seven guarded lines), and `RequirePermission` evaluates
`options.mode` BEFORE the environment (`:130`). So this changes no answer on
deploy: it logs one `would have refused` line per call, naming the role and the
key, which is the evidence the owner's developer needs before flipping it.

WHAT I COULD NOT CONFIRM, AND IT IS THE REASON THIS SHIPS IN REPORT.
I tried to read the stored shape:
`SELECT JSON_EXTRACT(permission,'$.reports') FROM roles` -> NULL for all four
rows - but the POSITIVE CONTROL for that same query,
`JSON_EXTRACT(permission,'$.settings')`, is also 0 rows, so the query shape was
wrong and the result proves nothing about whether the trees carry the key. I did
NOT establish which roles hold `reports.action.call`. Report mode is exactly the
right answer to that: it measures instead of guessing. **Do not flip
PERMISSION_ENFORCE for these routes until the log shows which roles are
missing the key.**

WHAT THIS DOES NOT DO. It adds the WHO question, not the WHICH-ROWS question.
Narrowing a report to the caller's own calls or their queues is
`c2-recordings-scope`'s job and is not attempted here; a role that holds the key
still sees the same rows it sees today. Saying otherwise would be the exact
mistake of calling one third of a fix a fix.

POSITION IN THE CHAIN (N-2's discipline, no pins restructured).
`routers/tenantRoute.js` is patched by NO other package in this repository:
`grep -rl "routers/tenantRoute" backend-patches/ --include=*.py --include=*.sh`
-> this file only. Positive control: the same search for `routers/mediaRoute`
finds `c2-recordings-scope` and `c10-voicemail-levels`, a file two packages
really do name. So one pin, the original live md5.
"""

MARKER = "MCM_REPORT_PERMISSION_V1"

KEY = "reports.action.call"

# Every route that RETURNS call-report data. The management routes in this file
# already have keys and are not touched.
ROUTES = (
    'tenantRoute.post("/call-history", AuthMiddleware_1.default, ',
    'tenantRoute.post("/local-call-list", AuthMiddleware_1.default, ',
    'tenantRoute.post("/report/call-list", AuthMiddleware_1.default, ',
    'tenantRoute.post("/report/phone-call-list", AuthMiddleware_1.default, ',
    'tenantRoute.post("/report/call-analytics", AuthMiddleware_1.default, ',
    'tenantRoute.post("/report/inbound-calls", AuthMiddleware_1.default, ',
    'tenantRoute.post("/report/call-volume", AuthMiddleware_1.default, ',
    'tenantRoute.post("/report/agents", AuthMiddleware_1.default, ',
    'tenantRoute.post("/report/agent/analytics", AuthMiddleware_1.default, ',
    'tenantRoute.post("/report/call-queue", AuthMiddleware_1.default, ',
    'tenantRoute.post("/report/call-queue/list", AuthMiddleware_1.default, ',
    'tenantRoute.post("/report/call-queue/series", AuthMiddleware_1.default, ',
    'tenantRoute.post("/calls/graph", AuthMiddleware_1.default, ',
    'tenantRoute.delete("/report/call-list/delete/:uuid", AuthMiddleware_1.default, ',
    'tenantRoute.post("/report/history/:uuid", AuthMiddleware_1.default, ',
    'tenantRoute.post("/report/sms-list", AuthMiddleware_1.default, ',
)

GUARD = '/*' + MARKER + '*/ (0, PermissionGuard_1.RequirePermission)("' + KEY + '", mcmShadow), '


def _edits():
    out = []
    for anchor in ROUTES:
        name = anchor.split('"')[1]
        out.append(("the reports key on " + name, anchor, anchor + GUARD, 1))
    return out


SPEC = {
    "marker": MARKER,
    "service": "default-api (104.194.8.181, /var/www/prod/default-api/dist)",
    "target": "routers/tenantRoute.js",
    "expected_md5": "37524bfa48a28e9d5a3dd9634c81bb16",
    "anchors": [
        # The file must already import the guard and declare the report-mode
        # constant. If either is missing this is not the file we measured, and
        # adding the guard would be adding a second way to configure the mode.
        ('/*MCM_PERM_SHADOW_V2*/const PermissionGuard_1 = require("../middlewares/PermissionGuard");', 1),
        ('const mcmShadow = { mode: "report" };', 1),
        # Positive control: the seven lines that already carry a key.
        ("RequirePermission", 7),
        # Negative control: none of the read routes carries one yet.
        (GUARD, 0),
    ] + [(anchor, 1) for anchor in ROUTES],
    "edits": _edits(),
    "install": [],
    "guard_keys": [],
}
