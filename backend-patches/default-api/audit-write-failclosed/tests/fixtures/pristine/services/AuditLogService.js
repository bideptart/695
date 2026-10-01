"use strict";
/* Recording and reading administrative changes.
 *
 * WHY THIS EXISTS
 *
 * Before this, one feature wrote to one table: IpAllowlistService recorded
 * sign-in decisions into company_security_audit_logs. Every other
 * administrative act - changing a policy, moving a person, editing a role -
 * left no server-side trace. One of the two reference products has a full
 * audit viewer with an event stream; the other documents no configuration
 * audit log anywhere. We were nearer the second. This is the missing half.
 *
 * A FAILED WRITE HERE MUST NOT BREAK THE ACTION IT IS RECORDING
 *
 * `record()` never throws. If the log write fails, the change the admin asked
 * for still succeeds and the failure is written to the process log instead.
 *
 * That is a real trade-off and it is worth being explicit about which way it
 * goes and why. The other choice - refuse the change when it cannot be logged -
 * is defensible for a small number of very high-value acts, and if we ever want
 * it, it belongs on a named short list (granting the owner role, clearing a
 * legal hold), not as the default for every settings save. Making every save in
 * the product fail because an audit insert timed out would take the whole admin
 * surface down for a logging problem, and an operator would very reasonably rip
 * the logging out. Non-blocking by default, loud on failure.
 *
 * THE ACTOR IS THE REAL CALLER
 *
 * `actor_uuid` is taken from the authenticated request, never from the body,
 * and `acting_for_uuid` carries the impersonated person when there is one.
 * Support tooling is where audit logs usually start lying; this shape does not
 * let the impersonated identity overwrite the admin's.
 */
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
const uuid_1 = require("uuid");
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const CompanyAuditLog_1 = __importDefault(require("../models/CompanyAuditLog"));
const auditDiff_1 = require("../helpers/auditDiff");
const { redactAuditValue } = require("../helpers/auditRedaction");
/*MCM_AUDIT_OUTCOME_V1*/
const { normaliseOutcome, normaliseStatusCode } = require("../helpers/auditOutcome");
/* Mirrors migrations/20260908180000-create-company-audit-logs-table.js.
   Tenant migrations are not re-applied here, so the table is created on first
   use as well - same approach as sip_devices and retention_policies. */
const CREATE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS \`company_audit_logs\` (
  \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  \`uuid\` VARCHAR(36) NOT NULL,
  \`company_uuid\` VARCHAR(36) NOT NULL,
  \`actor_uuid\` VARCHAR(36) NULL,
  \`actor_role\` VARCHAR(20) NULL,
  \`acting_for_uuid\` VARCHAR(36) NULL,
  \`action\` VARCHAR(60) NOT NULL,
  \`entity_type\` VARCHAR(40) NULL,
  \`entity_uuid\` VARCHAR(36) NULL,
  \`summary\` VARCHAR(255) NULL,
  \`changes\` TEXT NULL,
  \`client_ip\` VARCHAR(45) NULL,
  \`outcome\` VARCHAR(12) NOT NULL DEFAULT 'succeeded',
  \`status_code\` SMALLINT UNSIGNED NULL,
  /*MCM_INCALL_AUDIT_V1*/
  \`actor_extension\` VARCHAR(20) NULL,
  \`domain\` VARCHAR(120) NULL,
  \`meta\` JSON NULL,
  \`refusal_code\` VARCHAR(40) NULL,
  \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`company_audit_logs_uuid\` (\`uuid\`),
  KEY \`company_audit_logs_company_time\` (\`company_uuid\`, \`created_at\`),
  KEY \`company_audit_logs_entity\` (\`company_uuid\`, \`entity_type\`, \`entity_uuid\`),
  KEY \`company_audit_logs_actor\` (\`company_uuid\`, \`actor_uuid\`),
  KEY \`company_audit_logs_company_outcome_time\` (\`company_uuid\`, \`outcome\`, \`created_at\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;
let tableReady = null;
class AuditLogService {
    static ensureTable() {
        if (!tableReady) {
            tableReady = database_1.sequelize
                .query(CREATE_TABLE_SQL)
                .then(() => undefined)
                .catch((error) => {
                tableReady = null;
                throw error;
            });
        }
        return tableReady;
    }
    /** Never throws. See the header for why a logging failure does not fail the
     *  action that was being logged. */
    static record(actor, event) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            try {
                yield AuditLogService.ensureTable();
                /*MCM_INCALL_AUDIT_V1 -- contract docs/INCALL-AUDIT-CONTRACT-2026-09-24.md S4.
                   audit_uuid: an optional caller-minted id (record-control's `pause`
                   dispatches before this write completes and needs the row under the
                   SAME id it already published, contract S3a). actor_extension/domain/meta/
                   refusal_code: the four columns this table gained for the in-call audit row -
                   see migrations/20260924120000-company-audit-logs-incall-columns.js. */
                const mcmRow = yield CompanyAuditLog_1.default.create({
                    uuid: (event && event.audit_uuid) ? String(event.audit_uuid) : (0, uuid_1.v4)(),
                    company_uuid: actor.company_uuid,
                    actor_uuid: (_a = actor.actor_uuid) !== null && _a !== void 0 ? _a : null,
                    actor_role: (_b = actor.actor_role) !== null && _b !== void 0 ? _b : null,
                    acting_for_uuid: (_c = actor.acting_for_uuid) !== null && _c !== void 0 ? _c : null,
                    action: event.action,
                    entity_type: (_d = event.entity_type) !== null && _d !== void 0 ? _d : null,
                    entity_uuid: (_e = event.entity_uuid) !== null && _e !== void 0 ? _e : null,
                    summary: event.summary ? String(event.summary).slice(0, 255) : null,
                    changes: event.changes ? JSON.stringify(redactAuditValue(event.changes)) : null,
                    client_ip: (_f = actor.client_ip) !== null && _f !== void 0 ? _f : null,
                    /*MCM_AUDIT_OUTCOME_V1: normalised rather than trusted.
                       outcome is NOT NULL VARCHAR(12) and status_code is
                       SMALLINT UNSIGNED; a caller that hands over neither
                       gets "succeeded" and NULL, which is what every row
                       written before this change meant. */
                    outcome: normaliseOutcome(event.outcome),
                    status_code: normaliseStatusCode(event.status_code),
                    /*MCM_INCALL_AUDIT_V1*/
                    actor_extension: (actor && actor.actor_extension) ? String(actor.actor_extension) : null,
                    domain: (actor && actor.domain) ? String(actor.domain) : null,
                    meta: (event && event.meta) ? JSON.stringify(event.meta) : null,
                    refusal_code: (event && event.refusal_code) ? String(event.refusal_code).slice(0, 40) : null,
                });
                return { audit_id: mcmRow.uuid };
            }
            catch (error) {
                /* Loud, but not fatal to the caller. */
                console.error(`[AUDIT] failed to record ${event.action} for company ${actor.company_uuid}: ${(_g = error === null || error === void 0 ? void 0 : error.message) !== null && _g !== void 0 ? _g : error}`);
                /*MCM_INCALL_AUDIT_V1*/
                return null;
            }
        });
    }
    static list(company_uuid_1) {
        return __awaiter(this, arguments, void 0, function* (company_uuid, q = {}) {
            yield AuditLogService.ensureTable();
            const page = Math.max(1, Number(q.page) || 1);
            const limit = Math.min(200, Math.max(1, Number(q.limit) || 50));
            const where = { company_uuid };
            if (q.action_prefix)
                where.action = { [sequelize_1.Op.like]: `${q.action_prefix}%` };
            if (q.entity_type)
                where.entity_type = q.entity_type;
            if (q.entity_uuid)
                where.entity_uuid = q.entity_uuid;
            if (q.actor_uuid)
                where.actor_uuid = q.actor_uuid;
            if (q.from || q.to) {
                where.created_at = {};
                if (q.from)
                    where.created_at[sequelize_1.Op.gte] = new Date(q.from);
                if (q.to)
                    where.created_at[sequelize_1.Op.lte] = new Date(q.to);
            }
            const { rows, count } = yield CompanyAuditLog_1.default.findAndCountAll({
                where,
                order: [["created_at", "DESC"], ["id", "DESC"]],
                offset: (page - 1) * limit,
                limit,
                raw: true,
            });
            return {
                // Protect historical entries on read without rewriting evidence.
                rows: rows.map((row) => {
                    if (!row.changes) return row;
                    let changes;
                    try { changes = typeof row.changes === "string" ? JSON.parse(row.changes) : row.changes; }
                    catch (_) { changes = { unparsed: { from: null, to: "[historical value hidden]" } }; }
                    return { ...row, changes: JSON.stringify(redactAuditValue(changes)) };
                }),
                total: count,
                page,
                limit,
            };
        });
    }
}
/** Field-level before/after. The logic is pure and lives in
 *  helpers/auditDiff.ts so it can be tested without a database; this is the
 *  call site the features use. */
AuditLogService.diff = auditDiff_1.diffFields;
exports.default = AuditLogService;
