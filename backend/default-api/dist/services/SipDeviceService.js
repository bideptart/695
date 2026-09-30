"use strict";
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
exports.SipDeviceError = void 0;
const sequelize_1 = require("sequelize");
const eslRegistrations_1 = require("../lib/eslRegistrations");
const database_1 = require("../config/database");
const QueueModel_1 = __importDefault(require("../models/QueueModel"));
const SipDevice_1 = __importDefault(require("../models/SipDevice"));
const User_1 = __importDefault(require("../models/User"));
const Company_1 = __importDefault(require("../models/Company"));
const Site_1 = __importDefault(require("../models/Site"));
const sipDeviceLogic_1 = require("../lib/sipDeviceLogic");
const provisioningTemplates_1 = require("../lib/provisioningTemplates");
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
let tableReady = null;
class SipDeviceError extends Error {
    constructor(message, status = 422, details = null) {
        super(message);
        this.status = status;
        this.details = details;
    }
}
exports.SipDeviceError = SipDeviceError;
class SipDeviceService {
    /* Once per process. Safe to call on every request. */
    static ensureTable() {
        if (!tableReady) {
            tableReady = database_1.sequelize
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
    static ensureSuppliedByColumn() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const [rows] = yield database_1.sequelize.query("SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sip_devices' AND COLUMN_NAME = 'supplied_by'");
            const present = Number(Array.isArray(rows) ? (_a = rows[0]) === null || _a === void 0 ? void 0 : _a.n : rows === null || rows === void 0 ? void 0 : rows.n) > 0;
            if (!present) {
                yield database_1.sequelize.query("ALTER TABLE `sip_devices` ADD COLUMN `supplied_by` VARCHAR(12) NOT NULL DEFAULT 'customer'");
            }
        });
    }
    /* ---------- reading ---------- */
    static list(company_uuid_1) {
        return __awaiter(this, arguments, void 0, function* (company_uuid, opts = {}) {
            var _a;
            yield SipDeviceService.ensureTable();
            const page = Math.max(1, Number(opts.page) || 1);
            const limit = Math.min(200, Math.max(1, Number(opts.limit) || 50));
            const search = String((_a = opts.search) !== null && _a !== void 0 ? _a : "").trim();
            const where = { company_uuid };
            /* User phones belong to a person; room phones do not. Same split the
               reference products draw, as two tabs on one screen. */
            if (opts.kind === "user")
                where.user_uuid = { [sequelize_1.Op.ne]: null };
            if (opts.kind === "room")
                where.user_uuid = null;
            if (search) {
                const mac = search.toLowerCase().replace(/[\s:\-.]/g, "");
                where[sequelize_1.Op.or] = [
                    { mac_address: { [sequelize_1.Op.like]: `%${mac}%` } },
                    { label: { [sequelize_1.Op.like]: `%${search}%` } },
                    { model: { [sequelize_1.Op.like]: `%${search.toUpperCase().replace(/[\s\-_]/g, "")}%` } },
                    { sip_username: { [sequelize_1.Op.like]: `%${search}%` } },
                    { serial_number: { [sequelize_1.Op.like]: `%${search}%` } },
                ];
            }
            const { rows, count } = yield SipDevice_1.default.findAndCountAll({
                where,
                order: [["created_at", "DESC"]],
                offset: (page - 1) * limit,
                limit,
            });
            const [owners, sites, live] = yield Promise.all([
                SipDeviceService.ownersFor(rows),
                SipDeviceService.sitesFor(company_uuid),
                SipDeviceService.liveRegistrations(company_uuid, rows),
            ]);
            return { result: rows.map((r) => SipDeviceService.view(r, owners, sites, live)), total: count, page, limit };
        });
    }
    /** The signed-in person's own phones. No secrets, no other people's rows. */
    static listMine(company_uuid, user_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            yield SipDeviceService.ensureTable();
            const rows = yield SipDevice_1.default.findAll({ where: { company_uuid, user_uuid }, order: [["created_at", "DESC"]] });
            const [owners, sites, live] = yield Promise.all([
                SipDeviceService.ownersFor(rows),
                SipDeviceService.sitesFor(company_uuid),
                SipDeviceService.liveRegistrations(company_uuid, rows),
            ]);
            return rows.map((r) => SipDeviceService.view(r, owners, sites, live));
        });
    }
    static get(company_uuid, uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            yield SipDeviceService.ensureTable();
            const row = yield SipDevice_1.default.scope("withSecrets").findOne({ where: { company_uuid, uuid } });
            if (!row)
                throw new SipDeviceError("That desk phone is not in this company.", 404);
            return row;
        });
    }
    /** The registration details for one phone, in plain fields. */
    static credentials(company_uuid, uuid, onlyFor) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const row = yield SipDeviceService.get(company_uuid, uuid);
            if (onlyFor && row.user_uuid !== onlyFor.user_uuid) {
                throw new SipDeviceError("That desk phone is not yours.", 403);
            }
            const company = yield Company_1.default.findOne({ where: { uuid: company_uuid }, attributes: ["uuid", "db_name"] });
            const realm = (0, sipDeviceLogic_1.realmFromDbName)(company === null || company === void 0 ? void 0 : company.db_name, process.env.DOMAIN_SUFFIX);
            const proxy = (0, sipDeviceLogic_1.proxyHostFromWss)(process.env.WSS_URL);
            const [owners, sites] = yield Promise.all([SipDeviceService.ownersFor([row]), SipDeviceService.sitesFor(company_uuid)]);
            return {
                device: SipDeviceService.view(row, owners, sites),
                registration: {
                    username: row.sip_username,
                    password: row.sip_password,
                    realm,
                    outbound_proxy: proxy,
                    transport: (0, provisioningTemplates_1.phoneTransportFor)(row.vendor, row.model).transport,
                    port: (0, provisioningTemplates_1.phoneTransportFor)(row.vendor, row.model).port,
                    fallback_port: 5060,
                    display_name: (_d = (_c = (_b = owners.get((_a = row.user_uuid) !== null && _a !== void 0 ? _a : "")) === null || _b === void 0 ? void 0 : _b.name) !== null && _c !== void 0 ? _c : row.label) !== null && _d !== void 0 ? _d : "",
                },
                provisioning: {
                    username: row.prov_username,
                    password: row.prov_password,
                    /* Where the phone fetches <mac>.cfg from, with the login above. */
                    url: (0, provisioningTemplates_1.provisioningUrl)() || null,
                },
            };
        });
    }
    /* ---------- writing ---------- */
    static add(company_uuid, input, actor_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const check = (0, sipDeviceLogic_1.validateDeviceRow)(input, 1);
            if (!check.ok) {
                throw new SipDeviceError(check.problems[0].message, 422, { problems: check.problems });
            }
            /* A room phone's extension is checked before anything is saved, so a
               refused extension does not leave a half-made phone behind. */
            const roomExt = check.value.owner ? null : (0, sipDeviceLogic_1.normaliseRoomExtension)(input.room_extension);
            if (roomExt === "invalid") {
                throw new SipDeviceError("Room extension must be 3 to 6 digits.", 422, { problems: [{ row: 1, field: "room_extension", message: "Room extension must be 3 to 6 digits." }] });
            }
            if (roomExt)
                yield SipDeviceService.assertExtensionFree(company_uuid, roomExt, null);
            const outcome = yield SipDeviceService.addMany(company_uuid, [check], actor_uuid);
            if (outcome.rejected.length) {
                throw new SipDeviceError(outcome.rejected[0].message, 422, { problems: outcome.rejected });
            }
            const made = outcome.added[0];
            const extras = {};
            if (roomExt)
                extras.room_extension = roomExt;
            if (input.site_uuid !== undefined && String((_a = input.site_uuid) !== null && _a !== void 0 ? _a : "").trim())
                extras.site_uuid = input.site_uuid;
            return Object.keys(extras).length ? SipDeviceService.update(company_uuid, made.uuid, extras) : made;
        });
    }
    /** Spreadsheet text (CSV) or an array of rows. Clean rows are saved,
     *  bad rows are reported with their line number; one bad line never
     *  blocks the good ones. */
    static bulkAdd(company_uuid, payload, actor_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            let checks;
            if (Array.isArray(payload.rows)) {
                const parsed = { rows: payload.rows, lines: payload.rows.map((_, i) => i + 1), hadHeader: false };
                checks = (0, sipDeviceLogic_1.checkBulkRows)(parsed);
            }
            else {
                checks = (0, sipDeviceLogic_1.checkBulkRows)((0, sipDeviceLogic_1.parseBulkText)(payload.text));
            }
            if (!checks.length)
                throw new SipDeviceError("No rows found. Paste one phone per line: MAC address, vendor, model, owner.", 422);
            if (checks.length > sipDeviceLogic_1.MAX_BULK_ROWS) {
                throw new SipDeviceError(`At most ${sipDeviceLogic_1.MAX_BULK_ROWS} phones per upload. Split the file and try again.`, 422);
            }
            return SipDeviceService.addMany(company_uuid, checks, actor_uuid);
        });
    }
    static addMany(company_uuid, checks, actor_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            yield SipDeviceService.ensureTable();
            const rejected = [];
            const clean = [];
            checks.forEach((c) => (c.ok ? clean.push({ row: c.row, value: c.value }) : rejected.push(...c.problems)));
            /* MACs already claimed, by this company or any other. */
            const macs = clean.map((c) => c.value.mac_address);
            const taken = macs.length
                ? yield SipDevice_1.default.findAll({ where: { mac_address: { [sequelize_1.Op.in]: macs } }, attributes: ["mac_address", "company_uuid"] })
                : [];
            const takenBy = new Map(taken.map((t) => [t.mac_address, t.company_uuid]));
            const sites = yield SipDeviceService.sitesFor(company_uuid);
            const siteByName = new Map(Array.from(sites.values()).map((st) => [st.name.trim().toLowerCase(), st.uuid]));
            const added = [];
            for (const item of clean) {
                const owner = takenBy.get(item.value.mac_address);
                if (owner) {
                    rejected.push({
                        row: item.row,
                        field: "mac_address",
                        message: owner === company_uuid
                            ? `${(0, sipDeviceLogic_1.displayMac)(item.value.mac_address)} is already in this company's phone list.`
                            : `${(0, sipDeviceLogic_1.displayMac)(item.value.mac_address)} is already claimed by another account. Remove it there first or contact support.`,
                    });
                    continue;
                }
                const lookup = yield SipDeviceService.resolveOwner(company_uuid, item.value.owner);
                if (lookup.kind === "missing") {
                    rejected.push({ row: item.row, field: "owner", message: lookup.message });
                    continue;
                }
                const user = lookup.kind === "found" ? lookup.user : null;
                const namedSite = item.value.site ? (_a = siteByName.get(item.value.site.trim().toLowerCase())) !== null && _a !== void 0 ? _a : null : null;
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
                let roomLogin = null;
                if (!user && item.value.room_extension) {
                    try {
                        yield SipDeviceService.assertExtensionFree(company_uuid, item.value.room_extension, null);
                        roomLogin = yield SipDeviceService.nextLogin(company_uuid, item.value.room_extension);
                    }
                    catch (error) {
                        rejected.push({
                            row: item.row,
                            field: "room_extension",
                            message: (error === null || error === void 0 ? void 0 : error.message) || `Extension ${item.value.room_extension} cannot be used.`,
                        });
                        continue;
                    }
                }
                try {
                    const row = yield SipDevice_1.default.create({
                        company_uuid,
                        user_uuid: (_b = user === null || user === void 0 ? void 0 : user.uuid) !== null && _b !== void 0 ? _b : null,
                        site_uuid: (_c = namedSite !== null && namedSite !== void 0 ? namedSite : user === null || user === void 0 ? void 0 : user.site_uuid) !== null && _c !== void 0 ? _c : null,
                        mac_address: item.value.mac_address,
                        serial_number: item.value.serial_number,
                        supplied_by: item.value.supplied_by,
                        vendor: item.value.vendor,
                        model: item.value.model,
                        label: (_d = item.value.label) !== null && _d !== void 0 ? _d : (user ? `${user.first_name} ${user.last_name}`.trim() : null),
                        sip_username: user ? yield SipDeviceService.nextLogin(company_uuid, String(user.extension)) : roomLogin,
                        sip_password: (0, sipDeviceLogic_1.generateSipPassword)(),
                        prov_username: item.value.mac_address,
                        prov_password: (0, sipDeviceLogic_1.generateProvisioningSecret)(),
                        status: user || roomLogin ? "ready" : "unassigned",
                        created_by: actor_uuid,
                    });
                    added.push(row);
                }
                catch (error) {
                    const dup = String((error === null || error === void 0 ? void 0 : error.name) || "").includes("UniqueConstraint");
                    rejected.push({
                        row: item.row,
                        field: dup ? "mac_address" : "row",
                        message: dup
                            ? `${(0, sipDeviceLogic_1.displayMac)(item.value.mac_address)} was added by someone else a moment ago.`
                            : `Could not save this phone: ${(error === null || error === void 0 ? void 0 : error.message) || "unknown error"}`,
                    });
                }
            }
            const owners = yield SipDeviceService.ownersFor(added);
            return { added: added.map((r) => SipDeviceService.view(r, owners, sites)), rejected, total_rows: checks.length };
        });
    }
    /** Change label, owner, model or serial. Owner "" un-assigns. */
    static update(company_uuid, uuid, patch) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            const row = yield SipDeviceService.get(company_uuid, uuid);
            const changes = {};
            if (patch.label !== undefined)
                changes.label = String((_a = patch.label) !== null && _a !== void 0 ? _a : "").trim().slice(0, 100) || null;
            if (patch.serial_number !== undefined)
                changes.serial_number = String((_b = patch.serial_number) !== null && _b !== void 0 ? _b : "").trim().slice(0, 64) || null;
            if (patch.supplied_by !== undefined) {
                const suppliedBy = (0, sipDeviceLogic_1.normaliseSuppliedBy)(patch.supplied_by);
                if (suppliedBy === "invalid")
                    throw new SipDeviceError("Supplied by must be \"customer\" or \"us\".", 422);
                changes.supplied_by = suppliedBy;
            }
            if (patch.model !== undefined) {
                const check = (0, sipDeviceLogic_1.validateDeviceRow)({ mac_address: row.mac_address, vendor: row.vendor, model: patch.model }, 1);
                if (!check.ok)
                    throw new SipDeviceError(check.problems[0].message, 422, { problems: check.problems });
                changes.model = check.value.model;
            }
            if (patch.owner !== undefined) {
                const lookup = yield SipDeviceService.resolveOwner(company_uuid, String((_c = patch.owner) !== null && _c !== void 0 ? _c : "").trim() || null);
                if (lookup.kind === "missing")
                    throw new SipDeviceError(lookup.message, 422);
                const user = lookup.kind === "found" ? lookup.user : null;
                changes.user_uuid = (_d = user === null || user === void 0 ? void 0 : user.uuid) !== null && _d !== void 0 ? _d : null;
                changes.site_uuid = (_e = user === null || user === void 0 ? void 0 : user.site_uuid) !== null && _e !== void 0 ? _e : row.site_uuid;
                changes.sip_username = user ? yield SipDeviceService.nextLogin(company_uuid, String(user.extension), row.uuid) : null;
                changes.status = user ? "ready" : "unassigned";
            }
            if (patch.site_uuid !== undefined) {
                const siteId = String((_f = patch.site_uuid) !== null && _f !== void 0 ? _f : "").trim() || null;
                if (siteId) {
                    const known = yield SipDeviceService.sitesFor(company_uuid);
                    if (!known.has(siteId))
                        throw new SipDeviceError("That location is not in this company.", 422);
                }
                changes.site_uuid = siteId;
            }
            if (patch.room_extension !== undefined) {
                const willHaveOwner = changes.user_uuid !== undefined ? Boolean(changes.user_uuid) : Boolean(row.user_uuid);
                const ext = (0, sipDeviceLogic_1.normaliseRoomExtension)(patch.room_extension);
                if (ext === "invalid")
                    throw new SipDeviceError("Room extension must be 3 to 6 digits.", 422);
                if (willHaveOwner && ext) {
                    throw new SipDeviceError("A phone that belongs to a person uses their extension. Remove the owner to give it a room extension.", 422);
                }
                if (!willHaveOwner) {
                    if (ext)
                        yield SipDeviceService.assertExtensionFree(company_uuid, ext, row.uuid);
                    changes.sip_username = ext ? yield SipDeviceService.nextLogin(company_uuid, ext, row.uuid) : null;
                    changes.status = ext ? "ready" : "unassigned";
                }
            }
            yield row.update(changes);
            const [owners, sites] = yield Promise.all([SipDeviceService.ownersFor([row]), SipDeviceService.sitesFor(company_uuid)]);
            return SipDeviceService.view(row, owners, sites);
        });
    }
    /** A room extension must not collide with a person's extension or another
     *  room phone's, inside the company. Kept at the service level rather than as
     *  a database constraint because people and phones live in different tables. */
    /** The next free login for an extension in this company: "_p1" for the
     *  first phone, "_p2" for the next, never reusing a number that is still
     *  in use so a re-provisioned phone cannot collide with another. */
    static nextLogin(company_uuid_1, ext_1) {
        return __awaiter(this, arguments, void 0, function* (company_uuid, ext, exceptDeviceUuid = null) {
            var _a;
            const where = { company_uuid, sip_username: { [sequelize_1.Op.like]: `${ext}\\_p%` } };
            if (exceptDeviceUuid)
                where.uuid = { [sequelize_1.Op.ne]: exceptDeviceUuid };
            const rows = yield SipDevice_1.default.findAll({ where, attributes: ["sip_username"] });
            let highest = 0;
            for (const r of rows) {
                const m = String((_a = r.sip_username) !== null && _a !== void 0 ? _a : "").match(/_p(\d{1,3})$/);
                if (m)
                    highest = Math.max(highest, Number(m[1]));
            }
            return (0, sipDeviceLogic_1.deviceLogin)(ext, highest + 1);
        });
    }
    static assertExtensionFree(company_uuid, ext, exceptDeviceUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            /* Every refusal names the room_extension field so the form shows it
               under the box the admin typed into, not as a banner. */
            const refuse = (message) => {
                throw new SipDeviceError(message, 422, { problems: [{ row: 1, field: "room_extension", message }] });
            };
            const person = yield User_1.default.unscoped().count({ where: { company_uuid, extension: Number(ext), deleted_at: null } });
            if (person > 0)
                refuse(`Extension ${ext} belongs to a person. Choose a different room extension.`);
            const deviceWhere = { company_uuid, user_uuid: null, [sequelize_1.Op.or]: [{ sip_username: ext }, { sip_username: { [sequelize_1.Op.like]: `${ext}\\_p%` } }] };
            if (exceptDeviceUuid)
                deviceWhere.uuid = { [sequelize_1.Op.ne]: exceptDeviceUuid };
            const other = yield SipDevice_1.default.count({ where: deviceWhere });
            if (other > 0)
                refuse(`Extension ${ext} is already used by another room phone.`);
            const clash = yield SipDeviceService.extensionUsedByObject(company_uuid, ext);
            if (clash)
                refuse(`Extension ${ext} is already used by ${clash}. Choose a different room extension.`);
        });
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
    static extensionUsedByObject(company_uuid, ext) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const company = yield Company_1.default.findOne({ where: { uuid: company_uuid }, attributes: ["uuid", "db_name"] });
            const db = String((_a = company === null || company === void 0 ? void 0 : company.db_name) !== null && _a !== void 0 ? _a : "").trim();
            if (db && /^[A-Za-z0-9_]+$/.test(db)) {
                for (const [table, what] of [["ivrs", "a menu"], ["ring_groups", "a group"]]) {
                    try {
                        const [rows] = yield database_1.sequelize.query(`SELECT name FROM \`${db}\`.\`${table}\` WHERE extension = ? LIMIT 1`, { replacements: [ext] });
                        const hit = Array.isArray(rows) ? rows[0] : null;
                        if (hit)
                            return `${what}${hit.name ? ` called "${hit.name}"` : ""}`;
                    }
                    catch (error) {
                        console.warn(`[desk phones] could not check ${table} for extension ${ext}: ${(error === null || error === void 0 ? void 0 : error.message) || error}`);
                    }
                }
            }
            try {
                const queue = yield QueueModel_1.default.findOne({ company_uuid, extension: String(ext) }).select({ name: 1 }).lean();
                if (queue)
                    return `a call queue${queue.name ? ` called "${queue.name}"` : ""}`;
            }
            catch (error) {
                console.warn(`[desk phones] could not check queues for extension ${ext}: ${(error === null || error === void 0 ? void 0 : error.message) || error}`);
            }
            return null;
        });
    }
    /** Ask the switch which of these phones are registered right now, in one
     *  `show registrations` over its event socket. Best effort with a short
     *  cap: a box without a switch, or a slow one, returns null and the list
     *  falls back to "last seen". A phone that IS registered gets its
     *  last_seen_at (and agent, when the switch reports one) written. */
    static liveRegistrations(company_uuid, rows) {
        return __awaiter(this, void 0, void 0, function* () {
            const withLogin = rows.filter((r) => r.sip_username);
            if (!withLogin.length)
                return new Map();
            const company = yield Company_1.default.findOne({ where: { uuid: company_uuid }, attributes: ["uuid", "db_name"] });
            const realm = (0, sipDeviceLogic_1.realmFromDbName)(company === null || company === void 0 ? void 0 : company.db_name, process.env.DOMAIN_SUFFIX);
            const live = yield (0, eslRegistrations_1.liveRegistrationsFor)(realm);
            if (!live)
                return null;
            const result = new Map();
            const writes = [];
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
                if (!hit && login !== (0, sipDeviceLogic_1.extensionOfLogin)(login)) {
                    const legacy = live.get((0, sipDeviceLogic_1.extensionOfLogin)(login));
                    if (legacy && row.provisioned_at) {
                        const rivals = withLogin.filter((r) => r.uuid !== row.uuid && r.provisioned_at && (0, sipDeviceLogic_1.extensionOfLogin)(String(r.sip_username)) === (0, sipDeviceLogic_1.extensionOfLogin)(login));
                        const newest = rivals.every((r) => { var _a, _b; return Number(new Date((_a = r.last_seen_at) !== null && _a !== void 0 ? _a : 0)) <= Number(new Date((_b = row.last_seen_at) !== null && _b !== void 0 ? _b : 0)); });
                        if (newest)
                            hit = legacy;
                    }
                }
                result.set(row.uuid, Boolean(hit));
                if (hit) {
                    const patch = { last_seen_at: new Date(), last_ip: hit.network_ip || row.last_ip };
                    if (hit.agent)
                        patch.last_user_agent = hit.agent.slice(0, 120);
                    row.set(patch);
                    writes.push(row.save().catch(() => undefined));
                }
            }
            yield Promise.all(writes);
            return result;
        });
    }
    static sitesFor(company_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const rows = yield Site_1.default.findAll({ where: { company_uuid }, attributes: ["uuid", "name"] });
            return new Map(rows.map((r) => { var _a; return [r.uuid, { uuid: r.uuid, name: String((_a = r.name) !== null && _a !== void 0 ? _a : "") }]; }));
        });
    }
    /** New SIP secret for one phone. The old one stops working at the next
     *  registration refresh. */
    static rotateSecret(company_uuid, uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const row = yield SipDeviceService.get(company_uuid, uuid);
            yield row.update({ sip_password: (0, sipDeviceLogic_1.generateSipPassword)() });
        });
    }
    static remove(company_uuid, uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const row = yield SipDeviceService.get(company_uuid, uuid);
            const mac = row.mac_address;
            yield row.destroy({ force: true });
            return { mac_address: mac };
        });
    }
    /* ---------- helpers ---------- */
    /** The person a row names: by extension ("1042") or by email. */
    static resolveOwner(company_uuid, owner, transaction) {
        return __awaiter(this, void 0, void 0, function* () {
            const who = (0, sipDeviceLogic_1.classifyOwner)(owner);
            if (who.kind === "none")
                return { kind: "none" };
            const where = { company_uuid, deleted_at: null };
            if (who.kind === "extension")
                where.extension = Number(who.value);
            else
                where.email = who.value;
            const user = yield User_1.default.unscoped().findOne({
                where,
                attributes: ["uuid", "extension", "first_name", "last_name", "email", "site_uuid", "status"],
                transaction,
            });
            if (!user) {
                return {
                    kind: "missing",
                    message: who.kind === "extension"
                        ? `No person with extension ${who.value} in this company.`
                        : `No person with the email ${who.value} in this company.`,
                };
            }
            return { kind: "found", user };
        });
    }
    static ownersFor(rows) {
        return __awaiter(this, void 0, void 0, function* () {
            const ids = Array.from(new Set(rows.map((r) => r.user_uuid).filter(Boolean)));
            if (!ids.length)
                return new Map();
            const users = yield User_1.default.unscoped().findAll({
                where: { uuid: { [sequelize_1.Op.in]: ids } },
                attributes: ["uuid", "extension", "first_name", "last_name", "email"],
            });
            return new Map(users.map((u) => {
                var _a, _b, _c;
                return [
                    u.uuid,
                    { uuid: u.uuid, extension: String((_a = u.extension) !== null && _a !== void 0 ? _a : ""), name: `${(_b = u.first_name) !== null && _b !== void 0 ? _b : ""} ${(_c = u.last_name) !== null && _c !== void 0 ? _c : ""}`.trim(), email: u.email },
                ];
            }));
        });
    }
    static view(row, owners, sites = new Map(), live = null) {
        var _a, _b, _c;
        return {
            uuid: row.uuid,
            kind: (0, sipDeviceLogic_1.deviceKind)(row),
            mac_address: row.mac_address,
            mac_display: (0, sipDeviceLogic_1.displayMac)(row.mac_address),
            vendor: row.vendor,
            model: row.model,
            serial_number: row.serial_number,
            supplied_by: row.supplied_by === "us" ? "us" : "customer",
            label: row.label,
            site_uuid: row.site_uuid,
            site: row.site_uuid ? (_a = sites.get(row.site_uuid)) !== null && _a !== void 0 ? _a : null : null,
            owner: row.user_uuid ? (_b = owners.get(row.user_uuid)) !== null && _b !== void 0 ? _b : null : null,
            sip_username: row.sip_username,
            extension: row.sip_username ? (0, sipDeviceLogic_1.extensionOfLogin)(row.sip_username) : null,
            state: (0, sipDeviceLogic_1.deviceState)(row, new Date(), live ? (_c = live.get(row.uuid)) !== null && _c !== void 0 ? _c : false : undefined),
            /* How long it has been out of touch, in words, so the list can say
               "Offline, 18 hours" rather than leaving the reader to work it
               out from a date. Only meaningful when it is not registered. */
            away_for: (0, sipDeviceLogic_1.awayFor)(row.last_seen_at),
            status: row.status,
            last_seen_at: row.last_seen_at,
            last_user_agent: row.last_user_agent,
            provisioned_at: row.provisioned_at,
            created_at: row.created_at,
        };
    }
}
exports.default = SipDeviceService;
