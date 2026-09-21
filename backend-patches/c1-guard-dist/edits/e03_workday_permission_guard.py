"""default-api dist/middlewares/WorkdayPermissionGuard.js - PE-5's queue option.

Measured on 104.194.8.181 (`mcm-api-new`), 21 Sep 2026, md5
0eb09c61fb9004fa7c607b3429a58760. Counted in that same file:

    AdminScopeService         0 occurrences
    QueueDutyScopeService     0 occurrences
    readSupervisorDutySwitch  0 occurrences
    PermissionTreeService     3 occurrences   <- positive control

The deployed guard has no scope check of any kind and no supervisor switch: it
asks the role, the tree and the company duty lock, and stops. Two halves are
added.

  PE-5 (f242314): a `queue` option. A SUPERVISOR changing somebody else's duty
  must name a contact centre, be in it, have the target in it, and have THAT
  contact centre's switch on. No contact centre named = 422, never a
  company-wide answer.

  The admin-scope check the source has carried since fbfdb80 and the box has
  never had. Without it a supervisor who passes the role question reaches every
  person in the company.

The inserted code declares its own local consts instead of reusing the
`var _a, _b` temporaries tsc emitted, so nothing already in the file is
renumbered.
"""

MARKER = "MCM_PE5_GUARD_V1"

OLD_EXPORTS = 'exports.RequireWorkdayPermission = void 0;'
NEW_EXPORTS = 'exports.RequireWorkdayPermission = exports.DUTY_SCOPE_REFUSAL = void 0;'

OLD_REQUIRES = '''const workdayPermissions_1 = require("../constants/workdayPermissions");
const routeOf = (req) => `${req.method} ${(req.originalUrl || "").split("?")[0]}`;'''
NEW_REQUIRES = '''const workdayPermissions_1 = require("../constants/workdayPermissions");
/*''' + MARKER + '''*/
const QueueDutyScopeService_1 = __importDefault(require("../services/QueueDutyScopeService"));
const AdminScopeService_1 = __importDefault(require("../services/AdminScopeService"));
const routeOf = (req) => `${req.method} ${(req.originalUrl || "").split("?")[0]}`;
/* What a scoped supervisor hears when the target is outside their reach. */
exports.DUTY_SCOPE_REFUSAL = "You can change duty only for people at your locations or in your groups.";'''

OLD_POLICY = '''        let lockOwnStatus = false;
        if (asked === "duty.own") {
            const policy = yield CompanyPolicyService_1.default.readPolicy(auth);
            lockOwnStatus = policy.source !== "none" && (0, workdayPermissions_1.readDutyLock)(policy.settings);
        }
        const decision = (0, workdayPermissions_1.resolveWorkdayPermission)({ role, key: asked, tree: box, lockOwnStatus });'''

NEW_POLICY = '''        /* The duty policy is read only when a rule will look at it. */
        let lockOwnStatus = false;
        let supervisorMayChangeDuty = false;
        const supervisorAskingForSomebodyElse = asked === "duty.others" && (0, workdayPermissions_1.isSupervisorRole)(role);
        if (asked === "duty.own" || supervisorAskingForSomebodyElse) {
            const policy = yield CompanyPolicyService_1.default.readPolicy(auth);
            /* PE-5: the contact centre named by the route decides, with the company
               setting as the default for one that has never chosen. Both ship OFF. */
            let queueSettings;
            if (supervisorAskingForSomebodyElse) {
                let queueId = "";
                if (options.queue) {
                    const named = options.queue(req);
                    queueId = String(named === null || named === undefined ? "" : named).trim();
                }
                /* A route that names no contact centre is refused, not widened. */
                if (!queueId) {
                    return res.status(422).json({
                        success: false,
                        message: "Say which contact centre this is about.",
                        permission: asked,
                    });
                }
                try {
                    const reach = yield QueueDutyScopeService_1.default.reachFor(auth, queueId, target);
                    if (!reach.ok) {
                        return res.status(reach.status).json({ success: false, message: reach.message, permission: asked });
                    }
                    queueSettings = reach.queueSettings;
                }
                catch (error) {
                    /* Fail closed. Duty is a write. */
                    console.error("workdayPermission: contact-centre reach not resolved, refusing:", (error === null || error === void 0 ? void 0 : error.message) || error);
                    return res.status(403).json({
                        success: false,
                        message: "We could not work out which contact centres are yours, so nothing was changed. Try again in a moment.",
                        permission: asked,
                    });
                }
            }
            if (policy.source !== "none" || queueSettings !== undefined) {
                lockOwnStatus = (0, workdayPermissions_1.readDutyLock)(policy.settings);
                supervisorMayChangeDuty = (0, workdayPermissions_1.resolveSupervisorDutySwitch)(policy.settings, queueSettings);
            }
        }
        const decision = (0, workdayPermissions_1.resolveWorkdayPermission)({ role, key: asked, tree: box, lockOwnStatus, supervisorMayChangeDuty });'''

OLD_TAIL = '''        /* Forward the resolved key, not the free-text column, to campaign-api. */
        if (systemRole)
            auth.role = systemRole;
        return next();'''

NEW_TAIL = '''        /* The role said yes; is the target inside the caller's admin scope? */
        if (!isSelf) {
            const mode = (0, permissionTree_1.permissionMode)(process.env.PERMISSION_ENFORCE);
            try {
                const scoped = yield AdminScopeService_1.default.decide(auth, target, { key: asked, body: req.body });
                if (!scoped.decision.ok) {
                    const outcome = (0, permissionTree_1.applyMode)({ ok: false, message: exports.DUTY_SCOPE_REFUSAL }, mode, asked);
                    if (!outcome.pass)
                        return res.status(outcome.status).json(outcome.body);
                    const scopedTarget = scoped.context && scoped.context.target;
                    console.warn("permissionGuard: report mode, would have refused", JSON.stringify({
                        user: auth.uuid,
                        company: auth.company_uuid,
                        role: scoped.context.callerRole,
                        key: asked,
                        reason: "scope",
                        scope_reason: scoped.decision.reason,
                        scope_level: scoped.context.effective_scope.level,
                        scope_source: scoped.context.scope_source,
                        stored_level: (scoped.context.stored_scope && scoped.context.stored_scope.level) || null,
                        target,
                        target_site: (scopedTarget && scopedTarget.site_uuid) || null,
                        target_groups: (scopedTarget && scopedTarget.group_uuids) || [],
                        route: routeOf(req),
                    }));
                }
            }
            catch (error) {
                console.error("workdayPermission: scope check failed:", (error === null || error === void 0 ? void 0 : error.message) || error);
                if (mode === "enforce") {
                    return res.status(403).json({
                        success: false,
                        message: "Your admin scope could not be checked, so this was not allowed. Please try again.",
                        permission: asked,
                    });
                }
            }
        }
''' + OLD_TAIL

SPEC = {
    "marker": MARKER,
    "service": "default-api (104.194.8.181, /var/www/prod/default-api/dist)",
    "target": "middlewares/WorkdayPermissionGuard.js",
    "expected_md5": "0eb09c61fb9004fa7c607b3429a58760",
    "anchors": [
        ("const RequireWorkdayPermission = (key, options = {}) => {", 1),
        ("PermissionTreeService_1.default.contextForCaller(auth)", 1),
        ('const permissionTree_1 = require("../helpers/permissionTree");', 1),
        (OLD_EXPORTS, 1),
        (OLD_REQUIRES, 1),
        (OLD_POLICY, 1),
        (OLD_TAIL, 1),
    ],
    "edits": [
        ("export DUTY_SCOPE_REFUSAL", OLD_EXPORTS, NEW_EXPORTS, 1),
        ("require QueueDutyScopeService and AdminScopeService", OLD_REQUIRES, NEW_REQUIRES, 1),
        ("PE-5 per-contact-centre switch and reach check", OLD_POLICY, NEW_POLICY, 1),
        ("admin-scope check for somebody else's duty", OLD_TAIL, NEW_TAIL, 1),
    ],
    "install": [],
    "guard_keys": ["duty.own", "duty.others"],
}
