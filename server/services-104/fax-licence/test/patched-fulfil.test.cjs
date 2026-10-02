/* A paid add-on is recorded when its payment succeeds - in the purchase request
 * itself, without waiting for the payment webhook - and the two never both
 * write. Loaded from a dist/ tree:
 *
 *   FAX_LICENCE_DIST=/path/to/dist node --test test/patched-fulfil.test.cjs
 *
 * The webhook here is NOT a stand-in. It is default-api's own
 * controllers/Stripe/PaymentController.paymentStatusWebhook, which this patch
 * does not touch, run against the same stand-in database as the patched
 * purchase. So "the request writes what the webhook writes" and "whichever
 * runs second does nothing" are tested against the real other half.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const W = require("./world.cjs");
const { world, reset, res, at, errorLines, catchErrors, stub, asDefault, heldRow, COMPANY, ADMIN, PLAN } = W;
const { UniqueConstraintError } = require(path.join(W.DIST, "..", "node_modules", "sequelize"));

/* What the payment controller pulls in and the add-on branch does not use. */
for (const rel of ["models/CompanyLicense.js", "models/DeviceSecurityModel.js", "models/RequestPlan.js", "models/PaymentDispute.js", "controllers/DID/DidwwControllerOwn.js"]) stub(rel, asDefault({}));
for (const rel of ["helpers/authHelper.js", "services/SocketApiService.js", "services/alerts/AlertService.js"]) stub(rel, {});
/* One row per event: the webhook's own guard against the same event twice. */
stub("models/PaymentWebhook.js", asDefault({
    create: async (row) => {
        if (world.webhookEvents.includes(row.event_id)) throw new UniqueConstraintError({});
        world.webhookEvents.push(row.event_id);
        return row;
    },
}));
stub("controllers/SmsController.js", { SmsController: { sendNotification: async (payload) => { world.notifications.push(payload.socket_notification.data.description); } } });

const AddonCatalogue = require(at("helpers/AddonCatalogue.js"));
const store = require(at("helpers/faxLicenceStore.js"));
const CompanyAddonController = require(at("controllers/CompanyAddonController.js")).default;
const addons = new CompanyAddonController();
const PaymentController = require(at("controllers/Stripe/PaymentController.js")).default;
const payments = new PaymentController();

const CARD = { type: "new", payment_method_id: "pm_test_1" };
const buy = async (body = { addon_id: "ai-copilot", qty: 2, payment: CARD }) => {
    const out = res();
    await catchErrors(addons.buy)({ auth: { company_uuid: COMPANY, uuid: ADMIN, first_name: "Ada", plan_uuid: PLAN }, body, headers: {} }, out);
    return out;
};
/* The payment provider's event for a payment that succeeded, through the real webhook. */
let eventSerial = 0;
const webhook = async (intent, eventId) => {
    const out = res();
    const event = { id: eventId || `evt_${++eventSerial}`, type: "payment_intent.succeeded", data: { object: Object.assign({}, intent, { status: "succeeded" }) } };
    const { log } = console;
    console.log = () => {};
    try { await payments.paymentStatusWebhook({ body: event, headers: { "stripe-signature": "t=1,v1=standin" } }, out); } finally { console.log = log; }
    return out;
};
/* helpers/AddonCatalogue reads the catalogue into its cache when it is loaded. */
const cacheReady = async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve)); };
const start = async () => { reset(); world.company.db_name = "mcm_test"; await cacheReady(); };
/* A row without the ids that differ from one run to the next. */
const comparable = (row) => { const copy = Object.assign({}, row); delete copy.uuid; if (copy.purchase_detail) copy.purchase_detail = Object.assign({}, copy.purchase_detail, { addon_uuid: "-" }); return copy; };
const switchOn = () => world.company.plan_features.advance_call_management && world.company.plan_features.advance_call_management.access.TRANSCRIPTION;

/* =============================================================================
 * The request records it
 * ========================================================================== */

test("a payment that succeeds records the add-on in the request: the row, its switch and the ledger entry", async () => {
    await start();
    const out = await buy();
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.deepEqual(out.body, { success: true, data: { message: "Payment completed successfully", result: { requires_action: false, payment_intent: "pi_test_1_secret_x", payment_verified: true, fulfilled: true } } });
    assert.equal(world.held.length, 1);
    const row = world.held[0];
    assert.deepEqual([row.company_uuid, row.user_uuid, row.addon_id, row.name, row.qty, row.unit_price, row.setup_fee, row.per, row.entitlement_key, row.status, row.ends_at, row.charge_token],
        [COMPANY, ADMIN, "ai-copilot", "AI Copilot", 2, 10, 0, "seat", "advance_call_management.access.TRANSCRIPTION", "ACTIVE", null, "pi_test_1"]);
    assert.equal(switchOn(), true);
    assert.equal(world.bills.length, 1);
    const bill = world.bills[0];
    assert.deepEqual([bill.type, bill.mode, bill.desc, bill.amount, bill.total_amount, bill.status, bill.total_license, bill.charge_token, bill.payment_method_id, bill.last_four_digit, bill.brand, bill.company_uuid, bill.user_uuid],
        ["Add-on Purchase", "Credit Card", "Add-on: AI Copilot x 2", "10", 20, "Completed", 2, "pi_test_1", "pm_test_1", "4242", "visa", COMPANY, ADMIN]);
    assert.deepEqual(bill.purchase_detail, { addon_id: "ai-copilot", addon_uuid: row.uuid, qty: 2, unit_price: "10", monthly_price: "20", setup_fee: "0", prorated_unit: "10", entitlement_key: "advance_call_management.access.TRANSCRIPTION" });
});

/* The back office has given the add-on a one-off fee - in the table, and in the
   copy of the catalogue helpers/AddonCatalogue keeps (as it is once that copy
   has caught up). The copy is this process's and outlives a test: `work` runs
   with the fee and the copy is put back afterwards. */
const withSetupFee = async (work) => {
    const copy = AddonCatalogue.findAddon("ai-copilot");
    const was = copy.setup_fee;
    copy.setup_fee = 2;
    try { return await work(() => { world.catalogue[1].setup_fee = "2.00"; }); } finally { copy.setup_fee = was; }
};

test("what the request writes is exactly what the webhook writes for the same payment", async () => {
    await withSetupFee(async (inTheTable) => {
        /* the request */
        await start();
        world.overrides = [{ addon_uuid: "addon-copilot", plan_uuid: PLAN, state: "ADD_ON", override_price: "7.5000" }];
        inTheTable();
        await buy({ addon_id: "ai-copilot", qty: 3, payment: CARD });
        const byRequest = { held: world.held.map(comparable), bills: world.bills.map(comparable), features: JSON.stringify(world.company.plan_features) };
        assert.equal(byRequest.held.length, 1);
        /* the webhook, for a payment the request left alone */
        await start();
        world.overrides = [{ addon_uuid: "addon-copilot", plan_uuid: PLAN, state: "ADD_ON", override_price: "7.5000" }];
        inTheTable();
        world.stripe.intentStatus = "processing";
        await buy({ addon_id: "ai-copilot", qty: 3, payment: CARD });
        assert.deepEqual([world.held, world.bills], [[], []], "a payment still processing is the webhook's");
        const answered = await webhook(world.payments[0].intent);
        assert.equal(answered.statusCode, 200, JSON.stringify(answered.body));
        const byWebhook = { held: world.held.map(comparable), bills: world.bills.map(comparable), features: JSON.stringify(world.company.plan_features) };
        assert.deepEqual(byRequest, byWebhook);
        assert.equal(byWebhook.held[0].unit_price, 7.5, "the plan's own price, on the row either way");
        assert.equal(byWebhook.held[0].setup_fee, 2);
        assert.equal(byWebhook.bills[0].total_amount, 28.5);
    });
});

/* =============================================================================
 * Whichever runs second does nothing
 * ========================================================================== */

const onlyOnce = (label) => {
    assert.equal(world.held.length, 1, `${label}: one add-on row`);
    assert.equal(world.bills.length, 1, `${label}: one ledger row`);
    assert.equal(world.held[0].qty, 2);
    assert.equal(world.bills[0].purchase_detail.addon_uuid, world.held[0].uuid);
};

test("the request first, the webhook second: the webhook finds the ledger row and writes nothing", async () => {
    await start();
    await buy();
    const answered = await webhook(world.payments[0].intent);
    assert.equal(answered.statusCode, 200);
    onlyOnce("request, then webhook");
    /* the same event delivered again is nothing new either */
    await webhook(world.payments[0].intent, "evt_again");
    await webhook(world.payments[0].intent, "evt_again");
    onlyOnce("and again");
});

test("the webhook first, the request second: the request finds the ledger row and writes nothing", async () => {
    await start();
    world.stripe.onIntent = async (intent) => { await webhook(intent); };
    const out = await buy();
    assert.equal(out.statusCode, 200);
    assert.deepEqual([out.body.data.result.payment_verified, out.body.data.result.fulfilled, out.body.data.message], [true, true, "Payment completed successfully"]);
    onlyOnce("webhook, then request");
});

test("both at once: the company's row is locked by one, and the other finds the work done", async () => {
    /* the webhook starts first */
    await start();
    let running;
    world.stripe.onIntent = (intent) => { running = webhook(intent); };
    await buy();
    await running;
    onlyOnce("webhook started first");
    /* the request starts first */
    await start();
    world.stripe.onIntent = (intent) => { running = new Promise((resolve) => setImmediate(resolve)).then(() => webhook(intent)); };
    await buy();
    await running;
    onlyOnce("request started first");
    /* two requests' worth of fulfilment for one payment, at the same instant */
    await start();
    world.stripe.intentStatus = "processing";
    await buy();
    const intent = Object.assign({}, world.payments[0].intent, { status: "succeeded" });
    const results = await Promise.all([store.fulfilPaidAddon({ intent, company: world.company, userUuid: ADMIN }), store.fulfilPaidAddon({ intent, company: world.company, userUuid: ADMIN }), webhook(intent)]);
    onlyOnce("three at once");
    assert.ok(results.slice(0, 2).filter((result) => result.written).length <= 1, "the two request-side calls did not both write");
});

test("two separate payments are two purchases: each is recorded once", async () => {
    await start();
    await buy();
    await buy();
    assert.deepEqual([world.held.length, world.bills.length], [2, 2]);
    assert.deepEqual(world.bills.map((bill) => bill.charge_token), ["pi_test_1", "pi_test_2"]);
    await webhook(world.payments[0].intent);
    await webhook(world.payments[1].intent);
    assert.deepEqual([world.held.length, world.bills.length], [2, 2]);
});

/* =============================================================================
 * Any other status is the webhook's, as before
 * ========================================================================== */

test("a payment that needs authentication, or is still processing, is left to the webhook exactly as before", async () => {
    await start();
    world.stripe.intentStatus = "requires_action";
    const needsAction = await buy();
    assert.deepEqual(needsAction.body, { success: true, data: { message: "Payment initiated. Please complete authentication to proceed.", result: { requires_action: true, payment_intent: "pi_test_1_secret_x", payment_verified: false } } });
    assert.deepEqual([world.held, world.bills, world.stripe.cardLookups], [[], [], []]);
    for (const status of ["processing", "requires_payment_method", "requires_capture", "canceled"]) {
        await start();
        world.stripe.intentStatus = status;
        const out = await buy();
        assert.deepEqual(out.body.data, { message: "Payment initiated.", result: { requires_action: false, payment_intent: "pi_test_1_secret_x", payment_verified: false } }, status);
        assert.deepEqual([world.held, world.bills], [[], []], status);
    }
    /* and the fulfilment itself refuses a payment that has not succeeded, whoever calls it */
    await start();
    for (const status of ["requires_action", "processing", undefined]) {
        await assert.rejects(store.fulfilPaidAddon({ intent: { id: "pi_x", status, amount: 2000, payment_method: "pm_1", metadata: { triggered_by: "buy_addon", addon_id: "ai-copilot", qty: "2" } }, company: world.company, userUuid: ADMIN }), /has not succeeded/);
    }
    await assert.rejects(store.fulfilPaidAddon({ intent: { id: "pi_x", status: "succeeded", amount: 2000, payment_method: "pm_1", metadata: { triggered_by: "add_fund" } }, company: world.company, userUuid: ADMIN }), /not an add-on purchase/);
    assert.deepEqual([world.held, world.bills], [[], []]);
});

/* =============================================================================
 * The card was charged and the add-on could not be recorded
 * ========================================================================== */

test("if recording fails after the charge, the answer is still a success for the payment - one line is logged, nothing is half-written, and the webhook then records it", async () => {
    const failures = [
        ["the card cannot be read", () => { world.stripe.cardFails = new Error("An error occurred with our connection to Stripe."); }, () => { world.stripe.cardFails = null; }, "An error occurred with our connection to Stripe."],
        ["the add-on row cannot be written", () => { world.addonCreateFails = new Error("Lock wait timeout exceeded"); }, () => { world.addonCreateFails = null; }, "Lock wait timeout exceeded"],
        ["the ledger row cannot be written", () => { world.billingCreateFails = new Error("Deadlock found when trying to get lock"); }, () => { world.billingCreateFails = null; }, "Deadlock found when trying to get lock"],
        ["the transaction cannot be committed", () => { world.commitFails = new Error("Connection lost: The server closed the connection."); }, () => { world.commitFails = null; }, "Connection lost: The server closed the connection."],
    ];
    for (const [what, breakIt, mendIt, reason] of failures) {
        await start();
        breakIt();
        let out;
        const lines = await errorLines(async () => { out = await buy(); });
        assert.equal(out.statusCode, 200, what);
        assert.deepEqual(out.body, { success: true, data: { message: "Payment completed successfully. The add-on will appear on your account shortly.", result: { requires_action: false, payment_intent: "pi_test_1_secret_x", payment_verified: true, fulfilled: false } } }, what);
        assert.deepEqual(lines, [`ADDON_FULFIL_DEFERRED intent=pi_test_1 company=${COMPANY} addon=ai-copilot qty=2 amount=20.00 reason=${reason} - the card WAS charged; the add-on is not on the account until the payment webhook records it, or somebody does.`], what);
        assert.equal(lines[0].includes("secret"), false, "the client secret is not in the log");
        assert.deepEqual([world.held, world.bills, switchOn()], [[], [], undefined], `${what}: nothing is left half-written`);
        assert.equal(world.payments.length, 1, "and no second payment was made");
        /* the webhook is the backup: when it comes, it records the purchase in full */
        mendIt();
        await webhook(world.payments[0].intent);
        onlyOnce(what);
    }
});

test("NEGATIVE CONTROL: an add-on the minute-old copy of the catalogue does not hold yet - created, or switched back on, within the minute - is recorded when its payment succeeds", async () => {
    /* helpers/AddonCatalogue keeps a copy of the catalogue and refreshes it every 60 seconds. The quote and the
       purchase read the row itself; the recording read the copy - so this payment was taken and nothing was written. */
    await start();
    const kept = AddonCatalogue.ADDON_CATALOGUE.splice(0, AddonCatalogue.ADDON_CATALOGUE.length);
    let out;
    let lines;
    try { lines = await errorLines(async () => { out = await buy(); }); } finally { AddonCatalogue.ADDON_CATALOGUE.push(...kept); }
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal(out.body.data.result.fulfilled, true);
    assert.deepEqual(lines, [], "nothing was deferred");
    assert.equal(world.held.length, 1);
    const row = world.held[0];
    assert.deepEqual([row.company_uuid, row.user_uuid, row.addon_id, row.name, row.qty, row.unit_price, row.setup_fee, row.per, row.entitlement_key, row.status, row.ends_at, row.charge_token],
        [COMPANY, ADMIN, "ai-copilot", "AI Copilot", 2, 10, 0, "seat", "advance_call_management.access.TRANSCRIPTION", "ACTIVE", null, "pi_test_1"]);
    assert.equal(switchOn(), true, "its switch is on");
    assert.equal(world.bills.length, 1);
    assert.deepEqual([world.bills[0].status, world.bills[0].charge_token, world.bills[0].purchase_detail.addon_uuid], ["Completed", "pi_test_1", row.uuid]);
});

test("what is recorded from the row read now is what would have been recorded from the copy - field for field", async () => {
    const bought = (emptyCopy) => withSetupFee(async (inTheTable) => {
        await start();
        world.overrides = [{ addon_uuid: "addon-copilot", plan_uuid: PLAN, state: "ADD_ON", override_price: "7.5000" }];
        inTheTable();
        const kept = emptyCopy ? AddonCatalogue.ADDON_CATALOGUE.splice(0, AddonCatalogue.ADDON_CATALOGUE.length) : [];
        try { await buy({ addon_id: "ai-copilot", qty: 3, payment: CARD }); } finally { AddonCatalogue.ADDON_CATALOGUE.push(...kept); }
        return { held: world.held.map(comparable), bills: world.bills.map(comparable), features: JSON.stringify(world.company.plan_features) };
    });
    const fromCopy = await bought(false);
    const fromRow = await bought(true);
    assert.equal(fromRow.held.length, 1);
    assert.deepEqual([fromRow.held[0].setup_fee, fromRow.held[0].unit_price], [2, 7.5]);
    assert.deepEqual(fromRow, fromCopy);
});

test("an add-on switched OFF between its quote and its payment is still recorded: it was on sale when it was quoted, and it has been paid for", async () => {
    await start();
    world.stripe.onIntent = () => { world.catalogue[1].status = "D"; };
    const out = await buy();
    assert.equal(out.body.data.result.fulfilled, true, JSON.stringify(out.body));
    assert.deepEqual([world.held.length, world.bills.length, world.held[0].addon_id], [1, 1, "ai-copilot"]);
});

test("a payment that names an add-on that is not in the catalogue at all, or no quantity, is left whole to the webhook - no ledger row without its add-on", async () => {
    await start();
    world.stripe.onIntent = () => { world.catalogue = world.catalogue.filter((row) => row.addon_key !== "ai-copilot"); };
    let out;
    const lines = await errorLines(async () => { out = await buy(); });
    assert.equal(out.body.data.result.fulfilled, false);
    assert.match(lines[0], /^ADDON_FULFIL_DEFERRED intent=pi_test_1 .* reason=the add-on the payment names is not in the catalogue, or the payment carries no quantity/);
    assert.deepEqual([world.held, world.bills], [[], []]);
});

/* =============================================================================
 * What it means for fax, and what it does not change
 * ========================================================================== */

test("a fax licence that was paid for is there at once: the line can be added without any webhook", async () => {
    await start();
    const out = await buy({ addon_id: "fax", qty: 1, payment: CARD });
    assert.equal(out.body.data.result.fulfilled, true);
    const FaxController = require(at("controllers/FaxController.js")).default;
    const line = res();
    await catchErrors(new FaxController().assignFaxLine)({ auth: { company_uuid: COMPANY, uuid: ADMIN }, body: { did_number: "+16145550100" }, headers: {} }, line);
    assert.equal(line.statusCode, 200, JSON.stringify(line.body));
    assert.equal(world.webhookEvents.length, 0);
});

test("the webhook's own notification is the webhook's: it is sent when the webhook records the purchase, and not by the request", async () => {
    await start();
    await buy();
    assert.deepEqual(world.notifications, [], "the request sends none");
    await webhook(world.payments[0].intent);
    assert.deepEqual(world.notifications, [], "and the webhook, finding the purchase recorded, sends none either");
    await start();
    world.stripe.intentStatus = "processing";
    await buy();
    await webhook(world.payments[0].intent);
    assert.deepEqual(world.notifications, ["Hi Ada, AI Copilot (× 2) has been added to your plan."]);
});

test("an add-on the plan includes still takes no payment at all", async () => {
    await start();
    world.overrides = [{ addon_uuid: "addon-copilot", plan_uuid: PLAN, state: "INCLUDED", override_price: null }];
    const out = await buy({ addon_id: "ai-copilot", qty: 1 });
    assert.equal(out.body.data.result.free, true);
    assert.deepEqual([world.payments, world.stripe.cardLookups], [[], []]);
});

test("the payment controller is not touched by this patch", () => {
    assert.equal(require("node:fs").readFileSync(at("controllers/Stripe/PaymentController.js"), "utf8").includes("MCM_FAX_LICENCE_V1"), false);
});
