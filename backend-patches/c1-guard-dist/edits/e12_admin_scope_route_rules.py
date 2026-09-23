"""default-api dist/services/AdminScopeService.js - the admin-scope route's half of N-1.

e11 puts provenance and the two new rules into `helpers/adminScope.js`. This is
the other end: the WRITE route must stamp provenance, must hand the decision the
value being asked for so the rules have something to compare, and must write
every refusal down.

Measured on 104.194.8.181 (`mcm-api-new`, `hostname` = `reliablesite`),
21 Sep 2026, read-only, md5 3cf64a4f187845b3426bc0b2a802c70d:

    granted_by            0 occurrences
    stampScopeProvenance  0 occurrences
    decideScopeChange     3 occurrences   <- positive control (import, hoist, call)
    effectiveScope        3 occurrences   <- positive control (import plus both readers)
    zzfakekeyzz           0 occurrences   <- negative control

WHY THE STAMPING IS INLINE AND NOT `helpers/settingsPrivilege.js`. The source
patch calls `stampScopeProvenance` from that helper, which only
`c1-settings-privilege/apply-settings-privilege.sh` installs. Requiring it here
would make this patcher fail at MODULE LOAD - the API not starting - on any box
where that package has not been deployed. Four lines inline cost nothing and
this file stops depending on another package's deploy order.

WHAT IS DELIBERATELY NOT CHANGED. `decideScopeChange` already refuses a caller
editing their OWN scope (`SCOPE_CHANGE_MESSAGES.OWN_SCOPE`, live at
helpers/adminScope.js:411) and already refuses a scoped non-ADMIN caller
outright (`CALLER_SCOPED`). Those two of the "three rules" are LIVE TODAY. This
edit adds the two that are not: owner-only ALL, and nobody wider than their own.
Rewriting a rule that already works would be a regression risk for no gain.

THE AUDIT. Two places, because they answer different questions. The refusals
here go to `console.warn` as one typed line carrying actor, target, company,
outcome and status - the shape the rest of this lane uses - and the ROUTE gains
`AuditTrail(SCOPE_RULES)` so the refusal also lands in `company_audit_logs`.
That second half is e13, on `middlewares/AuditTrail.js` and
`routers/adminScopeRoute.js`.

POSITION IN THE CHAIN (N-2's discipline). `services/AdminScopeService.js` is
patched by NO other package in this repository:

    grep -rl "services/AdminScopeService" backend-patches/ --include=*.py --include=*.sh
        -> this file only
    POS CTRL grep -rl "helpers/adminScope" ... -> e02, e03, e05, e11 (a file
        several packages really do name)

So one pin, the original live md5, and no blanket override.
"""

MARKER = "MCM_C1_SCOPE_ROUTE_RULES_V1"

# --- 1. the decision gets the value being asked for ------------------------
OLD_DECIDE = '''            const decision = (0, adminScope_1.decideScopeChange)({
                caller: { uuid: callerUuid, systemRole: caller.callerRole, scope: caller.effective_scope },
                target: { uuid: target.uuid, systemRole: targetIdentity.systemRole },
                level,
            });
            if (!decision.ok)
                return { ok: false, status: decision.status, message: decision.message };
'''
NEW_DECIDE = '''            /*''' + MARKER + ''' - the two new rules need to SEE the value being
               asked for, so it is normalised before the decision. Whether the
               ids exist is still checkScopeValue's job, below. "ALL" is the
               office token spelled out rather than imported, so this edit does
               not depend on another patcher having been applied. */
            const mcmOffices = raw === null || raw === void 0 ? void 0 : raw.admin_office_ids;
            const mcmAllOffices = String(mcmOffices !== null && mcmOffices !== undefined ? mcmOffices : "").trim().toUpperCase() === "ALL"
                || (Array.isArray(mcmOffices) && mcmOffices.some((item) => String(item !== null && item !== undefined ? item : "").trim().toUpperCase() === "ALL"))
                || level === "company";
            const mcmRequested = (0, adminScope_1.normaliseAdminScope)(raw);
            const decision = (0, adminScope_1.decideScopeChange)({
                caller: { uuid: callerUuid, systemRole: caller.callerRole, scope: caller.effective_scope },
                target: { uuid: target.uuid, systemRole: targetIdentity.systemRole },
                level,
                requested: mcmRequested,
                allOffices: mcmAllOffices,
            });
            if (!decision.ok) {
                console.warn("AdminScopeService: scope change refused", JSON.stringify({ actor: callerUuid, target: target.uuid, company: company_uuid, outcome: "failure", status: decision.status, message: decision.message }));
                return { ok: false, status: decision.status, message: decision.message };
            }
'''

# --- 2. a refused VALUE is written down too --------------------------------
OLD_VALUE = '''            const { scope, problems } = (0, adminScope_1.checkScopeValue)(raw, known, targetIdentity.systemRole);
            if (!scope || problems.length) {
                return { ok: false, status: 422, message: (_e = (_d = problems[0]) === null || _d === void 0 ? void 0 : _d.message) !== null && _e !== void 0 ? _e : "That scope is not valid.", problems };
            }
'''
NEW_VALUE = '''            const { scope, problems } = (0, adminScope_1.checkScopeValue)(raw, known, targetIdentity.systemRole);
            if (!scope || problems.length) {
                /*''' + MARKER + '''*/
                console.warn("AdminScopeService: scope value refused", JSON.stringify({ actor: callerUuid, target: target.uuid, company: company_uuid, outcome: "failure", status: 422, message: (_d = problems[0]) === null || _d === void 0 ? void 0 : _d.message }));
                return { ok: false, status: 422, message: (_e = (_d = problems[0]) === null || _d === void 0 ? void 0 : _d.message) !== null && _e !== void 0 ? _e : "That scope is not valid.", problems };
            }
'''

# --- 3. the stamp: this route becomes the only writer with any effect ------
OLD_WRITE = '''            /* Merge into the existing settings blob: never replace the rest of it. */
            const settings = Object.assign(Object.assign({}, ((_f = target.settings) !== null && _f !== void 0 ? _f : {})), { admin_scope: scope });
            yield User_2.default.update({ settings }, { where: { uuid: target.uuid, company_uuid } });
            companyCache(company_uuid).delete(`person:${target.uuid}`);
            console.log(`AdminScopeService: ${auth.uuid} set scope of ${target.uuid} (company ${company_uuid}) to ${JSON.stringify(scope)}`);
            return { ok: true, uuid: target.uuid, scope };
'''
NEW_WRITE = '''            /*''' + MARKER + ''' - only a scope written HERE carries provenance, and
               effectiveScope believes no stored scope without it. That is what
               makes this route the only writer of admin_scope with any effect. */
            const mcmStamped = Object.assign(Object.assign({}, scope), { granted_by: callerUuid, granted_at: new Date().toISOString() });
            /* Merge into the existing settings blob: never replace the rest of it. */
            const settings = Object.assign(Object.assign({}, ((_f = target.settings) !== null && _f !== void 0 ? _f : {})), { admin_scope: mcmStamped });
            yield User_2.default.update({ settings }, { where: { uuid: target.uuid, company_uuid } });
            companyCache(company_uuid).delete(`person:${target.uuid}`);
            console.log(`AdminScopeService: ${auth.uuid} set scope of ${target.uuid} (company ${company_uuid}) to ${JSON.stringify(mcmStamped)}`, JSON.stringify({ outcome: "succeeded", status: 200 }));
            return { ok: true, uuid: target.uuid, scope: mcmStamped };
'''

# --- 4. a scope that was DISBELIEVED says so in the log --------------------
OLD_CALLER = '''            const { scope, source } = (0, adminScope_1.effectiveScope)({
                role: callerRole,
                stored,
                site_uuid: (_d = row === null || row === void 0 ? void 0 : row.site_uuid) !== null && _d !== void 0 ? _d : null,
                managed_group_uuids: managed,
                member_group_uuids: members,
            });
'''
NEW_CALLER = '''            const { scope, source, ignored_stored } = (0, adminScope_1.effectiveScope)({
                role: callerRole,
                stored,
                site_uuid: (_d = row === null || row === void 0 ? void 0 : row.site_uuid) !== null && _d !== void 0 ? _d : null,
                managed_group_uuids: managed,
                member_group_uuids: members,
            });
            /*''' + MARKER + ''' - a stored scope that was not believed is never
               silent: somebody wrote it somewhere other than the admin-scope
               route, and that is worth seeing in the log. */
            if (ignored_stored)
                console.warn("AdminScopeService: a stored admin_scope was IGNORED", JSON.stringify({ actor: callerUuid, company: String((_b = auth.company_uuid) !== null && _b !== void 0 ? _b : ""), reason: ignored_stored, outcome: "failure" }));
'''

SPEC = {
    "marker": MARKER,
    "service": "default-api (104.194.8.181, /var/www/prod/default-api/dist)",
    "target": "services/AdminScopeService.js",
    "expected_md5": "3cf64a4f187845b3426bc0b2a802c70d",
    "anchors": [
        (OLD_DECIDE, 1),
        (OLD_VALUE, 1),
        (OLD_WRITE, 1),
        (OLD_CALLER, 1),
        # Positive controls, in the counts measured on the live file.
        ("decideScopeChange", 3),
        ("effectiveScope", 3),
        ("adminScope_1", 12),
        # Nothing of this edit may already be there by another hand.
        ("granted_by", 0),
        ("normaliseAdminScope", 0),
    ],
    "edits": [
        ("the decision sees the value being asked for, and refusals are logged", OLD_DECIDE, NEW_DECIDE, 1),
        ("a refused value is logged too", OLD_VALUE, NEW_VALUE, 1),
        ("the write stamps granted_by / granted_at", OLD_WRITE, NEW_WRITE, 1),
        ("a disbelieved stored scope is logged", OLD_CALLER, NEW_CALLER, 1),
    ],
    "install": [],
    "guard_keys": [],
}
