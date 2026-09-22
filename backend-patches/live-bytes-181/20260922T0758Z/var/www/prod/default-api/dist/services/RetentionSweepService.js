"use strict";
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
exports.runRetentionSweep = exports.sweepCompany = exports.legalHoldFor = exports.readCompanyPolicies = exports.cutoffFor = exports.retentionRuleFrom = exports.voicemailDir = exports.sweepMode = void 0;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const sequelize_1 = require("sequelize");
const Company_1 = __importDefault(require("../models/Company"));
const database_1 = require("../config/database");
const MediaApiService_1 = require("../services/MediaApiService");
const KINDS = ["call_recordings", "voicemails"];
/* The Retention screens' data types that a legal hold on them freezes here. */
const HOLD_DATA_TYPES = {
    call_recordings: ["recording", "transcript"],
    voicemails: ["voicemail"],
};
const DAYS_MIN = 1;
const DAYS_MAX = 3650;
const COMPANY_DEFAULT_TEMPLATE = "Company Default";
const sweepMode = () => String(process.env.RETENTION_SWEEP_MODE || "").trim().toLowerCase() === "apply" ? "apply" : "dry-run";
exports.sweepMode = sweepMode;
const batchSize = () => {
    const n = Number(process.env.RETENTION_SWEEP_BATCH);
    return Number.isFinite(n) && n > 0 ? Math.min(2000, Math.floor(n)) : 200;
};
const voicemailDir = () => process.env.VOICEMAIL_STORAGE_DIR || "/opt/call-recordings/storage/voicemail/default";
exports.voicemailDir = voicemailDir;
const parseJson = (value) => {
    if (typeof value === "string") {
        try {
            return JSON.parse(value);
        }
        catch (_a) {
            return null;
        }
    }
    return value !== null && value !== void 0 ? value : null;
};
/** The rule for one kind, from the `company_policies` section. Anything unreadable is "keep". */
const retentionRuleFrom = (policies, kind) => {
    var _a;
    const node = policies && typeof policies === "object" ? (_a = policies === null || policies === void 0 ? void 0 : policies.data_retention) === null || _a === void 0 ? void 0 : _a[kind] : null;
    const mode = node === null || node === void 0 ? void 0 : node.mode;
    if (mode === "immediate")
        return { mode, days: null };
    if (mode === "days") {
        const days = Number(node === null || node === void 0 ? void 0 : node.days);
        if (!Number.isFinite(days) || days < DAYS_MIN)
            return { mode: "indefinite", days: null };
        return { mode, days: Math.min(DAYS_MAX, Math.floor(days)) };
    }
    return { mode: "indefinite", days: null };
};
exports.retentionRuleFrom = retentionRuleFrom;
/** The moment before which a file is too old to keep, or null when everything is kept. */
const cutoffFor = (rule, now = new Date()) => {
    if (rule.mode === "immediate")
        return now;
    if (rule.mode === "days" && rule.days)
        return new Date(now.getTime() - rule.days * 86400 * 1000);
    return null;
};
exports.cutoffFor = cutoffFor;
const missingTable = (error) => /doesn't exist|ER_NO_SUCH_TABLE|no such table|Unknown database/i.test(String((error === null || error === void 0 ? void 0 : error.message) || error));
/** `company_policies`, from the section store first and the template row second - the switch's own rule. */
const readCompanyPolicies = (db) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    try {
        const rows = (yield db.query("SELECT settings FROM company_settings WHERE section = 'company_policies' LIMIT 1", { type: sequelize_1.QueryTypes.SELECT }));
        if (rows.length && ((_a = rows[0]) === null || _a === void 0 ? void 0 : _a.settings) != null)
            return parseJson(rows[0].settings);
    }
    catch (error) {
        if (!missingTable(error))
            throw error;
    }
    const rows = (yield db.query("SELECT settings FROM user_template WHERE name = :name LIMIT 1", {
        replacements: { name: COMPANY_DEFAULT_TEMPLATE },
        type: sequelize_1.QueryTypes.SELECT,
    }));
    const settings = rows.length ? parseJson((_b = rows[0]) === null || _b === void 0 ? void 0 : _b.settings) : null;
    return settings && typeof settings === "object" ? parseJson(settings.company_policies) : null;
});
exports.readCompanyPolicies = readCompanyPolicies;
/** True when the Retention screens hold this kind of data for the company. A table that is not there yet means no hold. */
const legalHoldFor = (company_uuid, kind) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    try {
        const rows = (yield database_1.sequelize.query("SELECT COUNT(*) AS n FROM retention_policies WHERE company_uuid = :company_uuid AND legal_hold = 1 AND data_type IN (:types)", { replacements: { company_uuid, types: HOLD_DATA_TYPES[kind] }, type: sequelize_1.QueryTypes.SELECT }));
        return Number(((_a = rows === null || rows === void 0 ? void 0 : rows[0]) === null || _a === void 0 ? void 0 : _a.n) || 0) > 0;
    }
    catch (error) {
        if (missingTable(error))
            return false;
        /* Cannot tell: hold. Deleting something under a hold is the one mistake this job must not make. */
        console.error("retentionSweep: legal hold check failed, holding.", (error === null || error === void 0 ? void 0 : error.message) || error);
        return true;
    }
});
exports.legalHoldFor = legalHoldFor;
const LOG_TABLE_SQL = "CREATE TABLE IF NOT EXISTS `retention_sweep_log` (" +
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
const describeRule = (rule) => rule.mode === "days" ? `days:${rule.days}` : rule.mode;
/* The three removals for one row, in the order that keeps the call consistent:
   storage first, the local copy second, the pointers last. Throws on the first
   failure so the pointers stay and the row is retried next night. */
const removeFiles = (company_uuid, kind, row) => __awaiter(void 0, void 0, void 0, function* () {
    yield MediaApiService_1.MediaApiService.callMediaApi("delete", "DELETE", {
        uuid: company_uuid,
        type: "recording",
        file_name: String(row.recording_file),
    });
    if (row.transcript_file) {
        yield MediaApiService_1.MediaApiService.callMediaApi("delete", "DELETE", {
            uuid: company_uuid,
            type: "recording",
            file_name: String(row.transcript_file),
        });
    }
    if (kind === "voicemails") {
        const local = path_1.default.join((0, exports.voicemailDir)(), company_uuid, String(row.recording_file));
        /* Only a plain file name may be joined onto the storage path. */
        if (path_1.default.basename(local) === String(row.recording_file) && fs_1.default.existsSync(local)) {
            fs_1.default.unlinkSync(local);
            for (const sidecar of [`${local}.uploaded`]) {
                if (fs_1.default.existsSync(sidecar))
                    fs_1.default.unlinkSync(sidecar);
            }
        }
    }
});
const sweepCompany = (company_1, db_1, summary_1, ...args_1) => __awaiter(void 0, [company_1, db_1, summary_1, ...args_1], void 0, function* (company, db, summary, now = new Date()) {
    const policies = yield (0, exports.readCompanyPolicies)(db);
    const apply = summary.mode === "apply";
    let logTableReady = false;
    for (const kind of KINDS) {
        const rule = (0, exports.retentionRuleFrom)(policies, kind);
        const cutoff = (0, exports.cutoffFor)(rule, now);
        if (!cutoff)
            continue;
        if (yield (0, exports.legalHoldFor)(company.uuid, kind)) {
            summary.held += 1;
            summary.details.push(`[${company.db_name}] ${kind}: legal hold, nothing removed`);
            continue;
        }
        const rows = (yield db.query("SELECT id, xml_cdr_uuid, recording_file, transcript_file, start_stamp FROM call_history " +
            "WHERE recording_file IS NOT NULL AND recording_file <> '' AND is_voicemail = :vm " +
            "AND start_stamp IS NOT NULL AND start_stamp < :cutoff ORDER BY id ASC LIMIT :limit", {
            replacements: { vm: kind === "voicemails" ? 1 : 0, cutoff, limit: batchSize() },
            type: sequelize_1.QueryTypes.SELECT,
        }));
        summary.scanned += rows.length;
        if (!rows.length)
            continue;
        if (!apply) {
            summary.details.push(`[${company.db_name}] ${kind} (${describeRule(rule)}): would remove ${rows.length} file(s) older than ${cutoff.toISOString()} - e.g. ${rows
                .slice(0, 3)
                .map((r) => r.recording_file)
                .join(", ")}`);
            continue;
        }
        if (!logTableReady) {
            yield db.query(LOG_TABLE_SQL);
            logTableReady = true;
        }
        let removed = 0;
        for (const row of rows) {
            let action = "removed";
            let detail = null;
            try {
                yield removeFiles(company.uuid, kind, row);
                yield db.query("UPDATE call_history SET recording_file = NULL, transcript_file = NULL WHERE id = :id", { replacements: { id: row.id }, type: sequelize_1.QueryTypes.UPDATE });
                removed += 1;
            }
            catch (error) {
                action = "failed";
                detail = String((error === null || error === void 0 ? void 0 : error.message) || error).slice(0, 255);
                summary.failed += 1;
            }
            yield db.query("INSERT INTO retention_sweep_log (kind, call_history_id, call_uuid, file_name, transcript_file, action, detail, rule) " +
                "VALUES (:kind, :id, :call_uuid, :file_name, :transcript_file, :action, :detail, :rule)", {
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
                type: sequelize_1.QueryTypes.INSERT,
            });
        }
        summary.removed += removed;
        summary.details.push(`[${company.db_name}] ${kind} (${describeRule(rule)}): removed ${removed} of ${rows.length} older than ${cutoff.toISOString()}`);
    }
});
exports.sweepCompany = sweepCompany;
/** Cron entry point. */
const runRetentionSweep = (...args_1) => __awaiter(void 0, [...args_1], void 0, function* (now = new Date()) {
    const summary = {
        mode: (0, exports.sweepMode)(),
        companies: 0,
        skipped: 0,
        scanned: 0,
        removed: 0,
        failed: 0,
        held: 0,
        details: [],
    };
    const companies = yield Company_1.default.findAll({ attributes: ["uuid", "db_name"], raw: true });
    for (const company of companies) {
        if (!(company === null || company === void 0 ? void 0 : company.db_name) || !(company === null || company === void 0 ? void 0 : company.uuid))
            continue;
        summary.companies += 1;
        let connection = null;
        try {
            connection = (0, database_1.tenantDb)(company.db_name);
            yield (0, exports.sweepCompany)(company, connection, summary, now);
        }
        catch (error) {
            summary.skipped += 1;
            if (!missingTable(error)) {
                console.error(`retentionSweep: [${company.db_name}] skipped:`, (error === null || error === void 0 ? void 0 : error.message) || error);
            }
        }
        finally {
            try {
                yield (connection === null || connection === void 0 ? void 0 : connection.close());
            }
            catch (_a) {
                /* already gone */
            }
        }
    }
    console.info(`retentionSweep (${summary.mode}): ${summary.companies} companies, ${summary.scanned} file(s) past their limit, ` +
        `${summary.removed} removed, ${summary.failed} failed, ${summary.held} held, ${summary.skipped} skipped.`);
    summary.details.forEach((line) => console.info("retentionSweep:", line));
    return summary;
});
exports.runRetentionSweep = runRetentionSweep;
exports.default = exports.runRetentionSweep;
