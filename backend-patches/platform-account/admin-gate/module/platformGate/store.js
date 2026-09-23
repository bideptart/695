"use strict";
/* Reads the admin identity out of schema mcm_control through the connection
   default-api already holds. Cache 30s, fail CLOSED on any database error. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.IdentityUnavailable = exports.CONTROL_SCHEMA = exports.CACHE_TTL_MS = void 0;
exports.clearIdentityCache = clearIdentityCache;
exports.loadIdentity = loadIdentity;
exports.loadApproval = loadApproval;
exports.consumeApproval = consumeApproval;
exports.companyOrganisation = companyOrganisation;
exports.CACHE_TTL_MS = 30000;
exports.CONTROL_SCHEMA = process.env.MCM_CONTROL_SCHEMA?.trim() || "mcm_control";
const cache = new Map();
function clearIdentityCache() {
    cache.clear();
}
const t = (name) => `\`${exports.CONTROL_SCHEMA}\`.\`${name}\``;
/* Column names follow platform-api/migrations/001_identity.sql and 003_approvals.sql. */
const ADMIN_SQL = `
SELECT u.uuid AS admin_uuid, u.email, u.status, u.legacy_admin_uuid,
       s.uuid AS session_uuid, s.revoked_at, s.expires_at, s.last_reauth_at
  FROM ${"${ADMIN_USER}"} u
  JOIN ${"${ADMIN_SESSION}"} s ON s.admin_user_uuid = u.uuid
 WHERE u.uuid = ? AND s.uuid = ?
 LIMIT 1`;
const GRANT_SQL = `
SELECT g.uuid, g.admin_user_uuid, g.scope_kind, g.scope_organisations, g.scope_companies,
       g.includes_future, g.granted_at, g.expires_at, g.revoked_at,
       r.role_key, r.is_system,
       GROUP_CONCAT(rp.permission_key) AS permission_keys
  FROM ${"${ADMIN_GRANT}"} g
  JOIN ${"${ADMIN_ROLE}"} r ON r.uuid = g.role_uuid
  LEFT JOIN ${"${ADMIN_ROLE_PERMISSION}"} rp ON rp.role_uuid = r.uuid
 WHERE g.admin_user_uuid = ?
 GROUP BY g.uuid, r.uuid`;
const APPROVAL_SQL = `
SELECT uuid, permission_key, requested_by, decided_by, status,
       expires_at, consumed_at
  FROM ${"${APPROVAL_REQUEST}"}
 WHERE uuid = ?
 LIMIT 1`;
function fill(sql) {
    return sql
        .replace("${ADMIN_USER}", t("admin_user"))
        .replace("${ADMIN_SESSION}", t("admin_session"))
        .replace("${ADMIN_GRANT}", t("admin_grant"))
        .replace("${ADMIN_ROLE}", t("admin_role"))
        .replace("${ADMIN_ROLE_PERMISSION}", t("admin_role_permission"))
        .replace("${APPROVAL_REQUEST}", t("approval_request"));
}
function ms(value) {
    if (value === null || value === undefined)
        return null;
    const d = value instanceof Date ? value : new Date(String(value));
    const n = d.getTime();
    return Number.isFinite(n) ? n : null;
}
function uuidList(value) {
    if (value === null || value === undefined)
        return [];
    if (Array.isArray(value))
        return value.map(String);
    const text = String(value).trim();
    if (text === "")
        return [];
    if (text.startsWith("[")) {
        try {
            const parsed = JSON.parse(text);
            return Array.isArray(parsed) ? parsed.map(String) : [];
        }
        catch {
            return [];
        }
    }
    return text.split(",").map((s) => s.trim()).filter((s) => s !== "");
}
async function rows(db, sql, replacements) {
    const result = await db.query(fill(sql), { replacements, type: "SELECT" });
    if (Array.isArray(result) && Array.isArray(result[0]))
        return result[0];
    return Array.isArray(result) ? result : [];
}
class IdentityUnavailable extends Error {
}
exports.IdentityUnavailable = IdentityUnavailable;
/**
 * The admin, their live grants and the session's re-auth stamp.
 * Returns null when the pair does not resolve; throws IdentityUnavailable when
 * the database could not answer, which the gate turns into a refusal.
 */
async function loadIdentity(db, adminUuid, sessionUuid, now = Date.now()) {
    const key = `${adminUuid}|${sessionUuid}`;
    const hit = cache.get(key);
    if (hit && now - hit.at < exports.CACHE_TTL_MS)
        return hit.value;
    let adminRows;
    let grantRows;
    try {
        adminRows = await rows(db, ADMIN_SQL, [adminUuid, sessionUuid]);
        grantRows = adminRows.length === 0 ? [] : await rows(db, GRANT_SQL, [adminUuid]);
    }
    catch (err) {
        cache.delete(key);
        throw new IdentityUnavailable(err?.message ?? "mcm_control is unreadable");
    }
    if (adminRows.length === 0) {
        cache.set(key, { at: now, value: null });
        return null;
    }
    const a = adminRows[0];
    const revokedAt = ms(a.revoked_at);
    const expiresAt = ms(a.expires_at);
    const sessionActive = (revokedAt === null || revokedAt > now) && (expiresAt === null || expiresAt > now);
    const grants = grantRows.map((g) => {
        const role = {
            key: String(g.role_key),
            isSystem: Number(g.is_system) === 1,
            permissions: uuidList(g.permission_keys),
        };
        return {
            uuid: String(g.uuid),
            adminUuid: String(g.admin_user_uuid),
            role,
            scopeKind: String(g.scope_kind),
            organisationUuids: uuidList(g.scope_organisations),
            companyUuids: uuidList(g.scope_companies),
            includesFuture: Number(g.includes_future) === 1,
            createdAtMs: ms(g.granted_at) ?? 0,
            expiresAtMs: ms(g.expires_at),
            revokedAtMs: ms(g.revoked_at),
        };
    });
    const value = {
        admin: {
            uuid: String(a.admin_uuid),
            email: String(a.email ?? ""),
            status: String(a.status),
        },
        grants,
        reauthAtMs: ms(a.last_reauth_at),
        sessionActive,
        legacyAdminUuid: a.legacy_admin_uuid === null || a.legacy_admin_uuid === undefined
            ? null
            : String(a.legacy_admin_uuid),
    };
    cache.set(key, { at: now, value });
    return value;
}
/** An approval request named by the caller. Never cached: it is single-use. */
async function loadApproval(db, approvalUuid) {
    let found;
    try {
        found = await rows(db, APPROVAL_SQL, [approvalUuid]);
    }
    catch (err) {
        throw new IdentityUnavailable(err?.message ?? "approval_request is unreadable");
    }
    if (found.length === 0)
        return null;
    const r = found[0];
    return {
        uuid: String(r.uuid),
        permissionKey: String(r.permission_key),
        requestedByUuid: String(r.requested_by),
        approvedByUuid: r.decided_by === null || r.decided_by === undefined
            ? null
            : String(r.decided_by),
        status: String(r.status),
        expiresAtMs: ms(r.expires_at) ?? 0,
        consumedAtMs: ms(r.consumed_at),
    };
}
/* D-PA2-3. Nothing used to write consumed_at, so one approved approval
   authorised unlimited calls for its whole window, for every two-person key.
   Single use is settled by the database, like the impersonation ticket: one
   conditional UPDATE that matches no rows the second time. */
const CONSUME_SQL = `
UPDATE ${"${APPROVAL_REQUEST}"}
   SET status = 'consumed', consumed_at = ?
 WHERE uuid = ? AND permission_key = ? AND requested_by = ?
   AND status = 'approved' AND consumed_at IS NULL AND expires_at > ?`;
function affectedRows(result) {
    if (Array.isArray(result)) {
        const meta = result[1];
        if (typeof meta === "number")
            return meta;
        if (meta && typeof meta.affectedRows === "number")
            return meta.affectedRows;
        if (typeof result[0] === "number")
            return result[0];
    }
    if (result && typeof result.affectedRows === "number")
        return result.affectedRows;
    return 0;
}
function sqlStamp(ms) {
    return new Date(ms).toISOString().replace("T", " ").replace("Z", "");
}
/**
 * Claims an approval exactly once. Returns false when it was already used, was
 * never approved, belongs to somebody else or has expired - all of which are one
 * refusal to the caller. A store that cannot answer also returns false.
 */
async function consumeApproval(db, approvalUuid, permissionKey, requestedByUuid, now = Date.now()) {
    try {
        const result = await db.query(fill(CONSUME_SQL), {
            replacements: [sqlStamp(now), approvalUuid, permissionKey, requestedByUuid, sqlStamp(now)],
        });
        return affectedRows(result) === 1;
    }
    catch (err) {
        console.error("platformGate: could not consume the approval:", err?.message ?? err);
        return false;
    }
}
/** True when this company sits inside the organisation, read from the tenant schema. */
async function companyOrganisation(db, companyUuid) {
    try {
        const found = await rows(db, "SELECT website_uuid FROM `companies` WHERE uuid = ? LIMIT 1", [companyUuid]);
        if (found.length === 0)
            return null;
        const v = found[0].website_uuid;
        return v === null || v === undefined ? null : String(v);
    }
    catch (err) {
        throw new IdentityUnavailable(err?.message ?? "companies is unreadable");
    }
}
