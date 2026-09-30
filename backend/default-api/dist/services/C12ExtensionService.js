"use strict";
/* One extension namespace per company, gathered from the four places it lives.
 *
 * THE DECISION IS NOT HERE. It is in lib/c12/extensionPool.ts, which is a
 * byte-identical twin of src/lib/extension-pool.ts in the frontend repository
 * and is proved by tests/extension-pool-test.cjs there. This file is the I/O:
 * it collects who holds what, hands that to the decision, and writes the
 * result down once.
 *
 * WHERE AN EXTENSION LIVES, MEASURED ON 104.194.8.181 (live, read-only, 21 Sep 2026)
 *
 *   users.extension            a person        central MySQL   varchar(6) NOT NULL
 *   sip_devices.sip_username   a room phone    central MySQL   "<ext>_p<n>"
 *   <tenant>.ring_groups.extension  a department   the company's own database
 *   queues.extension           a contact centre  MongoDB
 *
 * The cross-database read and the Mongo read are copied deliberately from
 * SipDeviceService.extensionUsedByObject, which has been doing exactly this on
 * 181 for desk phones since September. This is not a second, competing check:
 * it is the same four reads, returning WHO holds the number instead of a
 * sentence, because a refusal that cannot name the holder sends an admin
 * hunting through four screens.
 *
 * A TENANT READ THAT FAILS IS NOT TREATED AS FREE HERE, AND THAT IS THE ONE
 * PLACE THIS DIFFERS. SipDeviceService logs and carries on, because a tenant
 * with a missing table must not stop somebody adding a handset. An ALLOCATION
 * cannot do that: handing out a number because we could not read who had it is
 * how two phones end up with one extension. So `gatherHolders` reports which
 * sources answered, and `allocate` refuses when a source it needed was silent.
 * `check` in advisory mode (the picker) still answers, with `partial: true`.
 *
 * THE UNIQUE INDEX IS THE BACKSTOP, NOT THE GUARD. Two requests can pass the
 * same check in the same millisecond. The insert is retried once on the
 * database's own duplicate-key refusal, which is the only thing that sees the
 * race. That index is added by migrations/20260921100000-c12-extension-pool.js
 * and is NOT on 181 yet; until it runs, the retry never fires and the window
 * stays open. Said out loud rather than assumed away.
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
exports.poolAndOffices = poolAndOffices;
exports.gatherHolders = gatherHolders;
exports.checkExtensionFor = checkExtensionFor;
exports.nextFreeFor = nextFreeFor;
exports.prefixOverlapsFor = prefixOverlapsFor;
exports.allocateExtension = allocateExtension;
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const User_1 = __importDefault(require("../models/User"));
const Company_1 = __importDefault(require("../models/Company"));
const Site_1 = __importDefault(require("../models/Site"));
const SipDevice_1 = __importDefault(require("../models/SipDevice"));
const QueueModel_1 = __importDefault(require("../models/QueueModel"));
const extensionPool_1 = require("../lib/c12/extensionPool");
const roomOperators_1 = require("../lib/c12/roomOperators");
const SAFE_DB = /^[A-Za-z0-9_]+$/;
const personName = (row) => { var _a; return [row === null || row === void 0 ? void 0 : row.first_name, row === null || row === void 0 ? void 0 : row.last_name].filter(Boolean).join(" ").trim() || String((_a = row === null || row === void 0 ? void 0 : row.email) !== null && _a !== void 0 ? _a : "somebody"); };
/** The company's pool, and every office's slice of it. */
function poolAndOffices(company_uuid) {
    return __awaiter(this, void 0, void 0, function* () {
        const company = yield Company_1.default.findOne({
            where: { uuid: company_uuid },
            attributes: ["uuid", "extension_pool_start", "extension_pool_end"],
            raw: true,
        });
        const start = (0, extensionPool_1.normaliseExtension)(company === null || company === void 0 ? void 0 : company.extension_pool_start);
        const end = (0, extensionPool_1.normaliseExtension)(company === null || company === void 0 ? void 0 : company.extension_pool_end);
        const pool = start && end ? { start, end } : null;
        const sites = yield Site_1.default.findAll({
            where: { company_uuid },
            attributes: ["uuid", "name", "extension_prefix", "extension_range_start", "extension_range_end"],
            raw: true,
        });
        return {
            pool,
            offices: sites.map((site) => {
                var _a, _b, _c;
                return ({
                    site_uuid: site.uuid,
                    name: site.name,
                    prefix: (_a = site.extension_prefix) !== null && _a !== void 0 ? _a : null,
                    range_start: (_b = site.extension_range_start) !== null && _b !== void 0 ? _b : null,
                    range_end: (_c = site.extension_range_end) !== null && _c !== void 0 ? _c : null,
                });
            }),
        };
    });
}
/**
 * Everybody and everything holding an extension in this company.
 *
 * `transaction` is passed on the two central-MySQL reads so an allocation can
 * take them under the same lock it writes with. The tenant and Mongo reads are
 * outside it, because they are other databases and no transaction spans them -
 * which is exactly why the unique index has to exist as well.
 */
function gatherHolders(company_uuid, transaction) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        const holders = [];
        const sources = { people: false, rooms: false, departments: false, contact_centres: false };
        const people = yield User_1.default.findAll({
            where: { company_uuid, extension: { [sequelize_1.Op.ne]: "" } },
            attributes: ["uuid", "first_name", "last_name", "email", "extension", "site_uuid"],
            raw: true,
            transaction,
            lock: transaction ? transaction.LOCK.UPDATE : undefined,
        });
        sources.people = true;
        people.forEach((row) => {
            const extension = (0, extensionPool_1.normaliseExtension)(row.extension);
            if (extension) {
                holders.push({ kind: "person", uuid: row.uuid, name: personName(row), extension, site_uuid: row.site_uuid });
            }
        });
        const devices = yield SipDevice_1.default.findAll({
            where: { company_uuid, user_uuid: null },
            attributes: ["uuid", "sip_username", "site_uuid"],
            raw: true,
            transaction,
        });
        sources.rooms = true;
        devices.forEach((row) => {
            const extension = (0, roomOperators_1.extensionOfLogin)(row.sip_username);
            if (extension && (0, extensionPool_1.hasExtensionShape)(extension)) {
                holders.push({
                    kind: "room",
                    uuid: row.uuid,
                    name: `Room ${extension}`,
                    extension,
                    site_uuid: row.site_uuid,
                });
            }
        });
        const company = yield Company_1.default.findOne({
            where: { uuid: company_uuid },
            attributes: ["uuid", "db_name"],
            raw: true,
            transaction,
        });
        const db = String((_a = company === null || company === void 0 ? void 0 : company.db_name) !== null && _a !== void 0 ? _a : "").trim();
        if (db && SAFE_DB.test(db)) {
            try {
                const [rows] = yield database_1.sequelize.query(`SELECT uuid, name, extension FROM \`${db}\`.\`ring_groups\` WHERE extension IS NOT NULL AND extension <> ''`);
                sources.departments = true;
                (Array.isArray(rows) ? rows : []).forEach((row) => {
                    var _a;
                    const extension = (0, extensionPool_1.normaliseExtension)(row.extension);
                    if (extension) {
                        holders.push({ kind: "department", uuid: String((_a = row.uuid) !== null && _a !== void 0 ? _a : ""), name: row.name || "a department", extension });
                    }
                });
            }
            catch (error) {
                console.warn(`[c12 extensions] could not read ${db}.ring_groups: ${(error === null || error === void 0 ? void 0 : error.message) || error}`);
            }
        }
        try {
            const queues = yield QueueModel_1.default.find({ company_uuid }).select({ _id: 1, name: 1, extension: 1 }).lean();
            sources.contact_centres = true;
            (queues || []).forEach((row) => {
                var _a;
                const extension = (0, extensionPool_1.normaliseExtension)(row.extension);
                if (extension) {
                    holders.push({
                        kind: "contact_centre",
                        uuid: String((_a = row._id) !== null && _a !== void 0 ? _a : ""),
                        name: row.name || "a contact centre",
                        extension,
                    });
                }
            });
        }
        catch (error) {
            console.warn(`[c12 extensions] could not read queues in MongoDB: ${(error === null || error === void 0 ? void 0 : error.message) || error}`);
        }
        const partial = !sources.people || !sources.rooms || !sources.departments || !sources.contact_centres;
        return { holders, sources, partial };
    });
}
/** The advisory answer the screens ask for as somebody types. */
function checkExtensionFor(input) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a, _b;
        const [{ pool, offices }, gathered] = yield Promise.all([
            poolAndOffices(input.company_uuid),
            gatherHolders(input.company_uuid),
        ]);
        const verdict = (0, extensionPool_1.checkExtension)({
            extension: input.extension,
            site_uuid: (_a = input.site_uuid) !== null && _a !== void 0 ? _a : null,
            pool,
            offices,
            holders: gathered.holders,
            ignore_uuid: (_b = input.ignore_uuid) !== null && _b !== void 0 ? _b : null,
        });
        return Object.assign(Object.assign({}, verdict), { partial: gathered.partial });
    });
}
/** The next number this office can hand out, or null when its slice is full. */
function nextFreeFor(company_uuid, site_uuid) {
    return __awaiter(this, void 0, void 0, function* () {
        const [{ pool, offices }, gathered] = yield Promise.all([
            poolAndOffices(company_uuid),
            gatherHolders(company_uuid),
        ]);
        return {
            extension: (0, extensionPool_1.nextFreeExtension)({ site_uuid: site_uuid !== null && site_uuid !== void 0 ? site_uuid : null, pool, offices, holders: gathered.holders }),
            partial: gathered.partial,
        };
    });
}
/** Two offices whose slices touch, for the office screen's refusal. */
function prefixOverlapsFor(company_uuid, proposed) {
    return __awaiter(this, void 0, void 0, function* () {
        const { pool, offices } = yield poolAndOffices(company_uuid);
        const merged = proposed
            ? [...offices.filter((office) => office.site_uuid !== proposed.site_uuid), proposed]
            : offices;
        return (0, extensionPool_1.findPrefixOverlaps)(merged, pool);
    });
}
const DUPLICATE_CODES = ["ER_DUP_ENTRY", "SQLITE_CONSTRAINT"];
const isDuplicate = (error) => {
    var _a, _b, _c, _d, _e, _f;
    return DUPLICATE_CODES.includes(String((_e = (_d = (_b = (_a = error === null || error === void 0 ? void 0 : error.original) === null || _a === void 0 ? void 0 : _a.code) !== null && _b !== void 0 ? _b : (_c = error === null || error === void 0 ? void 0 : error.parent) === null || _c === void 0 ? void 0 : _c.code) !== null && _d !== void 0 ? _d : error === null || error === void 0 ? void 0 : error.code) !== null && _e !== void 0 ? _e : ""))
        || String((_f = error === null || error === void 0 ? void 0 : error.name) !== null && _f !== void 0 ? _f : "") === "SequelizeUniqueConstraintError";
};
/**
 * Give this person this extension, or refuse and say who has it.
 *
 * Everything happens inside one transaction: the people read takes FOR UPDATE,
 * so a second request for the same number waits rather than reading a stale
 * "free". The write is retried ONCE if the database refuses it as a duplicate,
 * because that is the one collision the read cannot see - two requests that got
 * through the gather at the same instant. The retry re-gathers, so the second
 * answer names the holder that won.
 */
function allocateExtension(input) {
    return __awaiter(this, void 0, void 0, function* () {
        const attempt = () => __awaiter(this, void 0, void 0, function* () {
            return database_1.sequelize.transaction((transaction) => __awaiter(this, void 0, void 0, function* () {
                var _a, _b;
                const { pool, offices } = yield poolAndOffices(input.company_uuid);
                const gathered = yield gatherHolders(input.company_uuid, transaction);
                if (gathered.partial) {
                    return {
                        ok: false,
                        code: "UNREADABLE",
                        message: "The extensions already in use could not all be read just now, so this number "
                            + "was not given out. Nothing was changed. Please try again.",
                    };
                }
                const verdict = (0, extensionPool_1.checkExtension)({
                    extension: input.extension,
                    site_uuid: (_a = input.site_uuid) !== null && _a !== void 0 ? _a : null,
                    pool,
                    offices,
                    holders: gathered.holders,
                    ignore_uuid: (_b = input.ignore_uuid) !== null && _b !== void 0 ? _b : input.user_uuid,
                });
                if (!verdict.ok) {
                    return { ok: false, code: verdict.code, message: verdict.message, holder: verdict.holder };
                }
                const extension = (0, extensionPool_1.normaliseExtension)(input.extension);
                yield User_1.default.update({ extension }, { where: { uuid: input.user_uuid, company_uuid: input.company_uuid }, transaction });
                return { ok: true, extension };
            }));
        });
        try {
            return yield attempt();
        }
        catch (error) {
            if (!isDuplicate(error))
                throw error;
            /* The index caught a race the gather could not see. Go round once: the
               second gather sees the winner, so the refusal can name them. */
            try {
                return yield attempt();
            }
            catch (retryError) {
                if (!isDuplicate(retryError))
                    throw retryError;
                return {
                    ok: false,
                    code: "IN_USE",
                    message: `${(0, extensionPool_1.normaliseExtension)(input.extension)} was taken by somebody else while this was being saved. `
                        + "Nothing was changed. Please choose another number.",
                };
            }
        }
    });
}
exports.default = {
    poolAndOffices,
    gatherHolders,
    checkExtensionFor,
    nextFreeFor,
    prefixOverlapsFor,
    allocateExtension,
};
