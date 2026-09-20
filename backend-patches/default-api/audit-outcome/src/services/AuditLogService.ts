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

import { v4 as uuidv4 } from "uuid";
import { Op } from "sequelize";
import { sequelize } from "@/config/database";
import CompanyAuditLog from "@/models/CompanyAuditLog";
import { ICompanyAuditLogAttributes } from "@/models/request/ICompanyAuditLogAttributes";
import { diffFields } from "@/helpers/auditDiff";
/*MCM_AUDIT_OUTCOME_V1*/
import { AuditOutcome, normaliseOutcome, normaliseStatusCode } from "@/helpers/auditOutcome";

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
  \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`company_audit_logs_uuid\` (\`uuid\`),
  KEY \`company_audit_logs_company_time\` (\`company_uuid\`, \`created_at\`),
  KEY \`company_audit_logs_entity\` (\`company_uuid\`, \`entity_type\`, \`entity_uuid\`),
  KEY \`company_audit_logs_actor\` (\`company_uuid\`, \`actor_uuid\`),
  KEY \`company_audit_logs_company_outcome_time\` (\`company_uuid\`, \`outcome\`, \`created_at\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

let tableReady: Promise<void> | null = null;

export interface AuditActor {
    company_uuid: string;
    actor_uuid?: string | null;
    actor_role?: string | null;
    acting_for_uuid?: string | null;
    client_ip?: string | null;
}

export interface AuditEvent {
    action: string;
    entity_type?: string | null;
    entity_uuid?: string | null;
    summary?: string | null;
    changes?: Record<string, { from: unknown; to: unknown }> | null;
    /*MCM_AUDIT_OUTCOME_V1*/
    /** What happened. Left off by a caller that does not know, which is then
     *  stored as "succeeded" - what every row written before 20 Sep 2026 meant,
     *  because the trail recorded 2xx and nothing else. */
    outcome?: AuditOutcome | null;
    /** The HTTP status the response finished with, or null when there is not
     *  one to give. */
    status_code?: number | null;
}

export interface AuditQuery {
    action_prefix?: string;
    entity_type?: string;
    entity_uuid?: string;
    actor_uuid?: string;
    from?: string;
    to?: string;
    page?: number;
    limit?: number;
}

class AuditLogService {
    public static ensureTable(): Promise<void> {
        if (!tableReady) {
            tableReady = sequelize
                .query(CREATE_TABLE_SQL)
                .then(() => undefined)
                .catch((error) => {
                    tableReady = null;
                    throw error;
                });
        }
        return tableReady;
    }

    /** Field-level before/after. The logic is pure and lives in
     *  helpers/auditDiff.ts so it can be tested without a database; this is the
     *  call site the features use. */
    public static diff = diffFields;

    /** Never throws. See the header for why a logging failure does not fail the
     *  action that was being logged. */
    public static async record(actor: AuditActor, event: AuditEvent): Promise<void> {
        try {
            await AuditLogService.ensureTable();
            await CompanyAuditLog.create({
                uuid: uuidv4(),
                company_uuid: actor.company_uuid,
                actor_uuid: actor.actor_uuid ?? null,
                actor_role: actor.actor_role ?? null,
                acting_for_uuid: actor.acting_for_uuid ?? null,
                action: event.action,
                entity_type: event.entity_type ?? null,
                entity_uuid: event.entity_uuid ?? null,
                summary: event.summary ? String(event.summary).slice(0, 255) : null,
                changes: event.changes ? JSON.stringify(event.changes) : null,
                client_ip: actor.client_ip ?? null,
                /*MCM_AUDIT_OUTCOME_V1: normalised rather than trusted. outcome
                   is NOT NULL VARCHAR(12) and status_code is SMALLINT UNSIGNED;
                   a caller that hands over neither gets "succeeded" and null. */
                outcome: normaliseOutcome(event.outcome),
                status_code: normaliseStatusCode(event.status_code),
            } as any);
        } catch (error: any) {
            /* Loud, but not fatal to the caller. */
            console.error(
                `[AUDIT] failed to record ${event.action} for company ${actor.company_uuid}: ${error?.message ?? error}`,
            );
        }
    }

    public static async list(
        company_uuid: string,
        q: AuditQuery = {},
    ): Promise<{ rows: ICompanyAuditLogAttributes[]; total: number; page: number; limit: number }> {
        await AuditLogService.ensureTable();

        const page = Math.max(1, Number(q.page) || 1);
        const limit = Math.min(200, Math.max(1, Number(q.limit) || 50));

        const where: any = { company_uuid };
        if (q.action_prefix) where.action = { [Op.like]: `${q.action_prefix}%` };
        if (q.entity_type) where.entity_type = q.entity_type;
        if (q.entity_uuid) where.entity_uuid = q.entity_uuid;
        if (q.actor_uuid) where.actor_uuid = q.actor_uuid;
        if (q.from || q.to) {
            where.created_at = {};
            if (q.from) where.created_at[Op.gte] = new Date(q.from);
            if (q.to) where.created_at[Op.lte] = new Date(q.to);
        }

        const { rows, count } = await CompanyAuditLog.findAndCountAll({
            where,
            order: [["created_at", "DESC"], ["id", "DESC"]],
            offset: (page - 1) * limit,
            limit,
            raw: true,
        });

        return {
            rows: rows as unknown as ICompanyAuditLogAttributes[],
            total: count,
            page,
            limit,
        };
    }
}

export default AuditLogService;
