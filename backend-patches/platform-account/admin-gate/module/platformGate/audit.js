"use strict";
/* admin_action_audit: one row per decision, allow and refuse alike, chained by
   SHA-256 so an edit is detectable. Contract 3.4.
   Columns follow platform-api/migrations/002_audit.sql. */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.GENESIS_HASH = void 0;
exports.canonical = canonical;
exports.rowHash = rowHash;
exports.writeAudit = writeAudit;
exports.verifyChain = verifyChain;
const crypto_1 = __importDefault(require("crypto"));
const store_1 = require("./store");
exports.GENESIS_HASH = "0".repeat(64);
const changesJson = (changes) => changes === undefined || changes === null ? null : JSON.stringify(changes);
/** The canonical string a row's hash is taken over. Order is part of the contract. */
function canonical(row, occurredAtIso, prevHash, requestId) {
    return [
        prevHash,
        occurredAtIso,
        row.adminUuid ?? "",
        row.adminEmail ?? "",
        row.ip ?? "",
        row.userAgent ?? "",
        row.permissionKey ?? "",
        row.method,
        row.route,
        row.targetType ?? "",
        row.targetId ?? "",
        row.companyUuid ?? "",
        row.organisationUuid ?? "",
        changesJson(row.changes) ?? "",
        row.outcome,
        row.reason,
        String(row.statusCode),
        requestId,
        row.impersonationUuid ?? "",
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
/** Writes one audit row. Never throws: a failed write is loud, but the decision still stands. */
async function writeAudit(db, row) {
    const occurredAt = stamp(new Date());
    const requestId = row.requestId && row.requestId.trim() !== "" ? row.requestId : crypto_1.default.randomUUID();
    try {
        const tail = await db.query(TAIL_SQL, { type: "SELECT" });
        const list = Array.isArray(tail) && Array.isArray(tail[0]) ? tail[0] : tail;
        const prev = Array.isArray(list) && list.length > 0 ? String(list[0].row_hash) : exports.GENESIS_HASH;
        const hash = rowHash(row, occurredAt, prev, requestId);
        await db.query(INSERT_SQL, {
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
                row.impersonationUuid ?? null,
                row.isRead === true ? 1 : 0,
                prev,
                hash,
            ],
        });
        return hash;
    }
    catch (err) {
        console.error("platformGate: audit write failed:", err?.message ?? err);
        return null;
    }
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
