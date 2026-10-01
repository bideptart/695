/* The patched add-on controller, renewal and catalogue helper, loaded from a
 * dist/ tree: every add-on honours its plan override, fax licences have a
 * limit and cannot be removed from under a line, and the first charge agrees
 * with the renewal.
 *
 *   FAX_LICENCE_DIST=/path/to/dist node --test test/patched-addons.test.cjs
 *
 * The stand-ins are in ./world.cjs. default-api's own add-on arithmetic
 * (helpers/AddonCatalogue: renewalLines, recordShape, entitlementPatch) is the
 * real one from the tree.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const W = require("./world.cjs");
const { world, reset, res, at, errorLines, catchErrors, faxEntry, otherEntry, heldRow, lineRowOf,
    COMPANY, ADMIN, PLAN, OTHER_PLAN, FAX_LINE, SECOND_LINE } = W;

const AddonCatalogue = require(at("helpers/AddonCatalogue.js"));
const { chargeHeldAddons } = require(at("helpers/AddonRenewal.js"));
const CompanyAddonController = require(at("controllers/CompanyAddonController.js")).default;
const addons = new CompanyAddonController();

const call = async (handler, body = {}) => {
    const out = res();
    await catchErrors(handler)({ auth: { company_uuid: COMPANY, uuid: ADMIN, first_name: "Ada", plan_uuid: PLAN }, body, headers: {} }, out);
    return out;
};
const overrideOf = (addonUuid, state, price = null, plan = PLAN) => ({ addon_uuid: addonUuid, plan_uuid: plan, state, override_price: price });
const CARD = { type: "new", payment_method_id: "pm_test_1" };
/* helpers/AddonCatalogue reads the catalogue into its cache when it is loaded,
   and again every minute. The webhook's recordShape reads that cache. */
const cacheReady = async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

/* =============================================================================
 * GET /api/company-addon/catalogue
 * ========================================================================== */

const catalogue = async () => (await call(addons.catalogue)).body.data.result.addons;
const cardOf = async (id) => (await catalogue()).find((addon) => addon.id === id);
const OLD_FIELDS = ["id", "name", "price", "setup_fee", "per", "max_qty", "purchasable", "reason", "entitlement_key", "grants"];

test("catalogue: with no override every card is the catalogue row as before, with every old field and `included: false`", async () => {
    reset();
    const cards = await catalogue();
    assert.deepEqual(cards, [
        { id: "fax", name: "Internet fax", price: 10, setup_fee: 0, per: "number", max_qty: 0, purchasable: true, reason: null, entitlement_key: "messages.action.send_fax", grants: null, included: false },
        { id: "ai-copilot", name: "AI Copilot", price: 10, setup_fee: 0, per: "seat", max_qty: 500, purchasable: true, reason: null, entitlement_key: "advance_call_management.access.TRANSCRIPTION", grants: null, included: false },
    ]);
    for (const card of cards) assert.deepEqual(Object.keys(card), [...OLD_FIELDS, "included"]);
});

test("catalogue: the card shows the plan's own price - the price the quote will charge", async () => {
    reset();
    world.overrides = [overrideOf("addon-copilot", "ADD_ON", "4.0000")];
    const card = await cardOf("ai-copilot");
    assert.deepEqual([card.price, card.purchasable, card.included, card.reason], [4, true, false, null]);
    const quoted = (await call(addons.quote, { addon_id: "ai-copilot", qty: 1 })).body.data.result;
    assert.equal(quoted.monthly_price, card.price, "the card and the quote agree");
    /* an override with no price, or on another plan, leaves the catalogue's */
    reset();
    world.overrides = [overrideOf("addon-copilot", "ADD_ON", null), overrideOf("addon-fax", "ADD_ON", "3.0000", OTHER_PLAN)];
    assert.deepEqual([(await cardOf("ai-copilot")).price, (await cardOf("fax")).price], [10, 10]);
});

test("catalogue: an add-on the plan does not sell is not purchasable, and says so", async () => {
    reset();
    world.overrides = [overrideOf("addon-copilot", "NOT_AVAILABLE")];
    const card = await cardOf("ai-copilot");
    assert.deepEqual([card.purchasable, card.reason, card.included, card.price], [false, "Not available on your plan.", false, 10]);
    assert.equal((await call(addons.quote, { addon_id: "ai-copilot", qty: 1 })).statusCode, 422, "and the quote refuses it");
    /* the other card is untouched */
    assert.deepEqual([(await cardOf("fax")).purchasable, (await cardOf("fax")).reason], [true, null]);
    /* the same override on another plan does not apply here */
    reset();
    world.overrides = [overrideOf("addon-copilot", "NOT_AVAILABLE", null, OTHER_PLAN)];
    assert.equal((await cardOf("ai-copilot")).purchasable, true);
});

test("catalogue: an add-on the plan includes is price 0, no one-off fee, `included: true` - and the quote is free", async () => {
    reset();
    world.catalogue[1].setup_fee = "25.00";
    world.overrides = [overrideOf("addon-copilot", "INCLUDED")];
    const card = await cardOf("ai-copilot");
    assert.deepEqual([card.price, card.setup_fee, card.included, card.purchasable], [0, 0, true, true]);
    const quoted = (await call(addons.quote, { addon_id: "ai-copilot", qty: 1 })).body.data.result;
    assert.deepEqual([quoted.free, quoted.total_amount], [true, 0]);
    /* without the override: the catalogue's price and fee, and not included */
    reset();
    world.catalogue[1].setup_fee = "25.00";
    const plain = await cardOf("ai-copilot");
    assert.deepEqual([plain.price, plain.setup_fee, plain.included], [10, 25, false]);
});

test("catalogue: the fax card and POST /api/fax/licence never disagree about whether a licence can be bought", async () => {
    const FaxController = require(at("controllers/FaxController.js")).default;
    const fax = new FaxController();
    const licence = async () => { const out = res(); await catchErrors(fax.faxLicence)({ auth: { company_uuid: COMPANY, uuid: ADMIN }, body: {}, headers: {} }, out); return out.body.data.result; };
    const cases = [
        ["priced and on", () => {}],
        ["no price yet", () => { world.catalogue[0].price = "0.0000"; }],
        ["switched off", () => { world.catalogue[0].purchasable = 0; world.catalogue[0].reason = "Coming soon."; }],
        ["not sold on the plan", () => { world.overrides = [overrideOf("addon-fax", "NOT_AVAILABLE")]; }],
        ["included in the plan", () => { world.catalogue[0].price = "0.0000"; world.overrides = [overrideOf("addon-fax", "INCLUDED")]; }],
        ["the plan's own price", () => { world.overrides = [overrideOf("addon-fax", "ADD_ON", "6.0000")]; }],
        ["a one-off fee and no monthly price", () => { world.catalogue[0].price = "0.0000"; world.catalogue[0].setup_fee = "5.00"; }],
    ];
    for (const [what, arrange] of cases) {
        reset();
        arrange();
        const card = await cardOf("fax");
        const answer = await licence();
        assert.equal(card.purchasable, answer.on_sale, what);
        if (answer.on_sale) assert.equal(card.price, answer.price === null ? 0 : answer.price, what);
    }
    /* the no-price rule, on the card itself */
    reset();
    world.catalogue[0].price = "0.0000";
    const unpriced = await cardOf("fax");
    assert.deepEqual([unpriced.purchasable, unpriced.reason], [false, "Fax licences have no price yet."]);
    /* it is fax's rule alone: another add-on with no price keeps its switch as the back office set it */
    world.catalogue[1].price = "0.0000";
    assert.equal((await cardOf("ai-copilot")).purchasable, true);
    /* a plan that does not sell fax is said in the same words as any other add-on */
    reset();
    world.overrides = [overrideOf("addon-fax", "NOT_AVAILABLE")];
    assert.equal((await cardOf("fax")).reason, "Not available on your plan.");
});

test("catalogue: a deactivated add-on is not listed, and a back-office edit is in the very next answer", async () => {
    reset();
    world.catalogue[1].status = "D";
    assert.deepEqual((await catalogue()).map((addon) => addon.id), ["fax"]);
    world.catalogue[1].status = "A";
    world.catalogue[1].price = "12.0000";
    assert.equal((await cardOf("ai-copilot")).price, 12);
});

test("catalogue: if the plan's overrides cannot be read the list is still answered - as it was, with a line in the log", async () => {
    reset();
    await new Promise((resolve) => setImmediate(resolve));
    const Company = require(at("models/Company.js")).default;
    const { findOne } = Company;
    Company.findOne = async () => { throw new Error("Connection lost: The server closed the connection."); };
    let out;
    let lines;
    try { lines = await errorLines(async () => { out = await call(addons.catalogue); }); } finally { Company.findOne = findOne; }
    assert.equal(out.statusCode, 200);
    assert.ok(out.body.data.result.addons.length >= 1);
    assert.ok(out.body.data.result.addons.every((addon) => addon.included === false));
    assert.match(lines[0], /^ADDON_CATALOGUE_PLAN_UNREAD .* Connection lost/);
});

/* =============================================================================
 * quote
 * ========================================================================== */

test("quote: an add-on with no override is quoted as it always was on a one-month plan", async () => {
    reset();
    world.period = { remainingDays: 23, planDays: 30 };
    const out = await call(addons.quote, { addon_id: "ai-copilot", qty: 3 });
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    const q = out.body.data.result;
    assert.deepEqual([q.addon_id, q.qty, q.monthly_price, q.prorated_unit, q.actual_cost, q.sub_total, q.monthly_total, q.plan_days, q.remaining_days, q.total_amount, q.period_end],
        ["ai-copilot", 3, 10, 7.67, 7.67, 23.01, 30, 30, 23, 23.01, "2099-01-01"]);
    assert.match(q.tax_note, /^Tax could not be calculated/, "no Stripe key in the stand-in: untaxed, and it says so");
});

test("quote: NOT_AVAILABLE on the company's plan refuses; the same override on another plan does not", async () => {
    reset();
    world.overrides = [overrideOf("addon-copilot", "NOT_AVAILABLE")];
    const out = await call(addons.quote, { addon_id: "ai-copilot", qty: 1 });
    assert.deepEqual([out.statusCode, out.body], [422, { success: false, message: "This add-on is not available on your plan." }]);
    reset();
    world.overrides = [overrideOf("addon-copilot", "NOT_AVAILABLE", null, OTHER_PLAN)];
    assert.equal((await call(addons.quote, { addon_id: "ai-copilot", qty: 1 })).statusCode, 200);
});

test("quote: the plan's own price is the price quoted", async () => {
    reset();
    world.overrides = [overrideOf("addon-copilot", "ADD_ON", "4.0000")];
    const q = (await call(addons.quote, { addon_id: "ai-copilot", qty: 2 })).body.data.result;
    assert.deepEqual([q.monthly_price, q.prorated_unit, q.sub_total, q.monthly_total], [4, 4, 8, 8]);
    /* an ADD_ON override with no price leaves the catalogue's */
    reset();
    world.overrides = [overrideOf("addon-copilot", "ADD_ON", null)];
    assert.equal((await call(addons.quote, { addon_id: "ai-copilot", qty: 2 })).body.data.result.sub_total, 20);
});

test("quote: an add-on the plan includes is free - nothing due, and tax is not asked about", async () => {
    reset();
    world.overrides = [overrideOf("addon-copilot", "INCLUDED")];
    const out = await call(addons.quote, { addon_id: "ai-copilot", qty: 2 });
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    const q = out.body.data.result;
    assert.deepEqual([q.free, q.plan_state, q.sub_total, q.total_amount, q.tax_amount, q.tax_calculation_id, q.tax_note, q.monthly_total, q.setup_fee],
        [true, "INCLUDED", 0, 0, 0, null, null, 0, 0]);
    /* the opposite: without the override the same quote is not free, as before */
    reset();
    const paid = (await call(addons.quote, { addon_id: "ai-copilot", qty: 2 })).body.data.result;
    assert.deepEqual([paid.free, paid.sub_total], [false, 20]);
});

test("quote: an unknown or deactivated add-on is unknown; a trial and an ended period are refused as before", async () => {
    reset();
    assert.equal((await call(addons.quote, { addon_id: "no-such", qty: 1 })).body.message, "Unknown add-on.");
    world.catalogue[1].status = "D";
    assert.equal((await call(addons.quote, { addon_id: "ai-copilot", qty: 1 })).body.message, "Unknown add-on.");
    reset();
    world.company.is_trial = "Y";
    assert.match((await call(addons.quote, { addon_id: "ai-copilot", qty: 1 })).body.message, /once the trial has been upgraded/);
    reset();
    world.period = { remainingDays: 0, planDays: 30 };
    assert.match((await call(addons.quote, { addon_id: "ai-copilot", qty: 1 })).body.message, /plan period has ended/);
});

test("quote: on an annual plan the first charge is the period's price - what the renewal will charge - not one month's", async () => {
    reset();
    world.company.plan_duration = 12;
    world.period = { remainingDays: 360, planDays: 360 };
    const q = (await call(addons.quote, { addon_id: "ai-copilot", qty: 2 })).body.data.result;
    assert.deepEqual([q.prorated_unit, q.sub_total, q.monthly_total, q.months], [120, 240, 20, 12]);
    /* default-api's own renewal sum for the row that purchase leaves behind */
    const renewal = AddonCatalogue.renewalLines([{ uuid: "h-1", addon_id: "ai-copilot", name: "AI Copilot", status: "ACTIVE", qty: 2, unit_price: q.monthly_price }], 12);
    assert.equal(renewal.sub_total, q.sub_total, "the first charge for a whole period and the renewal are the same sum");
    /* what the unpatched helper would have quoted for the same purchase */
    assert.equal(AddonCatalogue.prorate(10, 360, 360), 10, "one month's price for twelve months: the fault");
    /* half-way through the year: half of it */
    world.period = { remainingDays: 180, planDays: 360 };
    assert.equal((await call(addons.quote, { addon_id: "ai-copilot", qty: 2 })).body.data.result.sub_total, 120);
});

test("quote: fax licences held may not pass the most a company may hold", async () => {
    reset();
    world.catalogue[0].max_qty = 3;
    world.held = [heldRow({ qty: 2 })];
    assert.equal((await call(addons.quote, { addon_id: "fax", qty: 1 })).statusCode, 200);
    const over = await call(addons.quote, { addon_id: "fax", qty: 2 });
    assert.deepEqual([over.statusCode, over.body.message], [422, "At most 3 fax licences can be held on this account, and it holds 2."]);
    /* a cancelled licence that has not ended still counts; one that has ended does not */
    world.held = [heldRow({ qty: 2 }), heldRow({ status: "CANCELLED", ends_at: "2099-01-01" })];
    assert.equal((await call(addons.quote, { addon_id: "fax", qty: 1 })).statusCode, 422);
    world.held = [heldRow({ qty: 2 }), heldRow({ status: "CANCELLED", ends_at: "2026-01-01" }), heldRow({ status: "ENDED" })];
    assert.equal((await call(addons.quote, { addon_id: "fax", qty: 1 })).statusCode, 200);
    /* max_qty 0 is no limit */
    world.catalogue[0].max_qty = 0;
    world.held = [heldRow({ qty: 40 })];
    assert.equal((await call(addons.quote, { addon_id: "fax", qty: 5 })).statusCode, 200);
    /* and the rule is fax's alone: another add-on is held to its max_qty per request, as before */
    reset();
    world.held = [heldRow({ addon_id: "ai-copilot", qty: 499 })];
    assert.equal((await call(addons.quote, { addon_id: "ai-copilot", qty: 5 })).statusCode, 200);
});

test("quote: a fax licence that is switched off, or unpriced, cannot be quoted", async () => {
    reset();
    world.catalogue[0].purchasable = 0;
    assert.equal((await call(addons.quote, { addon_id: "fax", qty: 1 })).body.message, "This add-on cannot be bought here.");
    reset();
    world.catalogue[0].price = "0.0000";
    assert.equal((await call(addons.quote, { addon_id: "fax", qty: 1 })).body.message, "Nothing left to charge for this period.");
});

/* =============================================================================
 * buy
 * ========================================================================== */

test("buy: a paid add-on is charged the server's own sum, and the payment carries the price it was quoted at", async () => {
    reset();
    world.overrides = [overrideOf("addon-fax", "ADD_ON", "7.5000")];
    world.catalogue[0].setup_fee = "2.00";
    const out = await call(addons.buy, { addon_id: "fax", qty: 2, payment: CARD });
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.deepEqual(out.body.data.result, { requires_action: false, payment_intent: "pi_test_1_secret_x", payment_verified: true, fulfilled: true });
    assert.equal(world.payments.length, 1);
    const paid = world.payments[0];
    assert.equal(paid.cents, 1900, "(7.50 + 2.00) x 2");
    assert.deepEqual([paid.metadata.triggered_by, paid.metadata.addon_id, paid.metadata.qty, paid.metadata.unit_price, paid.metadata.monthly_price, paid.metadata.setup_fee, paid.metadata.actual_cost],
        ["buy_addon", "fax", 2, 7.5, 15, 2, 9.5]);
    /* the payment succeeded, so the licence is recorded there and then - at the plan's price (./patched-fulfil.test.cjs) */
    assert.deepEqual([world.held.length, world.held[0].qty, world.held[0].unit_price, world.held[0].charge_token, world.bills.length], [1, 2, 7.5, "pi_test_1", 1]);
});

test("buy: NOT_AVAILABLE on the plan refuses before any card is touched", async () => {
    reset();
    world.overrides = [overrideOf("addon-fax", "NOT_AVAILABLE")];
    const out = await call(addons.buy, { addon_id: "fax", qty: 1, payment: CARD });
    assert.deepEqual([out.statusCode, out.body.message], [422, "This add-on is not available on your plan."]);
    assert.deepEqual([world.payments, world.held], [[], []]);
});

test("buy: fax licences past the limit are refused before any card is touched", async () => {
    reset();
    world.catalogue[0].max_qty = 2;
    world.held = [heldRow({ qty: 2 })];
    const out = await call(addons.buy, { addon_id: "fax", qty: 1, payment: CARD });
    assert.deepEqual([out.statusCode, out.body.message], [422, "At most 2 fax licences can be held on this account, and it holds 2."]);
    assert.deepEqual(world.payments, []);
    /* one below the limit is sold */
    world.held = [heldRow({ qty: 1 })];
    assert.equal((await call(addons.buy, { addon_id: "fax", qty: 1, payment: CARD })).statusCode, 200);
    assert.equal(world.payments.length, 1);
});

test("buy: an add-on the plan includes is recorded with no payment - the row, its switch, and a ledger entry for no charge", async () => {
    reset();
    world.overrides = [overrideOf("addon-fax", "INCLUDED")];
    const out = await call(addons.buy, { addon_id: "fax", qty: 2 });
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal(out.body.data.message, "This add-on is included in your plan. It has been added at no charge.");
    const result = out.body.data.result;
    assert.deepEqual([result.requires_action, result.payment_intent, result.payment_verified, result.free], [false, null, true, true]);
    assert.deepEqual(world.payments, [], "no payment intent, and no card was asked for");
    assert.equal(world.held.length, 1);
    const row = world.held[0];
    assert.deepEqual([row.company_uuid, row.user_uuid, row.addon_id, row.name, row.qty, Number(row.unit_price), row.setup_fee, row.per, row.entitlement_key, row.status, row.ends_at, row.charge_token],
        [COMPANY, ADMIN, "fax", "Internet fax", 2, 10, 0, "number", "messages.action.send_fax", "ACTIVE", null, null]);
    assert.match(String(row.starts_at), /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(result.addon.uuid, row.uuid);
    assert.equal(world.company.plan_features.messages.action.send_fax, true, "its switch is on");
    assert.equal(world.company.plan_features.messages.action.send_sms, true, "and nothing else in the tree moved");
    assert.equal(world.bills.length, 1);
    const bill = world.bills[0];
    assert.deepEqual([bill.type, bill.mode, bill.amount, bill.total_amount, bill.status, bill.total_license, bill.company_uuid, bill.user_uuid, bill.charge_token],
        ["Add-on Purchase", null, 0, 0, "Completed", 2, COMPANY, ADMIN, null]);
    assert.equal(bill.desc, "Add-on: Internet fax x 2 (included in the plan - no charge)");
    assert.deepEqual([bill.purchase_detail.addon_id, bill.purchase_detail.addon_uuid, bill.purchase_detail.included_in_plan, bill.purchase_detail.qty], ["fax", row.uuid, true, 2]);
});

test("buy: nothing is ever recorded without a payment unless the plan says INCLUDED", async () => {
    for (const overrides of [[], [overrideOf("addon-fax", "ADD_ON", "0.0000")], [overrideOf("addon-fax", "ADD_ON", "5.0000")], [overrideOf("addon-fax", "INCLUDED", null, OTHER_PLAN)]]) {
        reset();
        world.overrides = overrides;
        const out = await call(addons.buy, { addon_id: "fax", qty: 1 });
        assert.equal(out.statusCode, 422, JSON.stringify(overrides));
        assert.deepEqual([world.held, world.bills, world.payments], [[], [], []], JSON.stringify(overrides));
    }
    /* a catalogue price of 0 is not "included" either */
    reset();
    world.catalogue[0].price = "0.0000";
    assert.equal((await call(addons.buy, { addon_id: "fax", qty: 1 })).body.message, "Nothing left to charge for this period.");
    assert.deepEqual(world.held, []);
});

test("buy: INCLUDED does not lift the limits - an account-wide add-on once, fax licences up to the most a company may hold", async () => {
    reset();
    world.catalogue.push(otherEntry({ uuid: "addon-large", addon_key: "large-meeting", name: "Large meetings", per: "account", max_qty: 1, entitlement_key: null }));
    world.overrides = [overrideOf("addon-large", "INCLUDED"), overrideOf("addon-fax", "INCLUDED")];
    assert.equal((await call(addons.buy, { addon_id: "large-meeting", qty: 1 })).statusCode, 200);
    const again = await call(addons.buy, { addon_id: "large-meeting", qty: 1 });
    assert.deepEqual([again.statusCode, again.body.message], [422, "This add-on is already on your account."]);
    assert.equal(world.held.length, 1);
    world.catalogue[0].max_qty = 2;
    assert.equal((await call(addons.buy, { addon_id: "fax", qty: 2 })).statusCode, 200);
    const tooMany = await call(addons.buy, { addon_id: "fax", qty: 1 });
    assert.deepEqual([tooMany.statusCode, tooMany.body.message], [422, "At most 2 fax licences can be held on this account, and it holds 2."]);
    assert.equal(world.held.filter((row) => row.addon_id === "fax").length, 1);
    assert.equal(world.bills.length, 2);
});

test("buy: recording an included add-on is all or nothing - no row without its ledger entry", async () => {
    reset();
    world.overrides = [overrideOf("addon-fax", "INCLUDED")];
    world.billingCreateFails = new Error("Data too long for column 'desc'");
    const out = await call(addons.buy, { addon_id: "fax", qty: 1 });
    assert.equal(out.statusCode, 422);
    assert.deepEqual([world.held, world.bills], [[], []]);
    assert.equal(world.company.plan_features.messages.action.send_fax, undefined, "the switch was not left on");
});

test("buy: the limits are asked again when the row is written, under the company's lock - a quote taken a moment ago is not enough", async () => {
    const store = require(at("helpers/faxLicenceStore.js"));
    reset();
    world.catalogue[0].max_qty = 2;
    world.overrides = [overrideOf("addon-fax", "INCLUDED")];
    world.held = [heldRow({ qty: 1 })];
    const priced = await store.quoteForCompany(world.company, "fax", 1, world.period);
    assert.equal(priced.ok, true, "one below the limit when it was quoted");
    /* ... and another request takes the last one before this one is written */
    world.held.push(heldRow({ qty: 1 }));
    await assert.rejects(store.grantIncluded({ company: world.company, userUuid: ADMIN, addon: priced.addon, quote: priced.quote, request: { headers: {} } }),
        { message: "At most 2 fax licences can be held on this account, and it holds 2.", statusCode: 422 });
    assert.deepEqual([world.held.length, world.bills.length], [2, 0]);
    /* the same for an add-on that can be held once */
    reset();
    world.catalogue.push(otherEntry({ uuid: "addon-large", addon_key: "large-meeting", name: "Large meetings", per: "account", max_qty: 1, entitlement_key: null }));
    world.overrides = [overrideOf("addon-large", "INCLUDED")];
    const once = await store.quoteForCompany(world.company, "large-meeting", 1, world.period);
    world.held.push(heldRow({ addon_id: "large-meeting", qty: 1 }));
    await assert.rejects(store.grantIncluded({ company: world.company, userUuid: ADMIN, addon: once.addon, quote: once.quote, request: { headers: {} } }),
        { message: "This add-on is already on your account." });
    assert.equal(world.held.length, 1);
    /* and a quote that was never free cannot be handed in as one */
    reset();
    const paid = await store.quoteForCompany(world.company, "fax", 1, world.period);
    await assert.rejects(store.grantIncluded({ company: world.company, userUuid: ADMIN, addon: paid.addon, quote: Object.assign({}, paid.quote, { free: true }), request: { headers: {} } }),
        { message: "This add-on is not included in your plan." });
    assert.deepEqual([world.held, world.bills], [[], []]);
});

test("buy: a free fax licence can then carry a line", async () => {
    reset();
    world.overrides = [overrideOf("addon-fax", "INCLUDED")];
    await call(addons.buy, { addon_id: "fax", qty: 1 });
    const FaxController = require(at("controllers/FaxController.js")).default;
    const out = res();
    await catchErrors(new FaxController().assignFaxLine)({ auth: { company_uuid: COMPANY, uuid: ADMIN }, body: { did_number: "+16145550100" }, headers: {} }, out);
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
});

/* =============================================================================
 * the row the payment webhook writes
 * ========================================================================== */

test("the held row is recorded at the price the payment carried - the plan's price, when the plan has one", async () => {
    reset();
    await cacheReady();
    const today = "2026-10-01";
    /* Stripe hands metadata back as text */
    const atPlanPrice = AddonCatalogue.recordShape({ addon_id: "ai-copilot", qty: "3", unit_price: "4" }, COMPANY, ADMIN, "pi_1", today);
    assert.deepEqual([atPlanPrice.unit_price, atPlanPrice.qty, atPlanPrice.addon_id, atPlanPrice.status, atPlanPrice.charge_token], [4, 3, "ai-copilot", "ACTIVE", "pi_1"]);
    /* a payment made before this patch carries the catalogue's price: nothing changes for it */
    assert.equal(AddonCatalogue.recordShape({ addon_id: "ai-copilot", qty: "3", unit_price: "10" }, COMPANY, ADMIN, "pi_1", today).unit_price, 10);
    /* and one that carries nothing usable falls back to the catalogue's */
    for (const meta of [{ addon_id: "ai-copilot", qty: "1" }, { addon_id: "ai-copilot", qty: "1", unit_price: "" }, { addon_id: "ai-copilot", qty: "1", unit_price: "-2" }]) {
        assert.equal(AddonCatalogue.recordShape(meta, COMPANY, ADMIN, "pi_1", today).unit_price, 10, JSON.stringify(meta));
    }
    assert.equal(AddonCatalogue.recordShape({ addon_id: "no-such", qty: "1", unit_price: "4" }, COMPANY, ADMIN, "pi_1", today), null);
});

test("the payment controller itself is not touched by this patch", () => {
    assert.equal(fs.readFileSync(at("controllers/Stripe/PaymentController.js"), "utf8").includes("MCM_FAX_LICENCE_V1"), false);
});

/* =============================================================================
 * cancel
 * ========================================================================== */

test("cancel: a fax licence a line is using cannot be removed - release a fax line first", async () => {
    reset();
    world.held = [heldRow({ qty: 1 }), heldRow({ qty: 1 })];
    world.numbers = [lineRowOf(), lineRowOf({ did_number: SECOND_LINE })];
    const out = await call(addons.cancel, { uuid: world.held[0].uuid });
    assert.deepEqual([out.statusCode, out.body], [422, { success: false, message: "Release a fax line first." }]);
    assert.deepEqual([world.held[0].status, world.held[0].ends_at], ["ACTIVE", null], "the row is as it was");
    /* release one line, and the same request goes through */
    world.numbers[1].deleted_at = new Date();
    const freed = await call(addons.cancel, { uuid: world.held[0].uuid });
    assert.equal(freed.statusCode, 200, JSON.stringify(freed.body));
    assert.deepEqual([world.held[0].status, world.held[0].ends_at], ["CANCELLED", "2099-01-01"]);
    /* the other licence now carries the last line, and cannot go */
    const last = await call(addons.cancel, { uuid: world.held[1].uuid });
    assert.deepEqual([last.statusCode, last.body.message, world.held[1].status], [422, "Release a fax line first.", "ACTIVE"]);
});

test("cancel: a row of several licences cannot go while even one of them is in use", async () => {
    reset();
    world.held = [heldRow({ qty: 3 })];
    world.numbers = [lineRowOf()];
    assert.equal((await call(addons.cancel, { uuid: world.held[0].uuid })).statusCode, 422);
    world.numbers = [];
    assert.equal((await call(addons.cancel, { uuid: world.held[0].uuid })).statusCode, 200);
});

test("cancel: every other add-on is cancelled as before, whatever the fax lines", async () => {
    reset();
    world.held = [heldRow({ addon_id: "ai-copilot", name: "AI Copilot", qty: 5 })];
    world.numbers = [lineRowOf(), lineRowOf({ did_number: SECOND_LINE })];
    const out = await call(addons.cancel, { uuid: world.held[0].uuid });
    assert.equal(out.statusCode, 200);
    assert.equal(out.body.data.message, "The add-on will end with the current plan period.");
    assert.equal(world.held[0].status, "CANCELLED");
    /* a row that is not this company's, or not ACTIVE, is still not found */
    assert.equal((await call(addons.cancel, { uuid: "no-such" })).body.message, "Add-on not found.");
});

/* =============================================================================
 * renewal
 * ========================================================================== */

const renew = async (planDuration = 1) => {
    let result;
    const { log } = console;
    console.log = () => {};
    try {
        result = await chargeHeldAddons({ company: world.company, paymentMethod: { id: "pm_card", card: { last4: "4242" } }, customerId: "cus_test", today: "2026-10-01", plan_duration: planDuration, userUuid: ADMIN });
    } finally { console.log = log; }
    return result;
};
const heldForRenewal = () => {
    reset();
    world.held = [
        heldRow({ uuid: "h-fax", qty: 2, unit_price: "10.0000" }),
        heldRow({ uuid: "h-copilot", addon_id: "ai-copilot", name: "AI Copilot", qty: 1, unit_price: "6.0000", entitlement_key: "advance_call_management.access.TRANSCRIPTION" }),
    ];
};

test("renewal: with no override every held row renews at the price on the row, as before", async () => {
    heldForRenewal();
    const result = await renew();
    assert.deepEqual([result.charged, result.total], [true, 26]);
    assert.equal(world.payments[0].cents, 2600);
    assert.deepEqual(JSON.parse(world.payments[0].metadata.addon_uuids), ["h-fax", "h-copilot"]);
});

test("renewal: an add-on the plan includes is not charged for - and its switch is put back", async () => {
    heldForRenewal();
    world.overrides = [overrideOf("addon-fax", "INCLUDED")];
    world.company.plan_features = { messages: { action: { send_sms: true } } };       // the plan renewal has just reset the tree
    const result = await renew();
    assert.deepEqual([result.charged, result.total], [true, 6]);
    assert.equal(world.payments[0].cents, 600, "the copilot seat only");
    assert.deepEqual(JSON.parse(world.payments[0].metadata.addon_uuids), ["h-copilot"]);
    assert.equal(world.company.plan_features.messages.action.send_fax, true);
    assert.equal(world.held[0].unit_price, "10.0000", "the row keeps its price for the day the plan stops including it");
    /* the opposite: INCLUDED on another plan charges this company in full */
    heldForRenewal();
    world.overrides = [overrideOf("addon-fax", "INCLUDED", null, OTHER_PLAN)];
    assert.equal((await renew()).total, 26);
});

test("renewal: when everything held is included, nothing is charged at all", async () => {
    heldForRenewal();
    world.overrides = [overrideOf("addon-fax", "INCLUDED"), overrideOf("addon-copilot", "INCLUDED")];
    const result = await renew();
    assert.deepEqual([result.charged, result.reason], [false, "nothing held"]);
    assert.deepEqual(world.payments, []);
    assert.equal(world.company.plan_features.messages.action.send_fax, true);
    assert.equal(world.company.plan_features.advance_call_management.access.TRANSCRIPTION, true);
});

test("renewal: a plan's price, or a plan that no longer sells the add-on, does not re-price what is already held", async () => {
    for (const override of [overrideOf("addon-fax", "ADD_ON", "99.0000"), overrideOf("addon-fax", "NOT_AVAILABLE")]) {
        heldForRenewal();
        world.overrides = [override];
        assert.equal((await renew()).total, 26, override.state);
    }
});

test("renewal: on a twelve-month plan it charges twelve months - the sum the first purchase now charges too", async () => {
    reset();
    world.held = [heldRow({ uuid: "h-fax", qty: 2, unit_price: "10.0000" })];
    world.company.plan_duration = 12;
    world.period = { remainingDays: 360, planDays: 360 };
    const renewed = await renew(12);
    assert.equal(renewed.total, 240, "2 x 10 x 12");
    const firstDay = (await call(addons.quote, { addon_id: "fax", qty: 2 })).body.data.result;
    assert.equal(firstDay.sub_total, renewed.total, "two licences bought on the first day of the year cost what they renew at");
});

test("renewal: a cancelled row is still not renewed, and one out of time is still marked ended first", async () => {
    heldForRenewal();
    world.held[0].status = "CANCELLED";
    world.held[0].ends_at = "2026-10-01";
    const result = await renew();
    assert.equal(result.total, 6);
    assert.equal(world.held[0].status, "ENDED");
});

test("renewal: if the included switches cannot be put back the others are still charged, and it is logged", async () => {
    heldForRenewal();
    world.overrides = [overrideOf("addon-fax", "INCLUDED")];
    const Company = require(at("models/Company.js")).default;
    const { update } = Company;
    Company.update = async () => { throw new Error("Lock wait timeout exceeded"); };
    let result;
    let lines;
    try { lines = await errorLines(async () => { result = await renew(); }); } finally { Company.update = update; }
    assert.deepEqual([result.charged, result.total], [true, 6]);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^CRON:- addon renewal for c0000000-0000-4000-8000-000000000001: the switches of the add-ons its plan includes could not be put back \(messages\.action\.send_fax\): Lock wait timeout exceeded$/);
});
