/* The patched fax controller and router, loaded from a dist/ tree.
 *
 *   FAX_LICENCE_DIST=/path/to/dist node --test test/patched-dist.test.cjs
 *
 * apply-fax-licence.sh copies the live dist/, puts the settlement patch and
 * then this patch on the copy, and runs this against it before it touches the
 * real one. The stand-ins are in ./world.cjs.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");

const W = require("./world.cjs");
const { world, reset, res, at, errorLines, balances, withEnv, catchErrors, faxEntry, heldRow, lineRowOf,
    COMPANY, OTHER_COMPANY, ADMIN, COLLEAGUE, STRANGER, PLAN, OTHER_PLAN, FAX_LINE, SECOND_LINE, DESTINATION, PERIOD } = W;

const L = require(at("helpers/faxLicence.js"));
const FaxController = require(at("controllers/FaxController.js")).default;
const fax = new FaxController();

/* A request through the router's own error wrapper, the way a route runs it. */
const call = async (handler, body = {}, auth = {}) => {
    const out = res();
    await catchErrors(handler)({ auth: Object.assign({ company_uuid: COMPANY, uuid: ADMIN, site_uuid: "site-1" }, auth), body, headers: {} }, out);
    return out;
};
const NEW_NUMBER = "+16145550100";
const fromGrants = (grants, extra = {}) => { world.catalogue = [faxEntry(Object.assign({ grants }, extra))]; };
const smsCalls = (endpoint) => world.sms.calls.filter((entry) => entry.endpoint === endpoint);

/* =============================================================================
 * POST /api/fax/licence
 * ========================================================================== */

test("licence: the answer has exactly the document's fields, from the catalogue row and what the company holds", async () => {
    reset();
    fromGrants({ fax_included_pages: 500, fax_max_pages_per_fax: 100 }, { price: "10.0000", setup_fee: "2.00", max_qty: 10 });
    world.held = [heldRow({ qty: 2 })];
    world.numbers = [lineRowOf()];
    const out = await call(fax.faxLicence);
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.deepEqual(out.body.data.result, {
        on_sale: true, reason: null, price: 10, setup_fee: 2, included_pages: 500, max_pages_per_fax: 100, max_lines: 10,
        held: 2, consumed: 1, spare: 1, can_buy: true, plan_days: 30, remaining_days: 30, due_today_for_one: 12,
    });
});

test("licence: a stopped licence still running out its period is held, and is not spare", async () => {
    reset();
    fromGrants({ fax_included_pages: 500, fax_max_pages_per_fax: 100 }, { price: "10.0000", setup_fee: "2.00", max_qty: 10 });
    world.held = [heldRow({ qty: 1 }), heldRow({ qty: 2, status: "CANCELLED", ends_at: "2099-01-01" })];
    world.numbers = [lineRowOf()];
    const out = await call(fax.faxLicence);
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    /* three held; the one that stays is in use; the two stopped ones are not somewhere to put a line */
    assert.deepEqual([out.body.data.result.held, out.body.data.result.consumed, out.body.data.result.spare], [3, 1, 0]);
});

test("licence: with no fax row it is not on sale and every figure is null - held and consumed are still the company's", async () => {
    reset();
    world.catalogue = [];
    world.numbers = [lineRowOf()];
    const out = await call(fax.faxLicence);
    assert.deepEqual(out.body.data.result, {
        on_sale: false, reason: "Fax licences are not on sale.", price: null, setup_fee: null, included_pages: null, max_pages_per_fax: null, max_lines: null,
        held: 0, consumed: 1, spare: 0, can_buy: true, plan_days: 30, remaining_days: 30, due_today_for_one: null,
    });
});

test("licence: the row as it is on 695 today - unpriced, switched off - is not on sale and quotes nothing", async () => {
    reset();
    world.catalogue = [faxEntry({ price: "0.0000", purchasable: 0, reason: "Bought on the Numbers page, where the number itself is chosen. Price not set yet." })];
    const result = (await call(fax.faxLicence)).body.data.result;
    assert.deepEqual([result.on_sale, result.price, result.setup_fee, result.included_pages, result.max_lines, result.due_today_for_one],
        [false, null, 0, null, null, null]);
    assert.equal(result.reason, "Bought on the Numbers page, where the number itself is chosen. Price not set yet.");
});

test("licence: the company's plan override is applied - and only its own plan's", async () => {
    const answer = async (override) => {
        reset();
        world.overrides = override ? [override] : [];
        return (await call(fax.faxLicence)).body.data.result;
    };
    const notSold = await answer({ addon_uuid: "addon-fax", plan_uuid: PLAN, state: "NOT_AVAILABLE", override_price: null });
    assert.deepEqual([notSold.on_sale, notSold.reason, notSold.due_today_for_one], [false, "Fax licences are not available on your plan.", null]);
    const included = await answer({ addon_uuid: "addon-fax", plan_uuid: PLAN, state: "INCLUDED", override_price: null });
    assert.deepEqual([included.on_sale, included.price, included.setup_fee, included.due_today_for_one], [true, 0, 0, 0]);
    const ownPrice = await answer({ addon_uuid: "addon-fax", plan_uuid: PLAN, state: "ADD_ON", override_price: "7.5000" });
    assert.deepEqual([ownPrice.on_sale, ownPrice.price, ownPrice.due_today_for_one], [true, 7.5, 7.5]);
    /* the same three overrides on ANOTHER plan change nothing here */
    for (const state of ["NOT_AVAILABLE", "INCLUDED", "ADD_ON"]) {
        const other = await answer({ addon_uuid: "addon-fax", plan_uuid: OTHER_PLAN, state, override_price: "7.5000" });
        assert.deepEqual([other.on_sale, other.price, other.due_today_for_one], [true, 10, 10], state);
    }
    /* ... nor does another add-on's override on this plan */
    const otherAddon = await answer({ addon_uuid: "addon-copilot", plan_uuid: PLAN, state: "NOT_AVAILABLE", override_price: null });
    assert.deepEqual([otherAddon.on_sale, otherAddon.price], [true, 10]);
});

test("licence: a back-office edit is in the very next answer - nothing is cached", async () => {
    reset();
    assert.equal((await call(fax.faxLicence)).body.data.result.price, 10);
    world.catalogue[0].price = "14.0000";
    world.catalogue[0].grants = { fax_included_pages: 250 };
    const next = (await call(fax.faxLicence)).body.data.result;
    assert.deepEqual([next.price, next.included_pages, next.due_today_for_one], [14, 250, 14]);
    world.overrides = [{ addon_uuid: "addon-fax", plan_uuid: PLAN, state: "NOT_AVAILABLE", override_price: null }];
    assert.equal((await call(fax.faxLicence)).body.data.result.on_sale, false);
});

test("licence: can_buy needs BOTH buying permissions, asked the way the route guard asks", async () => {
    const canBuy = async (permissions, env = { PERMISSION_ENFORCE: "enforce", FAX_PERMISSION_MODE: undefined }) => {
        reset();
        world.permissions = permissions;
        return withEnv(env, async () => (await call(fax.faxLicence)).body.data.result.can_buy);
    };
    assert.equal(await canBuy(null), true, "the account owner");
    assert.equal(await canBuy(["virtual_numbers.action.buy", "virtual_numbers.action.assign_number"]), true);
    assert.equal(await canBuy(["virtual_numbers.action.buy"]), false, "buy alone");
    assert.equal(await canBuy(["virtual_numbers.action.assign_number"]), false, "assign alone");
    assert.equal(await canBuy([]), false);
    /* Where the guard only reports, the routes let the request through - and this says so too. */
    assert.equal(await canBuy([], { PERMISSION_ENFORCE: undefined, FAX_PERMISSION_MODE: undefined }), true);
    assert.equal(await canBuy([], { PERMISSION_ENFORCE: "enforce", FAX_PERMISSION_MODE: "report" }), true);
});

test("licence: when the permission cannot be checked, enforce says no and report says yes - as the guard does", async () => {
    reset();
    world.permissionCheckFails = true;
    let lines = await errorLines(() => withEnv({ PERMISSION_ENFORCE: "enforce", FAX_PERMISSION_MODE: undefined }, async () => {
        assert.equal((await call(fax.faxLicence)).body.data.result.can_buy, false);
    }));
    assert.ok(lines.length >= 1);
    lines = await errorLines(() => withEnv({ PERMISSION_ENFORCE: undefined, FAX_PERMISSION_MODE: undefined }, async () => {
        assert.equal((await call(fax.faxLicence)).body.data.result.can_buy, true);
    }));
});

test("licence: due_today_for_one is the add-on quote for one, without tax - prorated, with the one-off fee", async () => {
    reset();
    world.catalogue = [faxEntry({ price: "10.0000", setup_fee: "2.50" })];
    world.period = { remainingDays: 23, planDays: 30 };
    assert.equal((await call(fax.faxLicence)).body.data.result.due_today_for_one, 10.17, "7.67 for 23 of 30 days, plus 2.50");
    /* an annual plan on its first day: twelve months of the monthly price */
    reset();
    world.company.plan_duration = 12;
    world.period = { remainingDays: 360, planDays: 360 };
    const annual = (await call(fax.faxLicence)).body.data.result;
    assert.deepEqual([annual.due_today_for_one, annual.plan_days, annual.remaining_days], [120, 360, 360]);
});

test("licence: due_today_for_one is null whenever a licence could not be quoted", async () => {
    const due = async (change) => { reset(); change(); return (await call(fax.faxLicence)).body.data.result.due_today_for_one; };
    assert.equal(await due(() => { world.company.is_trial = "Y"; }), null, "a trial");
    assert.equal(await due(() => { world.period = { remainingDays: 0, planDays: 30 }; }), null, "the period has ended");
    assert.equal(await due(() => { world.catalogue[0].max_qty = 2; world.held = [heldRow({ qty: 2 })]; }), null, "the most a company may hold is held");
    assert.equal(await due(() => { world.catalogue[0].purchasable = 0; }), null, "not on sale");
    /* the opposite of the third: one below the limit can be quoted */
    assert.equal(await due(() => { world.catalogue[0].max_qty = 2; world.held = [heldRow({ qty: 1 })]; }), 10);
});

/* =============================================================================
 * POST /api/fax/assign-line
 * ========================================================================== */

const assign = (body = {}, auth) => call(fax.assignFaxLine, Object.assign({ did_number: NEW_NUMBER }, body), auth);
const oneSpare = () => { reset(); world.held = [heldRow({ qty: 1 })]; };

test("assign-line: a spare licence orders the number at the carrier and records it through the model - and takes no payment", async () => {
    oneSpare();
    const out = await assign({ reservation_id: "res-1" });
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal(out.body.data.result.did_number, NEW_NUMBER);
    assert.equal(out.body.data.result.uuid, world.numbers[0].uuid);
    assert.deepEqual(Object.keys(out.body.data.result).sort(), ["did_number", "uuid"]);
    /* on the company's own fax application: TelnyxService reads it from the company */
    assert.deepEqual(world.telnyx.orders, [[{ did_number: NEW_NUMBER, country_name: "United States", country_iso: "US", did_type: "L", features: ["fax"], reservation_id: "res-1" }, COMPANY]]);
    assert.equal(world.did.created.length, 1, "DIDNumber.create, once");
    const row = world.did.created[0];
    assert.deepEqual(
        [row.company_uuid, row.user_uuid, row.created_by, row.did_number, row.type, row.did_type, row.is_fax_enabled, row.monthly_cost, row.setup_cost, row.did_id, row.did_order_id, row.features, row.status, row.site_uuid],
        [COMPANY, ADMIN, ADMIN, NEW_NUMBER, "P", "L", true, 0, 0, world.telnyx.numberId, world.telnyx.orderId, ["fax"], "A", "site-1"]);
    assert.notEqual(row.did_id, world.telnyx.lineId, "the order line's id is not the number's, and is not stored as it");
    assert.deepEqual(world.telnyx.lookups, [NEW_NUMBER], "the number's own id is asked of the carrier, by the number");
    assert.match(String(row.buy_date), /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(row.renewal_date instanceof Date, "the renewal job needs a date to move");
    /* no money anywhere */
    assert.deepEqual([world.payments, world.reserveCalls, world.rollbackCalls, world.bills], [[], [], [], []]);
    assert.deepEqual(balances(), { credits: 0, wallet: 10 });
    /* and the licence is now in use */
    const after = (await call(fax.faxLicence)).body.data.result;
    assert.deepEqual([after.held, after.consumed, after.spare], [1, 1, 0]);
});

test("assign-line: the line is recorded for the named person; with nobody named, for the caller", async () => {
    oneSpare();
    await assign({ assign_to_user_uuid: COLLEAGUE });
    assert.deepEqual([world.did.created[0].user_uuid, world.did.created[0].created_by], [COLLEAGUE, ADMIN]);
    oneSpare();
    await assign({}, { uuid: COLLEAGUE });
    assert.deepEqual([world.did.created[0].user_uuid, world.did.created[0].created_by], [COLLEAGUE, COLLEAGUE]);
});

test("assign-line: with no licence spare it answers 409 and the carrier is not asked", async () => {
    const refused = async (setup) => {
        reset(); setup();
        const out = await assign();
        assert.deepEqual([out.statusCode, out.body], [409, { success: false, message: "No fax licence is spare." }]);
        assert.deepEqual([world.telnyx.orders, world.did.created, world.numbers.length > 0 && world.numbers.some((n) => n.did_number === NEW_NUMBER)], [[], [], false]);
    };
    await refused(() => {});                                                                   // none held
    await refused(() => { world.held = [heldRow({ qty: 1 })]; world.numbers = [lineRowOf()]; }); // one held, one in use
    await refused(() => { world.held = [heldRow({ status: "ENDED" })]; });
    await refused(() => { world.held = [heldRow({ status: "CANCELLED", ends_at: "2026-01-01" })]; });       // cancelled and run out
    await refused(() => { world.held = [heldRow({ addon_id: "ai-copilot", qty: 9 })]; });        // another add-on's
    await refused(() => { world.held = [heldRow({ company_uuid: OTHER_COMPANY, qty: 9 })]; });   // another company's
});

test("assign-line: a licence that has been stopped is not spare, though its period has not ended - a line must not outlive its licence", async () => {
    reset();
    world.held = [heldRow({ status: "CANCELLED", ends_at: "2099-01-01" })];
    const out = await assign();
    assert.deepEqual([out.statusCode, out.body], [409, { success: false, message: "No fax licence is spare." }]);
    assert.deepEqual([world.telnyx.orders, world.did.created], [[], []], "no number was ordered and no row written");
    /* beside one that is staying, the line goes on that one */
    reset();
    world.held = [heldRow({ qty: 1 }), heldRow({ status: "CANCELLED", ends_at: "2099-01-01" })];
    assert.equal((await assign()).statusCode, 200);
    /* and that was the only one that stays: a second line is refused, although two licences are still held */
    const second = await assign({ did_number: "+16145550177" });
    assert.deepEqual([second.statusCode, second.body.message], [409, "No fax licence is spare."]);
});

test("assign-line: a released number frees its licence; a line somebody else's company has uses none of ours", async () => {
    reset();
    world.held = [heldRow({ qty: 1 })];
    world.numbers = [lineRowOf({ deleted_at: new Date() }), lineRowOf({ did_number: SECOND_LINE, company_uuid: OTHER_COMPANY })];
    assert.equal((await assign()).statusCode, 200);
});

test("assign-line: two requests at once for the last spare licence - one line is added, one is told there is none", async () => {
    oneSpare();
    const [first, second] = await Promise.all([assign({ did_number: "+16145550100" }), assign({ did_number: "+16145550101" })]);
    assert.deepEqual([first.statusCode, second.statusCode].sort(), [200, 409]);
    assert.equal(world.telnyx.orders.length, 1, "the carrier was asked for ONE number");
    assert.equal(world.numbers.length, 1);
    assert.deepEqual(world.lock.asked, [`mcm-fax-line:${COMPANY}`, `mcm-fax-line:${COMPANY}`]);
    assert.deepEqual(world.lock.released, world.lock.asked, "each took the lock and gave it back");
    /* the opposite: with two spare, the same two requests both go through */
    reset();
    world.held = [heldRow({ qty: 2 })];
    const both = await Promise.all([assign({ did_number: "+16145550100" }), assign({ did_number: "+16145550101" })]);
    assert.deepEqual(both.map((out) => out.statusCode), [200, 200]);
    assert.equal(world.telnyx.orders.length, 2);
});

test("assign-line: while another process holds the lock the request is refused, not run", async () => {
    oneSpare();
    world.lock.heldElsewhere = true;
    const out = await assign();
    assert.deepEqual([out.statusCode, out.body.message], [503, "Another fax line is being added for this account. Please try again in a moment."]);
    assert.deepEqual([world.telnyx.orders, world.did.created, world.lock.released], [[], [], []]);
    assert.equal(world.transactions.rolledBack, 1, "its connection was handed back");
});

test("assign-line: if the database lock cannot be asked the request still runs one at a time in this process, and says so in the log", async () => {
    for (const how of ["throws", "null"]) {
        oneSpare();
        if (how === "throws") world.lock.throws = new Error("FUNCTION GET_LOCK does not exist"); else world.lock.answer = null;
        let outs;
        const lines = await errorLines(async () => { outs = await Promise.all([assign({ did_number: "+16145550100" }), assign({ did_number: "+16145550101" })]); });
        assert.deepEqual(outs.map((out) => out.statusCode).sort(), [200, 409], how);
        assert.equal(world.telnyx.orders.length, 1, how);
        assert.ok(lines.every((line) => line.startsWith(`FAX_LINE_LOCK_UNAVAILABLE lock=mcm-fax-line:${COMPANY} `)) && lines.length === 2, lines.join("\n"));
    }
});

test("assign-line: the old purchase's rules still apply, each before the carrier is asked", async () => {
    const refused = async (message, setup, body, status = 422) => {
        oneSpare(); if (setup) setup();
        const out = await assign(body);
        assert.deepEqual([out.statusCode, out.body.message], [status, message]);
        assert.deepEqual([world.telnyx.orders, world.did.created], [[], []], message);
    };
    await refused("Fax numbers are sold as United States local numbers only.", null, { did_number: "+18005550100" });
    await refused("Fax numbers are sold as United States local numbers only.", null, { did_number: "+442079460000" });
    await refused("Buying numbers isn’t available on a trial. Upgrade your plan to add numbers.", () => { world.company.is_trial = "Y"; });
    await refused("You cannot add numbers until your subscription is renewed.", () => { world.company.plan_status = "EXPIRED"; });
    await refused("That person is not on this account.", null, { assign_to_user_uuid: STRANGER });
    await refused("That person is not on this account.", null, { assign_to_user_uuid: "u-nobody" });
    await refused("Invalid fax line request.", null, { did_number: "" });
    await refused("Please enter a valid phone number", null, { did_number: "12" });
    await refused("DID already in use. Please choose another number.", () => { world.numbers = [lineRowOf({ did_number: NEW_NUMBER, company_uuid: OTHER_COMPANY, is_fax_enabled: false })]; });
});

test("assign-line: when fax is not on sale no line is added, even with a licence spare", async () => {
    const refused = async (message, setup) => {
        oneSpare(); setup();
        const out = await assign();
        assert.deepEqual([out.statusCode, out.body.message], [422, message]);
        assert.deepEqual(world.telnyx.orders, []);
    };
    await refused("Fax licences are not on sale.", () => { world.catalogue = []; });
    await refused("Fax licences are not on sale.", () => { world.catalogue[0].status = "D"; });
    await refused("Coming soon.", () => { world.catalogue[0].purchasable = 0; world.catalogue[0].reason = "Coming soon."; });
    await refused("Fax licences are not available on your plan.", () => { world.overrides = [{ addon_uuid: "addon-fax", plan_uuid: PLAN, state: "NOT_AVAILABLE", override_price: null }]; });
});

test("assign-line: the carrier refuses - nothing is recorded, the licence is still spare, and the person is told why", async () => {
    oneSpare();
    world.telnyx.orderFails = Object.assign(new Error("400 bad"), { status: 400, error: { errors: [{ detail: "The number is no longer available." }] } });
    const out = await assign();
    assert.deepEqual([out.statusCode, out.body.message], [422, "The carrier could not supply that number: The number is no longer available. Your fax licence is still spare - pick another number."]);
    assert.deepEqual([world.did.created, world.telnyx.releases, world.telnyx.deletes], [[], [], []]);
    assert.equal((await call(fax.faxLicence)).body.data.result.spare, 1);
    /* default-api's own carrier errors keep their status and words */
    oneSpare();
    world.telnyx.orderFails = new W.TelnyxSearchError(410, "The reserved number is no longer available. Please reserve it again.");
    const gone = await assign();
    assert.deepEqual([gone.statusCode, gone.body.message], [410, "The reserved number is no longer available. Please reserve it again."]);
});

test("assign-line: a number just ordered can take a moment to appear at the carrier - it is waited for, a few short tries", async () => {
    oneSpare();
    world.telnyx.appearsAfter = 3;
    const out = await assign();
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal(world.telnyx.lookups.length, 4, "three empty answers, then the number");
    assert.equal(world.did.created[0].did_id, world.telnyx.numberId);
});

test("assign-line: a number that never appears is recorded with NO id rather than a wrong one - the order's id is still kept", async () => {
    oneSpare();
    world.telnyx.appearsAfter = 99;
    const out = await assign();
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal(world.telnyx.lookups.length, 5, "a bounded wait");
    assert.deepEqual([world.did.created[0].did_id, world.did.created[0].did_order_id], [null, world.telnyx.orderId]);
    /* the same when the carrier cannot be asked at all: the line is still the customer's */
    oneSpare();
    world.telnyx.lookupFails = W.telnyxError(503, "Service unavailable");
    const unasked = await assign();
    assert.equal(unasked.statusCode, 200);
    assert.deepEqual([world.did.created[0].did_id, world.telnyx.lookups.length], [null, 5]);
    /* and when its answer cannot be read */
    oneSpare();
    world.telnyx.listAnswer = { errors: [{ detail: "nope" }] };
    await assign();
    assert.equal(world.did.created[0].did_id, null);
});

test("assign-line: if the row cannot be written the number goes straight back to the carrier - found by its number, released by its own id", async () => {
    oneSpare();
    world.did.createFails = new Error("Deadlock found when trying to get lock");
    let out;
    const lines = await errorLines(async () => { out = await assign(); });
    assert.deepEqual([out.statusCode, out.body.message], [500, "The number could not be recorded, so it was given back to the carrier. Your fax licence is still spare - please pick a number again."]);
    assert.deepEqual(world.telnyx.deletes, [world.telnyx.numberId], "by the number's own id");
    assert.equal(world.telnyx.deletes.includes(world.telnyx.lineId), false, "never by the order line's id");
    assert.deepEqual(world.telnyx.releases, [], "and not through the old release-by-whatever-id");
    assert.deepEqual(world.telnyx.held, [], "the carrier no longer holds it");
    assert.deepEqual(lines, [`FAX_LINE_NOT_RECORDED company=${COMPANY} number=${NEW_NUMBER} carrier_id=${world.telnyx.numberId} order=${world.telnyx.orderId} reason=Deadlock found when trying to get lock`]);
    assert.equal(world.numbers.length, 0);
    assert.equal((await call(fax.faxLicence)).body.data.result.spare, 1, "the licence was never used");
    /* the opposite: a row that IS written is not given back */
    oneSpare();
    await assign();
    assert.deepEqual([world.telnyx.deletes, world.telnyx.held.length], [[], 1]);
});

test("assign-line: why the order line's id is not used - the carrier answers 404 to it while it holds the number", async () => {
    oneSpare();
    await assign();
    await assert.rejects(new W.FakeTelnyx({ apiKey: "k" }).phoneNumbers.delete(world.telnyx.lineId), { status: 404 });
    assert.equal(world.telnyx.held.length, 1);
});

test("assign-line: a number that could neither be recorded nor given back is said plainly, and logged for somebody to release", async () => {
    oneSpare();
    world.did.createFails = new Error("Lock wait timeout exceeded");
    world.telnyx.deleteFails = W.telnyxError(403, "You are not allowed to delete this number.");
    let out;
    let lines = await errorLines(async () => { out = await assign(); });
    assert.deepEqual([out.statusCode, out.body.message], [500, "The number could not be recorded, and it could not be given back to the carrier automatically. Your fax licence is still spare; please contact support about this number before trying again."]);
    assert.equal(lines.length, 2);
    assert.equal(lines[1], `FAX_LINE_NOT_RETURNED company=${COMPANY} number=${NEW_NUMBER} carrier_id=${world.telnyx.numberId} order=${world.telnyx.orderId} reason=You are not allowed to delete this number. - the number is, or will be, at the carrier and is on nobody's account here. Release it in the carrier's portal.`);
    /* the carrier does not list it yet: there is nothing to release by, and it does not pretend otherwise */
    oneSpare();
    world.did.createFails = new Error("Lock wait timeout exceeded");
    world.telnyx.appearsAfter = 99;
    lines = await errorLines(async () => { out = await assign(); });
    assert.equal(out.statusCode, 500);
    assert.match(out.body.message, /could not be given back to the carrier automatically/);
    assert.deepEqual([world.telnyx.deletes, world.telnyx.releases], [[], []]);
    assert.match(lines[1], /carrier_id=none order=c713e35c-5117-4c0e-8a52-0d3b9a6f2c11 reason=the carrier does not list the number on the account yet, so there was nothing to release - the order may still deliver it/);
    /* the carrier cannot be asked: the same */
    oneSpare();
    world.did.createFails = new Error("Lock wait timeout exceeded");
    world.telnyx.lookupFails = new Error("connect ETIMEDOUT");
    lines = await errorLines(async () => { out = await assign(); });
    assert.match(out.body.message, /could not be given back to the carrier automatically/);
    assert.match(lines[1], /^FAX_LINE_NOT_RETURNED .* reason=connect ETIMEDOUT - /);
    assert.deepEqual(world.telnyx.deletes, []);
});

test("assign-line: the lock is given back whether the request succeeds or fails", async () => {
    oneSpare();
    await assign();
    assert.deepEqual(world.lock.released, [`mcm-fax-line:${COMPANY}`]);
    reset();                       // nothing spare: 409
    await assign();
    assert.deepEqual(world.lock.released, [`mcm-fax-line:${COMPANY}`]);
    oneSpare();
    world.telnyx.orderFails = new Error("socket hang up");
    await assign();
    assert.deepEqual(world.lock.released, [`mcm-fax-line:${COMPANY}`]);
    /* and a later request for the same company is not left waiting on it */
    world.telnyx.orderFails = null;
    assert.equal((await assign()).statusCode, 200);
});

/* =============================================================================
 * POST /api/fax/buy-did-numbers is retired
 * ========================================================================== */

test("the old purchase answers 409 with the document's sentence, whatever it is sent, and touches nothing", async () => {
    for (const body of [{}, { did_number: NEW_NUMBER, country_name: "United States", country_iso: "US", package_uuid: "11111111-1111-4111-8111-111111111111", payment_method_id: "pm_1", save: true }]) {
        oneSpare();
        const out = await call(fax.buyFaxDidNumberRetired, body);
        assert.deepEqual([out.statusCode, out.body], [409, { success: false, message: "Fax lines are added with a fax licence. Buy a licence, then add the line." }]);
        assert.deepEqual([world.payments, world.telnyx.orders, world.did.created, world.reserveCalls, world.bills], [[], [], [], [], []]);
    }
});

test("the payment webhook's own provisioning is left as it was: an authorisation in flight still completes", () => {
    const src = fs.readFileSync(at("controllers/Stripe/PaymentController.js"), "utf8");
    assert.equal(src.includes("MCM_FAX_LICENCE_V1"), false, "this patch does not touch the payment controller");
    assert.match(src, /processManualCaptureDidPurchase\(paymentIntent, company, user\) \{/);
    assert.match(src, /TelnyxService_1\.TelnyxService\.buyFaxDidNumber\(/);
});

/* =============================================================================
 * POST /api/fax/send
 * ========================================================================== */

const sendRequest = (extra = {}, auth = {}) => ({
    auth: Object.assign({ company_uuid: COMPANY, uuid: ADMIN }, auth),
    body: Object.assign({ from: FAX_LINE, to: DESTINATION, mediaUrl: "https://api.example.invalid/fax/x.pdf", pageCount: 5, idempotency_key: "k_0123456789abcdef" }, extra),
});
const send = async (extra, auth) => { const out = res(); await fax.sendFax(sendRequest(extra, auth), out); return out; };
const withLine = (grants, extra) => { reset(); fromGrants(grants, extra); world.numbers = [lineRowOf()]; };
const usedOn = (line) => world.sms.used.get(`${line}|${PERIOD}`) || 0;

test("send: with no allowance set every page is charged exactly as before, and the SMS service's allowance is never asked", async () => {
    withLine(null);
    const out = await send();
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.deepEqual(balances(), { credits: 0, wallet: 9.965 });
    assert.deepEqual(world.sms.calls.map((entry) => entry.endpoint), ["fax/send"]);
    assert.deepEqual(out.body.data.fax_details, {
        fax_rate: 0.007, page_count: 5, fax_cost: 0.035, credits_used: 0, credits_remaining: 0, wallet_amount_used: 0.035,
        usage_charge_deducted: true, usage_webhook_fulfilled: false, included_pages_used: 0, charged_pages: 5, allowance_remaining: null,
    });
    const sent = smsCalls("fax/send")[0].data;
    assert.deepEqual([sent.usage_charge_deducted, sent.usage_deducted_amount, sent.usage_wallet_deducted, sent.fax_cost, sent.fax_rate, sent.pageCount], [true, 0.035, 0.035, 0.035, 0.007, 5]);
    assert.equal("allowance_pages" in sent, false);
    assert.equal("allowance_period" in sent, false);
    /* an allowance of 0 is no allowance either */
    withLine({ fax_included_pages: 0 });
    await send();
    assert.deepEqual(world.sms.calls.map((entry) => entry.endpoint), ["fax/send"]);
    assert.deepEqual(balances(), { credits: 0, wallet: 9.965 });
});

test("send: more pages than max_pages_per_fax is refused before anything is claimed, charged or sent", async () => {
    withLine({ fax_included_pages: 500, fax_max_pages_per_fax: 4 });
    const out = await send();
    assert.equal(out.statusCode, 422);
    assert.equal(out.body.error.message, "This fax has 5 pages. The most that can be sent in one fax is 4.");
    assert.deepEqual([world.sms.calls, world.reserveCalls], [[], []]);
    assert.deepEqual(balances(), { credits: 0, wallet: 10 });
    /* at the limit it goes */
    withLine({ fax_max_pages_per_fax: 5 });
    assert.equal((await send()).statusCode, 200);
    /* and with no limit set, no limit is invented */
    withLine(null);
    world.company.amount = 1000;
    assert.equal((await send({ pageCount: 5000 })).statusCode, 200);
});

test("send: a fax wholly inside the allowance is charged nothing and needs no balance", async () => {
    withLine({ fax_included_pages: 500 });
    world.company.amount = 0;
    world.company.credits = 0;
    const out = await send();
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.deepEqual(world.reserveCalls, [], "the billing helper refuses a charge of nothing, so it is not asked");
    assert.deepEqual(balances(), { credits: 0, wallet: 0 });
    assert.deepEqual(smsCalls("fax/allowance/claim").map((entry) => entry.data), [{ line: FAX_LINE, pages: 5, included: 500 }]);
    assert.deepEqual(out.body.data.fax_details, {
        fax_rate: 0.007, page_count: 5, fax_cost: 0, credits_used: 0, credits_remaining: null, wallet_amount_used: 0,
        usage_charge_deducted: false, usage_webhook_fulfilled: false, included_pages_used: 5, charged_pages: 0, allowance_remaining: 495,
    });
    const sent = smsCalls("fax/send")[0].data;
    assert.deepEqual([sent.allowance_pages, sent.allowance_period, sent.usage_charge_deducted, sent.usage_deducted_amount, sent.usage_credits_deducted, sent.usage_wallet_deducted, sent.fax_cost, sent.pageCount],
        [5, PERIOD, false, 0, 0, 0, 0, 5]);
    assert.equal(usedOn(FAX_LINE), 5);
    /* the opposite: the same fax, the same empty balance, no allowance - refused for want of money */
    withLine(null);
    world.company.amount = 0;
    const unpaid = await send();
    assert.equal(unpaid.statusCode, 422);
    assert.equal(smsCalls("fax/send").length, 0);
});

test("send: a fax partly inside the allowance is charged only for the pages beyond it", async () => {
    withLine({ fax_included_pages: 500 });
    world.sms.used.set(`${FAX_LINE}|${PERIOD}`, 498);
    const out = await send();
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.deepEqual(world.reserveCalls, [[COMPANY, 0.021, "fax", true]], "three pages at 0.007, not five");
    assert.deepEqual(balances(), { credits: 0, wallet: 9.979 });
    assert.deepEqual(out.body.data.fax_details, {
        fax_rate: 0.007, page_count: 5, fax_cost: 0.021, credits_used: 0, credits_remaining: 0, wallet_amount_used: 0.021,
        usage_charge_deducted: true, usage_webhook_fulfilled: false, included_pages_used: 2, charged_pages: 3, allowance_remaining: 0,
    });
    const sent = smsCalls("fax/send")[0].data;
    assert.deepEqual([sent.allowance_pages, sent.allowance_period, sent.usage_charge_deducted, sent.usage_deducted_amount, sent.usage_wallet_deducted, sent.fax_cost, sent.pageCount],
        [2, PERIOD, true, 0.021, 0.021, 0.021, 5]);
});

test("send: once the allowance is used up every page is charged again", async () => {
    withLine({ fax_included_pages: 500 });
    world.sms.used.set(`${FAX_LINE}|${PERIOD}`, 500);
    const out = await send();
    assert.deepEqual(world.reserveCalls, [[COMPANY, 0.035, "fax", true]]);
    assert.deepEqual([out.body.data.fax_details.included_pages_used, out.body.data.fax_details.charged_pages, out.body.data.fax_details.allowance_remaining], [0, 5, 0]);
    assert.equal(smsCalls("fax/send")[0].data.allowance_pages, 0);
});

test("send: the allowance is per line - one busy line does not use up another's", async () => {
    withLine({ fax_included_pages: 500 });
    world.numbers.push(lineRowOf({ did_number: SECOND_LINE }));
    world.sms.used.set(`${FAX_LINE}|${PERIOD}`, 500);
    const out = await send({ from: SECOND_LINE });
    assert.deepEqual(world.reserveCalls, []);
    assert.deepEqual([out.body.data.fax_details.included_pages_used, out.body.data.fax_details.allowance_remaining], [5, 495]);
    assert.deepEqual([usedOn(FAX_LINE), usedOn(SECOND_LINE)], [500, 5]);
});

test("send: the charge fails - the pages claimed go back, and nothing is sent", async () => {
    withLine({ fax_included_pages: 500 });
    world.sms.used.set(`${FAX_LINE}|${PERIOD}`, 498);
    world.company.amount = 0.001;
    const out = await send();
    assert.equal(out.statusCode, 422);
    assert.equal(out.body.error.message, "Insufficient credits and wallet balance for fax.");
    assert.deepEqual(smsCalls("fax/allowance/release").map((entry) => entry.data), [{ line: FAX_LINE, pages: 2, period: PERIOD }]);
    assert.equal(usedOn(FAX_LINE), 498, "the allowance is where it was");
    assert.equal(smsCalls("fax/send").length, 0);
    assert.deepEqual(balances(), { credits: 0, wallet: 0.001 });
});

test("send: the SMS service refuses the fax - the charge AND the pages claimed both go back", async () => {
    withLine({ fax_included_pages: 500 });
    world.sms.used.set(`${FAX_LINE}|${PERIOD}`, 498);
    world.sms.send = () => { throw new W.SmsApiError("The carrier refused the fax.", 502); };
    const out = await send();
    assert.equal(out.statusCode, 502);
    assert.deepEqual(smsCalls("fax/allowance/release").map((entry) => entry.data), [{ line: FAX_LINE, pages: 2, period: PERIOD }]);
    assert.equal(usedOn(FAX_LINE), 498);
    assert.deepEqual(balances(), { credits: 0, wallet: 10 });
    assert.deepEqual(world.rollbackCalls.map((entry) => entry[1].walletDeducted), [0.021]);
    /* the opposite: a fax that went keeps its pages and its charge */
    withLine({ fax_included_pages: 500 });
    world.sms.used.set(`${FAX_LINE}|${PERIOD}`, 498);
    await send();
    assert.deepEqual([smsCalls("fax/allowance/release").length, usedOn(FAX_LINE), world.rollbackCalls.length], [0, 500, 0]);
    assert.deepEqual(balances(), { credits: 0, wallet: 9.979 });
});

test("send: a fax already sent (duplicate: true) gives back the pages it claimed as well as the charge", async () => {
    withLine({ fax_included_pages: 500 });
    world.sms.used.set(`${FAX_LINE}|${PERIOD}`, 498);
    world.sms.send = () => ({ faxId: "fax-1", status: "delivered", pageCount: 5, duplicate: true });
    const out = await send();
    assert.equal(out.statusCode, 200);
    assert.deepEqual(out.body.data.fax_details, { duplicate: true, usage_charge_deducted: false, fax_cost: 0, fax_rate: 0.007, page_count: 5 }, "the answer the contract states, unchanged");
    assert.deepEqual(smsCalls("fax/allowance/release").map((entry) => entry.data), [{ line: FAX_LINE, pages: 2, period: PERIOD }]);
    assert.equal(usedOn(FAX_LINE), 498);
    assert.deepEqual(balances(), { credits: 0, wallet: 10 });
    /* a duplicate that was wholly inside the allowance: pages back, and no money to move */
    withLine({ fax_included_pages: 500 });
    world.sms.send = () => ({ faxId: "fax-1", duplicate: true });
    await send();
    assert.deepEqual([usedOn(FAX_LINE), world.reserveCalls.length, smsCalls("fax/allowance/release").length], [0, 0, 1]);
    assert.deepEqual(balances(), { credits: 0, wallet: 10 });
    /* only duplicate: true gives anything back */
    for (const almost of [false, "true", 1, undefined]) {
        withLine({ fax_included_pages: 500 });
        world.sms.send = () => ({ faxId: "fax-1", duplicate: almost });
        await send();
        assert.deepEqual([usedOn(FAX_LINE), smsCalls("fax/allowance/release").length], [5, 0], `duplicate: ${String(almost)}`);
    }
});

test("send: a claim is given back at most once, and not at all when it took no free page", async () => {
    /* the SMS service's release is not idempotent */
    withLine({ fax_included_pages: 500 });
    world.sms.send = () => { throw new W.SmsApiError("The carrier refused the fax.", 502); };
    await send();
    assert.equal(smsCalls("fax/allowance/release").length, 1);
    withLine({ fax_included_pages: 500 });
    world.sms.send = () => ({ faxId: "fax-1", duplicate: true });
    await send();
    assert.equal(smsCalls("fax/allowance/release").length, 1);
    /* nothing free was taken: there is nothing to give back, and a release of 0 pages would be refused */
    withLine({ fax_included_pages: 500 });
    world.sms.used.set(`${FAX_LINE}|${PERIOD}`, 500);
    world.sms.send = () => { throw new W.SmsApiError("The carrier refused the fax.", 502); };
    await send();
    assert.equal(smsCalls("fax/allowance/release").length, 0);
    assert.deepEqual(balances(), { credits: 0, wallet: 10 }, "the charge still goes back");
});

test("send: if the allowance cannot be asked the fax is NOT sent - neither sent free nor charged for pages that may be free", async () => {
    for (const failure of [new W.SmsApiError("SMS API request timed out #fax/allowance/claim", 504), new W.SmsApiError("Cannot POST /api/v1/fax/allowance/claim", 404), new W.SmsApiError("The line is not yours.", 403), new Error("ECONNREFUSED")]) {
        withLine({ fax_included_pages: 500 });
        world.sms.claimFails = failure;
        let out;
        const lines = await errorLines(async () => { out = await send(); });
        assert.equal(out.statusCode, 503, failure.message);
        assert.equal(out.body.error.message, "The fax was not sent: this line's included pages could not be checked. Nothing was charged. Please try again in a moment.");
        assert.deepEqual(world.sms.calls.map((entry) => entry.endpoint), ["fax/allowance/claim"], "no send, and no release by guesswork");
        assert.deepEqual(world.reserveCalls, []);
        assert.deepEqual(balances(), { credits: 0, wallet: 10 });
        assert.equal(lines.length, 1);
        assert.ok(lines[0].startsWith(`FAX_ALLOWANCE_CLAIM_FAILED company=${COMPANY} line=${FAX_LINE} pages=5 reason=${failure.message}`), lines[0]);
    }
});

test("send: when the SMS service refuses the claim itself (422) nothing was claimed, and its own sentence is passed on", async () => {
    withLine({ fax_included_pages: 500 });
    world.sms.claimFails = new W.SmsApiError("Pages must be a whole number from 1 to 1000", 422);
    let out;
    const lines = await errorLines(async () => { out = await send({ pageCount: 1200 }); });
    assert.equal(out.statusCode, 422);
    assert.equal(out.body.error.message, "Pages must be a whole number from 1 to 1000");
    assert.deepEqual(lines, [], "nothing is in doubt, so nothing is logged for somebody to put right");
    assert.deepEqual([world.sms.calls.map((entry) => entry.endpoint), world.reserveCalls], [["fax/allowance/claim"], []]);
    assert.deepEqual(balances(), { credits: 0, wallet: 10 });
});

test("send: a claim answer that does not add up is treated the same way", async () => {
    const answers = [
        () => ({ free: 9, charged: 0, used: 9, remaining: 491, period: PERIOD }),        // more free pages than the fax has
        () => ({ free: 2, charged: 2, used: 2, remaining: 498, period: PERIOD }),        // a page unaccounted for
        () => ({ free: 5, charged: 0, used: 5, remaining: 495 }),                        // no period
        () => ({ ok: true }),
        () => null,
    ];
    for (const answer of answers) {
        withLine({ fax_included_pages: 500 });
        world.sms.claimAnswer = answer;
        let out;
        const lines = await errorLines(async () => { out = await send(); });
        assert.equal(out.statusCode, 503, JSON.stringify(answer()));
        assert.deepEqual([world.sms.calls.map((entry) => entry.endpoint), world.reserveCalls], [["fax/allowance/claim"], []]);
        assert.match(lines[0], /^FAX_ALLOWANCE_CLAIM_FAILED .*reason=the answer could not be read/);
    }
});

test("send: a claim that cannot be given back does not hide why the send failed, and leaves one line", async () => {
    withLine({ fax_included_pages: 500 });
    world.sms.send = () => { throw new W.SmsApiError("The carrier refused the fax.", 502); };
    world.sms.releaseFails = new W.SmsApiError("SMS API is temporarily unavailable #fax/allowance/release", 503);
    let out;
    const lines = await errorLines(async () => { out = await send(); });
    assert.equal(out.statusCode, 502);
    assert.equal(out.body.error.message, "The carrier refused the fax.");
    assert.deepEqual(lines, [`FAX_ALLOWANCE_NOT_RETURNED company=${COMPANY} line=${FAX_LINE} pages=5 period=${PERIOD} reason=SMS API is temporarily unavailable #fax/allowance/release`]);
});

test("send: a line that exists keeps its allowance when licences are no longer on sale", async () => {
    for (const off of [{ purchasable: 0 }, { status: "D" }]) {
        withLine({ fax_included_pages: 500 }, off);
        const out = await send();
        assert.equal(out.statusCode, 200, JSON.stringify(off));
        assert.deepEqual([out.body.data.fax_details.included_pages_used, world.reserveCalls.length], [5, 0]);
    }
    withLine({ fax_included_pages: 500 });
    world.overrides = [{ addon_uuid: "addon-fax", plan_uuid: PLAN, state: "NOT_AVAILABLE", override_price: null }];
    assert.equal((await send()).body.data.fax_details.included_pages_used, 5);
});

test("send: the checks from earlier rounds still come first - nothing is claimed for a line that is not the sender's", async () => {
    withLine({ fax_included_pages: 500 });
    const out = await send({}, { uuid: COLLEAGUE });
    assert.equal(out.statusCode, 403);
    assert.equal(out.body.error.message, "That fax number is not assigned to you.");
    assert.deepEqual(world.sms.calls, []);
});

test("send: paid from credits when the plan covers the destination, for the charged pages only", async () => {
    withLine({ fax_included_pages: 500 });
    world.sms.used.set(`${FAX_LINE}|${PERIOD}`, 498);
    world.company.credits = 5;
    const out = await send();
    assert.deepEqual(balances(), { credits: 4.979, wallet: 10 });
    assert.deepEqual([out.body.data.fax_details.credits_used, out.body.data.fax_details.credits_remaining, out.body.data.fax_details.wallet_amount_used], [0.021, 4.979, 0]);
});

/* =============================================================================
 * POST /api/fax/usage
 * ========================================================================== */

const usageWorld = () => {
    reset();
    fromGrants({ fax_included_pages: 500 });
    world.numbers = [
        lineRowOf({ did_number: FAX_LINE, user_uuid: ADMIN, created_at: "2026-09-01" }),
        lineRowOf({ did_number: SECOND_LINE, user_uuid: COLLEAGUE, created_at: "2026-09-02" }),
        lineRowOf({ did_number: "+12125550102", user_uuid: COLLEAGUE, deleted_at: new Date() }),
        lineRowOf({ did_number: "+12125550103", user_uuid: STRANGER, company_uuid: OTHER_COMPANY }),
        lineRowOf({ did_number: "+12125550104", user_uuid: ADMIN, is_fax_enabled: false }),
    ];
    world.sms.usage = (data) => ({
        period: data.period || PERIOD,
        lines: data.lines.map((line) => (line === FAX_LINE
            ? { line, used: 120, faxes: 14, pages: 120, charged_pages: 0, cost: 0 }
            : { line, used: 500, faxes: 60, pages: 640, charged_pages: 140, cost: 0.98 })),
    });
};

test("usage: somebody who may buy numbers sees every fax line of the company, with the document's fields", async () => {
    usageWorld();
    const out = await withEnv({ PERMISSION_ENFORCE: "enforce" }, () => call(fax.faxUsage, {}));
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.deepEqual(out.body.data.result, {
        period: PERIOD,
        included_pages: 500,
        lines: [
            { did_number: FAX_LINE, user_uuid: ADMIN, user_name: "Ada Admin", used: 120, remaining: 380, faxes: 14, pages: 120, charged_pages: 0, cost: 0 },
            { did_number: SECOND_LINE, user_uuid: COLLEAGUE, user_name: "Cole League", used: 500, remaining: 0, faxes: 60, pages: 640, charged_pages: 140, cost: 0.98 },
        ],
    });
    /* the SMS service was asked about those two lines and no others: not the released one, not another company's, not a voice number */
    assert.deepEqual(smsCalls("fax/usage").map((entry) => entry.data), [{ lines: [FAX_LINE, SECOND_LINE] }]);
});

test("usage: a person without the buying permission sees their own lines only", async () => {
    usageWorld();
    world.permissions = ["virtual_numbers.action.assign_number"];
    const out = await withEnv({ PERMISSION_ENFORCE: "enforce" }, () => call(fax.faxUsage, {}, { uuid: COLLEAGUE }));
    assert.deepEqual(out.body.data.result.lines.map((line) => line.did_number), [SECOND_LINE]);
    assert.deepEqual(smsCalls("fax/usage")[0].data, { lines: [SECOND_LINE] });
    /* and where the guards only report, that still does not show everybody's lines */
    usageWorld();
    world.permissions = [];
    const reported = await withEnv({ PERMISSION_ENFORCE: undefined, FAX_PERMISSION_MODE: "report" }, () => call(fax.faxUsage, {}, { uuid: COLLEAGUE }));
    assert.deepEqual(reported.body.data.result.lines.map((line) => line.did_number), [SECOND_LINE]);
    /* nor when the permission cannot be checked at all */
    usageWorld();
    world.permissionCheckFails = true;
    let unchecked;
    await errorLines(async () => { unchecked = await call(fax.faxUsage, {}, { uuid: COLLEAGUE }); });
    assert.deepEqual(unchecked.body.data.result.lines.map((line) => line.did_number), [SECOND_LINE]);
});

test("usage: the month asked for is the month reported; a month that is not one is refused", async () => {
    usageWorld();
    const out = await call(fax.faxUsage, { period: "2026-09" });
    assert.equal(out.body.data.result.period, "2026-09");
    assert.deepEqual(smsCalls("fax/usage")[0].data, { lines: [FAX_LINE, SECOND_LINE], period: "2026-09" });
    for (const bad of ["2026-13", "September", 202609, "2026-09-01"]) {
        usageWorld();
        const refused = await call(fax.faxUsage, { period: bad });
        assert.deepEqual([refused.statusCode, refused.body.message, world.sms.calls.length], [422, "The period must be a month written as YYYY-MM.", 0], String(bad));
    }
});

test("usage: with no allowance set, included_pages and every remaining are null", async () => {
    usageWorld();
    fromGrants(null);
    const result = (await call(fax.faxUsage, {})).body.data.result;
    assert.equal(result.included_pages, null);
    assert.deepEqual(result.lines.map((line) => line.remaining), [null, null]);
    assert.deepEqual(result.lines.map((line) => line.charged_pages), [0, 140]);
});

test("usage: a company with no fax lines gets an empty list, and the SMS service is not asked", async () => {
    reset();
    const out = await call(fax.faxUsage, {});
    assert.equal(out.statusCode, 200);
    assert.deepEqual([out.body.data.result.lines, out.body.data.result.included_pages, world.sms.calls.length], [[], null, 0]);
    assert.match(out.body.data.result.period, /^\d{4}-\d{2}$/);
});

test("usage: when the SMS service cannot answer, that is what the caller is told", async () => {
    usageWorld();
    world.sms.usage = () => { throw new W.SmsApiError("SMS API is temporarily unavailable #fax/usage", 503); };
    const down = await call(fax.faxUsage, {});
    assert.deepEqual([down.statusCode, down.body.message], [503, "SMS API is temporarily unavailable #fax/usage"]);
    usageWorld();
    world.sms.usage = () => ({ ok: true });
    const unreadable = await call(fax.faxUsage, {});
    assert.deepEqual([unreadable.statusCode, unreadable.body.message], [502, "The fax usage could not be read. Please try again."]);
});

/* =============================================================================
 * POST /api/fax/reassign-line
 * ========================================================================== */

const reassign = (body, auth) => call(fax.reassignFaxLine, body, auth);
const lineWorld = () => {
    reset();
    world.numbers = [
        lineRowOf({ uuid: "did-fax", did_number: FAX_LINE, user_uuid: ADMIN, owner_type: "person", owner_uuid: ADMIN }),
        lineRowOf({ uuid: "did-voice", did_number: "+12125550150", is_fax_enabled: false, user_uuid: ADMIN }),
        lineRowOf({ uuid: "did-released", did_number: "+12125550151", deleted_at: new Date() }),
        lineRowOf({ uuid: "did-theirs", did_number: "+12125550152", company_uuid: OTHER_COMPANY, user_uuid: STRANGER }),
    ];
    return world.numbers[0];
};

test("reassign-line: the line goes to the named person - that one field, saved through the model so the owner columns follow", async () => {
    const line = lineWorld();
    const before = Object.assign({}, line);
    const out = await reassign({ uuid: "did-fax", assign_to_user_uuid: COLLEAGUE });
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.deepEqual(out.body, { success: true, data: { message: "Fax line assigned.", result: { uuid: "did-fax", did_number: FAX_LINE, user_uuid: COLLEAGUE } } });
    assert.deepEqual([line.user_uuid, line.owner_type, line.owner_uuid], [COLLEAGUE, "person", COLLEAGUE]);
    assert.deepEqual(world.did.saved, ["did-fax"], "an instance save, which is what runs the owner hook");
    assert.deepEqual(world.did.bulkUpdates, [], "not a bulk update");
    /* nothing else on the row moved: no call handling, not marked as included with the plan, no cost */
    for (const key of Object.keys(before)) {
        if (!["user_uuid", "owner_type", "owner_uuid"].includes(key)) assert.deepEqual(line[key], before[key], key);
    }
    assert.deepEqual([line.forward_call_actions, line.type, line.monthly_cost, line.is_fax_enabled], [null, "P", 0, true]);
    /* nobody's caller ID was touched, no licence was used, no money moved, no carrier was asked */
    assert.equal(world.users[COLLEAGUE].caller_id, undefined);
    assert.deepEqual([world.payments, world.reserveCalls, world.bills, world.telnyx.orders, world.held, world.sms.calls], [[], [], [], [], [], []]);
});

test("reassign-line: null means nobody - the line is unassigned, and its owner columns say so", async () => {
    const line = lineWorld();
    const out = await reassign({ uuid: "did-fax", assign_to_user_uuid: null });
    assert.deepEqual(out.body, { success: true, data: { message: "Fax line unassigned.", result: { uuid: "did-fax", did_number: FAX_LINE, user_uuid: null } } });
    assert.deepEqual([line.user_uuid, line.owner_type, line.owner_uuid], [null, "none", null]);
    /* and it can be given to somebody again - the state a fax number restored from Undo is in */
    const again = await reassign({ uuid: "did-fax", assign_to_user_uuid: COLLEAGUE });
    assert.equal(again.statusCode, 200);
    assert.deepEqual([line.user_uuid, line.owner_type, line.owner_uuid], [COLLEAGUE, "person", COLLEAGUE]);
});

test("reassign-line: a line that is not this company's, is released, or does not exist is answered 404 the same way - and not touched", async () => {
    for (const uuid of ["did-theirs", "did-released", "did-nowhere"]) {
        lineWorld();
        const before = world.numbers.map((row) => row.user_uuid);
        const out = await reassign({ uuid, assign_to_user_uuid: COLLEAGUE });
        assert.deepEqual([out.statusCode, out.body], [404, { success: false, message: "That fax line is not on this account." }], uuid);
        assert.deepEqual([world.did.saved, world.numbers.map((row) => row.user_uuid)], [[], before], uuid);
    }
});

test("reassign-line: a voice number is refused - this action is for fax lines", async () => {
    lineWorld();
    const out = await reassign({ uuid: "did-voice", assign_to_user_uuid: COLLEAGUE });
    assert.deepEqual([out.statusCode, out.body], [422, { success: false, message: "That number is not a fax line." }]);
    assert.deepEqual([world.did.saved, world.numbers[1].user_uuid], [[], ADMIN]);
});

test("reassign-line: the person must be in this company; a line is never handed to an outsider", async () => {
    for (const person of [STRANGER, "u-nobody"]) {
        const line = lineWorld();
        const out = await reassign({ uuid: "did-fax", assign_to_user_uuid: person });
        assert.deepEqual([out.statusCode, out.body], [422, { success: false, message: "That person is not on this account." }], person);
        assert.deepEqual([world.did.saved, line.user_uuid], [[], ADMIN]);
    }
});

test("reassign-line: who the line is for has to be SAID - a request that leaves it out does not unassign", async () => {
    for (const body of [{ uuid: "did-fax" }, { uuid: "did-fax", assign_to_user_uuid: "" }, { uuid: "did-fax", assign_to_user_uuid: undefined }, { uuid: "did-fax", assign_to_user_uuid: 7 }, { uuid: "did-fax", assign_to_user_uuid: ["x"] }]) {
        const line = lineWorld();
        const out = await reassign(body);
        assert.deepEqual([out.statusCode, out.body.message], [422, "Say who the line is for: a person's uuid, or null for nobody."], JSON.stringify(body));
        assert.deepEqual([world.did.saved, line.user_uuid], [[], ADMIN]);
    }
    for (const body of [{}, { assign_to_user_uuid: COLLEAGUE }, { uuid: "", assign_to_user_uuid: COLLEAGUE }, { uuid: 5, assign_to_user_uuid: COLLEAGUE }]) {
        lineWorld();
        const out = await reassign(body);
        assert.deepEqual([out.statusCode, out.body.message, world.did.saved], [422, "Say which fax line: its uuid.", []], JSON.stringify(body));
    }
});

test("reassign-line: it works on a trial, with no licence on sale, and with no licence spare - it buys nothing", async () => {
    const line = lineWorld();
    world.company.is_trial = "Y";
    world.catalogue = [];
    world.held = [];
    const out = await reassign({ uuid: "did-fax", assign_to_user_uuid: COLLEAGUE });
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal(line.user_uuid, COLLEAGUE);
});

test("reassign-line: giving it to the person who already has it is not an error, and puts stale owner columns right", async () => {
    const line = lineWorld();
    line.owner_type = null;
    line.owner_uuid = null;      // the line on 695 today: written by hand, before the hook was known about
    const out = await reassign({ uuid: "did-fax", assign_to_user_uuid: ADMIN });
    assert.equal(out.statusCode, 200);
    assert.deepEqual([line.user_uuid, line.owner_type, line.owner_uuid], [ADMIN, "person", ADMIN]);
});

test("reassign-line: if the row cannot be saved the caller is told, and is not told it moved", async () => {
    lineWorld();
    world.did.saveFails = new Error("Lock wait timeout exceeded");
    const out = await reassign({ uuid: "did-fax", assign_to_user_uuid: COLLEAGUE });
    assert.equal(out.statusCode, 422);
    assert.equal(out.body.success, false);
});

test("reassign-line: the person it was given to can send from it, and the one it was taken from cannot", async () => {
    lineWorld();
    await reassign({ uuid: "did-fax", assign_to_user_uuid: COLLEAGUE });
    assert.equal((await send({}, { uuid: COLLEAGUE })).statusCode, 200);
    const refused = await send({}, { uuid: ADMIN });
    assert.deepEqual([refused.statusCode, refused.body.error.message], [403, "That fax number is not assigned to you."]);
});

/* =============================================================================
 * Which guard stands in front of which route
 * ========================================================================== */

test("routes: the licence and usage need a session; adding a line and giving one away need both buying permissions; the old purchase is the retired handler", () => {
    for (const key of Object.keys(require.cache)) {
        if (key.startsWith(path.join(W.DIST, "routers")) || key.startsWith(path.join(W.DIST, "middlewares"))) delete require.cache[key];
    }
    const tag = (name) => Object.assign(() => {}, { tag: name });
    W.stub("middlewares/AuthMiddleware.js", W.asDefault(tag("auth")));
    W.stub("middlewares/PermissionGuard.js", { RequirePermission: (key, options) => tag(`perm:${key}${options && options.mode ? `:${options.mode}` : ""}`) });
    W.stub("middlewares/validator.js", { validate: () => tag("validate") });
    W.stub("middlewares/TelnyxWebhookAuth.js", W.asDefault(tag("signature")));
    /* Each handler is named by the controller method it wraps. */
    W.stub("helpers/responseHelper.js", { catchErrors: (fn) => tag(`handler:${fn.method}`) });
    W.stub("controllers/FaxController.js", W.asDefault(class { constructor() { return new Proxy({}, { get: (_, name) => Object.assign(() => {}, { method: name }) }); } }));
    delete process.env.FAX_PERMISSION_MODE;
    const router = require(at("routers/faxRoute.js")).default;
    const routes = {};
    for (const layer of router.stack) {
        if (!layer.route) continue;
        for (const method of Object.keys(layer.route.methods)) routes[`${method.toUpperCase()} ${layer.route.path}`] = layer.route.stack.map((s) => s.handle.tag || "inline");
    }
    const BUY = "perm:virtual_numbers.action.buy";
    const ASSIGN = "perm:virtual_numbers.action.assign_number";
    assert.deepEqual(routes["POST /licence"], ["auth", "handler:faxLicence"]);
    assert.deepEqual(routes["POST /usage"], ["auth", "handler:faxUsage"]);
    assert.deepEqual(routes["POST /assign-line"], ["auth", BUY, ASSIGN, "handler:assignFaxLine"]);
    assert.deepEqual(routes["POST /reassign-line"], ["auth", BUY, ASSIGN, "handler:reassignFaxLine"]);
    assert.deepEqual(routes["POST /buy-did-numbers"], ["auth", BUY, ASSIGN, "handler:buyFaxDidNumberRetired"]);
    assert.deepEqual(routes["POST /send"], ["auth", "handler:sendFax"]);
    assert.deepEqual(routes["POST /reserve-did-number"], ["auth", BUY, ASSIGN, "validate", "handler:reserveFaxDidNumber"]);
    /* The third round (apply-numbers-round-3.sh) adds one route, the fax
       history: a session, and the controller decides whose lines are shown;
       and it answers the carrier's webhooks through a wrapper of its own
       ("inline" here: not one of the name tags), so that the carrier is told
       the event was taken and nothing else - decided, and tested, in
       ../../numbers-round-3/test/. */
    const ROUND3 = require("node:fs").existsSync(at("helpers/numbersRound3.js"));
    assert.deepEqual(routes["POST /webhook/inbound"], ROUND3 ? ["signature", "inline"] : ["signature", "handler:handleInboundFaxWebhook"]);
    if (ROUND3) assert.deepEqual(routes["POST /ledger"], ["auth", "handler:faxLedger"]);
    assert.equal(Object.keys(routes).length, ROUND3 ? 15 : 14, "a route was added without deciding who may call it");
    assert.equal(Object.values(routes).some((chain) => chain.includes("handler:buyFaxDidNumber")), false, "no route reaches the old purchase");
});

test("the sentences in the answers are the document's", () => {
    assert.equal(L.RETIRED, "Fax lines are added with a fax licence. Buy a licence, then add the line.");
    assert.equal(L.NO_SPARE, "No fax licence is spare.");
});
