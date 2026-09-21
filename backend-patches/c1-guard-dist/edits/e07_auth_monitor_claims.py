"""default-api dist/controllers/AuthController.js - C2 mints the monitor claim.

THE FILE THIS PATCH IS MOST CAREFUL ABOUT. Read from 104.194.8.181
(`mcm-api-new`), 21 Sep 2026: md5 52f2989ae5e68be2928e9f9cf4ca008e, 264,074
bytes. It is hand-patched and AHEAD of the source; diffed against the
project's own tsc output for 81d5cd9 the two differ on 1,616 lines, and the
live file carries MCM_LOGOUT_PRIVILEGE_GATE_V1, which exists nowhere in the
source. A rebuild-and-copy deploy would silently delete a live security
control. So nothing here replaces a whole file.

WHAT IS ADDED, measured absent first (control: verifySocketToken appears once
in the same file, and POST /socket-verify is live in routers/authRoute.js:100):

    may_monitor                     0 occurrences
    MONITOR_SCOPE_MAX_AGE_SECONDS   0 occurrences

  * MONITOR_SCOPE_MAX_AGE_SECONDS, monitorScopeForSocket, monitorScopeIsFresh
    and monitorScopeNow, matching commit 1021ef5 of the D-1 bundle: the mint
    carries resolved_at and max_age_seconds so the staleness window is the max
    age and NOT the token lifetime, and a token with no company or no uuid
    refuses BEFORE the membership lookup rather than querying on a blank key.
  * verifySocketToken returns `monitor` as a sibling of `user`.

WHY verifySocketToken DOES NOT TAKE A CALLER-SUPPLIED SCOPE. monitorScopeNow
returns its `minted` argument when that argument is fresh. Reading `minted`
from the request body would let any authenticated caller post
`{may_monitor: true, queue_uuids: null, resolved_at: <now>}` and have the
server hand it straight back as a grant. The route therefore always
re-resolves; monitorScopeNow is exported for in-process callers and for the
freshness test. socket-api bounds the window on its own side by re-calling
this route once the scope it holds is stale.

QueueDutyScopeService is required lazily inside the function so that nothing
about this 264 KB file's module-load order changes.

ANOTHER AGENT OWNS THE SAME FILE for D-1 (marker MCM_SETTINGS_PRIVILEGE_V1),
and D-1's choke point lands FIRST. This patch anchors on structure, not on a
whole-file md5, so D-1's insertion does not stop it, and the dry run prints
the observed md5 beside the pristine one so the difference is visible rather
than guessed at.
"""

MARKER = "MCM_C2_MONITOR_CLAIMS_V1"

OLD_REQUIRE = 'const AlertService_1 = require("../services/alerts/AlertService");'

NEW_REQUIRE = OLD_REQUIRE + '''
/*''' + MARKER + ''' - how long a minted monitor scope may be acted on before it is re-resolved. */
exports.MONITOR_SCOPE_MAX_AGE_SECONDS = Math.max(5, Number.parseInt(String(process.env.MONITOR_SCOPE_MAX_AGE_SECONDS !== undefined ? process.env.MONITOR_SCOPE_MAX_AGE_SECONDS : "30"), 10) || 30);
/* What may this person watch? null queue list = every queue, [] = none. Fails closed. */
const mcmMonitorScopeForSocket = (auth) => __awaiter(void 0, void 0, void 0, function* () {
    const role = String((auth && auth.role) || "").trim().toUpperCase();
    const stamp = () => ({ resolved_at: new Date().toISOString(), max_age_seconds: exports.MONITOR_SCOPE_MAX_AGE_SECONDS });
    try {
        /* The owner and a company-wide admin watch everything. */
        if (role === "ADMIN" || role === "SUPER-ADMIN" || role === "GLOBAL") {
            return Object.assign({ may_monitor: true, queue_uuids: null }, stamp());
        }
        const company = String((auth && auth.company_uuid) || "").trim();
        const who = String((auth && auth.uuid) || "").trim();
        /* A blank key is how a loose query returns everyone. Refuse before the lookup. */
        if (!company || !who) {
            console.warn("monitorScopeForSocket: refusing, no company or no user on the token");
            return Object.assign({ may_monitor: false, queue_uuids: [] }, stamp());
        }
        const mcmQueueDutyScope = require("../services/QueueDutyScopeService").default;
        const queues = yield mcmQueueDutyScope.queuesOf(company, who);
        /* Membership is not the grant: watchableQueuesOf returns a subset. */
        const watchable = yield mcmQueueDutyScope.watchableQueuesOf(company, who, queues);
        return Object.assign({ may_monitor: watchable.length > 0, queue_uuids: watchable }, stamp());
    }
    catch (error) {
        console.error("monitorScopeForSocket: refusing, reach not resolved:", (error && error.message) || error);
        return Object.assign({ may_monitor: false, queue_uuids: [] }, stamp());
    }
});
exports.monitorScopeForSocket = mcmMonitorScopeForSocket;
/* Is a minted scope still fresh enough to act on? */
const mcmMonitorScopeIsFresh = (scope, now) => {
    const at = Date.parse(String(scope && scope.resolved_at !== undefined ? scope.resolved_at : ""));
    if (!Number.isFinite(at))
        return false;
    const maxAge = Number(scope && scope.max_age_seconds !== undefined && scope.max_age_seconds !== null ? scope.max_age_seconds : exports.MONITOR_SCOPE_MAX_AGE_SECONDS);
    if (!Number.isFinite(maxAge) || maxAge <= 0)
        return false;
    const age = ((now instanceof Date ? now : new Date()).getTime() - at) / 1000;
    return age >= 0 && age <= maxAge;
};
exports.monitorScopeIsFresh = mcmMonitorScopeIsFresh;
/* Re-resolve at monitor time. Never widens: it asks the same question again. */
const mcmMonitorScopeNow = (auth, minted) => __awaiter(void 0, void 0, void 0, function* () {
    if (mcmMonitorScopeIsFresh(minted))
        return minted;
    return yield mcmMonitorScopeForSocket(auth);
});
exports.monitorScopeNow = mcmMonitorScopeNow;'''

OLD_SOCKET = '''                const req = request;
                const user = req.auth;
                return _super.sendSuccess.call(this, response, "Success", {
                    message: "User.",
                    user: user,
                });'''

NEW_SOCKET = '''                const req = request;
                const user = req.auth;
                /* Decided here, on the only hop that can see the company's data. The
                   browser is never asked and a caller-supplied scope is never read. */
                const monitor = yield mcmMonitorScopeForSocket(user);
                return _super.sendSuccess.call(this, response, "Success", {
                    message: "User.",
                    user: user,
                    monitor: monitor,
                });'''

SPEC = {
    "marker": MARKER,
    "service": "default-api (104.194.8.181, /var/www/prod/default-api/dist)",
    "target": "controllers/AuthController.js",
    "expected_md5": "52f2989ae5e68be2928e9f9cf4ca008e",
    # THE BASE PIN, added in RC2 phase 3 so this half of AuthController.js
    # refuses symmetrically with D-1's half. D-1 hard-refuses a file carrying
    # this marker; this refuses a file that is on neither tested base. Both
    # positions are NAMED: the deploy order is D-1 first, and the README keeps
    # D-1 holdable, so both were measured.
    "require_md5": [
        "52f2989ae5e68be2928e9f9cf4ca008e",
        "c8c98ee647d9c22394b0b9d0eee95aac",
    ],
    "require_md5_notes": {
        "52f2989ae5e68be2928e9f9cf4ca008e": "181 on 21 Sep, D-1 not applied (D-1 held back)",
        "c8c98ee647d9c22394b0b9d0eee95aac": "the same bytes after c1-settings-privilege (D-1) - the deploy order",
    },
    "anchors": [
        ("var __awaiter = (this && this.__awaiter)", 1),
        ("verifySocketToken(request, response) {", 1),
        (OLD_REQUIRE, 1),
        (OLD_SOCKET, 1),
    ],
    "edits": [
        ("monitor-scope helpers with the freshness window", OLD_REQUIRE, NEW_REQUIRE, 1),
        ("mint may_monitor / queue_uuids on the verified token", OLD_SOCKET, NEW_SOCKET, 1),
    ],
    "install": [],
    "guard_keys": [],
}
