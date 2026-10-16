"use strict";
/* Add people: a paid seat is given only for a payment the server has seen
 * succeed. Marker: MCM_SEATS_PAYMENT_V1.
 *
 * WHY THIS EXISTS
 *
 * UserController.addMember skipped creating the Stripe PaymentIntent whenever
 * the request body carried `payment.status`, and then created the people and
 * raised companies.licenses when that status was "confirmed". Nothing asked
 * Stripe. A request with payment.status = "confirmed" got people and licences
 * without paying.
 *
 * WHAT IT DOES NOW
 *
 *   - The browser may still say it confirmed a payment (the 3-D Secure flow:
 *     the server's PaymentIntent answered requires_action, Stripe.js confirmed
 *     it, the form is sent again with payment_intent_id). The server then
 *     RETRIEVES that PaymentIntent from Stripe, in the company's own Stripe mode
 *     (stripeHelper -> CommonHelper.getStripeDetails -> stripeModeStore), and
 *     accepts it only when it is: status succeeded, amount (and amount
 *     received) equal to the amount the server works out now, tax included,
 *     currency usd, customer = the company's Stripe customer, and its metadata
 *     (written by this server when it created it) names this company, the
 *     add_member purpose, the same number of seats, the same tax calculation
 *     and - for intents created after this patch - the same set of people.
 *   - "Confirmed" with no payment reference, or a reference that is not a
 *     PaymentIntent, is refused.
 *   - Each PaymentIntent is used once: payment_intent_uses has a UNIQUE key on
 *     payment_intent_id and the row is written in the same transaction as the
 *     people and the licence count. A second use is refused with 409.
 *   - The people, the licence count and the use record are written in ONE
 *     transaction, with the company row locked and the seats counted again
 *     inside it, so two requests at once cannot both take the same free seat.
 *   - A refusal answers 402 (payment not verified) or 409 (payment already
 *     used, or the seats changed meanwhile) and writes a company_audit_logs row
 *     carrying ids and codes only.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const crypto = require("crypto");
const { QueryTypes } = require("sequelize");

const MARKER = "MCM_SEATS_PAYMENT_V1";
const PURPOSE = "add_member";
const TABLE = "payment_intent_uses";
const db = () => require("../config/database").sequelize;
const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const select = (sql, replacements, transaction) => db().query(sql, { replacements, type: QueryTypes.SELECT, transaction });

class SeatsRefusal extends Error {
    constructor(status, code, message, facts) {
        super(message);
        this.name = "SeatsRefusal";
        this.seatsRefusal = true;
        this.status = status;
        this.code = code;
        this.facts = facts || {};
    }
}

const MESSAGES = {
    NO_PAYMENT_REFERENCE: "We could not verify this payment, so no one was added. Please pay again.",
    NOT_A_PAYMENT_INTENT: "We could not verify this payment, so no one was added. Please pay again.",
    PAYMENT_NOT_FOUND: "We could not find this payment with our payment provider, so no one was added.",
    PAYMENT_NOT_COMPLETED: "This payment has not completed, so no one was added.",
    AMOUNT_MISMATCH: "This payment does not match the amount due, so no one was added.",
    CURRENCY_MISMATCH: "This payment does not match the amount due, so no one was added.",
    CUSTOMER_MISMATCH: "This payment does not belong to this account, so no one was added.",
    COMPANY_MISMATCH: "This payment does not belong to this account, so no one was added.",
    PURPOSE_MISMATCH: "This payment was not made for adding people, so no one was added.",
    SEATS_MISMATCH: "This payment was for a different number of people, so no one was added.",
    TAX_MISMATCH: "This payment does not match the amount due, so no one was added.",
    ORDER_MISMATCH: "This payment was for different people, so no one was added.",
    PAYMENT_ALREADY_USED: "This payment has already been used, so no one was added.",
    SEATS_CHANGED: "The number of free licences changed while these people were being added. No one was added; please try again.",
};
const refusal = (status, code, facts) => new SeatsRefusal(status, code, MESSAGES[code] || "Payment not verified.", facts);

/** The PaymentIntent id the browser names, from any of the keys add-member has
 *  read (payment_intent_id, payment_intent, client_secret), or "". */
function clientIntentId(payment) {
    if (!payment || typeof payment !== "object")
        return "";
    for (const key of ["payment_intent_id", "payment_intent", "client_secret"]) {
        const value = payment[key];
        const raw = value && typeof value === "object" ? value.id : value;
        const id = text(raw).split("_secret_")[0];
        if (id)
            return id;
    }
    return "";
}

/** A short fingerprint of WHO is being added (the company and the e-mail
 *  addresses, sorted, lower case). Stored on the PaymentIntent's metadata by
 *  this server; no address leaves the server, only this hash. */
function seatOrder(company_uuid, values) {
    const emails = (Array.isArray(values) ? values : [])
        .map((row) => text(row && row.email).toLowerCase())
        .filter(Boolean)
        .sort();
    return crypto.createHash("sha256").update(`${text(company_uuid)}\n${emails.join("\n")}`).digest("hex").slice(0, 32);
}

const customerOf = (intent) => text(intent && intent.customer && typeof intent.customer === "object" ? intent.customer.id : intent && intent.customer);

/** The decision alone, no I/O: is this retrieved PaymentIntent payment for
 *  this add-member request? `expected` is worked out by the server. */
function judgeIntent(intent, expected) {
    const meta = (intent && intent.metadata) || {};
    const facts = { payment_intent_id: text(intent && intent.id) || expected.intentId, status: text(intent && intent.status) };
    const no = (code) => ({ ok: false, status: 402, code, facts });
    if (!intent || text(intent.id) !== expected.intentId || (intent.object && intent.object !== "payment_intent"))
        return no("PAYMENT_NOT_FOUND");
    if (intent.status !== "succeeded")
        return no("PAYMENT_NOT_COMPLETED");
    const amount = Number(intent.amount);
    if (!Number.isInteger(amount) || amount !== expected.amount)
        return no("AMOUNT_MISMATCH");
    if (intent.amount_received !== undefined && intent.amount_received !== null && Number(intent.amount_received) !== amount)
        return no("AMOUNT_MISMATCH");
    if (text(intent.currency).toLowerCase() !== text(expected.currency).toLowerCase())
        return no("CURRENCY_MISMATCH");
    if (!expected.customer || customerOf(intent) !== expected.customer)
        return no("CUSTOMER_MISMATCH");
    if (text(meta.company_uuid) !== text(expected.company_uuid))
        return no("COMPANY_MISMATCH");
    if (text(meta.triggered_by) !== PURPOSE)
        return no("PURPOSE_MISMATCH");
    if (Number(meta.total_license) !== Number(expected.seats) || !(Number(expected.seats) > 0))
        return no("SEATS_MISMATCH");
    if (text(expected.tax_calculation_id) && text(meta.tax_calculation_id) && text(meta.tax_calculation_id) !== text(expected.tax_calculation_id))
        return no("TAX_MISMATCH");
    if (text(meta.seat_order) && text(meta.seat_order) !== text(expected.seat_order))
        return no("ORDER_MISMATCH");
    return { ok: true, facts };
}

/** Has this PaymentIntent given seats already? */
function alreadyUsed(intentId, transaction) {
    return select(`SELECT id FROM \`${TABLE}\` WHERE payment_intent_id = ? LIMIT 1`, [text(intentId)], transaction).then((rows) => rows.length > 0);
}

/** The company's Stripe customer as stored now (the active mode's customer). */
function companyCustomer(company_uuid) {
    return select("SELECT stripe_token FROM companies WHERE uuid = ? LIMIT 1", [text(company_uuid)]).then((rows) => text(rows[0] && rows[0].stripe_token));
}

/**
 * The browser says it confirmed a payment. Look it up and decide.
 * Resolves { ok: true, intent } or { ok: false, status, code, message, facts }.
 * Never trusts anything in `payment` but the id it names.
 */
async function verifyClientIntent(expected) {
    const intentId = text(expected.intentId);
    const fail = (status, code, facts) => ({ ok: false, status, code, message: MESSAGES[code], facts: Object.assign({ payment_intent_id: intentId || null, seats: Number(expected.seats) || 0 }, facts || {}) });
    if (!intentId)
        return fail(402, "NO_PAYMENT_REFERENCE");
    if (!/^pi_[A-Za-z0-9]{6,120}$/.test(intentId))
        return fail(402, "NOT_A_PAYMENT_INTENT", { payment_intent_id: null });
    if (await alreadyUsed(intentId))
        return fail(409, "PAYMENT_ALREADY_USED");
    const customer = await companyCustomer(expected.company_uuid);
    let intent;
    try {
        /* stripeHelper picks the client of the company's own Stripe mode. */
        intent = await require("./stripeHelper").retrievePaymentIntent(intentId, expected.company_uuid);
    }
    catch (error) {
        return fail(402, "PAYMENT_NOT_FOUND");
    }
    const verdict = judgeIntent(intent, Object.assign({}, expected, { intentId, customer }));
    if (!verdict.ok)
        return fail(verdict.status, verdict.code, verdict.facts);
    return { ok: true, intent };
}

/**
 * Inside the provisioning transaction, before anything is written: lock the
 * company row, count its people again, and refuse if the seats no longer add
 * up (another request took them meanwhile). Returns the locked licence count.
 */
async function lockSeats(company_uuid, applying, payable, transaction) {
    const rows = await select("SELECT licenses FROM companies WHERE uuid = ? LIMIT 1 FOR UPDATE", [text(company_uuid)], transaction);
    if (!rows.length)
        throw refusal(409, "SEATS_CHANGED");
    const licenses = rows[0].licenses === null || rows[0].licenses === undefined ? 1 : Number(rows[0].licenses);
    const [{ n }] = await select("SELECT COUNT(*) AS n FROM users WHERE company_uuid = ? AND deleted_at IS NULL", [text(company_uuid)], transaction);
    if (Number(applying) > licenses - Number(n) + Number(payable || 0))
        throw refusal(409, "SEATS_CHANGED", { licenses, used: Number(n), applying: Number(applying), payable: Number(payable || 0) });
    return { licenses, used: Number(n) };
}

/** Records that this PaymentIntent paid for these seats - in the caller's
 *  transaction. A second use hits the UNIQUE key and is refused with 409. */
async function recordUse(use, transaction) {
    try {
        await db().query(
            `INSERT INTO \`${TABLE}\` (payment_intent_id, purpose, company_uuid, actor_uuid, seats, amount_cents, currency, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
            {
                replacements: [text(use.intentId), PURPOSE, text(use.company_uuid), text(use.actor_uuid) || null, Number(use.seats) || 0,
                    Number(use.amount) || 0, text(use.currency).toLowerCase() || null, text(use.source) || "server"],
                transaction,
            },
        );
    }
    catch (error) {
        const code = error && ((error.original && error.original.code) || (error.parent && error.parent.code) || error.code);
        if (code === "ER_DUP_ENTRY" || (error && error.name === "SequelizeUniqueConstraintError"))
            throw refusal(409, "PAYMENT_ALREADY_USED", { payment_intent_id: text(use.intentId) });
        throw error;
    }
}

/** One company_audit_logs row for a refusal: ids and codes only. Never throws. */
async function auditRefusal(req, refused) {
    try {
        const auth = (req && req.auth) || {};
        if (!auth.company_uuid)
            return;
        const facts = (refused && refused.facts) || {};
        await require("../services/AuditLogService").default.record({
            company_uuid: auth.company_uuid,
            actor_uuid: auth.uuid || null,
            actor_role: auth.role || null,
            acting_for_uuid: null,
            client_ip: null,
        }, {
            action: "people.add.payment_refused",
            entity_type: "payment_intent",
            entity_uuid: null,
            summary: `Add people refused: ${refused.code}`,
            changes: {
                code: refused.code,
                payment_intent_id: facts.payment_intent_id || null,
                status: facts.status || null,
                seats: facts.seats === undefined ? null : facts.seats,
            },
            outcome: refused.status === 409 ? "rejected" : "denied",
            status_code: refused.status,
        });
    }
    catch (error) {
        console.error(`[seats-payment] audit write failed: ${error && error.message}`);
    }
}

module.exports = {
    MARKER,
    PURPOSE,
    TABLE,
    MESSAGES,
    SeatsRefusal,
    clientIntentId,
    seatOrder,
    judgeIntent,
    alreadyUsed,
    verifyClientIntent,
    lockSeats,
    recordUse,
    auditRefusal,
};
