/* A fax has arrived, a company's fax history, when a carrier event is kept, and
 * a plan with no fax rates - on the patched default-api files, loaded from a
 * dist/ tree:
 *
 *   NUMBERS_ROUND3_DIST=/path/to/dist node --test test/patched-fax.test.cjs
 *
 * controllers/FaxController and controllers/CompanyAddonController are the real
 * ones. helpers/personNotify - the path every person's notification already
 * takes - is the real one too; what it hands to SmsController.sendNotification
 * is what is recorded (./world3.cjs).
 */
const test = require("node:test");
const assert = require("node:assert/strict");

const W = require("./world3.cjs");
const { world, reset, res, at, catchErrors, stub, asDefault, numberRow, heldRow, faxEntry, allLines, settle, withEnv, smsEnvelope, SmsApiError,
    COMPANY, OTHER_COMPANY, ADMIN, COLLEAGUE, STRANGER, PLAN, FAX_LINE, SECOND_LINE, DESTINATION } = W;

/* The SMS service, for the two calls this round adds. Everything else is the
   licence tests' stand-in. */
const sms = require(at("services/SmsApiService.js")).SmsApiService;
const smsBefore = sms.callSmsApi;
sms.callSmsApi = async (endpoint, method, data, user) => {
    if (endpoint === "fax/webhook/inbound") {
        world.sms.calls.push({ endpoint, data: JSON.parse(JSON.stringify(data)), user });
        if (world.sms.webhookFails) throw world.sms.webhookFails;
        return smsEnvelope("Success", world.sms.webhook(data));
    }
    if (endpoint === "fax/ledger") {
        world.sms.calls.push({ endpoint, data, user });
        if (world.sms.ledgerFails) throw world.sms.ledgerFails;
        return world.sms.ledgerRaw !== undefined ? world.sms.ledgerRaw : smsEnvelope("Success", world.sms.ledger(data));
    }
    return smsBefore(endpoint, method, data, user);
};
world.kept = [];
stub("models/WebhookModel.js", asDefault({ create: async (row) => { world.kept.push(row.response); return row; } }));
const plans = require(at("models/Plan.js")).default;
plans.findOne = async () => world.plan;

const FaxController = require(at("controllers/FaxController.js")).default;
const fax = new FaxController();
const CompanyAddonController = require(at("controllers/CompanyAddonController.js")).default;
const addons = new CompanyAddonController();

const SENDER = "+14155550199";
const start = () => {
    reset();
    world.kept = [];
    world.plan = { uuid: PLAN, fax_rate_card_uuid: "rate-card-1" };
    world.sms.webhook = () => ({ fax: { faxId: "fax-123", faxMessageId: "12125550100_14155550199", status: "received", direction: "inbound", pages: 3 }, billing: { action: "none" }, first_received: true });
    world.sms.webhookFails = null; world.sms.ledgerFails = null; world.sms.ledgerRaw = undefined;
    world.sms.ledger = (data) => ({ from: data.from, to: data.to, total: 0, page: data.page, limit: data.limit, rows: [] });
    world.numbers = [numberRow({ uuid: "line-1", did_number: FAX_LINE, is_fax_enabled: true, user_uuid: ADMIN, created_by: ADMIN })];
    world.held = [heldRow({ qty: 2 })];
};
const received = (extra = {}, payload = {}) => ({
    data: Object.assign({ event_type: "fax.received", id: "evt-1", occurred_at: "2026-10-02T10:00:00Z", payload: Object.assign({ fax_id: "fax-123", direction: "inbound", from: SENDER, to: FAX_LINE, page_count: 3, media_url: "https://carrier.example.com/media/secret-document.pdf", status: "received" }, payload) }, extra),
});
const hook = async (body, handler = fax.handleInboundFaxWebhook) => {
    const out = res();
    await catchErrors(handler)({ body, headers: {}, path: "/webhook/inbound" }, out);
    return out;
};
const call = async (handler, body = {}, auth = {}) => {
    const out = res();
    await catchErrors(handler)({ auth: Object.assign({ company_uuid: COMPANY, uuid: ADMIN, site_uuid: "site-1", plan_uuid: PLAN, first_name: "Ada" }, auth), body, headers: {} }, out);
    return out;
};

/* =============================================================================
 * B1. The line's person is told, once
 * ========================================================================== */

test("a fax received for the first time: the line's person is told in the browser and by e-mail, through the path every notification takes", async () => {
    start();
    let out;
    const lines = await allLines(async () => { out = await hook(received()); await settle(); });
    assert.equal(out.statusCode, 200);
    assert.equal(world.notices.length, 1);
    const { requested, to, companyUuid } = world.notices[0];
    assert.deepEqual([to, companyUuid, requested.type], ["ada@example.com", COMPANY, "fax_received"]);
    /* the browser: socket-presence-api emits an event named by `type` whose payload is `payload` */
    assert.equal(requested.socket_notification.service_type, "SOCKET");
    const socket = requested.socket_notification.data;
    assert.deepEqual([socket.domain, socket.extension, socket.type, socket.from, socket.description], ["test.mycountrymobile.com", "1001", "fax_received", SENDER, `New fax from ${SENDER}`]);
    assert.deepEqual(socket.payload, { type: "fax_received", did_number: FAX_LINE, from: SENDER, fax_id: "fax-123", pages: 3 });
    assert.ok(!Number.isNaN(Date.parse(socket.time)));
    /* the e-mail */
    assert.deepEqual([requested.email_notification.subject, requested.email_notification.template], [`New fax from ${SENDER} on ${FAX_LINE}`, false]);
    assert.ok(requested.email_notification.body.includes('<a href="https://portal.example.com/inbox?tab=fax">Open the Fax tab of your Inbox</a>'));
    assert.ok(requested.email_notification.body.includes("It has 3 pages."));
    /* both channels asked for, and no others */
    assert.deepEqual(requested.notification_settings, { fax_received: { email: true, socket: true, sms: false, push: false } });
    assert.equal(requested.sms_notification, null);
    assert.equal(lines.filter((line) => line.startsWith("FAX_RECEIVED_NOTIFIED fax=fax-123 company=c0000000-0000-4000-8000-000000000001 line=+12125550100 email=yes socket=yes")).length, 1);
});

test("NEGATIVE CONTROL: no document is attached and none is linked - not in the notice, and not in any line written", async () => {
    start();
    /* the SMS service would never send these; if it did, they still must not travel */
    world.sms.webhook = () => ({ fax: { faxId: "fax-123", status: "received", direction: "inbound", pages: 3, mediaUrl: "https://files.example.com/c/fax/stored-secret.pdf", fileName: "diagnosis.pdf", previewUrl: "https://files.example.com/preview.png" }, billing: { action: "none" }, first_received: true });
    const lines = await allLines(async () => { await hook(received()); await settle(); });
    const sent = JSON.stringify(world.notices);
    for (const leak of ["secret-document", "stored-secret", "diagnosis", "preview.png", "carrier.example.com", "files.example.com", "media_url", "mediaUrl", "fileName"]) {
        assert.equal(sent.includes(leak), false, `the notice: ${leak}`);
        assert.equal(lines.join("\n").includes(leak), false, `the log: ${leak}`);
    }
    assert.deepEqual(world.notices[0].requested.email_notification.body.match(/href="[^"]*"/g), ['href="https://portal.example.com/inbox?tab=fax"']);
    assert.deepEqual(Object.keys(world.notices[0].requested.email_notification).sort(), ["body", "subject", "template"]);
});

test("NEGATIVE CONTROL once per fax: a replayed event, a second event and an event that is not a first arrival tell nobody", async () => {
    start();
    await hook(received()); await settle();
    assert.equal(world.notices.length, 1);
    /* the SMS service answers a replay and a repeat with first_received false, or without it */
    for (const answer of [
        { fax: null, billing: { action: "none" }, duplicate: true, first_received: false },
        { fax: { faxId: "fax-123", status: "received", direction: "inbound", pages: 3 }, billing: { action: "none" }, first_received: false },
        { fax: { faxId: "fax-123", status: "received", direction: "inbound" }, billing: { action: "none" } },
        { fax: null, billing: { action: "none" }, ignored: "no number on this platform" },
        { fax: { faxId: "fax-123" }, billing: { action: "none" }, first_received: "true" },
    ]) {
        world.sms.webhook = () => answer;
        assert.equal((await hook(received())).statusCode, 200);
        await settle();
    }
    assert.equal(world.notices.length, 1, "still only the first");
});

test("an outbound fax being delivered tells nobody: the SMS service does not call it a first arrival", async () => {
    start();
    world.sms.webhook = () => ({ fax: { faxId: "fax-9", status: "delivered", direction: "outbound", pages: 2 }, billing: { action: "none" }, first_received: false });
    await hook({ data: { event_type: "fax.delivered", id: "evt-9", payload: { fax_id: "fax-9", direction: "outbound", from: FAX_LINE, to: DESTINATION, page_count: 2 } } });
    await settle();
    assert.deepEqual(world.notices, []);
});

test("NEGATIVE CONTROL: the carrier is answered before the notice is sent, and a notice that never finishes holds nothing up", async () => {
    start();
    const SmsController = require(at("controllers/SmsController.js")).SmsController;
    const before = SmsController.sendNotification;
    let started = 0;
    SmsController.sendNotification = () => { started += 1; return new Promise(() => {}); };   // never answers
    try {
        const out = await hook(received());
        assert.equal(out.statusCode, 200, "answered");
        assert.equal(started, 0, "and the notice had not even begun when it was");
        await settle();
        assert.equal(started, 1, "it begins afterwards, on its own");
    } finally {
        SmsController.sendNotification = before;
    }
});

test("NEGATIVE CONTROL: a notification path that fails, or throws, does not fail the webhook - and money is settled as before", async () => {
    start();
    world.noticeFails = new Error("connect ECONNREFUSED 127.0.0.1:3002");
    let out;
    let lines = await allLines(async () => { out = await hook(received()); await settle(); });
    assert.equal(out.statusCode, 200);
    assert.equal(lines.filter((line) => /^FAX_RECEIVED_NOTIFIED fax=fax-123 .* FAILED: connect ECONNREFUSED/.test(line)).length, 1, lines.join("\n"));
    /* the lookup itself throwing */
    start();
    const users = require(at("models/User.js")).default;
    const find = users.findOne;
    let lookups = 0;
    users.findOne = async (options) => { lookups += 1; if (options.attributes && options.attributes.includes("notification_settings")) throw new Error("Lost connection to MySQL server"); return find(options); };
    try {
        lines = await allLines(async () => { out = await hook(received()); await settle(); });
    } finally { users.findOne = find; }
    assert.equal(out.statusCode, 200);
    assert.ok(lookups >= 2);
    assert.equal(lines.filter((line) => line.startsWith("FAX_RECEIVED_NOTIFY_FAILED fax=fax-123 company=c0000000-0000-4000-8000-000000000001 line=+12125550100 reason=Lost connection to MySQL server")).length, 1);
    assert.deepEqual(world.notices, []);
    /* a refund the same event carries is still given back */
    start();
    world.company.credits = 0; world.company.amount = 10;
    world.sms.webhook = () => ({ fax: { faxId: "fax-123", status: "failed", direction: "outbound" }, billing: { action: "refund", credits_deducted: 0, wallet_deducted: 0.021 }, first_received: false });
    await hook({ data: { event_type: "fax.failed", id: "evt-2", payload: { fax_id: "fax-123", direction: "outbound", from: FAX_LINE, to: DESTINATION } } });
    assert.equal(world.rollbackCalls.length, 1);
    await settle();
});

test("the person's own choice for message e-mails is honoured; the in-browser notice is sent either way", async () => {
    start();
    world.users[ADMIN].notification_settings = { sms: { email: false, socket: false, sms: false, push: false } };
    await hook(received()); await settle();
    const { requested } = world.notices[0];
    assert.equal(requested.email_notification, null, "no e-mail: they switched message e-mails off");
    assert.deepEqual(requested.notification_settings, { fax_received: { email: false, socket: true, sms: false, push: false } });
    assert.ok(requested.socket_notification.data.payload);
    /* chosen on, and the older wrapped shape of the same column */
    start();
    world.users[ADMIN].notification_settings = JSON.stringify({ notification_settings: { sms: { email: true, socket: true } } });
    await hook(received()); await settle();
    assert.equal(world.notices[0].requested.notification_settings.fax_received.email, true);
});

test("the person told is the one the line belongs to - a line that belongs to nobody tells nobody", async () => {
    start();
    world.numbers[0].user_uuid = COLLEAGUE;
    await hook(received()); await settle();
    assert.equal(world.notices[0].to, "cole@example.com");
    assert.equal(world.notices[0].requested.socket_notification.data.extension, "1002");
    /* unassigned: the webhook still goes through (the line's creator stands in for the event), nobody is notified */
    start();
    world.numbers[0].user_uuid = null;
    let out;
    const lines = await allLines(async () => { out = await hook(received()); await settle(); });
    assert.equal(out.statusCode, 200);
    assert.deepEqual(world.notices, []);
    assert.equal(lines.filter((line) => line.startsWith("FAX_RECEIVED_NOBODY_TO_TELL fax=fax-123 company=c0000000-0000-4000-8000-000000000001 line=+12125550100")).length, 1);
});

test("NEGATIVE CONTROL: a line whose person is in another company tells nobody - the person is looked up inside the line's company", async () => {
    start();
    world.numbers[0].user_uuid = STRANGER;
    world.numbers[0].created_by = ADMIN;
    const lines = await allLines(async () => { await hook(received()); await settle(); });
    assert.deepEqual(world.notices, []);
    assert.equal(lines.filter((line) => line.startsWith("FAX_RECEIVED_NOBODY_TO_TELL")).length, 1);
});

test("a site that cannot be found is said in words, not as a broken link; the notice still goes", async () => {
    start();
    world.siteFails = new Error("company_uuid is required.");
    await hook(received()); await settle();
    assert.equal(world.notices.length, 1);
    assert.equal(world.notices[0].requested.email_notification.body.includes("<a "), false);
    assert.ok(world.notices[0].requested.email_notification.body.includes("Sign in and open Inbox, then Fax, to read it."));
});

/* =============================================================================
 * F5. When a carrier event is kept
 * ========================================================================== */

test("signature only observed: an event about one of our numbers is kept, exactly as it arrived", async () => {
    start();
    const body = received();
    const asArrived = JSON.stringify(body);
    await withEnv({ TELNYX_WEBHOOK_MODE: undefined }, async () => { assert.equal((await hook(body)).statusCode, 200); });
    assert.deepEqual(world.kept, [asArrived], "the same text as before - not the copy the handler adds its own fields to");
    assert.equal(world.kept[0].includes("sender_user_uuid"), false);
    await settle();
});

test("NEGATIVE CONTROL signature only observed: an event that names no number of ours is NOT kept", async () => {
    start();
    await withEnv({ TELNYX_WEBHOOK_MODE: "observe" }, async () => {
        const stranger = await hook(received({}, { to: "+19995550000" }));
        assert.deepEqual([stranger.statusCode, stranger.body.message], [404, "DID details not found."], "answered as it always was");
        const nothing = await hook({ data: { event_type: "fax.received", payload: { fax_id: "x", direction: "inbound" } } });
        assert.deepEqual([nothing.statusCode, nothing.body.message], [422, "Invalid fax webhook payload."]);
        await hook({ junk: "x".repeat(2000) });
        /* a number of ours that has been released is not a number on the platform */
        world.numbers[0].deleted_at = new Date();
        await hook(received());
    });
    assert.deepEqual(world.kept, [], "nothing was written for any of them");
    await settle();
});

test("signature enforced: every event that reaches the handler is kept at once, as before", async () => {
    start();
    await withEnv({ TELNYX_WEBHOOK_MODE: "enforce" }, async () => {
        const body = received({}, { to: "+19995550000" });
        const out = await hook(body);
        assert.equal(out.statusCode, 404);
        assert.deepEqual(world.kept, [JSON.stringify(body)]);
        await hook(received());
    });
    assert.equal(world.kept.length, 2, "once each - not twice for the one that matched");
    await settle();
});

test("the failover webhook follows the same rule", async () => {
    start();
    const ours = { data: { event_type: "fax.failed", payload: { fax_id: "f", to: FAX_LINE, from: SENDER } } };
    const notOurs = { data: { event_type: "fax.failed", payload: { fax_id: "f", to: "+19995550000", from: "+19995550001" } } };
    await withEnv({ TELNYX_WEBHOOK_MODE: undefined }, async () => {
        assert.equal((await hook(notOurs, fax.handleFaxFailoverWebhook)).statusCode, 200);
        assert.equal((await hook({ anything: true }, fax.handleFaxFailoverWebhook)).statusCode, 200);
        assert.deepEqual(world.kept, []);
        assert.equal((await hook(ours, fax.handleFaxFailoverWebhook)).statusCode, 200);
        assert.deepEqual(world.kept, [JSON.stringify(ours)]);
    });
    await withEnv({ TELNYX_WEBHOOK_MODE: "enforce" }, async () => { await hook(notOurs, fax.handleFaxFailoverWebhook); });
    assert.equal(world.kept.length, 2);
});

/* =============================================================================
 * H1. What the carrier is answered - through the wrapper the routes use
 * ========================================================================== */

const R3 = require(at("helpers/numbersRound3.js"));
const store = require(at("helpers/numbersRound3Store.js"));
/* The route, as routers/faxRoute.js binds it. */
const carrier = async (body, handler = fax.handleInboundFaxWebhook, route = "inbound") => {
    const out = res();
    let lines = [];
    lines = await allLines(async () => { await R3.carrierWebhook(handler, route)({ body, headers: {}, path: `/webhook/${route}` }, out); });
    return { status: out.statusCode, text: JSON.stringify(out.body), lines };
};
const TAKEN = [200, '{"success":true}'];

test("NEGATIVE CONTROL: a matched event is answered { success: true } - not the event, and not whose line it is", async () => {
    start();
    const out = await carrier(received());
    await settle();
    assert.deepEqual([out.status, out.text], TAKEN);
    for (const leak of [ADMIN, COMPANY, "Ada", "Admin", "sender_", "receiver_", "getResponseData", SENDER.slice(1), FAX_LINE.slice(1), "fax-123", "secret-document"]) assert.equal(out.text.includes(leak), false, leak);
    /* and the event was still settled and its person still told: only the answer changed */
    assert.equal(world.sms.calls.filter((entry) => entry.endpoint === "fax/webhook/inbound").length, 1);
    assert.equal(world.notices.length, 1);
    /* the handler itself says no more either, however it is bound */
    const direct = await hook(received({ id: "evt-direct" }));
    await settle();
    assert.deepEqual([direct.statusCode, JSON.stringify(direct.body)], TAKEN);
});

test("NEGATIVE CONTROL: an event naming a number that is not ours, no number, or two lines of one company is answered byte for byte like one that was taken", async () => {
    start();
    world.numbers.push(numberRow({ uuid: "line-2", did_number: SECOND_LINE, is_fax_enabled: true, user_uuid: COLLEAGUE }));
    for (const body of [
        received({}, { to: "+19995550000" }),                                             // not on the platform
        { data: { event_type: "fax.received", payload: { fax_id: "x", direction: "inbound" } } },   // names no number
        received({}, { from: SECOND_LINE }),                                              // our own company's other line
        {},
    ]) {
        const out = await carrier(body);
        assert.deepEqual([out.status, out.text], TAKEN, JSON.stringify(body).slice(0, 80));
        assert.equal(out.lines.filter((line) => line.startsWith("FAX_WEBHOOK_NOT_USED route=inbound")).length, 1, "and one line says it was not used");
        assert.equal(out.lines.join("\n").includes("19995550000"), false, "the line does not repeat the event");
    }
    /* only the one that names a line of ours was kept (F5): it is a genuine event about our number, refused for another reason */
    assert.equal(world.kept.length, 1);
    assert.ok(world.kept[0].includes(SECOND_LINE));
    await settle();
});

test("a replayed event and a swallowed shortfall are answered the same", async () => {
    start();
    world.sms.webhook = () => ({ fax: null, billing: { action: "none" }, duplicate: true, first_received: false });
    assert.deepEqual((({ status, text }) => [status, text])(await carrier(received())), TAKEN);
    /* more pages than were charged for, and no balance to take the difference from: logged, and still taken */
    start();
    world.company.amount = 0; world.company.credits = 0;
    world.sms.webhook = () => ({ fax: { faxId: "fax-9", status: "delivered", direction: "outbound" }, billing: { action: "charge", amount: 5, reason: "more_pages", billed_pages: 1, carrier_pages: 9 }, first_received: false });
    const out = await carrier({ data: { event_type: "fax.delivered", id: "evt-9", payload: { fax_id: "fax-9", direction: "outbound", from: FAX_LINE, to: DESTINATION, page_count: 9 } } });
    assert.deepEqual([out.status, out.text], TAKEN);
    assert.equal(out.lines.filter((line) => line.startsWith("FAX_SETTLEMENT_SHORTFALL")).length, 1);
});

test("NEGATIVE CONTROL: when the event could not be settled the carrier is answered 503 with nothing in it, so it sends the event again", async () => {
    start();
    world.sms.webhookFails = new SmsApiError("SMS API is temporarily unavailable #fax/webhook/inbound", 503);
    const down = await carrier(received());
    assert.deepEqual([down.status, down.text], [503, '{"success":false}']);
    assert.equal(down.lines.filter((line) => line.startsWith("FAX_WEBHOOK_NOT_SETTLED route=inbound status=503")).length, 1);
    /* the SMS service refusing default-api itself (a 4xx) is not something to swallow */
    world.sms.webhookFails = new SmsApiError("Unauthorized", 401);
    assert.equal((await carrier(received())).status, 503);
    /* the database away while the number is looked up */
    start();
    const numbers = require(at("models/DIDNumber.js")).default;
    const find = numbers.findOne;
    numbers.findOne = async () => { throw new Error("Lost connection to MySQL server"); };
    try { assert.deepEqual((({ status, text }) => [status, text])(await carrier(received())), [503, '{"success":false}']); } finally { numbers.findOne = find; }
});

test("the failover webhook and the two older addresses answer { success: true } too, and keep an event by the same rule", async () => {
    start();
    const ours = { data: { event_type: "fax.failed", payload: { fax_id: "f", to: FAX_LINE, from: SENDER } } };
    const notOurs = { data: { event_type: "fax.failed", payload: { fax_id: "f", to: "+19995550000", from: "+19995550001" } } };
    await withEnv({ TELNYX_WEBHOOK_MODE: undefined }, async () => {
        for (const [handler, route] of [[fax.handleFaxFailoverWebhook, "failover"], [store.keepLegacyFaxEvent, "legacy-fax"], [store.keepLegacyFaxEvent, "legacy-fax-failover"]]) {
            world.kept = [];
            for (const body of [ours, notOurs, {}, { data: { payload: { to: { nested: true }, from: 42 } } }]) {
                const out = await carrier(body, handler, route);
                assert.deepEqual([out.status, out.text], TAKEN, route);
            }
            assert.deepEqual(world.kept, [JSON.stringify(ours)], `${route}: only the event that names a number of ours was kept, as it arrived`);
        }
    });
    await withEnv({ TELNYX_WEBHOOK_MODE: "enforce" }, async () => {
        world.kept = [];
        assert.deepEqual((({ status, text }) => [status, text])(await carrier(notOurs, store.keepLegacyFaxEvent, "legacy-fax")), TAKEN);
        assert.deepEqual(world.kept, [JSON.stringify(notOurs)], "signature enforced: kept at once, as before");
    });
});

/* =============================================================================
 * C. POST /api/fax/ledger
 * ========================================================================== */

const smsRow = (extra = {}) => Object.assign({
    fax_id: "fax-1", created_at: "2026-10-01T10:00:00.000Z", finished_at: "2026-10-01T10:01:00.000Z", did_number: FAX_LINE, direction: "outbound",
    remote_number: DESTINATION, status: "delivered", failure_reason: null, pages: 3, settled_pages: 3, allowance_pages: 2, charged_pages: 1, rate: 0.007, cost: 0.007, refunded: false,
}, extra);
const ledgerCalls = () => world.sms.calls.filter((entry) => entry.endpoint === "fax/ledger");
const twoLines = () => {
    start();
    world.numbers = [
        numberRow({ uuid: "line-1", did_number: FAX_LINE, is_fax_enabled: true, user_uuid: ADMIN }),
        numberRow({ uuid: "line-2", did_number: SECOND_LINE, is_fax_enabled: true, user_uuid: COLLEAGUE }),
        numberRow({ uuid: "voice-1", did_number: "+12125550150", is_fax_enabled: false, user_uuid: COLLEAGUE }),
        numberRow({ uuid: "their-line", did_number: "+13125550170", is_fax_enabled: true, user_uuid: STRANGER, company_uuid: OTHER_COMPANY }),
    ];
    world.sms.ledger = (data) => ({ from: data.from, to: data.to, total: 2, page: data.page, limit: data.limit, rows: [smsRow(), smsRow({ fax_id: "fax-2", did_number: SECOND_LINE, direction: "inbound", status: "received", cost: 0, charged_pages: 0, allowance_pages: 0, rate: null })] });
};

test("ledger: somebody who may buy numbers sees the company's whole history, with each line's person", async () => {
    twoLines();
    const out = await call(fax.faxLedger, { from: "2026-10-01", to: "2026-10-31" });
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    const result = out.body.data.result;
    assert.deepEqual([result.from, result.to, result.total, result.page, result.limit], ["2026-10-01", "2026-10-31", 2, 1, 50]);
    assert.deepEqual(result.rows[0], {
        fax_id: "fax-1", created_at: "2026-10-01T10:00:00.000Z", finished_at: "2026-10-01T10:01:00.000Z", did_number: FAX_LINE, user_uuid: ADMIN, user_name: "Ada Admin",
        direction: "outbound", remote_number: DESTINATION, status: "delivered", failure_reason: null, failure_detail: null, pages: 3, settled_pages: 3, allowance_pages: 2, charged_pages: 1, rate: 0.007, cost: 0.007, refunded: false,
    });
    assert.deepEqual([result.rows[1].did_number, result.rows[1].user_uuid, result.rows[1].user_name], [SECOND_LINE, COLLEAGUE, "Cole League"]);
    /* the SMS service is asked for the company's history - no list of lines - as the caller */
    assert.deepEqual(ledgerCalls().map((entry) => entry.data), [{ from: "2026-10-01", to: "2026-10-31", page: 1, limit: 50 }]);
    assert.equal(ledgerCalls()[0].user.company_uuid, COMPANY);
});

test("ledger: the filters and paging are passed on; one line narrows it", async () => {
    twoLines();
    await call(fax.faxLedger, { from: "2026-09-01", to: "2026-09-30", line: SECOND_LINE, direction: "inbound", status: "received", page: 2, limit: 200 });
    assert.deepEqual(ledgerCalls()[0].data, { from: "2026-09-01", to: "2026-09-30", page: 2, limit: 200, direction: "inbound", status: "received", lines: [SECOND_LINE] });
});

test("NEGATIVE CONTROL ledger: somebody who may not buy numbers sees only the lines assigned to them", async () => {
    twoLines();
    world.permissions = ["virtual_numbers.action.view"];
    const out = await call(fax.faxLedger, {}, { uuid: COLLEAGUE });
    assert.equal(out.statusCode, 200);
    assert.deepEqual(ledgerCalls()[0].data.lines, [SECOND_LINE], "their fax line - not the admin's, not their call number, not another company's");
    /* naming somebody else's line, or another company's, is nobody's history: answered empty, and the SMS service is not even asked */
    for (const line of [FAX_LINE, "+13125550170", "+19995550000"]) {
        world.sms.calls = [];
        const other = await call(fax.faxLedger, { line, from: "2026-10-01", to: "2026-10-31" }, { uuid: COLLEAGUE });
        assert.deepEqual([other.statusCode, other.body.data.result], [200, { from: "2026-10-01", to: "2026-10-31", total: 0, page: 1, limit: 50, rows: [] }], line);
        assert.deepEqual(ledgerCalls(), [], line);
    }
    /* their own line, named: asked for */
    await call(fax.faxLedger, { line: SECOND_LINE }, { uuid: COLLEAGUE });
    assert.deepEqual(ledgerCalls()[0].data.lines, [SECOND_LINE]);
});

test("NEGATIVE CONTROL ledger: somebody with no fax line and no buying permission is answered empty, without asking", async () => {
    twoLines();
    world.permissions = [];
    world.numbers[1].user_uuid = ADMIN;
    const out = await call(fax.faxLedger, {}, { uuid: COLLEAGUE });
    assert.deepEqual([out.statusCode, out.body.data.result.total, out.body.data.result.rows], [200, 0, []]);
    assert.deepEqual(ledgerCalls(), []);
});

test("NEGATIVE CONTROL ledger: 'report' mode for permissions does not widen what is SEEN, and a check that fails shows less, not more", async () => {
    twoLines();
    world.permissions = [];
    await withEnv({ FAX_PERMISSION_MODE: "report", PERMISSION_ENFORCE: "report" }, async () => { await call(fax.faxLedger, {}, { uuid: COLLEAGUE }); });
    assert.deepEqual(ledgerCalls()[0].data.lines, [SECOND_LINE]);
    world.sms.calls = [];
    world.permissions = null; world.permissionCheckFails = true;
    await allLines(async () => { await call(fax.faxLedger, {}, { uuid: COLLEAGUE }); });
    assert.deepEqual(ledgerCalls()[0].data.lines, [SECOND_LINE]);
});

test("NEGATIVE CONTROL ledger: the company is the session's - a company named in the body is not listened to", async () => {
    twoLines();
    await call(fax.faxLedger, { company_uuid: OTHER_COMPANY, companyUuid: OTHER_COMPANY, lines: ["+13125550170"], user_uuid: STRANGER });
    const [asked] = ledgerCalls();
    assert.deepEqual(asked.data, { from: asked.data.from, to: asked.data.to, page: 1, limit: 50 }, "nothing from the body but what the document names");
    assert.equal(asked.user.company_uuid, COMPANY);
    /* and the names are looked up inside the company */
    world.numbers[0].user_uuid = STRANGER;
    world.sms.calls = [];
    const out = await call(fax.faxLedger, {});
    assert.deepEqual([out.body.data.result.rows[0].user_uuid, out.body.data.result.rows[0].user_name], [STRANGER, null], "a person of another company has no name here");
});

test("NEGATIVE CONTROL ledger: nothing of the document reaches the answer, whatever the SMS service sends", async () => {
    twoLines();
    world.sms.ledger = (data) => ({ from: data.from, to: data.to, total: 1, page: 1, limit: 50, rows: [smsRow({
        fileName: "diagnosis.pdf", mediaUrl: "https://files.example.com/c/fax/secret.pdf", storedMediaUrl: "https://files.example.com/stored.pdf", originalMediaUrl: "https://carrier.example.com/o.pdf",
        previewUrl: "https://files.example.com/preview.png", eventIds: ["evt-1"], remoteName: "Somebody Else", remoteUserUuid: "u-x", telnyx_details: { telnyx_api_key: "KEY0199A1B2C3D4E5F60718293A4B5C6D7E_zYxWvUtSrQpOnMlKjIhGfE" },
    })] });
    const out = await call(fax.faxLedger, {});
    const text = JSON.stringify(out.body);
    for (const leak of ["diagnosis", "files.example.com", "carrier.example.com", "preview", "evt-1", "Somebody Else", "u-x", "KEY0199", "fileName", "mediaUrl", "Url", "telnyx"]) assert.equal(text.includes(leak), false, leak);
    assert.equal(Object.keys(out.body.data.result.rows[0]).length, 18);
});

test("ledger: what it refuses, and what it says when the SMS service cannot be read", async () => {
    twoLines();
    for (const [body, message] of [
        [{ from: "2026-02-30" }, "From must be a date written as YYYY-MM-DD."],
        [{ from: "2026-10-02", to: "2026-10-01" }, "From must not be after To."],
        [{ limit: 201 }, "Limit must be a whole number from 1 to 200."],
        [{ page: 0 }, "Page must be a whole number of at least 1."],
        [{ direction: "sent" }, "Direction must be outbound or inbound"],
        [{ status: "queued" }, "Status must be delivered, received, failed or pending"],
        [{ line: "the fax line" }, "Line must be a fax number."],
    ]) {
        const out = await call(fax.faxLedger, body);
        assert.deepEqual([out.statusCode, out.body], [422, { success: false, message }], JSON.stringify(body));
    }
    assert.deepEqual(ledgerCalls(), [], "none of them was asked of the SMS service");
    world.sms.ledgerRaw = smsEnvelope("Success", { rows: "none" });
    const unread = await call(fax.faxLedger, {});
    assert.deepEqual([unread.statusCode, unread.body.message], [502, "The fax history could not be read. Please try again."]);
    world.sms.ledgerRaw = undefined;
    world.sms.ledgerFails = new SmsApiError("SMS API is temporarily unavailable #fax/ledger", 503);
    const down = await call(fax.faxLedger, {});
    assert.equal(down.statusCode, 503);
    /* no session company */
    const none = await call(fax.faxLedger, {}, { company_uuid: "" });
    assert.equal(none.statusCode, 422);
});

/* =============================================================================
 * A6. A plan with no fax rate card
 * ========================================================================== */

const noRates = () => { start(); world.plan = { uuid: PLAN, fax_rate_card_uuid: null }; };
const NOT_YET = "Fax is not available on your plan yet.";

test("a plan with no fax rate card: the licence is not on sale, with the sentence - what the company holds is still shown", async () => {
    noRates();
    const out = await call(fax.faxLicence);
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    const result = out.body.data.result;
    assert.deepEqual([result.on_sale, result.reason, result.due_today_for_one], [false, NOT_YET, null]);
    assert.deepEqual([result.held, result.consumed, result.spare], [2, 1, 1]);
    /* with a rate card it is on sale again */
    world.plan = { uuid: PLAN, fax_rate_card_uuid: "rate-card-1" };
    assert.equal((await call(fax.faxLicence)).body.data.result.on_sale, true);
    /* a company whose plan row is not there has no rates either */
    world.plan = null;
    assert.deepEqual([(await call(fax.faxLicence)).body.data.result.on_sale, (await call(fax.faxLicence)).body.data.result.reason], [false, NOT_YET]);
});

test("NEGATIVE CONTROL: on such a plan a line is not added, though a licence is spare - and no number is ordered", async () => {
    noRates();
    const out = await call(fax.assignFaxLine, { did_number: "+16145550100" });
    assert.deepEqual([out.statusCode, out.body], [422, { success: false, message: NOT_YET }]);
    assert.deepEqual([world.telnyx.orders, world.did.created], [[], []]);
});

test("NEGATIVE CONTROL: on such a plan a fax licence cannot be quoted or bought, and its card says why - no payment is made", async () => {
    noRates();
    const quote = await call(addons.quote, { addon_id: "fax", qty: 1 });
    assert.deepEqual([quote.statusCode, quote.body.message], [422, NOT_YET]);
    const buy = await call(addons.buy, { addon_id: "fax", qty: 1, payment: { type: "new", payment_method_id: "pm_test_1" } });
    assert.deepEqual([buy.statusCode, buy.body.message], [422, NOT_YET]);
    assert.deepEqual(world.payments, [], "nothing was charged");
    assert.equal(world.held.length, 1, "and no licence was added");
    const cards = (await call(addons.catalogue)).body.data.result.addons;
    const card = cards.find((one) => one.id === "fax");
    assert.deepEqual([card.purchasable, card.reason], [false, NOT_YET]);
    /* every other add-on is sold as before */
    const other = cards.find((one) => one.id === "ai-copilot");
    assert.deepEqual([other.purchasable, other.reason], [true, null]);
    assert.equal((await call(addons.quote, { addon_id: "ai-copilot", qty: 1 })).statusCode, 200);
});

test("on such a plan a send is still refused - before anything is claimed or charged - in a sentence that says why", async () => {
    noRates();
    const out = res();
    await catchErrors(fax.sendFax)({ auth: { company_uuid: COMPANY, uuid: ADMIN }, body: { from: FAX_LINE, to: DESTINATION, mediaUrl: "https://api.example.invalid/fax/x.pdf", pageCount: 2, idempotency_key: "k_0123456789abcdef" } }, out);
    /* the send handler answers its own errors, in the shape it always has */
    assert.deepEqual([out.statusCode, out.body.success, out.body.error.message], [422, false, "Faxes cannot be sent on your plan yet: it has no fax rates. Faxes you receive are not affected."]);
    assert.deepEqual([world.reserveCalls.length, world.sms.calls.length], [0, 0]);
});

test("on such a plan a line that exists still receives: the event is settled and its person is told", async () => {
    noRates();
    const out = await hook(received());
    await settle();
    assert.equal(out.statusCode, 200);
    assert.equal(world.notices.length, 1);
});

test("an 'included' fax licence on a plan with no rates is not handed out either", async () => {
    noRates();
    world.overrides = [{ addon_uuid: "addon-fax", plan_uuid: PLAN, state: "INCLUDED", override_price: null }];
    const buy = await call(addons.buy, { addon_id: "fax", qty: 1 });
    assert.equal(buy.statusCode, 422);
    assert.equal(world.held.length, 1);
});
