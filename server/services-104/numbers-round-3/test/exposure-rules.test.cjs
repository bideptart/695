/* Closing data exposure - the decisions, on their own. No database, no network:
 *   node --test server/services-104/numbers-round-3/test/exposure-rules.test.cjs
 *
 * EXPOSURE_HELPER points it at an installed copy (dist/helpers/exposure.js)
 * instead of the file beside it, so what is installed is what is tested.
 * Every id below is made up for this file.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const E = require(process.env.EXPOSURE_HELPER || path.join(__dirname, "..", "exposure.js"));

const ME = "u0000000-0000-4000-8000-00000000000a";
const SOMEBODY = "u0000000-0000-4000-8000-00000000000c";
const MINE = "c0000000-0000-4000-8000-000000000001";
const THEIRS = "c0000000-0000-4000-8000-000000000002";

/* =============================================================================
 * S3. Signing out
 * ========================================================================== */

test("signing out ends the caller's own sessions: a body that names the caller, or nobody, is the caller", () => {
    for (const body of [{ user_uuid: ME }, { user_uuid: ` ${ME} ` }, {}, { user_uuid: "" }, { user_uuid: null }, undefined, null]) {
        assert.deepEqual(E.signOutTarget({ uuid: ME }, body), { ok: true, userUuid: ME });
    }
});

test("a body that names somebody else is refused, whatever it is - and never becomes the person to sign out", () => {
    for (const named of [SOMEBODY, "x", 7, true, [ME], { uuid: ME }, [SOMEBODY]]) {
        const rule = E.signOutTarget({ uuid: ME }, { user_uuid: named });
        assert.deepEqual(rule, { ok: false, status: 403, message: "You can only sign out your own sessions." });
        assert.equal(rule.userUuid, undefined);
    }
});

test("nobody signed in signs nobody out", () => {
    for (const auth of [undefined, null, {}, { uuid: "" }, { uuid: "  " }]) assert.equal(E.signOutTarget(auth, { user_uuid: SOMEBODY }).status, 401);
});

/* =============================================================================
 * S4. A carrier's order callback
 * ========================================================================== */

test("a callback that names no order can act on nothing", () => {
    for (const body of [undefined, null, {}, [], "x", { order_id: "" }, { order_id: "   " }, { order_id: null }, { order_id: {} }, { order_id: ["1"] }, { did_number: "+12125550100" }]) {
        assert.deepEqual(E.orderCallback(body), { ok: false });
    }
});

test("a callback that names an order: its id, whether it is only a status, and the number it carries", () => {
    assert.deepEqual(E.orderCallback({ order_id: " ord-1 ", id: 77, did_number: " 12125550100 " }), { ok: true, orderId: "ord-1", statusOnly: false, didId: "77", number: "12125550100" });
    assert.deepEqual(E.orderCallback({ order_id: 5, type: "modify_order_status" }), { ok: true, orderId: "5", statusOnly: true, didId: "", number: "" });
    assert.equal(E.orderCallback({ order_id: "o", did_number: { $ne: null } }).number, "");
});

test("only a row that holds NO number is waiting for one", () => {
    const rows = [{ uuid: "a", did_number: "+12125550100" }, { uuid: "b", did_number: "" }, { uuid: "c", did_number: null }, { uuid: "d", did_number: "pending" }, null];
    assert.deepEqual(E.rowsWaitingForNumber(rows).map((row) => row.uuid), ["b", "c", "d"]);
    assert.deepEqual(E.rowsWaitingForNumber(undefined), []);
});

test("the line that says a callback was ignored names the order and never the body", () => {
    const line = E.callbackIgnoredLine({ orderId: "ord-9", why: "no number on this platform was ordered by it" });
    assert.equal(line, "NUMBER_CALLBACK_IGNORED order=ord-9 reason=no number on this platform was ordered by it - nothing was changed and nothing was kept.");
    assert.match(E.callbackIgnoredLine(), /order=none reason=unknown/);
    assert.equal(E.callbackIgnoredLine({ orderId: "x".repeat(500) }).length < 200, true);
});

/* =============================================================================
 * S4. A company named in a request
 * ========================================================================== */

test("the company a request names: text, or none; anything else is a company nobody has", () => {
    assert.equal(E.namedCompany({ company_uuid: ` ${MINE} ` }), MINE);
    for (const body of [undefined, null, {}, { company_uuid: null }, { company_uuid: undefined }, "x"]) assert.equal(E.namedCompany(body), "");
    for (const odd of [7, true, [MINE], { uuid: MINE }]) assert.notEqual(E.namedCompany({ company_uuid: odd }), MINE);
});

test("a caller acts for their own company only", () => {
    assert.deepEqual(E.ownCompany({ company_uuid: MINE }, MINE), { ok: true, company: MINE });
    assert.deepEqual(E.ownCompany({ company_uuid: MINE }, THEIRS), { ok: false, status: 403, message: "That company is not yours." });
    assert.equal(E.ownCompany({ company_uuid: MINE }, E.namedCompany({ company_uuid: [MINE] })).status, 403);
    for (const auth of [undefined, null, {}, { company_uuid: "" }]) assert.equal(E.ownCompany(auth, MINE).status, 401);
});

/* =============================================================================
 * S5. A number with no payment is the seat's included number
 * ========================================================================== */

test("a seat with an included number left may have it; `used` is the count before", () => {
    assert.deepEqual(E.includedNumberLeft({ did_entitlement_total: 1, did_entitlement_used: 0 }), { ok: true, used: 0 });
    assert.deepEqual(E.includedNumberLeft({ did_entitlement_total: 3, did_entitlement_used: 2 }), { ok: true, used: 2 });
});

test("a seat with none left, or with counts that are not counts, has none", () => {
    for (const seat of [{ did_entitlement_total: 1, did_entitlement_used: 1 }, { did_entitlement_total: 0, did_entitlement_used: 0 }, { did_entitlement_total: 1, did_entitlement_used: 2 },
        { did_entitlement_total: 1, did_entitlement_used: -1 }, { did_entitlement_total: null, did_entitlement_used: null }, { did_entitlement_total: "many", did_entitlement_used: 0 },
        { did_entitlement_total: 1.5, did_entitlement_used: 0 }, {}, null, undefined]) {
        assert.deepEqual(E.includedNumberLeft(seat), { ok: false, message: "This seat has no included number left. Buy a number for it instead." });
    }
});

/* =============================================================================
 * S6. Whose storage a file goes into
 * ========================================================================== */

test("with a session the company is the session's; a body that names another is refused, not swapped", () => {
    assert.deepEqual(E.mediaCompany({ company_uuid: MINE }, MINE), { ok: true, company: MINE, session: true });
    assert.deepEqual(E.mediaCompany({ company_uuid: MINE }, undefined), { ok: true, company: MINE, session: true });
    assert.deepEqual(E.mediaCompany({ company_uuid: MINE }, THEIRS), { ok: false, status: 403, message: "You can only upload to your own company's storage." });
    assert.equal(E.mediaCompany({ company_uuid: MINE }, [MINE]).status, 403);
    assert.equal(E.mediaCompany({ company_uuid: MINE }, THEIRS, E.STORAGE_OWN_COMPANY).message, "You can only ask about your own company's storage.");
    assert.equal(E.mediaCompany({}, MINE).status, 401);
});

test("the internal route has no session: the body decides, as it always has", () => {
    assert.deepEqual(E.mediaCompany(undefined, THEIRS), { ok: true, company: THEIRS, session: false });
    assert.deepEqual(E.mediaCompany(null, undefined), { ok: true, company: "", session: false });
});

/* =============================================================================
 * S7 / SR4. Text that goes into a statement
 * ========================================================================== */

test("a number type is letters, digits, _ and - ; the three the price table holds pass", () => {
    for (const type of ["LOCAL_DID", "MOBILE_DID", "TOLLFREE_DID", "local", "toll-free", "A1"]) assert.equal(E.packageType(type), type);
});

test("anything else is not a type - a quote, a UNION, a space, nothing, too long, not text", () => {
    for (const type of ["LOCAL_DID' UNION SELECT password FROM users -- ", "x'", "a b", "a;b", "a)", "", " ", "x".repeat(41), null, undefined, 7, ["LOCAL_DID"], { type: "LOCAL_DID" }]) {
        assert.equal(E.packageType(type), null);
    }
});

/* =============================================================================
 * SR1. A list narrowed by the caller's words
 * ========================================================================== */

test("a filter pair naming the company - or any column companies are kept apart by - is dropped", () => {
    for (const key of ["company_uuid", "COMPANY_UUID", "company_id", "tenant_uuid", "db_name", "website_uuid"]) {
        assert.deepEqual(E.listFilter([{ key, value: "" }]), [], key);
    }
});

test("a pair naming a path into another table, or anything that is not a plain column name, is dropped", () => {
    for (const key of ["$user.password$", "user.email", "a b", "a;b", "1x", "", "x".repeat(65), "a-b", "`a`", "a'b"]) assert.deepEqual(E.listFilter([{ key, value: "a" }]), [], key);
    for (const key of [null, undefined, 7, ["did_name"], { key: "did_name" }]) assert.deepEqual(E.listFilter([{ key, value: "a" }]), []);
});

test("a pair naming a secret column is dropped", () => {
    for (const key of ["password", "old_password", "otp", "remember_token", "token", "api_key", "key", "voicemail_pin", "pin", "stripe_token", "card_id", "charge_token", "payment_method_id", "two_factor_secret", "password_hash", "salt"]) {
        assert.deepEqual(E.listFilter([{ key, value: "a" }]), [], key);
    }
    /* ... and a column that only looks a little like one is not */
    for (const key of ["opinion", "monkey", "pinned", "keyword", "shipping", "first_name", "role", "site_name", "status", "email", "extension", "bill_no"]) {
        assert.equal(E.listFilter([{ key, value: "a" }]).length, 1, key);
    }
});

test("a value is text, a number, or a list of those; anything else drops the pair", () => {
    assert.equal(E.listFilter([{ key: "role", value: ["ADMIN", "AGENT"] }, { key: "extension", value: 1001 }, { key: "status", value: "" }]).length, 3);
    for (const value of [{ $ne: null }, [{ a: 1 }], null, undefined, true, NaN, () => 1]) assert.deepEqual(E.listFilter([{ key: "status", value }]), []);
});

test("with a list of columns, only those; what is kept is the very pair, in order", () => {
    const first = { key: "did_name", value: "Main" };
    const second = { key: "did_type", value: "L" };
    assert.deepEqual(E.listFilter([first, { key: "user_uuid", value: "" }, { key: "forward_call_actions", value: "x" }, second], E.NUMBER_LIST_COLUMNS), [first, second]);
    assert.deepEqual(E.listFilter([{ key: "bill_no", value: "12" }, { key: "ip_address", value: "1" }, { key: "user_uuid", value: "" }], E.BILLING_LIST_COLUMNS), [{ key: "bill_no", value: "12" }]);
    assert.equal(E.NUMBER_LIST_COLUMNS.includes("user_uuid") || E.NUMBER_LIST_COLUMNS.includes("company_uuid") || E.BILLING_LIST_COLUMNS.includes("company_uuid"), false);
});

test("what is not a list of pairs is no filter", () => {
    for (const filter of [undefined, null, "", "company_uuid", {}, 7, { key: "company_uuid", value: "" }]) assert.deepEqual(E.listFilter(filter), []);
    assert.deepEqual(E.listFilter([null, undefined, "x", 7, [], [{ key: "status", value: "a" }]]), []);
});

/* =============================================================================
 * S5, the way out. Z3. Z4.
 * ========================================================================== */

test("the included number, with its way out: report mode orders it and counts nothing; anything else refuses", () => {
    assert.deepEqual(E.includedNumberFor({ did_entitlement_total: 1, did_entitlement_used: 0 }, undefined), { ok: true, used: 0, count: true });
    assert.deepEqual(E.includedNumberFor({ did_entitlement_total: 1, did_entitlement_used: 0 }, "report"), { ok: true, used: 0, count: true }, "a seat that has one is counted in either mode");
    const none = { uuid: "u-1", did_entitlement_total: 0, did_entitlement_used: 0 };
    for (const mode of [undefined, null, "", "off", "enforce", "true", "reports", 1]) {
        assert.deepEqual(E.includedNumberFor(none, mode), { ok: false, message: "This seat has no included number left. Buy a number for it instead." }, String(mode));
    }
    for (const mode of ["report", "REPORT", " report "]) {
        const rule = E.includedNumberFor(none, mode);
        assert.deepEqual([rule.ok, rule.count, rule.used], [true, false, undefined]);
        assert.equal(rule.line, "INCLUDED_NUMBER_REPORT user=u-1 total=0 used=0 - this seat has no included number left and would have been refused; INCLUDED_NUMBER_MODE=report, so the number is ordered with no payment, as before.");
    }
});

test("what the person is told when nothing could be assigned: the reason, when it is the one reason", () => {
    const none = "This seat has no included number left. Buy a number for it instead.";
    assert.equal(E.assignRefusalMessage([none]), none);
    assert.equal(E.assignRefusalMessage([none, none]), none);
    for (const errors of [[], [none, "User x not found or deleted"], ["Unable to process DID order"], undefined, null, "x"]) assert.equal(E.assignRefusalMessage(errors), "Unable to assign number(s).");
});

test("Z3: a row of the billing list carries what the billing screens read - and none of what they do not", () => {
    for (const hidden of ["id", "charge_token", "payment_method_id", "ip_address", "user_agent", "card_id", "response_text", "tax_calculation_id", "user_uuid", "company_uuid", "did_uuid", "start_date", "renewal_date", "balance", "paid_date", "reason", "updated_at"]) {
        assert.equal(E.BILLING_LIST_SHOWN.includes(hidden), false, hidden);
    }
    /* what src/lib/statement.ts, src/lib/billing-summary.ts and the Invoices screen read off a row */
    for (const read of ["uuid", "bill_no", "plan_uuid", "type", "mode", "desc", "amount", "total_amount", "total_license", "promo_applied", "promo_discount", "refund_amount", "refund_date", "last_four_digit", "brand", "status", "purchase_detail", "tax_amount", "tax_percentage", "tax_detail", "created_at"]) {
        assert.equal(E.BILLING_LIST_SHOWN.includes(read), true, read);
    }
    assert.equal(E.BILLING_LIST_SHOWN.length, 21);
});

test("Z4: a callback names a verification by plain text or a number - anything else names none", () => {
    assert.deepEqual(E.verificationCallback({ address_verification_id: " 19 " }), { ok: true, id: "19" });
    assert.deepEqual(E.verificationCallback({ address_verification_id: 19 }), { ok: true, id: 19 });
    for (const body of [undefined, null, {}, [], "x", { address_verification_id: "" }, { address_verification_id: "  " }, { address_verification_id: null }, { address_verification_id: { $ne: null } }, { address_verification_id: ["19"] }, { address_verification_id: NaN }, { address_verification_id: "x".repeat(101) }, { address_verification_id: true }]) {
        assert.deepEqual(E.verificationCallback(body), { ok: false });
    }
    assert.equal(E.verificationIgnoredLine({ id: "19", status: "Approved", why: "x" }), "IDENTITY_CALLBACK_IGNORED verification=19 status=Approved reason=x - nothing was changed and nothing was kept.");
    assert.match(E.verificationIgnoredLine(), /verification=none status=none reason=unknown/);
});

test("the id on an ignored callback's line cannot begin a second line: its control characters are taken out", () => {
    const forged = "19\nIDENTITY_CALLBACK_IGNORED verification=20 status=Approved reason=made up\r\n\t\u001b[31mred\u0000";
    const line = E.verificationIgnoredLine({ id: forged, status: "Approved", why: "this platform started no verification with that id" });
    assert.equal(line.split(/[\r\n]/).length, 1, "NEGATIVE CONTROL: exactly one line");
    // eslint-disable-next-line no-control-regex
    assert.equal(/[\u0000-\u001f\u007f-\u009f]/.test(line), false, "no control character at all - no line break, no tab, no escape");
    assert.equal(line, "IDENTITY_CALLBACK_IGNORED verification=19IDENTITY_CALLBACK_IGNORED verification=20 status=Approved reas status=Approved reason=this platform started no verification with that id - nothing was changed and nothing was kept.", "what is left of it is cut at 64 characters, on the one line");
    /* an ordinary id, a number, a long one and none are as they were */
    assert.match(E.verificationIgnoredLine({ id: " 19 ", why: "x" }), /^IDENTITY_CALLBACK_IGNORED verification=19 status=none reason=x /);
    assert.match(E.verificationIgnoredLine({ id: 19, why: "x" }), /verification=19 /);
    assert.equal(/verification=x{64} /.test(E.verificationIgnoredLine({ id: "x".repeat(500), why: "x" })), true);
    assert.match(E.verificationIgnoredLine({ id: "\n\r\t", why: "x" }), /verification=none /);
});

test("R3: the status of an ignored callback is written as plain text - no control characters, 40 characters at most, and nothing else of the body", () => {
    assert.equal(E.callbackStatus({ status: "Approved" }), "Approved");
    assert.equal(E.callbackStatus({ status: " Rejected\n" }), "Rejected");
    assert.equal(E.callbackStatus({ status: 7 }), "7");
    assert.equal(E.callbackStatus({ status: "Appr\u0007oved\r\nIDENTITY_CALLBACK_IGNORED verification=1" }), "ApprovedIDENTITY_CALLBACK_IGNORED verifi", "a made-up second line cannot be started: the line break is gone, and it is cut at 40");
    assert.equal(E.callbackStatus({ status: "x".repeat(500) }).length, 40);
    for (const body of [undefined, null, {}, [], "x", { status: null }, { status: "" }, { status: "  " }, { status: { a: 1 } }, { status: ["Approved"] }, { status: true }]) assert.equal(E.callbackStatus(body), "none");
    assert.equal(E.callbackStatus({ status: "Approved", reject_reason: "made-up reason", address_verification_id: "19", secret: "made-up" }), "Approved");
});

test("R1: an id is plain text or a finite number - not a list, an object, an operator, nothing", () => {
    for (const id of ["idn-1", "7", 7, 0]) assert.equal(E.isPlainId(id), true, String(id));
    for (const id of ["", null, undefined, NaN, Infinity, true, ["idn-1"], ["a", "b"], { $ne: null }, { like: "%" }, () => "x"]) assert.equal(E.isPlainId(id), false);
});

test("R1: a lookup is of plain ids - a list finds any one of its members, an operator whatever it matches, and nothing at all finds any row", () => {
    const or = Symbol("or");
    assert.equal(E.plainWhere({ identity_id: "idn-1" }), true);
    assert.equal(E.plainWhere({ identity_id: "idn-1", address_id: 7 }), true);
    assert.equal(E.plainWhere({ [or]: [{ proof_id: "p-1" }, { uuid: "p-1" }] }), true, "an OR the handler wrote, of plain ids");
    for (const where of [
        { identity_id: ["idn-theirs", "idn-mine"] }, { identity_id: ["idn-mine"] }, { identity_id: { $ne: null } }, { uuid: { like: "%" } }, { identity_id: "idn-1", address_id: ["a"] },
        { identity_id: "" }, { identity_id: null }, { identity_id: undefined }, {}, null, undefined, "idn-1", ["idn-1"],
        { [or]: [{ proof_id: ["p-1", "p-2"] }, { uuid: "p-1" }] }, { [or]: [{ proof_id: { $ne: null } }] }, { [or]: "p-1" }, { [or]: [["p-1"]] },
    ]) assert.equal(E.plainWhere(where), false, JSON.stringify(where));
});

test("the sentences", () => {
    assert.equal(E.RETIRED, "This route has been retired.");
    assert.equal(E.RELEASE_INSTEAD, "Call handling is taken off a number with POST /api/did/remove-forward-call-actions.");
    assert.equal(E.NUMBER_NOT_FOUND, "Number not found.");
    assert.equal(E.NOT_YOUR_COMPANY, "That company is not yours.");
    assert.equal(E.UNKNOWN_NUMBER_TYPE, "That number type is not known.");
});
