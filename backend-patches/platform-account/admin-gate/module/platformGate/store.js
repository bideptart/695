"use strict";
/* Reads the admin identity out of schema mcm_control through the connection
   default-api already holds. Cache 30s, fail CLOSED on any database error. */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.IdentityUnavailable = exports.CONTROL_SCHEMA = exports.CACHE_TTL_MS = void 0;
exports.mainSchemaName = mainSchemaName;
exports.clearIdentityCache = clearIdentityCache;
exports.loadIdentity = loadIdentity;
exports.loadApproval = loadApproval;
exports.consumeApproval = consumeApproval;
exports.companyOrganisation = companyOrganisation;
exports.CACHE_TTL_MS = 30000;
exports.CONTROL_SCHEMA = ((_a = process.env.MCM_CONTROL_SCHEMA) === null || _a === void 0 ? void 0 : _a.trim()) || "mcm_control";
/* D-PA2-13. Under the gate's own pool (PA-GAP-2), `database:` is
   PLATFORM_GATE_DB_NAME (mcm_control) - a query against `companies` with no
   schema qualifier resolved there, where no such table exists, instead of
   the main database where it actually lives. Every main-database table the
   gate reads (today: only `companies`) is qualified with this name. db.ts
   probes it at boot, so a wrong or absent value refuses to start rather than
   403ing every company-scoped route at runtime. */
function mainSchemaName() {
    var _a;
    return ((_a = process.env.PLATFORM_GATE_MAIN_DB_NAME) === null || _a === void 0 ? void 0 : _a.trim()) || "mycountrymobile_db";
}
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
/* One row per (grant, permission key), not GROUP_CONCAT: MySQL's default
   group_concat_max_len is 1024 bytes, and platform_owner alone (the whole
   catalogue) concatenates past that and gets silently truncated - found
   proving the audit-chain fix against the real scoped grant, not by
   inspection. Aggregated in code by groupGrantRows() below instead, so no
   server-side string limit can ever drop a key. */
const GRANT_SQL = `
SELECT g.uuid, g.admin_user_uuid, g.scope_kind, g.scope_organisations, g.scope_companies,
       g.includes_future, g.granted_at, g.expires_at, g.revoked_at,
       r.role_key, r.is_system,
       rp.permission_key
  FROM ${"${ADMIN_GRANT}"} g
  JOIN ${"${ADMIN_ROLE}"} r ON r.uuid = g.role_uuid
  LEFT JOIN ${"${ADMIN_ROLE_PERMISSION}"} rp ON rp.role_uuid = r.uuid
 WHERE g.admin_user_uuid = ?`;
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
        catch (_a) {
            return [];
        }
    }
    return text.split(",").map((s) => s.trim()).filter((s) => s !== "");
}
function rows(db, sql, replacements) {
    return __awaiter(this, void 0, void 0, function* () {
        const result = yield db.query(fill(sql), { replacements, type: "SELECT" });
        if (Array.isArray(result) && Array.isArray(result[0]))
            return result[0];
        return Array.isArray(result) ? result : [];
    });
}
/** Folds GRANT_SQL's one-row-per-permission-key result into one row per grant,
    with a real array of keys - no string limit, so no key can be dropped. A
    grant whose role has zero permissions still appears once (the LEFT JOIN's
    single NULL row), just with an empty array. */
function groupGrantRows(flat) {
    const byUuid = new Map();
    for (const r of flat) {
        const uuid = String(r.uuid);
        let g = byUuid.get(uuid);
        if (!g) {
            g = {
                uuid: r.uuid, admin_user_uuid: r.admin_user_uuid, scope_kind: r.scope_kind,
                scope_organisations: r.scope_organisations, scope_companies: r.scope_companies,
                includes_future: r.includes_future, granted_at: r.granted_at,
                expires_at: r.expires_at, revoked_at: r.revoked_at,
                role_key: r.role_key, is_system: r.is_system,
                permissionKeys: [],
            };
            byUuid.set(uuid, g);
        }
        if (r.permission_key !== null && r.permission_key !== undefined) {
            g.permissionKeys.push(String(r.permission_key));
        }
    }
    return [...byUuid.values()];
}
class IdentityUnavailable extends Error {
}
exports.IdentityUnavailable = IdentityUnavailable;
/**
 * The admin, their live grants and the session's re-auth stamp.
 * Returns null when the pair does not resolve; throws IdentityUnavailable when
 * the database could not answer, which the gate turns into a refusal.
 */
function loadIdentity(db_1, adminUuid_1, sessionUuid_1) {
    return __awaiter(this, arguments, void 0, function* (db, adminUuid, sessionUuid, now = Date.now()) {
        var _a, _b;
        const key = `${adminUuid}|${sessionUuid}`;
        const hit = cache.get(key);
        if (hit && now - hit.at < exports.CACHE_TTL_MS)
            return hit.value;
        let adminRows;
        let grantRows;
        try {
            adminRows = yield rows(db, ADMIN_SQL, [adminUuid, sessionUuid]);
            grantRows = adminRows.length === 0 ? [] : yield rows(db, GRANT_SQL, [adminUuid]);
        }
        catch (err) {
            cache.delete(key);
            throw new IdentityUnavailable((_a = err === null || err === void 0 ? void 0 : err.message) !== null && _a !== void 0 ? _a : "mcm_control is unreadable");
        }
        if (adminRows.length === 0) {
            cache.set(key, { at: now, value: null });
            return null;
        }
        const a = adminRows[0];
        const revokedAt = ms(a.revoked_at);
        const expiresAt = ms(a.expires_at);
        const sessionActive = (revokedAt === null || revokedAt > now) && (expiresAt === null || expiresAt > now);
        const grouped = groupGrantRows(grantRows);
        const grants = grouped.map((g) => {
            var _a;
            const role = {
                key: String(g.role_key),
                isSystem: Number(g.is_system) === 1,
                permissions: g.permissionKeys,
            };
            return {
                uuid: String(g.uuid),
                adminUuid: String(g.admin_user_uuid),
                role,
                scopeKind: String(g.scope_kind),
                organisationUuids: uuidList(g.scope_organisations),
                companyUuids: uuidList(g.scope_companies),
                includesFuture: Number(g.includes_future) === 1,
                createdAtMs: (_a = ms(g.granted_at)) !== null && _a !== void 0 ? _a : 0,
                expiresAtMs: ms(g.expires_at),
                revokedAtMs: ms(g.revoked_at),
            };
        });
        const value = {
            admin: {
                uuid: String(a.admin_uuid),
                email: String((_b = a.email) !== null && _b !== void 0 ? _b : ""),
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
    });
}
/** An approval request named by the caller. Never cached: it is single-use. */
function loadApproval(db, approvalUuid) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a, _b;
        let found;
        try {
            found = yield rows(db, APPROVAL_SQL, [approvalUuid]);
        }
        catch (err) {
            throw new IdentityUnavailable((_a = err === null || err === void 0 ? void 0 : err.message) !== null && _a !== void 0 ? _a : "approval_request is unreadable");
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
            expiresAtMs: (_b = ms(r.expires_at)) !== null && _b !== void 0 ? _b : 0,
            consumedAtMs: ms(r.consumed_at),
        };
    });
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
function consumeApproval(db_1, approvalUuid_1, permissionKey_1, requestedByUuid_1) {
    return __awaiter(this, arguments, void 0, function* (db, approvalUuid, permissionKey, requestedByUuid, now = Date.now()) {
        var _a;
        try {
            const result = yield db.query(fill(CONSUME_SQL), {
                replacements: [sqlStamp(now), approvalUuid, permissionKey, requestedByUuid, sqlStamp(now)],
            });
            return affectedRows(result) === 1;
        }
        catch (err) {
            console.error("platformGate: could not consume the approval:", (_a = err === null || err === void 0 ? void 0 : err.message) !== null && _a !== void 0 ? _a : err);
            return false;
        }
    });
}
/** True when this company sits inside the organisation, read from the main
    database (D-PA2-13: qualified, not the gate's own mcm_control pool). */
function companyOrganisation(db, companyUuid) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        try {
            const found = yield rows(db, `SELECT website_uuid FROM \`${mainSchemaName()}\`.\`companies\` WHERE uuid = ? LIMIT 1`, [companyUuid]);
            if (found.length === 0)
                return null;
            const v = found[0].website_uuid;
            return v === null || v === undefined ? null : String(v);
        }
        catch (err) {
            throw new IdentityUnavailable((_a = err === null || err === void 0 ? void 0 : err.message) !== null && _a !== void 0 ? _a : "companies is unreadable");
        }
    });
}
