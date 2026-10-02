/* Plans and add-ons, wired through - on the patched default-api files, loaded
 * from a dist/ tree:
 *
 *   PLAN_WIRING_DIST=/path/to/dist node --test test/patched-plans.test.cjs
 *
 * Real, from the tree under test:
 *   controllers/PlanController              the plan list, and the plan-change request
 *   controllers/UserController              POST /api/user/current-plan-detail
 *   controllers/CronController.renewPlanCron   THE RENEWAL JOB ITSELF - so that "the next
 *   helpers/AddonRenewal                       bill shown is what the renewal charges" is
 *   helpers/CommonHelper                       tested against the renewal, not against a
 *                                              copy of its rule
 *   controllers/Stripe/PaymentController    the payment webhook's renewal and upgrade branches
 *   controllers/Admin/CompanyOpsController  the back office moving a company to another plan
 *   controllers/CompanyAddonController      GET /api/company-addon/catalogue
 *   helpers/PlanEntitlementGuard, helpers/AddonCatalogue, helpers/faxLicence*, helpers/planWiring*
 *
 * Stand-ins (./worldp.cjs): the tables, the payments provider (it records what
 * it was asked to charge, and its tax service adds nothing), the notification
 * path.
 */
const test = require("node:test");
const assert = require("node:assert/strict");

const W = require("./worldp.cjs");
const { world, reset, res, at, catchErrors, heldRow, faxEntry, otherEntry, planRow, instance, allLines, withEnv, COSTS, COMPANY, OTHER_COMPANY, ADMIN, COLLEAGUE, PLAN, OTHER_PLAN } = W;

const PlanController = require(at("controllers/PlanController.js")).default;
const plans = new PlanController();
const UserController = require(at("controllers/UserController.js")).default;
const users = new UserController();
const CronController = require(at("controllers/CronController.js")).default;
const cron = new CronController();
const PaymentController = require(at("controllers/Stripe/PaymentController.js")).default;
const payments = new PaymentController();
const { CompanyOpsController } = require(at("controllers/Admin/CompanyOpsController.js"));
const CompanyAddonController = require(at("controllers/CompanyAddonController.js")).default;
const addons = new CompanyAddonController();
const store = require(at("helpers/faxLicenceStore.js"));
const wiring = require(at("helpers/planWiringStore.js"));
const guard = require(at("helpers/PlanEntitlementGuard.js"));

const call = async (handler, request = {}, auth = {}) => {
    const out = res();
    await catchErrors(handler)(Object.assign({ auth: Object.assign({ company_uuid: COMPANY, uuid: ADMIN, email: "ada@example.com", domain: "mcm_test", extension: 1001 }, auth), params: {}, body: {}, headers: {}, query: {} }, request), out);
    return out;
};
const answer = (out) => [out.statusCode, out.body];
const quiet = async (work) => { let result; await allLines(async () => { result = await work(); }); return result; };
const HIDDEN = "p0000000-0000-4000-8000-000000000009";
const start = () => {
    reset();
    world.plans.push(planRow({ uuid: HIDDEN, plan_name: "Enterprise", show_on_pricing: 0, sort_order: 9, cost: COSTS().map((cost) => Object.assign(cost, { original_price: 1 })) }));
};

/* =============================================================================
 * W1. A plan is changed by paying for it
 * ========================================================================== */

const changeRequest = (body, auth) => call(plans.changePlanRequest, { body }, auth);
const companyPlan = () => [world.company.plan_uuid, world.company.plan_duration];

test("NEGATIVE CONTROL W1: POST /api/plan/change/request with type IMMEDIATE changes nothing and answers 422 - for any plan, any cycle, anybody", async () => {
    for (const body of [
        { requested_plan_uuid: OTHER_PLAN, type: "IMMEDIATE", duration: 12 },
        { requested_plan_uuid: HIDDEN, type: "IMMEDIATE", duration: "1", action_type: "UPGRADE" },
        { requested_plan_uuid: "no-such-plan", type: "IMMEDIATE" },
        { type: "IMMEDIATE", action_type: "CANCEL" },
        { requested_plan_uuid: OTHER_PLAN, type: "immediate", duration: 12, action_type: "UPGRADE" },
    ]) {
        start();
        const out = await quiet(() => changeRequest(body));
        assert.deepEqual(answer(out), [422, { success: false, message: "A plan is changed by paying for it." }], JSON.stringify(body));
        assert.deepEqual(companyPlan(), [PLAN, 1], "the company is on the plan and the cycle it was on");
        assert.deepEqual([world.requests, world.notices], [[], []], "nothing is stored for later either, and nobody is told anything");
    }
});

test("NEGATIVE CONTROL W1: the statement that wrote a company's plan without a payment is no longer in the file", () => {
    const src = require("node:fs").readFileSync(at("controllers/PlanController.js"), "utf8");
    const handler = src.slice(src.indexOf("    changePlanRequest(req, res) {"), src.indexOf("    cancelPlanRequest(req, res) {"));
    assert.equal(/Company_1\.default\.update\(/.test(handler), false, "the handler writes nothing to the company");
    assert.equal(/plan_uuid: requested_plan_uuid,\s*plan_duration: duration/.test(handler.replace(/RequestPlan_1\.default\.(create|update)\(\{[\s\S]*?\}\)/g, "")), false);
});

test("W1: what the portal sends still works - a move at the next billing date is stored, the company is not touched, and it is told", async () => {
    start();
    const out = await quiet(() => changeRequest({ requested_plan_uuid: OTHER_PLAN, type: "REQUESTED", duration: "12", action_type: "UPGRADE" }));
    assert.deepEqual(answer(out), [200, { success: true, data: { message: "Success" } }]);
    assert.deepEqual(companyPlan(), [PLAN, 1]);
    assert.equal(world.requests.length, 1);
    assert.deepEqual([world.requests[0].company_uuid, world.requests[0].plan_uuid, world.requests[0].type, world.requests[0].duration, world.requests[0].status, world.requests[0].action_type], [COMPANY, OTHER_PLAN, "REQUESTED", "12", "P", "UPGRADE"]);
    assert.equal(world.notices.length, 1);
    /* asked again: the one pending request is replaced, not doubled */
    await quiet(() => changeRequest({ requested_plan_uuid: OTHER_PLAN, type: "REQUESTED", duration: "1", action_type: "DOWNGRADE" }));
    assert.deepEqual([world.requests.length, world.requests[0].duration, world.requests[0].action_type], [1, "1", "DOWNGRADE"]);
    /* a cancellation, as the portal sends it: its own plan, no cycle */
    start();
    assert.equal((await quiet(() => changeRequest({ requested_plan_uuid: PLAN, type: "REQUESTED", action_type: "CANCEL" }))).statusCode, 200);
    assert.deepEqual([world.requests.length, world.requests[0].action_type], [1, "CANCEL"]);
    /* a change of cycle on its own plan, though that plan is no longer sold */
    start();
    world.plans[0].show_on_pricing = 0; world.plans[0].status = "D";
    assert.equal((await quiet(() => changeRequest({ requested_plan_uuid: PLAN, type: "REQUESTED", duration: 12, action_type: "UPGRADE" }))).statusCode, 200);
});

test("NEGATIVE CONTROL W1: a plan that is not for sale cannot be asked for at the next billing date - nor a cycle the plan has no price for", async () => {
    const refused = async (body, message, prepare) => {
        start();
        if (prepare) prepare();
        const out = await quiet(() => changeRequest(Object.assign({ type: "REQUESTED", duration: "1", action_type: "UPGRADE" }, body)));
        assert.deepEqual(answer(out), [422, { success: false, message }], JSON.stringify(body));
        assert.deepEqual([world.requests, world.notices, companyPlan()], [[], [], [PLAN, 1]]);
    };
    await refused({ requested_plan_uuid: HIDDEN }, "That plan cannot be chosen.");
    await refused({ requested_plan_uuid: "no-such-plan" }, "That plan cannot be chosen.");
    await refused({ requested_plan_uuid: OTHER_PLAN }, "That plan cannot be chosen.", () => { world.plans[1].status = "D"; });
    await refused({ requested_plan_uuid: OTHER_PLAN }, "That plan cannot be chosen.", () => { world.plans[1].deleted_at = new Date(); });
    await refused({}, "That plan cannot be chosen.");
    /* six months: the renewal's own pricing has no name for it that a plan's prices carry */
    await refused({ requested_plan_uuid: OTHER_PLAN, duration: "6" }, "That plan has no price for the billing cycle chosen.");
    await refused({ requested_plan_uuid: OTHER_PLAN, duration: "2" }, "That plan has no price for the billing cycle chosen.");
    /* three months: priced, but the renewal has no rule for how far it runs - the company would be due again the next night */
    await refused({ requested_plan_uuid: OTHER_PLAN, duration: "3" }, "That billing cycle cannot be chosen.");
    await refused({ requested_plan_uuid: OTHER_PLAN, duration: "12" }, "That plan has no price for the billing cycle chosen.", () => { world.plans[1].cost = world.plans[1].cost.filter((cost) => cost.type !== "YEARLY"); });
    await refused({ requested_plan_uuid: OTHER_PLAN, action_type: "SWITCH" }, "Say whether this is an upgrade, a downgrade or a cancellation.");
    await refused({ requested_plan_uuid: OTHER_PLAN, action_type: undefined }, "Say whether this is an upgrade, a downgrade or a cancellation.");
});

test("W1: the cycles a request may name are the ones the payment webhook's own date function moves a plan forward by", () => {
    assert.deepEqual([1, 3, 6, 12].map((months) => wiring.renewalExtends(months)), [true, false, false, true]);
    /* the test world's copy of that function is the real file's, word for word */
    const real = require("node:fs").readFileSync(at("controllers/BaseController.js"), "utf8");
    const Base = require(at("controllers/BaseController.js")).default;
    const body = (text) => text.slice(text.indexOf("{") + 1, text.lastIndexOf("}")).split("\n").map((line) => line.trim()).filter(Boolean).join("\n");
    const fromFile = real.slice(real.indexOf("    calculateExpirationDate(plan_duration) {"), real.indexOf("    calculateExpirationDateNew("));
    assert.equal(body(Base.prototype.calculateExpirationDate.toString()), body(fromFile));
});

/* =============================================================================
 * W4. The plan list says how each plan sells each add-on
 * ========================================================================== */

const NO_RATES = "p0000000-0000-4000-8000-000000000003";
const fixture = () => {
    start();
    world.plans.push(planRow({ uuid: NO_RATES, plan_name: "Basic", sort_order: 3, fax_rate_card_uuid: null }));
    world.catalogue = [
        faxEntry({ sort_order: 10 }),
        otherEntry({ sort_order: 1 }),
        otherEntry({ uuid: "addon-rooms", addon_key: "room-device", name: "Room and desk devices", price: "8.0000", per: "device", entitlement_key: null, sort_order: 2 }),
        otherEntry({ uuid: "addon-unpriced", addon_key: "unpriced", name: "Not priced yet", price: "0.0000", setup_fee: "0.00", entitlement_key: null, sort_order: 3 }),
        otherEntry({ uuid: "addon-fee", addon_key: "fee-only", name: "One-off fee only", price: "0.0000", setup_fee: "25.00", entitlement_key: null, sort_order: 4 }),
        otherEntry({ uuid: "addon-numbers", addon_key: "toll-free", name: "Toll-free number", price: "12.0000", purchasable: 0, reason: "Bought on the Numbers page, where the number itself is chosen.", entitlement_key: null, sort_order: 5 }),
        otherEntry({ uuid: "addon-off", addon_key: "switched-off", name: "Switched off", status: "D", sort_order: 6 }),
    ].sort((a, b) => a.sort_order - b.sort_order);
    const over = (addon_uuid, plan_uuid, state, override_price = null) => instance({ uuid: `o-${world.overrides.length + 1}`, addon_uuid, plan_uuid, state, override_price });
    world.overrides = [];
    for (const row of [
        ["addon-copilot", PLAN, "INCLUDED"], ["addon-fax", PLAN, "ADD_ON", "4.0000"], ["addon-rooms", PLAN, "NOT_AVAILABLE"], ["addon-unpriced", PLAN, "ADD_ON", "3.0000"],
        ["addon-copilot", OTHER_PLAN, "ADD_ON", "7.5000"], ["addon-fax", OTHER_PLAN, "INCLUDED"], ["addon-rooms", OTHER_PLAN, "ADD_ON", "0.0000"], ["addon-fee", OTHER_PLAN, "INCLUDED"],
        ["addon-copilot", NO_RATES, "NOT_AVAILABLE"], ["addon-fax", NO_RATES, "ADD_ON", "2.0000"], ["addon-numbers", NO_RATES, "INCLUDED"], ["addon-rooms", NO_RATES, "ADD_ON", "-1.0000"],
        ["addon-off", PLAN, "INCLUDED"], ["addon-copilot", HIDDEN, "INCLUDED"],
    ]) world.overrides.push(over(...row));
};
const planList = async (request = {}) => { const out = await call(plans.list, request, {}); assert.equal(out.statusCode, 200, JSON.stringify(out.body)); return out.body.data.result; };
const CELL_KEYS = ["id", "name", "per", "state", "price", "setup_fee", "purchasable", "reason"];

test("W4: each plan in GET /api/plan/list says how IT sells every add-on on sale, in the catalogue's order", async () => {
    fixture();
    const list = await planList();
    assert.deepEqual(list.rows.map((row) => row.uuid), [PLAN, OTHER_PLAN, NO_RATES], "what is for sale, as before - the hidden plan is not listed");
    assert.deepEqual([list.total, list.page, list.totalPages], [3, 1, 1]);
    for (const row of list.rows) {
        assert.deepEqual(row.addons.map((cell) => cell.id), ["ai-copilot", "room-device", "unpriced", "fee-only", "toll-free", "fax"], "every row with status A, in order; the one switched off is not there");
        for (const cell of row.addons) assert.deepEqual(Object.keys(cell), CELL_KEYS);
    }
    const cells = (uuid) => Object.fromEntries(list.rows.find((row) => row.uuid === uuid).addons.map((cell) => [cell.id, [cell.state, cell.price, cell.setup_fee, cell.purchasable, cell.reason]]));
    assert.deepEqual(cells(PLAN), {
        "ai-copilot": ["INCLUDED", 0, 0, true, null],
        "room-device": ["NOT_AVAILABLE", 8, 0, false, "Not available on your plan."],
        "unpriced": ["ADD_ON", 3, 0, true, null],
        "fee-only": ["ADD_ON", null, 25, true, null],
        "toll-free": ["ADD_ON", 12, 0, false, "Bought on the Numbers page, where the number itself is chosen."],
        "fax": ["ADD_ON", 4, 0, true, null],
    });
    assert.deepEqual(cells(OTHER_PLAN), {
        "ai-copilot": ["ADD_ON", 7.5, 0, true, null],
        "room-device": ["ADD_ON", null, 0, true, null],
        "unpriced": ["ADD_ON", null, 0, true, null],
        "fee-only": ["INCLUDED", 0, 0, true, null],
        "toll-free": ["ADD_ON", 12, 0, false, "Bought on the Numbers page, where the number itself is chosen."],
        "fax": ["INCLUDED", 0, 0, true, null],
    });
    assert.deepEqual(cells(NO_RATES), {
        "ai-copilot": ["NOT_AVAILABLE", 10, 0, false, "Not available on your plan."],
        /* the plan's own price is not a price: no price is shown, and it cannot be bought */
        "room-device": ["ADD_ON", null, 0, false, "This add-on has no usable price on your plan."],
        "unpriced": ["ADD_ON", null, 0, true, null],
        "fee-only": ["ADD_ON", null, 25, true, null],
        "toll-free": ["INCLUDED", 0, 0, false, "Bought on the Numbers page, where the number itself is chosen."],
        "fax": ["NOT_AVAILABLE", 2, 0, false, "Fax is not available on your plan yet."],
    });
    /* every other field of a plan row is as it was */
    assert.deepEqual([list.rows[0].plan_name, list.rows[0].cost, list.rows[0].fax_rate_card_uuid], ["Standard", COSTS(), "rate-card-1"]);
});

test("NEGATIVE CONTROL W4: for every plan x add-on, the plan list's cell is what GET /api/company-addon/catalogue answers a company on that plan", async () => {
    fixture();
    const list = await planList();
    let compared = 0;
    for (const row of list.rows) {
        world.company.plan_uuid = row.uuid;
        const out = await call(addons.catalogue, {}, { plan_uuid: row.uuid });
        assert.equal(out.statusCode, 200, JSON.stringify(out.body));
        const cards = out.body.data.result.addons;
        assert.deepEqual(cards.map((card) => card.id), row.addons.map((cell) => cell.id), `${row.plan_name}: the same add-ons, in the same order`);
        for (const card of cards) {
            const cell = row.addons.find((one) => one.id === card.id);
            const where = `${row.plan_name} x ${card.id}`;
            /* the same name, unit, whether it can be bought, and why not */
            assert.deepEqual([cell.name, cell.per, cell.purchasable, cell.reason], [card.name, card.per, card.purchasable, card.reason], where);
            /* the same price - except that a price that is not set is said as null, not as 0, and one the
               plan gives that is not a price is null too (the card then shows the catalogue's and refuses the sale) */
            const noUsablePrice = card.reason === "This add-on has no usable price on your plan.";
            assert.equal(cell.price, card.included ? 0 : (card.price > 0 && !noUsablePrice ? card.price : null), where);
            assert.equal(cell.setup_fee, card.setup_fee, where);
            /* INCLUDED is the card's `included`; the one exception is fax on a plan with no fax rates, which is NOT_AVAILABLE */
            if (cell.state === "INCLUDED") assert.equal(card.included, true, where);
            else if (card.included) assert.deepEqual([card.id, cell.state, row.uuid], ["fax", "NOT_AVAILABLE", NO_RATES], where);
            if (cell.state === "NOT_AVAILABLE") assert.equal(card.purchasable, false, where);
            compared += 1;
        }
    }
    assert.equal(compared, 18, "three plans, six add-ons");
});

test("W4: the catalogue is read once and every plan's overrides in ONE query - not one per plan", async () => {
    fixture();
    const Catalogue = require(at("models/AddonCatalogueEntry.js")).default;
    const Overrides = require(at("models/AddonPlanOverride.js")).default;
    const real = { catalogue: Catalogue.findAll, overrides: Overrides.findAll };
    const asked = { catalogue: [], overrides: [] };
    Catalogue.findAll = async (options) => { asked.catalogue.push(options); return real.catalogue(options); };
    Overrides.findAll = async (options) => { asked.overrides.push(options); return real.overrides(options); };
    try {
        await planList();
    } finally {
        Catalogue.findAll = real.catalogue; Overrides.findAll = real.overrides;
    }
    assert.equal(asked.catalogue.length, 1);
    assert.deepEqual(asked.catalogue[0].where, { status: "A" });
    assert.equal(asked.overrides.length, 1);
    assert.deepEqual(asked.overrides[0].where, { plan_uuid: [PLAN, OTHER_PLAN, NO_RATES], addon_uuid: ["addon-copilot", "addon-rooms", "addon-unpriced", "addon-fee", "addon-numbers", "addon-fax"] });
});

test("NEGATIVE CONTROL W4: nothing internal reaches a signed-out reader - no switch names, no grants, no catalogue ids, no overrides", async () => {
    fixture();
    const list = await planList({ headers: {} });
    const said = JSON.stringify(list.rows.map((row) => row.addons));
    for (const secret of ["entitlement", "TRANSCRIPTION", "send_fax", "grants", "fax_included_pages", "addon-copilot", "addon-fax", "override", "max_qty", "sort_order", "\"uuid\""]) {
        assert.equal(said.includes(secret), false, secret);
    }
});

test("W4: if the add-ons cannot be read the plan list is still answered, with addons null - the pricing page does not go blank", async () => {
    fixture();
    const Catalogue = require(at("models/AddonCatalogueEntry.js")).default;
    const real = Catalogue.findAll;
    Catalogue.findAll = async () => { throw new Error("Table 'addon_catalogue' doesn't exist"); };
    let list;
    let lines;
    try {
        lines = await allLines(async () => { list = await planList(); });
    } finally {
        Catalogue.findAll = real;
    }
    assert.deepEqual(list.rows.map((row) => [row.uuid, row.addons]), [[PLAN, null], [OTHER_PLAN, null], [NO_RATES, null]]);
    assert.equal(lines.filter((line) => /^PLAN_LIST_ADDONS_UNREAD reason=Table 'addon_catalogue' doesn't exist/.test(line)).length, 1);
    /* no plans, no questions asked */
    start();
    world.plans = [];
    assert.deepEqual((await planList()).rows, []);
});

/* =============================================================================
 * W2. The next bill a company is shown is what the renewal will charge
 * ========================================================================== */

const TODAY = W.TODAY;
const BOUGHT = { plan_uuid: PLAN, plan_name: "Standard", type: "MONTHLY", discount: 95, discount_price: 1, original_price: 20, discount_enabled: true };
const detail = async () => {
    const out = await call(users.userCurrentPlanDetail, {});
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    return out.body.data.result;
};
/* The renewal job, run for real: what it asked the payments provider to charge. */
const renewal = async () => {
    world.company.plan_expiration_date = TODAY;
    world.payments = [];
    await allLines(() => cron.renewPlanCron());
    const plan = world.payments.find((payment) => payment.metadata.triggered_by === "plan_renew") || null;
    const addon = world.payments.find((payment) => payment.metadata.triggered_by === "addon_renew") || null;
    return {
        plan, addon,
        planCharge: plan ? plan.cents / 100 : null,
        addonCharge: addon ? addon.cents / 100 : 0,
        addonLines: addon ? JSON.parse(addon.metadata.addon_lines).map((line) => [line.addon_id, line.qty, line.unit_price, line.amount]) : [],
    };
};
const charged = (bill) => bill.addons.filter((addon) => addon.amount > 0).map((addon) => [addon.addon_id, addon.qty, addon.unit_price, addon.amount]);
/* The answer first, then the job: they must agree. */
const shownThenCharged = async () => {
    const shown = await detail();
    const job = await renewal();
    assert.equal(shown.next_bill.plan_amount, job.planCharge, "the plan's part of the next bill is what the renewal job charges for the plan");
    assert.equal(shown.next_billing_details.next_billing_amount, job.planCharge, "and so is the figure that was already there");
    assert.equal(shown.next_bill.addons_amount, job.addonCharge, "the add-ons' part is what the job charges for add-ons");
    assert.deepEqual(charged(shown.next_bill), job.addonLines, "line for line");
    assert.equal(shown.next_bill.total, Number((job.planCharge + job.addonCharge).toFixed(2)));
    return { shown, job };
};
const copilot = (extra = {}) => heldRow(Object.assign({ addon_id: "ai-copilot", name: "AI Copilot", qty: 3, unit_price: "10.0000", per: "seat", entitlement_key: "advance_call_management.access.TRANSCRIPTION" }, extra));
const faxLicences = (extra = {}) => heldRow(Object.assign({ addon_id: "fax", name: "Internet fax", qty: 2, unit_price: "10.0000", per: "number", entitlement_key: "messages.action.send_fax" }, extra));

test("NEGATIVE CONTROL W2: a company that bought at a discount is shown what the renewal will charge - the price it bought at - not the plan's price today times its seats", async () => {
    start();
    world.company.purchase_plan_detail = BOUGHT;
    world.plans[0].cost[0].original_price = 25;           // the plan has been repriced since
    const { shown, job } = await shownThenCharged();
    assert.equal(job.planCharge, 3, "three seats at the $1 it bought at");
    assert.deepEqual(shown.next_billing_details, { original_price: 1, next_billing_amount: 3, next_billing_date: shown.next_billing_details.next_billing_date });
    assert.deepEqual(shown.next_bill, { plan_amount: 3, addons: [], addons_amount: 0, total: 3 });
    assert.notEqual(shown.next_billing_details.next_billing_amount, 75, "what it used to say: today's price times the seats");
});

test("W2: a purchase with no discount, on the same plan and cycle, renews at the price it was bought at - a later change of the plan's price does not reach it", async () => {
    start();
    world.company.purchase_plan_detail = Object.assign({}, BOUGHT, { discount_enabled: false });
    world.plans[0].cost[0].original_price = 25;
    const { shown, job } = await shownThenCharged();
    assert.deepEqual([job.planCharge, shown.next_billing_details.original_price], [60, 20]);
});

test("W2: a company that has changed plan or cycle since it bought, or has no purchase on record, is shown the plan's price today - as the job charges it", async () => {
    for (const bought of [Object.assign({}, BOUGHT, { plan_uuid: OTHER_PLAN }), Object.assign({}, BOUGHT, { type: "YEARLY" }), null]) {
        start();
        world.company.purchase_plan_detail = bought || { plan_uuid: PLAN, type: "MONTHLY" };   // the handler itself needs a plan to name
        if (!bought) world.company.purchase_plan_detail.original_price = "not a price";
        world.plans[0].cost[0].original_price = 25;
        const { shown, job } = await shownThenCharged();
        assert.deepEqual([job.planCharge, shown.next_bill.plan_amount, shown.next_billing_details.original_price], [75, 75, 25], JSON.stringify(bought));
    }
});

test("W2: seats waiting to be given up are not charged for, by the job or in the answer", async () => {
    start();
    world.company.purchase_plan_detail = Object.assign({}, BOUGHT, { discount_enabled: false });
    world.company.licenses = 5;
    world.licences = [{ user_uuid: ADMIN, is_license_revoked: 0 }, { user_uuid: COLLEAGUE, is_license_revoked: 0 }, { user_uuid: null, is_license_revoked: 0 }, { user_uuid: null, is_license_revoked: 1 }, { user_uuid: "u-gone", is_license_revoked: 1 }];
    const shown = await detail();
    assert.deepEqual([shown.license_detail.payable_licenses, shown.next_bill.plan_amount], [3, 60]);
    /* the job takes the two seats off the company before it charges: three seats are what it has when it prices */
    world.company.licenses = 3;
    assert.equal((await renewal()).planCharge, 60);
});

test("W2: the add-ons a company holds are in the next bill as the renewal charges them - and the total is the two charges together", async () => {
    start();
    world.company.purchase_plan_detail = Object.assign({}, BOUGHT, { discount_enabled: false });
    world.held = [copilot(), faxLicences({ unit_price: "4.0000" }), faxLicences({ qty: 1, unit_price: "0.0000" }), copilot({ qty: 5, status: "CANCELLED", ends_at: TODAY }), copilot({ qty: 7, status: "ENDED" })];
    const { shown, job } = await shownThenCharged();
    assert.deepEqual(shown.next_bill, {
        plan_amount: 60,
        addons: [
            { addon_id: "ai-copilot", name: "AI Copilot", qty: 3, unit_price: 10, amount: 30, included: false },
            { addon_id: "fax", name: "Internet fax", qty: 2, unit_price: 4, amount: 8, included: false },
            /* held at no price and not included in the plan: kept, and charged nothing */
            { addon_id: "fax", name: "Internet fax", qty: 1, unit_price: 0, amount: 0, included: false },
        ],
        addons_amount: 38,
        total: 98,
    });
    assert.equal(job.addonCharge, 38);
});

test("NEGATIVE CONTROL W2: an add-on the plan INCLUDES is in the next bill at 0 and included - and a stopped one that ends with the period is not in it at all", async () => {
    start();
    world.company.purchase_plan_detail = Object.assign({}, BOUGHT, { discount_enabled: false });
    world.overrides = [instance({ uuid: "o-1", addon_uuid: "addon-copilot", plan_uuid: PLAN, state: "INCLUDED", override_price: null })];
    world.held = [copilot(), faxLicences(), copilot({ qty: 5, status: "CANCELLED", ends_at: TODAY })];
    const { shown, job } = await shownThenCharged();
    assert.deepEqual(shown.next_bill.addons, [
        { addon_id: "ai-copilot", name: "AI Copilot", qty: 3, unit_price: 0, amount: 0, included: true },
        { addon_id: "fax", name: "Internet fax", qty: 2, unit_price: 10, amount: 20, included: false },
    ]);
    assert.deepEqual([shown.next_bill.addons_amount, job.addonCharge, shown.next_bill.total], [20, 20, 80]);
});

test("W2 and W3: a plan asked for at the next billing date - the answer and the job both price the NEW plan, its cycle, and what the NEW plan includes", async () => {
    start();
    world.company.purchase_plan_detail = BOUGHT;
    world.requests = [{ uuid: "request-1", company_uuid: COMPANY, plan_uuid: OTHER_PLAN, type: "REQUESTED", duration: "12", status: "P", action_type: "UPGRADE" }];
    /* the plan it is LEAVING charges for the copilot and includes fax; the plan it is moving TO includes the copilot and charges for fax */
    world.overrides = [
        instance({ uuid: "o-1", addon_uuid: "addon-fax", plan_uuid: PLAN, state: "INCLUDED", override_price: null }),
        instance({ uuid: "o-2", addon_uuid: "addon-copilot", plan_uuid: OTHER_PLAN, state: "INCLUDED", override_price: null }),
    ];
    world.held = [copilot(), faxLicences({ unit_price: "4.0000" })];
    const { shown, job } = await shownThenCharged();
    assert.equal(job.plan.metadata.plan_uuid, OTHER_PLAN);
    assert.deepEqual([job.planCharge, shown.next_billing_details.original_price], [1200, 400], "three seats of the new plan for a year, at its price today");
    assert.deepEqual(shown.next_bill.addons, [
        { addon_id: "ai-copilot", name: "AI Copilot", qty: 3, unit_price: 0, amount: 0, included: true },
        { addon_id: "fax", name: "Internet fax", qty: 2, unit_price: 4, amount: 96, included: false },
    ]);
    assert.deepEqual(job.addonLines, [["fax", 2, 4, 96]], "NEGATIVE CONTROL W3: the copilot, which the NEW plan includes, is not charged on the word of the plan being left - and fax, which only the old plan included, is");
});

test("W2: a cancellation asked for at the next billing date is shown as nothing to pay - the job charges nothing and expires the company", async () => {
    start();
    world.company.purchase_plan_detail = Object.assign({}, BOUGHT, { discount_enabled: false });
    world.requests = [{ uuid: "request-1", company_uuid: COMPANY, plan_uuid: PLAN, type: "REQUESTED", status: "P", action_type: "CANCEL" }];
    world.held = [copilot()];
    const shown = await detail();
    assert.deepEqual(shown.next_bill, { plan_amount: 0, addons: [], addons_amount: 0, total: 0 });
    assert.deepEqual([shown.next_billing_details.next_billing_amount, shown.next_billing_details.original_price], [0, 20]);
    const job = await renewal();
    assert.deepEqual([job.plan, job.addon, world.company.plan_status], [null, null, "EXPIRED"]);
});

test("NEGATIVE CONTROL W2: a part that cannot be worked out is null, never 0 - and the rest of the answer is still given", async () => {
    /* the plan has no price for the cycle */
    start();
    world.company.purchase_plan_detail = { plan_uuid: PLAN, type: "MONTHLY" };
    world.company.purchase_plan_detail.original_price = "not a price";
    world.plans[0].cost = world.plans[0].cost.filter((cost) => cost.type !== "MONTHLY");
    world.held = [copilot()];
    let shown = await quiet(detail);
    assert.deepEqual([shown.next_bill.plan_amount, shown.next_bill.total, shown.next_bill.addons_amount], [null, null, 30]);
    assert.deepEqual([shown.next_billing_details.original_price, shown.next_billing_details.next_billing_amount], [null, null]);
    assert.equal(shown.license_detail.payable_licenses, 3);
    /* the add-ons cannot be read */
    start();
    world.company.purchase_plan_detail = Object.assign({}, BOUGHT, { discount_enabled: false });
    const Held = require(at("models/CompanyAddon.js")).default;
    const real = Held.findAll;
    Held.findAll = async () => { throw new Error("Lost connection to MySQL server"); };
    let lines;
    try {
        lines = await allLines(async () => { shown = await detail(); });
    } finally {
        Held.findAll = real;
    }
    assert.deepEqual(shown.next_bill, { plan_amount: 60, addons: null, addons_amount: null, total: null });
    assert.equal(lines.filter((line) => /^NEXT_BILL_UNKNOWN company=\S+ part=addons reason=Lost connection/.test(line)).length, 1);
    /* a trial's purchase that is not readable: the job would not charge a guess, and the answer does not show one */
    start();
    world.company.is_trial = "Y";
    world.company.purchase_plan_detail = { plan_uuid: PLAN, type: "MONTHLY", original_price: "abc" };
    shown = await quiet(detail);
    assert.deepEqual([shown.next_bill.plan_amount, shown.next_bill.total], [null, null]);
});

test("W2: the renewal job no longer carries its own copy of the rule - it calls the one the answer is made with", () => {
    const src = require("node:fs").readFileSync(at("controllers/CronController.js"), "utf8");
    const job = src.slice(src.indexOf("    renewPlanCron() {"), src.indexOf("yield (0, AddonRenewal_1.chargeHeldAddons)"));
    assert.equal((job.match(/planWiringStore"\)\.renewalPlanCost\(getLatestCompanyDetail, plan_uuid, licenses, plan_duration,/g) || []).length, 1);
    assert.equal(/DURATION_TYPE|samePlan|sameCycle/.test(job), false, "the rule itself is not written out in the job any more");
    assert.equal(/CommonHelper_1\.default\.planPricing\(/.test(job), false);
});

/* =============================================================================
 * W3. What a company holds survives a change of plan
 * ========================================================================== */

const switches = () => {
    const tree = world.company.plan_features && world.company.plan_features.plan_features ? world.company.plan_features.plan_features : world.company.plan_features;
    return {
        transcription: Boolean(tree && tree.advance_call_management && tree.advance_call_management.access && tree.advance_call_management.access.TRANSCRIPTION),
        fax: Boolean(tree && tree.messages && tree.messages.action && tree.messages.action.send_fax),
        rooms: Boolean(tree && tree.video && tree.video.access && tree.video.access.ROOMS),
        sms: Boolean(tree && tree.messages && tree.messages.action && tree.messages.action.send_sms),
    };
};
let eventSerial = 0;
const webhook = async (intent) => {
    const out = res();
    const event = { id: `evt_plans_${++eventSerial}`, type: "payment_intent.succeeded", data: { object: Object.assign({}, intent, { status: "succeeded" }) } };
    await allLines(() => payments.paymentStatusWebhook({ body: event, headers: { "stripe-signature": "t=1,v1=standin" } }, out));
    return out;
};
/* What a company holds: a charged add-on, one held at no price, one stopped but
   still inside its paid time - and two it no longer holds. */
const holdings = () => [
    copilot(),
    faxLicences({ qty: 1, unit_price: "0.0000" }),
    heldRow({ addon_id: "room-device", name: "Room and desk devices", qty: 1, unit_price: "8.0000", entitlement_key: "video.access.ROOMS", status: "CANCELLED", ends_at: "2099-01-01" }),
    heldRow({ addon_id: "gone", name: "Ended", qty: 1, unit_price: "5.0000", entitlement_key: "gone.access.ENDED", status: "ENDED" }),
    heldRow({ addon_id: "lapsed", name: "Stopped and run out", qty: 1, unit_price: "5.0000", entitlement_key: "gone.access.LAPSED", status: "CANCELLED", ends_at: "2020-01-01" }),
];
const intentFor = (triggered_by, extra = {}) => ({
    id: `pi_plans_${++eventSerial}`, amount: 6000, customer: "cus_test", payment_method: "pm_card_1",
    metadata: Object.assign({
        purpose: "Plan", triggered_by, user_id: ADMIN, plan_uuid: OTHER_PLAN, company_uuid: COMPANY, company_id: COMPANY, plan_duration: "1", licenses: "3",
        plan_cost_obj: JSON.stringify({ plan_uuid: OTHER_PLAN, type: "MONTHLY", original_price: 40, discount_enabled: false }), planActualAmount: "40", totalAmount: "120",
        tax_detail: "{}", tax_amount: "0", tax_percentage: "0", notification_message: "ok",
    }, extra),
});

for (const [name, triggered_by] of [["a plan renewal", "plan_renew"], ["a plan upgrade", "plan_upgrade"], ["a trial's upgrade", "trial_plan_upgrade"]]) {
    test(`NEGATIVE CONTROL W3: ${name} replaces the company's feature tree with the plan's - and the add-ons the company holds are put back on it`, async () => {
        start();
        world.held = holdings();
        world.company.plan_features = { plan_features: { messages: { action: { send_sms: true, send_fax: true } }, advance_call_management: { access: { TRANSCRIPTION: true } }, video: { access: { ROOMS: true } } } };
        if (triggered_by === "trial_plan_upgrade") world.company.is_trial = "Y";
        const out = await webhook(intentFor(triggered_by));
        assert.equal(out.statusCode, 200, JSON.stringify(out.body));
        assert.equal(world.company.plan_uuid, OTHER_PLAN, "the company is on the plan that was paid for");
        assert.deepEqual(switches(), { transcription: true, fax: true, rooms: true, sms: true }, "the plan's own tree says no to all three; the company holds all three");
        const said = JSON.stringify(world.company.plan_features);
        assert.equal(/ENDED|LAPSED/.test(said), false, "an add-on that has ended, or was stopped and has run out, gets no switch");
    });
}

test("W3: a company that holds nothing is left with exactly the plan's own tree", async () => {
    start();
    world.held = [];
    await webhook(intentFor("plan_upgrade"));
    assert.deepEqual(world.company.plan_features, world.plans[1].features);
    assert.deepEqual(switches(), { transcription: false, fax: false, rooms: false, sms: true });
});

test("NEGATIVE CONTROL W3: if the held add-ons cannot be read the payment is still recorded and the plan still moves - one line says what was not put back", async () => {
    start();
    world.held = holdings();
    const Held = require(at("models/CompanyAddon.js")).default;
    const real = Held.findAll;
    Held.findAll = async () => { throw new Error("Lost connection to MySQL server"); };
    let lines;
    const out = res();
    try {
        const event = { id: `evt_plans_${++eventSerial}`, type: "payment_intent.succeeded", data: { object: Object.assign({}, intentFor("plan_upgrade"), { status: "succeeded" }) } };
        lines = await allLines(() => payments.paymentStatusWebhook({ body: event, headers: { "stripe-signature": "t=1,v1=standin" } }, out));
    } finally {
        Held.findAll = real;
    }
    assert.equal(out.statusCode, 200);
    assert.equal(world.company.plan_uuid, OTHER_PLAN);
    assert.equal(world.bills.filter((bill) => bill.status === "Completed").length, 1, "the ledger row is written");
    assert.equal(lines.filter((line) => /^ADDON_SWITCHES_NOT_KEPT company=\S+ after=a plan upgrade reason=Lost connection to MySQL server/.test(line)).length, 1);
});

test("NEGATIVE CONTROL W3: the back office moving a company to another plan keeps what the company holds", async () => {
    const VALID_PLAN = "b0000000-0000-4000-8000-0000000000b2";
    start();
    world.plans.push(planRow({ uuid: VALID_PLAN, plan_name: "Pro (moved by hand)", sort_order: 5 }));
    world.held = holdings();
    world.company.plan_features = { plan_features: { messages: { action: { send_sms: true, send_fax: true } } } };
    /* the back office's own record of what it did */
    const audits = [];
    require(at("models/Company.js")).default.sequelize = { query: async (sql, options) => { if (/^insert into admin_company_actions/.test(sql)) audits.push(options.replacements[1]); return [[], 0]; } };
    const ops = new CompanyOpsController();
    const out = res();
    await allLines(() => ops.plan({ body: { uuid: COMPANY, plan_uuid: VALID_PLAN, reason: "Moved at the customer's request" }, auth: { uuid: "admin-1" }, headers: {} }, out));
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal(world.company.plan_uuid, VALID_PLAN);
    assert.deepEqual(switches(), { transcription: true, fax: true, rooms: true, sms: true });
    assert.deepEqual(audits, ["plan"]);
});

test("W3: keepHeldSwitches sets the key STORED ON THE ROW - not the catalogue's, which may have changed since the add-on was bought", async () => {
    start();
    world.held = [copilot({ entitlement_key: "advance_call_management.access.TRANSCRIPTION" })];
    world.catalogue.find((row) => row.addon_key === "ai-copilot").entitlement_key = "somewhere.else.NOW";
    world.company.plan_features = { plan_features: {} };
    assert.deepEqual(await wiring.keepHeldSwitches(COMPANY, "a test"), ["advance_call_management.access.TRANSCRIPTION"]);
    assert.deepEqual(world.company.plan_features, { plan_features: { advance_call_management: { access: { TRANSCRIPTION: true } } } });
    /* another company's rows are not this company's */
    start();
    world.held = [copilot({ company_uuid: OTHER_COMPANY })];
    assert.deepEqual(await wiring.keepHeldSwitches(COMPANY, "a test"), []);
    assert.deepEqual(await wiring.keepHeldSwitches("", "a test"), []);
});

/* =============================================================================
 * W5. Fax is a licence, not a plan switch
 * ========================================================================== */

test("NEGATIVE CONTROL W5: the plan-entitlement guard has no key for any /api/fax path", async () => {
    for (const path of ["/api/fax", "/api/fax/", "/api/fax/licence", "/api/fax/send", "/api/fax/list", "/api/fax/lines", "/api/fax/usage", "/api/fax/ledger", "/api/fax/webhook/inbound", "/api/fax/send?x=1"]) {
        assert.equal(guard.keyFor(path), null, path);
    }
    assert.equal(guard.MODULE_BY_PREFIX.some(([prefix, key]) => /fax/i.test(prefix) || /FAX/.test(key)), false);
    /* the others are as they were */
    assert.deepEqual(Object.fromEntries(guard.MODULE_BY_PREFIX), {
        "/api/video-meeting": "video.IS_SHOW", "/api/call-queue": "phone_system_action.access.QUEUE", "/api/campaign": "campaign.IS_SHOW", "/api/livekit": "ai.IS_SHOW",
        "/api/zapier": "integration.IS_SHOW", "/api/v2/ai": "ai.IS_SHOW", "/api/video": "video.IS_SHOW", "/api/omni": "omni_channel.IS_SHOW", "/api/crm": "integration.IS_SHOW", "/api/ai": "ai.IS_SHOW",
    });
    assert.equal(guard.keyFor("/api/campaign/list"), "campaign.IS_SHOW");
});

test("NEGATIVE CONTROL W5: with PLAN_ENFORCE on, a company whose plan tree says FAX false is not refused on a fax route - and still is on a route the guard does cover", async () => {
    await withEnv({ PLAN_ENFORCE: "enforce" }, async () => {
        const auth = { company_uuid: COMPANY, uuid: ADMIN, plan_uuid: PLAN, plan_features: { plan_features: { messages: { access: { FAX: false } }, campaign: { IS_SHOW: false } } } };
        for (const url of ["/api/fax/licence", "/api/fax/send", "/api/fax/lines"]) {
            const out = res();
            let answered;
            await allLines(async () => { answered = await guard.planEntitlementCheck({ auth, method: "POST", originalUrl: url }, out); });
            assert.equal(answered, null, `${url}: carried on`);
            assert.equal(out.body, null);
        }
        const out = res();
        await allLines(() => guard.planEntitlementCheck({ auth, method: "POST", originalUrl: "/api/campaign/list" }, out));
        assert.equal(out.statusCode, 403);
    });
});

/* =============================================================================
 * W6. A paid add-on is recorded from its row, not from a copy a minute old
 * ========================================================================== */

const AddonCatalogue = require(at("helpers/AddonCatalogue.js"));
const buyAddon = async (body = { addon_id: "ai-copilot", qty: 2, payment: { type: "new", payment_method_id: "pm_test_1" } }) => call(addons.buy, { body }, { first_name: "Ada", plan_uuid: PLAN });
/* helpers/AddonCatalogue's copy of the catalogue, as it is for the first minute
   after the back office creates an add-on or switches one back on: without it. */
const withStaleCopy = async (work) => {
    for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
    const kept = AddonCatalogue.ADDON_CATALOGUE.splice(0, AddonCatalogue.ADDON_CATALOGUE.length);
    try { return await work(); } finally { AddonCatalogue.ADDON_CATALOGUE.push(...kept); }
};

test("NEGATIVE CONTROL W6: an add-on bought within the minute after the back office created it is recorded by the request that paid - the row, its switch, the ledger entry", async () => {
    start();
    world.company.db_name = "mcm_test";
    let out;
    const lines = await withStaleCopy(() => allLines(async () => { out = await buyAddon(); }));
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal(out.body.data.result.fulfilled, true);
    assert.equal(lines.filter((line) => /ADDON_FULFIL_DEFERRED/.test(line)).length, 0);
    assert.deepEqual([world.held.length, world.held[0].addon_id, world.held[0].qty, world.held[0].entitlement_key, world.bills.length, world.bills[0].status], [1, "ai-copilot", 2, "advance_call_management.access.TRANSCRIPTION", 1, "Completed"]);
    assert.equal(switches().transcription, true);
});

test("NEGATIVE CONTROL W6: and by the payment webhook, when the payment needed authentication and the webhook is the only thing that records it", async () => {
    start();
    world.company.db_name = "mcm_test";
    world.stripe.intentStatus = "requires_action";
    await withStaleCopy(async () => {
        await allLines(() => buyAddon());
        assert.deepEqual([world.held, world.bills], [[], []], "a payment that is not finished is the webhook's");
        const out = await webhook(world.payments[0].intent);
        assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    });
    assert.equal(world.bills.length, 1, "the ledger row");
    assert.deepEqual([world.held.length, world.held[0] && world.held[0].addon_id, world.held[0] && world.held[0].qty], [1, "ai-copilot", 2], "AND the add-on it is for - not a charge with nothing to show for it");
    assert.equal(world.bills[0].purchase_detail.addon_uuid, world.held[0].uuid);
    assert.equal(switches().transcription, true);
});
