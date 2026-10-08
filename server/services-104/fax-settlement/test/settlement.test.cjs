/* The fax settlement rules on their own. No database, no network:
 *   node --test server/services-104/fax-settlement/test/settlement.test.cjs
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const rules = require("../faxSettlement.js");

/* What SmsApiService.callSmsApi hands back: the axios response, whose .data is
   the SMS service's envelope. */
const smsAnswer = (result) => ({ status: 200, data: { success: true, data: { message: "Fax queued", result } } });

/* --- sending the same fax twice -------------------------------------------- */

test("a send the SMS service marks duplicate: true is a duplicate", () => {
    assert.equal(rules.isDuplicateSend(smsAnswer({ faxId: "f1", pageCount: 3, duplicate: true })), true);
    assert.deepEqual(rules.sendResult(smsAnswer({ faxId: "f1" })), { faxId: "f1" });
});

test("an ordinary send is not a duplicate", () => {
    assert.equal(rules.isDuplicateSend(smsAnswer({ faxId: "f1", pageCount: 3 })), false);
    assert.equal(rules.isDuplicateSend(smsAnswer({ faxId: "f1", duplicate: false })), false);
});

test("only the boolean true refunds - not a word, a number or a field one level out", () => {
    for (const almost of ["true", 1, "yes", {}, [], null]) {
        assert.equal(rules.isDuplicateSend(smsAnswer({ duplicate: almost })), false, JSON.stringify(almost));
    }
    assert.equal(rules.isDuplicateSend({ data: { success: true, duplicate: true, data: { message: "x" } } }), false);
    assert.equal(rules.isDuplicateSend({ data: { success: true, data: { duplicate: true, message: "x" } } }), false);
    assert.equal(rules.isDuplicateSend({ duplicate: true }), false);
});

test("an answer with no result, or no answer, is not a duplicate and does not throw", () => {
    for (const odd of [undefined, null, {}, { data: null }, { data: {} }, { data: { data: null } }, { data: { data: { result: null } } }, { data: { data: { result: "duplicate" } } }, "x"]) {
        assert.equal(rules.isDuplicateSend(odd), false, JSON.stringify(odd));
        assert.equal(rules.sendResult(odd), null);
    }
});

test("a duplicate's fax_details is exactly what the contract states", () => {
    assert.deepEqual(rules.duplicateFaxDetails({ faxRate: 0.007, pageCount: 3 }), {
        duplicate: true,
        usage_charge_deducted: false,
        fax_cost: 0,
        fax_rate: 0.007,
        page_count: 3,
    });
});

test("a refund that failed is one line naming what is still held", () => {
    const line = rules.duplicateRefundFailedLine({
        companyUuid: "c-1", reservation: { creditsDeducted: 0, walletDeducted: 0.021 }, error: new Error("deadlock\nfound"),
    });
    assert.equal(line, "FAX_DUPLICATE_REFUND_FAILED company=c-1 credits=0.0000 wallet=0.0210 reason=deadlock found");
    assert.match(rules.duplicateRefundFailedLine(), /^FAX_DUPLICATE_REFUND_FAILED company=unknown credits=0\.0000 wallet=0\.0000 reason=unknown$/);
});

/* --- the carrier's page count ---------------------------------------------- */

test("more pages than were charged for is an extra charge of the stated amount", () => {
    assert.deepEqual(rules.extraChargeFrom({ action: "charge", amount: 0.014, reason: "more_pages", billed_pages: 3, carrier_pages: 5 }), {
        amount: 0.014, reason: "more_pages", billedPages: 3, carrierPages: 5,
    });
});

test("the amount is rounded to four places and may arrive as text", () => {
    assert.equal(rules.extraChargeFrom({ action: "charge", amount: "0.01404999" }).amount, 0.014);
    assert.equal(rules.extraChargeFrom({ action: "charge", amount: 0.00705 }).amount, 0.0071);
    assert.equal(rules.extraChargeFrom({ action: "charge", amount: 2 }).amount, 2);
});

test("nothing is charged for any other action", () => {
    for (const billing of [
        { action: "none" },
        { action: "refund", credits_deducted: 0, wallet_deducted: 0.007 },
        { action: "refund", amount: 5 },
        { action: "CHARGE", amount: 5 },
        { amount: 5 },
        null, undefined, "charge", 5,
    ]) {
        assert.equal(rules.extraChargeFrom(billing), null, JSON.stringify(billing));
    }
});

test("nothing is charged for an amount that is not a positive number", () => {
    for (const amount of [0, -1, -0.007, "abc", "", null, undefined, NaN, Infinity, true, {}, [], 0.00004]) {
        assert.equal(rules.extraChargeFrom({ action: "charge", amount }), null, String(amount));
    }
});

test("page counts that are missing or not whole numbers are left out, not invented", () => {
    const charge = rules.extraChargeFrom({ action: "charge", amount: 0.007, billed_pages: "x", carrier_pages: 2.5 });
    assert.equal(charge.billedPages, null);
    assert.equal(charge.carrierPages, null);
    assert.equal(charge.reason, "more_pages");
});

test("the shortfall line starts as the contract says and carries company, fax id and amount", () => {
    const line = rules.shortfallLine({
        companyUuid: "c0000000-0000-4000-8000-000000000001", faxId: "fax-123", amount: 0.014,
        billedPages: 3, carrierPages: 5, error: new Error("Insufficient wallet balance for fax."),
    });
    assert.equal(line, "FAX_SETTLEMENT_SHORTFALL company=c0000000-0000-4000-8000-000000000001 fax=fax-123 amount=0.0140 billed_pages=3 carrier_pages=5 reason=Insufficient wallet balance for fax.");
});

test("the shortfall line is always one line, whatever the error says", () => {
    const line = rules.shortfallLine({ companyUuid: "c", faxId: "f", amount: 1, error: new Error("first\nsecond\r\n   third") });
    assert.equal(line.includes("\n"), false);
    assert.equal(line, "FAX_SETTLEMENT_SHORTFALL company=c fax=f amount=1.0000 reason=first second third");
    assert.match(rules.shortfallLine(), /^FAX_SETTLEMENT_SHORTFALL company=unknown fax=unknown amount=0\.0000 reason=unknown$/);
});

test("money is four decimal places and never negative", () => {
    assert.equal(rules.money(0.123456), 0.1235);
    assert.equal(rules.money("0.5"), 0.5);
    assert.equal(rules.money(-3), 0);
    assert.equal(rules.money("nope"), 0);
    assert.equal(rules.money(1.00005), 1.0001);
});

/* --- giving a fax number back ---------------------------------------------- */

test("a number that is not a fax number takes the existing path", () => {
    for (const row of [
        { did_number: "+12125550100", is_fax_enabled: false, did_id: "didww-1" },
        { did_number: "+12125550100", is_fax_enabled: 0, did_id: "didww-1" },
        { did_number: "+12125550100", is_fax_enabled: null },
        { did_number: "+12125550100" },
        { did_number: "+12125550100", is_fax_enabled: "false", did_id: "x" },
    ]) {
        assert.deepEqual(rules.carrierReleaseFor(row), { carrier: "voice" }, JSON.stringify(row));
    }
    assert.deepEqual(rules.carrierReleaseFor(null), { carrier: "voice" });
});

test("a fax number goes back to Telnyx, however the flag is stored - with the row's own id carried for the log only", () => {
    for (const flag of [true, 1, "1", "true"]) {
        assert.deepEqual(rules.carrierReleaseFor({ did_number: "+16145550100", is_fax_enabled: flag, did_id: " 1293384261075731499 " }),
            { carrier: "telnyx", carrierId: "1293384261075731499" }, String(flag));
    }
});

test("a fax number with no id on its row is still Telnyx's to release - it is found by its number, never sent to the voice carrier", () => {
    for (const didId of [null, undefined, "", "   "]) {
        assert.deepEqual(rules.carrierReleaseFor({ did_number: "+16145550100", is_fax_enabled: true, did_id: didId }), { carrier: "telnyx", carrierId: "" });
    }
});

test("FAX_NUMBER_RELEASE_MODE=report keeps a fax number and says so", () => {
    const row = { did_number: "+16145550100", is_fax_enabled: true, did_id: "tel-1" };
    for (const mode of ["report", " REPORT ", "Report"]) {
        const plan = rules.carrierReleaseFor(row, mode);
        assert.equal(plan.carrierId, undefined);
        assert.match(plan.refuse, /^FAX_NUMBER_RELEASE_REPORT number=\+16145550100 carrier_id=tel-1 /);
    }
    for (const mode of [undefined, "", "enforce", "off", "0"]) {
        assert.deepEqual(rules.carrierReleaseFor(row, mode), { carrier: "telnyx", carrierId: "tel-1" }, String(mode));
    }
    assert.deepEqual(rules.carrierReleaseFor({ did_number: "+12125550100", is_fax_enabled: false }, "report"), { carrier: "voice" });
    assert.match(rules.carrierReleaseFor({ did_number: "+16145550100", is_fax_enabled: true, did_id: null }, "report").refuse, /^FAX_NUMBER_RELEASE_REPORT number=\+16145550100 carrier_id=none /);
});

/* --- finding the number at the carrier ---------------------------------------- */

const listing = (...rows) => ({ data: rows, meta: { total_results: rows.length } });
const NUMBER_ROW = { id: "3061122464919586658", record_type: "phone_number", phone_number: "+16145550100", status: "active", connection_id: "3061048511446386562" };

test("a number the carrier lists is known by the carrier's own id for it", () => {
    assert.deepEqual(rules.listedNumber(listing(NUMBER_ROW), "+16145550100"),
        { listed: true, id: "3061122464919586658", status: "active", connectionId: "3061048511446386562" });
    /* however the row here writes it */
    assert.equal(rules.listedNumber(listing(NUMBER_ROW), "16145550100").id, "3061122464919586658");
    assert.equal(rules.listedNumber(listing(NUMBER_ROW), " +1 (614) 555-0100 ").id, "3061122464919586658");
});

test("only an exact match is the number: the carrier's filter also answers numbers that merely contain the digits", () => {
    const near = [
        { id: "111", phone_number: "+161455501000" },
        { id: "222", phone_number: "+26145550100" },
        { id: "333", phone_number: "+1614555010" },
    ];
    assert.deepEqual(rules.listedNumber(listing(...near), "+16145550100"), { listed: false });
    assert.equal(rules.listedNumber(listing(...near, NUMBER_ROW), "+16145550100").id, "3061122464919586658");
});

test("the carrier answering with an empty list is the one thing that means the number is not on the account", () => {
    assert.deepEqual(rules.listedNumber(listing(), "+16145550100"), { listed: false });
    assert.deepEqual(rules.listedNumber({ data: [] }, "+16145550100"), { listed: false });
});

test("an answer that cannot be read is never taken for 'not there' - it is thrown", () => {
    for (const answer of [null, undefined, {}, { data: null }, { data: "none" }, { errors: [{ detail: "Unauthorized" }] }, "ok", 404]) {
        assert.throws(() => rules.listedNumber(answer, "+16145550100"), /could not be read/, JSON.stringify(answer));
    }
    assert.throws(() => rules.listedNumber(listing(NUMBER_ROW), ""), /could not be read/, "no number to look for");
    assert.throws(() => rules.listedNumber(listing({ phone_number: "+16145550100" }), "+16145550100"), /without an id/);
    assert.throws(() => rules.listedNumber(listing({ id: "  ", phone_number: "+16145550100" }), "+16145550100"), /without an id/);
});

test("the number as the carrier writes it: a plus and its digits", () => {
    assert.deepEqual([rules.e164("16145550100"), rules.e164("+16145550100"), rules.e164(" +1 614-555-0100 ")], ["+16145550100", "+16145550100", "+16145550100"]);
    assert.deepEqual([rules.e164(""), rules.e164(null), rules.e164("abc")], ["", "", ""]);
});

test("a refusal from the carrier is one line with its status and its own words", () => {
    const telnyx = Object.assign(new Error("Request failed"), { statusCode: 404, raw: { errors: [{ code: "10005", title: "Resource not found", detail: "The requested resource\ndoesn't exist." }] } });
    assert.equal(rules.releaseRefusedLine({ didNumber: "+16145550100", carrierId: "tel-1", error: telnyx }),
        "FAX_NUMBER_RELEASE_REFUSED number=+16145550100 carrier_id=tel-1 status=404 reason=The requested resource doesn't exist.");
    assert.equal(rules.releaseRefusedLine({ didNumber: "+16145550100", carrierId: "tel-1", error: new Error("socket hang up") }),
        "FAX_NUMBER_RELEASE_REFUSED number=+16145550100 carrier_id=tel-1 reason=socket hang up");
    assert.match(rules.releaseRefusedLine(), /^FAX_NUMBER_RELEASE_REFUSED number=unknown carrier_id=unknown reason=unknown$/);
    /* the lookup that comes before a release */
    assert.equal(rules.releaseRefusedLine({ didNumber: "+16145550100", carrierId: "", error: new Error("connect ETIMEDOUT"), asking: true }),
        "FAX_NUMBER_RELEASE_REFUSED number=+16145550100 carrier_id=unknown reason=Telnyx could not be asked whether it still holds the number: connect ETIMEDOUT");
});

test("a refusal in the shape the carrier's current library throws is read the same way", () => {
    /* telnyx 4.x: .status, and the carrier's JSON body under .error */
    const refusal = Object.assign(new Error('403 {"errors":[{"code":"10010","title":"Forbidden","detail":"You may not delete this number."}]}'),
        { status: 403, error: { errors: [{ code: "10010", title: "Forbidden", detail: "You may not delete this number." }] } });
    assert.equal(rules.releaseRefusedLine({ didNumber: "+16145550100", carrierId: "tel-1", error: refusal }),
        "FAX_NUMBER_RELEASE_REFUSED number=+16145550100 carrier_id=tel-1 status=403 reason=You may not delete this number.");
});

test("a 404 is recognised - but it is no longer what tells the nightly job a number is gone", () => {
    assert.equal(rules.isCarrierNotFound({ status: 404 }), true);
    assert.equal(rules.isCarrierNotFound({ statusCode: 404 }), true);
    assert.equal(rules.isCarrierNotFound({ response: { status: 404 } }), true);
    for (const error of [{ status: 401 }, { status: 403 }, { status: 422 }, { status: 429 }, { status: 500 }, { status: "404x" }, new Error("404 not found"), { code: "ECONNRESET" }, {}, null, undefined]) {
        assert.equal(rules.isCarrierNotFound(error), false, JSON.stringify(error));
    }
});

test("the already-released line is one line naming the number and the carrier id", () => {
    assert.equal(rules.alreadyReleasedLine({ didNumber: "+16145550100", carrierId: "tel-1" }),
        "FAX_NUMBER_ALREADY_RELEASED number=+16145550100 carrier_id=tel-1 reason=Telnyx does not list this number on the account, so there is nothing to give back; the row is archived as released.");
    assert.match(rules.alreadyReleasedLine(), /^FAX_NUMBER_ALREADY_RELEASED number=unknown carrier_id=none /);
});

/* --- the Release button ------------------------------------------------------ */

test("a number is looked for in both forms it is stored in", () => {
    assert.deepEqual(rules.storedNumberForms("16145550100"), ["16145550100", "+16145550100"]);
    assert.deepEqual(rules.storedNumberForms("+1 (614) 555-0100"), ["16145550100", "+16145550100"]);
});

test("nothing to look for finds nothing - never every number", () => {
    for (const empty of ["", "   ", "abc", "+", null, undefined]) {
        assert.deepEqual(rules.storedNumberForms(empty), [], String(empty));
    }
});

test("a row is a fax number by its flag, however the flag is stored", () => {
    for (const flag of [true, 1, "1", "true"]) assert.equal(rules.isFaxNumber({ is_fax_enabled: flag }), true, String(flag));
    for (const flag of [false, 0, "0", "false", null, undefined, ""]) assert.equal(rules.isFaxNumber({ is_fax_enabled: flag }), false, String(flag));
    assert.equal(rules.isFaxNumber(null), false);
    assert.equal(rules.isFaxNumber({}), false);
});

test("what the release routes say", () => {
    assert.equal(rules.NUMBER_NOT_ON_ACCOUNT, "That number is not on this account.");
    assert.equal(rules.FAX_NUMBER_RELEASED, "Number released. It is kept for 30 days in case you need it back, then given back to the carrier.");
});
