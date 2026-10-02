/* The world the number-ageing files run in during the tests. It stands on the
 * third round's world (../../numbers-round-3/test/world3.cjs: did_numbers and
 * users as small tables in memory, the voice carrier, the stock row of one
 * number) and adds what this patch looks at:
 *
 *   the archive       deleted_did_numbers, as rows in memory (`world.archived`)
 *   the stock         every statement this patch makes on did_inventory, and
 *                     the two the claim makes (helpers/didInventory), answered
 *                     from `world.inventory` - digits -> { status,
 *                     company_uuid, status_note, didww_did_id }. Each statement is written
 *                     out below, word for word: a statement that is changed
 *                     in the helper is not known here, and fails, until this
 *                     file says what it means
 *   the nightly job   the 02:30 UTC job as app.js schedules it - the text of
 *                     that one schedule is taken from the tree's own app.js
 *                     and run with the tree's real CronController - so that
 *                     what is driven is what the server runs each night
 *
 * Nothing here opens a database, a socket or a log file.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");

process.env.NUMBERS_ROUND3_DIST = process.env.NUMBER_AGEING_DIST || process.env.NUMBERS_ROUND3_DIST;
const W = require("../../numbers-round-3/test/world3.cjs");
const { world, at, stub, asDefault } = W;

/* CronController pulls in most of the application. None of it is used by the
   job under test except what has a real stand-in. */
for (const rel of ["models/DeviceSecurityModel.js", "models/CompanyLicense.js", "models/RequestPlan.js", "models/AzureTtsVoice.js", "models/Admin/AdminNotification.js"]) stub(rel, asDefault({}));
for (const rel of [
    "services/VideoApiService.js", "services/CalendarApiService.js", "services/MediaApiService.js", "services/SocketApiService.js",
    "services/CRMApiService.js", "services/alerts/AlertService.js", "services/alerts/QueueAlertService.js", "helpers/AddonRenewal.js",
]) stub(rel, {});

/* --- the archive -------------------------------------------------------------------- */
world.archived = [];
/* What is archived inside a transaction is taken back if that transaction is rolled back.
   And, as the real model does (models/DeletedDIDNumber: allowNull false), a row
   without something the archive requires is refused. */
const ARCHIVE_NOT_NULL = ["company_uuid", "created_by", "did_number", "did_country", "monthly_cost"];
stub("models/DeletedDIDNumber.js", asDefault({
    findOne: async () => null,
    create: async (row, options) => {
        for (const name of ARCHIVE_NOT_NULL) {
            if (row[name] === null) throw Object.assign(new Error(`notNull Violation: DeletedDIDNumber.${name} cannot be null`), { name: "SequelizeValidationError" });
        }
        world.archived.push(row);
        if (options && options.transaction && options.transaction.undo) options.transaction.undo.push(() => { world.archived = world.archived.filter((kept) => kept !== row); });
        return row;
    },
}));
/* What the job called before the third round. Nothing may reach it. */
world.oldRelease = [];
stub("controllers/DID/DidwwControllerOwn.js", asDefault(class DidwwControllerOwn {
    async releaseNumber(didNumber) { world.oldRelease.push(didNumber); throw new Error("Request failed with status code 404"); }
}));

/* --- the stock, the number rows and the archive, as this patch asks for them ---------- */
const SQL = {
    SHELF_READ: "SELECT status, company_uuid, status_note FROM did_inventory WHERE did_number = :number",
    START_AGEING: "UPDATE did_inventory SET status = 'released', status_note = :note, held_until = NULL, held_by = NULL, updated_at = NOW() WHERE did_number IN (:number, :plus) AND ((status = 'sold' AND company_uuid = :company) OR status IN ('released', 'failed'))",
    RELEASED_ROWS: "SELECT did_number, status_note, didww_did_id FROM did_inventory WHERE status = 'released' ORDER BY did_number",
    NUMBER_ROWS: "SELECT deleted_at FROM did_numbers WHERE did_number IN (:number, :plus)",
    ARCHIVED_ROWS: "SELECT deleted_at FROM deleted_did_numbers WHERE did_number IN (:number, :plus)",
    RELIST: "UPDATE did_inventory SET status = 'free', company_uuid = NULL, sold_at = NULL, held_until = NULL, held_by = NULL, status_note = :note, updated_at = NOW()"
        + " WHERE did_number IN (:number, :plus) AND status = 'released'"
        + " AND NOT EXISTS (SELECT 1 FROM did_numbers WHERE did_number IN (:number, :plus) AND (deleted_at IS NULL OR deleted_at > :undo OR deleted_at > :aged))"
        + " AND NOT EXISTS (SELECT 1 FROM deleted_did_numbers WHERE did_number IN (:number, :plus) AND (deleted_at IS NULL OR deleted_at > :aged))"
        + " AND (EXISTS (SELECT 1 FROM did_numbers WHERE did_number IN (:number, :plus) AND deleted_at <= :aged)"
        + " OR EXISTS (SELECT 1 FROM deleted_did_numbers WHERE did_number IN (:number, :plus) AND deleted_at <= :aged))",
    NOTE_NOT_HELD: "UPDATE did_inventory SET status_note = :note, updated_at = NOW() WHERE did_number IN (:number, :plus) AND status = 'released'",
    KNOWN_HELD: "SELECT did_number, didww_did_id FROM did_inventory WHERE status IN ('sold', 'free', 'held') AND didww_did_id IS NOT NULL AND did_number IS NOT NULL ORDER BY updated_at DESC LIMIT 3",
    RELEASED_NUMBERS: "SELECT did_number, deleted_at, is_fax_enabled FROM did_numbers WHERE deleted_at IS NOT NULL AND deleted_at <= :undo",
    STOCK_NUMBERS: "SELECT did_number FROM did_inventory WHERE did_number IN (:numbers)",
    /* helpers/didInventory: the claim a purchase makes, and the row it reads back */
    CLAIM: "UPDATE did_inventory SET status = 'sold', company_uuid = :company, sold_at = NOW(), held_until = NULL, held_by = NULL WHERE did_number = :number AND status IN ('free', 'held')",
    CLAIMED_ROW: "SELECT uuid, did_number, country_iso, region_name, did_type, area_code, area_name, setup_cost, monthly_cost, didww_did_id, status, company_uuid FROM did_inventory WHERE did_number = :number LIMIT 1",
};
const blank = (value) => value === null || value === undefined;
const ms = (value) => (blank(value) ? null : new Date(value).getTime());
/* A stock row is kept under its number as the table stores it: bare digits,
   or - a row entered by hand - with a "+" before them. `keyOf` finds the one
   a statement that names both forms means. */
const keyOf = (asked) => [asked.number, asked.plus].find((key) => !blank(key) && Object.prototype.hasOwnProperty.call(world.inventory, key));
const rowAt = (key) => {
    const held = blank(key) ? null : world.inventory[key];
    return typeof held === "string" ? { status: held, company_uuid: null } : held || null;
};
const shelfRow = (number) => rowAt(number);
const setShelf = (number, row, options) => {
    const was = world.inventory[number];
    world.inventory[number] = row;
    if (options && options.transaction && options.transaction.undo) options.transaction.undo.push(() => { world.inventory[number] = was; });
};
const rowsOf = (table, asked) => table.filter((row) => row.did_number === asked.number || row.did_number === asked.plus);
{
    const db = require(at("config/database.js")).sequelize;
    const before = db.query;
    db.query = async (sql, options = {}) => {
        const flat = String(sql).replace(/\s+/g, " ").trim();
        const asked = options.replacements || {};
        const noted = (kind, number, changed, extra = {}) => world.stockWrites.push(Object.assign({ kind, number, changed, inTransaction: Boolean(options.transaction) }, extra));
        if ([SQL.START_AGEING, SQL.RELIST, SQL.NOTE_NOT_HELD].includes(flat)) assert.equal(asked.plus, `+${asked.number}`, "both stored forms of the number are named");
        if (flat === SQL.SHELF_READ) {
            /* asked once for each stored form: the row is found under the form it is stored in, and under no other */
            world.shelfReads.push(asked.number);
            if (world.shelfReadFails) throw world.shelfReadFails;
            const row = rowAt(asked.number);
            const answer = row ? [Object.assign({}, row)] : [];
            /* (a test may have something happen between this look at the stock row and what is written next) */
            if (answer.length && world.afterShelfRead) { const next = world.afterShelfRead; world.afterShelfRead = null; await next(asked); }
            return answer;
        }
        if (flat === SQL.START_AGEING) {
            if (world.inventoryWriteFails) throw world.inventoryWriteFails;
            const key = keyOf(asked);
            const row = rowAt(key);
            const hit = Boolean(row && ((row.status === "sold" && !blank(row.company_uuid) && row.company_uuid === asked.company) || row.status === "released" || row.status === "failed"));
            if (hit) setShelf(key, Object.assign({}, row, { status: "released", status_note: asked.note }), options);
            noted("ageing", asked.number, hit ? 1 : 0, { note: asked.note });
            return [undefined, hit ? 1 : 0];
        }
        if (flat === SQL.RELEASED_ROWS) {
            if (world.stockListFails) throw world.stockListFails;
            return Object.keys(world.inventory).sort().map((number) => [number, rowAt(number)]).filter(([, row]) => row && row.status === "released")
                .map(([number, row]) => ({ did_number: number, status_note: blank(row.status_note) ? null : row.status_note, didww_did_id: blank(row.didww_did_id) ? null : row.didww_did_id }));
        }
        if (flat === SQL.NUMBER_ROWS) {
            if (world.numberRowsFail && world.numberRowsFail.number === asked.number) throw world.numberRowsFail.error;
            return rowsOf(world.numbers, asked).map((row) => ({ deleted_at: blank(row.deleted_at) ? null : row.deleted_at }));
        }
        if (flat === SQL.ARCHIVED_ROWS) return rowsOf(world.archived, asked).map((row) => ({ deleted_at: blank(row.deleted_at) ? null : row.deleted_at }));
        if (flat === SQL.RELIST) {
            if (world.relistWriteFails) throw world.relistWriteFails;
            assert.ok(asked.undo instanceof Date && asked.aged instanceof Date, "the two moments are handed in, not worked out by the database");
            /* (a test may have something happen between the look at a number and the statement that puts it back) */
            if (world.beforeRelist) { const next = world.beforeRelist; world.beforeRelist = null; await next(asked); }
            const key = keyOf(asked);
            const row = rowAt(key);
            const numbers = rowsOf(world.numbers, asked);
            const archived = rowsOf(world.archived, asked);
            const undo = asked.undo.getTime();
            const aged = asked.aged.getTime();
            const hit = Boolean(row && row.status === "released")
                && !numbers.some((one) => blank(one.deleted_at) || ms(one.deleted_at) > undo || ms(one.deleted_at) > aged)
                && !archived.some((one) => blank(one.deleted_at) || ms(one.deleted_at) > aged)
                && (numbers.some((one) => !blank(one.deleted_at) && ms(one.deleted_at) <= aged) || archived.some((one) => !blank(one.deleted_at) && ms(one.deleted_at) <= aged));
            if (hit) setShelf(key, Object.assign({}, row, { status: "free", company_uuid: null, status_note: asked.note }), options);
            noted("relist", asked.number, hit ? 1 : 0, { note: asked.note });
            return [undefined, hit ? 1 : 0];
        }
        if (flat === SQL.NOTE_NOT_HELD) {
            if (world.relistWriteFails) throw world.relistWriteFails;
            const key = keyOf(asked);
            const row = rowAt(key);
            const hit = Boolean(row && row.status === "released");
            if (hit) setShelf(key, Object.assign({}, row, { status_note: asked.note }), options);
            noted("not-held", asked.number, hit ? 1 : 0, { note: asked.note });
            return [undefined, hit ? 1 : 0];
        }
        if (flat === SQL.KNOWN_HELD) {
            return Object.keys(world.inventory).map((number) => [number, rowAt(number)]).filter(([, row]) => row && ["sold", "free", "held"].includes(row.status) && !blank(row.didww_did_id))
                .slice(0, 3).map(([number, row]) => ({ did_number: number, didww_did_id: row.didww_did_id }));
        }
        if (flat === SQL.RELEASED_NUMBERS) {
            if (world.releasedNumbersFail) throw world.releasedNumbersFail;
            assert.ok(asked.undo instanceof Date);
            return world.numbers.filter((row) => !blank(row.deleted_at) && ms(row.deleted_at) <= asked.undo.getTime())
                .map((row) => ({ did_number: row.did_number, deleted_at: row.deleted_at, is_fax_enabled: row.is_fax_enabled ? 1 : 0 }));
        }
        if (flat === SQL.STOCK_NUMBERS) return asked.numbers.filter((number) => rowAt(number)).map((number) => ({ did_number: number }));
        if (flat === SQL.CLAIM) {
            const row = shelfRow(asked.number);
            const hit = Boolean(row && ["free", "held"].includes(row.status));
            if (hit) setShelf(asked.number, Object.assign({}, row, { status: "sold", company_uuid: asked.company }), options);
            noted("claim", asked.number, hit ? 1 : 0);
            return [undefined, hit ? 1 : 0];
        }
        if (flat === SQL.CLAIMED_ROW) {
            const row = shelfRow(asked.number);
            return row ? [Object.assign({ uuid: `stock-${asked.number}`, did_number: asked.number }, row)] : [];
        }
        /* everything else is the third round's world's: the stock row of one number, read and taken */
        return before(sql, options);
    };
}

/* --- the nightly job, as app.js schedules it ----------------------------------------------- */
/* TypeScript's own helper for a generator run as a promise, as app.js has it. */
const awaiter = (thisArg, args, P, generator) => new Promise((resolve, reject) => {
    const run = generator.apply(thisArg, args || []);
    const step = (method, value) => {
        let result;
        try { result = run[method](value); } catch (error) { reject(error); return; }
        if (result.done) resolve(result.value);
        else Promise.resolve(result.value).then((next) => step("next", next), (error) => step("throw", error));
    };
    step("next");
});
/** The 02:30 UTC job of the tree's own app.js, run with this CronController:
 *  `{ when, text, run }`. Everything the schedule names is handed in; the one
 *  thing it loads by itself (the people purge) is a stand-in that counts. */
const nightlyJob = (CronController) => {
    const app = fs.readFileSync(at("app.js"), "utf8");
    const from = app.indexOf('node_cron_1.default.schedule("30 2 * * *"');
    const end = "}), cronOptions);";
    const to = app.indexOf(end, from);
    assert.ok(from > 0 && to > from, "app.js schedules a job at 02:30 UTC");
    const text = app.slice(from, to + end.length);
    let job = null;
    const load = (name) => {
        if (name !== "./services/DeletedUserService") throw new Error(`the nightly job loaded ${name}`);
        return { default: { purgeEverywhere: async () => { world.purged += 1; } } };
    };
    // eslint-disable-next-line no-new-func
    new Function("node_cron_1", "CronController_1", "__awaiter", "__importStar", "require", "cronOptions", text)(
        { default: { schedule: (when, work) => { job = { when, run: work }; } } }, { default: CronController }, awaiter, (loaded) => loaded, load, {});
    assert.ok(job && job.when === "30 2 * * *");
    return Object.assign(job, { text });
};

/* --- reset ------------------------------------------------------------------------------------ */
const reset = () => {
    W.reset();
    world.archived = []; world.oldRelease = [];
    world.stockWrites = []; world.stockListFails = null; world.relistWriteFails = null; world.numberRowsFail = null; world.releasedNumbersFail = null; world.beforeRelist = null;
    world.shelfReadFails = null; world.afterShelfRead = null; world.shelfReads = [];
    world.purged = 0;
};
reset();

module.exports = Object.assign({}, W, { reset, nightlyJob, SQL });
