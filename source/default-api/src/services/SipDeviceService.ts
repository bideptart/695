/* Desk phones: the database side.
 *
 * Creates the sip_devices table on first use, lists a company's phones, adds
 * one or many, re-assigns, removes, and hands back the exact registration
 * details a phone needs. Rules live in lib/sipDeviceLogic.ts.
 *
 * What a phone is told (credentials()):
 *   username  = the owner's extension          (what the dialplan already rings)
 *   password  = the phone's OWN random secret  (never users.password)
 *   realm     = <db_name minus mcm_> + DOMAIN_SUFFIX, "@" -> "."
 *   proxy     = host of WSS_URL (sip2.mycountrymobile.com), 5061 TLS / 5060
 * Registration with the phone's own secret starts working when the switch's
 * directory lookup reads this table; until then the screen says so.
 */

import { Op, Transaction } from "sequelize";
import { liveRegistrationsFor } from "@/lib/eslRegistrations";
import { sequelize } from "@/config/database";
import QueueModel from "@/models/QueueModel";
import SipDevice from "@/models/SipDevice";
import User from "@/models/User";
import Company from "@/models/Company";
import Site from "@/models/Site";
import {
    CleanDeviceRow,
    checkBulkRows,
    classifyOwner,
    awayFor,
    deviceKind,
    DeviceKind,
    deviceState,
    displayMac,
    normaliseRoomExtension,
    generateProvisioningSecret,
    generateSipPassword,
    MAX_BULK_ROWS,
    parseBulkText,
    proxyHostFromWss,
    realmFromDbName,
    RowCheck,
    RowProblem,
    validateDeviceRow,
    DeviceRowInput,
    deviceLogin,
    extensionOfLogin,
    normaliseSuppliedBy,
} from "@/lib/sipDeviceLogic";
import { phoneTransport, phoneTransportFor, provisioningUrl } from "@/lib/provisioningTemplates";

/* Mirrors migrations/20260907160000-create-sip-devices-table.js. */
const CREATE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS \`sip_devices\` (
  \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  \`uuid\` VARCHAR(36) NOT NULL,
  \`company_uuid\` VARCHAR(36) NOT NULL,
  \`user_uuid\` VARCHAR(36) NULL,
  \`site_uuid\` VARCHAR(36) NULL,
  \`mac_address\` VARCHAR(12) NOT NULL,
  \`serial_number\` VARCHAR(64) NULL,
  \`supplied_by\` VARCHAR(12) NOT NULL DEFAULT 'customer',
  \`vendor\` VARCHAR(20) NOT NULL,
  \`model\` VARCHAR(40) NOT NULL,
  \`label\` VARCHAR(100) NULL,
  \`sip_username\` VARCHAR(40) NULL,
  \`sip_password\` VARCHAR(64) NOT NULL,
  \`prov_username\` VARCHAR(40) NOT NULL,
  \`prov_password\` VARCHAR(64) NOT NULL,
  \`status\` VARCHAR(20) NOT NULL DEFAULT 'pending',
  \`last_seen_at\` DATETIME NULL,
  \`last_user_agent\` VARCHAR(120) NULL,
  \`last_ip\` VARCHAR(45) NULL,
  \`provisioned_at\` DATETIME NULL,
  \`rps_pushed_at\` DATETIME NULL,
  \`rps_error\` VARCHAR(255) NULL,
  \`created_by\` VARCHAR(36) NULL,
  \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  \`deleted_at\` DATETIME NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`sip_devices_uuid\` (\`uuid\`),
  UNIQUE KEY \`sip_devices_mac_address\` (\`mac_address\`),
  KEY \`sip_devices_company\` (\`company_uuid\`, \`deleted_at\`),
  KEY \`sip_devices_user\` (\`user_uuid\`),
  KEY \`sip_devices_prov_username\` (\`prov_username\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

let tableReady: Promise<void> | null = null;

export class SipDeviceError extends Error {
    constructor(message: string, public readonly status: number = 422, public readonly details: unknown = null) {
        super(message);
    }
}

export interface OwnerSummary {
    uuid: string;
    extension: string;
    name: string;
    email: string;
}

export interface SiteSummary {
    uuid: string;
    name: string;
}

export interface DeviceView {
    uuid: string;
    /** "user": belongs to a person. "room": a shared phone with its own extension. */
    kind: DeviceKind;
    mac_address: string;
    mac_display: string;
    vendor: string;
    model: string;
    serial_number: string | null;
    /** "customer" (BYOD, the default) or "us". */
    supplied_by: "customer" | "us";
    label: string | null;
    site_uuid: string | null;
    site: SiteSummary | null;
    owner: OwnerSummary | null;
    sip_username: string | null;
    /** The extension the login belongs to: "1000" for "1000_p2". */
    extension: string | null;
    state: string;
    away_for: string;
    status: string;
    last_seen_at: Date | null;
    last_user_agent: string | null;
    provisioned_at: Date | null;
    created_at: Date;
}

export interface BulkOutcome {
    added: DeviceView[];
    rejected: RowProblem[];
    total_rows: number;
}

type OwnerLookup =
    | { kind: "none" }
    | { kind: "found"; user: User }
    | { kind: "missing"; message: string };

export default class SipDeviceService {
    /* Once per process. Safe to call on every request. */
    public static ensureTable(): Promise<void> {
        if (!tableReady) {
            tableReady = sequelize
                .query(CREATE_TABLE_SQL)
                .then(() => SipDeviceService.ensureSuppliedByColumn())
                .then(() => undefined)
                .catch((error) => {
                    tableReady = null;
                    throw error;
                });
        }
        return tableReady;
    }

    /* `supplied_by` arrived after the table (14 Sep 2026). A box whose table
       was made by the old CREATE has no such column, and CREATE TABLE IF NOT
       EXISTS will never add one, so it is added here, once, when missing. */
    private static async ensureSuppliedByColumn(): Promise<void> {
        const [rows]: any = await sequelize.query(
            "SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sip_devices' AND COLUMN_NAME = 'supplied_by'",
        );
        const present = Number(Array.isArray(rows) ? rows[0]?.n : (rows as any)?.n) > 0;
        if (!present) {
            await sequelize.query("ALTER TABLE `sip_devices` ADD COLUMN `supplied_by` VARCHAR(12) NOT NULL DEFAULT 'customer'");
        }
    }

    /* ---------- reading ---------- */

    public static async list(
        company_uuid: string,
        opts: { search?: string | null; page?: number; limit?: number; kind?: string | null } = {},
    ): Promise<{ result: DeviceView[]; total: number; page: number; limit: number }> {
        await SipDeviceService.ensureTable();
        const page = Math.max(1, Number(opts.page) || 1);
        const limit = Math.min(200, Math.max(1, Number(opts.limit) || 50));
        const search = String(opts.search ?? "").trim();

        const where: any = { company_uuid };
        /* User phones belong to a person; room phones do not. Same split the
           reference products draw, as two tabs on one screen. */
        if (opts.kind === "user") where.user_uuid = { [Op.ne]: null };
        if (opts.kind === "room") where.user_uuid = null;
        if (search) {
            const mac = search.toLowerCase().replace(/[\s:\-.]/g, "");
            where[Op.or] = [
                { mac_address: { [Op.like]: `%${mac}%` } },
                { label: { [Op.like]: `%${search}%` } },
                { model: { [Op.like]: `%${search.toUpperCase().replace(/[\s\-_]/g, "")}%` } },
                { sip_username: { [Op.like]: `%${search}%` } },
                { serial_number: { [Op.like]: `%${search}%` } },
            ];
        }

        const { rows, count } = await SipDevice.findAndCountAll({
            where,
            order: [["created_at", "DESC"]],
            offset: (page - 1) * limit,
            limit,
        });
        const [owners, sites, live] = await Promise.all([
            SipDeviceService.ownersFor(rows),
            SipDeviceService.sitesFor(company_uuid),
            SipDeviceService.liveRegistrations(company_uuid, rows),
        ]);
        return { result: rows.map((r) => SipDeviceService.view(r, owners, sites, live)), total: count, page, limit };
    }

    /** The signed-in person's own phones. No secrets, no other people's rows. */
    public static async listMine(company_uuid: string, user_uuid: string): Promise<DeviceView[]> {
        await SipDeviceService.ensureTable();
        const rows = await SipDevice.findAll({ where: { company_uuid, user_uuid }, order: [["created_at", "DESC"]] });
        const [owners, sites, live] = await Promise.all([
            SipDeviceService.ownersFor(rows),
            SipDeviceService.sitesFor(company_uuid),
            SipDeviceService.liveRegistrations(company_uuid, rows),
        ]);
        return rows.map((r) => SipDeviceService.view(r, owners, sites, live));
    }

    public static async get(company_uuid: string, uuid: string): Promise<SipDevice> {
        await SipDeviceService.ensureTable();
        const row = await SipDevice.scope("withSecrets").findOne({ where: { company_uuid, uuid } });
        if (!row) throw new SipDeviceError("That desk phone is not in this company.", 404);
        return row;
    }

    /** The registration details for one phone, in plain fields. */
    public static async credentials(company_uuid: string, uuid: string, onlyFor?: { user_uuid: string }) {
        const row = await SipDeviceService.get(company_uuid, uuid);
        if (onlyFor && row.user_uuid !== onlyFor.user_uuid) {
            throw new SipDeviceError("That desk phone is not yours.", 403);
        }
        const company = await Company.findOne({ where: { uuid: company_uuid }, attributes: ["uuid", "db_name"] });
        const realm = realmFromDbName(company?.db_name, process.env.DOMAIN_SUFFIX);
        const proxy = proxyHostFromWss(process.env.WSS_URL);
        const [owners, sites] = await Promise.all([SipDeviceService.ownersFor([row]), SipDeviceService.sitesFor(company_uuid)]);
        return {
            device: SipDeviceService.view(row, owners, sites),
            registration: {
                username: row.sip_username,
                password: row.sip_password,
                realm,
                outbound_proxy: proxy,
                transport: phoneTransportFor(row.vendor, row.model).transport,
                port: phoneTransportFor(row.vendor, row.model).port,
                fallback_port: 5060,
                display_name: owners.get(row.user_uuid ?? "")?.name ?? row.label ?? "",
            },
            provisioning: {
                username: row.prov_username,
                password: row.prov_password,
                /* Where the phone fetches <mac>.cfg from, with the login above. */
                url: provisioningUrl() || null,
            },
        };
    }

    /* ---------- writing ---------- */

    public static async add(
        company_uuid: string,
        input: DeviceRowInput & { room_extension?: unknown; site_uuid?: unknown },
        actor_uuid: string | null,
    ): Promise<DeviceView> {
        const check = validateDeviceRow(input, 1);
        if (!check.ok) {
            throw new SipDeviceError(check.problems[0].message, 422, { problems: check.problems });
        }
        /* A room phone's extension is checked before anything is saved, so a
           refused extension does not leave a half-made phone behind. */
        const roomExt = check.value.owner ? null : normaliseRoomExtension(input.room_extension);
        if (roomExt === "invalid") {
            throw new SipDeviceError("Room extension must be 3 to 6 digits.", 422, { problems: [{ row: 1, field: "room_extension", message: "Room extension must be 3 to 6 digits." }] });
        }
        if (roomExt) await SipDeviceService.assertExtensionFree(company_uuid, roomExt, null);

        const outcome = await SipDeviceService.addMany(company_uuid, [check], actor_uuid);
        if (outcome.rejected.length) {
            throw new SipDeviceError(outcome.rejected[0].message, 422, { problems: outcome.rejected });
        }
        const made = outcome.added[0];
        const extras: { room_extension?: unknown; site_uuid?: unknown } = {};
        if (roomExt) extras.room_extension = roomExt;
        if (input.site_uuid !== undefined && String(input.site_uuid ?? "").trim()) extras.site_uuid = input.site_uuid;
        return Object.keys(extras).length ? SipDeviceService.update(company_uuid, made.uuid, extras) : made;
    }

    /** Spreadsheet text (CSV) or an array of rows. Clean rows are saved,
     *  bad rows are reported with their line number; one bad line never
     *  blocks the good ones. */
    public static async bulkAdd(
        company_uuid: string,
        payload: { text?: unknown; rows?: unknown },
        actor_uuid: string | null,
    ): Promise<BulkOutcome> {
        let checks: RowCheck[];
        if (Array.isArray(payload.rows)) {
            const parsed = { rows: payload.rows as DeviceRowInput[], lines: payload.rows.map((_, i) => i + 1), hadHeader: false };
            checks = checkBulkRows(parsed);
        } else {
            checks = checkBulkRows(parseBulkText(payload.text));
        }
        if (!checks.length) throw new SipDeviceError("No rows found. Paste one phone per line: MAC address, vendor, model, owner.", 422);
        if (checks.length > MAX_BULK_ROWS) {
            throw new SipDeviceError(`At most ${MAX_BULK_ROWS} phones per upload. Split the file and try again.`, 422);
        }
        return SipDeviceService.addMany(company_uuid, checks, actor_uuid);
    }

    private static async addMany(company_uuid: string, checks: RowCheck[], actor_uuid: string | null): Promise<BulkOutcome> {
        await SipDeviceService.ensureTable();
        const rejected: RowProblem[] = [];
        const clean: Array<{ row: number; value: CleanDeviceRow }> = [];
        checks.forEach((c) => (c.ok ? clean.push({ row: c.row, value: c.value }) : rejected.push(...c.problems)));

        /* MACs already claimed, by this company or any other. */
        const macs = clean.map((c) => c.value.mac_address);
        const taken = macs.length
            ? await SipDevice.findAll({ where: { mac_address: { [Op.in]: macs } }, attributes: ["mac_address", "company_uuid"] })
            : [];
        const takenBy = new Map(taken.map((t) => [t.mac_address, t.company_uuid]));
        const sites = await SipDeviceService.sitesFor(company_uuid);
        const siteByName = new Map(Array.from(sites.values()).map((st) => [st.name.trim().toLowerCase(), st.uuid]));

        const added: SipDevice[] = [];
        for (const item of clean) {
            const owner = takenBy.get(item.value.mac_address);
            if (owner) {
                rejected.push({
                    row: item.row,
                    field: "mac_address",
                    message:
                        owner === company_uuid
                            ? `${displayMac(item.value.mac_address)} is already in this company's phone list.`
                            : `${displayMac(item.value.mac_address)} is already claimed by another account. Remove it there first or contact support.`,
                });
                continue;
            }
            const lookup = await SipDeviceService.resolveOwner(company_uuid, item.value.owner);
            if (lookup.kind === "missing") {
                rejected.push({ row: item.row, field: "owner", message: lookup.message });
                continue;
            }
            const user = lookup.kind === "found" ? lookup.user : null;
            const namedSite = item.value.site ? siteByName.get(item.value.site.trim().toLowerCase()) ?? null : null;
            if (item.value.site && !namedSite) {
                rejected.push({ row: item.row, field: "site", message: `No location called "${item.value.site}" in this company.` });
                continue;
            }
            /* A room phone's extension is claimed here, before the row is
               saved, exactly as the single-add form claims it. Without this a
               spreadsheet of reception phones arrived with no extension at
               all: they appeared in the list and could never ring, and there
               was no column to give them one. The check refuses one row, not
               the upload - the rest of the delivery still goes in. */
            let roomLogin: string | null = null;
            if (!user && item.value.room_extension) {
                try {
                    await SipDeviceService.assertExtensionFree(company_uuid, item.value.room_extension, null);
                    roomLogin = await SipDeviceService.nextLogin(company_uuid, item.value.room_extension);
                } catch (error: any) {
                    rejected.push({
                        row: item.row,
                        field: "room_extension",
                        message: error?.message || `Extension ${item.value.room_extension} cannot be used.`,
                    });
                    continue;
                }
            }
            try {
                const row = await SipDevice.create({
                    company_uuid,
                    user_uuid: user?.uuid ?? null,
                    site_uuid: namedSite ?? user?.site_uuid ?? null,
                    mac_address: item.value.mac_address,
                    serial_number: item.value.serial_number,
                    supplied_by: item.value.supplied_by,
                    vendor: item.value.vendor,
                    model: item.value.model,
                    label: item.value.label ?? (user ? `${user.first_name} ${user.last_name}`.trim() : null),
                    sip_username: user ? await SipDeviceService.nextLogin(company_uuid, String(user.extension)) : roomLogin,
                    sip_password: generateSipPassword(),
                    prov_username: item.value.mac_address,
                    prov_password: generateProvisioningSecret(),
                    status: user || roomLogin ? "ready" : "unassigned",
                    created_by: actor_uuid,
                });
                added.push(row);
            } catch (error: any) {
                const dup = String(error?.name || "").includes("UniqueConstraint");
                rejected.push({
                    row: item.row,
                    field: dup ? "mac_address" : "row",
                    message: dup
                        ? `${displayMac(item.value.mac_address)} was added by someone else a moment ago.`
                        : `Could not save this phone: ${error?.message || "unknown error"}`,
                });
            }
        }
        const owners = await SipDeviceService.ownersFor(added);
        return { added: added.map((r) => SipDeviceService.view(r, owners, sites)), rejected, total_rows: checks.length };
    }

    /** Change label, owner, model or serial. Owner "" un-assigns. */
    public static async update(
        company_uuid: string,
        uuid: string,
        patch: { label?: unknown; owner?: unknown; model?: unknown; serial_number?: unknown; site_uuid?: unknown; room_extension?: unknown; supplied_by?: unknown },
    ): Promise<DeviceView> {
        const row = await SipDeviceService.get(company_uuid, uuid);
        const changes: Partial<SipDevice> = {};
        if (patch.label !== undefined) changes.label = String(patch.label ?? "").trim().slice(0, 100) || null;
        if (patch.serial_number !== undefined) changes.serial_number = String(patch.serial_number ?? "").trim().slice(0, 64) || null;
        if (patch.supplied_by !== undefined) {
            const suppliedBy = normaliseSuppliedBy(patch.supplied_by);
            if (suppliedBy === "invalid") throw new SipDeviceError("Supplied by must be \"customer\" or \"us\".", 422);
            changes.supplied_by = suppliedBy;
        }
        if (patch.model !== undefined) {
            const check = validateDeviceRow({ mac_address: row.mac_address, vendor: row.vendor, model: patch.model }, 1);
            if (!check.ok) throw new SipDeviceError(check.problems[0].message, 422, { problems: check.problems });
            changes.model = check.value.model;
        }
        if (patch.owner !== undefined) {
            const lookup = await SipDeviceService.resolveOwner(company_uuid, String(patch.owner ?? "").trim() || null);
            if (lookup.kind === "missing") throw new SipDeviceError(lookup.message, 422);
            const user = lookup.kind === "found" ? lookup.user : null;
            changes.user_uuid = user?.uuid ?? null;
            changes.site_uuid = user?.site_uuid ?? row.site_uuid;
            changes.sip_username = user ? await SipDeviceService.nextLogin(company_uuid, String(user.extension), row.uuid) : null;
            changes.status = user ? "ready" : "unassigned";
        }
        if (patch.site_uuid !== undefined) {
            const siteId = String(patch.site_uuid ?? "").trim() || null;
            if (siteId) {
                const known = await SipDeviceService.sitesFor(company_uuid);
                if (!known.has(siteId)) throw new SipDeviceError("That location is not in this company.", 422);
            }
            changes.site_uuid = siteId;
        }
        if (patch.room_extension !== undefined) {
            const willHaveOwner = changes.user_uuid !== undefined ? Boolean(changes.user_uuid) : Boolean(row.user_uuid);
            const ext = normaliseRoomExtension(patch.room_extension);
            if (ext === "invalid") throw new SipDeviceError("Room extension must be 3 to 6 digits.", 422);
            if (willHaveOwner && ext) {
                throw new SipDeviceError("A phone that belongs to a person uses their extension. Remove the owner to give it a room extension.", 422);
            }
            if (!willHaveOwner) {
                if (ext) await SipDeviceService.assertExtensionFree(company_uuid, ext, row.uuid);
                changes.sip_username = ext ? await SipDeviceService.nextLogin(company_uuid, ext, row.uuid) : null;
                changes.status = ext ? "ready" : "unassigned";
            }
        }
        await row.update(changes);
        const [owners, sites] = await Promise.all([SipDeviceService.ownersFor([row]), SipDeviceService.sitesFor(company_uuid)]);
        return SipDeviceService.view(row, owners, sites);
    }

    /** A room extension must not collide with a person's extension or another
     *  room phone's, inside the company. Kept at the service level rather than as
     *  a database constraint because people and phones live in different tables. */
    /** The next free login for an extension in this company: "_p1" for the
     *  first phone, "_p2" for the next, never reusing a number that is still
     *  in use so a re-provisioned phone cannot collide with another. */
    private static async nextLogin(company_uuid: string, ext: string, exceptDeviceUuid: string | null = null): Promise<string> {
        const where: any = { company_uuid, sip_username: { [Op.like]: `${ext}\\_p%` } };
        if (exceptDeviceUuid) where.uuid = { [Op.ne]: exceptDeviceUuid };
        const rows = await SipDevice.findAll({ where, attributes: ["sip_username"] });
        let highest = 0;
        for (const r of rows) {
            const m = String(r.sip_username ?? "").match(/_p(\d{1,3})$/);
            if (m) highest = Math.max(highest, Number(m[1]));
        }
        return deviceLogin(ext, highest + 1);
    }

    private static async assertExtensionFree(company_uuid: string, ext: string, exceptDeviceUuid: string | null): Promise<void> {
        /* Every refusal names the room_extension field so the form shows it
           under the box the admin typed into, not as a banner. */
        const refuse = (message: string): never => {
            throw new SipDeviceError(message, 422, { problems: [{ row: 1, field: "room_extension", message }] });
        };
        const person = await User.unscoped().count({ where: { company_uuid, extension: Number(ext), deleted_at: null } });
        if (person > 0) refuse(`Extension ${ext} belongs to a person. Choose a different room extension.`);
        const deviceWhere: any = { company_uuid, user_uuid: null, [Op.or]: [{ sip_username: ext }, { sip_username: { [Op.like]: `${ext}\\_p%` } }] };
        if (exceptDeviceUuid) deviceWhere.uuid = { [Op.ne]: exceptDeviceUuid };
        const other = await SipDevice.count({ where: deviceWhere });
        if (other > 0) refuse(`Extension ${ext} is already used by another room phone.`);
        const clash = await SipDeviceService.extensionUsedByObject(company_uuid, ext);
        if (clash) refuse(`Extension ${ext} is already used by ${clash}. Choose a different room extension.`);
    }

    /** A menu, a group or a queue on this company's own extension.
     *
     *  The switch resolves an internal extension in a fixed order - people,
     *  menus, groups, queues, then room phones - so an extension already taken
     *  by one of those would leave the room phone registered and unreachable,
     *  with nothing on screen to say why. Returns what holds it, or null.
     *
     *  Best effort by design: a tenant whose database is missing one of these
     *  tables, or a Mongo that cannot be reached, must not stop somebody
     *  adding a phone. A failure to check is logged and treated as free.
     */
    private static async extensionUsedByObject(company_uuid: string, ext: string): Promise<string | null> {
        const company = await Company.findOne({ where: { uuid: company_uuid }, attributes: ["uuid", "db_name"] });
        const db = String(company?.db_name ?? "").trim();
        if (db && /^[A-Za-z0-9_]+$/.test(db)) {
            for (const [table, what] of [["ivrs", "a menu"], ["ring_groups", "a group"]] as const) {
                try {
                    const [rows]: any = await sequelize.query(
                        `SELECT name FROM \`${db}\`.\`${table}\` WHERE extension = ? LIMIT 1`,
                        { replacements: [ext] },
                    );
                    const hit = Array.isArray(rows) ? rows[0] : null;
                    if (hit) return `${what}${hit.name ? ` called "${hit.name}"` : ""}`;
                } catch (error: any) {
                    console.warn(`[desk phones] could not check ${table} for extension ${ext}: ${error?.message || error}`);
                }
            }
        }
        try {
            const queue = await QueueModel.findOne({ company_uuid, extension: String(ext) }).select({ name: 1 }).lean();
            if (queue) return `a call queue${(queue as any).name ? ` called "${(queue as any).name}"` : ""}`;
        } catch (error: any) {
            console.warn(`[desk phones] could not check queues for extension ${ext}: ${error?.message || error}`);
        }
        return null;
    }

    /** Ask the switch which of these phones are registered right now, in one
     *  `show registrations` over its event socket. Best effort with a short
     *  cap: a box without a switch, or a slow one, returns null and the list
     *  falls back to "last seen". A phone that IS registered gets its
     *  last_seen_at (and agent, when the switch reports one) written. */
    private static async liveRegistrations(company_uuid: string, rows: SipDevice[]): Promise<Map<string, boolean> | null> {
        const withLogin = rows.filter((r) => r.sip_username);
        if (!withLogin.length) return new Map();
        const company = await Company.findOne({ where: { uuid: company_uuid }, attributes: ["uuid", "db_name"] });
        const realm = realmFromDbName(company?.db_name, process.env.DOMAIN_SUFFIX);
        const live = await liveRegistrationsFor(realm);
        if (!live) return null;
        const result = new Map<string, boolean>();
        const writes: Promise<unknown>[] = [];
        for (const row of withLogin) {
            const login = String(row.sip_username).toLowerCase();
            let hit = live.get(login);
            /* Transition, 8 Sep 2026: a phone provisioned before logins had a
               "_p" suffix still registers as the bare extension until it next
               fetches its config (hourly, or on reboot). Only a phone that has
               actually fetched a config can be that registration; a row added
               by hand and never provisioned cannot. When two provisioned
               phones share an extension the bare registration is credited to
               the one seen most recently. */
            if (!hit && login !== extensionOfLogin(login)) {
                const legacy = live.get(extensionOfLogin(login));
                if (legacy && row.provisioned_at) {
                    const rivals = withLogin.filter((r) => r.uuid !== row.uuid && r.provisioned_at && extensionOfLogin(String(r.sip_username)) === extensionOfLogin(login));
                    const newest = rivals.every((r) => Number(new Date(r.last_seen_at ?? 0)) <= Number(new Date(row.last_seen_at ?? 0)));
                    if (newest) hit = legacy;
                }
            }
            result.set(row.uuid, Boolean(hit));
            if (hit) {
                const patch: any = { last_seen_at: new Date(), last_ip: hit.network_ip || row.last_ip };
                if (hit.agent) patch.last_user_agent = hit.agent.slice(0, 120);
                row.set(patch);
                writes.push(row.save().catch(() => undefined));
            }
        }
        await Promise.all(writes);
        return result;
    }

    private static async sitesFor(company_uuid: string): Promise<Map<string, SiteSummary>> {
        const rows = await Site.findAll({ where: { company_uuid }, attributes: ["uuid", "name"] });
        return new Map(rows.map((r: any) => [r.uuid, { uuid: r.uuid, name: String(r.name ?? "") }]));
    }

    /** New SIP secret for one phone. The old one stops working at the next
     *  registration refresh. */
    public static async rotateSecret(company_uuid: string, uuid: string): Promise<void> {
        const row = await SipDeviceService.get(company_uuid, uuid);
        await row.update({ sip_password: generateSipPassword() });
    }

    public static async remove(company_uuid: string, uuid: string): Promise<{ mac_address: string }> {
        const row = await SipDeviceService.get(company_uuid, uuid);
        const mac = row.mac_address;
        await row.destroy({ force: true });
        return { mac_address: mac };
    }

    /* ---------- helpers ---------- */

    /** The person a row names: by extension ("1042") or by email. */
    private static async resolveOwner(company_uuid: string, owner: string | null, transaction?: Transaction): Promise<OwnerLookup> {
        const who = classifyOwner(owner);
        if (who.kind === "none") return { kind: "none" };
        const where: any = { company_uuid, deleted_at: null };
        if (who.kind === "extension") where.extension = Number(who.value);
        else where.email = who.value;
        const user = await User.unscoped().findOne({
            where,
            attributes: ["uuid", "extension", "first_name", "last_name", "email", "site_uuid", "status"],
            transaction,
        });
        if (!user) {
            return {
                kind: "missing",
                message:
                    who.kind === "extension"
                        ? `No person with extension ${who.value} in this company.`
                        : `No person with the email ${who.value} in this company.`,
            };
        }
        return { kind: "found", user };
    }

    private static async ownersFor(rows: SipDevice[]): Promise<Map<string, OwnerSummary>> {
        const ids = Array.from(new Set(rows.map((r) => r.user_uuid).filter(Boolean))) as string[];
        if (!ids.length) return new Map();
        const users = await User.unscoped().findAll({
            where: { uuid: { [Op.in]: ids } },
            attributes: ["uuid", "extension", "first_name", "last_name", "email"],
        });
        return new Map(
            users.map((u) => [
                u.uuid,
                { uuid: u.uuid, extension: String(u.extension ?? ""), name: `${u.first_name ?? ""} ${u.last_name ?? ""}`.trim(), email: u.email },
            ]),
        );
    }

    private static view(row: SipDevice, owners: Map<string, OwnerSummary>, sites: Map<string, SiteSummary> = new Map(), live: Map<string, boolean> | null = null): DeviceView {
        return {
            uuid: row.uuid,
            kind: deviceKind(row),
            mac_address: row.mac_address,
            mac_display: displayMac(row.mac_address),
            vendor: row.vendor,
            model: row.model,
            serial_number: row.serial_number,
            supplied_by: row.supplied_by === "us" ? "us" : "customer",
            label: row.label,
            site_uuid: row.site_uuid,
            site: row.site_uuid ? sites.get(row.site_uuid) ?? null : null,
            owner: row.user_uuid ? owners.get(row.user_uuid) ?? null : null,
            sip_username: row.sip_username,
            extension: row.sip_username ? extensionOfLogin(row.sip_username) : null,
            state: deviceState(row, new Date(), live ? live.get(row.uuid) ?? false : undefined),
            /* How long it has been out of touch, in words, so the list can say
               "Offline, 18 hours" rather than leaving the reader to work it
               out from a date. Only meaningful when it is not registered. */
            away_for: awayFor(row.last_seen_at),
            status: row.status,
            last_seen_at: row.last_seen_at,
            last_user_agent: row.last_user_agent,
            provisioned_at: row.provisioned_at,
            created_at: row.created_at,
        };
    }
}
