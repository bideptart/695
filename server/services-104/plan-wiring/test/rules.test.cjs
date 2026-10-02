/* The plan-wiring rules, with no database: node --test test/rules.test.cjs
 *
 *   PLAN_WIRING_HELPER=/path/to/dist/helpers/planWiring.js   tests the installed copy
 *   FAX_LICENCE_HELPER=/path/to/dist/helpers/faxLicence.js   with the installed licence rules
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const P = require(process.env.PLAN_WIRING_HELPER || path.join(__dirname, "..", "planWiring.js"));
const faxLicence = require(process.env.FAX_LICENCE_HELPER || path.join(__dirname, "..", "..", "fax-licence", "faxLicence.js"));

/* =============================================================================
 * W1
 * ========================================================================== */

const MOVE = { requested_plan_uuid: "plan-b", type: "REQUESTED", duration: "1", action_type: "UPGRADE" };

test("NEGATIVE CONTROL W1: type IMMEDIATE is refused whatever else the body says - a plan is changed by paying for it", () => {
    for (const type of ["IMMEDIATE", "immediate", " Immediate "]) {
        for (const rest of [MOVE, { action_type: "CANCEL" }, {}, { requested_plan_uuid: "plan-b", duration: 12, action_type: "DOWNGRADE" }]) {
            assert.deepEqual(P.planChangeAsk(Object.assign({}, rest, { type })), { ok: false, status: 422, message: "A plan is changed by paying for it." }, `${type} ${JSON.stringify(rest)}`);
        }
    }
    assert.equal(P.PLAN_CHANGE_BY_PAYING, "A plan is changed by paying for it.");
});

test("W1: a request for the next billing date is what the portal sends - an upgrade or a downgrade to a plan and a cycle, or a cancellation", () => {
    assert.deepEqual(P.planChangeAsk(MOVE), { ok: true, cancel: false, planUuid: "plan-b", duration: 1 });
    assert.deepEqual(P.planChangeAsk(Object.assign({}, MOVE, { action_type: "DOWNGRADE", duration: 12 })), { ok: true, cancel: false, planUuid: "plan-b", duration: 12 });
    /* a cancellation names no cycle, and its plan is not looked at */
    assert.deepEqual(P.planChangeAsk({ requested_plan_uuid: "plan-a", type: "REQUESTED", action_type: "CANCEL" }), { ok: true, cancel: true });
    /* any other `type` is the same request: nothing is written to the company until the renewal has been paid */
    for (const type of ["REQUESTED", undefined, "", "LATER"]) assert.equal(P.planChangeAsk(Object.assign({}, MOVE, { type })).ok, true, String(type));
});

test("NEGATIVE CONTROL W1: a request the renewal could not act on is refused - no action, an unknown one, no plan, no cycle", () => {
    for (const action_type of [undefined, null, "", "upgrade", "Cancel", "SWITCH", 1, {}]) {
        assert.deepEqual(P.planChangeAsk(Object.assign({}, MOVE, { action_type })), { ok: false, status: 422, message: P.PLAN_CHANGE_UNKNOWN }, String(action_type));
    }
    for (const requested_plan_uuid of [undefined, null, "", "  ", 7, {}, ["plan-b"]]) {
        assert.deepEqual(P.planChangeAsk(Object.assign({}, MOVE, { requested_plan_uuid })), { ok: false, status: 422, message: P.PLAN_NOT_OFFERED }, String(requested_plan_uuid));
    }
    for (const duration of [undefined, null, "", "monthly", 0, -1, 1.5, true, "1.5"]) {
        assert.deepEqual(P.planChangeAsk(Object.assign({}, MOVE, { duration })), { ok: false, status: 422, message: P.PLAN_CYCLE_NOT_PRICED }, String(duration));
    }
    for (const body of [undefined, null, "x", 3]) assert.equal(P.planChangeAsk(body).ok, false);
});

const COSTS = [
    { type: "MONTHLY", discount: 95, discount_price: 1, original_price: 20, discount_enabled: true },
    { type: "YEARLY", discount: 0, discount_price: 0, original_price: 200, discount_enabled: false },
];
const planRow = (extra = {}) => Object.assign({ uuid: "plan-b", status: "A", show_on_pricing: 1, cost: COSTS, deleted_at: null }, extra);

test("W1: a company may ask for a plan that is for sale, or a change of cycle on its own, for a cycle that plan prices", () => {
    assert.deepEqual(P.planRequestRule({ plan: planRow(), ownPlanUuid: "plan-a", cycleLabel: "MONTHLY" }), { ok: true });
    assert.deepEqual(P.planRequestRule({ plan: planRow({ show_on_pricing: true }), ownPlanUuid: "plan-a", cycleLabel: "YEARLY" }), { ok: true });
    /* its own plan, though it is no longer sold */
    assert.deepEqual(P.planRequestRule({ plan: planRow({ uuid: "plan-a", status: "D", show_on_pricing: 0 }), ownPlanUuid: "plan-a", cycleLabel: "YEARLY" }), { ok: true });
    /* the costs as text, as an older row stores them; a plan that is free for the cycle is priced */
    assert.deepEqual(P.planRequestRule({ plan: planRow({ cost: JSON.stringify(COSTS) }), ownPlanUuid: "plan-a", cycleLabel: "MONTHLY" }), { ok: true });
    assert.deepEqual(P.planRequestRule({ plan: planRow({ cost: [{ type: "MONTHLY", original_price: 0 }] }), ownPlanUuid: "plan-a", cycleLabel: "MONTHLY" }), { ok: true });
});

test("NEGATIVE CONTROL W1: a plan that is not sold - hidden, switched off, deleted, not there - cannot be asked for, and nor can a cycle it has no price for", () => {
    const refused = (args, message) => assert.deepEqual(P.planRequestRule(args), { ok: false, status: 422, message }, JSON.stringify(args));
    for (const plan of [null, undefined, planRow({ show_on_pricing: 0 }), planRow({ show_on_pricing: null }), planRow({ status: "D" }), planRow({ status: "" }), planRow({ deleted_at: "2026-09-01" }), planRow({ deleted_at: new Date() })]) {
        refused({ plan, ownPlanUuid: "plan-a", cycleLabel: "MONTHLY" }, "That plan cannot be chosen.");
    }
    /* its own plan, deleted, is not a plan any more */
    refused({ plan: planRow({ uuid: "plan-a", deleted_at: "2026-09-01" }), ownPlanUuid: "plan-a", cycleLabel: "MONTHLY" }, P.PLAN_NOT_OFFERED);
    /* a company with no plan owns none */
    refused({ plan: planRow({ uuid: "", show_on_pricing: 0 }), ownPlanUuid: "", cycleLabel: "MONTHLY" }, P.PLAN_NOT_OFFERED);
    for (const cycleLabel of ["QUARTERLY", "HALF-YEARLY", "UNKNOWN", "", undefined, "monthly"]) refused({ plan: planRow(), ownPlanUuid: "plan-a", cycleLabel }, "That plan has no price for the billing cycle chosen.");
    /* a cycle the renewal has no rule for: only an explicit "no" refuses */
    refused({ plan: planRow({ cost: COSTS.concat([{ type: "QUARTERLY", original_price: 57 }]) }), ownPlanUuid: "plan-a", cycleLabel: "QUARTERLY", renewable: false }, "That billing cycle cannot be chosen.");
    for (const renewable of [true, null, undefined]) assert.deepEqual(P.planRequestRule({ plan: planRow(), ownPlanUuid: "plan-a", cycleLabel: "MONTHLY", renewable }), { ok: true }, String(renewable));
    for (const cost of [null, undefined, "not json", [], [{ type: "MONTHLY" }], [{ type: "MONTHLY", original_price: "" }], [{ type: "MONTHLY", original_price: -1 }], [{ type: "MONTHLY", original_price: "abc" }]]) {
        refused({ plan: planRow({ cost }), ownPlanUuid: "plan-a", cycleLabel: "MONTHLY" }, P.PLAN_CYCLE_NOT_PRICED);
    }
});

/* =============================================================================
 * W2
 * ========================================================================== */

const BOUGHT = { plan_uuid: "plan-a", plan_name: "Standard", type: "MONTHLY", discount: 95, discount_price: 1, original_price: 20, discount_enabled: true };

test("W2: the renewal charges the price a company bought at while it is on that plan and cycle - and the plan's price today once it is not", () => {
    const company = { is_trial: "N", purchase_plan_detail: BOUGHT };
    assert.deepEqual(P.renewalCostChoice(company, "plan-a", 1), { locked: BOUGHT, trial: false });
    assert.deepEqual(P.renewalCostChoice({ is_trial: "N", purchase_plan_detail: JSON.stringify(BOUGHT) }, "plan-a", "1"), { locked: BOUGHT, trial: false }, "stored as text, and the cycle as text");
    /* another plan, another cycle: today's price */
    assert.deepEqual(P.renewalCostChoice(company, "plan-b", 1), { live: true });
    assert.deepEqual(P.renewalCostChoice(company, "plan-a", 12), { live: true });
    /* nothing on record, or nothing readable: today's price */
    for (const detail of [null, undefined, "", "not json", {}, { plan_uuid: "plan-a", type: "MONTHLY", original_price: "abc" }]) {
        assert.deepEqual(P.renewalCostChoice({ is_trial: "N", purchase_plan_detail: detail }, "plan-a", 1), { live: true }, JSON.stringify(detail));
    }
    /* a purchase at no price is still a purchase with a price */
    const free = { plan_uuid: "plan-a", type: "MONTHLY", original_price: 0 };
    assert.deepEqual(P.renewalCostChoice({ is_trial: "N", purchase_plan_detail: free }, "plan-a", 1), { locked: free, trial: false });
});

test("W2: a trial renews at the price it was bought at, whatever plan and cycle it renews onto - as the renewal job has always done", () => {
    assert.deepEqual(P.renewalCostChoice({ is_trial: "Y", purchase_plan_detail: BOUGHT }, "plan-b", 12), { locked: BOUGHT, trial: true });
    assert.deepEqual(P.renewalCostChoice({ is_trial: "Y", purchase_plan_detail: JSON.stringify(BOUGHT) }, "plan-a", 1), { locked: BOUGHT, trial: true });
    /* and a trial's purchase that is not readable text throws, as it did in the job: the company is not charged a guess */
    assert.throws(() => P.renewalCostChoice({ is_trial: "Y", purchase_plan_detail: "not json" }, "plan-a", 1), SyntaxError);
    /* only exactly "Y" is a trial */
    for (const flag of ["y", "N", "", null, undefined, true]) assert.equal(P.renewalCostChoice({ is_trial: flag, purchase_plan_detail: BOUGHT }, "plan-b", 12).live, true, String(flag));
});

test("W2: the six-month cycle is compared under the renewal job's own name for it - kept as the job has it, not as the pricing helper calls it", () => {
    /* what a purchase stores for six months is the pricing helper's word, HALF-YEARLY; the job compares with SIX_MONTH */
    assert.deepEqual(P.renewalCostChoice({ is_trial: "N", purchase_plan_detail: Object.assign({}, BOUGHT, { type: "HALF-YEARLY" }) }, "plan-a", 6), { live: true });
    assert.equal(P.renewalCostChoice({ is_trial: "N", purchase_plan_detail: Object.assign({}, BOUGHT, { type: "SIX_MONTH" }) }, "plan-a", 6).trial, false);
    assert.equal(P.renewalCostChoice({ is_trial: "N", purchase_plan_detail: Object.assign({}, BOUGHT, { type: "QUARTERLY" }) }, "plan-a", 3).trial, false);
    assert.equal(P.renewalCostChoice({ is_trial: "N", purchase_plan_detail: Object.assign({}, BOUGHT, { type: "YEARLY" }) }, "plan-a", 12).trial, false);
});

test("W2: what a seat costs is the discounted price only when the price object says the discount applies; what is not a price is null", () => {
    assert.equal(P.seatCost(BOUGHT), 1);
    assert.equal(P.seatCost(Object.assign({}, BOUGHT, { discount_enabled: false })), 20);
    assert.equal(P.seatCost(Object.assign({}, BOUGHT, { discount_enabled: "true" })), 20, "only the boolean true is the discount, as in CommonHelper.getPlanCost");
    assert.equal(P.seatCost({ original_price: "49.50" }), 49.5);
    assert.equal(P.seatCost({ original_price: 0 }), 0);
    for (const none of [undefined, null, "x", {}, { original_price: "" }, { original_price: "abc" }, { original_price: -5 }, { discount_enabled: true, original_price: 20 }]) assert.equal(P.seatCost(none), null, JSON.stringify(none));
    assert.equal(P.planAmount(20, 3), 60);
    assert.equal(P.planAmount(19.99, 3), 59.97);
    assert.equal(P.planAmount(0, 3), 0);
    /* NEGATIVE CONTROL: no price or no seats is null - never 0 */
    for (const [seat, seats] of [[null, 3], [20, null], [20, 0], [20, 2.5], [-1, 3], [undefined, undefined], ["", 3], [20, ""]]) assert.equal(P.planAmount(seat, seats), null, `${seat} x ${seats}`);
});

/* A stand-in with the shape of helpers/AddonCatalogue.renewalLines (the real one is driven in the patched suites). */
const renewalLines = (rows, months) => {
    const m = Math.max(1, Number(months) || 1);
    const lines = rows.filter((r) => r.status === "ACTIVE" && Number(r.qty) > 0 && Number(r.unit_price) > 0)
        .map((r) => ({ uuid: r.uuid, addon_id: r.addon_id, name: r.name, qty: Number(r.qty), unit_price: Number(r.unit_price), months: m, amount: Number((r.qty * r.unit_price * m).toFixed(2)) }));
    return { lines, sub_total: Number(lines.reduce((t, l) => t + l.amount, 0).toFixed(2)) };
};
const HELD = [
    { uuid: "h-1", addon_id: "ai-copilot", name: "AI Copilot", qty: 3, unit_price: "10.0000", status: "ACTIVE" },
    { uuid: "h-2", addon_id: "fax", name: "Internet fax", qty: 2, unit_price: 0, status: "ACTIVE", included_in_plan: true },
    { uuid: "h-3", addon_id: "compliance", name: "Messaging compliance pack", qty: 1, unit_price: "0.0000", status: "ACTIVE" },
    { uuid: "h-4", addon_id: "room-device", name: "Room and desk devices", qty: 4, unit_price: 8, status: "CANCELLED", ends_at: "2026-10-31" },
];

test("W2: the add-ons in the next bill are what the renewal would charge for - a charged row, an included row at 0, a row held at no price at 0", () => {
    assert.deepEqual(P.nextBillAddons(HELD, 1, renewalLines), {
        addons: [
            { addon_id: "ai-copilot", name: "AI Copilot", qty: 3, unit_price: 10, amount: 30, included: false },
            { addon_id: "fax", name: "Internet fax", qty: 2, unit_price: 0, amount: 0, included: true },
            { addon_id: "compliance", name: "Messaging compliance pack", qty: 1, unit_price: 0, amount: 0, included: false },
        ],
        addons_amount: 30,
    });
    /* a yearly company is charged twelve months of each */
    assert.deepEqual(P.nextBillAddons(HELD, 12, renewalLines).addons[0], { addon_id: "ai-copilot", name: "AI Copilot", qty: 3, unit_price: 10, amount: 360, included: false });
    assert.equal(P.nextBillAddons(HELD, 12, renewalLines).addons_amount, 360);
    assert.deepEqual(P.nextBillAddons([], 1, renewalLines), { addons: [], addons_amount: 0 });
});

test("NEGATIVE CONTROL W2: a row that has been stopped is not in the next bill - it ends with the period and is not charged again", () => {
    const out = P.nextBillAddons(HELD, 1, renewalLines);
    assert.equal(out.addons.some((addon) => addon.addon_id === "room-device"), false);
    assert.equal(P.nextBillAddons([Object.assign({}, HELD[3])], 1, renewalLines).addons.length, 0);
    for (const status of ["ENDED", "", undefined]) assert.equal(P.nextBillAddons([Object.assign({}, HELD[0], { status })], 1, renewalLines).addons.length, 0, String(status));
});

test("NEGATIVE CONTROL W2: a part that cannot be worked out is null, and so is the total - never 0", () => {
    const addons = P.nextBillAddons(HELD, 1, renewalLines);
    assert.deepEqual(P.nextBill(60, addons), { plan_amount: 60, addons: addons.addons, addons_amount: 30, total: 90 });
    assert.deepEqual(P.nextBill(null, addons), { plan_amount: null, addons: addons.addons, addons_amount: 30, total: null });
    assert.deepEqual(P.nextBill(60, null), { plan_amount: 60, addons: null, addons_amount: null, total: null });
    assert.deepEqual(P.nextBill(null, null), { plan_amount: null, addons: null, addons_amount: null, total: null });
    assert.deepEqual(P.nextBill(undefined, { addons: "x" }), { plan_amount: null, addons: null, addons_amount: null, total: null });
    /* a real nothing IS 0: no add-ons held, a free plan, a cancellation */
    assert.deepEqual(P.nextBill(0, { addons: [], addons_amount: 0 }), { plan_amount: 0, addons: [], addons_amount: 0, total: 0 });
    assert.deepEqual(P.nextBill(19.999, { addons: [], addons_amount: 0.004 }), { plan_amount: 20, addons: [], addons_amount: 0, total: 20 });
});

/* =============================================================================
 * W3
 * ========================================================================== */

test("W3: the switches a company's held add-ons carry - the key stored on each row, once each, for rows that are still held", () => {
    const rows = [
        { uuid: "h-1", status: "ACTIVE", entitlement_key: "advance_call_management.access.TRANSCRIPTION" },
        { uuid: "h-2", status: "ACTIVE", entitlement_key: "messages.action.send_fax", unit_price: 0 },
        { uuid: "h-3", status: "ACTIVE", entitlement_key: "messages.action.send_fax" },
        { uuid: "h-4", status: "CANCELLED", entitlement_key: "video.access.LARGE", ends_at: "2099-01-01" },
        { uuid: "h-5", status: "ACTIVE", entitlement_key: null },
        { uuid: "h-6", status: "ACTIVE", entitlement_key: "  " },
    ];
    assert.deepEqual(P.heldSwitchKeys(rows, []), ["advance_call_management.access.TRANSCRIPTION", "messages.action.send_fax", "video.access.LARGE"]);
    assert.deepEqual(P.heldSwitchKeys([], []), []);
    assert.deepEqual(P.heldSwitchKeys(null, null), []);
});

test("NEGATIVE CONTROL W3: a row that has ended, or was stopped and has run out its time, gives its switch to nobody", () => {
    const rows = [
        { uuid: "h-1", status: "ENDED", entitlement_key: "a.b" },
        { uuid: "h-2", status: "CANCELLED", entitlement_key: "c.d", ends_at: "2026-01-01" },
        { uuid: "h-3", status: "FAILED", entitlement_key: "e.f" },
        { uuid: "h-4", status: "ACTIVE", entitlement_key: "g.h" },
    ];
    /* `expired` is AddonCatalogue.expiredAt's answer for the same rows: the stopped rows whose time is up */
    assert.deepEqual(P.heldSwitchKeys(rows, ["h-2"]), ["g.h"]);
    assert.deepEqual(P.heldSwitchKeys(rows, []), ["c.d", "g.h"], "a stopped row still inside its paid time keeps its switch");
    assert.match(P.switchesNotKeptLine({ companyUuid: "c-1", where: "a plan renewal", error: new Error("Lock wait\ntimeout") }), /^ADDON_SWITCHES_NOT_KEPT company=c-1 after=a plan renewal reason=Lock wait timeout - /);
});

/* =============================================================================
 * W4
 * ========================================================================== */

const entry = (extra = {}) => Object.assign({
    uuid: "addon-copilot", addon_key: "ai-copilot", name: "AI Copilot", price: "10.0000", setup_fee: "0.00", per: "seat", max_qty: 500, purchasable: 1, reason: null,
    entitlement_key: "advance_call_management.access.TRANSCRIPTION", grants: { secret_grant: 1 }, status: "A", sort_order: 1,
}, extra);
const faxEntry = (extra = {}) => entry(Object.assign({ uuid: "addon-fax", addon_key: "fax", name: "Internet fax", price: "10.0000", setup_fee: "0.79", per: "number", max_qty: 10, entitlement_key: "messages.action.send_fax", grants: { fax_included_pages: 1000 } }, extra));
const WITH_RATES = { fax_rate_card: true };
const KEYS = ["id", "name", "per", "state", "price", "setup_fee", "purchasable", "reason"];

test("W4: one add-on as one plan sells it - the default, the plan's own price, included, not sold", () => {
    assert.deepEqual(P.planAddonCell(entry(), null, WITH_RATES, faxLicence), { id: "ai-copilot", name: "AI Copilot", per: "seat", state: "ADD_ON", price: 10, setup_fee: 0, purchasable: true, reason: null });
    assert.deepEqual(P.planAddonCell(entry(), { state: "ADD_ON", override_price: "7.5000" }, WITH_RATES, faxLicence), { id: "ai-copilot", name: "AI Copilot", per: "seat", state: "ADD_ON", price: 7.5, setup_fee: 0, purchasable: true, reason: null });
    assert.deepEqual(P.planAddonCell(entry({ setup_fee: "25.00" }), { state: "INCLUDED", override_price: "7.5000" }, WITH_RATES, faxLicence), { id: "ai-copilot", name: "AI Copilot", per: "seat", state: "INCLUDED", price: 0, setup_fee: 0, purchasable: true, reason: null });
    assert.deepEqual(P.planAddonCell(entry(), { state: "NOT_AVAILABLE" }, WITH_RATES, faxLicence), { id: "ai-copilot", name: "AI Copilot", per: "seat", state: "NOT_AVAILABLE", price: 10, setup_fee: 0, purchasable: false, reason: "Not available on your plan." });
    /* a row the catalogue itself does not sell here keeps its own reason */
    assert.deepEqual(P.planAddonCell(entry({ purchasable: 0, reason: "Bought on the Numbers page." }), null, WITH_RATES, faxLicence), { id: "ai-copilot", name: "AI Copilot", per: "seat", state: "ADD_ON", price: 10, setup_fee: 0, purchasable: false, reason: "Bought on the Numbers page." });
});

test("NEGATIVE CONTROL W4: a price that is not set is null - a 0 that is not 'included' is no price, not a free add-on - and for fax it is not for sale", () => {
    const unpriced = P.planAddonCell(entry({ price: "0.0000" }), null, WITH_RATES, faxLicence);
    assert.deepEqual([unpriced.state, unpriced.price], ["ADD_ON", null]);
    /* whether another add-on can be bought is the catalogue card's word, as the back office set it: the cell does not decide it a second time */
    assert.deepEqual([unpriced.purchasable, unpriced.reason], [faxLicence.catalogueCard(entry({ price: "0.0000" }), null, WITH_RATES).purchasable, null]);
    /* the plan's own price is 0: the same */
    assert.equal(P.planAddonCell(entry(), { state: "ADD_ON", override_price: "0.0000" }, WITH_RATES, faxLicence).price, null);
    /* a plan's own price that cannot be read is no price, and the card says it cannot be bought */
    const unreadable = P.planAddonCell(entry(), { state: "ADD_ON", override_price: "abc" }, WITH_RATES, faxLicence);
    assert.deepEqual([unreadable.price, unreadable.purchasable, unreadable.reason], [null, false, "This add-on has no usable price on your plan."]);
    /* a one-off fee alone is something to sell it for */
    const feeOnly = P.planAddonCell(entry({ price: "0.0000", setup_fee: "25.00" }), null, WITH_RATES, faxLicence);
    assert.deepEqual([feeOnly.price, feeOnly.setup_fee, feeOnly.purchasable, feeOnly.reason], [null, 25, true, null]);
    /* and INCLUDED is the one way to say free */
    assert.deepEqual([P.planAddonCell(entry({ price: "0.0000" }), { state: "INCLUDED" }, WITH_RATES, faxLicence).price, P.planAddonCell(entry({ price: "0.0000" }), { state: "INCLUDED" }, WITH_RATES, faxLicence).purchasable], [0, true]);
    /* fax: "no price yet" is not for sale, in the licence's own words */
    const fax = P.planAddonCell(faxEntry({ price: "0.0000", setup_fee: "0.00" }), null, WITH_RATES, faxLicence);
    assert.deepEqual([fax.price, fax.purchasable, fax.reason], [null, false, "Fax licences have no price yet."]);
    assert.equal(fax.reason, faxLicence.licenceConfig(faxEntry({ price: "0.0000", setup_fee: "0.00" }), null, WITH_RATES).reason);
});

test("W4: for fax, a plan with no fax rate card is NOT_AVAILABLE with the licence's own sentence - whatever the plan's override says", () => {
    const NO_RATES = { fax_rate_card: false };
    for (const override of [null, { state: "ADD_ON", override_price: "4.0000" }, { state: "INCLUDED" }]) {
        const cell = P.planAddonCell(faxEntry(), override, NO_RATES, faxLicence);
        assert.deepEqual([cell.state, cell.purchasable, cell.reason], ["NOT_AVAILABLE", false, "Fax is not available on your plan yet."], JSON.stringify(override));
        assert.equal(cell.reason, faxLicence.licenceConfig(faxEntry(), override, NO_RATES).reason, "the same sentence POST /api/fax/licence answers with");
    }
    /* with a rate card it is sold as the plan says */
    assert.deepEqual(P.planAddonCell(faxEntry(), null, WITH_RATES, faxLicence), { id: "fax", name: "Internet fax", per: "number", state: "ADD_ON", price: 10, setup_fee: 0.79, purchasable: true, reason: null });
    /* and another add-on is not touched by the plan's fax rates */
    assert.equal(P.planAddonCell(entry(), null, NO_RATES, faxLicence).state, "ADD_ON");
});

test("NEGATIVE CONTROL W4: nothing internal is in the answer - no switch name, no grants, no ids - for any state", () => {
    for (const override of [null, { state: "ADD_ON", override_price: "7.5000" }, { state: "INCLUDED" }, { state: "NOT_AVAILABLE" }]) {
        for (const row of [entry(), faxEntry()]) {
            const cell = P.planAddonCell(row, override, WITH_RATES, faxLicence);
            assert.deepEqual(Object.keys(cell), KEYS);
            const said = JSON.stringify(cell);
            for (const secret of ["entitlement", "TRANSCRIPTION", "send_fax", "grant", "addon-copilot", "addon-fax", "max_qty", "sort_order"]) assert.equal(said.includes(secret), false, `${secret} in ${said}`);
        }
    }
});

test("W4: a plan's add-ons are every catalogue row handed in, in the order handed in, each with that plan's own override", () => {
    const entries = [entry({ sort_order: 1 }), faxEntry({ sort_order: 2 }), entry({ uuid: "addon-rooms", addon_key: "room-device", name: "Room and desk devices", price: "8.0000", per: "device", sort_order: 3 })];
    const overrides = [{ addon_uuid: "addon-copilot", plan_uuid: "plan-a", state: "INCLUDED" }, { addon_uuid: "addon-rooms", plan_uuid: "plan-a", state: "ADD_ON", override_price: "5.0000" }];
    const cells = P.planAddons(entries, overrides, { uuid: "plan-a", fax_rate_card_uuid: "" }, faxLicence);
    assert.deepEqual(cells.map((cell) => [cell.id, cell.state, cell.price]), [["ai-copilot", "INCLUDED", 0], ["fax", "NOT_AVAILABLE", 10], ["room-device", "ADD_ON", 5]]);
    assert.deepEqual(P.planAddons(entries, [], { uuid: "plan-b", fax_rate_card_uuid: "card-1" }, faxLicence).map((cell) => [cell.id, cell.state, cell.price]), [["ai-copilot", "ADD_ON", 10], ["fax", "ADD_ON", 10], ["room-device", "ADD_ON", 8]]);
    assert.deepEqual(P.planAddons([], overrides, { uuid: "plan-a" }, faxLicence), []);
    assert.deepEqual(P.planAddons(null, null, null, faxLicence), []);
});
