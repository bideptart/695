/**
 * Unit tests for the fax rules. No database, no network:
 *   node --experimental-strip-types src/helpers/fax.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
    allowanceKey, allowanceSplit, carrierPages, checkAllowanceRequest, checkMediaUrl, checkUsageRequest, claimVerdict,
    clearsUnread, digitsOf, historyFilter, isAllowancePeriod, isFinalStatus, isIdempotencyKey, lineDigits, periodBounds,
    periodOf, publicApiOrigins, refundFor, sendAllowance, settlementFor, shouldAdvance, statusFromEvent, threadIdFor,
    toE164, unreadOf, usageAnswer, usagePipeline,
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
        settledPages: 0, settledCost: 0, settledChargedPages: 0, allowanceReturn: 0,
    });
    /* The carrier's count makes no difference to a fax that did not arrive. */
    assert.deepEqual(settlementFor({ ...billed, carrierPageCount: 3 }, "failed").billing, refundFor(billed, "failed"));
});

test("a delivered fax with the pages that were charged for keeps its charge", () => {
    assert.deepEqual(settlementFor({ ...billed, carrierPageCount: 7 }, "delivered"),
        { billing: { action: "none" }, settledPages: 7, settledCost: 0.049, settledChargedPages: 7, allowanceReturn: 0 });
});

test("a delivered fax the carrier gave no page count for keeps its charge", () => {
    for (const unknown of [null, undefined, 0, -2, 1.5, "many"]) {
        assert.deepEqual(settlementFor({ ...billed, carrierPageCount: unknown as any }, "delivered"),
            { billing: { action: "none" }, settledPages: 7, settledCost: 0.049, settledChargedPages: 7, allowanceReturn: 0 }, String(unknown));
    }
});

test("fewer pages than charged: the difference goes back, to the wallet first", () => {
    /* 2 pages fewer = 0.014, all of it within what the wallet paid. */
    assert.deepEqual(settlementFor({ ...billed, carrierPageCount: 5 }, "delivered"), {
        billing: { action: "refund", credits_deducted: 0, wallet_deducted: 0.014, reason: "fewer_pages", billed_pages: 7, carrier_pages: 5 },
        settledPages: 5, settledCost: 0.035, settledChargedPages: 5, allowanceReturn: 0,
    });
});

test("fewer pages: once the wallet's share is given back the rest comes from credits", () => {
    /* 6 pages fewer = 0.042: the wallet's whole 0.029, then 0.013 of credits. */
    assert.deepEqual(settlementFor({ ...billed, carrierPageCount: 1 }, "delivered"), {
        billing: { action: "refund", credits_deducted: 0.013, wallet_deducted: 0.029, reason: "fewer_pages", billed_pages: 7, carrier_pages: 1 },
        settledPages: 1, settledCost: 0.007, settledChargedPages: 1, allowanceReturn: 0,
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
        settledPages: 10, settledCost: 0.07, settledChargedPages: 10, allowanceReturn: 0,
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
    /* Nine pages went and seven were paid for: the two extra cost nothing at this rate. */
    assert.deepEqual(settlementFor({ ...billed, faxRate: 0, carrierPageCount: 9 }, "delivered"),
        { billing: { action: "none" }, settledPages: 9, settledCost: 0.049, settledChargedPages: 7, allowanceReturn: 0 });
    assert.deepEqual(settlementFor({ ...billed, faxRate: null, carrierPageCount: 2 }, "delivered").billing, { action: "none" });
    /* Charged, but nothing was actually taken: there is nothing to give back. */
    assert.deepEqual(
        settlementFor({ ...billed, usageCreditsDeducted: 0, usageWalletDeducted: 0, carrierPageCount: 2 }, "delivered").billing,
        { action: "none" });
});

test("only an outbound, charged, unsettled fax that has finished is settled at all", () => {
    const nothing = { billing: { action: "none" }, settledPages: null, settledCost: null, settledChargedPages: null, allowanceReturn: 0 };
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

/* --- settling a fax that used the line's allowance --------------------------- */

/* Seven pages: three came out of the allowance and four were paid for, at
   0.007 = 0.028 - credits paid the first 0.01 and the wallet the rest. */
const partly = { ...billed, allowancePages: 3, usageCreditsDeducted: 0.01, usageWalletDeducted: 0.018 };
/* Seven pages, all of them inside the allowance: nothing was charged. */
const allFree = {
    direction: "outbound", usageChargeDeducted: false, usageWebhookFulfilled: false,
    usageCreditsDeducted: 0, usageWalletDeducted: 0, pageCount: 7, faxRate: 0.007, allowancePages: 7,
};
const none = { action: "none" };

test("a failed fax gives back every allowance page, and the money as it always did", () => {
    assert.deepEqual(settlementFor(partly, "failed"), {
        billing: { action: "refund", credits_deducted: 0.01, wallet_deducted: 0.018 },
        settledPages: 0, settledCost: 0, settledChargedPages: 0, allowanceReturn: 3,
    });
    /* The carrier's count makes no difference to a fax that did not arrive. */
    assert.equal(settlementFor({ ...partly, carrierPageCount: 2 }, "failed").allowanceReturn, 3);
});

test("a fax wholly inside the allowance is settled too, though no money moves", () => {
    assert.deepEqual(settlementFor(allFree, "failed"),
        { billing: none, settledPages: 0, settledCost: 0, settledChargedPages: 0, allowanceReturn: 7 });
    for (const carrierPageCount of [7, null, undefined]) {
        assert.deepEqual(settlementFor({ ...allFree, carrierPageCount }, "delivered"),
            { billing: none, settledPages: 7, settledCost: 0, settledChargedPages: 0, allowanceReturn: 0 }, String(carrierPageCount));
    }
    /* `usage_charge_deducted` absent is the same as false. */
    const { usageChargeDeducted, ...unsaid } = allFree;
    assert.equal(settlementFor(unsaid, "failed").allowanceReturn, 7);
    /* Money on the record of a fax that was not charged is not money that was taken. */
    assert.deepEqual(
        settlementFor({ ...allFree, usageCreditsDeducted: 5, usageWalletDeducted: 5, carrierPageCount: 2 }, "delivered"),
        { billing: none, settledPages: 2, settledCost: 0, settledChargedPages: 0, allowanceReturn: 5 });
});

test("a delivered fax with the pages that were asked for keeps its charge and its allowance pages", () => {
    assert.deepEqual(settlementFor({ ...partly, carrierPageCount: 7 }, "delivered"),
        { billing: none, settledPages: 7, settledCost: 0.028, settledChargedPages: 4, allowanceReturn: 0 });
    assert.deepEqual(settlementFor(partly, "delivered"),
        { billing: none, settledPages: 7, settledCost: 0.028, settledChargedPages: 4, allowanceReturn: 0 });
});

test("fewer pages: the missing ones come off the charged pages first", () => {
    /* 2 missing, 4 were charged: both are charged pages. 2 x 0.007 back, and the allowance keeps its 3. */
    assert.deepEqual(settlementFor({ ...partly, carrierPageCount: 5 }, "delivered"), {
        billing: { action: "refund", credits_deducted: 0, wallet_deducted: 0.014, reason: "fewer_pages", billed_pages: 7, carrier_pages: 5 },
        settledPages: 5, settledCost: 0.014, settledChargedPages: 2, allowanceReturn: 0,
    });
    /* 4 missing: every charged page, and no allowance page yet. */
    assert.deepEqual(settlementFor({ ...partly, carrierPageCount: 3 }, "delivered"), {
        billing: { action: "refund", credits_deducted: 0.01, wallet_deducted: 0.018, reason: "fewer_pages", billed_pages: 7, carrier_pages: 3 },
        settledPages: 3, settledCost: 0, settledChargedPages: 0, allowanceReturn: 0,
    });
});

test("fewer pages: what is still missing once the charged pages are gone goes back to the allowance", () => {
    /* 6 missing: the 4 charged pages are refunded, the other 2 are given back. */
    assert.deepEqual(settlementFor({ ...partly, carrierPageCount: 1 }, "delivered"), {
        billing: { action: "refund", credits_deducted: 0.01, wallet_deducted: 0.018, reason: "fewer_pages", billed_pages: 7, carrier_pages: 1 },
        settledPages: 1, settledCost: 0, settledChargedPages: 0, allowanceReturn: 2,
    });
    /* Nothing was charged, so every missing page is an allowance page. */
    assert.deepEqual(settlementFor({ ...allFree, carrierPageCount: 4 }, "delivered"),
        { billing: none, settledPages: 4, settledCost: 0, settledChargedPages: 0, allowanceReturn: 3 });
});

test("fewer pages: when no charged page is left, exactly what was taken goes back", () => {
    /* The rate on the record would make it 4 x 0.006 = 0.024; 0.028 was taken. */
    const out = settlementFor({ ...partly, faxRate: 0.006, carrierPageCount: 3 }, "delivered");
    assert.deepEqual([out.billing.credits_deducted, out.billing.wallet_deducted, out.settledCost], [0.01, 0.018, 0]);
    /* While a charged page is left it is still rate x pages. */
    const part = settlementFor({ ...partly, faxRate: 0.006, carrierPageCount: 4 }, "delivered");
    assert.deepEqual([part.billing.credits_deducted, part.billing.wallet_deducted, part.settledCost], [0, 0.018, 0.01]);
});

test("more pages: the extra ones are charged, and none of them is put on the allowance", () => {
    assert.deepEqual(settlementFor({ ...partly, carrierPageCount: 10 }, "delivered"), {
        billing: { action: "charge", amount: 0.021, reason: "more_pages", billed_pages: 7, carrier_pages: 10 },
        settledPages: 10, settledCost: 0.049, settledChargedPages: 7, allowanceReturn: 0,
    });
    /* Even a fax that was wholly inside the allowance, and so was never charged. */
    assert.deepEqual(settlementFor({ ...allFree, carrierPageCount: 9 }, "delivered"), {
        billing: { action: "charge", amount: 0.014, reason: "more_pages", billed_pages: 7, carrier_pages: 9 },
        settledPages: 9, settledCost: 0.014, settledChargedPages: 2, allowanceReturn: 0,
    });
    /* With no rate on the record there is nothing to charge them at. */
    assert.deepEqual(settlementFor({ ...allFree, faxRate: 0, carrierPageCount: 9 }, "delivered"),
        { billing: none, settledPages: 9, settledCost: 0, settledChargedPages: 0, allowanceReturn: 0 });
});

test("a fax that is already settled gives no page back, whoever asks", () => {
    const nothing = { billing: none, settledPages: null, settledCost: null, settledChargedPages: null, allowanceReturn: 0 };
    for (const fax of [partly, allFree]) {
        assert.deepEqual(settlementFor({ ...fax, usageWebhookFulfilled: true }, "failed"), nothing);
        assert.deepEqual(settlementFor({ ...fax, usageWebhookFulfilled: true, carrierPageCount: 1 }, "delivered"), nothing);
        assert.deepEqual(settlementFor({ ...fax, direction: "inbound" }, "failed"), nothing);
        assert.deepEqual(settlementFor(fax, "sending"), nothing);
    }
});

test("allowance pages are a whole number, and never more than the fax has pages", () => {
    assert.equal(settlementFor({ ...allFree, allowancePages: 99 }, "failed").allowanceReturn, 7);
    for (const junk of [0, -3, 1.5, "x", null, undefined, NaN]) {
        /* Not charged and no allowance pages: there is nothing to settle. */
        assert.equal(settlementFor({ ...allFree, allowancePages: junk as any }, "failed").settledPages, null, String(junk));
        assert.equal(settlementFor({ ...partly, allowancePages: junk as any }, "failed").allowanceReturn, 0, String(junk));
    }
});

test("whatever the carrier counted, pages and money add up", () => {
    for (let pageCount = 1; pageCount <= 9; pageCount += 1) {
        for (let allowancePages = 0; allowancePages <= pageCount; allowancePages += 1) {
            for (let carrierPageCount = 1; carrierPageCount <= 12; carrierPageCount += 1) {
                const beyond = pageCount - allowancePages;
                const taken = Math.round(beyond * 0.007 * 10000) / 10000;
                const fax = {
                    direction: "outbound", usageChargeDeducted: beyond > 0, usageWebhookFulfilled: false,
                    usageCreditsDeducted: 0, usageWalletDeducted: taken, pageCount, allowancePages, faxRate: 0.007, carrierPageCount,
                };
                const out = settlementFor(fax, "delivered");
                const say = JSON.stringify({ fax, out });
                assert.equal(out.settledPages, carrierPageCount, say);
                assert.ok(out.allowanceReturn >= 0 && out.allowanceReturn <= allowancePages, say);
                const back = (out.billing.credits_deducted ?? 0) + (out.billing.wallet_deducted ?? 0);
                assert.ok(back <= taken + 1e-9, say);
                if (carrierPageCount >= pageCount) {
                    assert.equal(out.allowanceReturn, 0, say);
                    assert.notEqual(out.billing.action, "refund", say);
                } else {
                    /* Every page that went is either an allowance page still
                       standing or a page still paid for - none is both, none is neither. */
                    assert.equal((allowancePages - out.allowanceReturn) + out.settledChargedPages!, carrierPageCount, say);
                    /* No allowance page goes back while a charged page is left. */
                    if (out.allowanceReturn > 0) assert.equal(out.settledChargedPages, 0, say);
                    assert.notEqual(out.billing.action, "charge", say);
                }
                /* A failure gives back the lot. */
                assert.equal(settlementFor(fax, "failed").allowanceReturn, allowancePages, say);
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

/* --- the page allowance ------------------------------------------------------- */

test("a period is a calendar month in UTC", () => {
    assert.equal(periodOf(new Date("2026-10-31T23:59:59.999Z")), "2026-10");
    assert.equal(periodOf(new Date("2026-11-01T00:00:00.000Z")), "2026-11");
    /* Half past one on the 1st of November, five hours east of Greenwich, is still October. */
    assert.equal(periodOf(new Date("2026-11-01T01:30:00+05:00")), "2026-10");
    assert.equal(periodOf(Date.UTC(2027, 0, 1)), "2027-01");

    for (const good of ["2026-10", "2026-01", "2026-12", "1999-09"]) assert.equal(isAllowancePeriod(good), true, good);
    for (const bad of ["2026-13", "2026-00", "2026-1", "26-10", "2026-10-01", "2026/10", " 2026-10", "2026-10\n", "", null, undefined, 202610, { $ne: "" }]) {
        assert.equal(isAllowancePeriod(bad), false, JSON.stringify(bad));
    }
});

test("a period runs from the first moment of its month to the first of the next", () => {
    assert.deepEqual(periodBounds("2026-10"), { start: new Date("2026-10-01T00:00:00Z"), end: new Date("2026-11-01T00:00:00Z") });
    assert.deepEqual(periodBounds("2026-12"), { start: new Date("2026-12-01T00:00:00Z"), end: new Date("2027-01-01T00:00:00Z") });
    assert.deepEqual(periodBounds("2024-02").end, new Date("2024-03-01T00:00:00Z"));
});

test("a line is named by its number, with or without the plus", () => {
    assert.equal(lineDigits("+12125550100"), "12125550100");
    assert.equal(lineDigits("12125550100"), "12125550100");
    assert.equal(lineDigits(12125550100), "12125550100");
    assert.equal(lineDigits(" +12125550100 "), "12125550100");
    for (const bad of ["", "1234", "+1 (212) 555-0100", "12125550100x", "++12125550100", "1".repeat(21), null, undefined, 0, -12125550100, 1.5, true, { $ne: "" }, ["12125550100"]]) {
        assert.equal(lineDigits(bad), "", JSON.stringify(bad));
    }
});

test("a count's id is its company, line and month, and no two can share one", () => {
    assert.equal(allowanceKey(COMPANY, "12125550100", "2026-10"), `${COMPANY}:12125550100:2026-10`);
    assert.notEqual(allowanceKey(COMPANY, "12125550100", "2026-10"), allowanceKey(COMPANY, "12125550100", "2026-11"));
    assert.notEqual(allowanceKey(COMPANY, "12125550100", "2026-10"), allowanceKey(COMPANY, "12125550101", "2026-10"));
    assert.notEqual(allowanceKey(COMPANY, "12125550100", "2026-10"), allowanceKey("other", "12125550100", "2026-10"));
});

test("a claim takes free pages while there is room, and the rest is charged", () => {
    assert.deepEqual(allowanceSplit(3, 10, 0), { free: 3, charged: 0, used: 3, remaining: 7 });
    assert.deepEqual(allowanceSplit(3, 10, 7), { free: 3, charged: 0, used: 10, remaining: 0 });
    assert.deepEqual(allowanceSplit(3, 10, 8), { free: 2, charged: 1, used: 10, remaining: 0 });
    assert.deepEqual(allowanceSplit(3, 10, 10), { free: 0, charged: 3, used: 10, remaining: 0 });
    assert.deepEqual(allowanceSplit(1000, 10, 0), { free: 10, charged: 990, used: 10, remaining: 0 });
});

test("with no allowance every page is charged", () => {
    assert.deepEqual(allowanceSplit(3, 0, 0), { free: 0, charged: 3, used: 0, remaining: 0 });
    /* A count left from when the line had an allowance is reported, not changed. */
    assert.deepEqual(allowanceSplit(3, 0, 6), { free: 0, charged: 3, used: 6, remaining: 0 });
});

test("a line already over its allowance gets nothing free and keeps its count", () => {
    /* The allowance was 20 when 14 pages were taken; it is 10 now. */
    assert.deepEqual(allowanceSplit(3, 10, 14), { free: 0, charged: 3, used: 14, remaining: 0 });
    assert.deepEqual(allowanceSplit(3, 10, -4), { free: 3, charged: 0, used: 3, remaining: 7 });
});

test("a claim never hands out a page the line does not have", () => {
    for (let included = 0; included <= 6; included += 1) {
        for (let before = 0; before <= 8; before += 1) {
            for (let pages = 1; pages <= 8; pages += 1) {
                const out = allowanceSplit(pages, included, before);
                const say = JSON.stringify({ pages, included, before, out });
                assert.equal(out.free + out.charged, pages, say);
                assert.ok(out.free >= 0 && out.charged >= 0, say);
                assert.equal(out.used, before + out.free, say);
                assert.ok(out.used <= Math.max(included, before), say);
                assert.equal(out.remaining, Math.max(included - out.used, 0), say);
            }
        }
    }
});

const AT = new Date("2026-10-15T09:00:00Z");

test("a claim names a line, 1 to 1000 pages and how many the line includes", () => {
    assert.deepEqual(checkAllowanceRequest({ line: "+12125550100", pages: 7, included: 1000 }, "claim", AT),
        { ok: true, line: "12125550100", pages: 7, included: 1000, period: "2026-10" });
    assert.deepEqual(checkAllowanceRequest({ line: 12125550100, pages: 1000, included: 5, period: "2026-09" }, "claim", AT),
        { ok: true, line: "12125550100", pages: 1000, included: 5, period: "2026-09" });
    /* Figures read out of somebody's JSON may be in quotes. */
    assert.deepEqual(checkAllowanceRequest({ line: "12125550100", pages: "7", included: "1000" }, "claim", AT),
        { ok: true, line: "12125550100", pages: 7, included: 1000, period: "2026-10" });
});

test("a claim with no `included` is for a line with no allowance", () => {
    for (const included of [undefined, null, 0, "0"]) {
        const out = checkAllowanceRequest({ line: "12125550100", pages: 2, included }, "claim", AT);
        assert.deepEqual(out, { ok: true, line: "12125550100", pages: 2, included: 0, period: "2026-10" }, JSON.stringify(included));
    }
});

test("a claim that is not well formed is refused, with the field named", () => {
    const base = { line: "12125550100", pages: 2, included: 10, period: "2026-10" };
    const refused = (change: Record<string, unknown>, reason: string, kind: "claim" | "release" = "claim") =>
        assert.deepEqual(checkAllowanceRequest({ ...base, ...change }, kind, AT), { ok: false, reason }, JSON.stringify(change));
    for (const line of [undefined, null, "", "abc", "123", { $gt: "" }]) refused({ line }, "Line must be a fax number");
    for (const pages of [undefined, null, 0, -1, 1001, 1.5, "two", "", true, [2], { $gt: 0 }]) {
        refused({ pages }, "Pages must be a whole number from 1 to 1000");
        refused({ pages }, "Pages must be a whole number from 1 to 1000", "release");
    }
    for (const included of [-1, 2.5, "many", "", true, [10], Infinity]) refused({ included }, "Included pages must be a whole number, 0 or more");
    for (const period of ["2026-13", "October", "", 202610, ["2026-10"], { $ne: "" }]) {
        refused({ period }, "Period must be a month, as YYYY-MM");
        refused({ period }, "Period must be a month, as YYYY-MM", "release");
    }
    assert.deepEqual(checkAllowanceRequest(null, "claim", AT), { ok: false, reason: "Line must be a fax number" });
});

test("a give-back must say which month it gives back to, and takes no notice of `included`", () => {
    assert.deepEqual(checkAllowanceRequest({ line: "+12125550100", pages: 3, period: "2026-09", included: "junk" }, "release", AT),
        { ok: true, line: "12125550100", pages: 3, included: 0, period: "2026-09" });
    for (const period of [undefined, null]) {
        assert.deepEqual(checkAllowanceRequest({ line: "+12125550100", pages: 3, period }, "release", AT),
            { ok: false, reason: "Period must be a month, as YYYY-MM" });
    }
});

test("a send says how many of its pages came out of the allowance, and for which month", () => {
    assert.deepEqual(sendAllowance({ pageCount: 7, allowance_pages: 3, allowance_period: "2026-09" }, AT), { ok: true, pages: 3, period: "2026-09" });
    assert.deepEqual(sendAllowance({ pageCount: 7, allowance_pages: 7, allowance_period: "2026-10" }, AT), { ok: true, pages: 7, period: "2026-10" });
    assert.deepEqual(sendAllowance({ pageCount: 7, allowance_pages: "3", allowance_period: "2026-10" }, AT), { ok: true, pages: 3, period: "2026-10" });
    /* Pages with no month are this month's, as a claim with no month is. */
    assert.deepEqual(sendAllowance({ pageCount: 7, allowance_pages: 3 }, AT), { ok: true, pages: 3, period: "2026-10" });
    /* A month with no pages is kept: it is the month the fax is counted in. */
    assert.deepEqual(sendAllowance({ pageCount: 7, allowance_pages: 0, allowance_period: "2026-09" }, AT), { ok: true, pages: 0, period: "2026-09" });
});

test("a send that says nothing about the allowance has nothing to do with it", () => {
    assert.deepEqual(sendAllowance({ pageCount: 7 }, AT), { ok: true, pages: 0, period: null });
    assert.deepEqual(sendAllowance({ pageCount: 7, allowance_pages: null, allowance_period: null }, AT), { ok: true, pages: 0, period: null });
    assert.deepEqual(sendAllowance({ pageCount: 7, allowance_pages: 0 }, AT), { ok: true, pages: 0, period: null });
    assert.deepEqual(sendAllowance(undefined, AT), { ok: true, pages: 0, period: null });
});

test("a send cannot claim more allowance pages than it has pages, or a month that is not one", () => {
    for (const allowance_pages of [8, 1000, -1, 1.5, "three", "", true, [3], { $gt: 0 }]) {
        assert.deepEqual(sendAllowance({ pageCount: 7, allowance_pages, allowance_period: "2026-10" }, AT),
            { ok: false, reason: "Allowance pages must be a whole number from 0 to the page count" }, JSON.stringify(allowance_pages));
    }
    assert.equal(sendAllowance({ allowance_pages: 1 }, AT).ok, false, "no page count, no allowance pages");
    for (const allowance_period of ["2026-13", "now", "", 202610, { $ne: "" }]) {
        assert.deepEqual(sendAllowance({ pageCount: 7, allowance_pages: 3, allowance_period }, AT),
            { ok: false, reason: "Allowance period must be a month, as YYYY-MM" }, JSON.stringify(allowance_period));
    }
});

/* --- what a line used in a month ----------------------------------------------- */

test("a usage question names its lines, and this month when it names none", () => {
    assert.deepEqual(checkUsageRequest({ lines: ["+12125550100", 12125550111] }, AT), {
        ok: true, period: "2026-10",
        lines: [{ asked: "+12125550100", digits: "12125550100" }, { asked: 12125550111, digits: "12125550111" }],
    });
    assert.deepEqual(checkUsageRequest({ lines: [], period: "2026-09" }, AT), { ok: true, period: "2026-09", lines: [] });
    /* Asked twice, answered twice: the answer is in the order of the question. */
    const twice = checkUsageRequest({ lines: ["12125550100", "+12125550100"] }, AT);
    assert.equal(twice.ok === true && twice.lines.length, 2);
});

test("a usage question that is not well formed is refused", () => {
    const lines = "Lines must be a list of up to 1000 fax numbers";
    for (const bad of [undefined, null, "12125550100", { 0: "12125550100" }, ["12125550100", "nope"], [null], [["12125550100"]], [{ $ne: "" }]]) {
        assert.deepEqual(checkUsageRequest({ lines: bad }, AT), { ok: false, reason: lines }, JSON.stringify(bad));
    }
    assert.deepEqual(checkUsageRequest({ lines: new Array(1001).fill("12125550100") }, AT), { ok: false, reason: lines });
    assert.equal(checkUsageRequest({ lines: new Array(1000).fill("12125550100") }, AT).ok, true);
    for (const period of ["2026-13", "", 202610, { $ne: "" }]) {
        assert.deepEqual(checkUsageRequest({ lines: [], period }, AT), { ok: false, reason: "Period must be a month, as YYYY-MM" });
    }
});

test("the usage question to the database is one, about this company's faxes and counts only", () => {
    const pipeline: any[] = usagePipeline(COMPANY, ["12125550100", "12125550111"], "2026-10", "fax_allowances");
    assert.deepEqual(pipeline.map((stage) => Object.keys(stage)[0]), ["$match", "$group", "$unionWith"]);
    const match = pipeline[0].$match;
    assert.equal(match.companyId, COMPANY);
    assert.equal(match.direction, "outbound");
    assert.deepEqual(match.status, { $ne: "failed" });
    assert.deepEqual(match.localNumber, { $in: ["+12125550100", "+12125550111"] });
    /* The month itself, exactly, for a fax that names none; a day either side only to narrow the search. */
    assert.deepEqual(match.$or, [
        { allowancePeriod: "2026-10" },
        { allowancePeriod: null, createdAt: { $gte: new Date("2026-10-01T00:00:00Z"), $lt: new Date("2026-11-01T00:00:00Z") } },
    ]);
    assert.deepEqual(match.createdAt, { $gte: new Date("2026-09-30T00:00:00Z"), $lt: new Date("2026-11-02T00:00:00Z") });
    assert.equal(pipeline[1].$group._id, "$localNumber");
    assert.equal(pipeline[2].$unionWith.coll, "fax_allowances");
    assert.deepEqual(pipeline[2].$unionWith.pipeline[0],
        { $match: { _id: { $in: [`${COMPANY}:12125550100:2026-10`, `${COMPANY}:12125550111:2026-10`] } } });
});

test("a usage answer has a row for every line asked about, in that order, with zeros for one that sent nothing", () => {
    const asked = [
        { asked: "+12125550111", digits: "12125550111" },
        { asked: 12125550100, digits: "12125550100" },
        { asked: "12125550122", digits: "12125550122" },
    ];
    const rows = [
        { _id: "+12125550100", faxes: 3, pages: 12, charged_pages: 5, cost: 0.1 + 0.2 },
        { _id: `${COMPANY}:12125550100:2026-10`, used: 7 },
        { _id: `${COMPANY}:12125550111:2026-10`, used: 2 },
        /* Rows nobody asked for - another month's count, another line's faxes - are not answers. */
        { _id: `${COMPANY}:12125550111:2026-09`, used: 900 },
        { _id: "+19995550000", faxes: 50, pages: 50, charged_pages: 50, cost: 50 },
    ];
    assert.deepEqual(usageAnswer(COMPANY, "2026-10", asked, rows), [
        { line: "+12125550111", used: 2, faxes: 0, pages: 0, charged_pages: 0, cost: 0 },
        { line: 12125550100, used: 7, faxes: 3, pages: 12, charged_pages: 5, cost: 0.3 },
        { line: "12125550122", used: 0, faxes: 0, pages: 0, charged_pages: 0, cost: 0 },
    ]);
    assert.deepEqual(usageAnswer(COMPANY, "2026-10", [], rows), []);
});
