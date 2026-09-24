"use strict";
/*MCM_INCALL_AUDIT_V1 -- POST /api/internal/audit/incall.
 *
 * Contract: docs/INCALL-AUDIT-CONTRACT-2026-09-24.md S4. Guarded by
 * InternalAuditAuth (mounted in routers/internalRoute.js). The body is
 * validated against a STRICT allowlist of the contract's own columns - an
 * unrecognised field is 400, not silently dropped, because a silently
 * dropped field here is a silently wrong audit row, the exact failure mode
 * C9's own outcome columns were built to stop repeating.
 *
 * Inserts through AuditLogService.record() - the C9 writer
 * (backend-patches/default-api/audit-outcome/install/) - never a second,
 * duplicate INSERT. `record()` was extended (this package's dist patch) to
 * accept an optional client-supplied audit_uuid (record-control's `pause`
 * mints its own id and needs the row to land under that SAME id, per
 * contract S3a) and to return { audit_id }, where before it returned
 * nothing - existing callers that do not use the return value are
 * unaffected.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.recordIncallAudit = void 0;
const AuditLogService_1 = require("../services/AuditLogService");
const { sendError, sendSuccess } = require("../helpers/responseHelper");

const ACTIONS = new Set([
    "call.hangup.other", "call.transfer", "call.park", "call.unpark",
    "call.hold", "call.unhold", "call.conference.add", "call.conference.remove",
    "call.conference.member", "call.record.pause", "call.record.resume",
    "call.record.start", "call.record.stop",
]);
const OUTCOMES = new Set(["succeeded", "rejected"]);
const ALLOWED_FIELDS = new Set([
    "audit_id", "action", "outcome", "entity_type", "entity_uuid",
    "actor_uuid", "actor_extension", "company_uuid", "domain", "meta", "refusal_code",
]);

async function recordIncallAudit(req, res) {
    const b = req.body || {};
    const extraKeys = Object.keys(b).filter((k) => !ALLOWED_FIELDS.has(k));
    if (extraKeys.length) {
        return sendError(res, `unexpected field(s): ${extraKeys.join(", ")}`, null, 400);
    }

    const action = String(b.action || "").trim();
    const outcome = String(b.outcome || "").trim();
    const entity_type = String(b.entity_type || "call").trim();
    const entity_uuid = String(b.entity_uuid || "").trim();
    const actor_uuid = String(b.actor_uuid || "").trim();
    const actor_extension = b.actor_extension !== undefined && b.actor_extension !== null
        ? String(b.actor_extension) : null;
    const company_uuid = String(b.company_uuid || "").trim();
    const domain = b.domain !== undefined && b.domain !== null ? String(b.domain) : null;
    const meta = (b.meta && typeof b.meta === "object" && !Array.isArray(b.meta)) ? b.meta : {};
    const refusal_code = b.refusal_code ? String(b.refusal_code).slice(0, 40) : null;
    // A client-supplied id (record-control's `pause`, contract S3a). Loosely
    // shaped rather than strictly UUID-validated: the id is a correlation
    // key, never a security boundary (see e31's own docstring on this).
    const audit_uuid = b.audit_id !== undefined && b.audit_id !== null
        ? String(b.audit_id).trim().slice(0, 36) : undefined;

    if (!ACTIONS.has(action)) {
        return sendError(res, "action is not a recognised in-call audit action", null, 400);
    }
    if (!OUTCOMES.has(outcome)) {
        return sendError(res, "outcome must be succeeded or rejected", null, 400);
    }
    if (!entity_uuid) {
        return sendError(res, "entity_uuid is required", null, 400);
    }
    if (!company_uuid) {
        return sendError(res, "company_uuid is required", null, 400);
    }
    if (outcome === "rejected" && !refusal_code) {
        return sendError(res, "refusal_code is required when outcome is rejected", null, 400);
    }

    const result = await AuditLogService_1.default.record(
        { company_uuid, actor_uuid: actor_uuid || null, actor_extension, domain, client_ip: req.ip || null },
        { audit_uuid, action, entity_type, entity_uuid, outcome, meta, refusal_code },
    );
    if (!result || !result.audit_id) {
        return sendError(res, "could not record the audit row", null, 500);
    }
    return sendSuccess(res, "recorded", { audit_id: result.audit_id });
}
exports.recordIncallAudit = recordIncallAudit;
