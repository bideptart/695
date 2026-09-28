/* Company > Policies > Data retention: the nightly sweep.
 *
 * WHAT IT DOES
 *
 * Once a night, for every company: read the retention rule the admin saved under
 * Company > Policies (`company_policies.data_retention`), and for each kind of
 * file - call recordings (is_voicemail = 0) and voicemail messages
 * (is_voicemail = 1) - remove the files older than the limit:
 *
 *   1. the audio in storage         media-api DELETE /api/v1/delete (type "recording":
 *                                   both kinds are uploaded under that type)
 *   2. the transcript, if any       same call, `transcript_file`
 *   3. a voicemail's local copy     /opt/call-recordings/storage/voicemail/default/<company>/<file>
 *                                   (the phone-side mailbox plays from there)
 *   4. the pointers on the call     call_history.recording_file / transcript_file set NULL
 *
 * The call itself stays in the log - the retention rule is about the audio, not
 * the fact that a call happened. Each removal is written to
 * `<tenant>.retention_sweep_log` so an admin's question "where did that
 * recording go" has an answer.
 *
 * DRY RUN BY DEFAULT
 *
 * RETENTION_SWEEP_MODE=apply is the only thing that deletes. Anything else
 * (unset, "dry-run", a typo) reports what would go and touches nothing. The
 * first nights on a server run dry so the numbers can be read before a single
 * file is removed.
 *
 * WHAT IT WILL NOT DO
 *
 * A legal hold set on the company's retention policies (Retention screens,
 * `retention_policies.legal_hold`) stops the sweep for that kind of data. A
 * media delete that fails leaves the pointer in place so the file is tried again
 * the next night; nothing is ever unlinked from the call before storage has let
 * it go. One company's fault never stops the rest.
 *
 * The rule on the screen: "days" keeps a file for N days from the call's
 * start; "immediate" removes it on the next sweep; "indefinite" keeps it.
 */

import fs from "fs";
import path from "path";
import { Sequelize, QueryTypes } from "sequelize";
import Company from "@/models/Company";
import { tenantDb, sequelize as mainDb } from "@/config/database";
import { MediaApiService } from "@/services/MediaApiService";

export type RetentionKind = "call_recordings" | "voicemails";
export type RetentionMode = "indefinite" | "days" | "immediate";

export interface RetentionRule {
    mode: RetentionMode;
    days: number | null;
}

export interface SweepSummary {
    mode: "dry-run" | "apply";
    companies: number;
    skipped: number;
    scanned: number;
    removed: number;
    failed: number;
    held: number;
    details: string[];
}

const KINDS: RetentionKind[] = ["call_recordings", "voicemails"];
/* The Retention screens' data types that a legal hold on them freezes here. */
const HOLD_DATA_TYPES: Record<RetentionKind, string[]> = {
    call_recordings: ["recording", "transcript"],
    voicemails: ["voicemail"],
};
const DAYS_MIN = 1;
const DAYS_MAX = 3650;
const COMPANY_DEFAULT_TEMPLATE = "Company Default";

export const sweepMode = (): "dry-run" | "apply" =>
    String(process.env.RETENTION_SWEEP_MODE || "").trim().toLowerCase() === "apply" ? "apply" : "dry-run";

const batchSize = (): number => {
    const n = Number(process.env.RETENTION_SWEEP_BATCH);
    return Number.isFinite(n) && n > 0 ? Math.min(2000, Math.floor(n)) : 200;
};

export const voicemailDir = (): string =>
    process.env.VOICEMAIL_STORAGE_DIR || "/opt/call-recordings/storage/voicemail/default";

const parseJson = (value: any): any => {
    if (typeof value === "string") {
        try {
            return JSON.parse(value);
        } catch {
            return null;
        }
    }
    return value ?? null;
};

/** The rule for one kind, from the `company_policies` section. Anything unreadable is "keep". */
export const retentionRuleFrom = (policies: any, kind: RetentionKind): RetentionRule => {
    const node = policies && typeof policies === "object" ? policies?.data_retention?.[kind] : null;
    const mode = node?.mode;
    if (mode === "immediate") return { mode, days: null };
    if (mode === "days") {
        const days = Number(node?.days);
        if (!Number.isFinite(days) || days < DAYS_MIN) return { mode: "indefinite", days: null };
        return { mode, days: Math.min(DAYS_MAX, Math.floor(days)) };
    }
    return { mode: "indefinite", days: null };
};

/** The moment before which a file is too old to keep, or null when everything is kept. */
export const cutoffFor = (rule: RetentionRule, now: Date = new Date()): Date | null => {
    if (rule.mode === "immediate") return now;
    if (rule.mode === "days" && rule.days) return new Date(now.getTime() - rule.days * 86400 * 1000);
    return null;
};

const missingTable = (error: any): boolean =>
    /doesn't exist|ER_NO_SUCH_TABLE|no such table|Unknown database/i.test(String(error?.message || error));

/** `company_policies`, from the section store first and the template row second - the switch's own rule. */
export const readCompanyPolicies = async (db: Sequelize): Promise<any | null> => {
    try {
        const rows = (await db.query(
            "SELECT settings FROM company_settings WHERE section = 'company_policies' LIMIT 1",
            { type: QueryTypes.SELECT },
        )) as any[];
        if (rows.length && rows[0]?.settings != null) return parseJson(rows[0].settings);
    } catch (error) {
        if (!missingTable(error)) throw error;
    }
    const rows = (await db.query("SELECT settings FROM user_template WHERE name = :name LIMIT 1", {
        replacements: { name: COMPANY_DEFAULT_TEMPLATE },
        type: QueryTypes.SELECT,
    })) as any[];
    const settings = rows.length ? parseJson(rows[0]?.settings) : null;
    return settings && typeof settings === "object" ? parseJson(settings.company_policies) : null;
};

/** True when the Retention screens hold this kind of data for the company. A table that is not there yet means no hold. */
export const legalHoldFor = async (company_uuid: string, kind: RetentionKind): Promise<boolean> => {
    try {
        const rows = (await mainDb.query(
            "SELECT COUNT(*) AS n FROM retention_policies WHERE company_uuid = :company_uuid AND legal_hold = 1 AND data_type IN (:types)",
            { replacements: { company_uuid, types: HOLD_DATA_TYPES[kind] }, type: QueryTypes.SELECT },
        )) as any[];
        return Number(rows?.[0]?.n || 0) > 0;
    } catch (error) {
        if (missingTable(error)) return false;
        /* Cannot tell: hold. Deleting something under a hold is the one mistake this job must not make. */
        console.error("retentionSweep: legal hold check failed, holding.", (error as any)?.message || error);
        return true;
    }
};

const LOG_TABLE_SQL =
    "CREATE TABLE IF NOT EXISTS `retention_sweep_log` (" +
    "`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, " +
    "`kind` VARCHAR(20) NOT NULL, " +
    "`call_history_id` BIGINT NULL, " +
    "`call_uuid` VARCHAR(36) NULL, " +
    "`file_name` VARCHAR(64) NULL, " +
    "`transcript_file` VARCHAR(64) NULL, " +
    "`action` VARCHAR(12) NOT NULL, " +
    "`detail` VARCHAR(255) NULL, " +
    "`rule` VARCHAR(40) NULL, " +
    "`created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, " +
    "KEY `retention_sweep_log_kind` (`kind`, `created_at`)" +
    ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";

const describeRule = (rule: RetentionRule): string =>
    rule.mode === "days" ? `days:${rule.days}` : rule.mode;

/* The three removals for one row, in the order that keeps the call consistent:
   storage first, the local copy second, the pointers last. Throws on the first
   failure so the pointers stay and the row is retried next night. */
const removeFiles = async (company_uuid: string, kind: RetentionKind, row: any): Promise<void> => {
    await MediaApiService.callMediaApi("delete", "DELETE", {
        uuid: company_uuid,
        type: "recording",
        file_name: String(row.recording_file),
    });
    if (row.transcript_file) {
        await MediaApiService.callMediaApi("delete", "DELETE", {
            uuid: company_uuid,
            type: "recording",
            file_name: String(row.transcript_file),
        });
    }
    if (kind === "voicemails") {
        const local = path.join(voicemailDir(), company_uuid, String(row.recording_file));
        /* Only a plain file name may be joined onto the storage path. */
        if (path.basename(local) === String(row.recording_file) && fs.existsSync(local)) {
            fs.unlinkSync(local);
            for (const sidecar of [`${local}.uploaded`]) {
                if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
            }
        }
    }
};

export const sweepCompany = async (
    company: { uuid: string; db_name: string },
    db: Sequelize,
    summary: SweepSummary,
    now: Date = new Date(),
): Promise<void> => {
    const policies = await readCompanyPolicies(db);
    const apply = summary.mode === "apply";
    let logTableReady = false;

    for (const kind of KINDS) {
        const rule = retentionRuleFrom(policies, kind);
        const cutoff = cutoffFor(rule, now);
        if (!cutoff) continue;

        if (await legalHoldFor(company.uuid, kind)) {
            summary.held += 1;
            summary.details.push(`[${company.db_name}] ${kind}: legal hold, nothing removed`);
            continue;
        }

        const rows = (await db.query(
            "SELECT id, xml_cdr_uuid, recording_file, transcript_file, start_stamp FROM call_history " +
                "WHERE recording_file IS NOT NULL AND recording_file <> '' AND is_voicemail = :vm " +
                "AND start_stamp IS NOT NULL AND start_stamp < :cutoff ORDER BY id ASC LIMIT :limit",
            {
                replacements: { vm: kind === "voicemails" ? 1 : 0, cutoff, limit: batchSize() },
                type: QueryTypes.SELECT,
            },
        )) as any[];
        summary.scanned += rows.length;
        if (!rows.length) continue;

        if (!apply) {
            summary.details.push(
                `[${company.db_name}] ${kind} (${describeRule(rule)}): would remove ${rows.length} file(s) older than ${cutoff.toISOString()} - e.g. ${rows
                    .slice(0, 3)
                    .map((r) => r.recording_file)
                    .join(", ")}`,
            );
            continue;
        }

        if (!logTableReady) {
            await db.query(LOG_TABLE_SQL);
            logTableReady = true;
        }

        let removed = 0;
        for (const row of rows) {
            let action = "removed";
            let detail: string | null = null;
            try {
                await removeFiles(company.uuid, kind, row);
                await db.query(
                    "UPDATE call_history SET recording_file = NULL, transcript_file = NULL WHERE id = :id",
                    { replacements: { id: row.id }, type: QueryTypes.UPDATE },
                );
                removed += 1;
            } catch (error) {
                action = "failed";
                detail = String((error as any)?.message || error).slice(0, 255);
                summary.failed += 1;
            }
            await db.query(
                "INSERT INTO retention_sweep_log (kind, call_history_id, call_uuid, file_name, transcript_file, action, detail, rule) " +
                    "VALUES (:kind, :id, :call_uuid, :file_name, :transcript_file, :action, :detail, :rule)",
                {
                    replacements: {
                        kind,
                        id: row.id,
                        call_uuid: row.xml_cdr_uuid || null,
                        file_name: row.recording_file,
                        transcript_file: row.transcript_file || null,
                        action,
                        detail,
                        rule: describeRule(rule),
                    },
                    type: QueryTypes.INSERT,
                },
            );
        }
        summary.removed += removed;
        summary.details.push(
            `[${company.db_name}] ${kind} (${describeRule(rule)}): removed ${removed} of ${rows.length} older than ${cutoff.toISOString()}`,
        );
    }
};

/** Cron entry point. */
export const runRetentionSweep = async (now: Date = new Date()): Promise<SweepSummary> => {
    const summary: SweepSummary = {
        mode: sweepMode(),
        companies: 0,
        skipped: 0,
        scanned: 0,
        removed: 0,
        failed: 0,
        held: 0,
        details: [],
    };
    const companies: any[] = await Company.findAll({ attributes: ["uuid", "db_name"], raw: true });

    for (const company of companies) {
        if (!company?.db_name || !company?.uuid) continue;
        summary.companies += 1;
        let connection: Sequelize | null = null;
        try {
            connection = tenantDb(company.db_name);
            await sweepCompany(company, connection, summary, now);
        } catch (error: any) {
            summary.skipped += 1;
            if (!missingTable(error)) {
                console.error(`retentionSweep: [${company.db_name}] skipped:`, error?.message || error);
            }
        } finally {
            try {
                await connection?.close();
            } catch {
                /* already gone */
            }
        }
    }

    console.info(
        `retentionSweep (${summary.mode}): ${summary.companies} companies, ${summary.scanned} file(s) past their limit, ` +
            `${summary.removed} removed, ${summary.failed} failed, ${summary.held} held, ${summary.skipped} skipped.`,
    );
    summary.details.forEach((line) => console.info("retentionSweep:", line));
    return summary;
};

export default runRetentionSweep;
