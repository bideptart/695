"use strict";
// The one decision function (contract 3.2). Fail closed at every arrow.
// Zero dependencies beyond the sibling files in this package.
Object.defineProperty(exports, "__esModule", { value: true });
exports.targetInScope = targetInScope;
exports.decide = decide;
const permissions_1 = require("./permissions");
function deny(reason, status) {
    return {
        outcome: 'refuse',
        status,
        reason,
        grantUuid: null,
        requiresReauth: false,
        requiresTwoPerson: false,
        breakGlass: false,
    };
}
function isLive(grant, now) {
    if (grant.revokedAtMs !== null && grant.revokedAtMs <= now)
        return false;
    if (grant.expiresAtMs !== null && grant.expiresAtMs <= now)
        return false;
    return true;
}
/** Scope test. A null target means a platform-wide action, which only `all` reaches. */
function targetInScope(grant, target, topLevelOnly) {
    if (grant.scopeKind !== 'all' && topLevelOnly)
        return false;
    if (grant.scopeKind === 'all') {
        if (grant.includesFuture)
            return true;
        const createdAt = target === null || target === void 0 ? void 0 : target.createdAtMs;
        if (createdAt === null || createdAt === undefined)
            return true;
        return createdAt <= grant.createdAtMs;
    }
    if (target === null)
        return false;
    if (grant.scopeKind === 'organisation') {
        const org = target.organisationUuid;
        if (!org)
            return false;
        return grant.organisationUuids.includes(org);
    }
    if (grant.scopeKind === 'company') {
        const company = target.companyUuid;
        if (!company)
            return false;
        return grant.companyUuids.includes(company);
    }
    return false; // unknown scope kind: fail closed
}
function decide(req) {
    // 1. Who is calling?
    const admin = req.admin;
    if (!admin || !admin.uuid)
        return deny('NO_ADMIN', 401);
    if (admin.status !== 'active')
        return deny('ADMIN_NOT_ACTIVE', 401);
    // 2. Which capability is this route?
    const key = req.permission;
    if (!key)
        return deny('ROUTE_HAS_NO_PERMISSION_KEY', 403);
    const def = (0, permissions_1.getPermission)(key);
    if (!def)
        return deny('UNKNOWN_PERMISSION_KEY', 403);
    // 3 and 4. A live grant whose role holds the key, over a target inside its scope.
    const live = req.grants.filter((g) => g.adminUuid === admin.uuid && isLive(g, req.now));
    const holdingKey = live.filter((g) => g.role.permissions.includes(key));
    if (holdingKey.length === 0) {
        return deny(live.length === 0 ? 'NO_LIVE_GRANT' : 'NO_GRANT_FOR_PERMISSION', 403);
    }
    const inScope = holdingKey.filter((g) => targetInScope(g, req.target, def.topLevelOnly));
    if (inScope.length === 0) {
        const scoped = holdingKey.some((g) => g.scopeKind !== 'all');
        return deny(scoped && def.topLevelOnly ? 'SCOPED_GRANT_CANNOT_HOLD_KEY' : 'TARGET_OUT_OF_SCOPE', 403);
    }
    // Widest grant wins, so the reason and the audit row name the grant actually relied on.
    const order = { all: 0, organisation: 1, company: 2 };
    const chosen = [...inScope].sort((a, b) => order[a.scopeKind] - order[b.scopeKind])[0];
    const breakGlass = chosen.role.key === 'break_glass';
    // 5. Is the capability sensitive?
    const needsReauth = (0, permissions_1.requiresReauth)(key);
    const needsTwoPerson = (0, permissions_1.requiresTwoPerson)(key, req.target);
    if (needsReauth) {
        const at = req.reauthAt;
        const stale = at === null || at === undefined || req.now - at > permissions_1.REAUTH_WINDOW_MS;
        const tooFarAhead = at !== null && at !== undefined && at - req.now > permissions_1.REAUTH_FUTURE_SKEW_MS;
        if (stale || tooFarAhead) {
            return {
                outcome: 'refuse',
                status: 403,
                reason: 'REAUTH_REQUIRED',
                grantUuid: chosen.uuid,
                requiresReauth: true,
                requiresTwoPerson: needsTwoPerson,
                breakGlass,
            };
        }
    }
    if (needsTwoPerson) {
        const a = req.approval;
        const usable = a !== null &&
            a !== undefined &&
            a.status === 'approved' &&
            a.permissionKey === key &&
            a.requestedByUuid === admin.uuid &&
            a.approvedByUuid !== null &&
            a.approvedByUuid !== admin.uuid &&
            a.consumedAtMs === null &&
            a.expiresAtMs > req.now;
        if (!usable) {
            return {
                outcome: 'pending',
                status: 202,
                reason: a === null || a === undefined ? 'SECOND_APPROVER_REQUIRED' : approvalReason(a, admin.uuid, key, req.now),
                grantUuid: chosen.uuid,
                requiresReauth: needsReauth,
                requiresTwoPerson: true,
                breakGlass,
            };
        }
    }
    return {
        outcome: 'allow',
        status: 200,
        reason: 'ALLOWED',
        grantUuid: chosen.uuid,
        requiresReauth: needsReauth,
        requiresTwoPerson: needsTwoPerson,
        breakGlass,
    };
}
function approvalReason(a, adminUuid, key, now) {
    if (a.permissionKey !== key)
        return 'APPROVAL_FOR_ANOTHER_KEY';
    if (a.requestedByUuid !== adminUuid)
        return 'APPROVAL_BELONGS_TO_ANOTHER_ADMIN';
    if (a.status === 'rejected')
        return 'APPROVAL_REJECTED';
    if (a.status === 'consumed' || a.consumedAtMs !== null)
        return 'APPROVAL_ALREADY_USED';
    if (a.status === 'expired' || a.expiresAtMs <= now)
        return 'APPROVAL_EXPIRED';
    if (a.approvedByUuid === adminUuid)
        return 'SELF_APPROVAL_REFUSED';
    return 'SECOND_APPROVER_REQUIRED';
}
