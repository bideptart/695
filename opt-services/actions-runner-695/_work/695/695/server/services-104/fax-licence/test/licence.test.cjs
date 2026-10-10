/* The fax licence rules - no dist/, no database, no network.
 *
 *   node --test server/services-104/fax-licence/test/licence.test.cjs
 *
 * docs/FAX-LICENCE-MODEL.md is the specification. Every test that pins a rule
 * about money, licences or allowance pages has its opposite next to it - the
 * same input with the one thing changed that should change the answer.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

/* The helper in this folder - or, when apply-fax-licence.sh runs this, the copy
   it has just installed, so that what is tested is what is installed. */
const HELPER = process.env.FAX_LICENCE_HELPER || path.join(__dirname, "..", "faxLicence.js");
const L = require(HELPER);

const row = (extra = {}) => Object.assign({
    uuid: "addon-fax", addon_key: "fax", name: "Internet fax", price: "12.5000", setup_fee: "3.00", per: "number",
    max_qty: 10, purchasable: 1, reason: null, entitlement_key: "messages.action.send_fax",
    grants: { fax_included_pages: 500, fax_max_pages_per_fax: 100 }, status: "A",
}, extra);
const override = (state, price) => ({ addon_uuid: "addon-fax", plan_uuid: "plan-1", state, override_price: price === undefined ? null : price });

/* =============================================================================
 * 1. The licence configuration: the row, after the plan's override
 * ========================================================================== */

test("with no override the answer is the catalogue row's own figures", () => {
    assert.deepEqual(L.licenceConfig(row(), null), {
        on_sale: true, reason: null, price: 12.5, setup_fee: 3, included_pages: 500, max_pages_per_fax: 100, max_lines: 10, plan_state: "ADD_ON",
    });
});

test("no fax row at all: not on sale, and every figure is null - not 0, not a default", () => {
    assert.deepEqual(L.licenceConfig(null, null), {
        on_sale: false, reason: "Fax licences are not on sale.",
        price: null, setup_fee: null, included_pages: null, max_pages_per_fax: null, max_lines: null, plan_state: null,
    });
    assert.deepEqual(L.licenceConfig(undefined, override("INCLUDED")).on_sale, false, "an override cannot conjure a row");
});

test("status D, or not purchasable: not on sale, with the row's own reason when it has one", () => {
    assert.equal(L.licenceConfig(row({ status: "D" }), null).on_sale, false);
    assert.equal(L.licenceConfig(row({ status: "D" }), null).reason, "Fax licences are not on sale.");
    const off = L.licenceConfig(row({ purchasable: 0, reason: "Coming soon." }), null);
    assert.deepEqual([off.on_sale, off.reason], [false, "Coming soon."]);
    /* ... and the opposite: the same row switched on is on sale. */
    assert.equal(L.licenceConfig(row({ purchasable: 1, reason: "Coming soon." }), null).on_sale, true);
    assert.equal(L.licenceConfig(row({ purchasable: 1, reason: "Coming soon." }), null).reason, null);
});

test("a row that is not on sale still states the allowance and the page limit: lines that exist keep working under them", () => {
    for (const off of [row({ status: "D" }), row({ purchasable: 0 })]) {
        const config = L.licenceConfig(off, null);
        assert.deepEqual([config.on_sale, config.included_pages, config.max_pages_per_fax], [false, 500, 100]);
    }
    const notOnPlan = L.licenceConfig(row(), override("NOT_AVAILABLE"));
    assert.deepEqual([notOnPlan.on_sale, notOnPlan.included_pages, notOnPlan.max_pages_per_fax], [false, 500, 100]);
});

test("NOT_AVAILABLE on the plan: not on sale, and the reason says it is the plan", () => {
    const config = L.licenceConfig(row(), override("NOT_AVAILABLE"));
    assert.deepEqual([config.on_sale, config.reason, config.plan_state], [false, "Fax licences are not available on your plan.", "NOT_AVAILABLE"]);
});

test("INCLUDED on the plan: on sale at price 0 with no one-off fee; max_lines still applies", () => {
    const config = L.licenceConfig(row(), override("INCLUDED", "99.0000"));
    assert.deepEqual([config.on_sale, config.price, config.setup_fee, config.max_lines, config.plan_state], [true, 0, 0, 10, "INCLUDED"]);
});

test("ADD_ON with an override price: that price; with none: the catalogue's", () => {
    assert.equal(L.licenceConfig(row(), override("ADD_ON", "7.2500")).price, 7.25);
    assert.equal(L.licenceConfig(row(), override("ADD_ON", null)).price, 12.5);
    assert.equal(L.licenceConfig(row(), override("ADD_ON")).price, 12.5);
    /* The one-off fee has no override: it stays the catalogue's. */
    assert.equal(L.licenceConfig(row(), override("ADD_ON", "7.2500")).setup_fee, 3);
});

test("an override price that is not a price is not replaced by one from the code", () => {
    for (const bad of ["abc", "-1", -5]) {
        const config = L.licenceConfig(row({ setup_fee: "0.00" }), override("ADD_ON", bad));
        assert.deepEqual([config.price, config.on_sale, config.reason], [null, false, "Fax licences have no price yet."], String(bad));
    }
});

test("an override price that cannot be read is not on sale even with a one-off fee: the quote could not price it either", () => {
    const config = L.licenceConfig(row({ setup_fee: "3.00" }), override("ADD_ON", "abc"));
    assert.deepEqual([config.on_sale, config.reason, config.price], [false, "Fax licences have no price yet.", null]);
    assert.equal(L.quote(L.effectiveAddon(row({ setup_fee: "3.00" }), override("ADD_ON", "abc")), 1, { months: 1, planDays: 30, remainingDays: 30 }).ok, false);
});

test("a licence nobody has priced is not on sale - price 0 is free only when the plan says INCLUDED", () => {
    const unpriced = L.licenceConfig(row({ price: "0.0000", setup_fee: "0.00" }), null);
    assert.deepEqual([unpriced.on_sale, unpriced.reason, unpriced.price, unpriced.setup_fee], [false, "Fax licences have no price yet.", null, 0]);
    /* the row as it is on 695 today: unpriced AND switched off - the row's own reason wins */
    const today = L.licenceConfig(row({ price: "0.0000", setup_fee: "0.00", purchasable: 0, max_qty: 0, grants: null, reason: "Price not set yet." }), null);
    assert.deepEqual(today, { on_sale: false, reason: "Price not set yet.", price: null, setup_fee: 0, included_pages: null, max_pages_per_fax: null, max_lines: null, plan_state: "ADD_ON" });
    /* the opposite: the same unpriced row on a plan that includes it */
    assert.deepEqual([L.licenceConfig(row({ price: "0.0000", setup_fee: "0.00" }), override("INCLUDED")).on_sale], [true]);
    /* and a one-off fee alone is something to sell */
    assert.equal(L.licenceConfig(row({ price: "0.0000", setup_fee: "5.00" }), null).on_sale, true);
});

test("grants: absent, empty or not a whole number is null; they are read from an object or from JSON text", () => {
    assert.deepEqual([L.licenceConfig(row({ grants: null }), null).included_pages, L.licenceConfig(row({ grants: null }), null).max_pages_per_fax], [null, null]);
    assert.equal(L.licenceConfig(row({ grants: {} }), null).included_pages, null);
    assert.equal(L.licenceConfig(row({ grants: '{"fax_included_pages": 250}' }), null).included_pages, 250);
    assert.equal(L.licenceConfig(row({ grants: "not json" }), null).included_pages, null);
    for (const bad of [-1, 1.5, "many", true, "", null]) {
        const config = L.licenceConfig(row({ grants: { fax_included_pages: bad, fax_max_pages_per_fax: bad } }), null);
        assert.deepEqual([config.included_pages, config.max_pages_per_fax], [null, null], String(bad));
    }
    /* 0 pages included is a setting, and means no allowance; 0 pages per fax is not a limit anybody can mean */
    const zero = L.licenceConfig(row({ grants: { fax_included_pages: 0, fax_max_pages_per_fax: 0 } }), null);
    assert.deepEqual([zero.included_pages, zero.max_pages_per_fax], [0, null]);
});

test("max_qty 0 means no limit, said as null - never as a limit of 0", () => {
    assert.equal(L.licenceConfig(row({ max_qty: 0 }), null).max_lines, null);
    assert.equal(L.licenceConfig(row({ max_qty: 3 }), null).max_lines, 3);
});

test("the helper carries no figure of its own: nothing but 0, 1 and the two decimals of money appears as a number", () => {
    /* Not a proof, a tripwire: a price, an allowance or a limit typed into this
       file would have to be a number, and this lists every number in it. */
    const src = fs.readFileSync(HELPER, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    const code = src.replace(/"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`|\/(?:[^/\\\n]|\\.)+\/[a-z]*/g, '""');
    const numbers = [...new Set(code.match(/(?<![\w.$])\d+(?:\.\d+)?(?![\w])/g) || [])].sort();
    /* 0, 1: counting.  2: decimals of money.  0.51: the card processor's
       floor, as before.  7, 10: slicing a date.  64, 100: the longest uuid
       and reservation id taken.  240: the longest log reason.  400, 404, 422,
       499, 502, 503, 599: HTTP. */
    assert.deepEqual(numbers, ["0", "0.51", "1", "10", "100", "2", "240", "400", "404", "422", "499", "502", "503", "599", "64", "7"]);
});

/* =============================================================================
 * 2. Every add-on honours the plan override
 * ========================================================================== */

/* --- a plan with no fax rate card (MCM_FAX_LICENCE_V2) ----------------------------- */

test("a plan with no fax rate card is a plan the licence is not sold on - the same shape as NOT_AVAILABLE, its own sentence", () => {
    const priced = row({ price: "10.0000", setup_fee: "0.79", grants: { fax_included_pages: 1000, fax_max_pages_per_fax: 100 }, max_qty: 10 });
    const without = L.licenceConfig(priced, null, { fax_rate_card: false });
    assert.deepEqual([without.on_sale, without.reason], [false, "Fax is not available on your plan yet."]);
    /* the figures are still reported: lines that exist keep working under them */
    assert.deepEqual([without.price, without.setup_fee, without.included_pages, without.max_pages_per_fax, without.max_lines], [10, 0.79, 1000, 100, 10]);
    /* with one, it is on sale; and a caller that says nothing about the plan is answered as before */
    assert.equal(L.licenceConfig(priced, null, { fax_rate_card: true }).on_sale, true);
    assert.equal(L.licenceConfig(priced, null).on_sale, true);
    assert.equal(L.licenceConfig(priced, null, null).on_sale, true);
    /* the plan's own override still speaks first, and "not purchasable" before either */
    assert.equal(L.licenceConfig(priced, override("NOT_AVAILABLE"), { fax_rate_card: false }).reason, "Fax licences are not available on your plan.");
    assert.equal(L.licenceConfig(row({ purchasable: 0, reason: "Coming soon." }), null, { fax_rate_card: false }).reason, "Coming soon.");
    /* INCLUDED in a plan that cannot send is still not something to hand out */
    assert.deepEqual([L.licenceConfig(priced, override("INCLUDED"), { fax_rate_card: false }).on_sale, L.licenceConfig(priced, override("INCLUDED"), { fax_rate_card: false }).reason], [false, "Fax is not available on your plan yet."]);
});

test("the add-on card for fax says the same on a plan with no fax rate card; other add-ons are not touched by it", () => {
    const priced = row({ price: "10.0000", setup_fee: "0.79" });
    const card = L.catalogueCard(priced, null, { fax_rate_card: false });
    assert.deepEqual([card.purchasable, card.reason], [false, "Fax is not available on your plan yet."]);
    assert.equal(L.catalogueCard(priced, null, { fax_rate_card: true }).purchasable, true);
    assert.equal(L.catalogueCard(priced, null).purchasable, true);
    const other = L.catalogueCard({ uuid: "a", addon_key: "ai-copilot", name: "AI Copilot", price: "10.0000", setup_fee: "0.00", per: "seat", max_qty: 5, purchasable: 1, status: "A" }, null, { fax_rate_card: false });
    assert.deepEqual([other.purchasable, other.reason], [true, null]);
});

test("what is known of a plan: a rate card is a uuid that is there; no plan row has none", () => {
    assert.deepEqual(L.planFacts({ uuid: "p", fax_rate_card_uuid: "rc-1" }), { fax_rate_card: true });
    for (const none of [{ uuid: "p", fax_rate_card_uuid: null }, { uuid: "p", fax_rate_card_uuid: "" }, { uuid: "p", fax_rate_card_uuid: "  " }, { uuid: "p" }, null, undefined]) {
        assert.deepEqual(L.planFacts(none), { fax_rate_card: false });
    }
    assert.equal(L.planLacksFaxRates({ fax_rate_card: false }), true);
    for (const said of [{ fax_rate_card: true }, {}, null, undefined]) assert.equal(L.planLacksFaxRates(said), false);
    assert.equal(L.NO_RATE_CARD_SEND, "Faxes cannot be sent on your plan yet: it has no fax rates. Faxes you receive are not affected.");
});

const copilot = (extra = {}) => Object.assign({ uuid: "addon-copilot", addon_key: "ai-copilot", name: "AI Copilot", price: "10.0000", setup_fee: "0.00", per: "seat", max_qty: 500, purchasable: 1, entitlement_key: null, grants: null, status: "A" }, extra);
const month = { months: 1, planDays: 30, remainingDays: 30 };

test("an add-on with no override quotes exactly as it always did on a one-month plan", () => {
    const q = L.quote(L.effectiveAddon(copilot(), null), 3, { months: 1, planDays: 30, remainingDays: 23 });
    assert.deepEqual(q, {
        ok: true, addon_id: "ai-copilot", name: "AI Copilot", per: "seat", qty: 3, monthly_price: 10, setup_fee: 0,
        prorated_unit: 7.67, actual_cost: 7.67, sub_total: 23.01, monthly_total: 30, plan_days: 30, remaining_days: 23,
        months: 1, entitlement_key: null, plan_state: "ADD_ON", free: false,
    });
});

test("NOT_AVAILABLE refuses the quote; the same add-on on a plan with no override is sold", () => {
    assert.deepEqual(L.quote(L.effectiveAddon(copilot(), override("NOT_AVAILABLE")), 1, month), { ok: false, error: "This add-on is not available on your plan." });
    assert.equal(L.quote(L.effectiveAddon(copilot(), null), 1, month).ok, true);
});

test("an override price is the price quoted, and the price the monthly total is worked from", () => {
    const q = L.quote(L.effectiveAddon(copilot(), override("ADD_ON", "4.0000")), 2, month);
    assert.deepEqual([q.monthly_price, q.prorated_unit, q.sub_total, q.monthly_total, q.free], [4, 4, 8, 8, false]);
    /* and without the override the same request costs the catalogue's price */
    assert.equal(L.quote(L.effectiveAddon(copilot(), override("ADD_ON", null)), 2, month).sub_total, 20);
});

test("INCLUDED is free: nothing due, no one-off fee, and it says so", () => {
    const q = L.quote(L.effectiveAddon(copilot({ setup_fee: "25.00" }), override("INCLUDED")), 2, month);
    assert.deepEqual([q.ok, q.free, q.actual_cost, q.sub_total, q.setup_fee, q.monthly_price, q.monthly_total, q.plan_state], [true, true, 0, 0, 0, 0, 0, "INCLUDED"]);
});

test("free is only ever said by INCLUDED: a price of 0, or an override of 0, is refused as before", () => {
    assert.deepEqual(L.quote(L.effectiveAddon(copilot({ price: "0.0000" }), null), 1, month), { ok: false, error: "Nothing left to charge for this period." });
    assert.deepEqual(L.quote(L.effectiveAddon(copilot(), override("ADD_ON", "0.0000")), 1, month), { ok: false, error: "Nothing left to charge for this period." });
});

test("INCLUDED does not lift the other rules: not purchasable, a bad quantity, more than max_qty", () => {
    assert.equal(L.quote(L.effectiveAddon(copilot({ purchasable: 0 }), override("INCLUDED")), 1, month).error, "This add-on cannot be bought here.");
    assert.equal(L.quote(L.effectiveAddon(copilot({ status: "D" }), override("INCLUDED")), 1, month).error, "This add-on cannot be bought here.");
    for (const qty of [0, -1, 1.5, "two", null]) assert.match(L.quote(L.effectiveAddon(copilot(), override("INCLUDED")), qty, month).error, /whole number/);
    assert.equal(L.quote(L.effectiveAddon(copilot({ max_qty: 2 }), override("INCLUDED")), 3, month).error, "At most 2 of this add-on can be held.");
    assert.equal(L.quote(L.effectiveAddon(copilot({ max_qty: 2 }), override("INCLUDED")), 2, month).ok, true);
});

test("an override that names a state nobody defined is treated as no override", () => {
    assert.equal(L.planState({ state: "HALF_PRICE" }), "ADD_ON");
    assert.equal(L.planState(null), "ADD_ON");
    assert.equal(L.effectiveAddon(copilot(), { state: "HALF_PRICE", override_price: "1.0000" }).price, 10);
});

test("a card: the catalogue row as the plan sells it, with every field it always had and `included`", () => {
    const base = { id: "ai-copilot", name: "AI Copilot", price: 10, setup_fee: 0, per: "seat", max_qty: 500, purchasable: true, reason: null, entitlement_key: null, grants: null, included: false };
    assert.deepEqual(L.catalogueCard(copilot(), null), base);
    assert.deepEqual(L.catalogueCard(copilot(), override("ADD_ON", "4.0000")), Object.assign({}, base, { price: 4 }));
    assert.deepEqual(L.catalogueCard(copilot(), override("ADD_ON", null)), base);
    assert.deepEqual(L.catalogueCard(copilot(), override("NOT_AVAILABLE", "4.0000")), Object.assign({}, base, { purchasable: false, reason: "Not available on your plan." }));
    assert.deepEqual(L.catalogueCard(copilot({ setup_fee: "25.00" }), override("INCLUDED")), Object.assign({}, base, { price: 0, setup_fee: 0, included: true }));
    assert.deepEqual(L.catalogueCard(copilot(), override("ADD_ON", "abc")), Object.assign({}, base, { purchasable: false, reason: "This add-on has no usable price on your plan." }));
    assert.equal(L.catalogueCard(null, null), null);
});

test("a card for something not purchasable stays not purchasable, with its own reason, whatever the plan says", () => {
    const off = copilot({ purchasable: 0, reason: "Bought on the Numbers page." });
    for (const state of ["INCLUDED", "ADD_ON"]) {
        const card = L.catalogueCard(off, override(state, "4.0000"));
        assert.deepEqual([card.purchasable, card.reason], [false, "Bought on the Numbers page."], state);
    }
});

test("the fax card is on sale exactly when the licence answer says so", () => {
    const cases = [
        [row(), null], [row({ price: "0.0000", setup_fee: "0.00" }), null], [row({ purchasable: 0 }), null], [row({ status: "D" }), null],
        [row(), override("NOT_AVAILABLE")], [row({ price: "0.0000", setup_fee: "0.00" }), override("INCLUDED")], [row(), override("ADD_ON", "0.0000")],
        [row({ setup_fee: "0.00" }), override("ADD_ON", "0.0000")], [row({ price: "0.0000", setup_fee: "5.00" }), null], [row(), override("ADD_ON", "x")],
    ];
    for (const [entry, over] of cases) {
        assert.equal(L.catalogueCard(entry, over).purchasable, L.licenceConfig(entry, over).on_sale, JSON.stringify([entry.price, entry.setup_fee, entry.purchasable, entry.status, over]));
    }
    assert.deepEqual([L.catalogueCard(row({ price: "0.0000", setup_fee: "0.00" }), null).reason], ["Fax licences have no price yet."]);
});

test("the line for a purchase that was paid for and could not be recorded", () => {
    const intent = { id: "pi_3Qx", client_secret: "pi_3Qx_secret_abc", amount: 2850, metadata: { addon_id: "fax", qty: "3" } };
    const line = L.fulfilDeferredLine({ intent, companyUuid: "c-1", error: new Error("Lock wait\n timeout exceeded") });
    assert.equal(line, "ADDON_FULFIL_DEFERRED intent=pi_3Qx company=c-1 addon=fax qty=3 amount=28.50 reason=Lock wait timeout exceeded - the card WAS charged; the add-on is not on the account until the payment webhook records it, or somebody does.");
    assert.equal(line.includes("secret"), false);
    assert.match(L.fulfilDeferredLine(), /^ADDON_FULFIL_DEFERRED intent=unknown company=unknown addon=unknown qty=unknown amount=unknown reason=unknown /);
});

/* =============================================================================
 * 3. The first charge and the renewal agree
 * ========================================================================== */

/* What helpers/AddonCatalogue.renewalLines charges for one row. */
const renewal = (qty, unit, months) => Number((qty * unit * months).toFixed(2));
/* What the purchase used to charge for one unit: the MONTHLY price over the
   days of the whole period. */
const before = (monthly, planDays, left) => Number(((monthly / planDays) * Math.min(left, planDays)).toFixed(2));

test("a whole period bought today costs what the renewal will charge for it - on every plan length", () => {
    for (const months of [1, 3, 6, 12, 24]) {
        const planDays = months * 30;
        assert.equal(L.prorate(10, months, planDays, planDays), renewal(1, 10, months), `${months} months`);
    }
});

test("the finding: on a twelve-month plan the purchase charged one month's price for twelve months", () => {
    assert.equal(before(10, 360, 360), 10, "what was charged on the first day of an annual plan");
    assert.equal(renewal(1, 10, 12), 120, "what the renewal charges for the same twelve months");
    assert.equal(L.prorate(10, 12, 360, 360), 120, "what is charged now");
    /* half-way through the year */
    assert.equal(before(10, 360, 180), 5);
    assert.equal(L.prorate(10, 12, 360, 180), 60);
});

test("on a one-month plan nothing changes: the new sum is the old sum for every day of the month", () => {
    for (let left = 1; left <= 30; left += 1) {
        const old = before(10, 30, left);
        assert.equal(L.prorate(10, 1, 30, left), old > 0 && old < 0.51 ? 0.51 : old, `${left} days left`);
    }
});

test("proration never charges for more than the period, never less than the processor's floor, and nothing for nothing", () => {
    assert.equal(L.prorate(10, 12, 360, 999), 120, "more days left than the period has");
    assert.equal(L.prorate(3, 1, 30, 1), 0.51, "ten cents is charged as 51");
    for (const [monthly, months, days, left] of [[0, 1, 30, 30], [-5, 1, 30, 30], [10, 1, 30, 0], [10, 1, 0, 10], [10, 0, 30, 10], ["x", 1, 30, 30]]) {
        assert.equal(L.prorate(monthly, months, days, left), 0, JSON.stringify([monthly, months, days, left]));
    }
});

test("a quote on an annual plan carries the period's price, and the one-off fee is added once per unit", () => {
    const q = L.quote(L.effectiveAddon(copilot({ setup_fee: "25.00" }), null), 2, { months: 12, planDays: 360, remainingDays: 360 });
    assert.deepEqual([q.prorated_unit, q.actual_cost, q.sub_total, q.monthly_total, q.months], [120, 145, 290, 20, 12]);
});

test("the months of a period are read the way the renewal reads them", () => {
    assert.deepEqual([L.periodMonths(12), L.periodMonths("3"), L.periodMonths(0), L.periodMonths(undefined), L.periodMonths("x")], [12, 3, 1, 1, 1]);
});

test("a held row is recorded at the price the payment carried, and at the catalogue's when it carried none", () => {
    assert.equal(L.recordedUnitPrice({ unit_price: "4" }, 10), 4, "Stripe hands metadata back as text");
    assert.equal(L.recordedUnitPrice({ unit_price: 4.25 }, 10), 4.25);
    for (const meta of [{}, null, { unit_price: "" }, { unit_price: "abc" }, { unit_price: "-3" }, { unit_price: null }]) {
        assert.equal(L.recordedUnitPrice(meta, 10), 10, JSON.stringify(meta));
    }
});

test("at renewal an add-on the plan includes is charged nothing; every other row keeps its price", () => {
    const rows = [
        { uuid: "a", addon_id: "fax", qty: 2, unit_price: "10.0000", status: "ACTIVE", entitlement_key: "messages.action.send_fax" },
        { uuid: "b", addon_id: "ai-copilot", qty: 1, unit_price: "6.0000", status: "ACTIVE", entitlement_key: "x.y" },
    ];
    const priced = L.renewalRows(rows, { fax: "INCLUDED" });
    assert.deepEqual(priced.map((r) => [r.uuid, Number(r.unit_price), Boolean(r.included_in_plan)]), [["a", 0, true], ["b", 6, false]]);
    assert.equal(rows[0].unit_price, "10.0000", "the rows given are not changed");
    /* the opposite: the plan stops including it, and it is charged at the price on the row */
    assert.deepEqual(L.renewalRows(rows, {}).map((r) => Number(r.unit_price)), [10, 6]);
    assert.deepEqual(L.renewalRows(rows, { fax: "NOT_AVAILABLE" }).map((r) => Number(r.unit_price)), [10, 6], "a held add-on is still renewed on a plan that no longer sells it");
    assert.deepEqual(L.renewalRows(rows, { fax: "ADD_ON" }).map((r) => Number(r.unit_price)), [10, 6]);
});

test("the switches put back at renewal are those of ACTIVE rows the plan includes, once each", () => {
    const priced = [
        { status: "ACTIVE", included_in_plan: true, entitlement_key: "a.b" },
        { status: "ACTIVE", included_in_plan: true, entitlement_key: "a.b" },
        { status: "CANCELLED", included_in_plan: true, entitlement_key: "c.d" },
        { status: "ACTIVE", included_in_plan: true, entitlement_key: null },
        { status: "ACTIVE", entitlement_key: "e.f" },
    ];
    assert.deepEqual(L.includedSwitches(priced), ["a.b"]);
    assert.deepEqual(L.includedSwitches(null), []);
});

/* =============================================================================
 * 4. Licences held, lines using them
 * ========================================================================== */

const held = (status, qty = 1, extra = {}) => Object.assign({ addon_id: "fax", status, qty }, extra);

test("held counts ACTIVE rows and CANCELLED rows not yet at their end, by quantity", () => {
    const rows = [held("ACTIVE", 2), held("CANCELLED", 3, { ends_at: "2026-10-31" }), held("CANCELLED", 1, { ends_at: null })];
    /* spare is what CONTINUES less what is in use: the four cancelled licences
       are still held, and are no longer something a new line can be put on */
    assert.deepEqual(L.capacity(rows, 1, "2026-10-01"), { held: 6, consumed: 1, spare: 1, continuing: 2 });
});

test("held does not count an ENDED row, a CANCELLED row whose end has come, or another add-on's rows", () => {
    const rows = [
        held("ACTIVE", 1),
        held("ENDED", 5),
        held("CANCELLED", 5, { ends_at: "2026-09-30" }),
        held("CANCELLED", 5, { ends_at: "2026-10-01" }),
        { addon_id: "ai-copilot", status: "ACTIVE", qty: 50 },
    ];
    assert.deepEqual(L.capacity(rows, 0, "2026-10-01"), { held: 1, consumed: 0, spare: 1, continuing: 1 });
    /* the day before, the last of those was still held */
    assert.equal(L.capacity(rows, 0, "2026-09-30").held, 6);
});

test("spare is the licences that are staying less the lines in use, and never below 0", () => {
    assert.equal(L.capacity([held("ACTIVE", 2)], 2, "2026-10-01").spare, 0);
    assert.equal(L.capacity([held("ACTIVE", 2)], 5, "2026-10-01").spare, 0);
    assert.equal(L.capacity([], 0, "2026-10-01").spare, 0);
    assert.equal(L.capacity([held("ACTIVE", 2)], 1, "2026-10-01").spare, 1);
    assert.deepEqual(L.capacity(null, undefined, undefined), { held: 0, consumed: 0, spare: 0, continuing: 0 });
});

test("a licence that has been stopped and is running out its period is held, and is not spare (MCM_FAX_LICENCE_V2)", () => {
    const stopped = held("CANCELLED", 1, { ends_at: "2026-10-31" });
    /* the only licence is a stopped one: a line added on it would outlive it */
    assert.deepEqual(L.capacity([stopped], 0, "2026-10-01"), { held: 1, consumed: 0, spare: 0, continuing: 0 });
    /* one staying, one stopped, one line: the line is on the one that stays, and nothing is spare */
    assert.deepEqual(L.capacity([held("ACTIVE", 1), stopped], 1, "2026-10-01"), { held: 2, consumed: 1, spare: 0, continuing: 1 });
    /* two staying, one stopped, one line: one is spare - not two */
    assert.deepEqual(L.capacity([held("ACTIVE", 2), stopped], 1, "2026-10-01"), { held: 3, consumed: 1, spare: 1, continuing: 2 });
    /* more lines than licences that stay (a line is on the stopped one): still none spare, never negative */
    assert.deepEqual(L.capacity([held("ACTIVE", 1), stopped], 2, "2026-10-01"), { held: 2, consumed: 2, spare: 0, continuing: 1 });
    /* the negative control: under the old rule (held - consumed) the first of these was 1 */
    assert.notEqual(L.capacity([stopped], 0, "2026-10-01").spare, L.capacity([stopped], 0, "2026-10-01").held);
    /* and what a company may still BUY is unchanged: the stopped licence counts towards the most it may hold */
    assert.deepEqual(L.checkLicenceLimit(L.capacity([stopped], 0, "2026-10-01").held, 1, 1).ok, false);
});

test("a quantity that is not a whole number counts for nothing", () => {
    assert.equal(L.capacity([held("ACTIVE", "x"), held("ACTIVE", -2), held("ACTIVE", 1.5), held("ACTIVE", "2")], 0, "2026-10-01").held, 2);
});

test("held may not pass max_lines; with no limit set there is none", () => {
    assert.deepEqual(L.checkLicenceLimit(9, 1, 10), { ok: true });
    assert.deepEqual(L.checkLicenceLimit(10, 1, 10), { ok: false, status: 422, message: "At most 10 fax licences can be held on this account, and it holds 10." });
    assert.equal(L.checkLicenceLimit(8, 3, 10).ok, false);
    assert.equal(L.checkLicenceLimit(0, 2, 1).message, "At most 1 fax licence can be held on this account, and it holds 0.");
    for (const none of [null, undefined, 0, ""]) assert.deepEqual(L.checkLicenceLimit(500, 500, none), { ok: true }, String(none));
});

test("removing a fax licence is refused while it would leave fewer licences than lines", () => {
    const refusal = { ok: false, status: 422, message: "Release a fax line first." };
    /* two licences, two lines: neither can go */
    assert.deepEqual(L.checkCancel(held("ACTIVE", 1), L.capacity([held("ACTIVE", 1), held("ACTIVE", 1)], 2, "2026-10-01")), refusal);
    /* two licences, one line: one can go */
    assert.deepEqual(L.checkCancel(held("ACTIVE", 1), L.capacity([held("ACTIVE", 1), held("ACTIVE", 1)], 1, "2026-10-01")), { ok: true });
    /* a row of two with one line in use cannot go whole */
    assert.deepEqual(L.checkCancel(held("ACTIVE", 2), L.capacity([held("ACTIVE", 2)], 1, "2026-10-01")), refusal);
    assert.deepEqual(L.checkCancel(held("ACTIVE", 2), L.capacity([held("ACTIVE", 2)], 0, "2026-10-01")), { ok: true });
});

test("a licence already cancelled does not make room to cancel another: it ends with the period too", () => {
    const rows = [held("ACTIVE", 1), held("CANCELLED", 1, { ends_at: "2026-10-31" })];
    assert.equal(L.capacity(rows, 1, "2026-10-01").held, 2, "both are held today");
    assert.deepEqual(L.checkCancel(rows[0], L.capacity(rows, 1, "2026-10-01")), { ok: false, status: 422, message: "Release a fax line first." });
});

test("cancelling any other add-on is never asked about fax lines", () => {
    assert.deepEqual(L.checkCancel({ addon_id: "ai-copilot", status: "ACTIVE", qty: 5 }, { continuing: 0, consumed: 9 }), { ok: true });
});

/* =============================================================================
 * 5. The allowance
 * ========================================================================== */

const claimAnswer = (result) => ({ status: 200, data: { success: true, data: { message: "Success", result } } });

test("there is an allowance to claim only when a whole number above 0 is set", () => {
    assert.equal(L.hasAllowance(500), true);
    for (const none of [null, undefined, 0, -5, 2.5, "", "many", true]) assert.equal(L.hasAllowance(none), false, String(none));
});

test("a claim is read as the document states it: free + charged = pages", () => {
    assert.deepEqual(L.readClaim(claimAnswer({ free: 3, charged: 2, used: 500, remaining: 0, period: "2026-10" }), 5, 500),
        { claimed: true, free: 3, charged: 2, used: 500, remaining: 0, period: "2026-10" });
    assert.deepEqual(L.readClaim(claimAnswer({ free: 5, charged: 0, used: 105, remaining: 395, period: "2026-10" }), 5, 500),
        { claimed: true, free: 5, charged: 0, used: 105, remaining: 395, period: "2026-10" });
});

test("a claim answer that does not add up is not believed - no money is decided from it", () => {
    const bad = [
        { free: 3, charged: 1, used: 3, remaining: 0, period: "2026-10" },          // 4 pages accounted for, 5 asked
        { free: 6, charged: -1, used: 6, remaining: 0, period: "2026-10" },         // negative
        { free: 5, charged: 0, used: 5, remaining: 0, period: "October" },          // no period to give them back to
        { free: 5, charged: 0, used: 5, remaining: 0 },
        { free: "5", charged: "x", period: "2026-10" },
        { free: 2.5, charged: 2.5, period: "2026-10" },
        { charged: 5, period: "2026-10" },
        null, "ok", [],
    ];
    for (const result of bad) assert.equal(L.readClaim(claimAnswer(result), 5, 500), null, JSON.stringify(result));
    assert.equal(L.readClaim(null, 5, 500), null);
    assert.equal(L.readClaim({ data: { success: true } }, 5, 500), null);
    /* more free pages than the line includes */
    assert.equal(L.readClaim(claimAnswer({ free: 5, charged: 0, used: 5, remaining: 0, period: "2026-10" }), 5, 4), null);
    /* a claim nobody should have made */
    assert.equal(L.readClaim(claimAnswer({ free: 0, charged: 5, used: 0, remaining: 0, period: "2026-10" }), 5, null), null);
});

test("remaining comes from the answer, and from included less used when the answer does not state it", () => {
    assert.equal(L.readClaim(claimAnswer({ free: 2, charged: 0, used: 40, period: "2026-10" }), 2, 100).remaining, 60);
    assert.equal(L.readClaim(claimAnswer({ free: 2, charged: 0, used: 400, period: "2026-10" }), 2, 100).remaining, 0);
    assert.equal(L.readClaim(claimAnswer({ free: 2, charged: 0, period: "2026-10" }), 2, 100).remaining, null);
});

test("with no allowance every page is charged and nothing is claimed", () => {
    assert.deepEqual(L.unclaimed(7), { claimed: false, free: 0, charged: 7, used: null, remaining: null, period: null });
    assert.deepEqual(L.sendAllowanceFields(L.unclaimed(7)), {});
    assert.deepEqual(L.sendAllowanceFields({ claimed: true, free: 3, charged: 4, period: "2026-10" }), { allowance_pages: 3, allowance_period: "2026-10" });
    assert.deepEqual(L.sendAllowanceFields({ claimed: true, free: 0, charged: 7, period: "2026-10" }), { allowance_pages: 0, allowance_period: "2026-10" });
});

test("more pages than max_pages_per_fax is refused; at the limit, or with no limit set, it is not", () => {
    assert.deepEqual(L.checkPagesPerFax(101, 100), { ok: false, status: 422, message: "This fax has 101 pages. The most that can be sent in one fax is 100." });
    assert.deepEqual(L.checkPagesPerFax(100, 100), { ok: true });
    for (const none of [null, undefined, 0, "", "x"]) assert.deepEqual(L.checkPagesPerFax(100000, none), { ok: true }, String(none));
});

test("fax_details: the old fields, and how the pages were split", () => {
    const reservation = { totalCharge: 0.014, creditsDeducted: 0, walletDeducted: 0.014, creditsRemaining: 0, walletRemaining: 9.986 };
    assert.deepEqual(L.sendDetails({ faxRate: 0.007, pageCount: 5, reservation, claim: { claimed: true, free: 3, charged: 2, remaining: 0, period: "2026-10" } }), {
        fax_rate: 0.007, page_count: 5, fax_cost: 0.014, credits_used: 0, credits_remaining: 0, wallet_amount_used: 0.014,
        usage_charge_deducted: true, usage_webhook_fulfilled: false, included_pages_used: 3, charged_pages: 2, allowance_remaining: 0,
    });
    /* wholly inside the allowance: nothing was charged, and it does not say that something was */
    assert.deepEqual(L.sendDetails({ faxRate: 0.007, pageCount: 5, reservation: L.noCharge(), claim: { claimed: true, free: 5, charged: 0, remaining: 395, period: "2026-10" } }), {
        fax_rate: 0.007, page_count: 5, fax_cost: 0, credits_used: 0, credits_remaining: null, wallet_amount_used: 0,
        usage_charge_deducted: false, usage_webhook_fulfilled: false, included_pages_used: 5, charged_pages: 0, allowance_remaining: 395,
    });
    /* no allowance: allowance_remaining is "not set", not 0 */
    const plain = L.sendDetails({ faxRate: 0.007, pageCount: 3, reservation: { totalCharge: 0.021, creditsDeducted: 0.021, walletDeducted: 0, creditsRemaining: 4.979 }, claim: L.unclaimed(3) });
    assert.deepEqual([plain.included_pages_used, plain.charged_pages, plain.allowance_remaining, plain.usage_charge_deducted], [0, 3, null, true]);
});

test("remaining pages: included less used, never below 0, null when the line has no allowance", () => {
    assert.deepEqual([L.remainingPages(500, 120), L.remainingPages(500, 500), L.remainingPages(500, 900), L.remainingPages(500, undefined)], [380, 0, 0, 500]);
    for (const none of [null, undefined, 0]) assert.equal(L.remainingPages(none, 10), null);
});

test("the log lines name the company, the line and the pages", () => {
    assert.equal(L.allowanceNotReturnedLine({ companyUuid: "c-1", line: "+12125550100", claim: { free: 3, period: "2026-10" }, error: new Error("connect\n ECONNREFUSED") }),
        "FAX_ALLOWANCE_NOT_RETURNED company=c-1 line=+12125550100 pages=3 period=2026-10 reason=connect ECONNREFUSED");
    assert.match(L.allowanceUnknownLine({ companyUuid: "c-1", line: "+12125550100", pages: 5, error: new Error("timed out") }),
        /^FAX_ALLOWANCE_CLAIM_FAILED company=c-1 line=\+12125550100 pages=5 reason=timed out - the fax was not sent and nothing was charged\./);
    assert.match(L.allowanceUnknownLine({ companyUuid: "c-1", line: "+12125550100", pages: 5 }), /reason=the answer could not be read/);
});

/* =============================================================================
 * 6. Usage
 * ========================================================================== */

test("usage: one line per fax number, in the order given, with remaining worked out from the allowance", () => {
    const numbers = [{ did_number: "+12125550100", user_uuid: "u-1" }, { did_number: "+12125550101", user_uuid: "u-2" }, { did_number: "+12125550102", user_uuid: null }];
    const people = { "u-1": { first_name: "Ada", last_name: "Admin" } };
    const sms = [{ line: "+12125550101", used: 500, faxes: 40, pages: 620, charged_pages: 120, cost: 0.84 }, { line: "+12125550100", used: 12, faxes: 3, pages: 12, charged_pages: 0, cost: 0 }, { line: "+19999999999", used: 9 }];
    assert.deepEqual(L.usageLines(numbers, people, sms, 500), [
        { did_number: "+12125550100", user_uuid: "u-1", user_name: "Ada Admin", used: 12, remaining: 488, faxes: 3, pages: 12, charged_pages: 0, cost: 0 },
        { did_number: "+12125550101", user_uuid: "u-2", user_name: null, used: 500, remaining: 0, faxes: 40, pages: 620, charged_pages: 120, cost: 0.84 },
        { did_number: "+12125550102", user_uuid: null, user_name: null, used: 0, remaining: 500, faxes: 0, pages: 0, charged_pages: 0, cost: 0 },
    ]);
});

test("usage with no allowance set: remaining is null on every line, not 0", () => {
    const lines = L.usageLines([{ did_number: "+12125550100", user_uuid: "u-1" }], {}, [{ line: "+12125550100", used: 0, faxes: 2, pages: 9, charged_pages: 9, cost: 0.063 }], null);
    assert.deepEqual([lines[0].remaining, lines[0].charged_pages, lines[0].cost], [null, 9, 0.063]);
});

test("the SMS service's usage answer is read, and an answer with no lines in it is not", () => {
    assert.deepEqual(L.readUsage(claimAnswer({ period: "2026-09", lines: [] })), { period: "2026-09", lines: [] });
    assert.deepEqual(L.readUsage(claimAnswer({ period: "last month", lines: [] })), { period: null, lines: [] });
    for (const bad of [{ period: "2026-09" }, { lines: "none" }, null]) assert.equal(L.readUsage(claimAnswer(bad)), null);
});

test("a period is a month written YYYY-MM", () => {
    for (const good of ["2026-10", "2026-01", "1999-12"]) assert.equal(L.isPeriod(good), true, good);
    for (const bad of ["2026-13", "2026-00", "2026-1", "26-10", "2026-10-01", "", null, 202610]) assert.equal(L.isPeriod(bad), false, String(bad));
    assert.equal(L.currentPeriod(new Date("2026-10-31T23:59:59Z")), "2026-10");
    assert.equal(L.currentPeriod(new Date("2026-11-01T00:00:00Z")), "2026-11");
});

/* =============================================================================
 * 7. Adding a line
 * ========================================================================== */

test("the row of a line added with a licence: the licence carries the number, so its own costs are 0", () => {
    const made = L.lineRow({
        companyUuid: "c-1", siteUuid: "site-1", ownerUuid: "u-2", callerUuid: "u-1", didNumber: "+16145550100",
        order: { id: "order-1", phone_numbers: [{ id: "order-line-1", phone_number: "+16145550100" }] }, carrierId: "3061122464919586658", buyDate: "2026-10-01", renewalDate: "2026-10-31",
    });
    assert.deepEqual(made, {
        company_uuid: "c-1", site_uuid: "site-1", user_uuid: "u-2", created_by: "u-1", did_number: "+16145550100",
        did_country: "United States", did_city: null, did_state: null, did_name: "Fax DID", buy_date: "2026-10-01", renewal_date: "2026-10-31",
        monthly_cost: 0, setup_cost: 0, type: "P", did_type: "L", is_fax_enabled: true, did_order_id: "order-1", did_id: "3061122464919586658",
        package_uuid: null, features: ["fax"], forward_call_actions: null, settings: null, status: "A",
    });
});

test("with nobody named the line is the caller's; the order's own ids are never stored as the number's", () => {
    const order = { id: "order-1", phone_numbers: [{ id: "order-line-1", phone_number: "+16145550100" }] };
    const made = L.lineRow({ companyUuid: "c-1", ownerUuid: "", callerUuid: "u-1", didNumber: "+16145550100", order });
    assert.deepEqual([made.user_uuid, made.created_by, made.did_id, made.did_order_id, made.site_uuid], ["u-1", "u-1", null, "order-1", null]);
    for (const none of [null, undefined, "", "  "]) assert.equal(L.lineRow({ order, carrierId: none }).did_id, null, String(none));
});

test("what was asked for: the three fields of the document, and a reservation id of a sane length", () => {
    assert.deepEqual(L.assignRequest({ did_number: " +16145550100 ", reservation_id: "res-1", assign_to_user_uuid: "u-2" }), { ok: true, didNumber: "+16145550100", reservationId: "res-1", assignee: "u-2" });
    assert.deepEqual(L.assignRequest({}), { ok: true, didNumber: "", reservationId: "", assignee: "" });
    assert.deepEqual(L.assignRequest(null), { ok: true, didNumber: "", reservationId: "", assignee: "" });
    assert.equal(L.assignRequest({ did_number: "+16145550100", reservation_id: "x".repeat(101) }).ok, false);
});

test("what the person is told when the carrier will not supply the number", () => {
    const ours = Object.assign(new Error("The reserved number is no longer available. Please reserve it again."), { name: "TelnyxSearchError", status: 410 });
    assert.deepEqual(L.carrierOrderError(ours), { status: 410, message: "The reserved number is no longer available. Please reserve it again." });
    const theirs = Object.assign(new Error("400 bad"), { status: 400, error: { errors: [{ detail: "The number is no longer available." }] } });
    assert.deepEqual(L.carrierOrderError(theirs), { status: 422, message: "The carrier could not supply that number: The number is no longer available. Your fax licence is still spare - pick another number." });
    assert.equal(L.carrierOrderError(Object.assign(new Error("socket hang up"), {})).status, 502);
    assert.equal(L.carrierOrderError(Object.assign(new Error("boom"), { status: 503 })).status, 502);
});

test("a number that could not be recorded is one line, and one more if it could not be given back", () => {
    const about = { companyUuid: "c-1", didNumber: "+16145550100", carrierId: "129", orderId: "order-1" };
    assert.equal(L.lineNotRecordedLine(Object.assign({ error: new Error("Deadlock found") }, about)),
        "FAX_LINE_NOT_RECORDED company=c-1 number=+16145550100 carrier_id=129 order=order-1 reason=Deadlock found");
    assert.equal(L.lineNotReturnedLine(Object.assign({ error: Object.assign(new Error("403"), { error: { errors: [{ detail: "Not allowed." }] } }) }, about)),
        "FAX_LINE_NOT_RETURNED company=c-1 number=+16145550100 carrier_id=129 order=order-1 reason=Not allowed. - the number is, or will be, at the carrier and is on nobody's account here. Release it in the carrier's portal.");
    assert.match(L.lineNotReturnedLine({ companyUuid: "c-1", didNumber: "+16145550100", orderId: "order-1", notListed: true }),
        /carrier_id=none order=order-1 reason=the carrier does not list the number on the account yet, so there was nothing to release - the order may still deliver it - /);
});

/* =============================================================================
 * 8. Giving a line to somebody else
 * ========================================================================== */

test("reassign: who the line is for must be said - a uuid, or null for nobody", () => {
    assert.deepEqual(L.reassignRequest({ uuid: " did-1 ", assign_to_user_uuid: " u-2 " }), { ok: true, uuid: "did-1", assignee: "u-2" });
    assert.deepEqual(L.reassignRequest({ uuid: "did-1", assign_to_user_uuid: null }), { ok: true, uuid: "did-1", assignee: null });
    const who = { ok: false, status: 422, message: "Say who the line is for: a person's uuid, or null for nobody." };
    for (const body of [{ uuid: "did-1" }, { uuid: "did-1", assign_to_user_uuid: undefined }, { uuid: "did-1", assign_to_user_uuid: "" }, { uuid: "did-1", assign_to_user_uuid: "  " }, { uuid: "did-1", assign_to_user_uuid: 0 }, { uuid: "did-1", assign_to_user_uuid: false }, { uuid: "did-1", assign_to_user_uuid: {} }, { uuid: "did-1", assign_to_user_uuid: "x".repeat(65) }]) {
        assert.deepEqual(L.reassignRequest(body), who, JSON.stringify(body));
    }
    const which = { ok: false, status: 422, message: "Say which fax line: its uuid." };
    for (const body of [null, {}, { uuid: "" }, { uuid: 7, assign_to_user_uuid: null }, { uuid: ["did-1"], assign_to_user_uuid: null }, { uuid: "x".repeat(65), assign_to_user_uuid: null }]) {
        assert.deepEqual(L.reassignRequest(body), which, JSON.stringify(body));
    }
});

test("reassign: only a fax line of the account can be given to somebody", () => {
    assert.deepEqual(L.checkReassignTarget(null), { ok: false, status: 404, message: "That fax line is not on this account." });
    assert.deepEqual(L.checkReassignTarget({ uuid: "did-1", is_fax_enabled: false }), { ok: false, status: 422, message: "That number is not a fax line." });
    assert.deepEqual(L.checkReassignTarget({ uuid: "did-1", is_fax_enabled: 0 }).status, 422);
    for (const yes of [true, 1, "1"]) assert.deepEqual(L.checkReassignTarget({ uuid: "did-1", is_fax_enabled: yes }), { ok: true }, String(yes));
});

test("a fax line is refused as a call number: the account's own in so many words, another company's as a number that is not there", () => {
    assert.equal(L.callNumberRefusal(null, "c-1", null), null, "not a fax line: carry on as before");
    assert.deepEqual(L.callNumberRefusal({ uuid: "did-1", company_uuid: "c-1" }, "c-1", null), { status: 422, message: "A fax line is assigned from its own action, not as a call number." });
    assert.deepEqual(L.callNumberRefusal({ uuid: "did-1", company_uuid: "c-1" }, "c-1", "re-assign"), { status: 422, message: "A fax line is assigned from its own action, not as a call number." });
    assert.deepEqual(L.callNumberRefusal({ uuid: "did-1", company_uuid: "c-2" }, "c-1", null), { status: 422, message: "DID number is already assigned." });
    assert.deepEqual(L.callNumberRefusal({ uuid: "did-1", company_uuid: "c-2" }, "c-1", "re-assign"), { status: 422, message: "DID Number does not found." });
    /* a row with no company on it is nobody's own */
    assert.equal(L.callNumberRefusal({ uuid: "did-1", company_uuid: null }, "", null).message, "DID number is already assigned.");
});

test("a claim the SMS service refused as malformed is known not to have been taken; anything else is not known", () => {
    assert.deepEqual(L.claimRefusal(Object.assign(new Error("Pages must be a whole number from 1 to 1000"), { statusCode: 422 })), { status: 422, message: "Pages must be a whole number from 1 to 1000", known: true });
    for (const error of [Object.assign(new Error("down"), { statusCode: 503 }), Object.assign(new Error("gone"), { statusCode: 404 }), Object.assign(new Error("no"), { statusCode: 403 }), new Error("ECONNREFUSED"), Object.assign(new Error(""), { statusCode: 422 }), null]) {
        assert.deepEqual(L.claimRefusal(error), { status: 503, message: "The fax was not sent: this line's included pages could not be checked. Nothing was charged. Please try again in a moment.", known: false });
    }
});

test("the sentences the document fixes are the document's", () => {
    assert.equal(L.NO_SPARE, "No fax licence is spare.");
    assert.equal(L.RETIRED, "Fax lines are added with a fax licence. Buy a licence, then add the line.");
    assert.equal(L.RELEASE_FIRST, "Release a fax line first.");
    assert.equal(L.ADDON_KEY, "fax");
});
