/* The third round's decisions, on their own. No database, no network:
 *   node --test server/services-104/numbers-round-3/test/rules.test.cjs
 *
 * NUMBERS_ROUND3_HELPER points it at an installed copy (dist/helpers/
 * numbersRound3.js) instead of the file beside it, so what is installed is what
 * is tested. Every "secret" below is made up for this file.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const HELPER = process.env.NUMBERS_ROUND3_HELPER || path.join(__dirname, "..", "numbersRound3.js");
const R = require(HELPER);
/* The redaction the log helpers go through sits beside the installed helper;
   beside the source it is the fax settlement patch's file. */
const INSTALLED = Boolean(process.env.NUMBERS_ROUND3_HELPER);
if (!INSTALLED) {
    const Module = require("node:module");
    const real = Module._resolveFilename;
    Module._resolveFilename = function (request, parent, ...rest) {
        if (request === "./requestLogRedaction" && parent && parent.filename === HELPER) {
            return path.join(__dirname, "..", "..", "fax-settlement", "requestLogRedaction.js");
        }
        return real.call(this, request, parent, ...rest);
    };
}

/* =============================================================================
 * A2. Releasing a voice number
 * ========================================================================== */

const carrierList = (...rows) => ({ data: rows.map(([number, extra = {}], index) => ({ id: extra.id === undefined ? `did-${index + 1}` : extra.id, type: "dids", attributes: Object.assign({ number, terminated: false, expires_at: "2026-10-11T10:55:00.372Z" }, extra.attributes || {}) })), meta: { total_records: rows.length } });

test("a number is stored two ways, and no digits finds nothing", () => {
    assert.deepEqual(R.storedForms("+1 (212) 555-0100"), ["12125550100", "+12125550100"]);
    assert.deepEqual(R.storedForms("12125550100"), ["12125550100", "+12125550100"]);
    for (const none of ["", null, undefined, "+", "abc"]) assert.deepEqual(R.storedForms(none), []);
});

test("the voice carrier's list: an exact match is the number, with its id and whether it is terminated", () => {
    assert.deepEqual(R.listedVoiceNumber(carrierList(["12139953029"]), "+12139953029"), { listed: true, id: "did-1", terminated: false, expiresAt: "2026-10-11T10:55:00.372Z" });
    assert.deepEqual(R.listedVoiceNumber(carrierList(["12139953029", { attributes: { terminated: true } }]), "12139953029").terminated, true);
    /* only the boolean true is "terminated" */
    assert.equal(R.listedVoiceNumber(carrierList(["12139953029", { attributes: { terminated: "false" } }]), "12139953029").terminated, false);
});

test("the voice carrier's list: an empty list, or one with only other numbers, is 'not on the account'", () => {
    assert.deepEqual(R.listedVoiceNumber({ data: [], meta: { total_records: 0 } }, "12057321111"), { listed: false });
    /* a number that merely contains the digits is not the number */
    assert.deepEqual(R.listedVoiceNumber(carrierList(["112139953029"], ["1213995302"]), "12139953029"), { listed: false });
});

test("the voice carrier's list: an answer that cannot be read is thrown, never taken for 'not there'", () => {
    for (const unreadable of [null, undefined, {}, { data: null }, { data: "none" }, { errors: [{ title: "Unauthorized" }] }, "<html>"]) {
        assert.throws(() => R.listedVoiceNumber(unreadable, "12139953029"), /could not be read/);
    }
    assert.throws(() => R.listedVoiceNumber(carrierList(["12139953029"]), ""), /could not be read/);
    assert.throws(() => R.listedVoiceNumber(carrierList(["12139953029", { id: "" }]), "12139953029"), /without an id/);
});

test("Undo: only a number its carrier still has, and has not been told to let go, comes back", () => {
    assert.deepEqual(R.undoDecision({ listed: true, terminated: false }), { ok: true });
    const gone = { ok: false, status: 409, message: "The carrier no longer has this number, so it cannot be brought back." };
    assert.deepEqual(R.undoDecision({ listed: false }), gone);
    assert.deepEqual(R.undoDecision({ listed: true, terminated: true }), gone);
    /* anything that is not a clear yes is a no */
    for (const unclear of [null, undefined, {}, { listed: "true" }, { listed: 1 }]) assert.deepEqual(R.undoDecision(unclear), gone);
});

test("the nightly job: what it does with each answer the carrier can give", () => {
    assert.equal(R.voiceReleaseStep({ listed: false }, true), "absent");
    assert.equal(R.voiceReleaseStep({ listed: true, id: "x", terminated: true }, true), "already");
    assert.equal(R.voiceReleaseStep({ listed: true, id: "x", terminated: false }, true), "terminate");
    /* the company's database could not be found: a number the carrier still has is kept ... */
    assert.equal(R.voiceReleaseStep({ listed: true, id: "x", terminated: false }, false), "keep");
    /* ... and one it no longer has is archived all the same */
    assert.equal(R.voiceReleaseStep({ listed: false }, false), "absent");
    assert.equal(R.voiceReleaseStep({ listed: true, id: "x", terminated: true }, false), "already");
    assert.equal(R.voiceReleaseStep(null, true), "absent");
});

test("NEGATIVE CONTROL VOICE_NUMBER_RELEASE_MODE: the carrier is told to let a number go only when it says exactly 'release'", () => {
    for (const release of ["release", " RELEASE ", "Release"]) assert.equal(R.voiceReleaseMode(release), "release");
    /* unset, the old word, a typo, a truthy word: none of them switches it on */
    for (const held of [undefined, null, "", "report", "enforce", "on", "true", "yes", "1", "releases", "releas"]) assert.equal(R.voiceReleaseMode(held), "report", String(held));
});

test("a released number that is in use again, released again since, or back in stock is not this row's to give back", () => {
    const row = { uuid: "old", company_uuid: "company-m", did_number: "+12125550150", deleted_at: "2026-09-01 10:00:00" };
    assert.deepEqual(R.numberReuse(row, [row], null), { reused: false });
    assert.deepEqual(R.numberReuse(row, [], undefined), { reused: false });
    /* on an account again - stored either way */
    assert.deepEqual(R.numberReuse(row, [row, { uuid: "new", did_number: "12125550150", deleted_at: null }], null), { reused: true, where: "account" });
    /* released a second time, later */
    assert.deepEqual(R.numberReuse(row, [row, { uuid: "new", did_number: "+12125550150", deleted_at: "2026-09-20 10:00:00" }], null), { reused: true, where: "released-later" });
    /* an OLDER release of the same number does not hold this one back: this is the latest */
    assert.deepEqual(R.numberReuse(row, [row, { uuid: "older", did_number: "+12125550150", deleted_at: "2026-08-01 10:00:00" }], null), { reused: false });
    /* in stock again - on sale, held for a buyer, or being ordered */
    for (const status of ["free", "held", "ordering"]) assert.deepEqual(R.numberReuse(row, [row], [{ status, company_uuid: null }]), { reused: true, where: "shelf", status });
    /* sold again, to another company - or to nobody that can be named */
    assert.deepEqual(R.numberReuse(row, [row], [{ status: "sold", company_uuid: "company-x" }]), { reused: true, where: "shelf-sold", status: "sold" });
    assert.deepEqual(R.numberReuse(row, [row], [{ status: "sold", company_uuid: null }]), { reused: true, where: "shelf-sold", status: "sold" });
    assert.deepEqual(R.numberReuse(row, [row], {}), { reused: false });
    /* a row of another number says nothing about this one */
    assert.deepEqual(R.numberReuse(row, [{ uuid: "x", did_number: "+12125550151", deleted_at: null }], null), { reused: false });
    /* dates that cannot be read are not taken for "earlier" */
    assert.equal(R.numberReuse(row, [{ uuid: "new", did_number: "+12125550150", deleted_at: "not a date" }], null).reused, true);
    assert.equal(R.numberReuse({ uuid: "old", did_number: "+12125550150", deleted_at: null }, [{ uuid: "new", did_number: "+12125550150", deleted_at: "2026-09-20" }], null).reused, true);
    assert.match(R.releaseSupersededLine({ didNumber: "+12125550150", reuse: { reused: true, where: "account" } }), /^NUMBER_RELEASE_SUPERSEDED number=\+12125550150 reason=the number is on an account again, so its carrier was NOT asked to let it go; this old row is archived\.$/);
    assert.match(R.releaseSupersededLine({ didNumber: "+12125550150", reuse: { reused: true, where: "shelf", status: "free" } }), /in the platform's own stock \(free\)/);
    assert.match(R.releaseSupersededLine({ didNumber: "+12125550150", reuse: { reused: true, where: "shelf-sold", status: "sold" } }), /reason=the number was sold again from the platform's own stock, to another company, so its carrier was NOT asked/);
    assert.equal(R.UNDO_REUSED, "This number has been given out again, or returned to stock, since it was released, so it cannot be brought back.");
});

test("NEGATIVE CONTROL: a number its own company bought off the platform's stock is NOT in use again - a stock row that says sold, to that company, is the ordinary state of a customer's number", () => {
    const row = { uuid: "old", company_uuid: "company-m", did_number: "+12125550150", deleted_at: "2026-09-01 10:00:00" };
    const own = { status: "sold", company_uuid: "company-m" };
    assert.deepEqual(R.numberReuse(row, [row], [own]), { reused: false });
    assert.deepEqual(R.numberReuse(row, [row], own), { reused: false }, "one row, not in a list");
    assert.deepEqual(R.shelfReuse(row, [own]), { reused: false });
    /* what the stock has no more to say about: an order that failed, a number already given up */
    for (const status of ["failed", "released", "", "SOLD "]) {
        assert.deepEqual(R.numberReuse(row, [row], [{ status, company_uuid: status.trim() ? "company-m" : null }]), { reused: false }, status);
    }
    assert.deepEqual(R.numberReuse(row, [row], [{ status: "failed", company_uuid: "company-x" }, { status: "released", company_uuid: "company-x" }]), { reused: false });
    /* the other rows of the number still decide first: bought off the shelf, released, and on an account again */
    assert.deepEqual(R.numberReuse(row, [row, { uuid: "new", did_number: "+12125550150", deleted_at: null }], [own]), { reused: true, where: "account" });
    /* a released row that names no company owns no sale */
    assert.equal(R.numberReuse({ uuid: "old", did_number: "+12125550150", deleted_at: "2026-09-01" }, [], [{ status: "sold", company_uuid: null }]).reused, true);
    assert.equal(R.numberReuse({ uuid: "old", company_uuid: "", did_number: "+12125550150", deleted_at: "2026-09-01" }, [], [{ status: "sold", company_uuid: "" }]).reused, true);
    /* any one row that says stock, or somebody else's, is enough */
    assert.equal(R.numberReuse(row, [row], [own, { status: "free", company_uuid: null }]).reused, true);
});

test("the stock row of a number its carrier has given up: what is written on it, and the line", () => {
    const when = new Date("2026-10-02T02:30:00Z");
    assert.equal(R.shelfGivenUpNote("released", when), "given back to the carrier 2026-10-02, after its 30 days released");
    assert.equal(R.shelfGivenUpNote("already", when), "already terminated at the carrier 2026-10-02, after its 30 days released");
    assert.equal(R.shelfGivenUpNote("absent", when), "no longer on the carrier's account 2026-10-02, after its 30 days released");
    assert.ok(R.shelfGivenUpNote("released").length <= 255, "it fits the column");
    assert.match(R.shelfReleasedLine({ didNumber: "+12125550150", rows: 1 }), /^NUMBER_SHELF_ROW_RELEASED number=\+12125550150 rows=1 - .* marked released, not put back on sale\.$/);
});

test("what a person is told when a number is released is true whichever way the nightly job is set", () => {
    const FAX = "Number released. It is kept for 30 days in case you need it back, then given back to the carrier.";
    assert.equal(R.CALL_NUMBER_RELEASED, "Number released. It is kept for 30 days in case you need it back. After that it cannot be brought back.");
    assert.equal(R.releasedSentence(true, FAX), FAX, "a fax line is given back to its carrier, and is told so");
    assert.equal(R.releasedSentence(false, FAX), R.CALL_NUMBER_RELEASED);
    assert.equal(R.releasedSentence(undefined, FAX), R.CALL_NUMBER_RELEASED);
    assert.equal(R.releasedSentence(true, ""), R.CALL_NUMBER_RELEASED, "with no fax sentence to give, the one that promises less");
    assert.equal(R.UNDO_NOT_WAITING, "That number is not waiting to be released, or its 30 days are over and it can no longer be brought back.");
    /* NEGATIVE CONTROL: nothing a call number's owner is told says what the carrier was told */
    for (const said of [R.CALL_NUMBER_RELEASED, R.UNDO_NOT_WAITING]) assert.equal(/carrier/i.test(said), false, said);
});

test("a number the nightly job may not release is counted, not failed - and the run ends with one line saying how many", () => {
    const held = R.voiceReleaseReport({ didNumber: "+12125550150", carrierId: "abc" });
    assert.ok(held instanceof Error);
    assert.equal(held.message, R.voiceReleaseReportLine({ didNumber: "+12125550150", carrierId: "abc" }));
    assert.equal(R.isVoiceReleaseReport(held), true);
    /* NEGATIVE CONTROL: a failure that only quotes the words is still a failure */
    for (const other of [new Error(held.message), new Error("VOICE_NUMBER_RELEASE_REPORT"), { voiceReleaseReport: "true" }, null, undefined]) assert.equal(R.isVoiceReleaseReport(other), false);
    assert.equal(R.voiceReleasePendingLine(0), "VOICE_NUMBER_RELEASE_PENDING count=0 - no released call number is waiting on VOICE_NUMBER_RELEASE_MODE.");
    assert.equal(R.voiceReleasePendingLine(1), "VOICE_NUMBER_RELEASE_PENDING count=1 - 1 call number is released more than 30 days ago, still held by the voice carrier and still being paid for. NOT released: VOICE_NUMBER_RELEASE_MODE is not `release`. Each has a VOICE_NUMBER_RELEASE_REPORT line above.");
    assert.match(R.voiceReleasePendingLine(15), /^VOICE_NUMBER_RELEASE_PENDING count=15 - 15 call numbers are released more than 30 days ago,/);
    for (const odd of [-1, 1.5, "3", null, undefined, NaN]) assert.match(R.voiceReleasePendingLine(odd), /count=0 /, String(odd));
});

test("release-forwarding acts on the row it is handed - and a row half-named finds nothing rather than everything", () => {
    assert.deepEqual(R.forwardingRow("+12125550150", { uuid: "did-1", company_uuid: "company-m" }), { uuid: "did-1", company_uuid: "company-m" });
    /* no row named: as it was, for a caller that has not been changed */
    assert.deepEqual(R.forwardingRow("+12125550150"), { did_number: "+12125550150" });
    assert.deepEqual(R.forwardingRow("+12125550150", null), { did_number: "+12125550150" });
    /* NEGATIVE CONTROL: a row named without its id, or without its company, never widens to "any row" */
    for (const half of [{}, { uuid: "did-1" }, { company_uuid: "company-m" }, { uuid: "", company_uuid: "" }, { uuid: null, company_uuid: undefined }]) {
        const where = R.forwardingRow("+12125550150", half);
        assert.deepEqual(Object.keys(where).sort(), ["company_uuid", "uuid"], JSON.stringify(half));
        assert.ok(where.uuid && where.company_uuid, "neither is blank: a blank would match rows that have none");
        assert.equal("did_number" in where, false);
    }
    assert.match(R.menuNotUnlinkedLine({ didNumber: "+12125550150" }), /^NUMBER_RELEASE_MENU_NOT_UNLINKED number=\+12125550150 - /);
});

test("the lines the nightly job writes name the number and the reason, and never the request", () => {
    /* an error from the HTTP library carries the request it made - headers, and so the carrier's key */
    const error = Object.assign(new Error("Request failed with status code 422"), {
        response: { status: 422, data: { errors: [{ title: "Invalid", detail: "DID is already terminated" }] } },
        config: { headers: { "Api-Key": "made-up-carrier-key-0123456789" }, url: "https://carrier.invalid/v3/dids/abc" },
    });
    const refused = R.voiceReleaseRefusedLine({ didNumber: "+12125550150", carrierId: "abc", error });
    assert.equal(refused, "VOICE_NUMBER_RELEASE_REFUSED number=+12125550150 carrier_id=abc status=422 reason=DID is already terminated");
    const asking = R.voiceReleaseRefusedLine({ didNumber: "+12125550150", error: new Error("connect ETIMEDOUT"), asking: true });
    assert.equal(asking, "VOICE_NUMBER_RELEASE_REFUSED number=+12125550150 carrier_id=unknown reason=the voice carrier could not be asked whether it still holds the number: connect ETIMEDOUT");
    for (const line of [refused, asking, R.undoUncheckedLine({ didNumber: "+12125550150", companyUuid: "c-1", error })]) {
        assert.equal(line.includes("made-up-carrier-key"), false);
        assert.equal(/Api-Key|headers/.test(line), false);
    }
    assert.match(R.voiceAlreadyReleasedLine({ didNumber: "+12125550150" }), /^VOICE_NUMBER_ALREADY_RELEASED number=\+12125550150 carrier_id=none reason=the voice carrier does not list this number/);
    assert.match(R.voiceAlreadyReleasedLine({ didNumber: "+12125550150", carrierId: "abc", terminated: true }), /already has this number down as terminated, so it was not asked a second time/);
    assert.match(R.voiceReleasedLine({ didNumber: "+12125550150", carrierId: "abc" }), /^VOICE_NUMBER_RELEASED number=\+12125550150 carrier_id=abc /);
    assert.equal(R.voiceReleaseReportLine({ didNumber: "+12125550150", carrierId: "abc" }),
        "VOICE_NUMBER_RELEASE_REPORT number=+12125550150 carrier_id=abc reason=the voice carrier still holds this number and VOICE_NUMBER_RELEASE_MODE is not `release`, so it was NOT released and the row is kept. It would have been terminated at the carrier.");
    assert.match(R.noCompanyDatabaseLine({ didNumber: "+12125550150", companyUuid: "c-1" }), /^NUMBER_RELEASE_NO_COMPANY_DATABASE number=\+12125550150 company=c-1 /);
});

test("the record of a nightly release is in the shape the carrier calls have always been kept in", () => {
    const did = { company_uuid: "c-1", user_uuid: null, created_by: "u-1" };
    assert.deepEqual(R.releaseAudit({ didNumber: "+12125550150", did, outcome: "absent" }),
        { user_uuid: "u-1", company_uuid: "c-1", action: "releaseNumber", request_payload: { api: "v3", did_number: "12125550150" }, response_payload: { absent_at_carrier: true }, success: true });
    assert.deepEqual(R.releaseAudit({ didNumber: "+12125550150", did, outcome: "released", carrierId: "abc" }).response_payload, { terminated: true, did_id: "abc" });
    assert.deepEqual(R.releaseAudit({ didNumber: "+12125550150", did, outcome: "already", carrierId: "abc" }).response_payload, { already_terminated: true, did_id: "abc" });
});

/* =============================================================================
 * A3. What a voice number costs
 * ========================================================================== */

const charge = (extra = {}) => R.voicePurchaseCharge(Object.assign({ monthlyPrice: 4.33, payablePerNumber: 2.17, count: 1 }, extra));

test("the charge is the server's sum: the prorated price of one number, times how many", () => {
    assert.deepEqual(charge(), { ok: true, cents: 217, amount: 2.17, monthlyPrice: 4.33, count: 1 });
    assert.deepEqual(charge({ count: 3 }), { ok: true, cents: 651, amount: 6.51, monthlyPrice: 4.33, count: 3 });
    /* cents, so thirds do not drift */
    assert.equal(charge({ payablePerNumber: 0.1, count: 3 }).cents, 30);
    assert.equal(charge({ payablePerNumber: 19.99, count: 7 }).amount, 139.93);
    /* figures arrive as text from the database */
    assert.deepEqual(charge({ monthlyPrice: "4.330", payablePerNumber: "2.17" }).cents, 217);
});

test("no amount from the browser is fine; an amount within a cent is fine; ours is what is charged either way", () => {
    for (const none of [undefined, null, ""]) assert.equal(charge({ browserAmount: none }).cents, 217);
    for (const close of [2.17, "2.17", 2.16, 2.18, 2.1700001]) assert.deepEqual([charge({ browserAmount: close }).ok, charge({ browserAmount: close }).cents], [true, 217], String(close));
});

test("NEGATIVE CONTROL: an amount from the browser that differs by more than a cent is refused, with ours in the sentence", () => {
    const sentence = "The amount due for this number is $2.17, not $0.50. Nothing was charged - please refresh the page and try again.";
    assert.deepEqual(charge({ browserAmount: 0.5 }), { ok: false, status: 422, message: sentence });
    assert.deepEqual(charge({ browserAmount: "0.50" }), { ok: false, status: 422, message: sentence });
    for (const wrong of [0, 0.01, 2.15, 2.19, 2.2, 21.7, 217, -2.17]) assert.equal(charge({ browserAmount: wrong }).ok, false, String(wrong));
    /* not a number at all is not "no amount" */
    for (const junk of ["free", "NaN", {}, [], true, "2.17abc", Infinity]) {
        const out = charge({ browserAmount: junk });
        assert.equal(out.ok, false, String(junk));
        assert.match(out.message, /^The amount due for this number is \$2\.17, not /);
    }
    assert.equal(charge({ count: 3, browserAmount: 2.17 }).message, "The amount due for these 3 numbers is $6.51, not $2.17. Nothing was charged - please refresh the page and try again.");
});

test("NEGATIVE CONTROL: a number whose price cannot be worked out is not sold, whatever the browser says", () => {
    const noPrice = { ok: false, status: 422, message: "This number's price is not set, so it cannot be bought here." };
    for (const monthly of [null, undefined, "", 0, -1, "abc", NaN, false]) assert.deepEqual(charge({ monthlyPrice: monthly, browserAmount: 0.5 }), noPrice, String(monthly));
    for (const each of [null, undefined, "", "abc", NaN, -0.5]) assert.deepEqual(charge({ payablePerNumber: each, browserAmount: 0.5 }), noPrice, String(each));
    /* no days left in the period: nothing can be charged, so nothing is sold */
    assert.deepEqual(charge({ payablePerNumber: 0, browserAmount: 0 }), { ok: false, status: 422, message: "There are no days left in this billing period to charge a number for. Renew the plan, then buy the number." });
    for (const count of [0, -1, 1.5, null, undefined, "two"]) assert.equal(charge({ count }).ok, false, String(count));
});

test("a new number row keeps the monthly price the purchase states - not the first, prorated charge", () => {
    /* what the payment webhook builds from the payment: amount is what was charged, monthly_cost the package's price */
    assert.equal(R.monthlyCostToStore({ amount: 2.17, monthly_cost: 4.33 }), 4.33);
    assert.equal(R.monthlyCostToStore({ amount: 6.51, monthly_cost: "4.33" }), 4.33);
    /* an included number: nothing a month */
    assert.equal(R.monthlyCostToStore({ amount: 0, monthly_cost: 0 }), 0);
    /* NEGATIVE CONTROL: the old rule stored the first charge */
    assert.notEqual(R.monthlyCostToStore({ amount: 2.17, monthly_cost: 4.33 }), 2.17);
    /* a caller that states no monthly cost is left with what it had before */
    assert.equal(R.monthlyCostToStore({ amount: 2.17 }), 2.17);
    for (const unstated of [null, undefined, "", "abc", -1, true]) assert.equal(R.monthlyCostToStore({ amount: 2.17, monthly_cost: unstated }), 2.17, String(unstated));
    assert.equal(R.monthlyCostToStore(null), undefined);
});

/* =============================================================================
 * B1. A fax has arrived
 * ========================================================================== */

const smsAnswer = (result) => ({ status: 200, data: { success: true, data: { message: "Success", result } } });

test("a first arrival is only what the SMS service says is one - the boolean true, once", () => {
    assert.deepEqual(R.faxFirstReceived(smsAnswer({ first_received: true, fax: { faxId: "f-1", pages: 3 }, billing: { action: "none" } })), { first: true, pages: 3 });
    for (const not of [{ first_received: false }, { first_received: "true" }, { first_received: 1 }, {}, { fax: { pages: 3 } }, { duplicate: true }, { ignored: "no fax id" }]) {
        assert.deepEqual(R.faxFirstReceived(smsAnswer(not)), { first: false, pages: null });
    }
    for (const unreadable of [null, undefined, {}, { data: null }, { data: { data: {} } }]) assert.deepEqual(R.faxFirstReceived(unreadable), { first: false, pages: null });
    /* the page count: the SMS service's, else the event's, else not known */
    assert.equal(R.faxFirstReceived(smsAnswer({ first_received: true, fax: { pages: null } }), 4).pages, 4);
    assert.equal(R.faxFirstReceived(smsAnswer({ first_received: true }), "5").pages, 5);
    assert.equal(R.faxFirstReceived(smsAnswer({ first_received: true, fax: { pages: "many" } }), undefined).pages, null);
});

const PERSON = { uuid: "u-1", first_name: "Ada", last_name: "Admin", email: "ada@example.com", extension: 1001 };
const notice = (extra = {}) => R.faxReceivedNotice(Object.assign({ person: PERSON, domain: "test.mycountrymobile.com", site: "https://portal.example.com/", line: "+12125550100", from: "+14155550199", faxId: "fax-123", pages: 3, now: new Date("2026-10-02T10:00:00.000Z") }, extra));

test("the in-browser notice is what socket-presence-api needs, and its payload is the document's", () => {
    const out = notice();
    assert.deepEqual(out.socket, {
        domain: "test.mycountrymobile.com", extension: "1001", type: "fax_received", from: "+14155550199", didNumber: "+12125550100",
        time: "2026-10-02T10:00:00.000Z", description: "New fax from +14155550199",
        payload: { type: "fax_received", did_number: "+12125550100", from: "+14155550199", fax_id: "fax-123", pages: 3 },
    });
    assert.equal(out.type, "fax_received");
    /* the five fields that service refuses a notice without */
    for (const needed of ["extension", "type", "domain", "from", "time"]) assert.ok(out.socket[needed], needed);
    /* a sender that is not known is still a notice */
    const unknown = notice({ from: "" });
    assert.deepEqual([unknown.socket.from, unknown.socket.payload.from, unknown.socket.description], ["an unknown number", null, "New fax from an unknown number"]);
    assert.equal(notice({ pages: undefined }).socket.payload.pages, null);
});

test("the e-mail says who, which line, how many pages and where to read it", () => {
    const out = notice();
    assert.equal(out.email.subject, "New fax from +14155550199 on +12125550100");
    assert.equal(out.link, "https://portal.example.com/inbox?tab=fax");
    assert.ok(out.email.html.includes("<p>Hello Ada,</p>"));
    assert.ok(out.email.html.includes("A fax from <b>+14155550199</b> has arrived on your fax line <b>+12125550100</b>. It has 3 pages."));
    assert.ok(out.email.html.includes('<a href="https://portal.example.com/inbox?tab=fax">Open the Fax tab of your Inbox</a>'));
    assert.ok(notice({ pages: 1 }).email.html.includes("It has 1 page."));
    assert.equal(notice({ pages: null }).email.html.includes("It has"), false);
    /* no site to link to: it says where to look instead */
    for (const site of ["", null, "portal.example.com", "javascript:alert(1)"]) {
        const none = notice({ site });
        assert.equal(none.link, "", String(site));
        assert.equal(none.email.html.includes("<a "), false);
        assert.ok(none.email.html.includes("Sign in and open Inbox, then Fax, to read it."));
    }
    /* a name is text, never markup */
    assert.ok(notice({ person: Object.assign({}, PERSON, { first_name: "<b>Ada</b>" }) }).email.html.includes("Hello &lt;b&gt;Ada&lt;/b&gt;,"));
});

test("NEGATIVE CONTROL: no document is attached and none is linked - the notice is never given one, and has nowhere to put one", () => {
    /* even handed the document's address and name by mistake, nothing of them comes out */
    const out = R.faxReceivedNotice({
        person: PERSON, domain: "test.mycountrymobile.com", site: "https://portal.example.com", line: "+12125550100", from: "+14155550199", faxId: "fax-123", pages: 3,
        mediaUrl: "https://files.example.com/c-1/fax/secret-document.pdf", storedMediaUrl: "https://files.example.com/stored.pdf", previewUrl: "https://files.example.com/preview.png", fileName: "diagnosis.pdf",
    });
    const everything = JSON.stringify(out);
    for (const leak of ["secret-document", "stored.pdf", "preview.png", "diagnosis", "files.example.com", "mediaUrl", "fileName", "previewUrl"]) assert.equal(everything.includes(leak), false, leak);
    /* the one link there is goes to the Inbox, and there is exactly one */
    assert.deepEqual(out.email.html.match(/href="[^"]*"/g), ['href="https://portal.example.com/inbox?tab=fax"']);
    assert.equal(/attach/i.test(out.email.subject), false);
    assert.deepEqual(Object.keys(out.email).sort(), ["html", "subject"], "an e-mail here has a subject and a body, and no attachment field");
});

test("who is sent what: e-mail follows the person's own choice for messages; the in-browser notice is always sent", () => {
    const domain = "test.mycountrymobile.com";
    /* personNotify.personChoice of the `sms` event: chosen, or the platform's default (e-mail on) */
    assert.deepEqual(R.faxNoticePlan({ email: true, socket: true }, PERSON, domain), { email: true, socket: true, sms: false, push: false, phone: "" });
    /* NEGATIVE CONTROL: somebody who switched message e-mails off is not sent one */
    assert.equal(R.faxNoticePlan({ email: false, socket: true }, PERSON, domain).email, false);
    /* in-browser alerts switched off for messages: the notice is still sent - it is what refreshes the Inbox */
    assert.equal(R.faxNoticePlan({ email: false, socket: false }, PERSON, domain).socket, true);
    /* nothing to address it to */
    assert.equal(R.faxNoticePlan({ email: true }, Object.assign({}, PERSON, { email: "" }), domain).email, false);
    assert.equal(R.faxNoticePlan({ email: true }, Object.assign({}, PERSON, { extension: null }), domain).socket, false);
    assert.equal(R.faxNoticePlan({ email: true }, PERSON, "").socket, false);
    /* never a text or a push */
    assert.deepEqual([R.faxNoticePlan({ email: true, sms: true, push: true }, PERSON, domain).sms, R.faxNoticePlan({ email: true, sms: true, push: true }, PERSON, domain).push], [false, false]);
});

test("the three lines about a notice carry ids and the line, and nothing else", () => {
    assert.equal(R.faxNotifiedLine({ faxId: "fax-123", companyUuid: "c-1", line: "12125550100", summary: "email=yes socket=yes sms=no push=no delivered=socket,email" }),
        "FAX_RECEIVED_NOTIFIED fax=fax-123 company=c-1 line=+12125550100 email=yes socket=yes sms=no push=no delivered=socket,email");
    assert.match(R.faxNobodyToTellLine({ faxId: "fax-123", companyUuid: "c-1", line: "+12125550100" }), /^FAX_RECEIVED_NOBODY_TO_TELL fax=fax-123 company=c-1 line=\+12125550100 - the line is not assigned to a person/);
    assert.match(R.faxNotifyFailedLine({ faxId: "fax-123", companyUuid: "c-1", line: "+12125550100", error: new Error("connect ECONNREFUSED 127.0.0.1:3002") }), /^FAX_RECEIVED_NOTIFY_FAILED fax=fax-123 company=c-1 line=\+12125550100 reason=connect ECONNREFUSED 127\.0\.0\.1:3002 /);
});

/* =============================================================================
 * C. A company's fax history
 * ========================================================================== */

const NOW = new Date("2026-10-02T09:30:00.000Z");
const asked = (body) => R.ledgerRequest(body, NOW);

test("history: nothing asked for is the current month, page 1, the default page size", () => {
    assert.deepEqual(asked({}), { ok: true, from: "2026-10-01", to: "2026-10-31", line: null, direction: null, status: null, page: 1, limit: 50 });
    for (const empty of [undefined, null, "", [], "body"]) assert.equal(asked(empty).ok, true);
    assert.deepEqual(R.currentMonth(new Date("2028-02-29T23:59:59.999Z")), { from: "2028-02-01", to: "2028-02-29" });
    assert.deepEqual(R.currentMonth(new Date("2026-12-31T23:59:59.999Z")), { from: "2026-12-01", to: "2026-12-31" });
    /* in UTC, whatever the server's clock zone */
    assert.deepEqual(R.currentMonth(new Date("2026-11-01T00:00:00.000Z")), { from: "2026-11-01", to: "2026-11-30" });
});

test("history: what may be asked for", () => {
    assert.deepEqual(asked({ from: "2026-09-01", to: "2026-09-30", line: "+1 212 555 0100".replace(/ /g, ""), direction: "outbound", status: "failed", page: 3, limit: 200 }),
        { ok: true, from: "2026-09-01", to: "2026-09-30", line: "+12125550100", direction: "outbound", status: "failed", page: 3, limit: 200 });
    assert.equal(asked({ line: "12125550100" }).line, "+12125550100");
    assert.equal(asked({ line: 12125550100 }).line, "+12125550100");
    assert.deepEqual([asked({ page: "2", limit: "25" }).page, asked({ page: "2", limit: "25" }).limit], [2, 25]);
    /* one side given: the other is the current month's edge */
    assert.deepEqual([asked({ from: "2026-08-15" }).from, asked({ from: "2026-08-15" }).to], ["2026-08-15", "2026-10-31"]);
    assert.deepEqual([asked({ to: "2026-10-15" }).from, asked({ to: "2026-10-15" }).to], ["2026-10-01", "2026-10-15"]);
    for (const status of ["delivered", "received", "failed", "pending"]) assert.equal(asked({ status }).status, status);
    for (const direction of ["outbound", "inbound"]) assert.equal(asked({ direction }).direction, direction);
});

test("NEGATIVE CONTROL: history refuses what it must, each with one sentence", () => {
    const refused = (body, message) => assert.deepEqual(asked(body), { ok: false, status: 422, message }, JSON.stringify(body));
    for (const from of ["2026-13-01", "2026-02-30", "02/10/2026", "2026-10-1", "yesterday", 20261001, {}]) refused({ from }, "From must be a date written as YYYY-MM-DD.");
    for (const to of ["2026-00-10", "2026-04-31", "tomorrow", true]) refused({ to }, "To must be a date written as YYYY-MM-DD.");
    refused({ from: "2026-10-02", to: "2026-10-01" }, "From must not be after To.");
    for (const line of ["abc", "+12", "+1212555010012345678901", {}, ["+12125550100"], "+1212555 0100; DROP"]) refused({ line }, "Line must be a fax number.");
    for (const direction of ["sent", "OUTBOUND", 1, {}]) refused({ direction }, "Direction must be outbound or inbound");
    for (const status of ["queued", "sending", "DELIVERED", {}]) refused({ status }, "Status must be delivered, received, failed or pending");
    for (const page of [0, -1, 1.5, "one", "0", {}]) refused({ page }, "Page must be a whole number of at least 1.");
    for (const limit of [0, 201, 1000, -5, 2.5, "all", "201"]) refused({ limit }, "Limit must be a whole number from 1 to 200.");
    assert.equal(R.LEDGER_MAX_LIMIT, 200);
});

test("whose history: somebody who may buy numbers sees the company's; anybody else their own lines", () => {
    const mine = ["+12125550100", "12125550101"];
    assert.deepEqual(R.ledgerScope({ seesAll: true, ownLines: mine, line: null }), { all: true });
    assert.deepEqual(R.ledgerScope({ seesAll: true, ownLines: [], line: "+19995550000" }), { lines: ["+19995550000"] });
    assert.deepEqual(R.ledgerScope({ seesAll: false, ownLines: mine, line: null }), { lines: ["+12125550100", "+12125550101"] });
    assert.deepEqual(R.ledgerScope({ seesAll: false, ownLines: mine, line: "12125550101" }), { lines: ["+12125550101"] });
    /* NEGATIVE CONTROL: a line that is not theirs is nobody's history - and so is having no line at all */
    assert.deepEqual(R.ledgerScope({ seesAll: false, ownLines: mine, line: "+19995550000" }), { lines: [] });
    assert.deepEqual(R.ledgerScope({ seesAll: false, ownLines: [], line: null }), { lines: [] });
    assert.deepEqual(R.ledgerScope({ seesAll: false, ownLines: null, line: "+12125550100" }), { lines: [] });
    /* only the boolean decides */
    assert.deepEqual(R.ledgerScope({ seesAll: undefined, ownLines: mine }), { lines: ["+12125550100", "+12125550101"] });
});

test("what the SMS service is asked: the lines only when the caller does not see everything", () => {
    const request = asked({ direction: "inbound", page: 2, limit: 10 });
    assert.deepEqual(R.ledgerQuery(request, { all: true }), { from: "2026-10-01", to: "2026-10-31", page: 2, limit: 10, direction: "inbound" });
    assert.deepEqual(R.ledgerQuery(asked({ status: "failed" }), { lines: ["+12125550100"] }), { from: "2026-10-01", to: "2026-10-31", page: 1, limit: 50, status: "failed", lines: ["+12125550100"] });
});

const smsRow = (extra = {}) => Object.assign({
    fax_id: "fax-1", created_at: "2026-10-01T10:00:00.000Z", finished_at: "2026-10-01T10:01:00.000Z", did_number: "+12125550100", direction: "outbound",
    remote_number: "+14155550199", status: "delivered", failure_reason: null, pages: 3, settled_pages: 3, allowance_pages: 2, charged_pages: 1, rate: 0.007, cost: 0.007, refunded: false,
}, extra);

test("the answer's rows: the SMS service's metadata, with the line's person", () => {
    const numbers = [{ did_number: "+12125550100", user_uuid: "u-1" }, { did_number: "+12125550101", user_uuid: null }];
    const people = { "u-1": { uuid: "u-1", first_name: "Ada", last_name: "Admin" } };
    const rows = R.ledgerRows([smsRow(), smsRow({ fax_id: "fax-2", did_number: "12125550101", direction: "inbound", status: "received", cost: 0, charged_pages: 0, allowance_pages: 0, rate: null }), smsRow({ fax_id: "fax-3", did_number: "+12125550999" })], numbers, people);
    assert.deepEqual(rows[0], {
        fax_id: "fax-1", created_at: "2026-10-01T10:00:00.000Z", finished_at: "2026-10-01T10:01:00.000Z", did_number: "+12125550100", user_uuid: "u-1", user_name: "Ada Admin",
        direction: "outbound", remote_number: "+14155550199", status: "delivered", failure_reason: null, failure_detail: null, pages: 3, settled_pages: 3, allowance_pages: 2, charged_pages: 1, rate: 0.007, cost: 0.007, refunded: false,
    });
    /* a line that belongs to nobody, and a line that is no longer on the account */
    assert.deepEqual([rows[1].did_number, rows[1].user_uuid, rows[1].user_name, rows[1].rate, rows[1].cost], ["+12125550101", null, null, null, 0]);
    assert.deepEqual([rows[2].user_uuid, rows[2].user_name], [null, null]);
    /* exactly the document's fields, in every row */
    const fields = ["fax_id", "created_at", "finished_at", "did_number", "user_uuid", "user_name", "direction", "remote_number", "status", "failure_reason", "failure_detail", "pages", "settled_pages", "allowance_pages", "charged_pages", "rate", "cost", "refunded"];
    for (const row of rows) assert.deepEqual(Object.keys(row), fields);
    /* money is a number, never text; never negative */
    assert.deepEqual([typeof R.ledgerRows([smsRow({ cost: "0.021", rate: "0.007" })], numbers, people)[0].cost, R.ledgerRows([smsRow({ cost: "0.021", rate: "0.007" })], numbers, people)[0].cost], ["number", 0.021]);
    assert.equal(R.ledgerRows([smsRow({ cost: -1 })], numbers, people)[0].cost, 0);
    assert.deepEqual(R.ledgerRows(null, numbers, people), []);
    assert.deepEqual(R.ledgerRows([null, "row", 7], numbers, people), []);
});

test("a failed fax's row says what the carrier said went wrong - as plain text, and no more than 200 characters of it", () => {
    const row = (detail) => R.ledgerRows([smsRow({ status: "failed", failure_reason: "fax_signaling_error", failure_detail: detail })], [], {})[0];
    assert.deepEqual([row("fs_fax_diconnected_after_permitted_retries").failure_reason, row("fs_fax_diconnected_after_permitted_retries").failure_detail], ["fax_signaling_error", "fs_fax_diconnected_after_permitted_retries"]);
    assert.equal(row("x".repeat(5000)).failure_detail.length, 200);
    assert.equal(row("line one\r\nSet-Cookie: a=b\u0000\u00e9\u2028end").failure_detail, "line oneSet-Cookie: a=bend");
    for (const none of [null, undefined, "", "   ", "\n\t", 42, {}, ["x"], { toString: () => "https://files.example.com/x.pdf" }]) assert.equal(row(none).failure_detail, null);
});

test("NEGATIVE CONTROL: nothing of the document can pass through the rows, whatever the SMS service sends", () => {
    const leaky = smsRow({
        fileName: "diagnosis.pdf", file_name: "diagnosis.pdf", mediaUrl: "https://files.example.com/c-1/fax/secret.pdf", media_url: "https://files.example.com/c-1/fax/secret.pdf",
        storedMediaUrl: "https://files.example.com/stored.pdf", originalMediaUrl: "https://carrier.example.com/original.pdf", previewUrl: "https://files.example.com/preview.png",
        telnyx_details: { telnyx_api_key: "KEY0199A1B2C3D4E5F60718293A4B5C6D7E_zYxWvUtSrQpOnMlKjIhGfE" }, eventIds: ["evt-1"], remoteUserUuid: "u-other", remoteCompanyId: "c-other", remoteName: "Somebody Else",
        /* and a field of the right name carrying the wrong kind of thing */
        status: { toString: () => "https://files.example.com/in-status.pdf" }, failure_reason: ["https://files.example.com/in-reason.pdf"], pages: "https://files.example.com/in-pages.pdf",
        fax_id: { url: "https://files.example.com/in-id.pdf" }, direction: "https://files.example.com/in-direction.pdf", refunded: "https://files.example.com/in-refunded.pdf",
    });
    const out = JSON.stringify(R.ledgerRows([leaky], [{ did_number: "+12125550100", user_uuid: "u-1" }], { "u-1": { uuid: "u-1", first_name: "Ada", last_name: "Admin", email: "ada@example.com" } }));
    for (const leak of ["diagnosis", "files.example.com", "carrier.example.com", "secret.pdf", "preview", "KEY0199", "evt-1", "u-other", "c-other", "Somebody Else", "ada@example.com", "fileName", "mediaUrl", "previewUrl", "telnyx", "eventIds", "remote_name"]) {
        assert.equal(out.includes(leak), false, leak);
    }
});

test("an answer from the SMS service that cannot be read is nothing, not an empty history", () => {
    assert.deepEqual(R.readLedger(smsAnswer({ from: "2026-10-01", to: "2026-10-31", total: 2, page: 1, limit: 50, rows: [smsRow(), smsRow()] })).total, 2);
    assert.deepEqual(R.readLedger(smsAnswer({ from: "2026-10-01", to: "2026-10-31", total: 0, rows: [] })), { from: "2026-10-01", to: "2026-10-31", total: 0, rows: [] });
    for (const unreadable of [null, {}, smsAnswer(null), smsAnswer({ rows: "none", total: 0 }), smsAnswer({ rows: [] }), smsAnswer({ rows: [], total: -1 }), smsAnswer({ rows: [], total: "many" })]) {
        assert.equal(R.readLedger(unreadable), null);
    }
    assert.equal(R.LEDGER_UNREAD, "The fax history could not be read. Please try again.");
});

/* =============================================================================
 * F2. A plan-renewal session signing out
 * ========================================================================== */

test("a plan-renewal session may sign out - itself", () => {
    assert.deepEqual(R.renewalSignOut("POST:/api/logout", { type: "single" }, "u-1"), { allowed: true });
    assert.deepEqual(R.renewalSignOut("POST:/api/logout", { type: "all", user_uuid: "u-1" }, "u-1"), { allowed: true });
    for (const noName of [{ user_uuid: null }, { user_uuid: "" }, {}, null, undefined, "body"]) assert.deepEqual(R.renewalSignOut("POST:/api/logout", noName, "u-1"), { allowed: true });
});

test("NEGATIVE CONTROL: a plan-renewal session cannot sign anybody else out, and gains nothing else", () => {
    assert.deepEqual(R.renewalSignOut("POST:/api/logout", { type: "all", user_uuid: "u-2" }, "u-1"), { allowed: false, refuse: "A plan renewal session can only sign itself out." });
    /* named as anything but plain text is refused, even if it would read as the same person */
    for (const odd of [["u-1"], { toString: () => "u-1" }, 1, true]) assert.deepEqual(R.renewalSignOut("POST:/api/logout", { user_uuid: odd }, "u-1"), { allowed: false, refuse: "A plan renewal session can only sign itself out." });
    /* a session whose own person is not known can name nobody */
    assert.equal(R.renewalSignOut("POST:/api/logout", { user_uuid: "u-1" }, undefined).allowed, false);
    /* every other route is as it was: not allowed by this rule, and not refused by it either */
    for (const other of ["GET:/api/logout", "POST:/api/logout/", "POST:/api/logout-all", "POST:/api/user/info", "DELETE:/api/did/delete-did/1", "POST:/API/LOGOUT", ""]) {
        assert.deepEqual(R.renewalSignOut(other, {}, "u-1"), { allowed: false }, other);
    }
});

/* =============================================================================
 * F7. The carrier's key on its way to the SMS service
 * ========================================================================== */

const FAKE_KEY = "KEY0199A1B2C3D4E5F60718293A4B5C6D7E_zYxWvUtSrQpOnMlKjIhGfE";

test("a fax send: the carrier's credentials leave the body and travel in the header", () => {
    const body = { from: "+12125550100", to: "+14155550199", pageCount: 2, telnyx_details: { telnyx_api_key: FAKE_KEY, telnyx_fax_connection_id: "2791200000000000001" }, usage_charge_deducted: true };
    const before = JSON.stringify(body);
    const out = R.carrierDetailsOutOfBody("fax/send", body);
    assert.equal(R.CARRIER_HEADER, "x-fax-carrier");
    assert.deepEqual(JSON.parse(out.header), { telnyx_api_key: FAKE_KEY, telnyx_fax_connection_id: "2791200000000000001" });
    assert.deepEqual(out.body, { from: "+12125550100", to: "+14155550199", pageCount: 2, usage_charge_deducted: true });
    assert.equal(JSON.stringify(out.body).includes("KEY0199"), false, "nothing of the key is left in the body");
    assert.equal(JSON.stringify(body), before, "the caller's own object is not changed");
    /* a numeric application id is sent as text */
    assert.equal(JSON.parse(R.carrierDetailsOutOfBody("fax/send", { telnyx_details: { telnyx_api_key: FAKE_KEY, telnyx_fax_connection_id: 2791200000000000 } }).header).telnyx_fax_connection_id, "2791200000000000");
});

test("every other call, and a send with no usable credentials, is sent exactly as before", () => {
    const details = { telnyx_api_key: FAKE_KEY, telnyx_fax_connection_id: "conn" };
    for (const endpoint of ["fax/list", "fax/usage", "fax/ledger", "fax/webhook/inbound", "fax/allowance/claim", "sms/send", "fax/send/", "FAX/SEND", "", undefined]) {
        const body = { telnyx_details: details };
        const out = R.carrierDetailsOutOfBody(endpoint, body);
        assert.deepEqual([out.header, out.body === body], [null, true], String(endpoint));
    }
    for (const body of [undefined, null, "text", [], {}, { telnyx_details: null }, { telnyx_details: "KEY" }, { telnyx_details: { telnyx_api_key: "", telnyx_fax_connection_id: "conn" } }, { telnyx_details: { telnyx_api_key: FAKE_KEY } }, { telnyx_details: { telnyx_api_key: 12345, telnyx_fax_connection_id: "conn" } }]) {
        const out = R.carrierDetailsOutOfBody("fax/send", body);
        assert.deepEqual([out.header, out.body === body], [null, true], JSON.stringify(body));
    }
    /* a value that cannot be a header (not plain text) stays where it was, so the send still works */
    const odd = { telnyx_details: { telnyx_api_key: "KEYé\nx", telnyx_fax_connection_id: "conn" } };
    assert.deepEqual([R.carrierDetailsOutOfBody("fax/send", odd).header, R.carrierDetailsOutOfBody("fax/send", odd).body === odd], [null, true]);
});

/* =============================================================================
 * F5. Keeping a carrier event
 * ========================================================================== */

test("a carrier event is kept before it is matched only when the signature is enforced", () => {
    for (const enforce of ["enforce", " ENFORCE ", "Enforce"]) assert.equal(R.webhookSignatureEnforced(enforce), true);
    for (const observe of [undefined, null, "", "observe", "report", "true", "on"]) assert.equal(R.webhookSignatureEnforced(observe), false);
});

/* =============================================================================
 * H1. What the carrier is answered
 * ========================================================================== */

const answerOf = async (handler, route = "inbound") => {
    const out = { statusCode: null, body: undefined, sent: 0 };
    const response = { status(code) { out.statusCode = code; return response; }, json(body) { out.body = body; out.sent += 1; return response; }, send(body) { out.body = body; out.sent += 1; return response; } };
    const lines = [];
    const { error } = console;
    console.error = (...parts) => lines.push(parts.map(String).join(" "));
    try { await R.carrierWebhook(handler, route)({ body: {} }, response); } finally { console.error = error; }
    return { status: out.statusCode, body: out.body, sent: out.sent, lines };
};
const refusal = (message, statusCode) => Object.assign(new Error(message), { statusCode });

test("the carrier is answered { success: true } and nothing else, whatever the handler tries to send", async () => {
    const leaky = async (request, response) => response.status(200).send({ success: true, data: { message: "FAX", getResponseData: { sender_user_uuid: "u-1", sender_company_uuid: "c-1", sender_full_name: "Ada Admin", data: { payload: {} } } } });
    const out = await answerOf(leaky);
    assert.deepEqual([out.status, out.body, out.sent], [200, { success: true }, 1]);
    assert.equal(JSON.stringify(out.body), '{"success":true}');
    /* a handler that answers nothing, sets headers, or returns a value: the same */
    for (const handler of [async () => {}, async (request, response) => { response.set("X-Owner", "u-1"); response.setHeader("X-Company", "c-1"); return { owner: "u-1" }; }, (request, response) => response.status(404).json({ message: "DID details not found." })]) {
        assert.deepEqual((({ status, body, sent }) => [status, body, sent])(await answerOf(handler)), [200, { success: true }, 1]);
    }
});

test("NEGATIVE CONTROL: an event we will never be able to use is answered exactly like one that was taken - the answer does not say which numbers are ours", async () => {
    const taken = await answerOf(async () => {});
    for (const error of [refusal("DID details not found.", 404), refusal("Invalid fax webhook payload.", 422), refusal("You can not send fax to your own company DID number.", 422), refusal("Fax user details not found.", 404)]) {
        const out = await answerOf(async () => { throw error; });
        assert.deepEqual([out.status, JSON.stringify(out.body)], [taken.status, JSON.stringify(taken.body)], error.message);
        assert.equal(out.lines.length, 1);
        assert.match(out.lines[0], /^FAX_WEBHOOK_NOT_USED route=inbound status=4\d\d reason=/);
    }
    assert.deepEqual(R.webhookFailure(refusal("x", 404)), { retry: false, status: 200 });
});

test("NEGATIVE CONTROL: an event that could not be settled is answered 503 and nothing more, so that the carrier sends it again", async () => {
    const smsDown = Object.assign(new Error("SMS API is temporarily unavailable #fax/webhook/inbound"), { statusCode: 503, service: "SMS", name: "SmsApiError" });
    const smsRefused = Object.assign(new Error("Unauthorized"), { statusCode: 401, service: "SMS", name: "SmsApiError" });
    for (const error of [smsDown, smsRefused, new Error("Lost connection to MySQL server"), refusal("refund could not be given back", 500), "a string", null]) {
        const out = await answerOf(async () => { throw error; });
        assert.deepEqual([out.status, JSON.stringify(out.body), out.sent], [503, '{"success":false}', 1], String(error && error.message));
        assert.match(out.lines[0], /^FAX_WEBHOOK_NOT_SETTLED route=inbound/);
    }
    /* a 4xx from the SMS service is NOT ours to swallow: it may be a misconfiguration that is put right */
    assert.deepEqual(R.webhookFailure(smsRefused), { retry: true, status: 503 });
    assert.deepEqual(R.webhookFailure(refusal("x", 399)), { retry: true, status: 503 });
});

test("the line about an event that was not settled says the route and the reason, and nothing of the event", () => {
    const line = R.webhookNotSettledLine({ route: "inbound", error: refusal("DID details not found.", 404), retry: false });
    assert.equal(line, "FAX_WEBHOOK_NOT_USED route=inbound status=404 reason=DID details not found. - the carrier was answered as for any event; it will not send this one again.");
    assert.match(R.webhookNotSettledLine({ route: "failover", error: new Error("boom"), retry: true }), /^FAX_WEBHOOK_NOT_SETTLED route=failover reason=boom - the carrier was answered 503 so that it sends the event again\.$/);
});

/* =============================================================================
 * F3. The other logs
 * ========================================================================== */

test("the access log: every line goes through the request log's redaction before it reaches the file", () => {
    const written = [];
    const stream = R.redactedStream({ write: (line) => { written.push(line); return true; } });
    stream.write("GET /api/didw/logs?securityCode=viewer-code-7Hq2Example&file=api.log 200 3.1 ms 120\n");
    stream.write("POST /api/pay/return?payment_intent=pi_3QxAbc&payment_intent_client_secret=pi_3QxAbc_secret_Zk9Example 200 5 ms 10\n");
    stream.write("POST /api/fax/list 200 27.798 ms 560\n");
    assert.deepEqual(written, [
        "GET /api/didw/logs?securityCode=*****&file=api.log 200 3.1 ms 120\n",
        "POST /api/pay/return?payment_intent=pi_3QxAbc&payment_intent_client_secret=***** 200 5 ms 10\n",
        "POST /api/fax/list 200 27.798 ms 560\n",
    ]);
});

test("the error logs: the finished line is redacted, and only the line", () => {
    const MESSAGE = Symbol.for("message");
    /* winston's `format(fn)()` as far as this needs it */
    const winston = { format: (transform) => () => ({ transform }) };
    const format = R.redactedFormat(winston);
    const info = { level: "error", message: "Sms API call failed", endpoint: `fax/send?token=abc123def456&page=1`, [MESSAGE]: JSON.stringify({ endpoint: "/api/logs?securityCode=viewer-code-7Hq2Example&file=a.log", responseData: { telnyx_api_key: FAKE_KEY }, level: "error", message: "Tenant API call failed" }) };
    const out = format.transform(info);
    assert.equal(out, info);
    assert.equal(out[MESSAGE].includes("viewer-code-7Hq2Example"), false);
    assert.equal(out[MESSAGE].includes("zYxWvUtSrQpOnMlKjIhGfE"), false);
    assert.ok(out[MESSAGE].includes('"message":"Tenant API call failed"'), "the rest of the line is as it was");
    /* a line that is not text yet is left for the formats after it */
    const untouched = { level: "info", message: "x" };
    assert.equal(format.transform(untouched), untouched);
});

/* =============================================================================
 * Z1. A stock number an order took, and then went on without
 * ========================================================================== */

test("a stock number is put back on sale only when this very order took it, and no number row holds it", () => {
    assert.deepEqual(R.shelfPutBack({ takenNow: true, heldRows: 0 }), { ok: true });
});

test("a number whose row only READ sold - the company had it before the order began - is never put back", () => {
    for (const takenNow of [false, undefined, null, "true", 1, {}]) {
        assert.deepEqual(R.shelfPutBack({ takenNow, heldRows: 0 }), { ok: false, why: "this order did not take it from the shelf: its row said sold before the order began" });
    }
    assert.equal(R.shelfPutBack().ok, false);
});

test("a number that a number row holds - on an account, or released - is never put back, and neither is one that could not be looked up", () => {
    for (const heldRows of [1, 2, 30]) assert.deepEqual(R.shelfPutBack({ takenNow: true, heldRows }), { ok: false, why: "the number is on an account, or has been released and is waiting out its 30 days" });
    for (const heldRows of [undefined, null, NaN, -1, 0.5, "many"]) assert.deepEqual(R.shelfPutBack({ takenNow: true, heldRows }), { ok: false, why: "it could not be found out whether the number is on an account" });
});

test("the line that says a stock row was left where it is", () => {
    assert.equal(R.shelfNotPutBackLine({ didNumber: "+12125550140", why: "x" }), "NUMBER_SHELF_NOT_PUT_BACK number=+12125550140 reason=x - its stock row is left as it is, and is NOT put back on sale.");
    assert.match(R.shelfNotPutBackLine(), /number=unknown reason=unknown/);
});

/* =============================================================================
 * R2. The stock row of a number, when its number row is written
 * ========================================================================== */

test("a number row is written for a number that was never in the stock, or whose stock row is sold to that company", () => {
    assert.deepEqual(R.stockRowAtWrite([], "c-1"), { ok: true });
    assert.deepEqual(R.stockRowAtWrite(undefined, "c-1"), { ok: true });
    assert.deepEqual(R.stockRowAtWrite([{ status: "sold", company_uuid: "c-1" }], "c-1"), { ok: true });
    assert.deepEqual(R.stockRowAtWrite({ status: "SOLD", company_uuid: " c-1 " }, "c-1"), { ok: true });
    /* a stock row that says nothing about who has the number does not stand in the way */
    for (const status of ["released", "failed", "ordering"]) assert.deepEqual(R.stockRowAtWrite([{ status, company_uuid: "c-2" }], "c-1"), { ok: true }, status);
});

test("a number row is NOT written for a number the stock says is somebody else's, nobody's, or still on sale", () => {
    const taken = { ok: false, message: "That number has just been taken. Please choose another." };
    assert.deepEqual(R.stockRowAtWrite([{ status: "sold", company_uuid: "c-2" }], "c-1"), taken);
    assert.deepEqual(R.stockRowAtWrite([{ status: "sold", company_uuid: null }], "c-1"), taken);
    assert.deepEqual(R.stockRowAtWrite([{ status: "sold", company_uuid: "c-1" }], ""), taken, "a row for no company is nobody's");
    /* on sale AFTER the claim was run cannot be - unless the claim did not run */
    for (const status of ["free", "held"]) assert.deepEqual(R.stockRowAtWrite([{ status, company_uuid: null }], "c-1"), taken, status);
    assert.equal(R.STOCK_NUMBER_TAKEN, "That number has just been taken. Please choose another.");
    assert.equal(R.stockNotCheckedLine({ didNumber: "+12125550140", why: "x" }), "NUMBER_STOCK_NOT_CHECKED number=+12125550140 reason=x - the number row is written as it always was, without making sure its stock row says sold.");
});

test("a deadlock or a lock-wait timeout inside a transaction stops the number row from being written; nothing else does", () => {
    const deadlock = { parent: { errno: 1213, code: "ER_LOCK_DEADLOCK" } };
    const timeout = { original: { errno: 1205, code: "ER_LOCK_WAIT_TIMEOUT" } };
    assert.equal(R.stockErrorStops(deadlock, true), true);
    assert.equal(R.stockErrorStops(timeout, true), true);
    assert.equal(R.stockErrorStops({ errno: 1213 }, true), true, "the number is read wherever the library put it");
    assert.equal(R.stockErrorStops({ parent: { errno: "1213" } }, true), true);
    /* NEGATIVE CONTROL: with no transaction there is nothing the database has undone, and the row is written as it always was */
    assert.equal(R.stockErrorStops(deadlock, false), false);
    assert.equal(R.stockErrorStops(timeout, false), false);
    /* any other error - a table that is not there, a connection lost - is said in the log and does not stop the row */
    for (const error of [{ parent: { errno: 1146 } }, { parent: { errno: 2006 } }, new Error("connection lost"), {}, null, undefined, "x"]) assert.equal(R.stockErrorStops(error, true), false);
});
