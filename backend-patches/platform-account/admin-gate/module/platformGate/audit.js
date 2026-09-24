"use strict";
/* admin_action_audit: one row per decision, allow and refuse alike, chained by
   SHA-256 so an edit is detectable. Contract 3.4.
   Columns follow platform-api/migrations/002_audit.sql. */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuditUnavailableError = exports.GENESIS_HASH = void 0;
exports.canonical = canonical;
exports.rowHash = rowHash;
exports.writeAudit = writeAudit;
exports.verifyChain = verifyChain;
const crypto_1 = __importDefault(require("crypto"));
const store_1 = require("./store");
exports.GENESIS_HASH = "0".repeat(64);
/** Thrown when the row cannot be written. The gate fails CLOSED on this: the
    caller gets 500 AUDIT_UNAVAILABLE, never the outcome that was decided - an
    admin action nobody can prove happened is worse than a refused one. */
class AuditUnavailableError extends Error {
    constructor(requestId, wrapped) {
        super(`admin_action_audit write failed (request ${requestId}): ${wrapped instanceof Error ? wrapped.message : String(wrapped)}`);
        this.code = "AUDIT_UNAVAILABLE";
        this.name = "AuditUnavailableError";
        this.requestId = requestId;
        this.wrapped = wrapped;
    }
}
exports.AuditUnavailableError = AuditUnavailableError;
const changesJson = (changes) => changes === undefined || changes === null ? null : JSON.stringify(changes);
/** The canonical string a row's hash is taken over. Order is part of the contract. */
function canonical(row, occurredAtIso, prevHash, requestId) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l;
    return [
        prevHash,
        occurredAtIso,
        (_a = row.adminUuid) !== null && _a !== void 0 ? _a : "",
        (_b = row.adminEmail) !== null && _b !== void 0 ? _b : "",
        (_c = row.ip) !== null && _c !== void 0 ? _c : "",
        (_d = row.userAgent) !== null && _d !== void 0 ? _d : "",
        (_e = row.permissionKey) !== null && _e !== void 0 ? _e : "",
        row.method,
        row.route,
        (_f = row.targetType) !== null && _f !== void 0 ? _f : "",
        (_g = row.targetId) !== null && _g !== void 0 ? _g : "",
        (_h = row.companyUuid) !== null && _h !== void 0 ? _h : "",
        (_j = row.organisationUuid) !== null && _j !== void 0 ? _j : "",
        (_k = changesJson(row.changes)) !== null && _k !== void 0 ? _k : "",
        row.outcome,
        row.reason,
        String(row.statusCode),
        requestId,
        (_l = row.impersonationUuid) !== null && _l !== void 0 ? _l : "",
        row.isRead === true ? "1" : "0",
    ].join("");
}
function rowHash(row, occurredAtIso, prevHash, requestId) {
    return crypto_1.default
        .createHash("sha256")
        .update(canonical(row, occurredAtIso, prevHash, requestId))
        .digest("hex");
}
const table = `\`${store_1.CONTROL_SCHEMA}\`.\`admin_action_audit\``;
const INSERT_SQL = `
INSERT INTO ${table}
 (occurred_at, actor_uuid, actor_email, ip, user_agent, permission_key,
  method, route, target_type, target_id, company_uuid, organisation_uuid,
  changes, outcome, reason, status_code, request_id, impersonation_uuid,
  is_read, prev_hash, row_hash)
VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`;
const TAIL_SQL = `SELECT row_hash FROM ${table} ORDER BY id DESC LIMIT 1`;
/** MySQL DATETIME(3) wants a plain stamp, and the hash is taken over the same text. */
function stamp(d) {
    return d.toISOString().replace("T", " ").replace("Z", "");
}
/* Serialises the hash-chain write across concurrent requests without a locking
   read. SELECT ... FOR UPDATE needs the UPDATE privilege MySQL 8.0.13+ requires
   for any locking read, which the append-only grant (scripts/mysql-audit-
   grants.sql in platform-api: SELECT, INSERT only, UPDATE and DELETE explicitly
   revoked) deliberately does not hold - a plain SELECT plus a named lock does
   the same one-writer-at-a-time job with only SELECT and INSERT. The lock name
   is schema-qualified so a staging stack on the same MySQL server cannot
   serialise production's writes by accident (named locks are server-wide, not
   per-schema). */
function auditChainLockName() {
    const name = `${store_1.CONTROL_SCHEMA}.admin_action_audit`;
    return name.length <= 64 ? name : name.slice(0, 64);
}
const LOCK_WAIT_SECONDS = 5;
function firstRow(result) {
    const list = Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result;
    return Array.isArray(list) ? list[0] : undefined;
}
/** Writes one audit row, or throws AuditUnavailableError. Never swallows a
    failure: the gate fails closed on this (contract update, 23 September -
    a request whose action cannot be logged must not be let through, and a
    refusal that cannot be logged must not look like an ordinary refusal). */
function writeAudit(db, row) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        const occurredAt = stamp(new Date());
        const requestId = row.requestId && row.requestId.trim() !== "" ? row.requestId : crypto_1.default.randomUUID();
        const lockName = auditChainLockName();
        try {
            return yield db.transaction((tx) => __awaiter(this, void 0, void 0, function* () {
                var _a, _b, _c;
                const gotResult = yield db.query("SELECT GET_LOCK(?, ?) AS got", {
                    replacements: [lockName, LOCK_WAIT_SECONDS], type: "SELECT", transaction: tx,
                });
                const got = Number((_b = (_a = firstRow(gotResult)) === null || _a === void 0 ? void 0 : _a.got) !== null && _b !== void 0 ? _b : 0);
                if (got !== 1) {
                    throw new Error(`could not take the audit-chain lock (${lockName}) within ${LOCK_WAIT_SECONDS}s`);
                }
                try {
                    const tail = yield db.query(TAIL_SQL, { type: "SELECT", transaction: tx });
                    const list = Array.isArray(tail) && Array.isArray(tail[0]) ? tail[0] : tail;
                    const prev = Array.isArray(list) && list.length > 0 ? String(list[0].row_hash) : exports.GENESIS_HASH;
                    const hash = rowHash(row, occurredAt, prev, requestId);
                    yield db.query(INSERT_SQL, {
                        replacements: [
                            occurredAt,
                            row.adminUuid,
                            row.adminEmail,
                            row.ip,
                            row.userAgent,
                            row.permissionKey,
                            row.method,
                            row.route,
                            row.targetType,
                            row.targetId,
                            row.companyUuid,
                            row.organisationUuid,
                            changesJson(row.changes),
                            row.outcome,
                            row.reason,
                            row.statusCode,
                            requestId,
                            (_c = row.impersonationUuid) !== null && _c !== void 0 ? _c : null,
                            row.isRead === true ? 1 : 0,
                            prev,
                            hash,
                        ],
                        transaction: tx,
                    });
                    /* Commits NOW, on this same pinned connection, before releasing
                       the lock below. Sequelize's own commit-after-callback still
                       runs after this and is a harmless no-op - but without this
                       explicit one, RELEASE_LOCK runs BEFORE the row is durable,
                       so the very next waiter's tail-read can miss it: reproduced
                       reliably under 20 concurrent writers (a broken chain every
                       run) and fixed by moving the commit here. */
                    yield db.query("COMMIT", { transaction: tx });
                    return hash;
                }
                finally {
                    yield db.query("SELECT RELEASE_LOCK(?) AS released", {
                        replacements: [lockName], transaction: tx,
                    }).catch(() => undefined);
                }
            }));
        }
        catch (err) {
            console.error(`platformGate: audit write failed (request ${requestId}):`, (_a = err === null || err === void 0 ? void 0 : err.message) !== null && _a !== void 0 ? _a : err);
            throw new AuditUnavailableError(requestId, err);
        }
    });
}
/** Recomputes a chain, so a test or an auditor can prove nothing was edited. */
function verifyChain(links, toRow) {
    let expectedPrev = exports.GENESIS_HASH;
    for (let i = 0; i < links.length; i += 1) {
        const link = links[i];
        if (link.prev_hash !== expectedPrev)
            return i;
        const iso = link.occurred_at instanceof Date ? stamp(link.occurred_at) : String(link.occurred_at);
        if (rowHash(toRow(link), iso, link.prev_hash, link.request_id) !== link.row_hash)
            return i;
        expectedPrev = link.row_hash;
    }
    return -1;
}
