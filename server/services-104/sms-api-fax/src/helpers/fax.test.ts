/**
 * Unit tests for the fax rules. No database, no network:
 *   node --experimental-strip-types src/helpers/fax.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
    carrierPages, checkMediaUrl, claimVerdict, clearsUnread, digitsOf, historyFilter, isFinalStatus,
    isIdempotencyKey, publicApiOrigins, refundFor, settlementFor, shouldAdvance, statusFromEvent,
    threadIdFor, toE164, unreadOf,
} from "./fax.ts";

const COMPANY = "11111111-2222-3333-4444-555555555555";
const ORIGINS = ["https://api.example.test"];
const doc = (path: string) => `https://api.example.test${path}`;

test("numbers are compared on digits and stored with a plus", () => {
    assert.equal(digitsOf("+1 (212) 555-0100"), "12125550100");
    assert.equal(toE164("1 212 555 0100"), "+12125550100");
    assert.equal(toE164(""), "");
    assert.equal(toE164(null), "");
});

test("a thread id is our number then theirs, digits only", () => {
    assert.equal(threadIdFor("+12125550100", "+14155550199"), "12125550100_14155550199");
    /* The portal splits on "_" and reads the id from the address bar, where a
       "+" would come back as a space. */
    assert.equal(threadIdFor("+12125550100", "+14155550199").includes("+"), false);
    assert.equal(threadIdFor("+12125550100", "+14155550199").split("_").length, 2);
});

test("carrier events map to one word each", () => {
    assert.equal(statusFromEvent("fax.queued"), "queued");
    assert.equal(statusFromEvent("fax.media.processed"), "processing");
    assert.equal(statusFromEvent("fax.sending.started"), "sending");
    assert.equal(statusFromEvent("fax.delivered"), "delivered");
    assert.equal(statusFromEvent("fax.receiving.started"), "receiving");
    assert.equal(statusFromEvent("fax.received"), "received");
    assert.equal(statusFromEvent("fax.failed"), "failed");
    assert.equal(statusFromEvent("FAX.DELIVERED"), "delivered");
});

test("an event that says nothing about progress has no status", () => {
    assert.equal(statusFromEvent("fax.email.delivered"), null);
    assert.equal(statusFromEvent(""), null);
    assert.equal(statusFromEvent(undefined), null);
});

test("a fax moves forward", () => {
    assert.equal(shouldAdvance(null, "queued"), true);
    assert.equal(shouldAdvance("queued", "sending"), true);
    assert.equal(shouldAdvance("sending", "delivered"), true);
    assert.equal(shouldAdvance("receiving", "received"), true);
    assert.equal(shouldAdvance("queued", "failed"), true);
});

test("a late event never moves a fax backwards", () => {
    assert.equal(shouldAdvance("sending", "queued"), false);
    assert.equal(shouldAdvance("sending", "processing"), false);
});

test("a finished fax stays finished", () => {
    /* These two are the ones that cost money: a delivered fax flipped to failed
       would be refunded, and a failed one flipped to delivered would not be. */
    assert.equal(shouldAdvance("delivered", "failed"), false);
    assert.equal(shouldAdvance("failed", "delivered"), false);
    assert.equal(shouldAdvance("delivered", "sending"), false);
    assert.equal(shouldAdvance("received", "receiving"), false);
    assert.equal(isFinalStatus("delivered"), true);
    assert.equal(isFinalStatus("received"), true);
    assert.equal(isFinalStatus("failed"), true);
    assert.equal(isFinalStatus("sending"), false);
});

const charged = {
    direction: "outbound", usageChargeDeducted: true, usageWebhookFulfilled: false,
    usageCreditsDeducted: 0.02, usageWalletDeducted: 0.029,
};

test("a charged outbound fax that fails is refunded exactly what was taken", () => {
    assert.deepEqual(refundFor(charged, "failed"), { action: "refund", credits_deducted: 0.02, wallet_deducted: 0.029 });
});

test("nothing is refunded unless the fax failed", () => {
    assert.deepEqual(refundFor(charged, "delivered"), { action: "none" });
    assert.deepEqual(refundFor(charged, "sending"), { action: "none" });
});

test("a fax is never refunded twice, and never refunded what was not charged", () => {
    assert.deepEqual(refundFor({ ...charged, usageWebhookFulfilled: true }, "failed"), { action: "none" });
    assert.deepEqual(refundFor({ ...charged, usageChargeDeducted: false }, "failed"), { action: "none" });
    assert.deepEqual(refundFor({ ...charged, usageCreditsDeducted: 0, usageWalletDeducted: 0 }, "failed"), { action: "none" });
    assert.deepEqual(refundFor(null, "failed"), { action: "none" });
});

test("an inbound fax that fails refunds nobody - nobody was charged", () => {
    assert.deepEqual(refundFor({ ...charged, direction: "inbound" }, "failed"), { action: "none" });
});

test("a negative or junk amount is treated as nothing", () => {
    assert.deepEqual(
        refundFor({ ...charged, usageCreditsDeducted: -5, usageWalletDeducted: 0.01 }, "failed"),
        { action: "refund", credits_deducted: 0, wallet_deducted: 0.01 },
    );
});

/* --- settling by the carrier's page count ---------------------------------- */

/* Seven pages at 0.007 = 0.049, of which credits paid the first 0.02 and the
   wallet the rest. */
const billed = { ...charged, pageCount: 7, faxRate: 0.007 };

test("a failed fax settles exactly as it always refunded: everything, from where it came", () => {
    assert.deepEqual(settlementFor(billed, "failed"), {
        billing: { action: "refund", credits_deducted: 0.02, wallet_deducted: 0.029 },
        settledPages: 0, settledCost: 0,
    });
    /* The carrier's count makes no difference to a fax that did not arrive. */
    assert.deepEqual(settlementFor({ ...billed, carrierPageCount: 3 }, "failed").billing, refundFor(billed, "failed"));
});

test("a delivered fax with the pages that were charged for keeps its charge", () => {
    assert.deepEqual(settlementFor({ ...billed, carrierPageCount: 7 }, "delivered"),
        { billing: { action: "none" }, settledPages: 7, settledCost: 0.049 });
});

test("a delivered fax the carrier gave no page count for keeps its charge", () => {
    for (const unknown of [null, undefined, 0, -2, 1.5, "many"]) {
        assert.deepEqual(settlementFor({ ...billed, carrierPageCount: unknown as any }, "delivered"),
            { billing: { action: "none" }, settledPages: 7, settledCost: 0.049 }, String(unknown));
    }
});

test("fewer pages than charged: the difference goes back, to the wallet first", () => {
    /* 2 pages fewer = 0.014, all of it within what the wallet paid. */
    assert.deepEqual(settlementFor({ ...billed, carrierPageCount: 5 }, "delivered"), {
        billing: { action: "refund", credits_deducted: 0, wallet_deducted: 0.014, reason: "fewer_pages", billed_pages: 7, carrier_pages: 5 },
        settledPages: 5, settledCost: 0.035,
    });
});

test("fewer pages: once the wallet's share is given back the rest comes from credits", () => {
    /* 6 pages fewer = 0.042: the wallet's whole 0.029, then 0.013 of credits. */
    assert.deepEqual(settlementFor({ ...billed, carrierPageCount: 1 }, "delivered"), {
        billing: { action: "refund", credits_deducted: 0.013, wallet_deducted: 0.029, reason: "fewer_pages", billed_pages: 7, carrier_pages: 1 },
        settledPages: 1, settledCost: 0.007,
    });
    /* Paid from the wallet alone, or from credits alone - which is how
       default-api takes a charge today: whole, from one or the other. */
    assert.deepEqual(
        settlementFor({ ...billed, usageCreditsDeducted: 0, usageWalletDeducted: 0.049, carrierPageCount: 1 }, "delivered").billing,
        { action: "refund", credits_deducted: 0, wallet_deducted: 0.042, reason: "fewer_pages", billed_pages: 7, carrier_pages: 1 },
    );
    assert.deepEqual(
        settlementFor({ ...billed, usageCreditsDeducted: 0.049, usageWalletDeducted: 0, carrierPageCount: 6 }, "delivered").billing,
        { action: "refund", credits_deducted: 0.007, wallet_deducted: 0, reason: "fewer_pages", billed_pages: 7, carrier_pages: 6 },
    );
});

test("fewer pages: never more goes back than was taken, from either pot", () => {
    /* The rate on the record says 0.7 is owed for 1 page; 0.049 was taken. */
    const out = settlementFor({ ...billed, faxRate: 0.7, carrierPageCount: 6 }, "delivered");
    assert.deepEqual(out.billing,
        { action: "refund", credits_deducted: 0.02, wallet_deducted: 0.029, reason: "fewer_pages", billed_pages: 7, carrier_pages: 6 });
    assert.equal(out.settledCost, 0);

    /* A pot holding more decimals than we answer in is rounded down, not up. */
    const fine = settlementFor(
        { ...billed, faxRate: 1, usageCreditsDeducted: 0.02006, usageWalletDeducted: 0.02909, carrierPageCount: 1 }, "delivered").billing;
    assert.deepEqual([fine.credits_deducted, fine.wallet_deducted], [0.02, 0.029]);
    assert.ok(fine.credits_deducted! <= 0.02006 && fine.wallet_deducted! <= 0.02909);
});

test("more pages than charged: the difference is still owed", () => {
    assert.deepEqual(settlementFor({ ...billed, carrierPageCount: 10 }, "delivered"), {
        billing: { action: "charge", amount: 0.021, reason: "more_pages", billed_pages: 7, carrier_pages: 10 },
        settledPages: 10, settledCost: 0.07,
    });
});

test("settlement amounts are rounded to four decimal places", () => {
    /* 3 x 0.00333 = 0.00999 */
    assert.equal(settlementFor({ ...billed, faxRate: 0.00333, carrierPageCount: 10 }, "delivered").billing.amount, 0.01);
    /* 0.1 + 0.2 is not 0.3 in binary; the answer must be. */
    const out = settlementFor({ ...billed, pageCount: 3, faxRate: 0.1, usageCreditsDeducted: 0, usageWalletDeducted: 0.3, carrierPageCount: 0 + 2 }, "delivered");
    assert.deepEqual([out.billing.wallet_deducted, out.settledCost], [0.1, 0.2]);
    const more = settlementFor({ ...billed, pageCount: 1, faxRate: 0.1, usageCreditsDeducted: 0, usageWalletDeducted: 0.1, carrierPageCount: 3 }, "delivered");
    assert.deepEqual([more.billing.amount, more.settledCost], [0.2, 0.3]);
});

test("a page difference that is worth nothing moves no money", () => {
    assert.deepEqual(settlementFor({ ...billed, faxRate: 0, carrierPageCount: 9 }, "delivered"),
        { billing: { action: "none" }, settledPages: 9, settledCost: 0.049 });
    assert.deepEqual(settlementFor({ ...billed, faxRate: null, carrierPageCount: 2 }, "delivered").billing, { action: "none" });
    /* Charged, but nothing was actually taken: there is nothing to give back. */
    assert.deepEqual(
        settlementFor({ ...billed, usageCreditsDeducted: 0, usageWalletDeducted: 0, carrierPageCount: 2 }, "delivered").billing,
        { action: "none" });
});

test("only an outbound, charged, unsettled fax that has finished is settled at all", () => {
    const nothing = { billing: { action: "none" }, settledPages: null, settledCost: null };
    const short = { ...billed, carrierPageCount: 5 };
    const long = { ...billed, carrierPageCount: 9 };
    for (const fax of [short, long]) {
        /* The second of the two guards on the money: a record that is already
           settled is worth nothing, whoever asks. */
        assert.deepEqual(settlementFor({ ...fax, usageWebhookFulfilled: true }, "delivered"), nothing);
        assert.deepEqual(settlementFor({ ...fax, usageWebhookFulfilled: true }, "failed"), nothing);
        assert.deepEqual(settlementFor({ ...fax, usageChargeDeducted: false }, "delivered"), nothing);
        assert.deepEqual(settlementFor({ ...fax, direction: "inbound" }, "delivered"), nothing);
        assert.deepEqual(settlementFor(fax, "sending"), nothing);
        assert.deepEqual(settlementFor(fax, "received"), nothing);
    }
    assert.deepEqual(settlementFor(null, "delivered"), nothing);
});

test("no settlement amount is ever negative", () => {
    for (const carrierPageCount of [1, 5, 7, 9, 400]) {
        for (const faxRate of [0, 0.007, 0.7, -3]) {
            for (const [usageCreditsDeducted, usageWalletDeducted] of [[0.02, 0.029], [0, 0.049], [0.049, 0], [-1, -1], [0, 0]]) {
                const out = settlementFor({ ...billed, carrierPageCount, faxRate, usageCreditsDeducted, usageWalletDeducted }, "delivered");
                for (const amount of [out.billing.credits_deducted, out.billing.wallet_deducted, out.billing.amount, out.settledCost]) {
                    assert.ok(amount === undefined || amount >= 0, JSON.stringify(out));
                }
                const back = (out.billing.credits_deducted ?? 0) + (out.billing.wallet_deducted ?? 0);
                assert.ok(back <= Math.max(usageCreditsDeducted, 0) + Math.max(usageWalletDeducted, 0) + 1e-9, JSON.stringify(out));
            }
        }
    }
});

/* --- sending the same fax twice --------------------------------------------- */

test("an idempotency key is 16 to 64 of letters, digits, hyphen and underscore", () => {
    assert.equal(isIdempotencyKey("a".repeat(16)), true);
    assert.equal(isIdempotencyKey("A1b2-C3d4_E5f6-G7h8"), true);
    assert.equal(isIdempotencyKey("0f8fad5b-d9cb-469f-a165-70867728950e"), true);
    assert.equal(isIdempotencyKey("z".repeat(64)), true);
    assert.equal(isIdempotencyKey("a".repeat(15)), false);
    assert.equal(isIdempotencyKey("z".repeat(65)), false);
    assert.equal(isIdempotencyKey("has a space in it!"), false);
    assert.equal(isIdempotencyKey("company:keykeykeykeykey"), false, "a colon would let one key pose as another company's");
    assert.equal(isIdempotencyKey("a".repeat(16) + "\n"), false);
    assert.equal(isIdempotencyKey(""), false);
    assert.equal(isIdempotencyKey(null), false);
    assert.equal(isIdempotencyKey(1234567890123456), false);
    assert.equal(isIdempotencyKey(["a".repeat(16)]), false);
});

const NOW = new Date("2026-10-01T12:00:00Z");
const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1000);
const SAME = { from: "+12125550100", to: "+14155550199" };

test("a key whose fax went answers with that fax", () => {
    assert.equal(claimVerdict({ ...SAME, faxId: "fax-1", claimedAt: ago(1) }, SAME, NOW), "duplicate");
    assert.equal(claimVerdict({ ...SAME, faxId: "fax-1", claimedAt: ago(3600) }, SAME, NOW), "duplicate");
    assert.equal(claimVerdict({ ...SAME, faxId: "fax-1", claimedAt: ago(24 * 3600 - 1) }, SAME, NOW), "duplicate");
});

test("a key that is being sent right now is refused, for two minutes", () => {
    assert.equal(claimVerdict({ ...SAME, faxId: null, claimedAt: ago(0) }, SAME, NOW), "in_flight");
    assert.equal(claimVerdict({ ...SAME, claimedAt: ago(119) }, SAME, NOW), "in_flight");
    /* A clock a little ahead of ours is not a reason to send twice. */
    assert.equal(claimVerdict({ ...SAME, claimedAt: ago(-5) }, SAME, NOW), "in_flight");
});

test("a key held for two minutes with no fax to show is abandoned", () => {
    assert.equal(claimVerdict({ ...SAME, faxId: null, claimedAt: ago(120) }, SAME, NOW), "take_over");
    assert.equal(claimVerdict({ ...SAME, claimedAt: ago(5000) }, SAME, NOW), "take_over");
    assert.equal(claimVerdict({ ...SAME, claimedAt: null }, SAME, NOW), "take_over");
    assert.equal(claimVerdict({ ...SAME, claimedAt: "not a time" }, SAME, NOW), "take_over");
});

test("a key is forgotten after a day, whether or not the database has dropped it", () => {
    assert.equal(claimVerdict({ ...SAME, faxId: "fax-1", claimedAt: ago(24 * 3600) }, SAME, NOW), "take_over");
    assert.equal(claimVerdict({ ...SAME, faxId: "fax-1", claimedAt: ago(90000) }, SAME, NOW), "take_over");
});

test("a key that was used between other numbers is not a duplicate of this fax", () => {
    const theirs = { from: "+12125550111", to: SAME.to };
    assert.equal(claimVerdict({ ...theirs, faxId: "fax-1", claimedAt: ago(10) }, SAME, NOW), "different_fax");
    assert.equal(claimVerdict({ ...theirs, claimedAt: ago(10) }, SAME, NOW), "different_fax");
    assert.equal(claimVerdict({ ...SAME, to: "+14155550000", faxId: "fax-1", claimedAt: ago(10) }, SAME, NOW), "different_fax");
    /* Once it no longer counts, it is free for anybody. */
    assert.equal(claimVerdict({ ...theirs, claimedAt: ago(300) }, SAME, NOW), "take_over");
});

/* --- reading a conversation ------------------------------------------------- */

test("an unread count is a whole number, 0 when there is none", () => {
    assert.equal(unreadOf(3), 3);
    assert.equal(unreadOf(undefined), 0);
    assert.equal(unreadOf(null), 0);
    assert.equal(unreadOf(-1), 0);
    assert.equal(unreadOf("x"), 0);
});

test("the first page of a conversation reads it, unless the caller is only peeking", () => {
    assert.equal(clearsUnread(1, undefined), true);
    assert.equal(clearsUnread(1, false), true);
    assert.equal(clearsUnread(1, true), false);
    assert.equal(clearsUnread(2, undefined), false);
    /* Only the boolean counts: the schema refuses anything else. */
    assert.equal(clearsUnread(1, "true"), true);
});

test("no filter asks for everything", () => {
    assert.deepEqual(historyFilter(undefined), { ok: true, where: {} });
    assert.deepEqual(historyFilter({}), { ok: true, where: {} });
});

test("direction and status filters become query conditions", () => {
    assert.deepEqual(historyFilter({ direction: "outbound" }), { ok: true, where: { direction: "outbound" } });
    assert.deepEqual(historyFilter({ direction: "inbound", status: "received" }), { ok: true, where: { direction: "inbound", status: "received" } });
    assert.deepEqual(historyFilter({ status: "failed" }), { ok: true, where: { status: "failed" } });
    assert.deepEqual(historyFilter({ status: "delivered" }), { ok: true, where: { status: "delivered" } });
});

test("pending is every status that is not final", () => {
    const out = historyFilter({ status: "pending" });
    assert.deepEqual(out, { ok: true, where: { status: { $nin: ["delivered", "received", "failed"] } } });
    /* The same three words isFinalStatus knows, so the two cannot drift apart. */
    for (const status of ["queued", "processing", "sending", "receiving"]) assert.equal(isFinalStatus(status), false);
});

test("any other filter value is refused", () => {
    for (const direction of ["sideways", "", "OUTBOUND", null, 1, { $ne: "inbound" }, ["outbound"]]) {
        assert.deepEqual(historyFilter({ direction }), { ok: false, reason: "Direction must be outbound or inbound" }, JSON.stringify(direction));
    }
    for (const status of ["queued", "sending", "", "Failed", null, 0, { $ne: "failed" }, ["failed"]]) {
        assert.deepEqual(historyFilter({ status }), { ok: false, reason: "Status must be delivered, received, failed or pending" }, JSON.stringify(status));
    }
});

test("this company's own uploaded document may be sent", () => {
    assert.deepEqual(
        checkMediaUrl(doc(`/api/media/direct/${COMPANY}/fax/1727-contract.pdf`), COMPANY, ORIGINS),
        { ok: true, fileName: "1727-contract.pdf" },
    );
    assert.deepEqual(
        checkMediaUrl(doc(`/api/media/direct/${COMPANY}/fax/my%20scan.pdf`), COMPANY, ORIGINS),
        { ok: true, fileName: "my scan.pdf" },
    );
});

test("another company's document may not", () => {
    const other = "99999999-2222-3333-4444-555555555555";
    assert.equal(checkMediaUrl(doc(`/api/media/direct/${other}/fax/secret.pdf`), COMPANY, ORIGINS).ok, false);
});

test("a document from anywhere else may not", () => {
    assert.equal(checkMediaUrl(`https://evil.example/api/media/direct/${COMPANY}/fax/a.pdf`, COMPANY, ORIGINS).ok, false);
    assert.equal(checkMediaUrl(doc(`/api/media/direct/${COMPANY}/recording/a.mp3`), COMPANY, ORIGINS).ok, false);
    assert.equal(checkMediaUrl(doc(`/api/media/${COMPANY}/fax/a.pdf`), COMPANY, ORIGINS).ok, false);
    assert.equal(checkMediaUrl("file:///etc/passwd", COMPANY, ORIGINS).ok, false);
    assert.equal(checkMediaUrl("not a url", COMPANY, ORIGINS).ok, false);
    assert.equal(checkMediaUrl("", COMPANY, ORIGINS).ok, false);
});

test("a path that climbs out of the fax folder may not", () => {
    assert.equal(checkMediaUrl(doc(`/api/media/direct/${COMPANY}/fax/..%2F..%2Fsecret.pdf`), COMPANY, ORIGINS).ok, false);
    assert.equal(checkMediaUrl(doc(`/api/media/direct/${COMPANY}/fax/a/b.pdf`), COMPANY, ORIGINS).ok, false);
    assert.equal(checkMediaUrl(doc(`/api/media/direct/${COMPANY}/fax/%E0%A4%A`), COMPANY, ORIGINS).ok, false);
});

test("with no origin configured the folder rule still holds", () => {
    assert.equal(checkMediaUrl(`https://anywhere.example/api/media/direct/${COMPANY}/fax/a.pdf`, COMPANY, []).ok, true);
    assert.equal(checkMediaUrl(`https://anywhere.example/api/media/direct/other/fax/a.pdf`, COMPANY, []).ok, false);
    assert.equal(checkMediaUrl(`https://anywhere.example/api/media/direct//fax/a.pdf`, "", []).ok, false);
});

test("the public origin comes from the settings the service already has", () => {
    assert.deepEqual(publicApiOrigins({ WEBHOOK_URL: "https://api.example.test/sms/webhook" }), ["https://api.example.test"]);
    assert.deepEqual(
        publicApiOrigins({ PUBLIC_API_URL: "https://a.example", WEBHOOK_URL: "https://b.example/x" }),
        ["https://a.example", "https://b.example"],
    );
    assert.deepEqual(publicApiOrigins({ WEBHOOK_URL: "nonsense" }), []);
    assert.deepEqual(publicApiOrigins({}), []);
});

test("the carrier's page count is a positive whole number or nothing", () => {
    assert.equal(carrierPages(7), 7);
    assert.equal(carrierPages("3"), 3);
    assert.equal(carrierPages(0), null);
    assert.equal(carrierPages(-1), null);
    assert.equal(carrierPages(1.5), null);
    assert.equal(carrierPages(undefined), null);
});
