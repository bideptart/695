/* The pure decisions of helpers/seatsPayment695.js - no database, no network.
 *   SEATS_DIST=<patched dist> node --test decisions.test.cjs
 */
"use strict";
const test = require("node:test");
const assert = require("assert");
const path = require("path");

const seats = require(path.join(path.resolve(process.env.SEATS_DIST || ""), "helpers/seatsPayment695"));

const C = "c0000000-0000-4000-8000-00000000000a";
const people = [{ email: "B@example.com" }, { email: "a@example.com" }];
const expected = { intentId: "pi_abc123456", amount: 3300, currency: "usd", customer: "cus_A", company_uuid: C, seats: 1, tax_calculation_id: "taxcalc_1", seat_order: seats.seatOrder(C, people) };
const intent = (over) => Object.assign({
    id: "pi_abc123456", object: "payment_intent", status: "succeeded", amount: 3300, amount_received: 3300, currency: "usd", customer: "cus_A",
    metadata: { company_uuid: C, triggered_by: "add_member", total_license: "1", tax_calculation_id: "taxcalc_1", seat_order: seats.seatOrder(C, people) },
}, over || {});
const meta = (over) => ({ metadata: Object.assign({}, intent().metadata, over) });

test("clientIntentId reads payment_intent_id, payment_intent (string or object) and client_secret", () => {
    assert.strictEqual(seats.clientIntentId({ payment_intent_id: " pi_1 " }), "pi_1");
    assert.strictEqual(seats.clientIntentId({ payment_intent: { id: "pi_2" } }), "pi_2");
    assert.strictEqual(seats.clientIntentId({ client_secret: "pi_3_secret_xyz" }), "pi_3");
    assert.strictEqual(seats.clientIntentId({ status: "confirmed" }), "");
    assert.strictEqual(seats.clientIntentId(null), "");
});

test("seatOrder ignores order and case, and differs per company and per people", () => {
    assert.strictEqual(seats.seatOrder(C, people), seats.seatOrder(C, [{ email: "a@example.com" }, { email: "b@EXAMPLE.com" }]));
    assert.notStrictEqual(seats.seatOrder(C, people), seats.seatOrder("other", people));
    assert.notStrictEqual(seats.seatOrder(C, people), seats.seatOrder(C, [{ email: "a@example.com" }]));
    assert.match(seats.seatOrder(C, people), /^[0-9a-f]{32}$/);
});

test("a matching succeeded PaymentIntent is accepted; an expanded customer object too", () => {
    assert.strictEqual(seats.judgeIntent(intent(), expected).ok, true);
    assert.strictEqual(seats.judgeIntent(intent({ customer: { id: "cus_A" } }), expected).ok, true);
    assert.strictEqual(seats.judgeIntent(intent(meta({ seat_order: undefined })), expected).ok, true, "pre-patch intents carry no seat_order");
});

const refused = [
    ["missing", null, "PAYMENT_NOT_FOUND"],
    ["another id", intent({ id: "pi_other000001" }), "PAYMENT_NOT_FOUND"],
    ["not a payment intent", intent({ object: "checkout.session" }), "PAYMENT_NOT_FOUND"],
    ["processing", intent({ status: "processing" }), "PAYMENT_NOT_COMPLETED"],
    ["requires_action", intent({ status: "requires_action" }), "PAYMENT_NOT_COMPLETED"],
    ["requires_capture", intent({ status: "requires_capture" }), "PAYMENT_NOT_COMPLETED"],
    ["canceled", intent({ status: "canceled" }), "PAYMENT_NOT_COMPLETED"],
    ["amount", intent({ amount: 3299, amount_received: 3299 }), "AMOUNT_MISMATCH"],
    ["amount received", intent({ amount_received: 100 }), "AMOUNT_MISMATCH"],
    ["currency", intent({ currency: "jpy" }), "CURRENCY_MISMATCH"],
    ["customer", intent({ customer: "cus_B" }), "CUSTOMER_MISMATCH"],
    ["no customer", intent({ customer: null }), "CUSTOMER_MISMATCH"],
    ["company", intent(meta({ company_uuid: "someone-else" })), "COMPANY_MISMATCH"],
    ["purpose", intent(meta({ triggered_by: "add_fund" })), "PURPOSE_MISMATCH"],
    ["seats", intent(meta({ total_license: "2" })), "SEATS_MISMATCH"],
    ["tax", intent(meta({ tax_calculation_id: "taxcalc_2" })), "TAX_MISMATCH"],
    ["people", intent(meta({ seat_order: "0".repeat(32) })), "ORDER_MISMATCH"],
];
for (const [label, pi, code] of refused) {
    test(`refused: ${label} -> 402 ${code}`, () => {
        const verdict = seats.judgeIntent(pi, expected);
        assert.strictEqual(verdict.ok, false);
        assert.strictEqual(verdict.status, 402);
        assert.strictEqual(verdict.code, code);
    });
}

test("a company with no Stripe customer cannot match any PaymentIntent", () => {
    assert.strictEqual(seats.judgeIntent(intent(), Object.assign({}, expected, { customer: "" })).code, "CUSTOMER_MISMATCH");
});

test("zero seats is never a paid order", () => {
    assert.strictEqual(seats.judgeIntent(intent(meta({ total_license: "0" })), Object.assign({}, expected, { seats: 0 })).code, "SEATS_MISMATCH");
});

test("every refusal code has a message without personal data", () => {
    for (const [, , code] of refused) assert.ok(seats.MESSAGES[code] && !/@/.test(seats.MESSAGES[code]));
    assert.ok(seats.MESSAGES.PAYMENT_ALREADY_USED && seats.MESSAGES.SEATS_CHANGED);
});
