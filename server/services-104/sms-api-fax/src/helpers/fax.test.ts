/**
 * Unit tests for the fax rules. No database, no network:
 *   node --experimental-strip-types src/helpers/fax.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
    allowanceKey, allowanceSplit, carrierPages, checkAllowanceRequest, checkLedgerRequest, checkMediaUrl, checkUsageRequest,
    claimVerdict, clearsUnread, digitsOf, faxPages, historyFilter, isAllowancePeriod, isFinalStatus, isIdempotencyKey,
    asksForPreview, cleanFailureDetail, cleanFileName, keepsPreview, refundedInFull,
    isLedgerDate, ledgerAnswer, ledgerPipeline, ledgerRow, lineDigits, periodBounds, periodOf, publicApiOrigins, refundFor,
    sendAllowance, sendBodyWithCarrier, settlementFor, shouldAdvance, statusFromEvent, threadIdFor, toE164, unreadOf, usageAnswer,
    usagePipeline, FAX_CARRIER_HEADER,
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

/* --- what the carrier said went wrong ------------------------------------------ */

test("the carrier's own account of a failure is kept as plain text, 200 characters at most", () => {
    assert.equal(cleanFailureDetail("fs_fax_diconnected_after_permitted_retries"), "fs_fax_diconnected_after_permitted_retries");
    assert.equal(cleanFailureDetail("  Remote side hung up (cause 16).  "), "Remote side hung up (cause 16).");
    /* Control characters, line breaks and anything outside ASCII are taken out, not swapped for something else. */
    assert.equal(cleanFailureDetail("line one\r\nSet-Cookie: x=1\tend\u0000\u001b[31m"), "line oneSet-Cookie: x=1end[31m");
    assert.equal(cleanFailureDetail("caf\u00e9 \u202egnp.exe \ud83d\ude00 \u2028ok\u007f"), "caf gnp.exe  ok");
    const long = cleanFailureDetail("x".repeat(5000))!;
    assert.deepEqual([long.length, long], [200, "x".repeat(200)]);
    /* The cut does not leave a space hanging at the end. */
    assert.equal(cleanFailureDetail(`${"y".repeat(199)} and more`), "y".repeat(199));
    for (const out of ["a\r\nb", "x".repeat(5000), "\u00e9t\u00e9"]) assert.match(cleanFailureDetail(out)!, /^[\x20-\x7E]{1,200}$/);
});

test("anything that is not text, or has nothing left once cleaned, is no detail at all", () => {
    for (const nothing of ["", "   ", "\r\n\t", "\u00e9\u00e8", "\ud83d\ude00", null, undefined, 0, 17, true, {}, { reason: "x" }, ["fs_error"], { toString: () => "fs_error" }]) {
        assert.equal(cleanFailureDetail(nothing), null, JSON.stringify(nothing));
    }
});

/* --- the document's own name ----------------------------------------------------- */

test("the name of the attached file is kept as a label, and ends .pdf", () => {
    assert.equal(cleanFileName("Quarterly report.pdf"), "Quarterly report.pdf");
    assert.equal(cleanFileName("  Scan 12.PDF  "), "Scan 12.pdf");
    assert.equal(cleanFileName("report"), "report.pdf");
    assert.equal(cleanFileName("report.docx"), "report.docx.pdf");
    assert.equal(cleanFileName("r\u00e9sum\u00e9 (final) \u2013 v2.pdf"), "r\u00e9sum\u00e9 (final) \u2013 v2.pdf");
    assert.equal(cleanFileName("\u5408\u540c.pdf"), "\u5408\u540c.pdf");
    /* Only the file's own name, wherever a browser or a person says it was. */
    assert.equal(cleanFileName("C:\\fakepath\\Invoice (final).pdf"), "Invoice (final).pdf");
    assert.equal(cleanFileName("/home/alice/faxes/contract.pdf"), "contract.pdf");
    assert.equal(cleanFileName("..hidden.pdf"), "hidden.pdf");
    assert.equal(cleanFileName(". . name.pdf"), "name.pdf");
});

test("a hostile name is made harmless to keep and to show: no path, nothing unseen, no leading dot, 120 characters", () => {
    const cases: Array<[unknown, string | null]> = [
        ["../../etc/passwd", "passwd.pdf"],
        ["..\\..\\windows\\system32\\x.pdf", "x.pdf"],
        ["..%2F..%2Fetc%2Fpasswd", "%2F..%2Fetc%2Fpasswd.pdf"],
        ["a\r\nSet-Cookie: x=1.pdf", "aSet-Cookie: x=1.pdf"],
        ["tab\there\u0000nul\u001b[0m.pdf", "tabherenul[0m.pdf"],
        /* Not escaped: the portal draws it as text, and an escape would be shown as one. */
        ["<img src=x onerror=alert(1)>.pdf", "<img src=x onerror=alert(1)>.pdf"],
        ["\"quoted\" & 'single'.pdf", "\"quoted\" & 'single'.pdf"],
        /* A right-to-left override that would make `fdp.exe` read as `exe.pdf`, and a zero-width space. */
        ["invoice\u202efdp.exe", "invoicefdp.exe.pdf"],
        ["a\u200bb\u2028c\u2029d.pdf", "abcd.pdf"],
        ["x".repeat(5000), `${"x".repeat(116)}.pdf`],
        [`${"y".repeat(5000)}.pdf`, `${"y".repeat(116)}.pdf`],
        [`${"z".repeat(200)}.PDF`, `${"z".repeat(116)}.pdf`],
        /* Nothing usable: the caller falls back to the name in the document's address. */
        ["", null], [".pdf", null], ["....", null], ["   ", null], ["..pdf", null], [". . .", null], ["/", null], ["\\\\", null], ["../..", null],
        ["\r\n", null], ["\u200b.pdf", null], [undefined, null], [null, null], [17, null], [true, null], [{}, null], [["a.pdf"], null],
        [{ toString: () => "a.pdf" }, null],
    ];
    for (const [sent, expected] of cases) {
        const out = cleanFileName(sent);
        assert.equal(out, expected, JSON.stringify(sent)?.slice(0, 60));
        if (out === null) continue;
        assert.ok(out.length <= 120, `${out.length} characters`);
        assert.equal(/[\/\\]/.test(out), false, "a path separator");
        assert.equal(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e]/.test(out), false, "a control character");
        assert.equal(/^[.\s]/.test(out), false, "a leading dot or space");
        assert.equal(out.endsWith(".pdf"), true);
        /* Cleaning what is already clean changes nothing. */
        assert.equal(cleanFileName(out), out);
    }
});

test("cutting a name to 120 characters keeps .pdf and never leaves half a character", () => {
    const faces = cleanFileName("\ud83d\ude00".repeat(200))!;
    assert.deepEqual([faces.length, faces], [120, `${"\ud83d\ude00".repeat(58)}.pdf`]);
    /* The 116th and 117th code units are one character: it is left out whole. */
    const split = cleanFileName(`${"x".repeat(115)}\ud83d\ude00tail.pdf`)!;
    assert.deepEqual([split.length, split], [119, `${"x".repeat(115)}.pdf`]);
    /* Half a character on its own is not a character. */
    assert.equal(cleanFileName("\ud83d.pdf"), null);
    assert.equal(cleanFileName("a\ude00b.pdf"), "ab.pdf");
});

/* --- the carrier's copy of what was sent ------------------------------------------- */

test("only the boolean true asks the carrier for a preview", () => {
    assert.equal(asksForPreview(true), true);
    for (const no of [undefined, null, false, "true", "TRUE", "1", 1, "yes", {}, [], [true]]) assert.equal(asksForPreview(no), false, JSON.stringify(no));
});

test("a preview link is kept for a fax we sent only if the send asked for one", () => {
    assert.equal(keepsPreview("outbound", { previewRequested: true }), true);
    for (const record of [{ previewRequested: false }, {}, null, undefined, { previewRequested: "true" }, { previewRequested: 1 }]) {
        assert.equal(keepsPreview("outbound", record as any), false, JSON.stringify(record));
    }
    /* A received fax is as it was. */
    assert.equal(keepsPreview("inbound", null), true);
    assert.equal(keepsPreview("inbound", { previewRequested: false }), true);
});

/* --- when the whole charge went back ------------------------------------------------ */

test("the whole charge went back only for a fax that failed, was charged, and had money taken", () => {
    /* Nothing but a failure is a refund in full: a fax delivered short is refunded in part. */
    for (const status of ["delivered", "received", "sending", "queued", "", null, undefined]) assert.equal(refundedInFull(status), false, String(status));
    const taken = (field: string) => ({ $max: [{ $ifNull: [field, 0] }, 0] });
    assert.deepEqual(refundedInFull("failed"), {
        $and: [
            { $eq: ["$direction", "outbound"] },
            { $eq: ["$usageChargeDeducted", true] },
            { $gt: [{ $add: [taken("$usageCreditsDeducted"), taken("$usageWalletDeducted")] }, 0] },
        ],
    });
    assert.deepEqual(refundedInFull("FAILED"), refundedInFull("failed"));
    /* The same three conditions refundFor answers a refund on - the repository's tests hold the two together. */
    assert.equal(refundFor({ ...charged, usageChargeDeducted: false }, "failed").action, "none");
    assert.equal(refundFor({ ...charged, usageCreditsDeducted: 0, usageWalletDeducted: 0 }, "failed").action, "none");
    assert.equal(refundFor({ ...charged, direction: "inbound" }, "failed").action, "none");
    assert.equal(refundFor(charged, "failed").action, "refund");
});

/* --- the carrier's credentials ------------------------------------------------ */

/* Made up for this file, in the shape of the carrier's key: KEY, 32 hex, "_", 22 letters. */
const HEADER_KEY = ["KEY", "0193A4B5C6D7E8F9", "0A1B2C3D4E5F6071", "_", "qWertYuiopAsdfGhjklZxc"].join("");
const carrierHeader = (details: unknown) => JSON.stringify(details);
const NOT_CONFIGURED = { ok: false, reason: "Fax is not configured for this account." };

test("the carrier's credentials come in the x-fax-carrier header, and are put with a copy of the body", () => {
    assert.equal(FAX_CARRIER_HEADER, "x-fax-carrier");
    const body = { from: "+12125550100", to: "+14155550199", pageCount: 7 };
    const out: any = sendBodyWithCarrier(body, carrierHeader({ telnyx_api_key: HEADER_KEY, telnyx_fax_connection_id: "3061048511446386562" }));
    assert.deepEqual(out, {
        ok: true,
        body: { from: "+12125550100", to: "+14155550199", pageCount: 7, telnyx_details: { telnyx_api_key: HEADER_KEY, telnyx_fax_connection_id: "3061048511446386562" } },
    });
    /* The request's own body - what the request log writes down - is not the one that was given the key. */
    assert.notEqual(out.body, body);
    assert.deepEqual(body, { from: "+12125550100", to: "+14155550199", pageCount: 7 });
    assert.equal("telnyx_details" in body, false);
    /* Only the two things asked for are taken from the header. */
    const extra: any = sendBodyWithCarrier({}, carrierHeader({ telnyx_api_key: "k", telnyx_fax_connection_id: "c", from: "+19995550000", companyId: "other" }));
    assert.deepEqual(extra.body, { telnyx_details: { telnyx_api_key: "k", telnyx_fax_connection_id: "c" } });
});

test("sent both ways, the header's credentials are the ones used - and the body's own are not written over", () => {
    const inBody = { telnyx_api_key: "body-key", telnyx_fax_connection_id: "body-connection" };
    const body = { to: "+14155550199", telnyx_details: inBody };
    const out: any = sendBodyWithCarrier(body, carrierHeader({ telnyx_api_key: HEADER_KEY, telnyx_fax_connection_id: "header-connection" }));
    assert.deepEqual(out.body.telnyx_details, { telnyx_api_key: HEADER_KEY, telnyx_fax_connection_id: "header-connection" });
    assert.equal(body.telnyx_details, inBody);
    assert.deepEqual(inBody, { telnyx_api_key: "body-key", telnyx_fax_connection_id: "body-connection" });
});

test("with no header the body is used as it arrived, for a default-api that still sends credentials there", () => {
    const body = { to: "+14155550199", telnyx_details: { telnyx_api_key: "body-key", telnyx_fax_connection_id: "body-connection" } };
    const out: any = sendBodyWithCarrier(body, undefined);
    assert.equal(out.ok, true);
    assert.equal(out.body, body, "the very same body: nothing was copied and nothing changed");
    /* With credentials in neither place the body goes on as it is, and the repository refuses it. */
    assert.deepEqual(sendBodyWithCarrier({ to: "+14155550199" }, undefined), { ok: true, body: { to: "+14155550199" } });
    assert.deepEqual(sendBodyWithCarrier(undefined, undefined), { ok: true, body: undefined });
});

test("a header that cannot be read is refused in the words a send with no credentials gets, and never passed over for the body", () => {
    const body = { to: "+14155550199", telnyx_details: { telnyx_api_key: "body-key", telnyx_fax_connection_id: "body-connection" } };
    for (const header of [
        "", " ", "not json", "{", `{"telnyx_api_key":"${HEADER_KEY}"`, HEADER_KEY, "null", "true", "17", '"text"', "[]", "{}",
        carrierHeader({ telnyx_api_key: HEADER_KEY }),
        carrierHeader({ telnyx_fax_connection_id: "306" }),
        carrierHeader({ telnyx_api_key: "", telnyx_fax_connection_id: "306" }),
        carrierHeader({ telnyx_api_key: HEADER_KEY, telnyx_fax_connection_id: "  " }),
        carrierHeader({ telnyx_api_key: 12345, telnyx_fax_connection_id: "306" }),
        carrierHeader({ telnyx_api_key: HEADER_KEY, telnyx_fax_connection_id: 306 }),
        carrierHeader({ telnyx_api_key: { $ne: "" }, telnyx_fax_connection_id: { $ne: "" } }),
        carrierHeader([{ telnyx_api_key: HEADER_KEY, telnyx_fax_connection_id: "306" }]),
        carrierHeader({ telnyx_details: { telnyx_api_key: HEADER_KEY, telnyx_fax_connection_id: "306" } }),
        /* Sent twice, the two values arrive joined by a comma: that is not one set of credentials. */
        `${carrierHeader({ telnyx_api_key: HEADER_KEY, telnyx_fax_connection_id: "306" })}, ${carrierHeader({ telnyx_api_key: "k", telnyx_fax_connection_id: "c" })}`,
        [carrierHeader({ telnyx_api_key: HEADER_KEY, telnyx_fax_connection_id: "306" })], null, 17, true, {},
    ]) {
        const out = sendBodyWithCarrier(body, header as any);
        assert.deepEqual(out, NOT_CONFIGURED, JSON.stringify(header));
        /* Nothing of the header is said back. */
        assert.equal(JSON.stringify(out).includes("KEY"), false);
    }
    assert.deepEqual(body.telnyx_details, { telnyx_api_key: "body-key", telnyx_fax_connection_id: "body-connection" });
});

test("a body that is not an object is not spread into the one the repository reads", () => {
    const header = carrierHeader({ telnyx_api_key: "k", telnyx_fax_connection_id: "c" });
    for (const body of [undefined, null, "text", 7, ["a", "b"]]) {
        assert.deepEqual((sendBodyWithCarrier(body, header) as any).body, { telnyx_details: { telnyx_api_key: "k", telnyx_fax_connection_id: "c" } }, JSON.stringify(body));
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

test("a fax's pages are the carrier's count when it gave one, else the record's, else nothing", () => {
    assert.equal(faxPages({ carrierPageCount: 4, pageCount: 7 }), 4);
    assert.equal(faxPages({ carrierPageCount: null, pageCount: 7 }), 7);
    assert.equal(faxPages({ pageCount: 7 }), 7);
    assert.equal(faxPages({ carrierPageCount: "3", pageCount: 0 }), 3);
    /* A count of 0 is a fax nobody has counted, not a fax of no pages. */
    for (const fax of [{ carrierPageCount: 0, pageCount: 0 }, { carrierPageCount: null, pageCount: null }, { pageCount: -2 }, { pageCount: 1.5 }, {}, null, undefined]) {
        assert.equal(faxPages(fax as any), null, JSON.stringify(fax));
    }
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

/* --- a company's fax history ---------------------------------------------------- */

const asked = (body: any, now: Date = AT): any => checkLedgerRequest(body, now);
const refusedWith = (body: any, reason: string) => assert.deepEqual(asked(body), { ok: false, reason }, JSON.stringify(body));

test("a day is a date that exists, written YYYY-MM-DD", () => {
    for (const good of ["2026-10-02", "2026-01-01", "2026-12-31", "2024-02-29", "1999-09-09"]) assert.equal(isLedgerDate(good), true, good);
    for (const bad of [
        "2026-02-30", "2025-02-29", "2026-04-31", "2026-13-01", "2026-00-10", "2026-10-00", "2026-10-32",
        "2026-1-1", "26-10-02", "2026/10/02", "02-10-2026", "2026-10-02T00:00:00Z", "2026-10", " 2026-10-02", "2026-10-02\n", "today", "",
        null, undefined, 20261002, new Date("2026-10-02"), true, ["2026-10-02"], { $gt: "" },
    ]) {
        assert.equal(isLedgerDate(bad), false, JSON.stringify(bad));
    }
});

test("a history question with no dates is for the current month, in UTC", () => {
    assert.deepEqual(asked({}), {
        ok: true, from: "2026-10-01", to: "2026-10-31",
        start: new Date("2026-10-01T00:00:00.000Z"), end: new Date("2026-11-01T00:00:00.000Z"),
        lines: null, where: {}, page: 1, limit: 50,
    });
    assert.deepEqual(asked(undefined), asked({}));
    assert.deepEqual(asked({ from: null, to: null, page: null, limit: null }), asked({}));
    /* Half past one on the 1st of November, five hours east of Greenwich, is still October. */
    assert.deepEqual([asked({}, new Date("2026-11-01T01:30:00+05:00")).from, asked({}, new Date("2026-11-01T01:30:00+05:00")).to], ["2026-10-01", "2026-10-31"]);
    /* The last day of a month is the last day it has. */
    assert.equal(asked({}, new Date("2024-02-10T12:00:00Z")).to, "2024-02-29");
    assert.equal(asked({}, new Date("2026-02-10T12:00:00Z")).to, "2026-02-28");
    const december = asked({}, new Date("2026-12-31T23:59:59.999Z"));
    assert.deepEqual([december.from, december.to, december.end], ["2026-12-01", "2026-12-31", new Date("2027-01-01T00:00:00.000Z")]);
});

test("from and to are whole days in UTC, and both are included", () => {
    const three = asked({ from: "2026-03-10", to: "2026-03-12" });
    assert.deepEqual([three.from, three.to], ["2026-03-10", "2026-03-12"]);
    /* From 00:00:00.000 of the first day; `end` is the first moment NOT wanted,
       one millisecond after 23:59:59.999 of the last. */
    assert.deepEqual([three.start, three.end], [new Date("2026-03-10T00:00:00.000Z"), new Date("2026-03-13T00:00:00.000Z")]);
    assert.equal(three.end.getTime() - 1, new Date("2026-03-12T23:59:59.999Z").getTime());

    const oneDay = asked({ from: "2026-03-10", to: "2026-03-10" });
    assert.deepEqual([oneDay.ok, oneDay.end.getTime() - oneDay.start.getTime()], [true, 24 * 3600 * 1000]);
    /* Across a year, and a leap day. */
    assert.deepEqual([asked({ from: "2023-12-31", to: "2024-02-29" }).start, asked({ from: "2023-12-31", to: "2024-02-29" }).end],
        [new Date("2023-12-31T00:00:00.000Z"), new Date("2024-03-01T00:00:00.000Z")]);

    /* One of the two alone: the other is still this month's. */
    assert.deepEqual([asked({ from: "2026-09-15" }).from, asked({ from: "2026-09-15" }).to], ["2026-09-15", "2026-10-31"]);
    assert.deepEqual([asked({ to: "2026-10-05" }).from, asked({ to: "2026-10-05" }).to], ["2026-10-01", "2026-10-05"]);
});

test("a date that is malformed or does not exist, or a range that runs backwards, is refused", () => {
    for (const bad of ["2026-02-30", "2025-02-29", "2026-13-01", "2026-1-1", "2026/10/02", "2026-10-02T00:00:00Z", "", "yesterday", 20261002, true, ["2026-10-02"], { $gt: "" }]) {
        refusedWith({ from: bad, to: "2026-10-31" }, "From must be a date, as YYYY-MM-DD");
        refusedWith({ from: "2026-10-01", to: bad }, "To must be a date, as YYYY-MM-DD");
    }
    refusedWith({ from: "2026-10-03", to: "2026-10-02" }, "From must not be after to");
    refusedWith({ from: "2027-01-01", to: "2026-12-31" }, "From must not be after to");
    /* With one of them left out the other is measured against this month. */
    refusedWith({ from: "2026-11-01" }, "From must not be after to");
    refusedWith({ to: "2026-09-30" }, "From must not be after to");
});

test("lines left out is every line, a list is those lines, and an empty list is none", () => {
    assert.equal(asked({}).lines, null);
    assert.deepEqual(asked({ lines: [] }).lines, []);
    assert.deepEqual(asked({ lines: ["+12125550100", 12125550111] }).lines, ["12125550100", "12125550111"]);
    /* One line however it is written, and however often. */
    assert.deepEqual(asked({ lines: ["+12125550100", "12125550100", 12125550100, " +12125550100 "] }).lines, ["12125550100"]);
    assert.equal(asked({ lines: new Array(1000).fill("12125550100") }).ok, true);
});

test("a `lines` that is not a list of fax numbers is refused - never read as every line", () => {
    const lines = "Lines must be a list of up to 1000 fax numbers";
    for (const bad of [null, "12125550100", 12125550100, true, {}, { 0: "12125550100" }, { $exists: false }, ["12125550100", "nope"], [null], [undefined], [""], [["12125550100"]], [{ $ne: "" }]]) {
        refusedWith({ lines: bad }, lines);
    }
    refusedWith({ lines: new Array(1001).fill("12125550100") }, lines);
});

test("direction and status are the conversation filter's, in its words", () => {
    assert.deepEqual(asked({ direction: "outbound" }).where, { direction: "outbound" });
    assert.deepEqual(asked({ direction: "inbound", status: "received" }).where, { direction: "inbound", status: "received" });
    /* The very conditions historyFilter makes: "pending" is every status that is not final. */
    assert.deepEqual(asked({ status: "pending" }).where, { status: { $nin: ["delivered", "received", "failed"] } });
    assert.deepEqual(asked({ direction: "inbound", status: "pending" }).where, (historyFilter({ direction: "inbound", status: "pending" }) as any).where);
    for (const direction of ["sideways", "", "OUTBOUND", null, 1, { $ne: "inbound" }, ["outbound"]]) refusedWith({ direction }, "Direction must be outbound or inbound");
    for (const status of ["queued", "sending", "", "Failed", null, 0, { $ne: "failed" }, ["failed"]]) refusedWith({ status }, "Status must be delivered, received, failed or pending");
});

test("a page is 1 or more, and an answer carries 1 to 200 rows - 50 when it does not say", () => {
    assert.deepEqual([asked({}).page, asked({}).limit], [1, 50]);
    assert.deepEqual([asked({ page: 3, limit: 200 }).page, asked({ page: 3, limit: 200 }).limit], [3, 200]);
    assert.deepEqual([asked({ page: "3", limit: "1" }).page, asked({ page: "3", limit: "1" }).limit], [3, 1]);
    for (const page of [0, -1, 1.5, "two", "", "1e2", true, [1], { $gt: 0 }, Infinity, NaN]) refusedWith({ page }, "Page must be a whole number, 1 or more");
    /* 201 is refused, not cut down to 200: the caller would take 200 rows for all there are. */
    for (const limit of [201, 1000, 0, -1, 1.5, "many", "", true, [50], { $gt: 0 }, Infinity]) refusedWith({ limit }, "Limit must be a whole number from 1 to 200");
});

test("the history question to the database is one, about this company's faxes only", () => {
    const pipeline: any[] = ledgerPipeline(COMPANY, asked({ from: "2026-03-10", to: "2026-03-12", page: 3, limit: 20 }));
    assert.deepEqual(pipeline.map((stage) => Object.keys(stage)[0]), ["$match", "$project", "$facet"]);
    /* Every line: the company and the days, and nothing else. */
    assert.deepEqual(pipeline[0].$match, {
        createdAt: { $gte: new Date("2026-03-10T00:00:00.000Z"), $lt: new Date("2026-03-13T00:00:00.000Z") },
        companyId: COMPANY,
    });
    assert.deepEqual(pipeline[2].$facet, {
        rows: [{ $sort: { createdAt: -1, _id: -1 } }, { $skip: 40 }, { $limit: 20 }, { $project: { _id: 0 } }],
        total: [{ $count: "count" }],
    });

    const narrowed: any[] = ledgerPipeline(COMPANY, asked({ lines: ["12125550100", "+12125550111"], direction: "outbound", status: "pending" }));
    assert.deepEqual(narrowed[0].$match, {
        direction: "outbound", status: { $nin: ["delivered", "received", "failed"] },
        localNumber: { $in: ["+12125550100", "+12125550111"] },
        createdAt: { $gte: new Date("2026-10-01T00:00:00.000Z"), $lt: new Date("2026-11-01T00:00:00.000Z") },
        companyId: COMPANY,
    });
    assert.deepEqual(narrowed[2].$facet.rows.slice(1, 3), [{ $skip: 0 }, { $limit: 50 }]);

    /* Whatever the conditions before it were to say, the company and the days are the caller's own. */
    const forged: any[] = ledgerPipeline(COMPANY, { ...asked({}), where: { companyId: "another-company", createdAt: { $exists: true } } });
    assert.equal(forged[0].$match.companyId, COMPANY);
    assert.deepEqual(forged[0].$match.createdAt, { $gte: new Date("2026-10-01T00:00:00.000Z"), $lt: new Date("2026-11-01T00:00:00.000Z") });
});

/* What a history row must never carry, under any name. */
const DOCUMENT_FIELDS = [
    "fileName", "mediaUrl", "storedMediaUrl", "originalMediaUrl", "previewUrl", "eventIds", "userUuid", "remoteUserUuid",
    "remoteCompanyId", "remoteName", "companyId", "faxMessageId", "telnyx_details", "telnyx_api_key", "document",
];
const ROW_FIELDS = [
    "fax_id", "created_at", "finished_at", "did_number", "direction", "remote_number", "status", "failure_reason", "failure_detail",
    "pages", "settled_pages", "allowance_pages", "charged_pages", "rate", "cost", "refunded",
];

test("only named fields leave the database for a history row, and none of them is the document's", () => {
    const fields = (ledgerPipeline(COMPANY, asked({})) as any[])[1].$project;
    assert.deepEqual(Object.keys(fields).sort(), [
        "allowancePages", "allowanceReturned", "carrierPageCount", "createdAt", "direction", "failureDetail", "failureReason", "faxId", "faxRate",
        "finishedAt", "from", "localNumber", "pageCount", "remoteNumber", "settledPages", "status", "to",
        "usageChargedPages", "usageCost", "usagePages", "usageRefunded",
    ]);
    for (const hidden of DOCUMENT_FIELDS) assert.equal(hidden in fields, false, hidden);
    /* An inclusion: a field added to the record later is left behind unless it is named here. */
    for (const [name, value] of Object.entries(fields)) {
        if (!name.startsWith("usage") || name === "usageRefunded") assert.equal(value, 1, name);
    }
});

test("a history row counts a fax by the very expressions usage adds up", () => {
    const sums = (usagePipeline(COMPANY, ["12125550100"], "2026-10", "fax_allowances") as any[])[1].$group;
    const fields = (ledgerPipeline(COMPANY, asked({})) as any[])[1].$project;
    /* The same objects, not copies that could drift apart. */
    assert.equal(fields.usagePages, sums.pages.$sum);
    assert.equal(fields.usageChargedPages, sums.charged_pages.$sum);
    assert.equal(fields.usageCost, sums.cost.$sum);
});

/* A fax as ledgerPipeline hands it over: seven pages, three of them from the
   allowance and four paid for at 0.007. */
const sentFax = {
    faxId: "fax-1", createdAt: new Date("2026-10-02T09:15:00.000Z"), finishedAt: null, direction: "outbound", status: "sending",
    failureReason: null, localNumber: "+12125550100", remoteNumber: "+14155550199", from: "+12125550100", to: "+14155550199",
    pageCount: 7, carrierPageCount: null, settledPages: null, allowancePages: 3, allowanceReturned: 0, faxRate: 0.007, usageRefunded: false,
    usagePages: 7, usageChargedPages: 4, usageCost: 0.028,
};

test("a history row says when, which line, who with, how it ended and what it cost", () => {
    assert.deepEqual(ledgerRow(sentFax), {
        fax_id: "fax-1", created_at: "2026-10-02T09:15:00.000Z", finished_at: null,
        did_number: "+12125550100", direction: "outbound", remote_number: "+14155550199", status: "sending", failure_reason: null, failure_detail: null,
        /* Not settled yet: what was asked for, and what is being held for it. */
        pages: 7, settled_pages: null, allowance_pages: 3, charged_pages: 4, rate: 0.007, cost: 0.028, refunded: false,
    });
    assert.deepEqual(Object.keys(ledgerRow(sentFax)), ROW_FIELDS);

    /* Delivered short: 5 pages went, 2 of the 4 paid ones were refunded. */
    const delivered = ledgerRow({
        ...sentFax, status: "delivered", finishedAt: new Date("2026-10-02T09:16:30.000Z"), carrierPageCount: 5, settledPages: 5,
        usagePages: 5, usageChargedPages: 2, usageCost: 0.014,
    });
    assert.deepEqual([delivered.finished_at, delivered.pages, delivered.settled_pages, delivered.allowance_pages, delivered.charged_pages, delivered.cost, delivered.refunded],
        ["2026-10-02T09:16:30.000Z", 5, 5, 3, 2, 0.014, false]);

    /* Delivered with one page: the 4 paid ones refunded, and 2 of the 3 free ones given back. */
    const short = ledgerRow({ ...sentFax, status: "delivered", carrierPageCount: 1, settledPages: 1, allowanceReturned: 2, usagePages: 1, usageChargedPages: 0, usageCost: 0 });
    assert.deepEqual([short.pages, short.settled_pages, short.allowance_pages, short.charged_pages, short.cost], [1, 1, 1, 0, 0]);
});

test("a failed fax's row shows how big it was, that it cost nothing and that its charge went back", () => {
    const failed = ledgerRow({
        ...sentFax, status: "failed", failureReason: "user_busy", finishedAt: new Date("2026-10-02T09:16:00.000Z"),
        settledPages: 0, allowanceReturned: 3, usageRefunded: true, usagePages: 0, usageChargedPages: 0, usageCost: 0,
    });
    assert.deepEqual(failed, {
        fax_id: "fax-1", created_at: "2026-10-02T09:15:00.000Z", finished_at: "2026-10-02T09:16:00.000Z",
        did_number: "+12125550100", direction: "outbound", remote_number: "+14155550199", status: "failed", failure_reason: "user_busy", failure_detail: null,
        pages: 7, settled_pages: 0, allowance_pages: 0, charged_pages: 0, rate: 0.007, cost: 0, refunded: true,
    });
    /* The carrier's count, when it gave one for a fax that did not arrive. */
    assert.equal(ledgerRow({ ...sentFax, status: "failed", carrierPageCount: 2, settledPages: 0, usagePages: 0 }).pages, 2);
    /* The whole charge went back even if what it settled at was never written down. */
    assert.equal(ledgerRow({ ...sentFax, status: "failed", usageRefunded: true, usagePages: 7, usageCost: 0.028 }).cost, 0);
});

test("a row carries the carrier's own account of a failure, cleaned, after the reason", () => {
    const failed = { ...sentFax, status: "failed", failureReason: "fax_signaling_error", failureDetail: "fs_fax_diconnected_after_permitted_retries" };
    const row = ledgerRow(failed);
    assert.deepEqual([row.failure_reason, row.failure_detail], ["fax_signaling_error", "fs_fax_diconnected_after_permitted_retries"]);
    assert.equal(Object.keys(row).indexOf("failure_detail"), Object.keys(row).indexOf("failure_reason") + 1);
    /* Whatever the record holds, what goes out is plain text or nothing. */
    assert.equal(ledgerRow({ ...failed, failureDetail: "a\r\nb\u00e9" }).failure_detail, "ab");
    assert.equal(ledgerRow({ ...failed, failureDetail: "z".repeat(900) }).failure_detail, "z".repeat(200));
    for (const none of [null, undefined, "", "  ", 7, { $ne: "" }]) assert.equal(ledgerRow({ ...failed, failureDetail: none }).failure_detail, null);
});

test("a received fax's row has the carrier's page count, and no allowance, charge or rate", () => {
    assert.deepEqual(ledgerRow({
        faxId: "in-1", createdAt: "2026-10-02T10:00:00.000Z", finishedAt: "2026-10-02T10:01:00.000Z", direction: "inbound", status: "received",
        failureReason: null, localNumber: "+12125550100", remoteNumber: "+14155550199", from: "+14155550199", to: "+12125550100",
        pageCount: 3, carrierPageCount: 3, settledPages: null, allowancePages: 0, allowanceReturned: 0, faxRate: null, usageRefunded: false,
        usagePages: 3, usageChargedPages: 0, usageCost: 0,
    }), {
        fax_id: "in-1", created_at: "2026-10-02T10:00:00.000Z", finished_at: "2026-10-02T10:01:00.000Z",
        did_number: "+12125550100", direction: "inbound", remote_number: "+14155550199", status: "received", failure_reason: null, failure_detail: null,
        pages: 3, settled_pages: null, allowance_pages: 0, charged_pages: 0, rate: null, cost: 0, refunded: false,
    });
    /* Allowance pages on a received fax's record are not pages of the line's allowance. */
    assert.equal(ledgerRow({ direction: "inbound", allowancePages: 5 }).allowance_pages, 0);
});

test("a history row is sound whatever the record holds: no negative figure, no string for money", () => {
    const odd = ledgerRow({
        ...sentFax, settledPages: -3, allowancePages: 2, allowanceReturned: 9, faxRate: -1, usagePages: -7, usageChargedPages: -4, usageCost: -0.5,
    });
    assert.deepEqual([odd.pages, odd.settled_pages, odd.allowance_pages, odd.charged_pages, odd.rate, odd.cost], [0, 0, 0, 0, null, 0]);
    /* Binary fractions the database added up are rounded to the four places a settlement uses. */
    assert.equal(ledgerRow({ ...sentFax, usageCost: 0.1 + 0.2 }).cost, 0.3);
    assert.equal(ledgerRow({ ...sentFax, usageCost: "0.028", faxRate: "0.007" }).cost, 0.028);
    assert.equal(typeof ledgerRow({ ...sentFax, usageCost: "0.028", faxRate: "0.007" }).rate, "number");
    /* A send that named no rate is kept as 0: that is no rate, not a rate of nothing. */
    assert.equal(ledgerRow({ ...sentFax, faxRate: 0 }).rate, null);

    /* Nothing at all still makes a row of the right shape. */
    assert.deepEqual(ledgerRow(undefined), {
        fax_id: "", created_at: null, finished_at: null, did_number: "", direction: "outbound", remote_number: null, status: "", failure_reason: null, failure_detail: null,
        pages: 0, settled_pages: null, allowance_pages: 0, charged_pages: 0, rate: null, cost: 0, refunded: false,
    });
    assert.equal(ledgerRow({ ...sentFax, createdAt: "not a time" }).created_at, null);
});

test("a row names the line and the other party from the direction when the record does not", () => {
    const { localNumber, remoteNumber, ...bare } = sentFax;
    assert.deepEqual([ledgerRow(bare).did_number, ledgerRow(bare).remote_number], ["+12125550100", "+14155550199"]);
    const received = { ...bare, direction: "inbound", from: "+14155550199", to: "12125550100" };
    assert.deepEqual([ledgerRow(received).did_number, ledgerRow(received).remote_number], ["+12125550100", "+14155550199"]);
    /* A sender who withheld their number is nobody we can name. */
    assert.equal(ledgerRow({ ...received, from: "", remoteNumber: "" }).remote_number, null);
});

test("a history row carries nothing of the document, whatever the record has", () => {
    const everything = {
        ...sentFax,
        fileName: "SECRET-contract.pdf",
        mediaUrl: "https://api.example.test/api/media/direct/c/fax/SECRET-media.pdf",
        storedMediaUrl: "https://api.example.test/api/media/direct/c/fax/SECRET-stored.pdf",
        originalMediaUrl: "https://carrier.example/SECRET-original.pdf",
        previewUrl: "https://carrier.example/SECRET-preview.pdf",
        eventIds: ["SECRET-event-1"], userUuid: "SECRET-user", remoteUserUuid: "SECRET-remote-user", remoteCompanyId: "SECRET-remote-company",
        remoteName: "SECRET Name", companyId: "SECRET-company", faxMessageId: "12125550100_14155550199",
        telnyx_details: { telnyx_api_key: "SECRET-KEY" }, telnyx_api_key: "SECRET-KEY", document: "SECRET %PDF-1.4",
    };
    const row = ledgerRow(everything);
    assert.deepEqual(Object.keys(row), ROW_FIELDS);
    const said = JSON.stringify(row);
    assert.equal(said.includes("SECRET"), false, said);
    for (const hidden of DOCUMENT_FIELDS) assert.equal(said.includes(`"${hidden}"`), false, hidden);
    assert.deepEqual(row, ledgerRow(sentFax), "the row is the same row with or without them");
});

test("a history answer is the days used, the size of the whole filtered range and one page of it", () => {
    const question = asked({ from: "2026-10-01", to: "2026-10-02", page: 2, limit: 1 });
    assert.deepEqual(ledgerAnswer(question, { rows: [sentFax], total: [{ count: 9 }] }), {
        from: "2026-10-01", to: "2026-10-02", total: 9, page: 2, limit: 1, rows: [ledgerRow(sentFax)],
    });
    /* The database says nothing of a count when there is nothing to count. */
    const empty = { from: "2026-10-01", to: "2026-10-02", total: 0, page: 2, limit: 1, rows: [] };
    for (const nothing of [{ rows: [], total: [] }, {}, null, undefined]) assert.deepEqual(ledgerAnswer(question, nothing as any), empty);
});
