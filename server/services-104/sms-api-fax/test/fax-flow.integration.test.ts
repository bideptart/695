/**
 * The fax repository against a real MongoDB, with the carrier, the media store
 * and the numbers table replaced by stand-ins.
 *
 * Run by test/run-fax-tests.sh, which starts a throwaway mongod and sets
 * FAX_TEST_MONGO_URL. It never touches the service's own database.
 */
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { FaxRepository } from "@/repositories/FaxRepository";
import { FaxMessageModel } from "@/models/FaxMessageModel";
import { FaxThreadModel } from "@/models/FaxThreadModel";
import { FaxCarrierError } from "@/services/FaxCarrierService";

const ACME = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
const OTHER_CO = "bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb";
const ALICE = { companyUuid: ACME, userUuid: "alice", role: "", extension: "", userCallerId: "" };
const BOB = { companyUuid: ACME, userUuid: "bob", role: "", extension: "", userCallerId: "" };
const MALLORY = { companyUuid: OTHER_CO, userUuid: "mallory", role: "", extension: "", userCallerId: "" };

const ALICE_FAX = "+12125550100";
const BOB_FAX = "+12125550111";
const MALLORY_FAX = "+13105550122";
const FAR_END = "+14155550199";
const API_KEY = "KEY-that-must-never-be-stored";

process.env.WEBHOOK_URL = "https://api.example.test/sms/webhook";
const docUrl = (company = ACME, file = "contract.pdf") => `https://api.example.test/api/media/direct/${company}/fax/${file}`;

/* --- stand-ins ------------------------------------------------------------ */
const numbers: Record<string, { companyUuid: string; userUuid: string | null }> = {
    [ALICE_FAX.slice(1)]: { companyUuid: ACME, userUuid: "alice" },
    [BOB_FAX.slice(1)]: { companyUuid: ACME, userUuid: "bob" },
    [MALLORY_FAX.slice(1)]: { companyUuid: OTHER_CO, userUuid: "mallory" },
};
let lookupDown = false;
let carrierCalls: any[] = [];
let carrierNext: (() => Promise<{ id: string }>) | null = null;
let nextFaxId = 1000;
let downloads: string[] = [];
let stored: Array<{ company: string; faxId: string; bytes: number }> = [];
let storeDown = false;

FaxRepository.lookupNumber = async (digits) => {
    if (lookupDown) throw new Error("mysql is away");
    return numbers[digits] ?? null;
};
FaxRepository.carrier = {
    async send(request: any) {
        carrierCalls.push(request);
        if (carrierNext) { const next = carrierNext; carrierNext = null; return next(); }
        nextFaxId += 1;
        return { id: `fax-${nextFaxId}`, status: "queued" };
    },
    async download(url: string) { downloads.push(url); return Buffer.from("%PDF-1.4 fake"); },
} as any;
FaxRepository.mediaStore = {
    async store(company: string, faxId: string, pdf: Buffer) {
        if (storeDown) throw new Error("media service is away");
        stored.push({ company, faxId, bytes: pdf.length });
        return { url: `https://api.example.test/api/media/direct/${company}/fax/inbound-${faxId}.pdf`, fileName: `inbound-${faxId}.pdf` };
    },
} as any;

const sendBody = (overrides: Record<string, any> = {}) => ({
    from: ALICE_FAX, to: FAR_END, mediaUrl: docUrl(), pageCount: 7, storePreview: true, previewFormat: "pdf",
    fax_rate: 0.007, fax_cost: 0.049,
    telnyx_details: { telnyx_api_key: API_KEY, telnyx_fax_connection_id: "3061048511446386562" },
    usage_charge_deducted: true, usage_webhook_fulfilled: false,
    usage_deducted_amount: 0.049, usage_credits_deducted: 0.02, usage_wallet_deducted: 0.029,
    ...overrides,
});

let eventSeq = 0;
/* A carrier event as default-api forwards it: `fromNumber` is OUR number and
   `toNumber` theirs, whichever way the fax is going. */
const event = (type: string, faxId: string, extra: Record<string, any> = {}, opts: Record<string, any> = {}) => {
    eventSeq += 1;
    const direction = opts.direction ?? "outbound";
    return {
        data: {
            id: opts.eventId ?? `evt-${eventSeq}`,
            event_type: type,
            payload: { fax_id: faxId, direction, ...extra },
        },
        direction,
        fromNumber: opts.ours ?? ALICE_FAX,
        toNumber: opts.theirs ?? FAR_END,
        sender_user_uuid: opts.userUuid ?? "alice",
    };
};

const rejects = async (work: Promise<any>, status: number, text: RegExp) => {
    await assert.rejects(work, (error: any) => {
        assert.equal(error.status, status, `expected ${status}, got ${error.status}: ${error.message}`);
        assert.match(error.message, text);
        return true;
    });
};

before(async () => {
    assert.ok(process.env.FAX_TEST_MONGO_URL, "run this through test/run-fax-tests.sh");
    await mongoose.connect(process.env.FAX_TEST_MONGO_URL!, { dbName: "fax_integration_test" });
    await FaxMessageModel.init();
    await FaxThreadModel.init();
});
after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});
beforeEach(async () => {
    await FaxMessageModel.deleteMany({});
    await FaxThreadModel.deleteMany({});
    carrierCalls = []; carrierNext = null; downloads = []; stored = [];
    lookupDown = false; storeDown = false;
});

/* --- sending -------------------------------------------------------------- */

test("a fax is handed to the carrier and recorded", async () => {
    const result: any = await FaxRepository.sendFax(sendBody(), ALICE);

    assert.equal(carrierCalls.length, 1);
    assert.deepEqual(
        { ...carrierCalls[0] },
        { apiKey: API_KEY, connectionId: "3061048511446386562", from: ALICE_FAX, to: FAR_END, mediaUrl: docUrl(), storePreview: true, previewFormat: "pdf" },
    );
    assert.equal(result.status, "queued");
    assert.equal(result.direction, "outbound");
    assert.equal(result.pageCount, 7);
    assert.equal(result.faxCost, 0.049);
    assert.equal(result.fileName, "contract.pdf");
    assert.equal(result.faxMessageId, "12125550100_14155550199");

    const row: any = await FaxMessageModel.findOne({ faxId: result.faxId }).lean();
    assert.equal(row.companyId, ACME);
    assert.equal(row.userUuid, "alice");
    assert.equal(row.usageChargeDeducted, true);
    assert.equal(row.usageWebhookFulfilled, false);
    assert.equal(row.usageCreditsDeducted, 0.02);
    assert.equal(row.usageWalletDeducted, 0.029);

    const thread: any = await FaxThreadModel.findOne({ companyId: ACME }).lean();
    assert.equal(thread.from, ALICE_FAX);
    assert.equal(thread.to, FAR_END);
    assert.equal(thread.metaData.lastMessage, "queued");
    assert.equal(thread.metaData.direction, "outbound");
});

test("the carrier credentials are never stored or returned", async () => {
    const result = await FaxRepository.sendFax(sendBody(), ALICE);
    const everything = JSON.stringify([result, await FaxMessageModel.find({}).lean(), await FaxThreadModel.find({}).lean()]);
    assert.equal(everything.includes(API_KEY), false);
    assert.equal(everything.includes("telnyx_api_key"), false);
});

test("the portal is not given the settlement fields", async () => {
    const result: any = await FaxRepository.sendFax(sendBody(), ALICE);
    for (const hidden of ["usageChargeDeducted", "usageWebhookFulfilled", "usageCreditsDeducted", "usageWalletDeducted", "eventIds"]) {
        assert.equal(hidden in result, false, hidden);
    }
});

test("you cannot send from a number assigned to a colleague", async () => {
    await rejects(FaxRepository.sendFax(sendBody({ from: BOB_FAX }), ALICE), 403, /not assigned to you/);
    assert.equal(carrierCalls.length, 0);
    assert.equal(await FaxMessageModel.countDocuments({}), 0);
});

test("you cannot send from another company's number, or one that does not exist", async () => {
    await rejects(FaxRepository.sendFax(sendBody({ from: MALLORY_FAX }), ALICE), 403, /not on this account/);
    await rejects(FaxRepository.sendFax(sendBody({ from: "+19995550000" }), ALICE), 403, /not on this account/);
    assert.equal(carrierCalls.length, 0);
});

test("if the numbers table cannot be read nothing is sent", async () => {
    lookupDown = true;
    await rejects(FaxRepository.sendFax(sendBody(), ALICE), 503, /try again/);
    assert.equal(carrierCalls.length, 0);
});

test("another company's document cannot be faxed", async () => {
    await rejects(FaxRepository.sendFax(sendBody({ mediaUrl: docUrl(OTHER_CO, "theirs.pdf") }), ALICE), 422, /does not belong to this account/);
    await rejects(FaxRepository.sendFax(sendBody({ mediaUrl: "https://evil.example/a.pdf" }), ALICE), 422, /uploaded through the portal/);
    assert.equal(carrierCalls.length, 0);
});

test("a fax with no carrier settings, or to itself, is refused before the carrier is called", async () => {
    await rejects(FaxRepository.sendFax(sendBody({ telnyx_details: {} }), ALICE), 422, /not configured/);
    await rejects(FaxRepository.sendFax(sendBody({ to: ALICE_FAX }), ALICE), 422, /different/);
    assert.equal(carrierCalls.length, 0);
});

test("when the carrier refuses, the error is passed on and nothing is recorded", async () => {
    carrierNext = async () => { throw new FaxCarrierError("The fax could not be sent: destination is not a valid number.", 422); };
    await rejects(FaxRepository.sendFax(sendBody(), ALICE), 422, /not a valid number/);
    carrierNext = async () => { throw new FaxCarrierError("The fax carrier rejected this platform's credentials. Please contact support.", 502); };
    await rejects(FaxRepository.sendFax(sendBody(), ALICE), 502, /credentials/);
    assert.equal(await FaxMessageModel.countDocuments({}), 0);
    assert.equal(await FaxThreadModel.countDocuments({}), 0);
});

/* --- delivery receipts and money ------------------------------------------ */

test("a fax moves queued -> sending -> delivered, and the charge is kept", async () => {
    const { faxId }: any = await FaxRepository.sendFax(sendBody(), ALICE);

    let out = await FaxRepository.handleWebhook(event("fax.sending.started", faxId), ALICE);
    assert.deepEqual(out.billing, { action: "none" });
    assert.equal((out.fax as any).status, "sending");

    out = await FaxRepository.handleWebhook(event("fax.delivered", faxId, { page_count: 7 }), ALICE);
    assert.deepEqual(out.billing, { action: "none" });
    assert.equal((out.fax as any).status, "delivered");

    const row: any = await FaxMessageModel.findOne({ faxId }).lean();
    assert.equal(row.carrierPageCount, 7);
    assert.equal(row.usageWebhookFulfilled, true);
    assert.equal(row.usageRefunded, false);
    assert.ok(row.finishedAt);
    assert.equal((await FaxThreadModel.findOne({ companyId: ACME }).lean() as any).metaData.lastMessage, "delivered");
});

test("a late event cannot un-deliver a fax, and cannot refund it", async () => {
    const { faxId }: any = await FaxRepository.sendFax(sendBody(), ALICE);
    await FaxRepository.handleWebhook(event("fax.delivered", faxId), ALICE);

    const late = await FaxRepository.handleWebhook(event("fax.sending.started", faxId), ALICE);
    assert.equal((late.fax as any).status, "delivered");
    const failed = await FaxRepository.handleWebhook(event("fax.failed", faxId, { failure_reason: "receiver_call_dropped" }), ALICE);
    assert.deepEqual(failed.billing, { action: "none" });
    assert.equal((failed.fax as any).status, "delivered");
});

test("a fax that fails is refunded exactly what was taken, once", async () => {
    const { faxId }: any = await FaxRepository.sendFax(sendBody(), ALICE);

    const first = await FaxRepository.handleWebhook(event("fax.failed", faxId, { failure_reason: "user_busy" }, { eventId: "evt-fail-1" }), ALICE);
    assert.deepEqual(first.billing, { action: "refund", credits_deducted: 0.02, wallet_deducted: 0.029 });

    /* The carrier re-delivers the same event. */
    const replay = await FaxRepository.handleWebhook(event("fax.failed", faxId, { failure_reason: "user_busy" }, { eventId: "evt-fail-1" }), ALICE);
    assert.equal(replay.duplicate, true);
    assert.deepEqual(replay.billing, { action: "none" });

    /* A second, different "failed" event for the same fax. */
    const second = await FaxRepository.handleWebhook(event("fax.failed", faxId, { failure_reason: "user_busy" }, { eventId: "evt-fail-2" }), ALICE);
    assert.deepEqual(second.billing, { action: "none" });

    const row: any = await FaxMessageModel.findOne({ faxId }).lean();
    assert.equal(row.status, "failed");
    assert.equal(row.failureReason, "user_busy");
    assert.equal(row.usageRefunded, true);
    assert.equal((await FaxThreadModel.findOne({ companyId: ACME }).lean() as any).metaData.lastMessage, "failed");
});

test("two failure events arriving together refund once between them", async () => {
    for (let round = 0; round < 15; round += 1) {
        const { faxId }: any = await FaxRepository.sendFax(sendBody(), ALICE);
        const outcomes = await Promise.all([
            FaxRepository.handleWebhook(event("fax.failed", faxId, {}, { eventId: `a-${round}` }), ALICE),
            FaxRepository.handleWebhook(event("fax.failed", faxId, {}, { eventId: `b-${round}` }), ALICE),
            FaxRepository.handleWebhook(event("fax.failed", faxId, {}, { eventId: `c-${round}` }), ALICE),
        ]);
        assert.equal(outcomes.filter((o) => o.billing.action === "refund").length, 1, `round ${round}`);
    }
});

test("a fax that was not charged is not refunded", async () => {
    const { faxId }: any = await FaxRepository.sendFax(
        sendBody({ usage_charge_deducted: false, usage_credits_deducted: 0, usage_wallet_deducted: 0, usage_deducted_amount: 0 }), ALICE);
    const out = await FaxRepository.handleWebhook(event("fax.failed", faxId), ALICE);
    assert.deepEqual(out.billing, { action: "none" });
});

test("a webhook that beats the send's own write does not lose the charge", async () => {
    /* The carrier answers, and its first event lands before we have saved. */
    carrierNext = async () => {
        await FaxRepository.handleWebhook(event("fax.sending.started", "fax-raced"), ALICE);
        return { id: "fax-raced" };
    };
    const result: any = await FaxRepository.sendFax(sendBody(), ALICE);
    assert.equal(result.status, "sending", "the send must not put the fax back to queued");
    assert.equal(await FaxMessageModel.countDocuments({ faxId: "fax-raced" }), 1);

    const out = await FaxRepository.handleWebhook(event("fax.failed", "fax-raced"), ALICE);
    assert.deepEqual(out.billing, { action: "refund", credits_deducted: 0.02, wallet_deducted: 0.029 });
});

/* --- receiving ------------------------------------------------------------ */

const inbound = (type: string, faxId: string, extra: Record<string, any> = {}, opts: Record<string, any> = {}) =>
    event(type, faxId, extra, { direction: "inbound", ...opts });

test("a received fax is kept, stored and shown to the line's owner", async () => {
    await FaxRepository.handleWebhook(inbound("fax.receiving.started", "in-1"), ALICE);
    assert.equal((await FaxMessageModel.findOne({ faxId: "in-1" }).lean() as any).status, "receiving");

    const out = await FaxRepository.handleWebhook(
        inbound("fax.received", "in-1", { page_count: 3, media_url: "https://carrier.example/tmp/in-1.pdf" }), ALICE);
    assert.deepEqual(out.billing, { action: "none" });

    assert.deepEqual(downloads, ["https://carrier.example/tmp/in-1.pdf"]);
    assert.deepEqual(stored.map((s) => [s.company, s.faxId]), [[ACME, "in-1"]]);

    const row: any = await FaxMessageModel.findOne({ faxId: "in-1" }).lean();
    assert.equal(row.direction, "inbound");
    assert.equal(row.status, "received");
    assert.equal(row.pageCount, 3);
    assert.equal(row.from, FAR_END);
    assert.equal(row.to, ALICE_FAX);
    assert.equal(row.companyId, ACME);
    assert.equal(row.userUuid, "alice");
    assert.equal(row.storedMediaUrl, `https://api.example.test/api/media/direct/${ACME}/fax/inbound-in-1.pdf`);

    const thread: any = await FaxThreadModel.findOne({ companyId: ACME }).lean();
    assert.equal(thread.from, ALICE_FAX, "our number is always first, so the portal finds the other party");
    assert.equal(thread.to, FAR_END);
    assert.equal(thread.metaData.direction, "inbound");
    assert.equal(thread.metaData.lastMessage, "received");
});

test("a received fax still arrives when our own storage is down", async () => {
    storeDown = true;
    await FaxRepository.handleWebhook(inbound("fax.received", "in-2", { page_count: 1, media_url: "https://carrier.example/tmp/in-2.pdf" }), ALICE);
    const row: any = await FaxMessageModel.findOne({ faxId: "in-2" }).lean();
    assert.equal(row.status, "received");
    assert.equal(row.storedMediaUrl, null);
    assert.equal(row.mediaUrl, "https://carrier.example/tmp/in-2.pdf");
});

test("an inbound fax that fails refunds nobody", async () => {
    await FaxRepository.handleWebhook(inbound("fax.receiving.started", "in-3"), ALICE);
    const out = await FaxRepository.handleWebhook(inbound("fax.failed", "in-3", { failure_reason: "sender_call_dropped" }), ALICE);
    assert.deepEqual(out.billing, { action: "none" });
    assert.equal((await FaxMessageModel.findOne({ faxId: "in-3" }).lean() as any).status, "failed");
});

test("sent and received faxes with the same party share one thread", async () => {
    await FaxRepository.sendFax(sendBody(), ALICE);
    await FaxRepository.handleWebhook(inbound("fax.received", "in-4", { page_count: 2 }), ALICE);
    assert.equal(await FaxThreadModel.countDocuments({ companyId: ACME }), 1);
    assert.equal(await FaxMessageModel.countDocuments({ faxMessageId: "12125550100_14155550199" }), 2);
});

/* --- events we cannot use --------------------------------------------------- */

test("an event with no fax id, or for another account's fax, is acknowledged and changes nothing", async () => {
    const noId = await FaxRepository.handleWebhook({ data: { id: "x", event_type: "fax.delivered", payload: {} }, fromNumber: ALICE_FAX }, ALICE);
    assert.equal(noId.ignored, "no fax id");

    const { faxId }: any = await FaxRepository.sendFax(sendBody(), ALICE);
    const stray = await FaxRepository.handleWebhook(event("fax.failed", faxId, {}, { ours: MALLORY_FAX, userUuid: "mallory" }), MALLORY);
    assert.equal(stray.ignored, "fax belongs to another account");
    assert.deepEqual(stray.billing, { action: "none" });
    assert.equal((await FaxMessageModel.findOne({ faxId }).lean() as any).status, "queued");
});

test("an event that says nothing about progress is recorded but moves nothing", async () => {
    const { faxId }: any = await FaxRepository.sendFax(sendBody(), ALICE);
    const out = await FaxRepository.handleWebhook(event("fax.email.delivered", faxId), ALICE);
    assert.equal((out.fax as any).status, "queued");
    assert.deepEqual(out.billing, { action: "none" });
});

/* --- reading -------------------------------------------------------------- */

test("the conversation list shows this line's threads, newest first", async () => {
    await FaxRepository.sendFax(sendBody({ to: "+14155550101" }), ALICE);
    await new Promise((r) => setTimeout(r, 15));
    await FaxRepository.sendFax(sendBody({ to: "+14155550102" }), ALICE);

    const list: any = await FaxRepository.toNumberList({ fromVirtualNumber: "12125550100", page: 1, limit: 25 }, ALICE);
    assert.equal(list.total, 2);
    assert.deepEqual(list.rows.map((r: any) => r.to), ["+14155550102", "+14155550101"]);
    assert.equal(list.rows[0].faxMessageId, "12125550100_14155550102");
    assert.equal(list.rows[0].metaData.direction, "outbound");
});

test("nobody else can list a line's conversations", async () => {
    await FaxRepository.sendFax(sendBody(), ALICE);
    await rejects(FaxRepository.toNumberList({ fromVirtualNumber: ALICE_FAX }, BOB), 403, /not assigned to you/);
    await rejects(FaxRepository.toNumberList({ fromVirtualNumber: ALICE_FAX }, MALLORY), 403, /not on this account/);
});

test("the owner reads a thread; a colleague is refused; another company sees nothing", async () => {
    const sent: any = await FaxRepository.sendFax(sendBody(), ALICE);
    await FaxRepository.handleWebhook(inbound("fax.received", "in-5", { page_count: 2 }), ALICE);
    const filters = { faxMessageId: sent.faxMessageId };

    const mine: any = await FaxRepository.faxList({ filters, page: 1, limit: 25 }, ALICE);
    assert.equal(mine.total, 2);
    assert.deepEqual(mine.rows.map((r: any) => r.direction).sort(), ["inbound", "outbound"]);
    for (const row of mine.rows) {
        for (const hidden of ["usageChargeDeducted", "usageWebhookFulfilled", "usageCreditsDeducted", "eventIds", "companyId"]) {
            assert.equal(hidden in row, false, hidden);
        }
    }

    await rejects(FaxRepository.faxList({ filters }, BOB), 403, /not assigned to you/);

    const theirs: any = await FaxRepository.faxList({ filters }, MALLORY);
    assert.equal(theirs.total, 0);
    assert.deepEqual(theirs.rows, []);
});

test("a thread is paged", async () => {
    for (let i = 0; i < 5; i += 1) await FaxRepository.sendFax(sendBody(), ALICE);
    const filters = { faxMessageId: "12125550100_14155550199" };
    const first: any = await FaxRepository.faxList({ filters, page: 1, limit: 2 }, ALICE);
    const third: any = await FaxRepository.faxList({ filters, page: 3, limit: 2 }, ALICE);
    assert.equal(first.total, 5);
    assert.equal(first.totalPages, 3);
    assert.equal(first.rows.length, 2);
    assert.equal(third.rows.length, 1);
});

test("when a line is reassigned its history goes with it", async () => {
    const sent: any = await FaxRepository.sendFax(sendBody(), ALICE);
    numbers[ALICE_FAX.slice(1)] = { companyUuid: ACME, userUuid: "bob" };
    try {
        const bobs: any = await FaxRepository.faxList({ filters: { faxMessageId: sent.faxMessageId } }, BOB);
        assert.equal(bobs.total, 1);
        await rejects(FaxRepository.faxList({ filters: { faxMessageId: sent.faxMessageId } }, ALICE), 403, /not assigned to you/);
    } finally {
        numbers[ALICE_FAX.slice(1)] = { companyUuid: ACME, userUuid: "alice" };
    }
});
