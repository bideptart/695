/* Scheduled reports: the rows, and nothing else.
 *
 * A company says "email me the queue report every Monday at 7" and one row here
 * remembers it. default-api's cron reads the same table every quarter hour and
 * does the sending (it is the only service with a cron); this service owns the
 * reads and writes a person makes from the screen.
 *
 * WHY RAW SQL, AND WHY THE TABLE CREATES ITSELF
 *
 * Both for the reasons CompanySettingsRepository gives: the Sequelize model
 * classes in this service are re-pointed per request and are not safe for a
 * table another service reads, and tenant migrations only ever run when a tenant
 * database is first created. The `CREATE TABLE IF NOT EXISTS` below therefore
 * runs once per process per tenant, and carries the same DDL that was applied by
 * hand to the twenty-three databases that already existed.
 *
 * WHAT THIS FILE DELIBERATELY DOES NOT DO
 *
 * It does not decide which report types exist, and it does not work out when a
 * schedule next runs. Both live in default-api's ScheduledReportService, because
 * the cron is what has to agree with them - keeping a second copy here is how
 * the two quietly drift apart. This layer stores `report_type` and
 * `next_run_at` as given and checks only that the shape is sane.
 */

import { QueryTypes, Sequelize } from "sequelize";
import getSequelizeInstance from "@/config/database";
import { v4 as uuidv4 } from "uuid";

export class ReportScheduleError extends Error {
    public status: number;
    constructor(message: string, status: number = 400) {
        super(message);
        this.status = status;
    }
}

export interface ReportScheduleRow {
    uuid: string;
    name: string;
    report_type: string;
    filters: any;
    frequency: "daily" | "weekly" | "monthly";
    send_hour: number;
    send_day: number | null;
    timezone: string;
    recipients: string[];
    format: string;
    enabled: number;
    next_run_at: Date | string | null;
    last_run_at: Date | string | null;
    last_status: string | null;
    last_error: string | null;
    webhook_url?: string | null;
    created_by_name: string | null;
    created_at: Date | string | null;
    updated_at: Date | string | null;
}

const COLUMNS =
    "`uuid`, `name`, `report_type`, `filters`, `frequency`, `send_hour`, `send_day`, " +
    "`timezone`, `recipients`, `format`, `enabled`, `next_run_at`, `last_run_at`, " +
    "`last_status`, `last_error`, `created_by_name`, `created_at`, `updated_at`, `webhook_url`";

const CREATE_TABLE =
    "CREATE TABLE IF NOT EXISTS `report_schedules` (" +
    "`id` INT UNSIGNED NOT NULL AUTO_INCREMENT, " +
    "`uuid` VARCHAR(36) NOT NULL, " +
    "`name` VARCHAR(120) NOT NULL, " +
    "`report_type` VARCHAR(64) NOT NULL, " +
    "`filters` JSON NULL, " +
    "`frequency` ENUM('daily','weekly','monthly') NOT NULL, " +
    "`send_hour` TINYINT UNSIGNED NOT NULL DEFAULT 7, " +
    "`send_day` TINYINT UNSIGNED NULL, " +
    "`timezone` VARCHAR(64) NOT NULL DEFAULT 'UTC', " +
    "`recipients` JSON NOT NULL, " +
    "`format` VARCHAR(16) NOT NULL DEFAULT 'csv', " +
    "`enabled` TINYINT(1) NOT NULL DEFAULT 1, " +
    "`next_run_at` DATETIME NULL, " +
    "`last_run_at` DATETIME NULL, " +
    "`last_status` VARCHAR(16) NULL, " +
    "`last_error` VARCHAR(500) NULL, " +
    "`webhook_url` VARCHAR(500) NULL, " +
    "`created_by` VARCHAR(36) NULL, " +
    "`created_by_name` VARCHAR(120) NULL, " +
    "`created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, " +
    "`updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, " +
    "PRIMARY KEY (`id`), " +
    "UNIQUE KEY `report_schedules_uuid` (`uuid`), " +
    "KEY `report_schedules_due` (`enabled`, `next_run_at`)" +
    ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci";

/* Which tenants this process has already checked. The DDL is cheap but not free,
   and a list screen is opened often. */
const ensured = new Set<string>();

const FREQUENCIES = ["daily", "weekly", "monthly"];
/* Good enough to catch a typed mistake; the mail server is the real judge. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/*MCM_TENANT_HISTORY_V1 next_run_at arrives as JSON text ("2026-10-24T03:30:00.000Z": default-api's
  computeNextRun() is a Date sent through JSON) and MySQL in strict mode refuses that for a DATETIME
  ("Incorrect datetime value"), so no schedule could be created. Stored as 'YYYY-MM-DD HH:MM:SS' in UTC,
  the zone default-api's cron compares it in (UTC_TIMESTAMP()); a value with no zone is read as UTC. */
const toSqlUtc = (value: unknown): string | null => {
    if (value === null || value === undefined || value === "") return null;
    const text = typeof value === "string" ? value.trim() : value;
    if (typeof text === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text)) return text;
    const zoneless = typeof text === "string" && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(text);
    const when = new Date(zoneless ? `${(text as string).replace(" ", "T")}Z` : (text as string | number | Date));
    if (Number.isNaN(when.getTime())) throw new ReportScheduleError("The next send time is not a date");
    return when.toISOString().slice(0, 19).replace("T", " ");
};

/* MySQL stores JSON, but the driver hands it back as a string on some column
   types and as a value on others. Normalise once, here, so no screen has to. */
const parseJson = (value: any, fallback: any): any => {
    if (value === null || value === undefined) return fallback;
    if (typeof value !== "string") return value;
    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
};

const hydrate = (row: any): ReportScheduleRow => ({
    ...row,
    filters: parseJson(row?.filters, {}),
    recipients: parseJson(row?.recipients, []),
    enabled: Number(row?.enabled) ? 1 : 0,
});

export interface ScheduleInput {
    uuid?: string;
    name: string;
    report_type: string;
    filters?: any;
    frequency: string;
    send_hour?: number;
    send_day?: number | null;
    timezone?: string;
    recipients: string[];
    format?: string;
    enabled?: boolean;
    /* Computed by default-api, which owns the scheduling arithmetic. */
    next_run_at?: string | Date | null;
    /* MCM_WEBHOOK: optional https address the result is posted to. */
    webhook_url?: string | null;
}

export class ReportScheduleRepository {
    private static async connect(tenantDbName: string): Promise<Sequelize> {
        const sequelize = getSequelizeInstance(tenantDbName);
        if (!ensured.has(tenantDbName)) {
            await sequelize.query(CREATE_TABLE);
            /* MCM_WEBHOOK: a table made before 14 Sep 2026 has no webhook_url column. */
            const cols: any[] = await sequelize.query(
                "SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'report_schedules' AND column_name = 'webhook_url'",
                { type: QueryTypes.SELECT },
            );
            if (!Number(cols?.[0]?.n)) {
                await sequelize.query("ALTER TABLE `report_schedules` ADD COLUMN `webhook_url` VARCHAR(500) NULL");
            }
            ensured.add(tenantDbName);
        }
        return sequelize;
    }

    /* Rejects what would be meaningless rather than what is merely unusual, and
       returns a clean record so a screen cannot smuggle extra columns in. */
    private static clean(input: ScheduleInput): Required<Omit<ScheduleInput, "uuid">> {
        const name = String(input?.name || "").trim();
        if (!name) throw new ReportScheduleError("A name is required");
        if (name.length > 120) throw new ReportScheduleError("The name is too long");

        const reportType = String(input?.report_type || "").trim();
        if (!reportType) throw new ReportScheduleError("A report type is required");

        const frequency = String(input?.frequency || "").trim().toLowerCase();
        if (!FREQUENCIES.includes(frequency)) {
            throw new ReportScheduleError("Frequency must be daily, weekly or monthly");
        }

        const sendHour = Number(input?.send_hour ?? 7);
        if (!Number.isInteger(sendHour) || sendHour < 0 || sendHour > 23) {
            throw new ReportScheduleError("The send hour must be between 0 and 23");
        }

        /* Weekly counts 1=Monday to 7=Sunday. Monthly stops at 28 so that a
           schedule cannot skip February. Daily has no day at all. */
        let sendDay: number | null = null;
        if (frequency === "weekly") {
            sendDay = Number(input?.send_day ?? 1);
            if (!Number.isInteger(sendDay) || sendDay < 1 || sendDay > 7) {
                throw new ReportScheduleError("Pick a day of the week");
            }
        } else if (frequency === "monthly") {
            sendDay = Number(input?.send_day ?? 1);
            if (!Number.isInteger(sendDay) || sendDay < 1 || sendDay > 28) {
                throw new ReportScheduleError("Pick a day of the month between 1 and 28");
            }
        }

        const recipients = Array.from(
            new Set(
                (Array.isArray(input?.recipients) ? input.recipients : [])
                    .map((address) => String(address || "").trim().toLowerCase())
                    .filter(Boolean),
            ),
        );
        if (!recipients.length) throw new ReportScheduleError("Add at least one recipient");
        if (recipients.length > 25) throw new ReportScheduleError("That is too many recipients");
        const bad = recipients.find((address) => !EMAIL.test(address));
        if (bad) throw new ReportScheduleError(`"${bad}" is not an email address`);

        return {
            name,
            report_type: reportType,
            filters: input?.filters && typeof input.filters === "object" ? input.filters : {},
            frequency,
            send_hour: sendHour,
            send_day: sendDay,
            timezone: String(input?.timezone || "UTC").trim() || "UTC",
            recipients,
            format: "csv",
            enabled: input?.enabled === undefined ? true : Boolean(input.enabled),
            next_run_at: toSqlUtc(input?.next_run_at ?? null), /*MCM_TENANT_HISTORY_V1*/
            webhook_url: (() => {
                const raw = String(input?.webhook_url || "").trim();
                if (!raw) return null;
                if (raw.length > 500 || !/^https:\/\/[^\s]+$/i.test(raw)) throw new ReportScheduleError("The webhook must be an https:// address");
                return raw;
            })(),
        };
    }

    public static async list(tenantDbName: string): Promise<ReportScheduleRow[]> {
        const sequelize = await this.connect(tenantDbName);
        const rows = (await sequelize.query(
            `SELECT ${COLUMNS} FROM \`report_schedules\` ORDER BY \`created_at\` DESC`,
            { type: QueryTypes.SELECT },
        )) as any[];
        return rows.map(hydrate);
    }

    public static async get(tenantDbName: string, uuid: string): Promise<ReportScheduleRow | null> {
        const sequelize = await this.connect(tenantDbName);
        const rows = (await sequelize.query(
            `SELECT ${COLUMNS} FROM \`report_schedules\` WHERE \`uuid\` = :uuid`,
            { replacements: { uuid: String(uuid || "") }, type: QueryTypes.SELECT },
        )) as any[];
        return rows.length ? hydrate(rows[0]) : null;
    }

    public static async create(
        tenantDbName: string,
        input: ScheduleInput,
        actor: { uuid?: string; name?: string },
    ): Promise<ReportScheduleRow> {
        const sequelize = await this.connect(tenantDbName);
        const row = this.clean(input);
        const uuid = uuidv4();

        await sequelize.query(
            "INSERT INTO `report_schedules` " +
                "(`uuid`, `name`, `report_type`, `filters`, `frequency`, `send_hour`, `send_day`, " +
                "`timezone`, `recipients`, `format`, `enabled`, `next_run_at`, `created_by`, `created_by_name`, `webhook_url`) " +
                "VALUES (:uuid, :name, :report_type, :filters, :frequency, :send_hour, :send_day, " +
                ":timezone, :recipients, :format, :enabled, :next_run_at, :created_by, :created_by_name, :webhook_url)",
            {
                replacements: {
                    uuid,
                    name: row.name,
                    report_type: row.report_type,
                    filters: JSON.stringify(row.filters),
                    frequency: row.frequency,
                    send_hour: row.send_hour,
                    send_day: row.send_day,
                    timezone: row.timezone,
                    recipients: JSON.stringify(row.recipients),
                    format: row.format,
                    enabled: row.enabled ? 1 : 0,
                    next_run_at: row.next_run_at,
                    created_by: actor?.uuid || null,
                    created_by_name: actor?.name || null,
                    webhook_url: row.webhook_url,
                },
                type: QueryTypes.INSERT,
            },
        );

        return (await this.get(tenantDbName, uuid)) as ReportScheduleRow;
    }

    public static async update(
        tenantDbName: string,
        uuid: string,
        input: ScheduleInput,
    ): Promise<ReportScheduleRow> {
        const sequelize = await this.connect(tenantDbName);
        const existing = await this.get(tenantDbName, uuid);
        if (!existing) throw new ReportScheduleError("That schedule no longer exists", 404);
        const row = this.clean(input);

        await sequelize.query(
            "UPDATE `report_schedules` SET `name` = :name, `report_type` = :report_type, " +
                "`filters` = :filters, `frequency` = :frequency, `send_hour` = :send_hour, " +
                "`send_day` = :send_day, `timezone` = :timezone, `recipients` = :recipients, " +
                "`format` = :format, `enabled` = :enabled, `next_run_at` = :next_run_at, `webhook_url` = :webhook_url " +
                "WHERE `uuid` = :uuid",
            {
                replacements: {
                    uuid,
                    name: row.name,
                    report_type: row.report_type,
                    filters: JSON.stringify(row.filters),
                    frequency: row.frequency,
                    send_hour: row.send_hour,
                    send_day: row.send_day,
                    timezone: row.timezone,
                    recipients: JSON.stringify(row.recipients),
                    format: row.format,
                    enabled: row.enabled ? 1 : 0,
                    next_run_at: row.next_run_at,
                    webhook_url: row.webhook_url,
                },
                type: QueryTypes.UPDATE,
            },
        );

        return (await this.get(tenantDbName, uuid)) as ReportScheduleRow;
    }

    /* Turning a schedule off leaves `next_run_at` alone; turning it back on needs
       a fresh one, which the caller computes and passes in. Without that, a
       schedule switched off for a month would fire the moment it came back. */
    public static async setEnabled(
        tenantDbName: string,
        uuid: string,
        enabled: boolean,
        nextRunAt: string | Date | null,
    ): Promise<ReportScheduleRow> {
        const sequelize = await this.connect(tenantDbName);
        const existing = await this.get(tenantDbName, uuid);
        if (!existing) throw new ReportScheduleError("That schedule no longer exists", 404);

        await sequelize.query(
            "UPDATE `report_schedules` SET `enabled` = :enabled" +
                (enabled ? ", `next_run_at` = :next_run_at" : "") +
                " WHERE `uuid` = :uuid",
            {
                replacements: enabled
                    ? { uuid, enabled: 1, next_run_at: toSqlUtc(nextRunAt) } /*MCM_TENANT_HISTORY_V1*/
                    : { uuid, enabled: 0 },
                type: QueryTypes.UPDATE,
            },
        );

        return (await this.get(tenantDbName, uuid)) as ReportScheduleRow;
    }

    public static async remove(tenantDbName: string, uuid: string): Promise<void> {
        const sequelize = await this.connect(tenantDbName);
        const [, meta]: any = await sequelize.query(
            "DELETE FROM `report_schedules` WHERE `uuid` = :uuid",
            { replacements: { uuid: String(uuid || "") } },
        );
        if (meta?.affectedRows === 0) {
            throw new ReportScheduleError("That schedule no longer exists", 404);
        }
    }

    /* Used by "send it to me now": marks the row due so the next cron pass picks
       it up. Sending from a web request would block it for as long as the report
       takes to build, and would bypass the cron's own failure recording. */
    public static async runNow(tenantDbName: string, uuid: string): Promise<ReportScheduleRow> {
        const sequelize = await this.connect(tenantDbName);
        const existing = await this.get(tenantDbName, uuid);
        if (!existing) throw new ReportScheduleError("That schedule no longer exists", 404);

        await sequelize.query(
            "UPDATE `report_schedules` SET `enabled` = 1, `next_run_at` = UTC_TIMESTAMP() WHERE `uuid` = :uuid",
            { replacements: { uuid }, type: QueryTypes.UPDATE },
        );

        return (await this.get(tenantDbName, uuid)) as ReportScheduleRow;
    }
}
