/* The statements the back-office API reads with, asked of THIS SERVER'S OWN
 * DATABASE - so that a column that is not there, or two tables that cannot be
 * compared, is found before the patch is applied and not by an administrator
 * looking at an empty screen.
 *
 *   cd <default-api> && node test/live-statements.cjs <a patched dist directory>
 *
 * IT ONLY READS, and it reads little: every statement is one of
 * helpers/backOffice's SELECTs, checked here to be a SELECT before it is sent,
 * with a page of at most five rows. It prints the name of each statement, how
 * many rows came back and whether they have the shape the answer is made
 * from - never a row, a number, a name or an id.
 *
 * It loads two files of the tree it is given: helpers/backOffice.js (which has
 * no database in it) and config/database.js, which reads the connection from
 * the .env of the directory it is run in. It loads NO model: two of
 * default-api's model files create their table when they are loaded.
 */
const path = require("node:path");

const dist = path.resolve(process.argv[2] || "");
const B = require(path.join(dist, "helpers", "backOffice.js"));
const { sequelize } = require(path.join(dist, "config", "database.js"));

let pass = 0;
let fail = 0;
const ok = (name, detail) => { pass += 1; console.log(`ok ${pass + fail} - ${name}${detail ? ` (${detail})` : ""}`); };
const bad = (name, why) => { fail += 1; console.log(`not ok ${pass + fail} - ${name}\n    ${String(why).replace(/\s+/g, " ").slice(0, 300)}`); };
const read = async (statement) => {
    if (!/^SELECT /.test(statement.sql) || /;|\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE|GRANT|CALL|LOCK|OUTFILE|DUMPFILE)\b|\bREPLACE\s+INTO\b/i.test(statement.sql)) throw new Error("not a plain SELECT - it was not sent");
    return sequelize.query(statement.sql, { replacements: statement.replacements, type: "SELECT", logging: false });
};
const check = async (name, statement, shape) => {
    try {
        const rows = await read(statement);
        const wrong = shape ? shape(rows) : null;
        if (wrong) bad(name, wrong); else ok(name, `${rows.length} row${rows.length === 1 ? "" : "s"}`);
        return rows;
    }
    catch (error) {
        bad(name, (error && error.message) || error);
        return [];
    }
};
const has = (rows, columns) => (rows.length && columns.some((column) => !(column in rows[0])) ? `a row has no ${columns.filter((column) => !(column in rows[0])).join(", ")}` : null);
const noTable = (error) => String((error && ((error.original && error.original.code) || (error.parent && error.parent.code))) || "") === "ER_NO_SUCH_TABLE";

(async () => {
    try {
        await sequelize.authenticate({ logging: false });
    }
    catch (error) {
        console.log(`# the database could not be reached: ${String((error && error.message) || error).replace(/\s+/g, " ").slice(0, 160)}`);
        console.log("# tests 0\n# pass 0\n# fail 0\n# unreachable 1");
        process.exit(3);
    }
    const NOBODY = "00000000-0000-4000-8000-000000000000";
    /* 1: the plan list */
    const plans = (await read({ sql: "SELECT uuid FROM plans WHERE deleted_at IS NULL LIMIT 200", replacements: {} })).map((row) => row.uuid);
    const counts = await check("the companies on each plan, in one grouped statement", B.planCountsStatement(plans.length ? plans : [NOBODY]),
        (rows) => has(rows, ["plan_uuid", "companies_count", "companies_active_count"]) || (B.adminPlanRows(plans.map((uuid) => ({ uuid, addons: [] })), { counts: rows, overrides: [] }).some((row) => row.companies_count === null) ? "a count could not be read as a figure" : null));
    await check("the same again: it is not narrowed to an organisation", B.planCountsStatement(plans.length ? plans : [NOBODY], NOBODY), (rows) => (rows.length !== counts.length ? "an organisation handed in changed the count" : null));
    await check("each plan's add-on settings, in one statement", B.planOverridesStatement(plans.length ? plans : [NOBODY]), (rows) => has(rows, ["plan_uuid", "addon_key", "state", "override_price"]));
    /* 3: a company's history - the table is made the first time an administrator acts on a company */
    for (const [name, statement] of [["a company's last actions", B.historyStatement(NOBODY)], ["a company's last status action", B.lastStatusStatement(NOBODY)]]) {
        try { const rows = await read(statement); ok(name, `${rows.length} rows`); }
        catch (error) { if (noTable(error)) ok(name, "no actions table yet - that is an empty history"); else bad(name, error.message); }
    }
    /* 4: the fax lines */
    const FIELDS = 19;
    const lineShape = (state) => (rows) => has(rows, ["uuid", "did_number", "company_uuid", "company_name", "company_plan_uuid", "user_uuid", "first_name", "last_name", "state", "added_at", "released_at", "carrier_id"])
        || (rows.length > 5 ? "more rows than the page asked for" : null)
        || (rows.some((row) => !B.FAX_LINE_STATES.includes(row.state) || (state && row.state !== state)) ? "a row in a state that was not asked for" : null)
        || (rows.some((row) => Object.keys(B.faxLineRow(row, {})).length !== FIELDS || B.faxLineRow(row, {}).added_on === null) ? "a row the answer could not be made from" : null);
    let first = null;
    let total = null;
    for (const body of [{}, { state: "live" }, { state: "released" }, { state: "gone" }, { search: "a" }, { search: "+1 (212) 555" }, { company_uuid: NOBODY }, { page: 2 }, { page: B.FAX_LINES_MAX_PAGE, limit: B.FAX_LINES_MAX_LIMIT }]) {
        /* (the last is the furthest page there is, at the most a page holds: the largest offset the database is ever handed) */
        const statements = B.faxLinesStatements(B.faxLinesAsk(Object.assign({ limit: 5 }, body)));
        const rows = await check(`the fax lines ${JSON.stringify(body)}`, statements.list, body.limit ? (answer) => (answer.length ? "a page that far has rows" : null) : lineShape(body.state));
        const counted = await check("  and how many there are", statements.count, (answer) => (answer.length !== 1 || !Number.isInteger(Number(answer[0].total)) || Number(answer[0].total) < rows.length ? "the count is not a figure, or is less than the page" : null));
        if (!Object.keys(body).length) { first = rows[0] || null; total = counted[0] ? Number(counted[0].total) : null; }
    }
    let byState = 0;
    for (const state of B.FAX_LINE_STATES) byState += Number(((await read(B.faxLinesStatements(B.faxLinesAsk({ state })).count))[0] || {}).total || 0);
    if (total !== null && byState === total) ok("live, released and gone lines add up to all the lines"); else bad("live, released and gone lines add up to all the lines", `${byState} against ${total}`);
    await check("the fax lines of one organisation", B.faxLinesStatements(B.faxLinesAsk({ limit: 5 }), NOBODY).list, (rows) => (rows.length ? "an organisation that is not there has lines" : null));
    /* 5: one line by its id */
    await check("one fax line by its id", B.faxLineStatement(first ? first.uuid : NOBODY), (rows) => has(rows, ["did_number", "company_uuid"]) || (first && rows.length !== 1 ? "the line the list returned was not found by its id" : null));
    await check("one fax line by its id, in another organisation", B.faxLineStatement(first ? first.uuid : NOBODY, NOBODY), (rows) => (rows.length ? "found outside its organisation" : null));
    /* 6: the stock list */
    const shelf = (await read({ sql: "SELECT uuid FROM did_inventory LIMIT 3", replacements: {} }).catch(() => [])).map((row) => row.uuid);
    await check("which stock rows are fax lines, in one statement", B.stockFaxStatement([first ? first.uuid : NOBODY, NOBODY, ...shelf]), (rows) => has(rows, ["uuid"]) || (rows.length !== (first ? 1 : 0) ? "the fax line among them was not picked out, or something else was" : null));
    console.log(`# tests ${pass + fail}\n# pass ${pass}\n# fail ${fail}`);
    await sequelize.close();
    process.exit(fail ? 1 : 0);
})().catch((error) => { console.log(`not ok - ${String((error && error.message) || error).replace(/\s+/g, " ").slice(0, 300)}\n# tests ${pass + fail + 1}\n# pass ${pass}\n# fail ${fail + 1}`); process.exit(1); });
