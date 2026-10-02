/* The number model's own hooks - on the patched default-api file, loaded from a
 * dist/ tree:
 *
 *   NUMBERS_ROUND3_DIST=/path/to/dist node --test test/patched-model.test.cjs
 *
 * models/DIDNumber is the REAL one, and so is the library it is made with: a
 * number row is created through the model exactly as the purchase paths
 * create one, and every statement that would go to the database is caught
 * instead (there is no database behind it, and no connection is opened). The
 * other suites use a stand-in for this model that runs the same function at
 * the same moment; this one holds the real file to it.
 *
 * What is being held: BEFORE a number row is written - one row, or several at
 * once - the number's row in the platform's own stock is taken for the row's
 * company and read back, in the same transaction; and a number the stock says
 * is another company's is not written at all. Every number below is made up.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");

const DIST = process.env.NUMBERS_ROUND3_DIST;
assert.ok(DIST, "set NUMBERS_ROUND3_DIST to a patched dist directory");
const at = (rel) => path.join(DIST, rel);
const { Sequelize } = require(require.resolve("sequelize", { paths: [DIST] }));

const COMPANY = "c0000000-0000-4000-8000-000000000001";
const OTHER_COMPANY = "c0000000-0000-4000-8000-000000000002";

/* --- the database: every statement, caught ------------------------------------------- */
const db = new Sequelize("nowhere", "nobody", "nothing", { dialect: "mysql", logging: false, define: { freezeTableName: true, timestamps: true } });
const statements = [];
let stock = {};
const kind = (text) => (/^UPDATE did_inventory/.test(text) ? "stock:take" : /FROM did_inventory/.test(text) ? "stock:read" : /^INSERT INTO `did_numbers`/.test(text) ? "number:insert" : /information_schema/.test(text) ? "schema" : "other");
db.query = async (sql, options = {}) => {
    const text = (typeof sql === "string" ? sql : sql.query).replace(/\s+/g, " ").trim();
    const asked = options.replacements || {};
    statements.push({ kind: kind(text), number: asked.number, transaction: options.transaction || null });
    if (kind(text) === "schema") return [[{ n: 1 }]];
    if (kind(text) === "stock:take") {
        assert.equal(text, "UPDATE did_inventory SET status = 'sold', company_uuid = :company, sold_at = COALESCE(sold_at, NOW()), held_until = NULL, held_by = NULL WHERE did_number = :number AND status IN ('free', 'held')");
        const row = stock[asked.number];
        const hit = Boolean(row && ["free", "held"].includes(row.status));
        if (hit) stock[asked.number] = { status: "sold", company_uuid: asked.company };
        return [undefined, hit ? 1 : 0];
    }
    if (kind(text) === "stock:read") {
        assert.equal(text, "SELECT status, company_uuid FROM did_inventory WHERE did_number = :number FOR UPDATE");
        return stock[asked.number] ? [Object.assign({}, stock[asked.number])] : [];
    }
    if (kind(text) === "number:insert") return [options.instance || 1, 1];
    throw new Error(`a statement this test does not know: ${text.slice(0, 120)}`);
};
{
    const filename = require.resolve(at("config/database.js"));
    const mod = new Module(filename);
    mod.filename = filename; mod.loaded = true; mod.exports = { sequelize: db };
    require.cache[filename] = mod;
}
const DIDNumber = require(at("models/DIDNumber.js")).default;
const start = (rows) => { statements.length = 0; stock = Object.assign({}, rows); };
const row = (number, company = COMPANY) => ({ company_uuid: company, did_number: `+${number}`, did_name: "Main", did_type: "L", did_country: "US", type: "P", created_by: "u0000000-0000-4000-8000-00000000000a" });
const kinds = () => statements.filter((one) => one.kind !== "schema").map((one) => one.kind);
/* What a purchase path hands the model. (The library copies plain objects it is given, and passes a transaction on as it is.) */
class Transaction { constructor(madeBy) { this.madeBy = madeBy; } }

test("the two hooks are on the real model, by name, beside the ones that were there", () => {
    const named = (hook) => (DIDNumber.options.hooks[hook] || []).map((one) => (typeof one === "function" ? "(unnamed)" : one.name));
    assert.equal(named("beforeCreate").filter((name) => name === "stockRowIsTheirs").length, 1, "once");
    assert.equal(named("beforeBulkCreate").filter((name) => name === "stockRowsAreTheirs").length, 1, "once");
    assert.equal(named("beforeBulkCreate").includes("(unnamed)"), true, "the owner columns' hook is still there");
    assert.equal((DIDNumber.options.hooks.beforeSave || []).length, 1, "the hook that keeps the owner columns is as it was");
});

test("one row: the stock row is taken and read back BEFORE the number row is inserted - a number that was on sale is sold to the row's company", async () => {
    start({ "12125550141": { status: "free", company_uuid: null } });
    await DIDNumber.create(row("12125550141"));
    assert.deepEqual(kinds(), ["stock:take", "stock:read", "number:insert"]);
    assert.deepEqual(stock["12125550141"], { status: "sold", company_uuid: COMPANY });
});

test("one row, inside a transaction: the stock statements are made in that very transaction", async () => {
    start({ "12125550141": { status: "held", company_uuid: null } });
    const transaction = new Transaction("the purchase path");
    await DIDNumber.create(row("12125550141"), { transaction });
    const made = statements.filter((one) => one.kind !== "schema");
    assert.deepEqual(made.map((one) => one.kind), ["stock:take", "stock:read", "number:insert"]);
    assert.equal(made.every((one) => one.transaction === transaction), true);
});

test("NEGATIVE CONTROL: a number the stock says is another company's is not inserted", async () => {
    start({ "12125550141": { status: "sold", company_uuid: OTHER_COMPANY } });
    await assert.rejects(() => DIDNumber.create(row("12125550141")), /That number has just been taken\. Please choose another\./);
    assert.deepEqual(kinds(), ["stock:take", "stock:read"], "no number row was written");
    assert.deepEqual(stock["12125550141"], { status: "sold", company_uuid: OTHER_COMPANY });
});

test("a number that was never in the stock, and one the company already has there, are inserted as before", async () => {
    start({ "12125550140": { status: "sold", company_uuid: COMPANY } });
    await DIDNumber.create(row("12125550199"));
    await DIDNumber.create(row("12125550140"));
    assert.deepEqual(kinds(), ["stock:take", "stock:read", "number:insert", "stock:take", "stock:read", "number:insert"]);
    assert.deepEqual(stock, { "12125550140": { status: "sold", company_uuid: COMPANY } });
});

test("several rows at once (the sign-up's purchase): every one of them goes through it, before any is inserted", async () => {
    start({ "12125550141": { status: "free", company_uuid: null }, "12125550142": { status: "held", company_uuid: null } });
    const transaction = new Transaction("the sign-up's purchase");
    await DIDNumber.bulkCreate([row("12125550141"), row("12125550142"), row("12125550199")], { transaction });
    const made = statements.filter((one) => one.kind !== "schema");
    assert.deepEqual(made.map((one) => `${one.kind}${one.number ? ` ${one.number}` : ""}`), [
        "stock:take 12125550141", "stock:read 12125550141", "stock:take 12125550142", "stock:read 12125550142", "stock:take 12125550199", "stock:read 12125550199", "number:insert",
    ]);
    assert.equal(made.every((one) => one.transaction === transaction), true);
    assert.deepEqual(stock, { "12125550141": { status: "sold", company_uuid: COMPANY }, "12125550142": { status: "sold", company_uuid: COMPANY } });
});

test("NEGATIVE CONTROL: several rows at once, one of them another company's - none is inserted", async () => {
    start({ "12125550141": { status: "free", company_uuid: null }, "12125550142": { status: "sold", company_uuid: OTHER_COMPANY } });
    await assert.rejects(() => DIDNumber.bulkCreate([row("12125550141"), row("12125550142")]), /That number has just been taken/);
    assert.equal(kinds().includes("number:insert"), false);
});

test("a deadlock while the stock row is taken inside a transaction is thrown on by the real model: no number row is inserted", async () => {
    start({ "12125550141": { status: "free", company_uuid: null } });
    const { query } = db;
    db.query = async (sql, options = {}) => {
        const text = (typeof sql === "string" ? sql : sql.query).replace(/\s+/g, " ").trim();
        if (/^UPDATE did_inventory/.test(text)) throw Object.assign(new Error("Deadlock found when trying to get lock; try restarting transaction"), { parent: { errno: 1213, code: "ER_LOCK_DEADLOCK" } });
        return query(sql, options);
    };
    try {
        await assert.rejects(() => DIDNumber.create(row("12125550141"), { transaction: new Transaction("the purchase path") }), /Deadlock found/);
        assert.equal(kinds().includes("number:insert"), false, "NEGATIVE CONTROL: nothing was inserted after the transaction was undone");
        /* with no transaction it is said in the log and the row is written, as any stock error is */
        statements.length = 0;
        const { error } = console; console.error = () => {};
        try { await DIDNumber.create(row("12125550141")); } finally { console.error = error; }
        assert.deepEqual(kinds(), ["number:insert"]);
    } finally { db.query = query; }
});
