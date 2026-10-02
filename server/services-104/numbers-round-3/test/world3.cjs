/* The world the round-3 files run in during the tests. It stands on the fax
 * licence tests' world (../../fax-licence/test/world.cjs: the company, the
 * people, the add-on rows, the SMS service, Telnyx, the payments provider) and
 * replaces what this round looks at more closely:
 *
 *   did_numbers and users   small tables in memory that answer every `where`
 *                           the handlers under test use, honour `paranoid`,
 *                           and refuse a second live row for one number - as
 *                           the real table does
 *   the voice carrier       helpers/voiceCarrier, a stand-in that answers from
 *                           `world.voice` and records what it was asked
 *   the notification path   controllers/SmsController.sendNotification, which
 *                           records what it was handed
 *
 * Nothing here opens a database, a socket or a log file.
 */
const path = require("node:path");

process.env.FAX_LICENCE_DIST = process.env.NUMBERS_ROUND3_DIST || process.env.FAX_LICENCE_DIST;
const W = require("../../fax-licence/test/world.cjs");
const { world, at, stub, asDefault } = W;
const { Op } = require(require.resolve("sequelize", { paths: [W.DIST] }));

/* --- `where`, as the handlers write it ----------------------------------------- */
const blank = (value) => value === null || value === undefined;
const same = (a, b) => (blank(a) ? blank(b) : !blank(b) && String(a) === String(b));
const fits = (value, wanted) => {
    if (wanted === null || wanted === undefined) return blank(value);
    if (Array.isArray(wanted)) return wanted.some((one) => same(value, one));
    if (wanted instanceof Date) return value instanceof Date && value.getTime() === wanted.getTime();
    if (typeof wanted === "object") {
        return Reflect.ownKeys(wanted).every((op) => {
            const operand = wanted[op];
            if (op === Op.or) return operand.some((one) => fits(value, one));
            if (op === Op.eq) return same(value, operand);
            if (op === Op.in) return operand.some((one) => same(value, one));
            if (op === Op.not || op === Op.ne) return !same(value, operand);
            if (op === Op.gt) return !blank(value) && new Date(value) > operand;
            if (op === Op.lte) return !blank(value) && new Date(value) <= operand;
            if (op === Op.is) return same(value, operand);
            throw new Error(`the stand-in table does not know the operator ${String(op)}`);
        });
    }
    return same(value, wanted);
};
const select = (rows, options = {}, soft = true) => rows.filter((row) => {
    if (soft && options.paranoid !== false && !blank(row.deleted_at)) return false;
    const where = options.where || {};
    return Reflect.ownKeys(where).every((column) => {
        if (typeof column === "symbol") throw new Error("the stand-in table does not know a top-level operator");
        return fits(row[column], where[column]);
    });
});

/* --- did_numbers ------------------------------------------------------------------ */
const numberRow = (extra = {}) => {
    const row = Object.assign({
        uuid: `did-${world.numbers.length + 1}`, company_uuid: W.COMPANY, did_number: "+12125550150", did_name: "Main", did_type: "L", did_country: "US",
        is_fax_enabled: false, did_id: null, user_uuid: null, site_uuid: null, created_by: W.ADMIN, forward_call_actions: null, settings: null,
        type: "P", monthly_cost: 0, deleted_at: null, created_at: "2026-09-01",
    }, extra);
    Object.defineProperty(row, "get", { enumerable: false, configurable: true, value: () => Object.assign({}, row) });
    Object.defineProperty(row, "save", { enumerable: false, configurable: true, value: async () => { world.did.saved.push(row.uuid); return row; } });
    return row;
};
stub("models/DIDNumber.js", asDefault({
    findOne: async (options) => select(world.numbers, options)[0] || null,
    findAll: async (options) => select(world.numbers, options),
    count: async (options) => select(world.numbers, options).length,
    findAndCountAll: async (options) => { const rows = select(world.numbers, options); return { rows, count: rows.length }; },
    update: async (values, options) => {
        const hit = select(world.numbers, options);
        world.did.bulkUpdates.push({ values: Object.assign({}, values), where: options.where, rows: hit.map((row) => row.uuid) });
        for (const row of hit) {
            const live = blank(Object.prototype.hasOwnProperty.call(values, "deleted_at") ? values.deleted_at : row.deleted_at);
            /* one live row per number, as the table's own key has it */
            if (live && world.numbers.some((other) => other !== row && blank(other.deleted_at) && other.did_number === row.did_number)) {
                throw Object.assign(new Error("Validation error"), { name: "SequelizeUniqueConstraintError" });
            }
            Object.assign(row, values);
        }
        return [hit.length];
    },
    create: async (row) => {
        world.did.created.push(row);
        if (world.did.createFails) throw world.did.createFails;
        const created = numberRow(Object.assign({ uuid: `did-new-${world.did.created.length}`, deleted_at: null }, row));
        world.numbers.push(created);
        return created;
    },
    destroy: async ({ where }) => { world.did.destroyed.push(where); world.numbers = world.numbers.filter((row) => !fits(row.uuid, where.uuid)); return 1; },
}));

/* --- users ----------------------------------------------------------------------- */
stub("models/User.js", asDefault({
    findOne: async (options) => select(Object.values(world.users), options, false)[0] || null,
    findAll: async (options) => select(Object.values(world.users), options, false),
    update: async (values, options) => {
        const hit = select(Object.values(world.users), options, false);
        world.userUpdates.push({ values: Object.assign({}, values), where: options.where, users: hit.map((user) => user.uuid) });
        hit.forEach((user) => Object.assign(user, values));
        return [hit.length];
    },
}));

/* --- the voice carrier ------------------------------------------------------------- */
/* `world.voice.numbers` is what the carrier's account holds: digits -> { id, terminated }. */
stub("helpers/voiceCarrier.js", {
    settings: {},
    findNumber: async (didNumber) => {
        const digits = String(didNumber).replace(/\D/g, "");
        world.voice.lookups.push(digits);
        if (world.voice.lookupFails) throw world.voice.lookupFails;
        const held = world.voice.numbers[digits];
        return held ? { listed: true, id: held.id, terminated: held.terminated === true, expiresAt: null } : { listed: false };
    },
    terminateNumber: async (id) => {
        world.voice.terminations.push(id);
        if (world.voice.terminateFails) throw world.voice.terminateFails;
        const held = Object.values(world.voice.numbers).find((number) => number.id === id);
        if (held) held.terminated = true;
    },
});

/* --- the notification path ----------------------------------------------------------- */
stub("controllers/SmsController.js", {
    SmsController: {
        sendNotification: async (requested, to, res, req, companyUuid) => {
            world.notices.push({ requested, to, companyUuid });
            if (world.noticeFails) throw world.noticeFails;
            return ["socket", "email"].filter((channel) => requested.notification_settings[requested.type][channel]).map((channel) => ({ channel, result: { status: "202" } }));
        },
    },
});
{
    const common = require(at("helpers/CommonHelper.js")).default;
    common.getWebsiteUrl = async () => { if (world.siteFails) throw world.siteFails; return world.site; };
    common.releaseDidForwarding = async (dbName, didNumber) => {
        world.forwardingReleases.push([dbName, didNumber]);
        const row = world.numbers.find((number) => blank(number.deleted_at) && number.did_number === didNumber);
        if (!row) throw new Error("DID number not found");
        Object.assign(row, { forward_call_actions: null, site_uuid: null, user_uuid: null, deleted_at: new Date() });
        return true;
    };
}
/* The shelf (did_inventory), which is read with a plain query: `world.inventory`
   is digits -> status. Every other query is the licence tests' stand-in. */
{
    const db = require(at("config/database.js")).sequelize;
    const before = db.query;
    db.query = async (sql, options = {}) => {
        if (/FROM did_inventory/.test(sql)) {
            if (world.inventoryFails) throw world.inventoryFails;
            const status = world.inventory[(options.replacements || {}).number];
            return status ? [{ status }] : [];
        }
        return before(sql, options);
    };
}
stub("models/WholesaleApiLog.js", asDefault({ create: async (row) => { world.carrierLog.push(row); if (world.carrierLogFails) throw world.carrierLogFails; return row; } }));

/* --- reset -------------------------------------------------------------------------- */
const reset = () => {
    W.reset();
    world.did.destroyed = [];
    world.userUpdates = [];
    world.voice = { numbers: {}, lookups: [], terminations: [], lookupFails: null, terminateFails: null };
    world.notices = []; world.noticeFails = null;
    world.site = "https://portal.example.com"; world.siteFails = null;
    world.forwardingReleases = [];
    world.carrierLog = []; world.carrierLogFails = null;
    world.inventory = {}; world.inventoryFails = null;
    world.users[W.ADMIN] = Object.assign(world.users[W.ADMIN], { email: "ada@example.com", extension: 1001, caller_id: null, notification_settings: null, call_forwarding: {} });
    world.users[W.COLLEAGUE] = Object.assign(world.users[W.COLLEAGUE], { email: "cole@example.com", extension: 1002, caller_id: null, notification_settings: null, call_forwarding: {} });
    world.users[W.STRANGER] = Object.assign(world.users[W.STRANGER], { email: "sam@other.example.com", extension: 2001, caller_id: null, notification_settings: null, call_forwarding: {} });
};
reset();

/* What was written with console.log AND console.error while `work` ran. */
const allLines = async (work) => {
    const lines = [];
    const { error, log, warn } = console;
    console.error = (...parts) => lines.push(parts.map(String).join(" "));
    console.log = (...parts) => lines.push(parts.map(String).join(" "));
    console.warn = (...parts) => lines.push(parts.map(String).join(" "));
    try { await work(); } finally { console.error = error; console.log = log; console.warn = warn; }
    return lines;
};
/* Lets what was started with setImmediate (and what it started) finish. */
const settle = async () => { for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

module.exports = Object.assign({}, W, { reset, numberRow, select, fits, allLines, settle, Op, path });
