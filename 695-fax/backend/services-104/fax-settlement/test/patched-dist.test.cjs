/* The patched default-api files themselves, loaded from a dist/ tree.
 *
 *   FAX_SETTLEMENT_DIST=/path/to/dist node --test test/patched-dist.test.cjs
 *
 * apply-fax-settlement.sh copies the live dist/, patches the copy, and runs
 * this against it before it touches the real one. The SMS service, the carrier,
 * the models and the database are replaced by stand-ins put straight into the
 * module cache, so nothing here opens a database, a socket or a log file.
 *
 * The billing helper is the real one from the tree, over a stand-in company
 * row: the money sums below are default-api's own arithmetic, not a copy of it.
 * Its two entry points are wrapped only to record how they were called.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const Module = require("node:module");

const DIST = process.env.FAX_SETTLEMENT_DIST;
assert.ok(DIST, "set FAX_SETTLEMENT_DIST to a patched dist directory");
const at = (rel) => path.join(DIST, rel);

const stub = (rel, exports) => {
    const filename = require.resolve(at(rel));
    const mod = new Module(filename);
    mod.filename = filename;
    mod.loaded = true;
    mod.exports = exports;
    require.cache[filename] = mod;
};
const asDefault = (value) => ({ __esModule: true, default: value });

/* --- the world the stand-ins answer from ------------------------------------ */
const COMPANY = "c0000000-0000-4000-8000-000000000001";
const SENDER = "u0000000-0000-4000-8000-00000000000a";
const FAX_LINE = "+12125550100";
const DESTINATION = "+14155550199";
const RATE = 0.007;

const world = {};
const reset = () => {
    world.company = {
        uuid: COMPANY, credits: 0, amount: 10, plan_uuid: "plan-1", db_name: "mcm_test",
        is_trial: "N", plan_status: "ACTIVE", allow_fax_countries: [{ country_code_iso2: "US" }],
        update: async function update(values) { Object.assign(this, values); return this; },
    };
    world.rate = { rate: RATE, alpha2code: "US" };
    world.faxLine = { company_uuid: COMPANY, did_number: FAX_LINE, is_fax_enabled: true, user_uuid: SENDER, created_by: SENDER };
    world.sms = { calls: [], send: () => ({ faxId: "fax-1", status: "queued", pageCount: 3 }), webhook: () => ({ fax: null, billing: { action: "none" } }) };
    world.reserveCalls = []; world.rollbackCalls = []; world.rollbackFails = false;
    /* the nightly job */
    world.softDeleted = []; world.archived = []; world.destroyed = []; world.unrouted = [];
    world.voiceReleases = []; world.telnyxReleases = []; world.telnyxRefuses = null;
    /* what Telnyx holds, and what it was asked */
    world.carrier = { numbers: [], lookups: [], deletes: [], keys: [], lookupFails: null, listAnswer: undefined, deleteFails: null };
    world.telnyxDetails = { telnyx_api_key: "key-for-tests", telnyx_fax_connection_id: "conn-1" };
};
reset();

class SmsApiError extends Error {
    constructor(message, statusCode) { super(message); this.statusCode = statusCode; this.service = "SMS"; this.name = "SmsApiError"; }
}
const smsEnvelope = (message, result) => ({ status: 200, data: { success: true, data: { message, result } } });

const transactionHandle = { LOCK: { UPDATE: "UPDATE" }, commit: async () => {}, rollback: async () => {} };
stub("config/database.js", {
    sequelize: {
        transaction: async (work) => (typeof work === "function" ? work(transactionHandle) : transactionHandle),
        query: async () => [[], 0],
    },
});
stub("models/Company.js", asDefault({ findOne: async () => world.company }));
stub("models/User.js", asDefault({
    findOne: async () => ({ uuid: SENDER, company_uuid: COMPANY, site_uuid: null, first_name: "Fax", last_name: "Sender", email: "sender@example.invalid", call_forwarding: {} }),
    update: async () => [1],
}));
stub("models/DIDNumber.js", asDefault({
    findOne: async ({ where, paranoid }) => {
        if (paranoid === false) {
            /* the nightly job, clearing a row's routing before it is purged -
               found by its number, or (from the third round on) by its id */
            const row = world.softDeleted.find((r) => (where.uuid !== undefined ? r.uuid === where.uuid : r.did_number === where.did_number));
            return row ? { user_uuid: null, forward_call_actions: null, save: async () => { world.unrouted.push(row.did_number); } } : null;
        }
        return where.did_number === world.faxLine.did_number ? world.faxLine : null;
    },
    findAll: async ({ paranoid }) => (paranoid === false
        ? world.softDeleted.map((row) => Object.assign({ get: () => Object.assign({}, row) }, row))
        : []),
    findAndCountAll: async () => ({ rows: [], count: 0 }),
    update: async () => [0],
    destroy: async ({ where }) => { world.destroyed.push(where); return 1; },
}));
stub("models/DeletedDIDNumber.js", asDefault({
    findOne: async () => null,
    create: async (row) => { world.archived.push(row); return row; },
}));
stub("models/Plan.js", asDefault({ findOne: async () => ({ fax_rate_card_uuid: "rate-card-1" }) }));
stub("models/WebhookModel.js", asDefault({ create: async () => ({}) }));
stub("models/Admin/SmsRate.js", asDefault({ findOne: async () => world.rate }));
stub("models/Admin/DidCountryModel.js", asDefault({ findOne: async () => null, findAndCountAll: async () => ({ rows: [], count: 0 }) }));
stub("services/TelnyxService.js", {
    TelnyxService: {
        releaseFaxDidNumber: async (carrierId, companyUuid) => {
            world.telnyxReleases.push([carrierId, companyUuid]);
            if (world.telnyxRefuses) throw world.telnyxRefuses;
        },
    },
});
/* The carrier's own library, as helpers/faxCarrier uses it: numbers are listed
   by a filter that matches any number CONTAINING the digits, and a number is
   deleted by the carrier's id for it - any other id is a 404, as it is at the
   real carrier. */
const telnyxError = (status, detail) => Object.assign(new Error(`${status} ${detail}`), { status, error: { errors: [{ detail }] } });
class FakeTelnyx {
    constructor({ apiKey }) {
        world.carrier.keys.push(apiKey);
        this.phoneNumbers = {
            list: async (query) => {
                const asked = query.filter.phone_number;
                world.carrier.lookups.push(asked);
                if (world.carrier.lookupFails) throw world.carrier.lookupFails;
                if (world.carrier.listAnswer !== undefined) return world.carrier.listAnswer;
                const digits = String(asked).replace(/\D/g, "");
                return { data: world.carrier.numbers.filter((held) => held.phone_number.replace(/\D/g, "").includes(digits)), meta: {} };
            },
            delete: async (id) => {
                world.carrier.deletes.push(id);
                if (world.carrier.deleteFails) throw world.carrier.deleteFails;
                const index = world.carrier.numbers.findIndex((held) => held.id === id);
                if (index < 0) throw telnyxError(404, "The requested resource doesn't exist.");
                world.carrier.numbers.splice(index, 1);
                return { data: { id } };
            },
        };
    }
}
{
    const filename = require.resolve("telnyx", { paths: [DIST] });
    const mod = new Module(filename);
    mod.filename = filename;
    mod.loaded = true;
    mod.exports = Object.assign(FakeTelnyx, { default: FakeTelnyx });
    require.cache[filename] = mod;
}
stub("helpers/CommonHelper.js", asDefault({
    sanitizePhoneNumber: (value) => { const d = String(value || "").replace(/\D/g, ""); return d ? `+${d}` : ""; },
    getTelnyxDetails: async () => world.telnyxDetails,
    advanceNumberFilter: async (num) => { const n = String(num).replace("+", ""); return n ? [n] : []; },
    generateUniqueTimeString: async () => "t-1",
    getClientIp: async () => "203.0.113.5",
}));
stub("helpers/stripeHelper.js", {});
stub("services/SmsApiService.js", {
    SmsApiService: {
        callSmsApi: async (endpoint, method, data) => {
            world.sms.calls.push({ endpoint, data });
            if (endpoint === "fax/send") return smsEnvelope("Fax queued", world.sms.send(data));
            if (endpoint === "fax/webhook/inbound") return smsEnvelope("Success", world.sms.webhook(data));
            throw new Error(`unexpected SMS service call: ${endpoint}`);
        },
    },
    SmsApiError,
});
stub("controllers/DID/DidController.js", asDefault({ getToNumberData: async () => ({}) }));
stub("controllers/BaseController.js", asDefault(class BaseController {
    sendSuccess(res, message = "Success", data = null, statusCode = 200) { return res.status(statusCode).json({ success: true, data: { message, result: data } }); }
    sendError(res, message, data = null, statusCode = 422) { return res.status(statusCode).json({ success: false, message }); }
}));
stub("utils/paginate.js", { paginate: async () => ({}) });

/* A tree that also carries the fax licence patch (MCM_FAX_LICENCE_V1,
   apply-fax-licence.sh) asks, on every send, what the company's licence
   includes. Here it includes nothing and limits nothing - no allowance, no
   page limit - which is the send these tests were written for. The licence
   rules have their own tests in ../../fax-licence/test/. */
if (fs.existsSync(at("helpers/faxLicenceStore.js"))) {
    stub("helpers/faxLicenceStore.js", {
        configForCompany: async () => ({ on_sale: false, reason: null, price: null, setup_fee: null, included_pages: null, max_pages_per_fax: null, max_lines: null }),
    });
}

/* default-api's own billing arithmetic, with its two entry points recorded. */
const Billing = require(at("helpers/CompanyUsageBillingHelper.js")).default;
const realReserve = Billing.reserve.bind(Billing);
const realRollback = Billing.rollback.bind(Billing);
Billing.reserve = async (...args) => { world.reserveCalls.push(args); return realReserve(...args); };
Billing.rollback = async (...args) => {
    world.rollbackCalls.push(args);
    if (world.rollbackFails) throw new Error("Lock wait timeout exceeded");
    return realRollback(...args);
};

const FaxController = require(at("controllers/FaxController.js")).default;
const fax = new FaxController();

const res = () => {
    const out = { statusCode: 200, body: null };
    out.status = (code) => { out.statusCode = code; return out; };
    out.json = (body) => { out.body = body; return out; };
    out.send = out.json;
    return out;
};
/* What was written with console.error while `work` ran, one entry per call.
   What was written with console.log is kept in world.logged. */
const errorLines = async (work) => {
    const lines = [];
    world.logged = [];
    const { error, log } = console;
    console.error = (...parts) => lines.push(parts.map(String).join(" "));
    console.log = (...parts) => world.logged.push(parts.map(String).join(" "));
    try { await work(); } finally { console.error = error; console.log = log; }
    return lines;
};
const balances = () => ({ credits: world.company.credits, wallet: world.company.amount });

/* =============================================================================
 * 1. Sending the same fax twice gives the charge back
 * ========================================================================== */

const sendRequest = (extra = {}) => ({
    auth: { company_uuid: COMPANY, uuid: SENDER },
    body: { from: FAX_LINE, to: DESTINATION, mediaUrl: "https://api.example.invalid/fax/x.pdf", pageCount: 3, idempotency_key: "k_0123456789abcdef", ...extra },
});

test("an ordinary send is charged once and keeps the charge", async () => {
    reset();
    const out = res();
    await fax.sendFax(sendRequest(), out);
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.deepEqual(balances(), { credits: 0, wallet: 9.979 });
    assert.equal(world.rollbackCalls.length, 0);
    assert.equal(out.body.data.fax_details.usage_charge_deducted, true);
    assert.equal(out.body.data.fax_details.fax_cost, 0.021);
    assert.equal(out.body.data.fax_details.duplicate, undefined);
    /* The key reaches the SMS service untouched: this route has no validator. */
    assert.equal(world.sms.calls[0].data.idempotency_key, "k_0123456789abcdef");
});

test("a send the SMS service answers duplicate: true gives the charge straight back", async () => {
    reset();
    world.sms.send = () => ({ faxId: "fax-1", status: "delivered", pageCount: 3, faxRate: RATE, duplicate: true });
    const out = res();
    await fax.sendFax(sendRequest(), out);
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.deepEqual(balances(), { credits: 0, wallet: 10 }, "the wallet must be where it started");
    assert.equal(world.reserveCalls.length, 1);
    assert.equal(world.rollbackCalls.length, 1);
    assert.equal(world.rollbackCalls[0][0], COMPANY);
    assert.equal(world.rollbackCalls[0][1].walletDeducted, 0.021, "what is given back is what was taken");
    assert.equal(world.sms.calls.length, 1);
});

test("a duplicate answers 200 with exactly the fax_details the contract states", async () => {
    reset();
    world.sms.send = () => ({ faxId: "fax-1", duplicate: true });
    const out = res();
    await fax.sendFax(sendRequest(), out);
    assert.deepEqual(out.body, {
        success: true,
        data: { fax_details: { duplicate: true, usage_charge_deducted: false, fax_cost: 0, fax_rate: RATE, page_count: 3 } },
    });
});

test("a duplicate that was paid from credits gives the credits back, not money", async () => {
    reset();
    world.company.credits = 5;
    world.sms.send = () => ({ faxId: "fax-1", duplicate: true });
    await fax.sendFax(sendRequest(), res());
    assert.deepEqual(balances(), { credits: 5, wallet: 10 });
    assert.deepEqual([world.rollbackCalls[0][1].creditsDeducted, world.rollbackCalls[0][1].walletDeducted], [0.021, 0]);
});

test("only duplicate: true refunds - a fax that really went out keeps its charge", async () => {
    for (const almost of [false, "true", 1, undefined]) {
        reset();
        world.sms.send = () => ({ faxId: "fax-1", duplicate: almost });
        const out = res();
        await fax.sendFax(sendRequest(), out);
        assert.equal(out.statusCode, 200);
        assert.deepEqual(balances(), { credits: 0, wallet: 9.979 }, `duplicate: ${String(almost)}`);
        assert.equal(world.rollbackCalls.length, 0, `duplicate: ${String(almost)}`);
        assert.equal(out.body.data.fax_details.usage_charge_deducted, true);
    }
});

test("a 409 from the SMS service still refunds and passes its status and message on", async () => {
    reset();
    world.sms.send = () => { throw new SmsApiError("This fax is already being sent.", 409); };
    const out = res();
    await fax.sendFax(sendRequest(), out);
    assert.equal(out.statusCode, 409);
    assert.equal(out.body.error.message, "This fax is already being sent.");
    assert.deepEqual(balances(), { credits: 0, wallet: 10 });
    assert.equal(world.rollbackCalls.length, 1);
});

test("a duplicate whose charge could not be given back is an error with one line saying what is held", async () => {
    reset();
    world.sms.send = () => ({ faxId: "fax-1", duplicate: true });
    world.rollbackFails = true;
    const out = res();
    const lines = await errorLines(() => fax.sendFax(sendRequest(), out));
    assert.equal(out.statusCode, 500, "it must not answer that nothing was charged");
    assert.equal(out.body.success, false);
    assert.deepEqual(lines, [`FAX_DUPLICATE_REFUND_FAILED company=${COMPANY} credits=0.0000 wallet=0.0210 reason=Lock wait timeout exceeded`]);
});

/* =============================================================================
 * 2. The carrier's page count settles the bill
 * ========================================================================== */

const webhookRequest = (payload = {}) => ({
    body: {
        data: {
            id: "evt-1", event_type: "fax.delivered",
            payload: { fax_id: "fax-1", direction: "outbound", from: FAX_LINE, to: DESTINATION, page_count: 5, ...payload },
        },
    },
});
const settle = async (billing, payload) => {
    world.sms.webhook = () => ({ fax: { faxId: "fax-1", status: "delivered", direction: "outbound" }, billing });
    const out = res();
    const lines = await errorLines(() => fax.handleInboundFaxWebhook(webhookRequest(payload), out));
    return { out, lines };
};
const MORE_PAGES = { action: "charge", amount: 0.014, reason: "more_pages", billed_pages: 3, carrier_pages: 5 };

test("more pages at the carrier: the difference is taken from the wallet, once", async () => {
    reset();
    const { out, lines } = await settle(MORE_PAGES);
    assert.equal(out.statusCode, 200);
    assert.equal(out.body.success, true);
    assert.deepEqual(balances(), { credits: 0, wallet: 9.986 });
    assert.deepEqual(world.reserveCalls, [[COMPANY, 0.014, "fax", true]], "the same call a send makes");
    assert.equal(world.rollbackCalls.length, 0);
    assert.deepEqual(lines, []);
});

test("the extra charge comes from credits when the destination is covered and they stretch to it", async () => {
    reset();
    world.company.credits = 5;
    await settle(MORE_PAGES);
    assert.deepEqual(balances(), { credits: 4.986, wallet: 10 });
});

test("the extra charge never touches credits for a destination the plan does not cover", async () => {
    reset();
    world.company.credits = 5;
    world.company.allow_fax_countries = [{ country_code_iso2: "GB" }];
    await settle(MORE_PAGES);
    assert.deepEqual(world.reserveCalls, [[COMPANY, 0.014, "fax", false]]);
    assert.deepEqual(balances(), { credits: 5, wallet: 9.986 });
});

test("no balance for the extra charge: nothing is taken, one SHORTFALL line, and the carrier is still answered 200", async () => {
    reset();
    world.company.amount = 0.005;
    const { out, lines } = await settle(MORE_PAGES);
    assert.equal(out.statusCode, 200);
    assert.equal(out.body.success, true);
    assert.deepEqual(balances(), { credits: 0, wallet: 0.005 });
    assert.deepEqual(lines, [
        `FAX_SETTLEMENT_SHORTFALL company=${COMPANY} fax=fax-1 amount=0.0140 billed_pages=3 carrier_pages=5 reason=Insufficient credits and wallet balance for fax.`,
    ]);
});

test("no rate for the destination any more: nothing is taken, one SHORTFALL line, still 200", async () => {
    reset();
    world.rate = null;
    const { out, lines } = await settle(MORE_PAGES);
    assert.equal(out.statusCode, 200);
    assert.deepEqual(balances(), { credits: 0, wallet: 10 });
    assert.equal(world.reserveCalls.length, 0);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^FAX_SETTLEMENT_SHORTFALL company=c0000000-0000-4000-8000-000000000001 fax=fax-1 amount=0\.0140 .*reason=No active FAX rate/);
});

test("a fax this account received is never charged for, whatever the answer says", async () => {
    reset();
    const { out, lines } = await settle(MORE_PAGES, { direction: "inbound", from: DESTINATION, to: FAX_LINE });
    assert.equal(out.statusCode, 200);
    assert.deepEqual(balances(), { credits: 0, wallet: 10 });
    assert.equal(world.reserveCalls.length, 0);
    assert.match(lines[0], /^FAX_SETTLEMENT_SHORTFALL .*reason=An extra charge was asked for a fax this account did not send\./);
});

test("an extra charge with no usable amount takes nothing", async () => {
    for (const amount of [0, -0.014, "abc", null, undefined]) {
        reset();
        const { out, lines } = await settle({ action: "charge", amount, reason: "more_pages" });
        assert.equal(out.statusCode, 200);
        assert.deepEqual(balances(), { credits: 0, wallet: 10 }, String(amount));
        assert.equal(world.reserveCalls.length, 0);
        assert.deepEqual(lines, []);
    }
});

test("a failed fax is refunded in full, to where the charge was taken from", async () => {
    reset();
    world.company.amount = 9.979;
    const { out } = await settle({ action: "refund", credits_deducted: 0, wallet_deducted: 0.021 });
    assert.equal(out.statusCode, 200);
    assert.deepEqual(balances(), { credits: 0, wallet: 10 });
    assert.equal(world.reserveCalls.length, 0);
});

test("fewer pages at the carrier: the PART refund gives back the two amounts stated, no more", async () => {
    reset();
    /* Five pages were charged, 0.035: 0.021 from credits and 0.014 from the wallet in
       this made-up case. Two pages went through; three pages, 0.021, come back -
       the wallet first, then credits. */
    world.company.credits = 1;
    world.company.amount = 9;
    const { out, lines } = await settle({ action: "refund", credits_deducted: 0.007, wallet_deducted: 0.014, reason: "fewer_pages", billed_pages: 5, carrier_pages: 2 });
    assert.equal(out.statusCode, 200);
    assert.deepEqual(balances(), { credits: 1.007, wallet: 9.014 });
    assert.deepEqual(world.rollbackCalls, [[COMPANY, { creditsDeducted: 0.007, walletDeducted: 0.014 }]]);
    assert.equal(world.reserveCalls.length, 0, "a refund never charges");
    assert.deepEqual(lines, []);
});

test("equal pages, or none reported: nothing moves", async () => {
    reset();
    const { out } = await settle({ action: "none" });
    assert.equal(out.statusCode, 200);
    assert.deepEqual(balances(), { credits: 0, wallet: 10 });
    assert.deepEqual([world.reserveCalls.length, world.rollbackCalls.length], [0, 0]);
});

/* =============================================================================
 * 6. Giving up a fax number releases it at the carrier
 * ========================================================================== */

/* CronController pulls in most of the application. None of it is used by the
   job under test except what is given a real stand-in above. */
for (const rel of [
    "models/DeviceSecurityModel.js", "models/Card.js", "models/Billing.js", "models/CompanyLicense.js",
    "models/RequestPlan.js", "models/AzureTtsVoice.js", "models/Admin/AdminNotification.js",
]) stub(rel, asDefault({}));
for (const rel of [
    "services/VideoApiService.js", "services/CalendarApiService.js", "services/MediaApiService.js", "services/SocketApiService.js",
    "services/CRMApiService.js", "services/alerts/AlertService.js", "services/alerts/QueueAlertService.js",
    "controllers/SmsController.js", "helpers/AddonRenewal.js",
]) stub(rel, {});
stub("utils/index.js", { isValidJson: () => false });
stub("utils/commonUtils.js", { getDidTypeRequestData: (type) => type, sleep: async () => {} });
stub("controllers/DID/DidwwControllerOwn.js", asDefault(class DidwwControllerOwn {
    async releaseNumber(didNumber) { world.voiceReleases.push(didNumber); return {}; }
}));
/* The third round (apply-numbers-round-3.sh) gives a call number back through
   helpers/voiceCarrier - the carrier is asked for the number, then told to
   terminate it - instead of DidwwControllerOwn.releaseNumber, whose address
   the carrier does not have. On a tree that carries it the stand-in below
   answers "the carrier has it" and records the release in the same place, so
   the tests in section 6 say the same thing on either tree: a call number
   still goes back to the voice carrier, and nothing here changed that. What
   the new path does with each answer the carrier can give is tested in
   ../../numbers-round-3/test/. */
if (fs.existsSync(at("helpers/voiceCarrier.js"))) {
    stub("helpers/voiceCarrier.js", {
        settings: {},
        findNumber: async (didNumber) => ({ listed: true, id: `voice:${didNumber}`, terminated: false, expiresAt: null }),
        terminateNumber: async (id) => { world.voiceReleases.push(String(id).replace(/^voice:/, "")); },
    });
    stub("models/WholesaleApiLog.js", asDefault({ create: async () => ({}) }));
}
const CronController = require(at("controllers/CronController.js")).default;
const cron = new CronController();

/* The id the row carries is what a number ORDER answered with: the order
   line's id, a uuid. The number's own id at the carrier is something else. */
const ORDER_LINE_ID = "21007106-a87a-4b0e-9d5c-3f1e5a9c0b11";
const NUMBER_ID = "3061122464919586658";
const FAX_ROW = { uuid: "d-fax", did_number: "+16145550100", company_uuid: COMPANY, user_uuid: null, created_by: SENDER, is_fax_enabled: true, did_id: ORDER_LINE_ID, did_type: "L" };
const VOICE_ROW = { uuid: "d-voice", did_number: "+12055550111", company_uuid: COMPANY, user_uuid: null, created_by: SENDER, is_fax_enabled: false, did_id: null, did_type: "L" };
const heldAtTelnyx = (extra = {}) => Object.assign({ id: NUMBER_ID, phone_number: "+16145550100", status: "active", connection_id: "conn-1" }, extra);
const nightly = async (rows, env = {}) => {
    world.softDeleted = rows;
    const saved = process.env.FAX_NUMBER_RELEASE_MODE;
    const savedVoice = process.env.VOICE_NUMBER_RELEASE_MODE;
    if (env.mode === undefined) delete process.env.FAX_NUMBER_RELEASE_MODE; else process.env.FAX_NUMBER_RELEASE_MODE = env.mode;
    /* On a tree that carries the third round the voice carrier is only told to
       let a number go once that has been switched on. These tests are about
       fax numbers, with a call number beside them that goes back as ever: so
       it is switched on here. A tree without the third round does not read it. */
    process.env.VOICE_NUMBER_RELEASE_MODE = "release";
    try {
        return await errorLines(() => cron.cleanupDeletedDIDNumbersCron());
    } finally {
        if (saved === undefined) delete process.env.FAX_NUMBER_RELEASE_MODE; else process.env.FAX_NUMBER_RELEASE_MODE = saved;
        if (savedVoice === undefined) delete process.env.VOICE_NUMBER_RELEASE_MODE; else process.env.VOICE_NUMBER_RELEASE_MODE = savedVoice;
    }
};
const keptUntouched = () => assert.deepEqual([world.voiceReleases, world.archived, world.destroyed, world.unrouted], [[], [], [], []]);

test("a fax number whose 30 days are up is found at Telnyx by its number and released by the id Telnyx gives - not by the id on the row", async () => {
    reset();
    world.carrier.numbers = [heldAtTelnyx()];
    const lines = await nightly([FAX_ROW]);
    assert.deepEqual(world.carrier.lookups, ["+16145550100"]);
    assert.deepEqual(world.carrier.deletes, [NUMBER_ID], "the number's own id, which is not the one stored");
    assert.deepEqual(world.carrier.numbers, [], "Telnyx no longer holds it");
    assert.deepEqual(world.telnyxReleases, [], "nothing was released by the stored id");
    assert.deepEqual(world.voiceReleases, [], "the voice carrier does not hold a fax number");
    assert.deepEqual(world.archived.map((row) => row.did_number), ["+16145550100"]);
    assert.deepEqual(world.destroyed, [{ uuid: "d-fax" }]);
    assert.deepEqual(lines, []);
    assert.equal(world.logged.some((line) => line.includes("FAX_NUMBER_ALREADY_RELEASED")), false);
});

test("why the stored id cannot be used: Telnyx answers 404 to it while it still holds the number", async () => {
    reset();
    world.carrier.numbers = [heldAtTelnyx()];
    await assert.rejects(new FakeTelnyx({ apiKey: "k" }).phoneNumbers.delete(ORDER_LINE_ID), { status: 404 });
    assert.equal(world.carrier.numbers.length, 1, "the number is still there, and still billed");
    /* ... which is exactly what the job used to read as "already released". It no longer is: */
    reset();
    world.carrier.numbers = [heldAtTelnyx()];
    world.carrier.deleteFails = telnyxError(404, "The requested resource doesn't exist.");
    const lines = await nightly([FAX_ROW]);
    assert.deepEqual([world.archived, world.destroyed], [[], []], "a 404 from a release keeps the row");
    assert.match(lines[0], /FAX_NUMBER_RELEASE_REFUSED number=\+16145550100 carrier_id=3061122464919586658 status=404 /);
    assert.equal(world.logged.some((line) => line.includes("FAX_NUMBER_ALREADY_RELEASED")), false);
});

test("Telnyx does not list the number on the account: it is archived as released, with one line saying so", async () => {
    reset();
    const lines = await nightly([FAX_ROW]);
    assert.deepEqual(world.carrier.lookups, ["+16145550100"], "Telnyx is asked first, once");
    assert.deepEqual([world.carrier.deletes, world.voiceReleases, world.telnyxReleases], [[], [], []], "and nothing is released, by any id");
    assert.deepEqual(world.archived.map((row) => row.did_number), ["+16145550100"]);
    assert.deepEqual(world.destroyed, [{ uuid: "d-fax" }]);
    assert.deepEqual(lines, [], "it is not an error");
    const said = world.logged.filter((line) => line.includes("FAX_NUMBER_ALREADY_RELEASED"));
    assert.deepEqual(said, [`CRON:- cleanupDeletedDIDNumbersCron FAX_NUMBER_ALREADY_RELEASED number=+16145550100 carrier_id=${ORDER_LINE_ID} reason=Telnyx does not list this number on the account, so there is nothing to give back; the row is archived as released.`]);
    assert.ok(world.logged.some((line) => /completed\. Processed=1, Failed=0[.,]/.test(line)));
});

test("another number that merely contains the same digits is not this number: it is neither released nor taken for it", async () => {
    reset();
    world.carrier.numbers = [heldAtTelnyx({ id: "9990001", phone_number: "+161455501009" })];
    await nightly([FAX_ROW]);
    assert.deepEqual(world.carrier.deletes, [], "somebody else's number is never deleted");
    assert.equal(world.carrier.numbers.length, 1);
    assert.deepEqual(world.destroyed, [{ uuid: "d-fax" }], "our number is not on the account, so its row is archived");
});

test("if Telnyx cannot be asked whether it holds the number, the row is kept - not knowing is not 'released'", async () => {
    const failures = [
        ["a wrong key", () => { world.carrier.lookupFails = telnyxError(401, "Authentication failed"); }, /status=401 reason=Telnyx could not be asked whether it still holds the number: Authentication failed/],
        ["an outage", () => { world.carrier.lookupFails = telnyxError(503, "Service unavailable"); }, /status=503 reason=Telnyx could not be asked/],
        ["no connection", () => { world.carrier.lookupFails = new Error("connect ETIMEDOUT"); }, /reason=Telnyx could not be asked whether it still holds the number: connect ETIMEDOUT/],
        ["a 404 from the lookup itself", () => { world.carrier.lookupFails = telnyxError(404, "Not found"); }, /status=404 reason=Telnyx could not be asked/],
        ["an answer that is not a list", () => { world.carrier.listAnswer = { errors: [{ detail: "nope" }] }; }, /reason=Telnyx could not be asked whether it still holds the number: the carrier's list of numbers could not be read/],
        ["no answer at all", () => { world.carrier.listAnswer = null; }, /could not be read/],
        ["a number listed without an id", () => { world.carrier.listAnswer = { data: [{ phone_number: "+16145550100" }] }; }, /without an id to release it by/],
    ];
    for (const [what, arrange, expected] of failures) {
        reset();
        world.carrier.numbers = [heldAtTelnyx()];
        arrange();
        const lines = await nightly([FAX_ROW]);
        keptUntouched();
        assert.deepEqual(world.carrier.deletes, [], what);
        assert.equal(world.carrier.numbers.length, 1, what);
        assert.equal(lines.length, 1, what);
        assert.match(lines[0], /failed to archive\/purge DID \+16145550100 \(uuid=d-fax\): FAX_NUMBER_RELEASE_REFUSED number=\+16145550100 carrier_id=21007106-a87a-4b0e-9d5c-3f1e5a9c0b11 /, what);
        assert.match(lines[0], expected, what);
        assert.equal(world.logged.some((line) => line.includes("FAX_NUMBER_ALREADY_RELEASED")), false, what);
    }
});

test("Telnyx refuses the release: the row stays, nothing is archived, and the refusal is logged with the id it was asked by", async () => {
    for (const status of [401, 403, 404, 422, 429, 500, 503]) {
        reset();
        world.carrier.numbers = [heldAtTelnyx()];
        world.carrier.deleteFails = telnyxError(status, "You are not allowed to delete this number.");
        const lines = await nightly([FAX_ROW]);
        assert.deepEqual(world.carrier.deletes, [NUMBER_ID], String(status));
        assert.deepEqual([world.archived, world.destroyed, world.voiceReleases], [[], [], []], String(status));
        assert.equal(lines.length, 1);
        assert.match(lines[0], new RegExp(`failed to archive/purge DID \\+16145550100 \\(uuid=d-fax\\): FAX_NUMBER_RELEASE_REFUSED number=\\+16145550100 carrier_id=${NUMBER_ID} status=${status} reason=You are not allowed to delete this number\\.`));
        assert.equal(world.logged.some((line) => line.includes("FAX_NUMBER_ALREADY_RELEASED")), false);
    }
});

test("a fax number with no id on its row is released all the same: it is found by its number - and still never sent to the voice carrier", async () => {
    reset();
    world.carrier.numbers = [heldAtTelnyx()];
    const lines = await nightly([{ ...FAX_ROW, did_id: null }]);
    assert.deepEqual([world.carrier.deletes, world.voiceReleases, world.destroyed], [[NUMBER_ID], [], [{ uuid: "d-fax" }]]);
    assert.deepEqual(lines, []);
});

test("a row whose stored id happens to be the number's own is released by what Telnyx says, which is the same id", async () => {
    reset();
    world.carrier.numbers = [heldAtTelnyx()];
    await nightly([{ ...FAX_ROW, did_id: NUMBER_ID }]);
    assert.deepEqual([world.carrier.lookups, world.carrier.deletes], [["+16145550100"], [NUMBER_ID]]);
});

test("no Telnyx key stored: Telnyx is not asked and the row is kept, not quietly deleted", async () => {
    reset();
    world.carrier.numbers = [heldAtTelnyx()];
    world.telnyxDetails = { telnyx_api_key: "  " };
    const lines = await nightly([FAX_ROW]);
    keptUntouched();
    assert.deepEqual([world.carrier.keys, world.carrier.lookups, world.carrier.deletes], [[], [], []]);
    assert.match(lines[0], /FAX_NUMBER_RELEASE_REFUSED number=\+16145550100 carrier_id=21007106-a87a-4b0e-9d5c-3f1e5a9c0b11 reason=Telnyx could not be asked whether it still holds the number: no Telnyx key is stored/);
});

test("FAX_NUMBER_RELEASE_MODE=report keeps a fax number untouched and says what it would have done", async () => {
    reset();
    world.carrier.numbers = [heldAtTelnyx()];
    const lines = await nightly([FAX_ROW], { mode: "report" });
    keptUntouched();
    assert.deepEqual([world.carrier.lookups, world.carrier.deletes], [[], []], "Telnyx is not even asked");
    assert.match(lines[0], /FAX_NUMBER_RELEASE_REPORT number=\+16145550100 carrier_id=21007106-a87a-4b0e-9d5c-3f1e5a9c0b11 /);
});

test("an ordinary number still goes back to the voice carrier exactly as before", async () => {
    reset();
    const lines = await nightly([VOICE_ROW]);
    assert.deepEqual(world.voiceReleases, ["+12055550111"]);
    assert.deepEqual([world.carrier.lookups, world.carrier.deletes, world.telnyxReleases], [[], [], []]);
    assert.deepEqual(world.unrouted, ["+12055550111"]);
    assert.deepEqual(world.destroyed, [{ uuid: "d-voice" }]);
    assert.deepEqual(lines, []);
    /* ... and report mode is about fax numbers only. */
    reset();
    await nightly([VOICE_ROW], { mode: "report" });
    assert.deepEqual(world.voiceReleases, ["+12055550111"]);
});

test("one refused fax number does not hold up the other numbers in the same night", async () => {
    reset();
    world.carrier.numbers = [heldAtTelnyx()];
    world.carrier.deleteFails = new Error("socket hang up");
    const lines = await nightly([FAX_ROW, VOICE_ROW]);
    assert.deepEqual(world.destroyed, [{ uuid: "d-voice" }]);
    assert.deepEqual(world.archived.map((row) => row.did_number), ["+12055550111"]);
    assert.equal(lines.length, 1);
});

test("the purchase rollback's own release is left as it was: the payment controller still calls it, by the id it has", () => {
    const service = fs.readFileSync(at("services/TelnyxService.js"), "utf8");
    assert.equal(service.includes("MCM_FAX_"), false, "services/TelnyxService.js is not patched");
    assert.match(fs.readFileSync(at("controllers/Stripe/PaymentController.js"), "utf8"), /TelnyxService_1\.TelnyxService\.releaseFaxDidNumber\(providerId, /);
});

/* =============================================================================
 * 7. Nothing secret in the request log
 * ========================================================================== */

const Logger = require(at("middlewares/Logger.js")).default;

/* One request through the logger. Returns what would have been appended to the
   log file and what the caller was actually sent. The file is never written. */
const logged = async ({ method = "POST", url, body, answer, contentType = "application/json; charset=utf-8" }) => {
    const written = [];
    const sent = [];
    const { appendFile, existsSync, mkdirSync } = fs;
    fs.appendFile = (file, text, done) => { written.push({ file: String(file), text }); if (done) done(null); };
    fs.existsSync = () => true;
    fs.mkdirSync = () => undefined;
    try {
        const req = { method, url, headers: { host: "api.example.invalid" }, body };
        const response = {
            statusCode: 200,
            getHeader: (name) => ({ "content-type": contentType })[String(name).toLowerCase()],
            end(payload) { sent.push(payload); },
        };
        let passedOn = false;
        await Logger(req, response, () => { passedOn = true; });
        assert.equal(passedOn, true, "the logger must hand the request on");
        response.end(answer);
        return { text: written.map((entry) => entry.text).join(""), files: written.map((entry) => entry.file), sent, req };
    } finally {
        Object.assign(fs, { appendFile, existsSync, mkdirSync });
    }
};

const CLIENT_SECRET = "pi_3QxTestAbc123_secret_Zk9ExampleExample";
const purchaseAnswer = JSON.stringify({
    success: true,
    data: { message: "Payment authorized successfully. Fax DID purchase is being processed.", result: { success: true, requires_action: false, payment_intent: CLIENT_SECRET, payment_status: "authorized", amount: 5.79 } },
});

test("the fax purchase answer is logged without Stripe's client secret", async () => {
    const { text, files } = await logged({ url: "/api/fax/buy-did-numbers", body: { did_number: "+16145550100", payment_method_id: "pm_1" }, answer: purchaseAnswer });
    assert.equal(text.includes("Zk9ExampleExample"), false, "the secret part must not be in the log");
    assert.match(text, /"payment_intent":"pi_3QxTestAbc123_secret_\*\*\*\*\*"/);
    assert.match(text, /Request: POST IP: 203\.0\.113\.5 URL: api\.example\.invalid\/api\/fax\/buy-did-numbers - Body: \{"did_number":"\+16145550100","payment_method_id":"pm_1"\}/);
    assert.match(text, /Response: 200 - Body: \{"success":true/);
    assert.match(files[0], /requests-\d{4}-\d{2}-\d{2}\.log$/);
});

test("the caller still receives the client secret: the response itself is not changed", async () => {
    const { sent } = await logged({ url: "/api/fax/buy-did-numbers", body: {}, answer: purchaseAnswer });
    assert.deepEqual(sent, [purchaseAnswer]);
    assert.equal(JSON.parse(sent[0]).data.result.payment_intent, CLIENT_SECRET);
});

test("the payment id stays readable, which is what adopt-fax-number.sh looks a purchase up by", async () => {
    const { text } = await logged({ url: "/api/fax/buy-did-numbers", body: {}, answer: purchaseAnswer });
    const found = text.match(/Fax DID purchase is being processed.*?"payment_intent":"(pi_[A-Za-z0-9]+)/);
    assert.equal(found && found[1], "pi_3QxTestAbc123");
});

test("a sign-in code and a card number in a request are logged hidden, and the request is not changed", async () => {
    const body = { email: "a@example.invalid", otp: "482913", card: { number: "4242424242424242", cvc: "123", exp_month: 12 }, password: "hunter2" };
    const { text, req } = await logged({ url: "/api/verify-otp", body, answer: JSON.stringify({ success: true }) });
    for (const secret of ["482913", "4242424242424242", '"123"', "hunter2"]) assert.equal(text.includes(secret), false, secret);
    assert.match(text, /"email":"a@example\.invalid","otp":"\*\*\*\*\*"/);
    assert.match(text, /"exp_month":12/);
    assert.deepEqual(req.body, { email: "a@example.invalid", otp: "482913", card: { number: "4242424242424242", cvc: "123", exp_month: 12 }, password: "hunter2" });
    assert.equal(req.body, body);
});

test("a secret field is hidden whole, even when what it holds is not plain text", async () => {
    const { text } = await logged({ url: "/api/x", body: { otp: { value: "482913", sent_to: "a@example.invalid" }, cvv: [7, 3, 7], page: 1 }, answer: "{}" });
    assert.equal(text.includes("482913"), false);
    assert.match(text, /Body: \{"otp":"\*\*\*\*\*","cvv":"\*\*\*\*\*","page":1\}/);
});

test("a secret in the address line is hidden", async () => {
    const { text } = await logged({ method: "GET", url: "/api/pay/return?payment_intent=pi_3QxAbc&payment_intent_client_secret=pi_3QxAbc_secret_Zk9Example&token=abc123def", body: {}, answer: "{}" });
    assert.equal(text.includes("Zk9Example"), false);
    assert.equal(text.includes("abc123def"), false);
    assert.match(text, /\?payment_intent=pi_3QxAbc&payment_intent_client_secret=\*\*\*\*\*&token=\*\*\*\*\*/);
});

test("a secret in an answer that is not JSON is hidden too", async () => {
    const { text, sent } = await logged({ url: "/api/x", body: {}, answer: `confirm with ${CLIENT_SECRET}`, contentType: "text/plain" });
    assert.equal(text.includes("Zk9ExampleExample"), false);
    assert.match(text, /confirm with pi_3QxTestAbc123_secret_\*\*\*\*\*/);
    assert.deepEqual(sent, [`confirm with ${CLIENT_SECRET}`]);
});

test("the payment webhook's raw body is logged as masked JSON, and its bytes are left alone", async () => {
    const event = { type: "payment_intent.succeeded", data: { object: { id: "pi_3QxTestAbc123", client_secret: CLIENT_SECRET, amount: 579 } } };
    const raw = Buffer.from(JSON.stringify(event));
    const copy = Buffer.from(raw);
    const { text, req } = await logged({ url: "/api/payment/webhook/payment-status", body: raw, answer: "{}" });
    assert.equal(text.includes("Zk9ExampleExample"), false);
    assert.match(text, /Body: \{"type":"payment_intent\.succeeded","data":\{"object":\{"id":"pi_3QxTestAbc123","client_secret":"\*\*\*\*\*","amount":579\}\}\}/);
    assert.equal(text.includes('{"0":'), false, "not one number per byte");
    assert.equal(req.body, raw);
    assert.ok(raw.equals(copy));
});

test("an ordinary entry is written as it always was", async () => {
    const answer = JSON.stringify({ success: true, data: { message: "Success", result: { total: 2, currentPage: 1 } } });
    const { text } = await logged({ url: "/api/fax/to-number-list", body: { fromVirtualNumber: "+12125550100", search: "614" }, answer });
    assert.match(text, /^\n\[\d{4}-\d{2}-\d{2}T[\d:.]+Z\] Request: POST IP: 203\.0\.113\.5 URL: api\.example\.invalid\/api\/fax\/to-number-list - Body: \{"fromVirtualNumber":"\+12125550100","search":"614"\}\n\[\d{4}-\d{2}-\d{2}T[\d:.]+Z\] Response: 200 - Body: \{"success":true,"data":\{"message":"Success","result":\{"total":2,"currentPage":1\}\}\}\n$/);
});
