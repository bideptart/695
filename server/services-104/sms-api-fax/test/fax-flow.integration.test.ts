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
import { FaxController } from "@/controllers/FaxController";
import { FaxRepository } from "@/repositories/FaxRepository";
import { FaxAllowanceModel } from "@/models/FaxAllowanceModel";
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
    await FaxAllowanceModel.init();
});
after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});
beforeEach(async () => {
    await FaxMessageModel.deleteMany({});
    await FaxThreadModel.deleteMany({});
    await FaxSendClaimModel.deleteMany({});
    await FaxAllowanceModel.deleteMany({});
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
    for (const hidden of ["usageChargeDeducted", "usageWebhookFulfilled", "usageCreditsDeducted", "usageWalletDeducted", "eventIds", "unreadCounted",
        "allowancePages", "allowancePeriod", "allowanceReturned", "settledChargedPages"]) {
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

/* --- the page allowance ----------------------------------------------------- */

/* This month, worked out once: the tests name it in every call, so that a run
   that crosses midnight on the last day of a month still adds up. */
const PERIOD = new Date().toISOString().slice(0, 7);
const RATE = 0.007;
const countId = (line = ALICE_FAX, period = PERIOD, company = ACME) => `${company}:${line.slice(1)}:${period}`;
/* The count as the database has it; null when there is none. */
const countOf = async (line = ALICE_FAX, period = PERIOD, company = ACME): Promise<number | null> =>
    ((await FaxAllowanceModel.findById(countId(line, period, company)).lean()) as any)?.used ?? null;
const claim = (pages: number, included: number, extra: Record<string, any> = {}, user = ALICE): Promise<any> =>
    FaxRepository.claimAllowance({ line: ALICE_FAX, pages, included, period: PERIOD, ...extra }, user);
const release = (pages: number, extra: Record<string, any> = {}, user = ALICE): Promise<any> =>
    FaxRepository.releaseAllowance({ line: ALICE_FAX, pages, period: PERIOD, ...extra }, user);

test("a claim takes pages from the line's allowance while there are any, and says what is left", async () => {
    assert.deepEqual(await claim(3, 10), { free: 3, charged: 0, used: 3, remaining: 7, period: PERIOD });
    assert.equal(await countOf(), 3);
    /* The claim that crosses the line is split. */
    assert.deepEqual(await claim(9, 10), { free: 7, charged: 2, used: 10, remaining: 0, period: PERIOD });
    assert.deepEqual(await claim(1, 10), { free: 0, charged: 1, used: 10, remaining: 0, period: PERIOD });
    assert.equal(await countOf(), 10);

    const row: any = await FaxAllowanceModel.findById(countId()).lean();
    assert.deepEqual([row.companyId, row.line, row.period, row.used], [ACME, "12125550100", PERIOD, 10]);
    assert.ok(row.updatedAt instanceof Date);
    assert.equal(await FaxAllowanceModel.countDocuments({}), 1, "one count per line per month");
});

test("a claim with no month is for this month, in UTC", async () => {
    const out: any = await FaxRepository.claimAllowance({ line: ALICE_FAX, pages: 2, included: 10 }, ALICE);
    assert.equal(out.period, new Date().toISOString().slice(0, 7));
    assert.equal(await countOf(ALICE_FAX, out.period), 2);
});

test("twenty claims at once against ten pages hand out ten, never more", async () => {
    for (let round = 0; round < 12; round += 1) {
        /* A line nobody has claimed from this month: the count is made by the
           first of them, and all twenty arrive to make it. */
        const line = `+1212556${String(1000 + round)}`;
        const outcomes: any[] = await Promise.all(
            Array.from({ length: 20 }, () => claim(1, 10, { line })));
        const free = outcomes.reduce((sum, o) => sum + o.free, 0);
        const charged = outcomes.reduce((sum, o) => sum + o.charged, 0);
        assert.equal(free, 10, `round ${round}: ${free} free pages were handed out`);
        assert.equal(charged, 10, `round ${round}`);
        assert.equal(await countOf(line), 10, `round ${round}`);
        /* Each free page was a different one: the ten winners saw the count at 1, 2, ... 10. */
        assert.deepEqual(outcomes.filter((o) => o.free === 1).map((o) => o.used).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], `round ${round}`);
        for (const o of outcomes) assert.ok(o.used <= 10 && o.remaining === 10 - o.used, `round ${round}`);
    }
});

test("claims of several pages at once share the allowance exactly, the last free one split", async () => {
    for (let round = 0; round < 12; round += 1) {
        const line = `+1212557${String(1000 + round)}`;
        const sizes = Array.from({ length: 20 }, (_, i) => 1 + ((i * 7 + round) % 5));
        const outcomes: any[] = await Promise.all(sizes.map((pages) => claim(pages, 10, { line })));
        outcomes.forEach((o, i) => assert.equal(o.free + o.charged, sizes[i], `round ${round}`));
        assert.equal(outcomes.reduce((sum, o) => sum + o.free, 0), 10, `round ${round}`);
        assert.equal(await countOf(line), 10, `round ${round}`);
    }
});

test("the count has no index to wait for: its id is the company, the line and the month", async () => {
    await claim(1, 10);
    assert.deepEqual((await FaxAllowanceModel.collection.indexes()).map((index) => Object.keys(index.key).join("+")), ["_id"]);
});

test("with no allowance every page is charged and nothing is counted", async () => {
    for (const included of [0, undefined, null]) {
        const out: any = await FaxRepository.claimAllowance({ line: ALICE_FAX, pages: 5, included, period: PERIOD }, ALICE);
        assert.deepEqual(out, { free: 0, charged: 5, used: 0, remaining: 0, period: PERIOD }, String(included));
    }
    assert.equal(await FaxAllowanceModel.countDocuments({}), 0, "no count was made");

    /* A count from when the line did have an allowance is reported and left alone. */
    await claim(4, 10);
    assert.deepEqual(await claim(5, 0), { free: 0, charged: 5, used: 4, remaining: 0, period: PERIOD });
    assert.equal(await countOf(), 4);
});

test("a line already over its allowance gets nothing free, and its count is not lowered", async () => {
    await claim(14, 20);
    /* The allowance is 10 now. */
    assert.deepEqual(await claim(3, 10), { free: 0, charged: 3, used: 14, remaining: 0, period: PERIOD });
    assert.equal(await countOf(), 14);
});

test("the allowance is per line, per month and per company - it is not pooled", async () => {
    await claim(10, 10);
    /* A colleague's line, last month on the same line, and another company
       that names the same number each have their own. */
    assert.deepEqual(await claim(4, 10, { line: BOB_FAX }, BOB), { free: 4, charged: 0, used: 4, remaining: 6, period: PERIOD });
    assert.deepEqual(await claim(4, 10, { period: "2026-01" }), { free: 4, charged: 0, used: 4, remaining: 6, period: "2026-01" });
    assert.deepEqual(await claim(4, 10, {}, MALLORY), { free: 4, charged: 0, used: 4, remaining: 6, period: PERIOD });

    assert.equal(await countOf(), 10);
    assert.equal(await countOf(BOB_FAX), 4);
    assert.equal(await countOf(ALICE_FAX, "2026-01"), 4);
    assert.equal(await countOf(ALICE_FAX, PERIOD, OTHER_CO), 4);
    /* The line is the same line however its number is written. */
    assert.deepEqual(await claim(1, 10, { line: "12125550100" }), { free: 0, charged: 1, used: 10, remaining: 0, period: PERIOD });
    assert.deepEqual(await claim(1, 10, { line: 12125550100 }), { free: 0, charged: 1, used: 10, remaining: 0, period: PERIOD });
    assert.equal(await FaxAllowanceModel.countDocuments({}), 4);
});

test("a give-back returns pages to the month it names, never below zero", async () => {
    await claim(5, 10);
    assert.deepEqual(await release(2), { used: 3, period: PERIOD });
    assert.equal(await countOf(), 3);
    assert.deepEqual(await claim(8, 10), { free: 7, charged: 1, used: 10, remaining: 0, period: PERIOD }, "the pages given back can be claimed again");

    assert.deepEqual(await release(1000), { used: 0, period: PERIOD });
    assert.equal(await countOf(), 0);
    assert.deepEqual(await release(1), { used: 0, period: PERIOD });
    assert.equal(await countOf(), 0);
});

test("a give-back to a line that has no count makes none", async () => {
    assert.deepEqual(await release(3, { line: BOB_FAX }), { used: 0, period: PERIOD });
    assert.deepEqual(await release(3, { period: "2026-01" }), { used: 0, period: "2026-01" });
    assert.equal(await FaxAllowanceModel.countDocuments({}), 0);
});

test("give-backs arriving together are each applied once, and stop at zero", async () => {
    for (let round = 0; round < 10; round += 1) {
        const line = `+1212558${String(1000 + round)}`;
        await claim(30, 30, { line });
        await Promise.all(Array.from({ length: 20 }, () => release(1, { line })));
        assert.equal(await countOf(line), 10, `round ${round}: twenty single pages back from thirty`);
        await Promise.all(Array.from({ length: 20 }, () => release(1, { line })));
        assert.equal(await countOf(line), 0, `round ${round}: twenty more, and only ten were there`);
    }
});

test("claims and give-backs arriving together leave a count that is neither negative nor over", async () => {
    for (let round = 0; round < 10; round += 1) {
        const line = `+1212559${String(1000 + round)}`;
        await claim(5, 10, { line });
        const outcomes: any[] = await Promise.all(Array.from({ length: 24 }, (_, i) =>
            (i % 3 === 0 ? release(2, { line }) : claim(2, 10, { line }))));
        const used = await countOf(line);
        assert.ok(used !== null && used >= 0 && used <= 10, `round ${round}: ${used}`);
        for (const o of outcomes) assert.ok(o.used >= 0 && o.used <= 10, `round ${round}`);
    }
});

test("a claim or a give-back that is not well formed is refused and nothing is counted", async () => {
    await rejects(claim(0, 10), 422, /^Pages must be a whole number from 1 to 1000$/);
    await rejects(claim(1001, 10), 422, /^Pages must be a whole number from 1 to 1000$/);
    await rejects(claim(1.5, 10), 422, /^Pages must be/);
    await rejects(claim(1, -1), 422, /^Included pages must be a whole number, 0 or more$/);
    await rejects(claim(1, 10, { period: "2026-13" }), 422, /^Period must be a month, as YYYY-MM$/);
    await rejects(claim(1, 10, { line: "nine" }), 422, /^Line must be a fax number$/);
    await rejects(claim(1, 10, { line: { $ne: "" } }), 422, /^Line must be a fax number$/);
    await rejects(release(0), 422, /^Pages must be/);
    await rejects(FaxRepository.releaseAllowance({ line: ALICE_FAX, pages: 1 }, ALICE), 422, /^Period must be a month, as YYYY-MM$/);
    await rejects(release(1, { period: { $gt: "" } }), 422, /^Period must be/);
    assert.equal(await FaxAllowanceModel.countDocuments({}), 0);
});

test("claims and give-backs are the company's own, and wait on neither the numbers table nor a person", async () => {
    /* default-api has checked whose line it is before it claims; a give-back
       may come when the line is somebody else's, or with nobody at all. */
    lookupDown = true;
    assert.equal((await claim(6, 10)).free, 6);
    assert.deepEqual(await release(2, {}, BOB), { used: 4, period: PERIOD }, "a colleague in the same company");
    /* Another company naming the same line reaches only its own count. */
    assert.deepEqual(await release(4, {}, MALLORY), { used: 0, period: PERIOD });
    assert.equal(await countOf(), 4);
});

/* What default-api does to send a fax: claim the pages, charge for the ones
   the allowance did not cover, and send saying which were which. */
const viaAllowance = async (included: number, overrides: Record<string, any> = {}, user = ALICE): Promise<any> => {
    const pageCount = overrides.pageCount ?? 7;
    const claimed: any = await FaxRepository.claimAllowance(
        { line: overrides.from ?? ALICE_FAX, pages: pageCount, included, period: overrides.allowance_period ?? PERIOD }, user);
    const cost = Math.round(claimed.charged * RATE * 10000) / 10000;
    const sent: any = await FaxRepository.sendFax(sendBody({
        pageCount, fax_rate: RATE, fax_cost: cost,
        usage_charge_deducted: claimed.charged > 0, usage_deducted_amount: cost, usage_credits_deducted: 0, usage_wallet_deducted: cost,
        allowance_pages: claimed.free, allowance_period: claimed.period, ...overrides,
    }), user);
    return { faxId: sent.faxId, sent, ...claimed };
};
const faxRow = async (faxId: string): Promise<any> => FaxMessageModel.findOne({ faxId }).lean();
const settledAt = async (faxId: string) => {
    const row = await faxRow(faxId);
    return [row.settledPages, row.settledCost, row.settledChargedPages, row.allowanceReturned, row.usageWebhookFulfilled];
};

test("a send keeps how many of its pages came out of the allowance, and the month", async () => {
    await FaxRepository.sendFax(sendBody({ allowance_pages: 3, allowance_period: "2026-09" }), ALICE);
    await FaxRepository.sendFax(sendBody(), ALICE);
    await FaxRepository.sendFax(sendBody({ allowance_pages: 2 }), ALICE);
    await FaxRepository.sendFax(sendBody({ allowance_pages: 0, allowance_period: "2026-09" }), ALICE);
    const rows: any[] = await FaxMessageModel.find({}).sort({ createdAt: 1, _id: 1 }).lean();
    assert.deepEqual(rows.map((row) => [row.allowancePages, row.allowancePeriod]),
        [[3, "2026-09"], [0, null], [2, new Date().toISOString().slice(0, 7)], [0, "2026-09"]]);
    assert.equal(await FaxAllowanceModel.countDocuments({}), 0, "a send claims nothing itself: default-api did, before it called");
});

test("a send that says more of its pages were free than it has pages is refused before the carrier", async () => {
    const key = "allowance-refusal-key-1";
    for (const bad of [{ allowance_pages: 8 }, { allowance_pages: -1 }, { allowance_pages: 2.5 }, { allowance_pages: "some" }]) {
        await rejects(FaxRepository.sendFax(sendBody({ idempotency_key: key, ...bad }), ALICE), 422, /^Allowance pages must be a whole number from 0 to the page count$/);
    }
    await rejects(FaxRepository.sendFax(sendBody({ idempotency_key: key, allowance_pages: 2, allowance_period: "last month" }), ALICE),
        422, /^Allowance period must be a month, as YYYY-MM$/);
    assert.equal(carrierCalls.length, 0);
    assert.equal(await FaxMessageModel.countDocuments({}), 0);
    assert.equal(await FaxSendClaimModel.countDocuments({}), 0);
});

test("a fax wholly inside the allowance is sent and recorded though nothing was charged, and is settled", async () => {
    const free = await viaAllowance(10);
    assert.deepEqual([free.free, free.charged], [7, 0]);
    assert.equal(carrierCalls.length, 1);
    const row = await faxRow(free.faxId);
    assert.deepEqual([row.usageChargeDeducted, row.faxCost, row.usageCreditsDeducted, row.usageWalletDeducted, row.allowancePages, row.allowancePeriod],
        [false, 0, 0, 0, 7, PERIOD]);

    const out = await FaxRepository.handleWebhook(event("fax.delivered", free.faxId, { page_count: 7 }), ALICE);
    assert.deepEqual(out.billing, { action: "none" });
    /* Seven pages went and cost nothing: both are true, and both are said. */
    assert.deepEqual(await settledAt(free.faxId), [7, 0, 0, 0, true]);
    assert.equal(await countOf(), 7, "the pages stay used");
});

test("a failed fax gives its allowance pages back with its money, once", async () => {
    await viaAllowance(10);                              /* 7 of the 10, standing */
    const fax = await viaAllowance(10);                  /* the last 3, and 4 paid for */
    assert.deepEqual([fax.free, fax.charged, await countOf()], [3, 4, 10]);

    const first = await FaxRepository.handleWebhook(event("fax.failed", fax.faxId, { failure_reason: "user_busy" }, { eventId: "evt-al-1" }), ALICE);
    assert.deepEqual(first.billing, { action: "refund", credits_deducted: 0, wallet_deducted: 0.028 }, "the billing answer is about money only");
    assert.equal(await countOf(), 7);
    assert.deepEqual(await settledAt(fax.faxId), [0, 0, 0, 3, true]);

    /* The carrier re-delivers the event, then sends it again under a new id,
       then says the opposite. The other fax's 7 pages are there to be taken
       if any of these gave pages back a second time. */
    const replay = await FaxRepository.handleWebhook(event("fax.failed", fax.faxId, {}, { eventId: "evt-al-1" }), ALICE);
    assert.equal(replay.duplicate, true);
    const second = await FaxRepository.handleWebhook(event("fax.failed", fax.faxId, {}, { eventId: "evt-al-2" }), ALICE);
    const third = await FaxRepository.handleWebhook(event("fax.delivered", fax.faxId, { page_count: 1 }, { eventId: "evt-al-3" }), ALICE);
    assert.deepEqual([replay.billing, second.billing, third.billing], [{ action: "none" }, { action: "none" }, { action: "none" }]);
    assert.equal(await countOf(), 7);
    assert.deepEqual(await settledAt(fax.faxId), [0, 0, 0, 3, true]);
});

test("a failed fax that was wholly inside the allowance gives its pages back, and no money moves", async () => {
    await viaAllowance(20);
    const fax = await viaAllowance(20, { pageCount: 5 });
    assert.equal(await countOf(), 12);
    const out = await FaxRepository.handleWebhook(event("fax.failed", fax.faxId, {}, { eventId: "evt-free-1" }), ALICE);
    assert.deepEqual(out.billing, { action: "none" });
    assert.equal(await countOf(), 7);
    assert.deepEqual(await settledAt(fax.faxId), [0, 0, 0, 5, true]);

    const again = await FaxRepository.handleWebhook(event("fax.failed", fax.faxId, {}, { eventId: "evt-free-2" }), ALICE);
    assert.deepEqual(again.billing, { action: "none" });
    assert.equal(await countOf(), 7, "once");
});

test("fewer pages delivered: the charged pages are refunded first and the allowance keeps its pages", async () => {
    await claim(7, 10);
    const fax = await viaAllowance(10);                  /* 3 free, 4 paid for */
    const out = await FaxRepository.handleWebhook(event("fax.delivered", fax.faxId, { page_count: 5 }), ALICE);
    assert.deepEqual(out.billing,
        { action: "refund", credits_deducted: 0, wallet_deducted: 0.014, reason: "fewer_pages", billed_pages: 7, carrier_pages: 5 });
    assert.equal(await countOf(), 10, "no allowance page goes back while a charged page is left");
    assert.deepEqual(await settledAt(fax.faxId), [5, 0.014, 2, 0, true]);
});

test("fewer pages delivered: once the charged pages are gone the rest go back to the allowance, once", async () => {
    await claim(7, 10);
    const fax = await viaAllowance(10);                  /* 3 free, 4 paid for */
    const out = await FaxRepository.handleWebhook(event("fax.delivered", fax.faxId, { page_count: 1 }, { eventId: "evt-few-1" }), ALICE);
    assert.deepEqual(out.billing,
        { action: "refund", credits_deducted: 0, wallet_deducted: 0.028, reason: "fewer_pages", billed_pages: 7, carrier_pages: 1 });
    assert.equal(await countOf(), 8, "6 pages did not go: the 4 charged ones, and 2 of the 3 free ones");
    assert.deepEqual(await settledAt(fax.faxId), [1, 0, 0, 2, true]);

    const again = await FaxRepository.handleWebhook(event("fax.delivered", fax.faxId, { page_count: 1 }, { eventId: "evt-few-2" }), ALICE);
    assert.deepEqual(again.billing, { action: "none" });
    assert.equal(await countOf(), 8);

    /* Nothing was charged for this one, so every page that did not go is a free one. */
    const free = await viaAllowance(100);
    assert.deepEqual([free.free, await countOf()], [7, 15]);
    const short = await FaxRepository.handleWebhook(event("fax.delivered", free.faxId, { page_count: 4 }), ALICE);
    assert.deepEqual(short.billing, { action: "none" });
    assert.equal(await countOf(), 12);
    assert.deepEqual(await settledAt(free.faxId), [4, 0, 0, 3, true]);
});

test("more pages delivered: the extra ones are charged, and are not put on the allowance", async () => {
    /* The line has 93 free pages left; nobody claimed them for these. */
    const free = await viaAllowance(100);
    const out = await FaxRepository.handleWebhook(event("fax.delivered", free.faxId, { page_count: 9 }), ALICE);
    assert.deepEqual(out.billing, { action: "charge", amount: 0.014, reason: "more_pages", billed_pages: 7, carrier_pages: 9 });
    assert.equal(await countOf(), 7);
    assert.deepEqual(await settledAt(free.faxId), [9, 0.014, 2, 0, true]);

    await FaxAllowanceModel.deleteMany({});
    await claim(7, 10);
    const partly = await viaAllowance(10);               /* 3 free, 4 paid for */
    const more = await FaxRepository.handleWebhook(event("fax.delivered", partly.faxId, { page_count: 10 }), ALICE);
    assert.deepEqual(more.billing, { action: "charge", amount: 0.021, reason: "more_pages", billed_pages: 7, carrier_pages: 10 });
    assert.equal(await countOf(), 10);
    assert.deepEqual(await settledAt(partly.faxId), [10, 0.049, 7, 0, true]);
});

test("final events arriving together give a fax's pages back once between them", async () => {
    for (let round = 0; round < 15; round += 1) {
        await FaxAllowanceModel.deleteMany({});
        await claim(5, 100);                             /* another fax's pages, there to be taken by a second give-back */
        const fax = await viaAllowance(100);
        assert.equal(await countOf(), 12);
        const outcomes = await Promise.all(["a", "b", "c"].map((tag) =>
            FaxRepository.handleWebhook(event("fax.failed", fax.faxId, {}, { eventId: `${tag}-allow-${round}` }), ALICE)));
        assert.deepEqual(outcomes.map((o) => o.billing.action), ["none", "none", "none"], `round ${round}`);
        assert.equal(await countOf(), 5, `round ${round}`);
        assert.equal((await faxRow(fax.faxId)).allowanceReturned, 7, `round ${round}`);
    }
});

test("a delivery and a failure arriving together give pages back as one of them, never as both", async () => {
    for (let round = 0; round < 20; round += 1) {
        await FaxAllowanceModel.deleteMany({});
        await claim(8, 100);
        const fax = await viaAllowance(100);             /* 7 free pages; 15 in all */
        await Promise.all([
            FaxRepository.handleWebhook(event("fax.delivered", fax.faxId, { page_count: 4 }, { eventId: `d-allow-${round}` }), ALICE),
            FaxRepository.handleWebhook(event("fax.failed", fax.faxId, {}, { eventId: `f-allow-${round}` }), ALICE),
        ]);
        const used = (await countOf()) as number;
        /* Delivered short gives 3 back (12 left); failed gives all 7 (8 left). Both would leave 5. */
        assert.ok(used === 12 || used === 8, `round ${round}: ${used}`);
        /* ...and the fax says how many went back. (Which of the two events
           the fax's STATUS ends up showing is a separate race, and not this
           test's: the settlement is whole whichever it is.) */
        assert.equal((await faxRow(fax.faxId)).allowanceReturned, 15 - used, `round ${round}`);
    }
});

test("pages go back to the fax's own line and the month they were claimed in", async () => {
    await claim(9, 100);                                 /* this month, same line */
    await claim(6, 100, { line: BOB_FAX, period: "2026-08" }, BOB);
    await claim(4, 100, { period: "2026-08" });
    const fax = await viaAllowance(100, { allowance_period: "2026-08" });
    assert.equal(await countOf(ALICE_FAX, "2026-08"), 11);

    await FaxRepository.handleWebhook(event("fax.failed", fax.faxId), ALICE);
    assert.equal(await countOf(ALICE_FAX, "2026-08"), 4);
    assert.equal(await countOf(), 9, "this month's count is not the one the pages came from");
    assert.equal(await countOf(BOB_FAX, "2026-08"), 6);
});

test("an event that is not the fax's own account's gives nothing back", async () => {
    const fax = await viaAllowance(100);
    const stray = await FaxRepository.handleWebhook(event("fax.failed", fax.faxId, {}, { ours: MALLORY_FAX, userUuid: "mallory" }), MALLORY);
    assert.equal(stray.ignored, "fax belongs to another account");
    assert.equal(await countOf(), 7);
    assert.equal((await faxRow(fax.faxId)).usageWebhookFulfilled, false);
});

test("if the pages cannot be given back the settlement still answers, and they are not given back later by a replay", async () => {
    await claim(7, 10);
    const fax = await viaAllowance(10);                  /* 3 free, 4 paid for */
    const real = FaxAllowanceModel.collection.findOneAndUpdate;
    (FaxAllowanceModel.collection as any).findOneAndUpdate = async () => { throw new Error("mongo blinked"); };
    let out: any;
    try {
        out = await FaxRepository.handleWebhook(event("fax.failed", fax.faxId, {}, { eventId: "evt-blink-1" }), ALICE);
    } finally {
        (FaxAllowanceModel.collection as any).findOneAndUpdate = real;
    }
    assert.deepEqual(out.billing, { action: "refund", credits_deducted: 0, wallet_deducted: 0.028 }, "the money is not held up by the pages");
    assert.deepEqual(await settledAt(fax.faxId), [0, 0, 0, 0, true], "and the record says no page went back");
    await FaxRepository.handleWebhook(event("fax.failed", fax.faxId, {}, { eventId: "evt-blink-2" }), ALICE);
    assert.equal(await countOf(), 10);
});

test("if the count cannot be reached a claim or a give-back is refused as temporary, not answered with a guess", async () => {
    const real = FaxAllowanceModel.collection.findOneAndUpdate;
    (FaxAllowanceModel.collection as any).findOneAndUpdate = async () => { throw new Error("mongo blinked"); };
    try {
        await rejects(claim(2, 10), 503, /try again/);
        /* A give-back says the same: whether to ask again is default-api's to decide. */
        await rejects(release(2), 503, /try again/);
    } finally {
        (FaxAllowanceModel.collection as any).findOneAndUpdate = real;
    }
});

/* --- what a line used in a month ---------------------------------------------- */

const usageOf = (lines: any[], extra: Record<string, any> = {}, user = ALICE): Promise<any> =>
    FaxRepository.usage({ lines, period: PERIOD, ...extra }, user);
const ZERO = { used: 0, faxes: 0, pages: 0, charged_pages: 0, cost: 0 };

test("usage adds up a line's month: pages used of the allowance, faxes, pages, and what was paid for", async () => {
    const all = await viaAllowance(10);                                   /* 7 pages, all free */
    const part = await viaAllowance(10);                                  /* 7 pages: 3 free, 4 paid for = 0.028 */
    const paid = await viaAllowance(10, { pageCount: 2 });                /* 2 pages, both paid for = 0.014 */
    const lost = await viaAllowance(10, { pageCount: 4 });                /* 4 pages paid for, and it fails */
    await FaxRepository.handleWebhook(event("fax.delivered", all.faxId, { page_count: 7 }), ALICE);
    await FaxRepository.handleWebhook(event("fax.delivered", paid.faxId, { page_count: 1 }), ALICE);      /* 1 page went: 0.007 */
    await FaxRepository.handleWebhook(event("fax.failed", lost.faxId), ALICE);
    await FaxRepository.handleWebhook(inbound("fax.received", "in-usage-1", { page_count: 30 }), ALICE);  /* received: free, not counted */
    assert.equal(part.charged, 4);

    const out = await usageOf([ALICE_FAX]);
    assert.deepEqual(out, {
        period: PERIOD,
        /* all (7 pages, 0 paid), part (still on its way: 7 pages, 4 paid, 0.028), paid (1 page, 0.007) */
        lines: [{ line: ALICE_FAX, used: 10, faxes: 3, pages: 15, charged_pages: 5, cost: 0.035 }],
    });
});

test("usage answers for every line asked about, in the order and spelling asked, with zeros for a quiet one", async () => {
    await viaAllowance(10);
    await viaAllowance(5, { from: BOB_FAX, pageCount: 9 }, BOB);          /* 5 free, 4 paid for = 0.028 */
    const out = await usageOf([BOB_FAX, "+12125550177", "12125550100", 12125550100]);
    assert.deepEqual(out.lines, [
        { line: BOB_FAX, used: 5, faxes: 1, pages: 9, charged_pages: 4, cost: 0.028 },
        { line: "+12125550177", ...ZERO },
        { line: "12125550100", used: 7, faxes: 1, pages: 7, charged_pages: 0, cost: 0 },
        { line: 12125550100, used: 7, faxes: 1, pages: 7, charged_pages: 0, cost: 0 },
    ]);
    assert.deepEqual(await usageOf([]), { period: PERIOD, lines: [] });
});

test("usage is one question to the database however many lines are asked about", async () => {
    await viaAllowance(10);
    await viaAllowance(5, { from: BOB_FAX }, BOB);
    const commands: string[] = [];
    mongoose.set("debug", (collection: string, method: string) => { commands.push(`${collection}.${method}`); });
    try {
        const out = await usageOf([ALICE_FAX, BOB_FAX, "+12125550177", "+12125550178", "+12125550179"]);
        assert.equal(out.lines.length, 5);
    } finally {
        mongoose.set("debug", false);
    }
    assert.deepEqual(commands, ["fax_messages.aggregate"]);
});

test("usage is of the caller's company only, whoever in it asks", async () => {
    await viaAllowance(10);
    /* default-api decides which lines a person may ask about; somebody who
       looks after the account asks about a colleague's. */
    assert.deepEqual((await usageOf([ALICE_FAX], {}, BOB)).lines, [{ line: ALICE_FAX, used: 7, faxes: 1, pages: 7, charged_pages: 0, cost: 0 }]);
    lookupDown = true;
    assert.equal((await usageOf([ALICE_FAX])).lines[0].used, 7, "and it does not wait on the numbers table");
    /* Another company that names the same line is told about its own - nothing. */
    assert.deepEqual((await usageOf([ALICE_FAX, MALLORY_FAX], {}, MALLORY)).lines, [{ line: ALICE_FAX, ...ZERO }, { line: MALLORY_FAX, ...ZERO }]);
});

test("usage is of one month: a fax belongs to the month its pages were claimed in", async () => {
    const { start } = { start: new Date(`${PERIOD}-01T00:00:00Z`) };
    const before = new Date(start.getTime() - 1);
    const last = before.toISOString().slice(0, 7);
    const backdate = (faxId: string, at: Date) => FaxMessageModel.collection.updateOne({ faxId }, { $set: { createdAt: at } });

    /* Sent last month, with last month's pages. */
    const old = await viaAllowance(10, { allowance_period: last });
    await backdate(old.faxId, new Date(start.getTime() - 5 * 24 * 3600 * 1000));
    /* Claimed in the last second of last month, recorded in the first of this one. */
    const turn = await viaAllowance(10, { allowance_period: last, pageCount: 2 });
    await backdate(turn.faxId, new Date(start.getTime() + 500));
    /* A fax from before allowances, which names no month, is counted by when it was sent. */
    const plain: any = await FaxRepository.sendFax(sendBody({ pageCount: 3 }), ALICE);
    await backdate(plain.faxId, before);
    const now: any = await FaxRepository.sendFax(sendBody({ pageCount: 4 }), ALICE);
    assert.ok(now.faxId);

    assert.deepEqual((await usageOf([ALICE_FAX], { period: last })).lines,
        [{ line: ALICE_FAX, used: 9, faxes: 3, pages: 12, charged_pages: 3, cost: 0.049 }]);
    assert.deepEqual((await usageOf([ALICE_FAX])).lines,
        [{ line: ALICE_FAX, used: 0, faxes: 1, pages: 4, charged_pages: 4, cost: 0.049 }]);
    /* No month named: this one. */
    assert.deepEqual(await FaxRepository.usage({ lines: [ALICE_FAX] }, ALICE), await usageOf([ALICE_FAX], { period: new Date().toISOString().slice(0, 7) }));
});

test("usage counts a fax by what it settled at, and one settled before allowances as wholly paid for", async () => {
    const fax = await viaAllowance(3);                                     /* 3 free, 4 paid for = 0.028 */
    assert.deepEqual((await usageOf([ALICE_FAX])).lines[0], { line: ALICE_FAX, used: 3, faxes: 1, pages: 7, charged_pages: 4, cost: 0.028 });
    await FaxRepository.handleWebhook(event("fax.delivered", fax.faxId, { page_count: 1 }), ALICE);
    /* 6 pages did not go: the 4 paid ones are refunded and 2 free ones given back. */
    assert.deepEqual((await usageOf([ALICE_FAX])).lines[0], { line: ALICE_FAX, used: 1, faxes: 1, pages: 1, charged_pages: 0, cost: 0 });

    /* As the second round left a settled fax: no allowance fields at all. */
    await FaxMessageModel.collection.insertOne({
        faxId: "settled-in-round-2", faxMessageId: THREAD, companyId: ACME, userUuid: "alice", direction: "outbound",
        from: ALICE_FAX, to: FAR_END, localNumber: ALICE_FAX, remoteNumber: FAR_END, status: "delivered", pageCount: 7, carrierPageCount: 5,
        faxRate: 0.007, faxCost: 0.049, usageChargeDeducted: true, usageWebhookFulfilled: true, usageCreditsDeducted: 0.02, usageWalletDeducted: 0.029,
        settledPages: 5, settledCost: 0.035, eventIds: [], createdAt: new Date(), updatedAt: new Date(),
    });
    /* ...and a fax nobody was charged for and no allowance covered: it went, and it cost nothing. */
    await FaxRepository.sendFax(sendBody({ pageCount: 2, usage_charge_deducted: false, usage_credits_deducted: 0, usage_wallet_deducted: 0, usage_deducted_amount: 0 }), ALICE);
    assert.deepEqual((await usageOf([ALICE_FAX])).lines[0], { line: ALICE_FAX, used: 1, faxes: 3, pages: 8, charged_pages: 5, cost: 0.035 });
});

test("a usage question that is not well formed is refused", async () => {
    await rejects(FaxRepository.usage({}, ALICE), 422, /^Lines must be a list of up to 1000 fax numbers$/);
    await rejects(usageOf([ALICE_FAX, "nope"]), 422, /^Lines must be a list/);
    await rejects(usageOf([{ $ne: "" }]), 422, /^Lines must be a list/);
    await rejects(usageOf([ALICE_FAX], { period: "2026-13" }), 422, /^Period must be a month, as YYYY-MM$/);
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

/* --- telling the owner a fax has arrived ------------------------------------- */

test("the answer says a fax has arrived once: to the event that first received it", async () => {
    const started = await FaxRepository.handleWebhook(inbound("fax.receiving.started", "in-n1"), ALICE);
    assert.equal(started.first_received, false, "a fax still arriving has not arrived");

    const first = await FaxRepository.handleWebhook(inbound("fax.received", "in-n1", { page_count: 3 }, { eventId: "evt-n1" }), ALICE);
    assert.deepEqual(first, {
        fax: { faxId: "in-n1", faxMessageId: THREAD, status: "received", direction: "inbound", pages: 3 },
        billing: { action: "none" },
        first_received: true,
    });

    /* Re-delivered, sent again under a new id, a straggler, and a late failure. */
    const replay = await FaxRepository.handleWebhook(inbound("fax.received", "in-n1", { page_count: 3 }, { eventId: "evt-n1" }), ALICE);
    assert.deepEqual(replay, { fax: null, billing: { action: "none" }, duplicate: true, first_received: false });
    const again = await FaxRepository.handleWebhook(inbound("fax.received", "in-n1", { page_count: 3 }, { eventId: "evt-n1-again" }), ALICE);
    assert.deepEqual([again.first_received, (again.fax as any).status], [false, "received"]);
    const straggler = await FaxRepository.handleWebhook(inbound("fax.receiving.started", "in-n1"), ALICE);
    const late = await FaxRepository.handleWebhook(inbound("fax.failed", "in-n1", { failure_reason: "sender_call_dropped" }), ALICE);
    assert.deepEqual([straggler.first_received, late.first_received], [false, false]);

    const said = [started, first, replay, again, straggler, late].filter((out) => out.first_received === true);
    assert.equal(said.length, 1, "once in the fax's life");

    /* The next fax is a new one. */
    const next = await FaxRepository.handleWebhook(inbound("fax.received", "in-n2", { page_count: 1 }), ALICE);
    assert.equal(next.first_received, true);
});

test("received events arriving together say a fax has arrived once between them", async () => {
    for (let round = 0; round < 15; round += 1) {
        const outcomes = await Promise.all(["a", "b", "c"].map((tag) =>
            FaxRepository.handleWebhook(inbound("fax.received", `in-said-${round}`, { page_count: 1 }, { eventId: `${tag}-said-${round}` }), ALICE)));
        assert.deepEqual(outcomes.map((out) => out.first_received).sort(), [false, false, true], `round ${round}`);
    }
});

test("a fax we sent, and an event that is not a fax arriving, never say one has arrived", async () => {
    const { faxId }: any = await FaxRepository.sendFax(sendBody(), ALICE);
    const outs = [
        await FaxRepository.handleWebhook(event("fax.queued", faxId), ALICE),
        await FaxRepository.handleWebhook(event("fax.sending.started", faxId), ALICE),
        await FaxRepository.handleWebhook(event("fax.delivered", faxId, { page_count: 7 }), ALICE),
        await FaxRepository.handleWebhook(event("fax.failed", faxId), ALICE),
        /* The carrier has been known to call an event about our own fax "received". */
        await FaxRepository.handleWebhook(event("fax.received", faxId, { page_count: 7 }), ALICE),
        /* A fax of ours that fails; an inbound one that is only starting, and one that fails to arrive. */
        await FaxRepository.handleWebhook(event("fax.failed", ((await FaxRepository.sendFax(sendBody(), ALICE)) as any).faxId), ALICE),
        await FaxRepository.handleWebhook(inbound("fax.receiving.started", "in-n3"), ALICE),
        await FaxRepository.handleWebhook(inbound("fax.failed", "in-n3", { failure_reason: "sender_call_dropped" }), ALICE),
        /* An event that says nothing about progress, about a fax that is arriving. */
        await FaxRepository.handleWebhook(inbound("fax.email.delivered", "in-n4"), ALICE),
    ];
    assert.deepEqual(outs.map((out) => out.first_received), outs.map(() => false));
    for (const out of outs) assert.deepEqual(Object.keys(out), ["fax", "billing", "first_received"]);

    /* Events we cannot use: acknowledged, and nobody is told anything. */
    const noId = await FaxRepository.handleWebhook({ data: { id: "x", event_type: "fax.received", payload: {} }, fromNumber: ALICE_FAX }, ALICE);
    assert.deepEqual(noId, { fax: null, billing: { action: "none" }, ignored: "no fax id", first_received: false });
    await FaxRepository.handleWebhook(inbound("fax.receiving.started", "in-n5"), ALICE);
    const stray = await FaxRepository.handleWebhook(inbound("fax.received", "in-n5", { page_count: 2 }, { ours: MALLORY_FAX, userUuid: "mallory" }), MALLORY);
    assert.deepEqual(stray, { fax: null, billing: { action: "none" }, ignored: "fax belongs to another account", first_received: false });
    /* ...and it is still there to be said, once, by the event that is the fax's own. */
    assert.equal((await FaxRepository.handleWebhook(inbound("fax.received", "in-n5", { page_count: 2 }), ALICE)).first_received, true);
});

test("a fax is said to have arrived even when its thread cannot be updated, and still only once", async () => {
    const real = FaxThreadModel.updateOne;
    (FaxThreadModel as any).updateOne = () => { throw new Error("mongo blinked"); };
    let out: any;
    try {
        out = await FaxRepository.handleWebhook(inbound("fax.received", "in-n6", { page_count: 2 }, { eventId: "evt-n6" }), ALICE);
    } finally {
        (FaxThreadModel as any).updateOne = real;
    }
    assert.equal(out.first_received, true, "the fax is here, whatever became of the thread");
    assert.equal((out.fax as any).status, "received");
    assert.equal(await FaxThreadModel.countDocuments({}), 0, "the thread really was not written");
    assert.equal((await faxRow("in-n6")).unreadCounted, true);

    const again = await FaxRepository.handleWebhook(inbound("fax.received", "in-n6", { page_count: 2 }, { eventId: "evt-n6-again" }), ALICE);
    assert.equal(again.first_received, false);
});

test("the answer carries the fax's page count: the carrier's when it gave one, else the record's, else nothing", async () => {
    const { faxId }: any = await FaxRepository.sendFax(sendBody(), ALICE);
    const sending = await FaxRepository.handleWebhook(event("fax.sending.started", faxId), ALICE);
    assert.deepEqual(sending.fax, { faxId, faxMessageId: THREAD, status: "sending", direction: "outbound", pages: 7 }, "what was asked for");
    const delivered = await FaxRepository.handleWebhook(event("fax.delivered", faxId, { page_count: 5 }), ALICE);
    assert.equal((delivered.fax as any).pages, 5, "what the carrier counted");

    const arriving = await FaxRepository.handleWebhook(inbound("fax.receiving.started", "in-n7"), ALICE);
    assert.equal((arriving.fax as any).pages, null, "nobody has counted yet");
    const arrived = await FaxRepository.handleWebhook(inbound("fax.received", "in-n7", { page_count: 4 }), ALICE);
    assert.deepEqual([(arrived.fax as any).pages, arrived.first_received], [4, true]);
    /* A carrier that gave no count at all. */
    const uncounted = await FaxRepository.handleWebhook(inbound("fax.received", "in-n8"), ALICE);
    assert.deepEqual([(uncounted.fax as any).pages, uncounted.first_received], [null, true]);
});

/* --- a company's fax history -------------------------------------------------- */

const MARCH = "2026-03";
const BOB_FAR_END = "+14155550123";
const marchOf = (extra: Record<string, any> = {}, user = ALICE): Promise<any> =>
    FaxRepository.ledger({ from: "2026-03-01", to: "2026-03-31", ...extra }, user);
/* When a fax was created is the one thing a test cannot ask for, so it is moved afterwards. */
const moveTo = (faxId: string, at: string) => FaxMessageModel.collection.updateOne({ faxId }, { $set: { createdAt: new Date(at) } });
const idsOf = (answer: any): string[] => answer.rows.map((row: any) => row.fax_id);

/* A month of one company's faxes, of every kind there is, each on its own day
   of March 2026. The line includes 10 pages; a page beyond them is 0.007. */
const aMonthOfFaxes = async () => {
    const sent = (overrides: Record<string, any> = {}, user = ALICE, included = 10) =>
        viaAllowance(included, { allowance_period: MARCH, ...overrides }, user);
    const lost = await sent({ pageCount: 4 });                    /* 4 free; it fails, and they go back */
    const all = await sent();                                     /* 7 pages: 6 free, 1 paid for = 0.007 */
    await FaxRepository.handleWebhook(
        event("fax.failed", lost.faxId, { failure_reason: "user_busy", internal_failure_reason: "fs_fax_diconnected_after_permitted_retries" }), ALICE);
    const part = await sent();                                    /* 7 pages: 4 free, 3 paid for = 0.021; on its way */
    const paid = await sent({ pageCount: 2 });                    /* 2 paid for = 0.014; 1 page goes: 0.007 */
    const more = await sent({ pageCount: 3 });                    /* 3 paid for = 0.021; 5 pages go: 0.035 */
    assert.deepEqual([lost.free, all.free, part.free, paid.free, more.free], [4, 6, 4, 0, 0]);
    await FaxRepository.handleWebhook(event("fax.delivered", all.faxId, { page_count: 7 }), ALICE);
    /* The carrier changes its mind about a fax that is settled, and counts one that is not finished. */
    await FaxRepository.handleWebhook(event("fax.delivered", all.faxId, { page_count: 30 }), ALICE);
    await FaxRepository.handleWebhook(event("fax.sending.started", part.faxId, { page_count: 6 }), ALICE);
    await FaxRepository.handleWebhook(event("fax.delivered", paid.faxId, { page_count: 1 }), ALICE);
    await FaxRepository.handleWebhook(event("fax.delivered", more.faxId, { page_count: 5 }), ALICE);
    /* As the second round left a settled fax: no allowance fields at all. */
    await FaxMessageModel.collection.insertOne({
        faxId: "march-legacy", faxMessageId: THREAD, companyId: ACME, userUuid: "alice", direction: "outbound",
        from: ALICE_FAX, to: FAR_END, localNumber: ALICE_FAX, remoteNumber: FAR_END, status: "delivered", pageCount: 7, carrierPageCount: 5,
        faxRate: 0.007, faxCost: 0.049, usageChargeDeducted: true, usageWebhookFulfilled: true, usageCreditsDeducted: 0.02, usageWalletDeducted: 0.029,
        settledPages: 5, settledCost: 0.035, eventIds: [], createdAt: new Date(), updatedAt: new Date(),
    });
    /* Nobody was charged for this one and no allowance covered it, so it is never settled - whatever the carrier counted. */
    const uncharged: any = await FaxRepository.sendFax(
        sendBody({ pageCount: 2, usage_charge_deducted: false, usage_credits_deducted: 0, usage_wallet_deducted: 0, usage_deducted_amount: 0 }), ALICE);
    await FaxRepository.handleWebhook(event("fax.delivered", uncharged.faxId, { page_count: 6 }), ALICE);
    await FaxRepository.handleWebhook(inbound("fax.received", "march-in", { page_count: 3, media_url: "https://carrier.example/tmp/march-in.pdf" }), ALICE);
    await FaxRepository.handleWebhook(inbound("fax.receiving.started", "march-in-failed"), ALICE);
    await FaxRepository.handleWebhook(inbound("fax.failed", "march-in-failed", { failure_reason: "sender_call_dropped" }), ALICE);
    /* A colleague's line: 9 pages, 5 of them free and 4 paid for = 0.028. */
    const bobs = await sent({ from: BOB_FAX, to: BOB_FAR_END, pageCount: 9 }, BOB, 5);

    const order = [lost.faxId, all.faxId, part.faxId, paid.faxId, more.faxId, "march-legacy", uncharged.faxId, "march-in", "march-in-failed", bobs.faxId];
    for (let i = 0; i < order.length; i += 1) await moveTo(order[i], `2026-03-${String(i + 2).padStart(2, "0")}T09:00:00.000Z`);
    return { lost: lost.faxId, all: all.faxId, part: part.faxId, paid: paid.faxId, more: more.faxId, legacy: "march-legacy",
        uncharged: uncharged.faxId as string, received: "march-in", notReceived: "march-in-failed", bobs: bobs.faxId, newestFirst: [...order].reverse() };
};
/* Another company's faxes in the same days: one on its own line, and one on a
   number that is Acme's now - a number can change hands. */
const anotherCompanysFaxes = async () => {
    const theirs: any = await FaxRepository.sendFax(sendBody({ from: MALLORY_FAX, mediaUrl: docUrl(OTHER_CO, "theirs.pdf") }), MALLORY);
    await moveTo(theirs.faxId, "2026-03-05T12:00:00.000Z");
    await FaxMessageModel.collection.insertOne({
        faxId: "theirs-on-alices-number", faxMessageId: THREAD, companyId: OTHER_CO, userUuid: "mallory", direction: "outbound",
        from: ALICE_FAX, to: FAR_END, localNumber: ALICE_FAX, remoteNumber: FAR_END, status: "delivered", pageCount: 3,
        eventIds: [], createdAt: new Date("2026-03-06T12:00:00.000Z"), updatedAt: new Date(),
    });
    return [theirs.faxId as string, "theirs-on-alices-number"];
};

test("the history has a row for every fax of the company, newest first, with what each cost", async () => {
    const fax = await aMonthOfFaxes();
    const out = await marchOf();
    assert.deepEqual([out.from, out.to, out.total, out.page, out.limit], ["2026-03-01", "2026-03-31", 10, 1, 50]);
    assert.deepEqual(Object.keys(out), ["from", "to", "total", "page", "limit", "rows"]);
    assert.deepEqual(idsOf(out), fax.newestFirst);

    const rows = Object.fromEntries(out.rows.map((row: any) => [row.fax_id, row]));
    const finishedAt = async (faxId: string) => (await faxRow(faxId)).finishedAt.toISOString();
    const ours = { did_number: ALICE_FAX, direction: "outbound", remote_number: FAR_END, failure_reason: null, failure_detail: null, rate: 0.007, refunded: false };
    assert.deepEqual(rows[fax.all], {
        fax_id: fax.all, created_at: "2026-03-03T09:00:00.000Z", finished_at: await finishedAt(fax.all), ...ours, status: "delivered",
        /* Settled at 7: the carrier's later change of mind is not what the money is about. */
        pages: 7, settled_pages: 7, allowance_pages: 6, charged_pages: 1, cost: 0.007,
    });
    assert.deepEqual(rows[fax.part], {
        fax_id: fax.part, created_at: "2026-03-04T09:00:00.000Z", finished_at: null, ...ours, status: "sending",
        /* Not settled yet: what was asked and charged for, and what is being held. */
        pages: 7, settled_pages: null, allowance_pages: 4, charged_pages: 3, cost: 0.021,
    });
    assert.deepEqual(rows[fax.paid], {
        fax_id: fax.paid, created_at: "2026-03-05T09:00:00.000Z", finished_at: await finishedAt(fax.paid), ...ours, status: "delivered",
        pages: 1, settled_pages: 1, allowance_pages: 0, charged_pages: 1, cost: 0.007,
    });
    assert.deepEqual(rows[fax.more], {
        fax_id: fax.more, created_at: "2026-03-06T09:00:00.000Z", finished_at: await finishedAt(fax.more), ...ours, status: "delivered",
        pages: 5, settled_pages: 5, allowance_pages: 0, charged_pages: 5, cost: 0.035,
    });
    assert.deepEqual(rows[fax.lost], {
        fax_id: fax.lost, created_at: "2026-03-02T09:00:00.000Z", finished_at: await finishedAt(fax.lost), ...ours, status: "failed",
        failure_reason: "user_busy", failure_detail: "fs_fax_diconnected_after_permitted_retries",
        /* Four pages did not go, and its four allowance pages went back. No
           money had been taken for it, so none was refunded. */
        pages: 4, settled_pages: 0, allowance_pages: 0, charged_pages: 0, cost: 0, refunded: false,
    });
    assert.deepEqual(rows[fax.legacy], {
        fax_id: fax.legacy, created_at: "2026-03-07T09:00:00.000Z", finished_at: null, ...ours, status: "delivered",
        pages: 5, settled_pages: 5, allowance_pages: 0, charged_pages: 5, cost: 0.035,
    });
    assert.deepEqual(rows[fax.uncharged], {
        fax_id: fax.uncharged, created_at: "2026-03-08T09:00:00.000Z", finished_at: await finishedAt(fax.uncharged), ...ours, status: "delivered",
        pages: 2, settled_pages: null, allowance_pages: 0, charged_pages: 0, cost: 0,
    });
    const received = {
        did_number: ALICE_FAX, direction: "inbound", remote_number: FAR_END, failure_detail: null,
        settled_pages: null, allowance_pages: 0, charged_pages: 0, rate: null, cost: 0, refunded: false,
    };
    assert.deepEqual(rows[fax.received], {
        fax_id: fax.received, created_at: "2026-03-09T09:00:00.000Z", finished_at: await finishedAt(fax.received), ...received,
        status: "received", failure_reason: null, pages: 3,
    });
    assert.deepEqual(rows[fax.notReceived], {
        fax_id: fax.notReceived, created_at: "2026-03-10T09:00:00.000Z", finished_at: await finishedAt(fax.notReceived), ...received,
        status: "failed", failure_reason: "sender_call_dropped", pages: 0,
    });
    assert.deepEqual(rows[fax.bobs], {
        fax_id: fax.bobs, created_at: "2026-03-11T09:00:00.000Z", finished_at: null, ...ours, did_number: BOB_FAX, remote_number: BOB_FAR_END,
        status: "queued", pages: 9, settled_pages: null, allowance_pages: 5, charged_pages: 4, cost: 0.028,
    });

    /* Money is a number of dollars, and nothing is below zero. */
    for (const row of out.rows) {
        for (const figure of ["pages", "allowance_pages", "charged_pages", "cost"]) {
            assert.equal(typeof row[figure], "number", `${row.fax_id} ${figure}`);
            assert.ok(row[figure] >= 0, `${row.fax_id} ${figure}`);
        }
        assert.ok(row.rate === null || (typeof row.rate === "number" && row.rate > 0), row.fax_id);
        assert.ok(row.settled_pages === null || row.settled_pages >= 0, row.fax_id);
        assert.equal(typeof row.refunded, "boolean", row.fax_id);
    }
});

test("a line's history adds up to its usage: the same faxes, pages, charged pages, cost and allowance", async () => {
    await aMonthOfFaxes();
    const usage: any = await FaxRepository.usage({ lines: [ALICE_FAX, BOB_FAX], period: MARCH }, ALICE);
    /* What the fixture is known to come to - so that "they agree" is not two zeros agreeing. */
    assert.deepEqual(usage.lines, [
        { line: ALICE_FAX, used: 10, faxes: 6, pages: 27, charged_pages: 15, cost: 0.105 },
        { line: BOB_FAX, used: 5, faxes: 1, pages: 9, charged_pages: 4, cost: 0.028 },
    ]);
    for (const line of usage.lines) {
        const { rows, total }: any = await marchOf({ lines: [line.line], limit: 200 });
        assert.equal(rows.length, total);
        /* Usage is of faxes sent that did not fail; the history has the others as well. */
        const counted = rows.filter((row: any) => row.direction === "outbound" && row.status !== "failed");
        const sum = (of: any[], figure: string) => Math.round(of.reduce((so, row) => so + row[figure], 0) * 10000) / 10000;
        assert.deepEqual(
            { line: line.line, used: sum(rows, "allowance_pages"), faxes: counted.length, pages: sum(counted, "pages"),
                charged_pages: sum(counted, "charged_pages"), cost: sum(counted, "cost") },
            line,
        );
    }
});

test("the history files a fax under the day it was created, even one whose allowance pages are another month's", async () => {
    /* Claimed in the last second of February, recorded in the first of March:
       February's usage counts it, and the history has it on the 1st of March. */
    const turn = await viaAllowance(10, { allowance_period: "2026-02", pageCount: 2 });
    await moveTo(turn.faxId, "2026-03-01T00:00:00.500Z");
    assert.deepEqual(idsOf(await marchOf()), [turn.faxId]);
    assert.equal((await FaxRepository.ledger({ from: "2026-02-01", to: "2026-02-28" }, ALICE) as any).total, 0);
    assert.equal(((await FaxRepository.usage({ lines: [ALICE_FAX], period: "2026-02" }, ALICE)) as any).lines[0].faxes, 1);
});

test("from and to are whole days in UTC and both are included", async () => {
    const at = ["2026-03-09T23:59:59.999Z", "2026-03-10T00:00:00.000Z", "2026-03-11T12:00:00.000Z", "2026-03-12T23:59:59.999Z", "2026-03-13T00:00:00.000Z"];
    const ids: string[] = [];
    for (const moment of at) {
        const { faxId }: any = await FaxRepository.sendFax(sendBody(), ALICE);
        await moveTo(faxId, moment);
        ids.push(faxId);
    }
    const range = (from: string, to: string) => FaxRepository.ledger({ from, to }, ALICE) as Promise<any>;
    assert.deepEqual(idsOf(await range("2026-03-10", "2026-03-12")), [ids[3], ids[2], ids[1]]);
    assert.deepEqual(idsOf(await range("2026-03-10", "2026-03-10")), [ids[1]], "one day is the whole of that day");
    assert.deepEqual(idsOf(await range("2026-03-09", "2026-03-09")), [ids[0]]);
    assert.deepEqual(idsOf(await range("2026-03-13", "2026-03-13")), [ids[4]]);
    const wide = await range("2026-01-01", "2026-12-31");
    assert.deepEqual([wide.from, wide.to, wide.total], ["2026-01-01", "2026-12-31", 5]);
});

test("with no dates the history is of the current month, in UTC", async () => {
    const now = new Date();
    const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const thisMonth: any = await FaxRepository.sendFax(sendBody(), ALICE);
    const justBefore: any = await FaxRepository.sendFax(sendBody(), ALICE);
    const justAfter: any = await FaxRepository.sendFax(sendBody(), ALICE);
    const firstMoment: any = await FaxRepository.sendFax(sendBody(), ALICE);
    const lastMoment: any = await FaxRepository.sendFax(sendBody(), ALICE);
    await FaxMessageModel.collection.updateOne({ faxId: justBefore.faxId }, { $set: { createdAt: new Date(first.getTime() - 1) } });
    await FaxMessageModel.collection.updateOne({ faxId: justAfter.faxId }, { $set: { createdAt: next } });
    await FaxMessageModel.collection.updateOne({ faxId: firstMoment.faxId }, { $set: { createdAt: first } });
    await FaxMessageModel.collection.updateOne({ faxId: lastMoment.faxId }, { $set: { createdAt: new Date(next.getTime() - 1) } });

    const out: any = await FaxRepository.ledger({}, ALICE);
    assert.deepEqual([out.from, out.to], [first.toISOString().slice(0, 10), new Date(next.getTime() - 1).toISOString().slice(0, 10)]);
    assert.deepEqual([out.page, out.limit, out.total], [1, 50, 3]);
    assert.deepEqual(idsOf(out).sort(), [thisMonth.faxId, firstMoment.faxId, lastMoment.faxId].sort());
    assert.equal(idsOf(out)[0], lastMoment.faxId, "newest first");
    /* The repository is also called with no body at all. */
    assert.equal((await FaxRepository.ledger(undefined, ALICE) as any).total, 3);
});

test("the history is paged, newest first, and a page never repeats or drops a fax made in the same moment", async () => {
    const made: string[] = [];
    for (let i = 0; i < 7; i += 1) made.push(((await FaxRepository.sendFax(sendBody(), ALICE)) as any).faxId);
    /* Five of them in one millisecond; one earlier, one later. */
    await FaxMessageModel.collection.updateMany({ faxId: { $in: made.slice(1, 6) } }, { $set: { createdAt: new Date("2026-03-10T10:00:00.000Z") } });
    await moveTo(made[0], "2026-03-10T09:59:59.999Z");
    await moveTo(made[6], "2026-03-10T10:00:00.001Z");
    const expected = (await FaxMessageModel.find({}).sort({ createdAt: -1, _id: -1 }).lean()).map((row: any) => row.faxId);
    assert.deepEqual([expected[0], expected[6]], [made[6], made[0]]);

    const seen: string[] = [];
    for (let page = 1; page <= 4; page += 1) {
        const out = await marchOf({ page, limit: 2 });
        assert.deepEqual([out.total, out.page, out.limit, out.rows.length], [7, page, 2, page === 4 ? 1 : 2], `page ${page}`);
        seen.push(...idsOf(out));
    }
    assert.deepEqual(seen, expected);
    /* The same page asked for twice is the same page. */
    assert.deepEqual(idsOf(await marchOf({ page: 2, limit: 2 })), expected.slice(2, 4));

    /* Past the end there are no rows, and the total is still the total. */
    const past = await marchOf({ page: 5, limit: 2 });
    assert.deepEqual([past.total, past.rows], [7, []]);
    const far = await marchOf({ page: 999999999999999, limit: 200 });
    assert.deepEqual([far.total, far.rows, far.page], [7, [], 999999999999999]);
    /* Figures in quotes are still figures; 200 is the most one answer carries. */
    assert.deepEqual(idsOf(await marchOf({ page: "2", limit: "3" })), expected.slice(3, 6));
    assert.equal((await marchOf({ limit: 200 })).rows.length, 7);
});

test("the history can be narrowed to lines, a direction and a status, and is counted as narrowed", async () => {
    const fax = await aMonthOfFaxes();
    const alices = fax.newestFirst.filter((id) => id !== fax.bobs);
    assert.deepEqual(idsOf(await marchOf({ lines: [ALICE_FAX] })), alices);
    /* A line is its digits, however it is written and however often. */
    assert.deepEqual(idsOf(await marchOf({ lines: ["12125550100", 12125550100, ALICE_FAX] })), alices);
    assert.deepEqual(idsOf(await marchOf({ lines: [BOB_FAX] })), [fax.bobs]);
    assert.equal((await marchOf({ lines: [BOB_FAX, ALICE_FAX] })).total, 10);
    assert.deepEqual([(await marchOf({ lines: ["+12125550177"] })).total, (await marchOf({ lines: ["+12125550177"] })).rows], [0, []]);

    assert.deepEqual(idsOf(await marchOf({ direction: "inbound" })), [fax.notReceived, fax.received]);
    assert.equal((await marchOf({ direction: "outbound" })).total, 8);
    assert.deepEqual(idsOf(await marchOf({ status: "failed" })), [fax.notReceived, fax.lost]);
    assert.deepEqual(idsOf(await marchOf({ status: "received" })), [fax.received]);
    assert.deepEqual(idsOf(await marchOf({ status: "delivered" })), [fax.uncharged, fax.legacy, fax.more, fax.paid, fax.all]);
    /* Pending is every status that is not final: one queued, one sending. */
    assert.deepEqual(idsOf(await marchOf({ status: "pending" })), [fax.bobs, fax.part]);
    assert.deepEqual(idsOf(await marchOf({ status: "pending", lines: [ALICE_FAX] })), [fax.part]);
    assert.deepEqual(idsOf(await marchOf({ direction: "outbound", status: "failed" })), [fax.lost]);
    assert.deepEqual(idsOf(await marchOf({ direction: "inbound", status: "delivered" })), []);

    /* The total, and the pages, are of what was let through. */
    const paged = await marchOf({ lines: [ALICE_FAX], direction: "outbound", status: "delivered", page: 2, limit: 2 });
    assert.deepEqual([paged.total, idsOf(paged)], [5, [fax.more, fax.paid]]);
});

test("the history is one question to the database however much is asked, and none at all for no line", async () => {
    await aMonthOfFaxes();
    const commands: string[] = [];
    mongoose.set("debug", (collection: string, method: string) => { commands.push(`${collection}.${method}`); });
    try {
        const out = await marchOf({ lines: [ALICE_FAX, BOB_FAX, "+12125550177"], direction: "outbound", limit: 200 });
        assert.equal(out.rows.length, 8);
        assert.deepEqual(commands, ["fax_messages.aggregate"]);

        commands.length = 0;
        const none = await marchOf({ lines: [], page: 3, limit: 7 });
        assert.deepEqual(none, { from: "2026-03-01", to: "2026-03-31", total: 0, page: 3, limit: 7, rows: [] });
        assert.deepEqual(commands, [], "nobody's faxes are found without looking");
    } finally {
        mongoose.set("debug", false);
    }
});

test("an empty list of lines is nobody's faxes - it is not every line", async () => {
    const fax = await aMonthOfFaxes();
    assert.equal((await marchOf()).total, 10, "the faxes are there to be had");
    assert.deepEqual(await marchOf({ lines: [] }), { from: "2026-03-01", to: "2026-03-31", total: 0, page: 1, limit: 50, rows: [] });
    assert.deepEqual(await marchOf({ lines: [], direction: "outbound", status: "delivered" }),
        { from: "2026-03-01", to: "2026-03-31", total: 0, page: 1, limit: 50, rows: [] });
    assert.equal(fax.newestFirst.length, 10);
});

test("another company's faxes are never in the history, even when its line is named", async () => {
    const fax = await aMonthOfFaxes();
    const theirs = await anotherCompanysFaxes();

    /* Acme, asking for everything, for the other company's line, and for its own line that the other company once had. */
    const everything = await marchOf({ limit: 200 });
    assert.equal(everything.total, 10);
    for (const id of theirs) assert.equal(idsOf(everything).includes(id), false, id);
    assert.deepEqual([(await marchOf({ lines: [MALLORY_FAX] })).total, (await marchOf({ lines: [MALLORY_FAX] })).rows], [0, []]);
    assert.deepEqual(idsOf(await marchOf({ lines: [MALLORY_FAX, BOB_FAX] })), [fax.bobs]);
    assert.equal(idsOf(await marchOf({ lines: [ALICE_FAX], limit: 200 })).includes("theirs-on-alices-number"), false);

    /* The other company, the same ways round: its own two, and none of Acme's ten. */
    assert.deepEqual(idsOf(await marchOf({}, MALLORY)).sort(), [...theirs].sort());
    assert.deepEqual(idsOf(await marchOf({ lines: [ALICE_FAX, BOB_FAX] }, MALLORY)), ["theirs-on-alices-number"]);
    assert.equal((await marchOf({ lines: [BOB_FAX] }, MALLORY)).total, 0);
});

test("nothing in the body can widen the history beyond the caller's company", async () => {
    await aMonthOfFaxes();
    const theirs = await anotherCompanysFaxes();
    const own = await marchOf({}, MALLORY);
    const forged = {
        companyId: ACME, companyUuid: ACME, company_uuid: ACME, company: ACME, "x-tenant-company_uuid": ACME,
        user: ALICE, userUuid: "alice", user_uuid: "alice",
        filters: { companyId: ACME }, where: { companyId: ACME }, match: { companyId: ACME }, $match: { companyId: ACME },
        $or: [{ companyId: ACME }], $where: "true",
    };
    assert.deepEqual(await marchOf(forged, MALLORY), own);
    assert.deepEqual(idsOf(own).sort(), [...theirs].sort());
    assert.deepEqual((await marchOf({ ...forged, lines: [ALICE_FAX, BOB_FAX] }, MALLORY)).rows.map((row: any) => row.fax_id), ["theirs-on-alices-number"]);
    /* A caller with no company at all has no faxes - not everybody's. */
    assert.equal((await marchOf(forged, { ...MALLORY, companyUuid: "" })).total, 0);
    assert.equal((await marchOf(forged, { ...MALLORY, companyUuid: undefined as any })).total, 0);
});

test("the history is the company's, whoever in it asks, and waits on neither the numbers table nor a person", async () => {
    const fax = await aMonthOfFaxes();
    /* default-api decides which lines a person may ask about; somebody who
       looks after the account asks about a colleague's, or about them all. */
    lookupDown = true;
    assert.deepEqual(idsOf(await marchOf({ lines: [ALICE_FAX] }, BOB)), fax.newestFirst.filter((id) => id !== fax.bobs));
    assert.equal((await marchOf({}, { ...BOB, userUuid: "nobody-in-particular" })).total, 10);
});

/* What a row of the history must never carry, under any name. */
const DOCUMENT_FIELDS = [
    "fileName", "mediaUrl", "storedMediaUrl", "originalMediaUrl", "previewUrl", "eventIds", "userUuid", "remoteUserUuid",
    "remoteCompanyId", "remoteName", "companyId", "faxMessageId", "faxCost", "telnyx_details", "telnyx_api_key",
    "telnyx_fax_connection_id", "document", "usageCreditsDeducted", "usageWalletDeducted",
];
const ROW_FIELDS = [
    "fax_id", "created_at", "finished_at", "did_number", "direction", "remote_number", "status", "failure_reason", "failure_detail",
    "pages", "settled_pages", "allowance_pages", "charged_pages", "rate", "cost", "refunded",
];

test("the history is of the fax and never of the document: no name, no address, no preview, nobody's id", async () => {
    /* A record with every one of them filled in - more than the service itself ever stores. */
    await FaxMessageModel.collection.insertOne({
        faxId: "fax-with-everything", faxMessageId: THREAD, companyId: ACME, userUuid: "LEAK-owner-uuid", direction: "outbound",
        from: ALICE_FAX, to: FAR_END, localNumber: ALICE_FAX, remoteNumber: FAR_END, status: "delivered", failureReason: null,
        pageCount: 7, carrierPageCount: 7, settledPages: 7, settledCost: 0.049, settledChargedPages: 7,
        fileName: "LEAK-diagnosis.pdf",
        mediaUrl: `https://api.example.test/api/media/direct/${ACME}/fax/LEAK-media.pdf`,
        storedMediaUrl: `https://api.example.test/api/media/direct/${ACME}/fax/LEAK-stored.pdf`,
        originalMediaUrl: "https://carrier.example/LEAK-original.pdf",
        previewUrl: "https://carrier.example/LEAK-preview.pdf",
        faxRate: 0.007, faxCost: 0.049, usageChargeDeducted: true, usageWebhookFulfilled: true, usageCreditsDeducted: 0.02, usageWalletDeducted: 0.029,
        remoteUserUuid: "LEAK-remote-user-uuid", remoteCompanyId: "LEAK-remote-company", remoteName: "LEAK Remote Name",
        eventIds: ["LEAK-event-1", "LEAK-event-2"],
        telnyx_details: { telnyx_api_key: `LEAK-${API_KEY}`, telnyx_fax_connection_id: "LEAK-connection" },
        telnyx_api_key: `LEAK-${API_KEY}`, telnyx_fax_connection_id: "LEAK-connection", document: "LEAK %PDF-1.4 the raw document",
        createdAt: new Date("2026-03-20T09:00:00.000Z"), updatedAt: new Date(), finishedAt: new Date("2026-03-20T09:02:00.000Z"),
    });
    /* And faxes as the service makes them: one sent to somebody on the platform, one received and stored. */
    const sent: any = await FaxRepository.sendFax(
        sendBody({
            mediaUrl: docUrl(ACME, "LEAK-sent.pdf"), fileName: "../../LEAK-etc/LEAK-named\r\nSet-Cookie: LEAK=1 <img src=x onerror=alert(1)>.pdf",
            receiver_uuid: "LEAK-receiver-uuid", receiver_companyId: "LEAK-receiver-company", receiver_full_name: "LEAK Receiver",
        }), ALICE);
    assert.equal(sent.fileName, "LEAK-namedSet-Cookie: LEAK=1 <img src=x onerror=alert(1)>.pdf", "the record does keep the name that was sent, cleaned");
    await FaxRepository.handleWebhook(event("fax.delivered", sent.faxId, {
        page_count: 7, original_media_url: "https://carrier.example/LEAK-original-2.pdf", preview_url: "https://carrier.example/LEAK-preview-2.pdf",
    }, { eventId: "LEAK-event-3" }), ALICE);
    await FaxRepository.handleWebhook(inbound("fax.received", "LEAKY-in", { page_count: 2, media_url: "https://carrier.example/tmp/LEAK-in.pdf" }, { eventId: "LEAK-event-4" }), ALICE);
    await moveTo(sent.faxId, "2026-03-21T09:00:00.000Z");
    await moveTo("LEAKY-in", "2026-03-22T09:00:00.000Z");
    const kept: any = await faxRow("LEAKY-in");
    assert.ok(kept.storedMediaUrl && kept.fileName && kept.mediaUrl, "the record itself has the document's name and addresses");

    const out = await marchOf();
    assert.equal(out.total, 3);
    for (const row of out.rows) assert.deepEqual(Object.keys(row), ROW_FIELDS, row.fax_id);
    assert.deepEqual(out.rows[2], {
        fax_id: "fax-with-everything", created_at: "2026-03-20T09:00:00.000Z", finished_at: "2026-03-20T09:02:00.000Z",
        did_number: ALICE_FAX, direction: "outbound", remote_number: FAR_END, status: "delivered", failure_reason: null, failure_detail: null,
        pages: 7, settled_pages: 7, allowance_pages: 0, charged_pages: 7, rate: 0.007, cost: 0.049, refunded: false,
    });

    const said = JSON.stringify(out);
    /* The one value above that is allowed out is a fax id; nothing else marked LEAK is. */
    assert.equal(said.replace(/"fax_id":"LEAKY-in"/g, "").includes("LEAK"), false, said);
    for (const value of [".pdf", "/api/media/", "carrier.example", "https://", "http://", API_KEY, ACME, "alice", "Received fax", "inbound-", "contract", "Set-Cookie", "<img", "onerror"]) {
        assert.equal(said.includes(value), false, value);
    }
    for (const hidden of DOCUMENT_FIELDS) assert.equal(said.includes(`"${hidden}"`), false, hidden);
});

test("a history question that is not well formed is refused, with one sentence, and nothing is looked up", async () => {
    await aMonthOfFaxes();
    const commands: string[] = [];
    mongoose.set("debug", (collection: string, method: string) => { commands.push(`${collection}.${method}`); });
    try {
        const refused = (body: Record<string, any>, sentence: RegExp) => rejects(FaxRepository.ledger(body, ALICE), 422, sentence);
        await refused({ limit: 201 }, /^Limit must be a whole number from 1 to 200$/);
        await refused({ limit: 0 }, /^Limit must be a whole number from 1 to 200$/);
        await refused({ limit: "lots" }, /^Limit must be a whole number from 1 to 200$/);
        await refused({ page: 0 }, /^Page must be a whole number, 1 or more$/);
        await refused({ page: -1 }, /^Page must be a whole number, 1 or more$/);
        await refused({ page: 1.5 }, /^Page must be a whole number, 1 or more$/);
        await refused({ from: "2026-02-30" }, /^From must be a date, as YYYY-MM-DD$/);
        await refused({ from: "March" }, /^From must be a date, as YYYY-MM-DD$/);
        await refused({ from: "2026-3-1", to: "2026-03-31" }, /^From must be a date, as YYYY-MM-DD$/);
        await refused({ from: { $gt: "" } }, /^From must be a date, as YYYY-MM-DD$/);
        await refused({ from: "2026-03-01", to: "2026-03-32" }, /^To must be a date, as YYYY-MM-DD$/);
        await refused({ from: "2026-03-01", to: "2026-04-31" }, /^To must be a date, as YYYY-MM-DD$/);
        await refused({ from: "2026-03-02", to: "2026-03-01" }, /^From must not be after to$/);
        await refused({ direction: "sideways" }, /^Direction must be outbound or inbound$/);
        await refused({ direction: { $ne: "inbound" } }, /^Direction must be outbound or inbound$/);
        await refused({ status: "queued" }, /^Status must be delivered, received, failed or pending$/);
        await refused({ status: { $ne: "failed" } }, /^Status must be delivered, received, failed or pending$/);
        await refused({ lines: ALICE_FAX }, /^Lines must be a list of up to 1000 fax numbers$/);
        await refused({ lines: null }, /^Lines must be a list of up to 1000 fax numbers$/);
        await refused({ lines: [ALICE_FAX, "nope"] }, /^Lines must be a list of up to 1000 fax numbers$/);
        await refused({ lines: [{ $ne: "" }] }, /^Lines must be a list of up to 1000 fax numbers$/);
        await refused({ lines: { $exists: false } }, /^Lines must be a list of up to 1000 fax numbers$/);
        await refused({ lines: new Array(1001).fill(ALICE_FAX) }, /^Lines must be a list of up to 1000 fax numbers$/);
        /* ...even for no line at all: the shape of the question is checked first. */
        await refused({ lines: [], limit: 201 }, /^Limit must be a whole number/);
        assert.deepEqual(commands, []);
    } finally {
        mongoose.set("debug", false);
    }
});

/* --- the carrier's credentials, in a header ------------------------------------ */

/* The controller itself, as the router calls it, with something standing in
   for the request and the response. default-api sends the credentials in the
   `x-fax-carrier` header; the request's body is what the service's request log
   writes down. */
const HEADER_KEY = "KEY-in-the-header-that-must-never-be-stored";
const carrierHeader = (details: unknown = { telnyx_api_key: HEADER_KEY, telnyx_fax_connection_id: "header-connection" }) =>
    ({ "x-fax-carrier": JSON.stringify(details) });
const { telnyx_details: bodyCredentials, ...sendBodyWithoutCredentials } = sendBody();
const throughController = async (body: any, headers: Record<string, any> = {}, user = ALICE) => {
    const request: any = { body, headers, user };
    const answer: any = { status: 0, sent: null };
    const response: any = {
        status(code: number) { answer.status = code; return response; },
        send(payload: any) { answer.sent = JSON.parse(JSON.stringify(payload)); return response; },
    };
    const quiet = console.error;
    console.error = () => {};
    try {
        await new FaxController().sendFax(request, response);
    } finally {
        console.error = quiet;
    }
    return { status: answer.status as number, sent: answer.sent as any, request };
};

test("credentials in the x-fax-carrier header: the fax goes out on them, and the request's body never holds them", async () => {
    const body = { ...sendBodyWithoutCredentials, idempotency_key: "header-transport-key-1" };
    const before = JSON.stringify(body);
    const out = await throughController(body, carrierHeader());

    assert.equal(out.status, 200);
    assert.deepEqual([out.sent.success, out.sent.data.message, out.sent.data.result.status], [true, "Fax queued", "queued"]);
    assert.equal(carrierCalls.length, 1);
    assert.deepEqual([carrierCalls[0].apiKey, carrierCalls[0].connectionId, carrierCalls[0].from, carrierCalls[0].to],
        [HEADER_KEY, "header-connection", ALICE_FAX, FAR_END]);

    /* What the request log would write: the body as it arrived, with no credentials in it. */
    assert.equal(out.request.body, body);
    assert.equal(JSON.stringify(out.request.body), before);
    assert.equal("telnyx_details" in out.request.body, false);
    assert.equal(JSON.stringify(out.request.body).includes(HEADER_KEY), false);

    /* The same answers, the same idempotency: the key sent the fax once. */
    const again = await throughController(body, carrierHeader());
    assert.deepEqual([again.status, again.sent.data.result.duplicate, again.sent.data.result.faxId], [200, true, out.sent.data.result.faxId]);
    assert.equal(carrierCalls.length, 1);
});

test("credentials in the body still send a fax, for a default-api that has not changed yet", async () => {
    const out = await throughController(sendBody());
    assert.equal(out.status, 200);
    assert.deepEqual([carrierCalls[0].apiKey, carrierCalls[0].connectionId], [API_KEY, "3061048511446386562"]);
});

test("sent both ways, the header's credentials are the ones the carrier is called with", async () => {
    const body = sendBody();
    const out = await throughController(body, carrierHeader());
    assert.equal(out.status, 200);
    assert.deepEqual([carrierCalls[0].apiKey, carrierCalls[0].connectionId], [HEADER_KEY, "header-connection"]);
    assert.deepEqual(out.request.body.telnyx_details, bodyCredentials, "and the body's own are left as they arrived");
});

test("with credentials in neither place, or a header that cannot be read, nothing is claimed and nothing is sent", async () => {
    const refusedBody = { ...sendBodyWithoutCredentials, idempotency_key: "header-transport-key-2" };
    const cases: Array<[string, any, Record<string, any>]> = [
        ["neither", refusedBody, {}],
        ["an empty header", refusedBody, { "x-fax-carrier": "" }],
        ["a header that is not JSON", refusedBody, { "x-fax-carrier": `telnyx_api_key=${HEADER_KEY}` }],
        ["a header with no connection", refusedBody, carrierHeader({ telnyx_api_key: HEADER_KEY })],
        ["a header with no key", refusedBody, carrierHeader({ telnyx_fax_connection_id: "header-connection" })],
        ["a header with empty strings", refusedBody, carrierHeader({ telnyx_api_key: " ", telnyx_fax_connection_id: "" })],
        ["a header sent twice", refusedBody, { "x-fax-carrier": [JSON.stringify({ telnyx_api_key: HEADER_KEY, telnyx_fax_connection_id: "c" })] }],
        /* Not passed over in favour of the body: a header that cannot be read is a fault to be seen. */
        ["a broken header beside good credentials in the body", { ...sendBody(), idempotency_key: "header-transport-key-2" }, { "x-fax-carrier": `{"telnyx_api_key":"${HEADER_KEY}"` }],
        ["empty credentials in the body", { ...refusedBody, telnyx_details: {} }, {}],
    ];
    for (const [what, body, headers] of cases) {
        const out = await throughController(body, headers);
        assert.equal(out.status, 422, what);
        assert.deepEqual([out.sent.success, out.sent.error.message], [false, "Fax is not configured for this account."], what);
        assert.equal(JSON.stringify(out.sent).includes(HEADER_KEY), false, `${what}: the header is not said back`);
    }
    assert.equal(carrierCalls.length, 0);
    assert.equal(await FaxSendClaimModel.countDocuments({}), 0);
    assert.equal(await FaxMessageModel.countDocuments({}), 0);
});

test("credentials that came in the header are never stored or returned either", async () => {
    const out = await throughController({ ...sendBodyWithoutCredentials, idempotency_key: "header-transport-key-3" }, carrierHeader());
    assert.equal(out.status, 200);
    await FaxRepository.handleWebhook(event("fax.delivered", out.sent.data.result.faxId, { page_count: 7 }), ALICE);
    const everything = JSON.stringify([
        out.sent, await FaxMessageModel.find({}).lean(), await FaxThreadModel.find({}).lean(), await FaxSendClaimModel.find({}).lean(),
        await FaxAllowanceModel.find({}).lean(), await FaxRepository.ledger({}, ALICE),
    ]);
    assert.equal(await FaxSendClaimModel.countDocuments({}), 1);
    for (const secret of [HEADER_KEY, "header-connection", "telnyx_api_key", "telnyx_details", "x-fax-carrier"]) {
        assert.equal(everything.includes(secret), false, secret);
    }
});

/* --- what the carrier said went wrong ------------------------------------------ */

const DETAIL = "fs_fax_diconnected_after_permitted_retries";

test("a failed fax keeps the carrier's own account of the failure, and gives it with the fax and in the history", async () => {
    const { faxId, faxMessageId }: any = await FaxRepository.sendFax(sendBody({ idempotency_key: "failure-detail-key-01" }), ALICE);
    await FaxRepository.handleWebhook(
        event("fax.failed", faxId, { failure_reason: "fax_signaling_error", internal_failure_reason: DETAIL }, { eventId: "evt-detail-1" }), ALICE);
    assert.deepEqual([(await faxRow(faxId)).failureReason, (await faxRow(faxId)).failureDetail], ["fax_signaling_error", DETAIL]);

    /* With the public fields of a fax: the conversation, and a duplicate send's answer. */
    const list: any = await FaxRepository.faxList({ filters: { faxMessageId }, peek: true }, ALICE);
    assert.deepEqual([list.rows[0].failureReason, list.rows[0].failureDetail], ["fax_signaling_error", DETAIL]);
    const again: any = await FaxRepository.sendFax(sendBody({ idempotency_key: "failure-detail-key-01" }), ALICE);
    assert.deepEqual([again.duplicate, again.status, again.failureDetail], [true, "failed", DETAIL]);
    /* ...and in the history, after the reason. */
    const row = ((await FaxRepository.ledger({}, ALICE)) as any).rows[0];
    assert.deepEqual([row.fax_id, row.failure_reason, row.failure_detail], [faxId, "fax_signaling_error", DETAIL]);

    /* A fax that did not fail, or whose carrier said nothing more, has none. */
    const fine: any = await FaxRepository.sendFax(sendBody(), ALICE);
    await FaxRepository.handleWebhook(event("fax.delivered", fine.faxId, { page_count: 7 }), ALICE);
    const bare: any = await FaxRepository.sendFax(sendBody(), ALICE);
    await FaxRepository.handleWebhook(event("fax.failed", bare.faxId, { failure_reason: "user_busy" }), ALICE);
    assert.deepEqual([(await faxRow(fine.faxId)).failureDetail, (await faxRow(bare.faxId)).failureDetail], [null, null]);
    assert.equal((fine as any).failureDetail, null, "the send answer has the field, empty");
});

test("a later event that says nothing does not wipe the carrier's account, and one that says something else does not replace it", async () => {
    const { faxId }: any = await FaxRepository.sendFax(sendBody(), ALICE);
    await FaxRepository.handleWebhook(event("fax.failed", faxId, { failure_reason: "fax_signaling_error", internal_failure_reason: DETAIL }), ALICE);
    for (const later of [
        event("fax.failed", faxId, { failure_reason: "fax_signaling_error" }),
        event("fax.failed", faxId, {}),
        event("fax.failed", faxId, { internal_failure_reason: "" }),
        event("fax.failed", faxId, { internal_failure_reason: null }),
        event("fax.failed", faxId, { internal_failure_reason: "something_else_entirely" }),
        event("fax.sending.started", faxId, { internal_failure_reason: "a straggler's" }),
        event("fax.email.delivered", faxId),
        event("fax.delivered", faxId, { page_count: 7 }),
    ]) {
        await FaxRepository.handleWebhook(later, ALICE);
        assert.deepEqual([(await faxRow(faxId)).status, (await faxRow(faxId)).failureDetail], ["failed", DETAIL]);
    }
});

test("the carrier's account is kept as plain text however it arrives, and not at all when it is not text", async () => {
    const stored = async (internal_failure_reason: unknown) => {
        const { faxId }: any = await FaxRepository.sendFax(sendBody(), ALICE);
        await FaxRepository.handleWebhook(event("fax.failed", faxId, { failure_reason: "x", internal_failure_reason }), ALICE);
        return (await faxRow(faxId)).failureDetail;
    };
    assert.equal(await stored("line one\r\nSet-Cookie: x=1\tcaf\u00e9 \u202e\u0000end"), "line oneSet-Cookie: x=1caf end");
    assert.equal(await stored("d".repeat(5000)), "d".repeat(200));
    for (const notText of [17, true, { $ne: "" }, ["fs_error"], { reason: "fs_error" }, "\r\n", "\u00e9"]) {
        assert.equal(await stored(notText), null, JSON.stringify(notText));
    }
    /* A fax that failed to arrive keeps it too. */
    await FaxRepository.handleWebhook(inbound("fax.failed", "in-detail-1", { failure_reason: "sender_call_dropped", internal_failure_reason: "remote_hangup" }), ALICE);
    assert.equal((await faxRow("in-detail-1")).failureDetail, "remote_hangup");
});

/* --- the document's own name ----------------------------------------------------- */

/* The carrier is called exactly as the first test of this file has it, whatever name is sent. */
const CARRIER_CALL = { apiKey: API_KEY, connectionId: "3061048511446386562", from: ALICE_FAX, to: FAR_END, mediaUrl: docUrl(), storePreview: true, previewFormat: "pdf" };

test("the name of the attached file is what a fax is called; where the document is does not change", async () => {
    const sent: any = await FaxRepository.sendFax(sendBody({ fileName: "Quarterly report (final).pdf", idempotency_key: "file-name-key-0001" }), ALICE);
    assert.equal(sent.fileName, "Quarterly report (final).pdf");
    assert.deepEqual([sent.mediaUrl, sent.storedMediaUrl], [docUrl(), docUrl()]);
    assert.deepEqual({ ...carrierCalls[0] }, CARRIER_CALL);

    const row = await faxRow(sent.faxId);
    assert.deepEqual([row.fileName, row.mediaUrl, row.storedMediaUrl], ["Quarterly report (final).pdf", docUrl(), docUrl()]);
    const list: any = await FaxRepository.faxList({ filters: { faxMessageId: sent.faxMessageId }, peek: true }, ALICE);
    assert.deepEqual([list.rows[0].fileName, list.rows[0].mediaUrl, list.rows[0].storedMediaUrl], ["Quarterly report (final).pdf", docUrl(), docUrl()]);
    /* A duplicate is answered with the fax as it was recorded - whatever name the second request gives. */
    const again: any = await FaxRepository.sendFax(sendBody({ fileName: "Another name.pdf", idempotency_key: "file-name-key-0001" }), ALICE);
    assert.deepEqual([again.duplicate, again.fileName], [true, "Quarterly report (final).pdf"]);

    /* No name sent: the name in the document's address, as it always was. */
    const unnamed: any = await FaxRepository.sendFax(sendBody(), ALICE);
    assert.equal(unnamed.fileName, "contract.pdf");
    /* A received fax is still named by the store that keeps it. */
    await FaxRepository.handleWebhook(inbound("fax.received", "in-name-1", { page_count: 1, media_url: "https://carrier.example/tmp/in-name-1.pdf" }), ALICE);
    assert.equal((await faxRow("in-name-1")).fileName, "inbound-in-name-1.pdf");
});

test("a hostile name is only ever a label: the document's addresses and the carrier call are built without it", async () => {
    const hostile: Array<[unknown, string]> = [
        ["../../etc/passwd", "passwd.pdf"],
        ["..\\..\\windows\\system32\\x.pdf", "x.pdf"],
        ["a\r\nSet-Cookie: x=1.pdf", "aSet-Cookie: x=1.pdf"],
        ["x".repeat(5000), `${"x".repeat(116)}.pdf`],
        ["<img src=x onerror=alert(1)>.pdf", "<img src=x onerror=alert(1)>.pdf"],
        [`https://evil.example/api/media/direct/${OTHER_CO}/fax/theirs.pdf`, "theirs.pdf"],
        [`../${OTHER_CO}/fax/theirs.pdf`, "theirs.pdf"],
        ["invoice\u202efdp.exe", "invoicefdp.exe.pdf"],
        /* Nothing usable: the name in the address. */
        ["", "contract.pdf"], [".pdf", "contract.pdf"], ["....", "contract.pdf"], ["     ", "contract.pdf"], ["/\\/", "contract.pdf"],
        [17, "contract.pdf"], [null, "contract.pdf"], [{ $ne: "" }, "contract.pdf"], [["evil.pdf"], "contract.pdf"],
    ];
    for (const [fileName, expected] of hostile) {
        carrierCalls = [];
        const what = JSON.stringify(fileName).slice(0, 50);
        const sent: any = await FaxRepository.sendFax(sendBody({ fileName }), ALICE);
        assert.equal(sent.fileName, expected, what);
        /* The media address, our own copy's address and the carrier call: the request's mediaUrl, to the character. */
        assert.deepEqual([sent.mediaUrl, sent.storedMediaUrl], [docUrl(), docUrl()], what);
        assert.deepEqual(carrierCalls.map((call) => ({ ...call })), [CARRIER_CALL], what);
        const row = await faxRow(sent.faxId);
        assert.deepEqual([row.fileName, row.mediaUrl, row.storedMediaUrl, row.faxMessageId, row.companyId], [expected, docUrl(), docUrl(), THREAD, ACME], what);
        assert.equal(/[\/\\\u0000-\u001f\u007f\u2028\u2029\u202e]/.test(row.fileName) || row.fileName.length > 120 || row.fileName.startsWith("."), false, what);
    }
    /* The name does not stand in for the check on the document either: another company's is still refused. */
    await rejects(FaxRepository.sendFax(sendBody({ mediaUrl: docUrl(OTHER_CO, "theirs.pdf"), fileName: "contract.pdf" }), ALICE), 422, /does not belong to this account/);
});

/* --- when the whole charge went back ------------------------------------------------ */

test("a failed fax says its charge went back only when there was a charge to go back", async () => {
    /* Charged, and refunded what was taken. */
    const charged: any = await FaxRepository.sendFax(sendBody(), ALICE);
    const refund = await FaxRepository.handleWebhook(event("fax.failed", charged.faxId), ALICE);
    assert.deepEqual(refund.billing, { action: "refund", credits_deducted: 0.02, wallet_deducted: 0.029 });
    assert.equal((await faxRow(charged.faxId)).usageRefunded, true);

    /* Wholly inside the allowance: its pages go back as before, and no money did. */
    const free = await viaAllowance(10);
    assert.deepEqual([free.free, free.charged, await countOf()], [7, 0, 7]);
    const noMoney = await FaxRepository.handleWebhook(event("fax.failed", free.faxId), ALICE);
    assert.deepEqual(noMoney.billing, { action: "none" });
    assert.equal(await countOf(), 0, "the pages are given back");
    assert.deepEqual(await settledAt(free.faxId), [0, 0, 0, 7, true]);
    assert.equal((await faxRow(free.faxId)).usageRefunded, false);

    /* Partly inside it: the part that was paid for went back - all of it. */
    await claim(7, 10);
    const part = await viaAllowance(10);                 /* 3 free, 4 paid for */
    const partRefund = await FaxRepository.handleWebhook(event("fax.failed", part.faxId), ALICE);
    assert.deepEqual(partRefund.billing, { action: "refund", credits_deducted: 0, wallet_deducted: 0.028 });
    assert.equal((await faxRow(part.faxId)).usageRefunded, true);

    /* Never charged and no allowance: nothing to settle, nothing refunded. */
    const never: any = await FaxRepository.sendFax(
        sendBody({ usage_charge_deducted: false, usage_credits_deducted: 0, usage_wallet_deducted: 0, usage_deducted_amount: 0 }), ALICE);
    assert.deepEqual((await FaxRepository.handleWebhook(event("fax.failed", never.faxId), ALICE)).billing, { action: "none" });
    assert.deepEqual([(await faxRow(never.faxId)).usageRefunded, (await faxRow(never.faxId)).usageWebhookFulfilled], [false, false]);

    /* Marked as charged, with nothing in fact taken: there was nothing to give back. */
    const nothingTaken: any = await FaxRepository.sendFax(sendBody({ usage_credits_deducted: 0, usage_wallet_deducted: 0, usage_deducted_amount: 0 }), ALICE);
    assert.deepEqual((await FaxRepository.handleWebhook(event("fax.failed", nothingTaken.faxId), ALICE)).billing, { action: "none" });
    assert.deepEqual([(await faxRow(nothingTaken.faxId)).usageRefunded, (await faxRow(nothingTaken.faxId)).usageWebhookFulfilled], [false, true]);

    /* A fax that failed to ARRIVE refunds nobody. */
    await FaxRepository.handleWebhook(inbound("fax.failed", "in-refund-1"), ALICE);
    assert.equal((await faxRow("in-refund-1")).usageRefunded, false);

    /* The history says the same, and none of them cost anything in the end. */
    const rows = Object.fromEntries(((await FaxRepository.ledger({}, ALICE)) as any).rows.map((row: any) => [row.fax_id, row]));
    assert.deepEqual(
        [charged.faxId, free.faxId, part.faxId, never.faxId, nothingTaken.faxId, "in-refund-1"].map((id) => [rows[id].status, rows[id].refunded, rows[id].cost]),
        [["failed", true, 0], ["failed", false, 0], ["failed", true, 0], ["failed", false, 0], ["failed", false, 0], ["failed", false, 0]],
    );
});

test("the flag and the refund are one decision: whenever a failure is answered with a refund the fax says so, and never otherwise", async () => {
    const cases = [
        { usage_charge_deducted: true, usage_credits_deducted: 0.02, usage_wallet_deducted: 0.029 },
        { usage_charge_deducted: true, usage_credits_deducted: 0.049, usage_wallet_deducted: 0 },
        { usage_charge_deducted: true, usage_credits_deducted: 0, usage_wallet_deducted: 0.049 },
        { usage_charge_deducted: true, usage_credits_deducted: 0, usage_wallet_deducted: 0 },
        { usage_charge_deducted: true, usage_credits_deducted: -1, usage_wallet_deducted: 0 },
        { usage_charge_deducted: true, usage_credits_deducted: -1, usage_wallet_deducted: 0.01 },
        { usage_charge_deducted: false, usage_credits_deducted: 0.02, usage_wallet_deducted: 0.029 },
        { usage_charge_deducted: false, usage_credits_deducted: 0, usage_wallet_deducted: 0, allowance_pages: 7 },
        { usage_charge_deducted: true, usage_credits_deducted: 0, usage_wallet_deducted: 0.028, allowance_pages: 3 },
    ];
    for (const money of cases) {
        const { faxId }: any = await FaxRepository.sendFax(sendBody(money), ALICE);
        const out = await FaxRepository.handleWebhook(event("fax.failed", faxId), ALICE);
        assert.equal((await faxRow(faxId)).usageRefunded, out.billing.action === "refund", JSON.stringify(money));
    }
    /* Delivered - short, long or as asked - is never the whole charge going back. */
    for (const pages of [1, 7, 10]) {
        const { faxId }: any = await FaxRepository.sendFax(sendBody(), ALICE);
        await FaxRepository.handleWebhook(event("fax.delivered", faxId, { page_count: pages }), ALICE);
        assert.equal((await faxRow(faxId)).usageRefunded, false, `${pages} pages`);
    }
});

test("failure events arriving together mark the charge as gone back once, with the one refund", async () => {
    for (let round = 0; round < 10; round += 1) {
        const { faxId }: any = await FaxRepository.sendFax(sendBody(), ALICE);
        const outcomes = await Promise.all(["a", "b", "c"].map((tag) =>
            FaxRepository.handleWebhook(event("fax.failed", faxId, {}, { eventId: `${tag}-flag-${round}` }), ALICE)));
        assert.equal(outcomes.filter((o) => o.billing.action === "refund").length, 1, `round ${round}`);
        assert.equal((await faxRow(faxId)).usageRefunded, true, `round ${round}`);
    }
});

/* --- the carrier's copy of what was sent ------------------------------------------- */

const PREVIEW = "https://carrier.example/previews/fax-preview.pdf";

test("the carrier is asked for a preview only by the boolean true", async () => {
    const { storePreview: _asked, previewFormat: _format, ...plain } = sendBody();
    const asked = async (extra: Record<string, any>) => {
        carrierCalls = [];
        const sent: any = await FaxRepository.sendFax({ ...plain, ...extra }, ALICE);
        return [carrierCalls[0].storePreview, (await faxRow(sent.faxId)).previewRequested];
    };
    assert.deepEqual(await asked({}), [false, false], "absent");
    assert.deepEqual(await asked({ storePreview: false }), [false, false]);
    assert.deepEqual(await asked({ storePreview: "true" }), [false, false], "in quotes it is not the boolean");
    assert.deepEqual(await asked({ storePreview: 1 }), [false, false]);
    assert.deepEqual(await asked({ storePreview: null }), [false, false]);
    assert.deepEqual(await asked({ previewFormat: "pdf" }), [false, false], "a format alone asks for nothing");
    /* A portal built before the composer stopped asking: as it always was. */
    assert.deepEqual(await asked({ storePreview: true, previewFormat: "pdf" }), [true, true]);
});

test("a preview link nobody asked for is not kept, whichever event carries it", async () => {
    const { storePreview: _asked, previewFormat: _format, ...plain } = sendBody();
    const sent: any = await FaxRepository.sendFax(plain, ALICE);
    assert.equal(sent.previewUrl, null);
    for (const [type, extra] of [
        ["fax.media.processed", { preview_url: PREVIEW }],
        ["fax.sending.started", { preview_url: PREVIEW }],
        ["fax.delivered", { page_count: 7, preview_url: PREVIEW }],
        ["fax.delivered", { page_count: 7, preview_url: PREVIEW }],
        ["fax.email.delivered", { preview_url: PREVIEW }],
    ] as Array<[string, Record<string, any>]>) {
        await FaxRepository.handleWebhook(event(type, sent.faxId, extra), ALICE);
        assert.equal((await faxRow(sent.faxId)).previewUrl, null, type);
    }
    const list: any = await FaxRepository.faxList({ filters: { faxMessageId: sent.faxMessageId }, peek: true }, ALICE);
    assert.deepEqual([list.rows[0].status, list.rows[0].previewUrl], ["delivered", null]);
    assert.equal(JSON.stringify(await FaxMessageModel.find({}).lean()).includes(PREVIEW), false);

    /* The same for a send that said "true" in quotes, and for one that failed. */
    const quoted: any = await FaxRepository.sendFax({ ...plain, storePreview: "true" }, ALICE);
    await FaxRepository.handleWebhook(event("fax.failed", quoted.faxId, { preview_url: PREVIEW }), ALICE);
    assert.equal((await faxRow(quoted.faxId)).previewUrl, null);

    /* An event that reaches us before the send is recorded cannot know a preview was asked for: it keeps none. */
    await FaxRepository.handleWebhook(event("fax.sending.started", "fax-not-recorded-yet", { preview_url: PREVIEW }), ALICE);
    assert.equal((await faxRow("fax-not-recorded-yet")).previewUrl, null);
});

test("a preview that was asked for is kept as before, and a received fax's is as it was", async () => {
    const sent: any = await FaxRepository.sendFax(sendBody({ storePreview: true }), ALICE);
    await FaxRepository.handleWebhook(event("fax.delivered", sent.faxId, { page_count: 7, preview_url: PREVIEW }), ALICE);
    assert.equal((await faxRow(sent.faxId)).previewUrl, PREVIEW);
    const list: any = await FaxRepository.faxList({ filters: { faxMessageId: sent.faxMessageId }, peek: true }, ALICE);
    assert.equal(list.rows.find((row: any) => row.faxId === sent.faxId).previewUrl, PREVIEW);
    assert.equal("previewRequested" in list.rows[0], false, "whether one was asked for is our working state, not the portal's");

    await FaxRepository.handleWebhook(inbound("fax.received", "in-preview-1", { page_count: 1, preview_url: PREVIEW }), ALICE);
    assert.equal((await faxRow("in-preview-1")).previewUrl, PREVIEW);
});
