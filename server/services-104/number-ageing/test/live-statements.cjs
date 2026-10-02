/* The statements number ageing reads with - and the conditions of the one it
 * writes with - asked of THIS SERVER'S OWN DATABASE, so that a column that is
 * not there, or a date the database and the code read differently, is found
 * before the patch is applied and not by the nightly job.
 *
 *   cd <default-api> && node test/live-statements.cjs <a patched dist directory>
 *
 * IT ONLY READS. Every statement is checked to be a plain SELECT before it is
 * sent. The statement that puts a number back on sale is an UPDATE and is NOT
 * sent: its WHERE - the whole of it, word for word - is asked as
 * `SELECT COUNT(*) ... WHERE <the same conditions>`, for each stock row that
 * says released, at three moments: now, one second before that number has
 * aged, and the second it has. The answers must be the ones the code's own
 * arithmetic gives for those moments, so the two agree on what "45 days after
 * the release" is - on this database's rows, in this database's time.
 *
 * It prints the name of each check, how many rows came back, and the first
 * moment at which any released stock number has aged - never a number, a
 * note or an id. It asks no carrier anything.
 *
 * It loads three files of the tree it is given: helpers/numberAgeing.js and
 * helpers/numberAgeingStore.js (neither opens anything when loaded) and
 * config/database.js, which reads the connection from the .env of the
 * directory it is run in. It loads NO model: two of default-api's model files
 * create their table when they are loaded.
 */
const path = require("node:path");

const dist = path.resolve(process.argv[2] || "");
const rules = require(path.join(dist, "helpers", "numberAgeing.js"));
const store = require(path.join(dist, "helpers", "numberAgeingStore.js"));
const { sequelize } = require(path.join(dist, "config", "database.js"));

let pass = 0;
let fail = 0;
const ok = (name, detail) => { pass += 1; console.log(`ok ${pass + fail} - ${name}${detail ? ` (${detail})` : ""}`); };
const bad = (name, why) => { fail += 1; console.log(`not ok ${pass + fail} - ${name}\n    ${String(why).replace(/\s+/g, " ").slice(0, 300)}`); };
const read = async (sql, replacements = {}) => {
    if (!/^SELECT /.test(sql) || /;|\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE|GRANT|CALL|LOCK|OUTFILE|DUMPFILE)\b|\bREPLACE\s+INTO\b|\bFOR\s+UPDATE\b/i.test(sql)) throw new Error("not a plain SELECT - it was not sent");
    return sequelize.query(sql, { replacements, type: "SELECT", logging: false });
};
const check = async (name, sql, replacements, shape) => {
    try {
        const rows = await read(sql, replacements);
        const wrong = shape ? shape(rows) : null;
        if (wrong) bad(name, wrong); else ok(name, `${rows.length} row${rows.length === 1 ? "" : "s"}`);
        return rows;
    }
    catch (error) {
        bad(name, (error && error.message) || error);
        return null;
    }
};
const has = (rows, columns) => (rows.length && columns.some((column) => !(column in rows[0])) ? `a row has no ${columns.filter((column) => !(column in rows[0])).join(", ")}` : null);
const datesRead = (rows) => (rows.some((row) => row.deleted_at !== null && !Number.isFinite(rules.timeOf(row.deleted_at))) ? "a release date came back in a form the code cannot read" : null);

(async () => {
    try {
        await sequelize.authenticate({ logging: false });
    }
    catch (error) {
        console.log(`# the database could not be reached: ${String((error && error.message) || error).replace(/\s+/g, " ").slice(0, 160)}`);
        console.log("# tests 0\n# pass 0\n# fail 0\n# unreachable 1");
        process.exit(3);
    }
    const NOBODY = "10000000000";
    const now = new Date();

    /* the stock's status column can hold the two words this patch writes */
    const column = await check("the stock's status column", "SELECT COLUMN_TYPE AS type FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'did_inventory' AND COLUMN_NAME = 'status'", {},
        (rows) => (rows.length !== 1 ? "the column was not found" : ["free", "released"].some((word) => /^enum\(/i.test(rows[0].type) && !rows[0].type.includes(`'${word}'`)) ? "it cannot hold free and released" : null));
    /* every column the two UPDATEs set, or name, is there */
    await check("the stock's columns the statements write", "SELECT status, company_uuid, sold_at, held_until, held_by, status_note, updated_at, did_number FROM did_inventory LIMIT 1", {},
        (rows) => has(rows, ["status", "company_uuid", "sold_at", "held_until", "held_by", "status_note", "updated_at", "did_number"]));
    void column;

    /* what the nightly step reads */
    const released = (await check("the stock rows that say released", store.RELEASED_ROWS, {}, (rows) => has(rows, ["did_number", "status_note", "didww_did_id"]))) || [];
    await check("one number's stock row", store.SHELF_READ, { number: released.length ? rules.digitsOf(released[0].did_number) : NOBODY }, (rows) => has(rows, ["status", "company_uuid", "status_note"]));
    const waiting = (await check("the released number rows past their 30 days", store.RELEASED_NUMBERS, { undo: rules.cutoffs(now, 0).undo }, (rows) => has(rows, ["did_number", "deleted_at", "is_fax_enabled"]) || datesRead(rows))) || [];
    const numbers = [...new Set(waiting.map((row) => rules.digitsOf(row.did_number)).filter(Boolean))];
    await check("which of them are stock numbers, in either stored form", store.STOCK_NUMBERS, { numbers: numbers.length ? numbers.flatMap((number) => [number, `+${number}`]) : [NOBODY] }, (rows) => has(rows, ["did_number"]));
    await check("the stock numbers known to be held, asked about on a night the carrier's answer is in doubt", store.KNOWN_HELD, {}, (rows) => has(rows, ["did_number", "didww_did_id"]) || (rows.length > 3 ? "more than three" : null));
    /* what the archive requires of a number row is there to be read */
    await check("the number table's columns the archive requires", "SELECT company_uuid, created_by, did_number, did_country, monthly_cost, deleted_at FROM did_numbers LIMIT 1", {},
        (rows) => has(rows, rules.ARCHIVE_REQUIRES));

    /* THE CONDITIONS OF THE STATEMENT THAT PUTS A NUMBER BACK ON SALE, asked as a count. */
    const at = store.RELIST.indexOf(" WHERE did_number IN (:number, :plus) AND status = 'released' AND NOT EXISTS (SELECT 1 FROM did_numbers ");
    if (!/^UPDATE did_inventory SET status = 'free', /.test(store.RELIST) || at < 0) {
        bad("the statement that puts a number back on sale", "it is not the statement this check was written for");
    }
    else {
        const due = `SELECT COUNT(*) AS due FROM did_inventory${store.RELIST.slice(at)}`;
        const count = async (number, moment, days) => {
            const { undo, aged } = rules.cutoffs(moment, days);
            const rows = await read(due, { number, plus: `+${number}`, undo, aged });
            return Number(rows[0].due);
        };
        try {
            ok("the conditions of the put-back are a statement this database runs", `${await count(NOBODY, now, rules.DEFAULT_AGEING_DAYS)} due for a number that is not there`);
        }
        catch (error) { bad("the conditions of the put-back are a statement this database runs", (error && error.message) || error); }
        let agree = 0;
        let earliest = null;
        const disagreed = [];
        for (const row of released) {
            const number = rules.digitsOf(row.did_number);
            if (!number) continue;
            const { days } = rules.ageingDays(process.env.NUMBER_AGEING_DAYS, number);
            if (days === null) { disagreed.push("NUMBER_AGEING_DAYS is set and cannot be read: no age can be worked out"); continue; }
            try {
                const held = await read(store.NUMBER_ROWS, { number, plus: `+${number}` });
                const archived = await read(store.ARCHIVED_ROWS, { number, plus: `+${number}` });
                if (datesRead(held) || datesRead(archived)) { disagreed.push("a release date that cannot be read"); continue; }
                const state = (moment) => rules.releaseState({ numbers: held, archived, now: moment, days }).state;
                /* now: the statement finds the row due exactly when the code does */
                if ((state(now) === "due") !== ((await count(number, now, days)) === 1)) { disagreed.push("now"); continue; }
                /* the moment it will have aged, and the second before: worked out by the code, asked of the statement */
                const dates = held.concat(archived).map((one) => rules.timeOf(one.deleted_at)).filter(Number.isFinite);
                if (state(now) === "undated" || state(now) === "in-use" || !dates.length) { agree += 1; continue; }
                const aged = new Date(Math.max(...dates) + days * 24 * 60 * 60 * 1000);
                earliest = earliest === null || aged < earliest ? aged : earliest;
                const before = new Date(aged.getTime() - 1000);
                if (state(before) === "due" || state(aged) !== "due") { disagreed.push("the code's own arithmetic"); continue; }
                if ((await count(number, before, days)) !== 0) { disagreed.push("one second before it has aged the statement already finds it due"); continue; }
                if ((await count(number, aged, days)) !== 1) { disagreed.push("the second it has aged the statement does not find it due"); continue; }
                agree += 1;
            }
            catch (error) { disagreed.push(String((error && error.message) || error)); }
        }
        const named = "the statement and the code agree on when each released stock number has aged";
        if (disagreed.length) bad(named, `${disagreed.length} of ${released.length} disagree: ${[...new Set(disagreed)].join("; ")}`);
        else ok(named, `${agree} of ${released.length} rows${earliest ? `; the first has aged at ${earliest.toISOString().replace("T", " ").slice(0, 19)} UTC` : ""}`);
    }
    console.log(`# tests ${pass + fail}\n# pass ${pass}\n# fail ${fail}`);
    await sequelize.close();
    process.exit(fail ? 1 : 0);
})().catch((error) => { console.log(`not ok - ${String((error && error.message) || error).replace(/\s+/g, " ").slice(0, 300)}\n# tests ${pass + fail + 1}\n# pass ${pass}\n# fail ${fail + 1}`); process.exit(1); });
