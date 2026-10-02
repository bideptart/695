/* What the two command-line scripts decide - set-fax-licence-config.sh and
 * backfill-fax-licences.sh - with stand-in rows instead of a database.
 *
 *   node --test server/services-104/fax-licence/test/scripts.test.cjs
 */
const test = require("node:test");
const assert = require("node:assert/strict");

const S = require("../licenceScripts.js");

const faxRow = (extra = {}) => Object.assign({
    uuid: "addon-fax", addon_key: "fax", name: "Internet fax", price: "0.0000", setup_fee: "0.00", per: "number", max_qty: 0,
    purchasable: 0, reason: "Price not set yet.", entitlement_key: "messages.action.send_fax", grants: null, status: "A",
}, extra);

/* =============================================================================
 * set-fax-licence-config.sh
 * ========================================================================== */

test("config: with no flags there is nothing to write - the script only reports", () => {
    assert.deepEqual(S.parseConfigFlags([]), { ok: true, apply: false, changes: {} });
    assert.deepEqual(S.configUpdate(faxRow(), {}), { set: {}, lines: [], changed: false });
});

test("config: only the settings named are written - nothing else is touched, and nothing is defaulted", () => {
    const parsed = S.parseConfigFlags(["--price", "12.50"]);
    assert.deepEqual(parsed, { ok: true, apply: false, changes: { price: 12.5 } });
    const update = S.configUpdate(faxRow(), parsed.changes);
    assert.deepEqual(update.set, { price: 12.5 }, "one column, and no other");
    assert.deepEqual(update.lines, ["price per line per month: 0 -> 12.5"]);
    assert.equal(update.changed, true);
});

test("config: every flag, read and written exactly as given", () => {
    const parsed = S.parseConfigFlags(["--price", "10", "--setup-fee", "4.99", "--included-pages", "500", "--max-pages-per-fax", "100", "--max-lines", "10", "--on-sale", "yes", "--apply"]);
    assert.deepEqual(parsed, { ok: true, apply: true, changes: { price: 10, setupFee: 4.99, includedPages: 500, maxPagesPerFax: 100, maxLines: 10, onSale: true } });
    const update = S.configUpdate(faxRow(), parsed.changes);
    assert.deepEqual(update.set, { price: 10, setup_fee: 4.99, max_qty: 10, grants: { fax_included_pages: 500, fax_max_pages_per_fax: 100 }, purchasable: 1, status: "A" });
    assert.deepEqual(update.lines, [
        "price per line per month: 0 -> 10",
        "one-off fee per licence: 0 -> 4.99",
        "most licences a company may hold: no limit -> 10",
        "pages included per line per month: not set -> 500",
        "most pages in one fax: not set -> 100",
        "on sale: no -> yes",
    ]);
});

test("config: a value that is not one is refused, and so is a flag with no value, a flag twice, or anything unknown", () => {
    const refused = (argv, pattern) => { const out = S.parseConfigFlags(argv); assert.equal(out.ok, false, argv.join(" ")); assert.match(out.message, pattern); };
    refused(["--price"], /--price needs a value/);
    refused(["--price", "ten"], /--price 'ten' is not a price/);
    refused(["--price", "-5"], /is not a price/);
    refused(["--price", "1.23456"], /is not a price/);
    refused(["--price", ""], /is not a price/);
    refused(["--setup-fee", "1.999"], /is not a one-off fee/);
    refused(["--included-pages", "1.5"], /is not a whole number of pages/);
    refused(["--included-pages", "-1"], /is not a whole number/);
    refused(["--max-pages-per-fax", "0"], /at least 1/);
    refused(["--max-lines", "0"], /at least 1/);
    refused(["--max-lines", "lots"], /at least 1/);
    refused(["--on-sale", "true"], /is not yes or no/);
    refused(["--on-sale"], /needs a value/);
    refused(["--price", "10", "--price", "12"], /--price was given twice/);
    refused(["--apply", "--apply"], /--apply was given twice/);
    refused(["--nope"], /unknown argument '--nope'/);
    refused(["--price=10"], /unknown argument '--price=10'/);
    refused(["10"], /unknown argument '10'/);
    /* --apply swallowed as a value is refused, not written as a price */
    refused(["--price", "--apply"], /is not a price/);
});

test("config: --apply with nothing to write is refused - there is no default to apply", () => {
    const out = S.parseConfigFlags(["--apply"]);
    assert.equal(out.ok, false);
    assert.match(out.message, /nothing to write/);
});

test("config: 'none' takes a setting away; it is never written as a number", () => {
    const row = faxRow({ max_qty: 10, grants: { fax_included_pages: 500, fax_max_pages_per_fax: 100, something_else: true } });
    const update = S.configUpdate(row, S.parseConfigFlags(["--included-pages", "none", "--max-lines", "none"]).changes);
    assert.deepEqual(update.set, { max_qty: 0, grants: { fax_max_pages_per_fax: 100, something_else: true } });
    assert.deepEqual(update.lines, ["most licences a company may hold: 10 -> no limit", "pages included per line per month: 500 -> not set"]);
    /* the last key gone leaves grants empty, written as NULL */
    assert.deepEqual(S.configUpdate(faxRow({ grants: { fax_included_pages: 500 } }), { includedPages: "none" }).set, { grants: null });
});

test("config: a grants key this script does not own is left exactly as it was", () => {
    const update = S.configUpdate(faxRow({ grants: '{"intl_pool_minutes":2000,"fax_included_pages":100}' }), { includedPages: 250 });
    assert.deepEqual(update.set, { grants: { intl_pool_minutes: 2000, fax_included_pages: 250 } });
});

test("config: 0 pages included is a value (no allowance), and is written as 0", () => {
    assert.deepEqual(S.configUpdate(faxRow(), S.parseConfigFlags(["--included-pages", "0"]).changes).set, { grants: { fax_included_pages: 0 } });
});

test("config: switching on lifts a deactivation; switching off leaves the status alone", () => {
    assert.deepEqual(S.configUpdate(faxRow({ status: "D", purchasable: 1 }), { onSale: true }).set, { purchasable: 1, status: "A" });
    assert.deepEqual(S.configUpdate(faxRow({ status: "D", purchasable: 1 }), { onSale: true }).lines, ["on sale: no -> yes"]);
    assert.deepEqual(S.configUpdate(faxRow({ purchasable: 1 }), { onSale: false }).set, { purchasable: 0 });
});

test("config: values that are already there are reported as no change", () => {
    const row = faxRow({ price: "10.0000", purchasable: 1, max_qty: 10, grants: { fax_included_pages: 500 } });
    const update = S.configUpdate(row, { price: 10, onSale: true, maxLines: 10, includedPages: 500 });
    assert.equal(update.changed, false);
    assert.ok(update.lines.every((line) => line.endsWith("(no change)")), update.lines.join("\n"));
    assert.equal(S.configUpdate(row, { price: 10, includedPages: 501 }).changed, true);
});

test("config: what the person is warned about - on sale with nothing to sell it for, and an allowance the SMS service must be ready for", () => {
    assert.deepEqual(S.configWarnings(faxRow()), [], "the row as it is today: switched off, so nothing to warn about");
    assert.match(S.configWarnings(faxRow({ purchasable: 1 }))[0], /^switched on with no price and no one-off fee/);
    assert.deepEqual(S.configWarnings(faxRow({ purchasable: 1, price: "10.0000" })), []);
    assert.match(S.configWarnings(faxRow({ purchasable: 1, price: "10.0000", grants: { fax_included_pages: 500 } }))[0], /^an allowance is set/);
    assert.deepEqual(S.configWarnings(faxRow({ purchasable: 1, price: "10.0000", grants: { fax_included_pages: 0 } })), []);
});

/* =============================================================================
 * backfill-fax-licences.sh
 * ========================================================================== */

const number = (extra = {}) => Object.assign({ uuid: "did-1", company_uuid: "c-1", did_number: "+12125550100", user_uuid: "u-1", created_by: "u-9", monthly_cost: "10.000", buy_date: "2026-08-15", created_at: "2026-08-15 10:00:00" }, extra);
const licence = (extra = {}) => Object.assign({ uuid: "h-1", company_uuid: "c-1", addon_id: "fax", qty: 1, status: "ACTIVE", ends_at: null, charge_token: "pi_1" }, extra);
const TODAY = "2026-10-01";

test("backfill: a fax number with no licence gets one, priced at what the number was paying, and the number's own cost goes to 0", () => {
    const plan = S.backfillPlan({ entry: faxRow(), numbers: [number()], held: [], today: TODAY });
    assert.equal(plan.ok, true);
    assert.deepEqual(plan.companies, [{ company_uuid: "c-1", held: 0, consumed: 1, missing: 1, adding: 1 }]);
    assert.deepEqual(plan.inserts, [{
        company_uuid: "c-1", user_uuid: "u-9", addon_id: "fax", name: "Internet fax", qty: 1, unit_price: 10, setup_fee: 0, per: "number",
        entitlement_key: "messages.action.send_fax", status: "ACTIVE", starts_at: "2026-08-15", ends_at: null, charge_token: "backfill:did-1", for_number: "+12125550100",
    }]);
    assert.deepEqual(plan.updates, [{ uuid: "did-1", did_number: "+12125550100", company_uuid: "c-1", monthly_cost_was: 10, monthly_cost: 0 }]);
    assert.deepEqual(plan.notes, []);
});

test("backfill: the licence's price is the number's own - never the catalogue's, never a figure from here", () => {
    const plan = S.backfillPlan({ entry: faxRow({ price: "99.0000" }), numbers: [number({ monthly_cost: "7.250" })], held: [], today: TODAY });
    assert.equal(plan.inserts[0].unit_price, 7.25);
    assert.equal(plan.updates[0].monthly_cost_was, 7.25);
});

test("backfill: the line on 695 today pays nothing - its licence is recorded at 0, the number is not touched, and it says so", () => {
    const plan = S.backfillPlan({ entry: faxRow(), numbers: [number({ did_number: "+16146359495", monthly_cost: "0.000" })], held: [], today: TODAY });
    assert.equal(plan.inserts[0].unit_price, 0);
    assert.deepEqual(plan.updates, [], "its monthly cost is already 0");
    assert.match(plan.notes[0], /^\+16146359495: was paying nothing, so its licence is recorded at 0\.00 and renews at 0\.00\./);
});

test("backfill: a company that already holds a licence for every line gets nothing", () => {
    const plan = S.backfillPlan({ entry: faxRow(), numbers: [number({ monthly_cost: "0.000" })], held: [licence()], today: TODAY });
    assert.deepEqual([plan.inserts, plan.updates, plan.notes], [[], [], []]);
    assert.deepEqual(plan.companies, [{ company_uuid: "c-1", held: 1, consumed: 1, missing: 0, adding: 0 }]);
});

test("backfill: run twice it writes once - a number it has given a licence to is not given another", () => {
    const first = S.backfillPlan({ entry: faxRow(), numbers: [number()], held: [], today: TODAY });
    const written = first.inserts.map((row, index) => Object.assign({ uuid: `h-${index}` }, row));
    const second = S.backfillPlan({ entry: faxRow(), numbers: [number({ monthly_cost: "0.000" })], held: written, today: TODAY });
    assert.deepEqual([second.inserts, second.updates], [[], []]);
    /* even if that licence was later cancelled and has ended: the token is still on the row */
    const ended = written.map((row) => Object.assign({}, row, { status: "ENDED" }));
    const third = S.backfillPlan({ entry: faxRow(), numbers: [number({ monthly_cost: "0.000" })], held: ended, today: TODAY });
    assert.deepEqual(third.inserts, []);
    assert.deepEqual(third.companies, [{ company_uuid: "c-1", held: 0, consumed: 1, missing: 1, adding: 0 }], "it says the line has no licence, and does not write a second one");
});

test("backfill: with some licences held, only the lines beyond them get one - the ones still paying for themselves first", () => {
    const numbers = [
        number({ uuid: "did-a", did_number: "+12125550101", monthly_cost: "0.000", created_at: "2026-07-01 10:00:00" }),
        number({ uuid: "did-b", did_number: "+12125550102", monthly_cost: "10.000", created_at: "2026-08-01 10:00:00" }),
        number({ uuid: "did-c", did_number: "+12125550103", monthly_cost: "12.000", created_at: "2026-09-01 10:00:00" }),
    ];
    const plan = S.backfillPlan({ entry: faxRow(), numbers, held: [licence()], today: TODAY });
    assert.deepEqual(plan.companies, [{ company_uuid: "c-1", held: 1, consumed: 3, missing: 2, adding: 2 }]);
    assert.deepEqual(plan.inserts.map((row) => [row.for_number, row.unit_price]), [["+12125550102", 10], ["+12125550103", 12]]);
    assert.deepEqual(plan.updates.map((row) => row.uuid), ["did-b", "did-c"]);
});

test("backfill: a number the pool already covers that still carries a monthly cost is reported and left alone", () => {
    const plan = S.backfillPlan({ entry: faxRow(), numbers: [number()], held: [licence()], today: TODAY });
    assert.deepEqual([plan.inserts, plan.updates], [[], []]);
    assert.match(plan.notes[0], /^\+12125550100: the company already holds a licence for it and the number still carries a monthly cost of 10\.00\. Left as it is/);
});

test("backfill: licences are counted the way the licence rules count them", () => {
    const held = [
        licence({ uuid: "h-ended", status: "ENDED" }),
        licence({ uuid: "h-old", status: "CANCELLED", ends_at: "2026-09-30" }),
        licence({ uuid: "h-other", addon_id: "ai-copilot", qty: 50 }),
        licence({ uuid: "h-two", qty: 2, status: "CANCELLED", ends_at: "2026-12-31" }),
    ];
    const numbers = [number({ uuid: "did-a" }), number({ uuid: "did-b", did_number: "+12125550101" }), number({ uuid: "did-c", did_number: "+12125550102" })];
    const plan = S.backfillPlan({ entry: faxRow(), numbers, held, today: TODAY });
    assert.deepEqual(plan.companies, [{ company_uuid: "c-1", held: 2, consumed: 3, missing: 1, adding: 1 }]);
});

test("backfill: each company is worked out by itself", () => {
    const numbers = [number({ uuid: "did-a", company_uuid: "c-2", did_number: "+12125550201" }), number({ uuid: "did-b", company_uuid: "c-1" })];
    const plan = S.backfillPlan({ entry: faxRow(), numbers, held: [licence({ company_uuid: "c-2" })], today: TODAY });
    assert.deepEqual(plan.companies, [
        { company_uuid: "c-1", held: 0, consumed: 1, missing: 1, adding: 1 },
        { company_uuid: "c-2", held: 1, consumed: 1, missing: 0, adding: 0 },
    ]);
    assert.deepEqual(plan.inserts.map((row) => row.company_uuid), ["c-1"]);
    /* a company that holds licences and has no lines is not listed: there is nothing to bring under the model */
    assert.deepEqual(S.backfillPlan({ entry: faxRow(), numbers: [], held: [licence()], today: TODAY }).companies, []);
});

test("backfill: with no fax row it refuses rather than make up a name and a unit", () => {
    const plan = S.backfillPlan({ entry: null, numbers: [number()], held: [], today: TODAY });
    assert.equal(plan.ok, false);
    assert.match(plan.message, /no `fax` row in addon_catalogue/);
});

test("backfill: the licence is recorded for whoever bought the number, and starts when the number did", () => {
    const plan = S.backfillPlan({ entry: faxRow(), numbers: [number({ created_by: null, buy_date: null })], held: [], today: TODAY });
    assert.deepEqual([plan.inserts[0].user_uuid, plan.inserts[0].starts_at], ["u-1", TODAY]);
});

test("backfill: how to back out is exact - the rows by their token, the costs to what they were", () => {
    const plan = S.backfillPlan({ entry: faxRow(), numbers: [number(), number({ uuid: "did-2", did_number: "+12125550101", monthly_cost: "0.000" })], held: [], today: TODAY });
    assert.deepEqual(S.backfillBackOut(plan), [
        "DELETE FROM company_addons WHERE charge_token = 'backfill:did-1' AND addon_id = 'fax';",
        "DELETE FROM company_addons WHERE charge_token = 'backfill:did-2' AND addon_id = 'fax';",
        "UPDATE did_numbers SET monthly_cost = 10 WHERE uuid = 'did-1';",
    ]);
});

/* =============================================================================
 * what --apply runs
 * ========================================================================== */

test("config: the statement writes the named columns to the fax row and to nothing else", () => {
    const update = S.configUpdate(faxRow(), { price: 12.5, includedPages: 500, onSale: true });
    assert.deepEqual(S.configStatement("addon-fax", update.set), {
        sql: "UPDATE addon_catalogue SET `price` = ?, `grants` = ?, `purchasable` = ?, `status` = ? WHERE uuid = ? AND addon_key = 'fax'",
        values: [12.5, '{"fax_included_pages":500}', 1, "A", "addon-fax"],
    });
    assert.deepEqual(S.configStatement("addon-fax", { grants: null }).values, [null, "addon-fax"], "an empty grants is NULL, not the text null");
    assert.equal(S.configStatement("addon-fax", {}), null);
});

test("config: the back-out command names the same settings with the values they had", () => {
    const row = faxRow({ price: "10.0000", setup_fee: "2.50", max_qty: 5, purchasable: 1, grants: { fax_included_pages: 250 } });
    assert.deepEqual(S.configUndoFlags(row, { price: 12, setupFee: 0, includedPages: 500, maxPagesPerFax: 100, maxLines: "none", onSale: false }),
        ["--price 10", "--setup-fee 2.5", "--included-pages 250", "--max-pages-per-fax none", "--max-lines 5", "--on-sale yes"]);
    assert.deepEqual(S.configUndoFlags(faxRow(), { maxLines: 10, onSale: true }), ["--max-lines none", "--on-sale no"]);
    /* and each of those is something the script itself accepts */
    for (const flags of [S.configUndoFlags(row, { price: 12, setupFee: 0, includedPages: 500, maxPagesPerFax: 100, maxLines: "none", onSale: false }), S.configUndoFlags(faxRow(), { price: 9, maxLines: 10, onSale: true })]) {
        assert.equal(S.parseConfigFlags([...flags.flatMap((flag) => flag.split(" ")), "--apply"]).ok, true, flags.join(" "));
    }
});

test("backfill: the statements are one insert per licence and one guarded update per number that was paying", () => {
    const plan = S.backfillPlan({ entry: faxRow(), numbers: [number(), number({ uuid: "did-2", did_number: "+12125550101", monthly_cost: "0.000" })], held: [], today: TODAY });
    let made = 0;
    const statements = S.backfillStatements(plan, () => `new-${++made}`);
    assert.deepEqual(statements, [
        {
            sql: "INSERT INTO company_addons (uuid, company_uuid, user_uuid, addon_id, name, qty, unit_price, setup_fee, per, entitlement_key, status, starts_at, ends_at, charge_token) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            values: ["new-1", "c-1", "u-9", "fax", "Internet fax", 1, 10, 0, "number", "messages.action.send_fax", "ACTIVE", "2026-08-15", null, "backfill:did-1"],
            rows: 1,
        },
        {
            sql: "INSERT INTO company_addons (uuid, company_uuid, user_uuid, addon_id, name, qty, unit_price, setup_fee, per, entitlement_key, status, starts_at, ends_at, charge_token) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            values: ["new-2", "c-1", "u-9", "fax", "Internet fax", 1, 0, 0, "number", "messages.action.send_fax", "ACTIVE", "2026-08-15", null, "backfill:did-2"],
            rows: 1,
        },
        {
            sql: "UPDATE did_numbers SET monthly_cost = 0 WHERE uuid = ? AND is_fax_enabled = 1 AND deleted_at IS NULL AND monthly_cost = ?",
            values: ["did-1", 10],
            rows: 1,
        },
    ]);
    assert.deepEqual(S.backfillStatements(S.backfillPlan({ entry: faxRow(), numbers: [], held: [], today: TODAY }), () => "x"), []);
});

test("backfill: a plan made from rows that changed in the meantime is not the same plan", () => {
    const make = (numbers, held = []) => S.backfillPlan({ entry: faxRow(), numbers, held, today: TODAY });
    assert.equal(S.samePlan(make([number()]), make([number()])), true);
    assert.equal(S.samePlan(make([number()]), make([number({ monthly_cost: "12.000" })])), false, "the price changed");
    assert.equal(S.samePlan(make([number()]), make([number()], [licence()])), false, "a licence was bought");
    assert.equal(S.samePlan(make([number()]), make([])), false, "the number was released");
    assert.equal(S.samePlan(make([number()]), { ok: false }), false);
});
