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
    /* The real model runs a hook before a number row is written: the number's
       stock row is taken for the row's company and read back
       (helpers/numbersRound3Store: holdStockRow, registered in
       models/DIDNumber - test/patched-model.test.cjs holds it to that). The
       stand-in runs the same function at the same moment, so that every
       purchase path in these tests goes through it. */
    create: async (row, options) => {
        const store = require(at("helpers/numbersRound3Store.js"));
        if (typeof store.holdStockRow === "function") await store.holdStockRow(row, options);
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
    /* (CommonHelper is a stand-in in this world; the real releaseDidForwarding
       is driven in patched-purchase.test.cjs, which loads the real file.)
       The stand-in acts on the row it is told of (`owned`: its id and its
       company) - and, told of none, finds the number by itself as the real one
       did. What it was handed is recorded. */
    common.releaseDidForwarding = async (dbName, didNumber, owned) => {
        world.forwardingReleases.push(owned === undefined ? [dbName, didNumber] : [dbName, didNumber, owned]);
        const row = owned
            ? world.numbers.find((number) => blank(number.deleted_at) && number.uuid === owned.uuid && number.company_uuid === owned.company_uuid)
            : world.numbers.find((number) => blank(number.deleted_at) && number.did_number === didNumber);
        if (!row) throw new Error("DID number not found");
        Object.assign(row, { forward_call_actions: null, site_uuid: null, user_uuid: null, deleted_at: new Date() });
        return true;
    };
}
/* The shelf (did_inventory), which is read and written with plain queries:
   `world.inventory` is digits -> its row there, `{ status, company_uuid }` (a
   bare status is a row sold to nobody). One row a number, as the table's own
   key has it. A write made with a transaction is put back if that transaction
   is rolled back. Every other query is the licence tests' stand-in. */
{
    const db = require(at("config/database.js")).sequelize;
    const before = db.query;
    const shelfRow = (number) => {
        const held = world.inventory[number];
        return typeof held === "string" ? { status: held, company_uuid: null } : held || null;
    };
    db.query = async (sql, options = {}) => {
        const asked = options.replacements || {};
        /* (An earlier cut of the patch asked for the status alone, of one row:
           it is answered too, so that these tests can be run against it and
           fail for what it does, not for how it asks.) */
        if (/^SELECT .* FROM did_inventory WHERE did_number = :number( LIMIT 1)?$/.test(sql)) {
            world.inventoryReads.push(sql);
            if (world.inventoryFails) throw world.inventoryFails;
            const row = shelfRow(asked.number);
            return row ? [Object.assign({}, row)] : [];
        }
        if (/^UPDATE did_inventory SET status = 'released',/.test(sql)) {
            if (!/WHERE did_number = :number AND status = 'sold' AND company_uuid = :company$/.test(sql)) throw new Error("the stand-in shelf does not know this statement");
            if (world.inventoryWriteFails) throw world.inventoryWriteFails;
            const row = shelfRow(asked.number);
            const hit = Boolean(row && row.status === "sold" && row.company_uuid === asked.company);
            world.inventoryWrites.push({ number: asked.number, company: asked.company, note: asked.note, changed: hit ? 1 : 0, inTransaction: Boolean(options.transaction) });
            if (hit) {
                const was = world.inventory[asked.number];
                world.inventory[asked.number] = Object.assign({}, row, { status: "released", status_note: asked.note });
                if (options.transaction && options.transaction.undo) options.transaction.undo.push(() => { world.inventory[asked.number] = was; });
            }
            return [undefined, hit ? 1 : 0];
        }
        /* A number row is being written: its stock row is taken for the
           row's company (free or held -> sold), and read back. */
        if (/^UPDATE did_inventory SET status = 'sold', company_uuid = :company, sold_at = COALESCE\(sold_at, NOW\(\)\), held_until = NULL, held_by = NULL WHERE did_number = :number AND status IN \('free', 'held'\)$/.test(sql)) {
            if (world.inventoryWriteFails) throw world.inventoryWriteFails;
            const row = shelfRow(asked.number);
            const hit = Boolean(row && ["free", "held"].includes(row.status));
            if (hit) {
                const was = world.inventory[asked.number];
                world.inventory[asked.number] = Object.assign({}, row, { status: "sold", company_uuid: asked.company });
                world.inventoryTaken.push({ number: asked.number, company: asked.company, inTransaction: Boolean(options.transaction) });
                if (options.transaction && options.transaction.undo) options.transaction.undo.push(() => { world.inventory[asked.number] = was; });
            }
            return [undefined, hit ? 1 : 0];
        }
        if (sql === "SELECT status, company_uuid FROM did_inventory WHERE did_number = :number FOR UPDATE") {
            if (world.inventoryFails) throw world.inventoryFails;
            const row = shelfRow(asked.number);
            return row ? [Object.assign({}, row)] : [];
        }
        if (/did_inventory/.test(sql)) throw new Error("the stand-in shelf does not know this statement");
        /* A call menu, in the company's own database, let go of a number. A
           database that is not there is an error, as it is on the real server. */
        const menu = /^UPDATE (\S+)\.ivrs SET did_number = NULL WHERE extension IN \(:ivrs\)$/.exec(sql);
        if (menu) {
            if (!/^[a-z][a-z0-9_]*$/.test(menu[1]) || menu[1] === "null" || menu[1] === "undefined") throw new Error(`Table '${menu[1]}.ivrs' doesn't exist`);
            world.menuUpdates.push({ database: menu[1], menus: asked.ivrs });
            return [undefined, 1];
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
    world.inventory = {}; world.inventoryFails = null; world.inventoryWriteFails = null; world.inventoryReads = []; world.inventoryWrites = []; world.inventoryTaken = [];
    world.menuUpdates = [];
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
