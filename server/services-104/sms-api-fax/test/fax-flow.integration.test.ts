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
import { FaxSendClaimModel, sendClaimId } from "@/models/FaxSendClaimModel";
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
/* How long the stand-in carrier takes to answer, so that sends can overlap. */
let carrierDelayMs = 0;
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
        if (carrierDelayMs > 0) await new Promise((r) => setTimeout(r, carrierDelayMs));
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
    await FaxSendClaimModel.init();
});
after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});
beforeEach(async () => {
    await FaxMessageModel.deleteMany({});
    await FaxThreadModel.deleteMany({});
    await FaxSendClaimModel.deleteMany({});
    carrierCalls = []; carrierNext = null; carrierDelayMs = 0; downloads = []; stored = [];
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
    const result = await FaxRepository.sendFax(sendBody({ idempotency_key: "key-for-the-credentials-test" }), ALICE);
    const everything = JSON.stringify([
        result, await FaxMessageModel.find({}).lean(), await FaxThreadModel.find({}).lean(), await FaxSendClaimModel.find({}).lean(),
    ]);
    assert.equal(await FaxSendClaimModel.countDocuments({}), 1);
    assert.equal(everything.includes(API_KEY), false);
    assert.equal(everything.includes("telnyx_api_key"), false);
});

test("the portal is not given the settlement fields", async () => {
    const result: any = await FaxRepository.sendFax(sendBody(), ALICE);
    for (const hidden of ["usageChargeDeducted", "usageWebhookFulfilled", "usageCreditsDeducted", "usageWalletDeducted", "eventIds", "unreadCounted"]) {
        assert.equal(hidden in result, false, hidden);
    }
    assert.equal("duplicate" in result, false, "a first send is not a duplicate, and does not say it is not");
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

/* --- sending the same fax twice ------------------------------------------- */

const KEY = "composer-7f3a9c2e-0001";
const claimOf = async (company = ACME, key = KEY): Promise<any> => FaxSendClaimModel.findById(sendClaimId(company, key)).lean();
/* A claim as an earlier request would have left it. */
const leaveClaim = async (secondsAgo: number, faxId: string | null, overrides: Record<string, any> = {}) =>
    FaxSendClaimModel.create({
        _id: sendClaimId(ACME, KEY), companyId: ACME, key: KEY, userUuid: "alice", from: ALICE_FAX, to: FAR_END,
        token: "an-earlier-request", claimedAt: new Date(Date.now() - secondsAgo * 1000), faxId, ...overrides,
    });

test("the same key sends once: the second request is answered with the first fax", async () => {
    const first: any = await FaxRepository.sendFax(sendBody({ idempotency_key: KEY }), ALICE);
    assert.equal(carrierCalls.length, 1);
    assert.equal((await claimOf()).faxId, first.faxId, "the claim records which fax the key sent");

    /* default-api has charged again for the retry; those figures must not land on the fax. */
    const again: any = await FaxRepository.sendFax(
        sendBody({ idempotency_key: KEY, usage_credits_deducted: 9, usage_wallet_deducted: 9, usage_deducted_amount: 18 }), ALICE);
    assert.equal(carrierCalls.length, 1, "no second carrier call");
    assert.equal(again.duplicate, true);
    assert.equal(again.faxId, first.faxId);
    assert.equal(again.status, "queued");
    assert.equal(again.pageCount, 7);
    assert.equal(again.fileName, "contract.pdf");
    for (const hidden of ["usageChargeDeducted", "usageWebhookFulfilled", "usageCreditsDeducted", "usageWalletDeducted", "eventIds"]) {
        assert.equal(hidden in again, false, hidden);
    }

    assert.equal(await FaxMessageModel.countDocuments({}), 1);
    const row: any = await FaxMessageModel.findOne({ faxId: first.faxId }).lean();
    assert.equal(row.usageCreditsDeducted, 0.02);
    assert.equal(row.usageWalletDeducted, 0.029);
    assert.equal(row.faxCost, 0.049);
});

test("a duplicate is answered with the fax as it is now, not as it was sent", async () => {
    const first: any = await FaxRepository.sendFax(sendBody({ idempotency_key: KEY }), ALICE);
    await FaxRepository.handleWebhook(event("fax.delivered", first.faxId, { page_count: 7 }), ALICE);
    const again: any = await FaxRepository.sendFax(sendBody({ idempotency_key: KEY }), ALICE);
    assert.deepEqual([again.duplicate, again.status, again.settledPages], [true, "delivered", 7]);
});

test("pressing Send twice at the same moment makes one carrier call", async () => {
    carrierDelayMs = 25;
    for (let round = 0; round < 10; round += 1) {
        carrierCalls = [];
        const key = `double-click-round-${round}`;
        const outcomes = await Promise.allSettled(
            [1, 2, 3, 4, 5].map(() => FaxRepository.sendFax(sendBody({ idempotency_key: key }), ALICE)));

        assert.equal(carrierCalls.length, 1, `round ${round}: exactly one fax goes to the carrier`);
        const sent = outcomes.filter((o) => o.status === "fulfilled" && (o as any).value.duplicate !== true);
        assert.equal(sent.length, 1, `round ${round}: exactly one request is told it sent the fax`);
        const faxId = (sent[0] as any).value.faxId;
        for (const outcome of outcomes) {
            if (outcome.status === "fulfilled") {
                assert.equal(outcome.value.faxId, faxId);
            } else {
                assert.equal(outcome.reason.status, 409, outcome.reason.message);
                assert.equal(outcome.reason.message, "This fax is already being sent.");
            }
        }
        assert.equal(await FaxMessageModel.countDocuments({ faxId }), 1);
    }
});

test("the dedupe does not wait for an index to be built", async () => {
    /* As on a database the service has only just met: no index of ours yet. */
    await FaxSendClaimModel.collection.dropIndexes();
    try {
        assert.deepEqual((await FaxSendClaimModel.collection.indexes()).map((index) => Object.keys(index.key).join("+")), ["_id"]);
        carrierDelayMs = 25;
        const outcomes = await Promise.allSettled(
            [1, 2, 3, 4, 5].map(() => FaxRepository.sendFax(sendBody({ idempotency_key: KEY }), ALICE)));
        assert.equal(carrierCalls.length, 1);
        assert.equal(outcomes.filter((o) => o.status === "fulfilled" && (o as any).value.duplicate !== true).length, 1);
    } finally {
        await FaxSendClaimModel.createIndexes();
    }
});

test("a key that is being sent right now is refused with a 409, and nothing is sent", async () => {
    await leaveClaim(30, null);
    await rejects(FaxRepository.sendFax(sendBody({ idempotency_key: KEY }), ALICE), 409, /^This fax is already being sent\.$/);
    assert.equal(carrierCalls.length, 0);
    assert.equal(await FaxMessageModel.countDocuments({}), 0);
    assert.equal((await claimOf()).token, "an-earlier-request", "the earlier request still holds it");
});

test("a key abandoned for two minutes is taken over, by one request only", async () => {
    await leaveClaim(121, null);
    const result: any = await FaxRepository.sendFax(sendBody({ idempotency_key: KEY }), ALICE);
    assert.equal(carrierCalls.length, 1);
    assert.equal("duplicate" in result, false);
    const claim = await claimOf();
    assert.equal(claim.faxId, result.faxId);
    assert.notEqual(claim.token, "an-earlier-request");
    assert.ok(Date.now() - new Date(claim.claimedAt).getTime() < 60000, "its day starts again with the new owner");

    /* The same, with several requests reaching the abandoned claim together. */
    carrierDelayMs = 25;
    for (let round = 0; round < 10; round += 1) {
        carrierCalls = [];
        const key = `abandoned-round-${round}`;
        await leaveClaim(600, null, { _id: sendClaimId(ACME, key), key });
        const outcomes = await Promise.allSettled(
            [1, 2, 3, 4].map(() => FaxRepository.sendFax(sendBody({ idempotency_key: key }), ALICE)));
        assert.equal(carrierCalls.length, 1, `round ${round}`);
        assert.equal(outcomes.filter((o) => o.status === "fulfilled" && (o as any).value.duplicate !== true).length, 1, `round ${round}`);
    }
});

test("a request that was taken over cannot finish or remove the claim it lost", async () => {
    /* The carrier takes so long that the claim is taken over meanwhile. */
    carrierNext = async () => {
        await FaxSendClaimModel.updateOne({ _id: sendClaimId(ACME, KEY) }, { $set: { token: "the-request-that-took-over" } });
        return { id: "fax-slow" };
    };
    await FaxRepository.sendFax(sendBody({ idempotency_key: KEY }), ALICE);
    assert.deepEqual([(await claimOf()).token, (await claimOf()).faxId], ["the-request-that-took-over", null]);

    carrierNext = async () => {
        await FaxSendClaimModel.updateOne({ _id: sendClaimId(ACME, "refused-after-takeover") }, { $set: { token: "the-request-that-took-over" } });
        throw new FaxCarrierError("The fax could not be sent: no.", 422);
    };
    await rejects(FaxRepository.sendFax(sendBody({ idempotency_key: "refused-after-takeover" }), ALICE), 422, /could not be sent/);
    assert.equal((await claimOf(ACME, "refused-after-takeover")).token, "the-request-that-took-over");
});

test("when the carrier refuses, the key is free again and a retry is sent", async () => {
    carrierNext = async () => { throw new FaxCarrierError("The fax carrier could not be reached. Nothing was sent; please try again.", 502); };
    await rejects(FaxRepository.sendFax(sendBody({ idempotency_key: KEY }), ALICE), 502, /could not be reached/);
    assert.equal(await FaxSendClaimModel.countDocuments({}), 0, "the claim is removed");

    const retry: any = await FaxRepository.sendFax(sendBody({ idempotency_key: KEY }), ALICE);
    assert.equal(carrierCalls.length, 2);
    assert.equal("duplicate" in retry, false);
    assert.equal((await claimOf()).faxId, retry.faxId);
});

test("a request refused before the carrier leaves no claim behind", async () => {
    await rejects(FaxRepository.sendFax(sendBody({ idempotency_key: KEY, mediaUrl: docUrl(OTHER_CO, "theirs.pdf") }), ALICE), 422, /does not belong/);
    await rejects(FaxRepository.sendFax(sendBody({ idempotency_key: KEY, from: BOB_FAX }), ALICE), 403, /not assigned to you/);
    lookupDown = true;
    await rejects(FaxRepository.sendFax(sendBody({ idempotency_key: KEY }), ALICE), 503, /try again/);
    assert.equal(await FaxSendClaimModel.countDocuments({}), 0);
    assert.equal(carrierCalls.length, 0);
});

test("without a key every send goes out, as it always did, and nothing is claimed", async () => {
    const one: any = await FaxRepository.sendFax(sendBody(), ALICE);
    const two: any = await FaxRepository.sendFax(sendBody(), ALICE);
    assert.equal(carrierCalls.length, 2);
    assert.notEqual(one.faxId, two.faxId);
    assert.equal(await FaxSendClaimModel.countDocuments({}), 0);
});

test("a malformed key is refused and nothing is sent", async () => {
    for (const bad of ["short", "has spaces in it, sixteen", "x".repeat(65), "", null, 1234567890123456, `${ACME}:${KEY}`]) {
        await rejects(FaxRepository.sendFax(sendBody({ idempotency_key: bad }), ALICE), 422, /idempotency key must be 16 to 64/);
    }
    assert.equal(carrierCalls.length, 0);
    assert.equal(await FaxSendClaimModel.countDocuments({}), 0);
});

test("a key belongs to one company: another company's same key is its own", async () => {
    const acme: any = await FaxRepository.sendFax(sendBody({ idempotency_key: KEY }), ALICE);
    const other: any = await FaxRepository.sendFax(
        sendBody({ idempotency_key: KEY, from: MALLORY_FAX, mediaUrl: docUrl(OTHER_CO, "theirs.pdf") }), MALLORY);
    assert.equal(carrierCalls.length, 2);
    assert.equal("duplicate" in other, false);
    assert.notEqual(other.faxId, acme.faxId);
    assert.equal(await FaxSendClaimModel.countDocuments({}), 2);
});

test("a key cannot be used to read back a colleague's fax, or stand for a different fax", async () => {
    const bobs: any = await FaxRepository.sendFax(sendBody({ idempotency_key: KEY, from: BOB_FAX }), BOB);

    /* Alice, same company, her own line, Bob's key. */
    await assert.rejects(FaxRepository.sendFax(sendBody({ idempotency_key: KEY }), ALICE), (error: any) => {
        assert.equal(error.status, 422);
        assert.equal(error.message, "That idempotency key was already used for a different fax.");
        assert.equal(JSON.stringify(error).includes(bobs.faxId), false);
        return true;
    });
    /* Bob himself, same key, another destination. */
    await rejects(FaxRepository.sendFax(sendBody({ idempotency_key: KEY, from: BOB_FAX, to: "+14155550123" }), BOB), 422, /different fax/);
    assert.equal(carrierCalls.length, 1);
});

test("a key is forgotten after a day even if the database has not dropped it yet", async () => {
    const old: any = await FaxRepository.sendFax(sendBody({ idempotency_key: KEY }), ALICE);
    await FaxSendClaimModel.updateOne({ _id: sendClaimId(ACME, KEY) }, { $set: { claimedAt: new Date(Date.now() - 25 * 3600 * 1000) } });

    const fresh: any = await FaxRepository.sendFax(sendBody({ idempotency_key: KEY }), ALICE);
    assert.equal(carrierCalls.length, 2);
    assert.equal("duplicate" in fresh, false);
    assert.notEqual(fresh.faxId, old.faxId);
    assert.equal((await claimOf()).faxId, fresh.faxId);
});

test("a duplicate is still recognised when our own record of the fax was never written", async () => {
    await leaveClaim(40, "fax-unrecorded");
    const again: any = await FaxRepository.sendFax(sendBody({ idempotency_key: KEY }), ALICE);
    assert.equal(carrierCalls.length, 0);
    assert.deepEqual(again, { faxId: "fax-unrecorded", faxMessageId: "12125550100_14155550199", direction: "outbound", from: ALICE_FAX, to: FAR_END, duplicate: true });
});

test("claims are dropped by the database a day after they were made", async () => {
    const indexes = await FaxSendClaimModel.collection.indexes();
    const ttl = indexes.find((index) => Object.keys(index.key).join("+") === "claimedAt");
    assert.equal(ttl?.expireAfterSeconds, 86400);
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
    assert.equal(row.settledPages, 7);
    assert.equal(row.settledCost, 0.049);
    assert.ok(row.finishedAt);
    assert.equal((await FaxThreadModel.findOne({ companyId: ACME }).lean() as any).metaData.lastMessage, "delivered");
});

test("a delivered fax the carrier counted no pages for keeps its charge", async () => {
    const { faxId }: any = await FaxRepository.sendFax(sendBody(), ALICE);
    const out = await FaxRepository.handleWebhook(event("fax.delivered", faxId), ALICE);
    assert.deepEqual(out.billing, { action: "none" });
    const row: any = await FaxMessageModel.findOne({ faxId }).lean();
    assert.deepEqual([row.usageWebhookFulfilled, row.carrierPageCount, row.settledPages, row.settledCost], [true, null, 7, 0.049]);
});

test("fewer pages delivered than charged: the difference is refunded, wallet first, once", async () => {
    const { faxId }: any = await FaxRepository.sendFax(sendBody(), ALICE);

    const first = await FaxRepository.handleWebhook(event("fax.delivered", faxId, { page_count: 1 }, { eventId: "evt-short-1" }), ALICE);
    /* 6 pages x 0.007 = 0.042: all 0.029 the wallet paid, then 0.013 of the credits. */
    assert.deepEqual(first.billing,
        { action: "refund", credits_deducted: 0.013, wallet_deducted: 0.029, reason: "fewer_pages", billed_pages: 7, carrier_pages: 1 });

    /* The carrier re-delivers the event, then sends it again under a new id. */
    const replay = await FaxRepository.handleWebhook(event("fax.delivered", faxId, { page_count: 1 }, { eventId: "evt-short-1" }), ALICE);
    assert.equal(replay.duplicate, true);
    assert.deepEqual(replay.billing, { action: "none" });
    const second = await FaxRepository.handleWebhook(event("fax.delivered", faxId, { page_count: 1 }, { eventId: "evt-short-2" }), ALICE);
    assert.deepEqual(second.billing, { action: "none" });
    /* ...and changes its mind about the count. Settled is settled. */
    const third = await FaxRepository.handleWebhook(event("fax.delivered", faxId, { page_count: 30 }, { eventId: "evt-short-3" }), ALICE);
    assert.deepEqual(third.billing, { action: "none" });

    const row: any = await FaxMessageModel.findOne({ faxId }).lean();
    assert.equal(row.status, "delivered");
    assert.equal(row.pageCount, 7, "what was asked for stays what was asked for");
    assert.equal(row.settledPages, 1);
    assert.equal(row.settledCost, 0.007);
    assert.equal(row.usageWebhookFulfilled, true);
    assert.equal(row.usageRefunded, false, "part of the charge was kept");
    /* The record of what was taken is history, not a balance: it is not written down. */
    assert.deepEqual([row.usageCreditsDeducted, row.usageWalletDeducted, row.faxCost], [0.02, 0.029, 0.049]);
});

test("more pages delivered than charged: the difference is charged, once", async () => {
    const { faxId }: any = await FaxRepository.sendFax(sendBody(), ALICE);

    const first = await FaxRepository.handleWebhook(event("fax.delivered", faxId, { page_count: 10 }, { eventId: "evt-long-1" }), ALICE);
    assert.deepEqual(first.billing, { action: "charge", amount: 0.021, reason: "more_pages", billed_pages: 7, carrier_pages: 10 });

    const replay = await FaxRepository.handleWebhook(event("fax.delivered", faxId, { page_count: 10 }, { eventId: "evt-long-1" }), ALICE);
    assert.deepEqual([replay.duplicate, replay.billing], [true, { action: "none" }]);
    const second = await FaxRepository.handleWebhook(event("fax.delivered", faxId, { page_count: 10 }, { eventId: "evt-long-2" }), ALICE);
    assert.deepEqual(second.billing, { action: "none" });
    const late = await FaxRepository.handleWebhook(event("fax.failed", faxId, {}, { eventId: "evt-long-3" }), ALICE);
    assert.deepEqual(late.billing, { action: "none" }, "a late failure does not refund a fax that was charged more");

    const row: any = await FaxMessageModel.findOne({ faxId }).lean();
    assert.deepEqual([row.status, row.pageCount, row.carrierPageCount, row.settledPages, row.settledCost], ["delivered", 7, 10, 10, 0.07]);
});

test("delivery events arriving together settle a page difference once between them", async () => {
    for (let round = 0; round < 15; round += 1) {
        /* Even rounds came up short and are owed a refund; odd rounds ran long and owe more. */
        const pages = round % 2 === 0 ? 4 : 9;
        const expected = round % 2 === 0 ? "refund" : "charge";
        const { faxId }: any = await FaxRepository.sendFax(sendBody(), ALICE);
        const outcomes = await Promise.all(["a", "b", "c"].map((tag) =>
            FaxRepository.handleWebhook(event("fax.delivered", faxId, { page_count: pages }, { eventId: `${tag}-settle-${round}` }), ALICE)));
        assert.deepEqual(outcomes.map((o) => o.billing.action).sort(), ["none", "none", expected].sort(), `round ${round}`);
    }
});

test("a delivery and a failure arriving together settle once: one of them wins, whole", async () => {
    for (let round = 0; round < 15; round += 1) {
        const { faxId }: any = await FaxRepository.sendFax(sendBody(), ALICE);
        const outcomes = await Promise.all([
            FaxRepository.handleWebhook(event("fax.delivered", faxId, { page_count: 2 }, { eventId: `d-${round}` }), ALICE),
            FaxRepository.handleWebhook(event("fax.failed", faxId, {}, { eventId: `f-${round}` }), ALICE),
        ]);
        assert.equal(outcomes.filter((o) => o.billing.action !== "none").length, 1, `round ${round}`);
    }
});

test("a fax that was not charged is not settled, whatever the carrier counted", async () => {
    const free = { usage_charge_deducted: false, usage_credits_deducted: 0, usage_wallet_deducted: 0, usage_deducted_amount: 0 };
    for (const pages of [2, 20]) {
        const { faxId }: any = await FaxRepository.sendFax(sendBody(free), ALICE);
        const out = await FaxRepository.handleWebhook(event("fax.delivered", faxId, { page_count: pages }), ALICE);
        assert.deepEqual(out.billing, { action: "none" });
        const row: any = await FaxMessageModel.findOne({ faxId }).lean();
        assert.deepEqual([row.settledPages, row.settledCost, row.usageWebhookFulfilled], [null, null, false]);
    }
});

test("the portal is told what a fax settled at", async () => {
    const sent: any = await FaxRepository.sendFax(sendBody(), ALICE);
    await FaxRepository.handleWebhook(event("fax.delivered", sent.faxId, { page_count: 5 }), ALICE);
    const list: any = await FaxRepository.faxList({ filters: { faxMessageId: sent.faxMessageId } }, ALICE);
    const row = list.rows[0];
    assert.deepEqual([row.pageCount, row.carrierPageCount, row.settledPages, row.settledCost, row.faxCost], [7, 5, 5, 0.035, 0.049]);
    assert.equal("usageWebhookFulfilled" in row, false);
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
    assert.deepEqual([row.settledPages, row.settledCost], [0, 0], "nothing was paid for in the end");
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

/* --- unread ----------------------------------------------------------------- */

const THREAD = "12125550100_14155550199";
const unreadOfThread = async (faxMessageId = THREAD): Promise<any> =>
    (await FaxThreadModel.findOne({ companyId: ACME, faxMessageId }).lean() as any)?.metaData?.unread;

test("a received fax is unread, once, however often the carrier says so", async () => {
    await FaxRepository.handleWebhook(inbound("fax.receiving.started", "in-u1"), ALICE);
    assert.equal(await unreadOfThread(), 0, "a fax still arriving is not one to read yet");

    await FaxRepository.handleWebhook(inbound("fax.received", "in-u1", { page_count: 2 }, { eventId: "evt-u1" }), ALICE);
    assert.equal(await unreadOfThread(), 1);

    /* Re-delivered, then sent again under a new id, then a straggler. */
    await FaxRepository.handleWebhook(inbound("fax.received", "in-u1", { page_count: 2 }, { eventId: "evt-u1" }), ALICE);
    await FaxRepository.handleWebhook(inbound("fax.received", "in-u1", { page_count: 2 }, { eventId: "evt-u1-again" }), ALICE);
    await FaxRepository.handleWebhook(inbound("fax.receiving.started", "in-u1"), ALICE);
    assert.equal(await unreadOfThread(), 1);

    await FaxRepository.handleWebhook(inbound("fax.received", "in-u2", { page_count: 1 }), ALICE);
    assert.equal(await unreadOfThread(), 2, "a second fax is a second unread");
});

test("received events arriving together add one unread between them", async () => {
    for (let round = 0; round < 15; round += 1) {
        await Promise.all(["a", "b", "c"].map((tag) =>
            FaxRepository.handleWebhook(inbound("fax.received", `in-race-${round}`, { page_count: 1 }, { eventId: `${tag}-unread-${round}` }), ALICE)));
        assert.equal(await unreadOfThread(), round + 1, `round ${round}`);
    }
});

test("only a fax that arrived is unread: not one we sent, and not one that failed to arrive", async () => {
    const { faxId }: any = await FaxRepository.sendFax(sendBody(), ALICE);
    await FaxRepository.handleWebhook(event("fax.delivered", faxId, { page_count: 7 }), ALICE);
    await FaxRepository.handleWebhook(inbound("fax.receiving.started", "in-u3"), ALICE);
    await FaxRepository.handleWebhook(inbound("fax.failed", "in-u3", { failure_reason: "sender_call_dropped" }), ALICE);
    assert.equal(await unreadOfThread(), 0);
});

test("opening a conversation reads it; peeking, or turning to a later page, does not", async () => {
    await FaxRepository.handleWebhook(inbound("fax.received", "in-u4", { page_count: 1 }), ALICE);
    await FaxRepository.handleWebhook(inbound("fax.received", "in-u5", { page_count: 1 }), ALICE);
    const filters = { faxMessageId: THREAD };

    await FaxRepository.faxList({ filters, page: 1, peek: true }, ALICE);
    assert.equal(await unreadOfThread(), 2, "peek: true leaves the count alone");
    await FaxRepository.faxList({ filters: { ...filters, direction: "inbound" }, page: 1, peek: true }, ALICE);
    assert.equal(await unreadOfThread(), 2);
    await FaxRepository.faxList({ filters, page: 2, limit: 1 }, ALICE);
    assert.equal(await unreadOfThread(), 2, "page 2 is not opening the conversation");

    const opened: any = await FaxRepository.faxList({ filters, page: 1 }, ALICE);
    assert.equal(opened.total, 2);
    assert.equal(await unreadOfThread(), 0);

    /* peek: false is the same as not saying, and no page is page 1. */
    await FaxRepository.handleWebhook(inbound("fax.received", "in-u6", { page_count: 1 }), ALICE);
    assert.equal(await unreadOfThread(), 1);
    await FaxRepository.faxList({ filters, peek: false }, ALICE);
    assert.equal(await unreadOfThread(), 0);
});

test("only the line's owner can mark its faxes read", async () => {
    await FaxRepository.handleWebhook(inbound("fax.received", "in-u7", { page_count: 1 }), ALICE);
    await rejects(FaxRepository.faxList({ filters: { faxMessageId: THREAD } }, BOB), 403, /not assigned to you/);
    await FaxRepository.faxList({ filters: { faxMessageId: THREAD } }, MALLORY);
    assert.equal(await unreadOfThread(), 1);
});

test("the conversation list carries each thread's unread count and the line's total", async () => {
    const second = "+14155550102", third = "+14155550103";
    await FaxRepository.handleWebhook(inbound("fax.received", "in-t1", { page_count: 1 }), ALICE);
    await FaxRepository.handleWebhook(inbound("fax.received", "in-t2", { page_count: 1 }), ALICE);
    await FaxRepository.handleWebhook(inbound("fax.received", "in-t3", { page_count: 1 }, { theirs: second }), ALICE);
    await FaxRepository.sendFax(sendBody({ to: third }), ALICE);
    /* A colleague's line, in the same company, has unread faxes of its own. */
    await FaxRepository.handleWebhook(inbound("fax.received", "in-t4", { page_count: 1 }, { ours: BOB_FAX, userUuid: "bob" }), BOB);
    /* A thread written before the count existed. */
    await FaxThreadModel.collection.insertOne({
        faxMessageId: "12125550100_14155550104", companyId: ACME, from: ALICE_FAX, to: "+14155550104",
        users: ["alice"], metaData: { lastMessage: "delivered", direction: "outbound", timestamp: new Date(0) },
    });

    const list: any = await FaxRepository.toNumberList({ fromVirtualNumber: ALICE_FAX }, ALICE);
    assert.equal(list.total, 4);
    assert.equal(list.unreadTotal, 3);
    const byNumber = Object.fromEntries(list.rows.map((row: any) => [row.to, row.metaData.unread]));
    assert.deepEqual(byNumber, { [FAR_END]: 2, [second]: 1, [third]: 0, "+14155550104": 0 });
    assert.equal(list.rows.find((row: any) => row.to === FAR_END).metaData.lastMessage, "received", "the rest of metaData is still there");

    /* The total is the line's, not the page's. */
    const paged: any = await FaxRepository.toNumberList({ fromVirtualNumber: ALICE_FAX, page: 2, limit: 1 }, ALICE);
    assert.equal(paged.rows.length, 1);
    assert.equal(paged.unreadTotal, 3);

    await FaxRepository.faxList({ filters: { faxMessageId: THREAD } }, ALICE);
    assert.equal(((await FaxRepository.toNumberList({ fromVirtualNumber: ALICE_FAX }, ALICE)) as any).unreadTotal, 1);
    assert.equal(((await FaxRepository.toNumberList({ fromVirtualNumber: BOB_FAX }, BOB)) as any).unreadTotal, 1);
});

test("a line with no conversations has nothing unread", async () => {
    const list: any = await FaxRepository.toNumberList({ fromVirtualNumber: ALICE_FAX }, ALICE);
    assert.deepEqual([list.total, list.unreadTotal, list.rows], [0, 0, []]);
});

/* --- filtering a conversation ----------------------------------------------- */

test("a conversation can be filtered by direction and status, and is paged as filtered", async () => {
    const delivered: any = await FaxRepository.sendFax(sendBody(), ALICE);
    await FaxRepository.handleWebhook(event("fax.delivered", delivered.faxId, { page_count: 7 }), ALICE);
    const failed: any = await FaxRepository.sendFax(sendBody(), ALICE);
    await FaxRepository.handleWebhook(event("fax.failed", failed.faxId), ALICE);
    const queued: any = await FaxRepository.sendFax(sendBody(), ALICE);
    const sending: any = await FaxRepository.sendFax(sendBody(), ALICE);
    await FaxRepository.handleWebhook(event("fax.sending.started", sending.faxId), ALICE);
    await FaxRepository.handleWebhook(inbound("fax.received", "in-f1", { page_count: 1 }), ALICE);
    await FaxRepository.handleWebhook(inbound("fax.receiving.started", "in-f2"), ALICE);

    const ids = async (filters: Record<string, any>, extra: Record<string, any> = {}) => {
        const list: any = await FaxRepository.faxList({ filters: { faxMessageId: THREAD, ...filters }, peek: true, ...extra }, ALICE);
        assert.equal(list.total, list.rows.length, "one page holds them all here");
        return list.rows.map((row: any) => row.faxId).sort();
    };
    assert.equal((await ids({})).length, 6);
    assert.deepEqual(await ids({ direction: "outbound" }), [delivered.faxId, failed.faxId, queued.faxId, sending.faxId].sort());
    assert.deepEqual(await ids({ direction: "inbound" }), ["in-f1", "in-f2"]);
    assert.deepEqual(await ids({ status: "failed" }), [failed.faxId]);
    assert.deepEqual(await ids({ status: "delivered" }), [delivered.faxId]);
    assert.deepEqual(await ids({ status: "received" }), ["in-f1"]);
    assert.deepEqual(await ids({ status: "pending" }), ["in-f2", queued.faxId, sending.faxId].sort());
    assert.deepEqual(await ids({ direction: "outbound", status: "pending" }), [queued.faxId, sending.faxId].sort());
    assert.deepEqual(await ids({ direction: "inbound", status: "delivered" }), []);

    const paged: any = await FaxRepository.faxList(
        { filters: { faxMessageId: THREAD, direction: "outbound" }, page: 2, limit: 3, peek: true }, ALICE);
    assert.deepEqual([paged.total, paged.totalPages, paged.currentPage, paged.rows.length], [4, 2, 2, 1]);
    assert.equal(paged.rows[0].direction, "outbound");
});

test("a filter value that is not one of the choices is refused", async () => {
    const sent: any = await FaxRepository.sendFax(sendBody(), ALICE);
    const list = (filters: Record<string, any>) => FaxRepository.faxList({ filters: { faxMessageId: sent.faxMessageId, ...filters } }, ALICE);
    await rejects(list({ direction: "sideways" }), 422, /Direction must be outbound or inbound/);
    await rejects(list({ status: "queued" }), 422, /Status must be delivered, received, failed or pending/);
    await rejects(list({ status: { $ne: "failed" } }), 422, /Status must be/);
    await rejects(list({ direction: null }), 422, /Direction must be/);
    /* ...even for a conversation that is not the caller's to see: the shape of the question is checked first. */
    await rejects(FaxRepository.faxList({ filters: { faxMessageId: sent.faxMessageId, status: "nope" } }, MALLORY), 422, /Status must be/);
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
