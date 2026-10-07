"use strict";
/* Closing data exposure - the decisions, with no database and no network in
 * them. The S numbers are the security pass that joined docs/FAX-ROUND-3.md.
 *
 *   S3  signing out ends the caller's OWN sessions
 *   S4  a carrier's order callback acts only on an order this platform placed
 *       and is still waiting on; a route nothing calls any more is retired;
 *       a company named in a request must be the caller's own
 *   S5  a number ordered with no payment is the seat's included number, or it
 *       is not ordered
 *   S6  a file is uploaded into the caller's own company's storage
 *   S7  what goes into a statement as text is of a known shape
 *
 * and what the independent review of the same day added:
 *
 *   SR1 a row is found by its id AND the caller's company, never by its id
 *       alone; a list is narrowed only by columns it shows, and never out of
 *       the caller's company
 *   Z3  a list answers the columns its screens read, and no others
 *   Z4  an identity, an address or a proof is its owner's company's; the
 *       carrier's answer about one is kept only when it names a verification
 *       this platform started
 *   R1  an id is plain text or a number - never a list or an operator - and
 *       what was checked is what is handed on
 *
 * Installed as dist/helpers/exposure.js by
 * server/services-104/apply-numbers-round-3.sh; tested by
 * numbers-round-3/test/exposure-rules.test.cjs.
 */
Object.defineProperty(exports, "__esModule", { value: true });

const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const digitsOf = (value) => text(value).replace(/\D/g, "");
const refuse = (status, message) => ({ ok: false, status, message });

/* =============================================================================
 * S3. Signing out
 * ========================================================================== */

exports.SIGN_OUT_OWN_ONLY = "You can only sign out your own sessions.";

/** Whose sessions POST /api/logout ends. The body carries a `user_uuid` (the
 *  validator requires one), and the handler took it at its word: anybody
 *  signed in could end every session of anybody at all - in any company - by
 *  naming them. The person is the caller. A body that names the caller, or
 *  nobody, is the caller; a body that names somebody else is refused, and
 *  nothing is ended.
 *
 *  Ending SOMEBODY ELSE'S sessions is an administrator's act and has its own
 *  route - POST /api/person/sign-out/:uuid, behind the administrator role and
 *  the "is this person inside your scope" check - which is what the portal's
 *  People > "Sign out everywhere" calls. It is not this route's business. */
function signOutTarget(auth, body) {
    const caller = text(auth && auth.uuid);
    if (!caller) return refuse(401, "Authentication required");
    const named = body && body.user_uuid;
    if (named !== undefined && named !== null && named !== "" && (typeof named !== "string" || named.trim() !== caller)) {
        return refuse(403, exports.SIGN_OUT_OWN_ONLY);
    }
    return { ok: true, userUuid: caller };
}
exports.signOutTarget = signOutTarget;

/* =============================================================================
 * S4. A carrier's order callback
 * ========================================================================== */

/** What POST /api/didw/callback is being told, read from its body.
 *
 *    { ok: false }                                   it names no order: nothing
 *                                                    can be acted on
 *    { ok: true, orderId, statusOnly, didId, number }
 *
 *  The route has no sign-in - it is called by a carrier - and it wrote
 *  `did_numbers` rows `where did_order_id = <the body's order id>`. A body
 *  with no order id matched every row that has none, and would have set them
 *  all to whatever number the body gave. An order id is required, as text. */
function orderCallback(body) {
    const told = body && typeof body === "object" && !Array.isArray(body) ? body : {};
    const orderId = typeof told.order_id === "string" || typeof told.order_id === "number" ? text(told.order_id) : "";
    if (!orderId) return { ok: false };
    return {
        ok: true,
        orderId,
        statusOnly: told.type === "modify_order_status",
        didId: typeof told.id === "string" || typeof told.id === "number" ? text(told.id) : "",
        number: typeof told.did_number === "string" || typeof told.did_number === "number" ? text(told.did_number) : "",
    };
}
exports.orderCallback = orderCallback;

/** The rows of an order that are still WAITING for their number: the ones
 *  that hold none. A row that already holds a number is a customer's number
 *  and is never rewritten by a callback - an order's number is known when the
 *  order is placed now, so there is nothing left for a callback to supply. */
function rowsWaitingForNumber(rows) {
    return (Array.isArray(rows) ? rows : []).filter((row) => row && digitsOf(row.did_number) === "");
}
exports.rowsWaitingForNumber = rowsWaitingForNumber;

/* The order id is whatever the caller sent - a caller with no sign-in. A line
   break in it would begin a second line in the log, written by the caller;
   control characters are taken out before it is cut and written. */
function callbackIgnoredLine({ orderId, why } = {}) {
    // eslint-disable-next-line no-control-regex
    const named = text(orderId).replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim().slice(0, 64);
    return `NUMBER_CALLBACK_IGNORED order=${named || "none"} reason=${text(why) || "unknown"} - nothing was changed and nothing was kept.`;
}
exports.callbackIgnoredLine = callbackIgnoredLine;

/* What the callback is answered, whatever was done: a caller with no sign-in
   is not told whether an order id it tried is one of ours. */
exports.CALLBACK_ANSWER = "Webhook received and processed ✅";

/* =============================================================================
 * S4, S5. A route nothing calls any more
 * ========================================================================== */

exports.RETIRED = "This route has been retired.";

/* =============================================================================
 * S4. A company named in a request
 * ========================================================================== */

exports.NOT_YOUR_COMPANY = "That company is not yours.";

/** The company a request names in its body, as text; "" when it names none. */
function namedCompany(body) {
    const named = body && typeof body === "object" ? body.company_uuid : undefined;
    if (named === undefined || named === null) return "";
    return typeof named === "string" ? named.trim() : "\u0000";   /* something that is not text names no company a caller can own */
}
exports.namedCompany = namedCompany;

/** May a caller act for the company a request names? Only for their own. */
function ownCompany(auth, named) {
    const own = text(auth && auth.company_uuid);
    if (!own) return refuse(401, "Authentication required");
    return own === named ? { ok: true, company: own } : refuse(403, exports.NOT_YOUR_COMPANY);
}
exports.ownCompany = ownCompany;

/* =============================================================================
 * S5. A number with no payment is the seat's included number
 * ========================================================================== */

exports.NO_INCLUDED_NUMBER = "This seat has no included number left. Buy a number for it instead.";

/** POST /api/did/assign-number orders a number at the carrier for a person and
 *  takes no payment. That is right for one thing only: the number a seat
 *  INCLUDES (`users.did_entitlement_total`, of which `did_entitlement_used`
 *  are taken) - and the route never looked. Anybody who could assign numbers
 *  could order as many as they liked, free. `seat` is the person's row.
 *
 *    { ok: true, used }      one is left; `used` is the count before this one
 *    { ok: false, message }
 */
function includedNumberLeft(seat) {
    const total = Number(seat && seat.did_entitlement_total);
    const used = Number(seat && seat.did_entitlement_used);
    if (!Number.isInteger(total) || !Number.isInteger(used) || used < 0 || total - used <= 0) return { ok: false, message: exports.NO_INCLUDED_NUMBER };
    return { ok: true, used };
}
exports.includedNumberLeft = includedNumberLeft;

/** The same rule, with its way out. `mode` is INCLUDED_NUMBER_MODE from the
 *  environment: "report" turns the refusal back into a log line - the number
 *  is ordered with no payment, as it was before this rule, and the line says
 *  whose seat it was - until the owner has decided what a seat with no
 *  included number left should be offered. Any other value, or none, refuses.
 *
 *    { ok: true, used, count: true }             one is left: order it, count it
 *    { ok: true, count: false, line }            report mode, none left: order
 *                                                it, count nothing, write `line`
 *    { ok: false, message }                      none left: nothing is ordered
 */
function includedNumberFor(seat, mode) {
    const left = includedNumberLeft(seat);
    if (left.ok) return { ok: true, used: left.used, count: true };
    if (text(mode).toLowerCase() !== "report") return left;
    return {
        ok: true, count: false,
        line: `INCLUDED_NUMBER_REPORT user=${text(seat && seat.uuid) || "unknown"} total=${text(seat && seat.did_entitlement_total) || "none"} used=${text(seat && seat.did_entitlement_used) || "none"} - this seat has no included number left and would have been refused; INCLUDED_NUMBER_MODE=report, so the number is ordered with no payment, as before.`,
    };
}
exports.includedNumberFor = includedNumberFor;

/** What POST /api/did/assign-number says when nothing could be assigned. The
 *  portal shows the answer's `message` and nothing else: when every person
 *  was refused for having no included number left, that sentence is the
 *  message - not "Unable to assign number(s).", which tells nobody what to do. */
function assignRefusalMessage(errors) {
    const list = Array.isArray(errors) ? errors : [];
    return list.length > 0 && list.every((one) => one === exports.NO_INCLUDED_NUMBER) ? exports.NO_INCLUDED_NUMBER : "Unable to assign number(s).";
}
exports.assignRefusalMessage = assignRefusalMessage;

/* =============================================================================
 * S6. Whose storage a file goes into
 * ========================================================================== */

exports.UPLOAD_OWN_COMPANY = "You can only upload to your own company's storage.";
exports.STORAGE_OWN_COMPANY = "You can only ask about your own company's storage.";

/** The company a media request acts on. `auth` is the session, when the
 *  request came by a route that has one; `named` is the `uuid` in its body.
 *
 *    a session                  the company is the session's. A body that
 *                               names it, or nothing, is fine; one that names
 *                               another company is refused (403) - it is not
 *                               quietly swapped for the caller's own
 *    no session                 the internal route (it proves itself with the
 *                               internal secret, not a session): the body
 *                               decides, as it always has
 */
function mediaCompany(auth, named, message) {
    const asked = named === undefined || named === null ? "" : (typeof named === "string" ? named.trim() : "\u0000");
    if (!auth) return { ok: true, company: asked, session: false };
    const own = text(auth.company_uuid);
    if (!own) return refuse(401, "Authentication required");
    if (asked && asked !== own) return refuse(403, message || exports.UPLOAD_OWN_COMPANY);
    return { ok: true, company: own, session: true };
}
exports.mediaCompany = mediaCompany;

/* =============================================================================
 * S7. Text that goes into a statement
 * ========================================================================== */

exports.UNKNOWN_NUMBER_TYPE = "That number type is not known.";

/** A number package's type ("local", "tollfree", "mobile" ...), as it may be
 *  put into a statement: letters, digits, "_" and "-" only, and not long. The
 *  price lookup wrote the body's `packages_type` straight into SQL text. A
 *  value of any other shape is not a type: null. */
function packageType(value) {
    return typeof value === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(value) ? value : null;
}
exports.packageType = packageType;

/* =============================================================================
 * SR1. A row found by its id alone, and a list narrowed by the caller's words
 * ========================================================================== */

/* GET /api/numbers/release/:uuid emptied the call handling of the number with
   that uuid - any company's - for anybody signed in. Nothing in the portal
   calls it. What it was for is done, for the caller's own number and behind
   the permission, by the route named here. */
exports.RELEASE_INSTEAD = "Call handling is taken off a number with POST /api/did/remove-forward-call-actions.";

/* What a number that is not there - or is another company's, which is the
   same thing to the caller - is answered. */
exports.NUMBER_NOT_FOUND = "Number not found.";

/* The columns a company's rows are kept apart by. A filter never names one. */
const SCOPE_COLUMNS = new Set(["company_uuid", "company_id", "tenant_uuid", "tenant_id", "db_name", "website_uuid"]);
const PLAIN_COLUMN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
/* A column whose contents are never something to search by: "starts with"
   answered a page at a time is a way of reading it out. */
const SECRET_COLUMN = /pass|secret|token|otp|hash|salt|(^|_)pin($|_)|(^|_)key($|_)|card|stripe|cvv|payment_method/i;

/** The filter of a list, as it may be used. A list handler took `filter` from
 *  the body - `[{ key, value }]` - and wrote `where[key] = LIKE value` for
 *  each pair, AFTER it had set `where.company_uuid` to the caller's company.
 *  So `{ key: "company_uuid", value: "" }` replaced the caller's company with
 *  "anything", and the list answered every company's rows; and a key such as
 *  "$user.password$" or "password" searched a column the list never shows.
 *
 *  A pair is kept only when its key is the plain name of a column (letters,
 *  digits, "_"; no "$", no "."), is not a column companies are kept apart by,
 *  and is not a secret; and its value is text, a number, or a list of those.
 *  With `only` (a list of names) the key must also be one of them. Every
 *  other pair is dropped - the list is then simply not narrowed by it.
 *  Anything that is not a list of pairs is no filter: []. */
function listFilter(filter, only) {
    if (!Array.isArray(filter)) return [];
    const allowed = Array.isArray(only) ? new Set(only) : null;
    const plainValue = (value) => typeof value === "string" || (typeof value === "number" && Number.isFinite(value));
    return filter.filter((pair) => {
        if (!pair || typeof pair !== "object" || Array.isArray(pair)) return false;
        const key = pair.key;
        if (typeof key !== "string" || !PLAIN_COLUMN.test(key)) return false;
        if (SCOPE_COLUMNS.has(key.toLowerCase()) || SECRET_COLUMN.test(key)) return false;
        if (allowed && !allowed.has(key)) return false;
        const value = pair.value;
        return plainValue(value) || (Array.isArray(value) && value.every(plainValue));
    });
}
exports.listFilter = listFilter;

/* What POST /api/numbers/list may be narrowed by: columns of the number that
   the list shows. Not `user_uuid` - somebody who sees only their own numbers
   is kept to them by that column. */
exports.NUMBER_LIST_COLUMNS = ["did_number", "did_name", "did_type", "type", "did_country", "did_state", "did_city"];
/* What POST /api/billing/list may be narrowed by. The portal sends `bill_no`. */
exports.BILLING_LIST_COLUMNS = ["bill_no", "type", "mode", "desc", "status", "brand", "last_four_digit"];

/* What a row of POST /api/billing/list carries: the columns the portal's
   billing screens read (Invoices, Statement, Summary) and no others. Any
   member of the company can call the list, and it answered every column of
   the payment - the payments provider's charge id and payment-method id, the
   address and browser the payment was made from, the provider's own response
   text, who paid, the tax service's calculation id. A column added to the
   table later is NOT in the answer until it is added here. (The back
   office's billing list is another route, and is not changed.) */
exports.BILLING_LIST_SHOWN = [
    "uuid", "bill_no", "plan_uuid", "type", "mode", "desc", "amount", "total_amount", "total_license",
    "promo_applied", "promo_discount", "refund_amount", "refund_date", "last_four_digit", "brand", "status",
    "purchase_detail", "tax_amount", "tax_percentage", "tax_detail", "created_at",
];

/* =============================================================================
 * Z4. The carrier's answer about an identity (POST /api/identity/did/assign/callback)
 * ========================================================================== */

/** What the callback is about, read from its body: the verification it
 *  names. The route has no sign-in and nothing in a request proves it is the
 *  carrier's, so the one thing that can be held to is that it names a
 *  verification THIS platform started. An id that is not plain text or a
 *  number names none: `{ ok: false }`. */
function verificationCallback(body) {
    const id = body && typeof body === "object" && !Array.isArray(body) ? body.address_verification_id : undefined;
    if (typeof id === "number" && Number.isFinite(id)) return { ok: true, id };
    if (typeof id === "string" && id.trim() !== "" && id.length <= 100) return { ok: true, id: id.trim() };
    return { ok: false };
}
exports.verificationCallback = verificationCallback;

/** The status a callback carries, as it may be written to a log line: text,
 *  with control characters taken out, and no longer than 40 characters. It is
 *  the one thing of an ignored callback that is written down - so that a
 *  genuine answer which arrived before this platform had recorded the
 *  verification it is about can be put in by hand. Nothing else of the body
 *  is. */
function callbackStatus(body) {
    const status = body && typeof body === "object" && !Array.isArray(body) ? body.status : undefined;
    if (typeof status !== "string" && typeof status !== "number") return "none";
    // eslint-disable-next-line no-control-regex
    return String(status).replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim().slice(0, 40) || "none";
}
exports.callbackStatus = callbackStatus;

/* The id is what the caller sent, and nobody has said who the caller is: its
   control characters are taken out as the status's are, so that an id with a
   line break in it cannot begin a second line in the log. */
function verificationIgnoredLine({ id, why, status } = {}) {
    // eslint-disable-next-line no-control-regex
    const named = text(id).replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim().slice(0, 64);
    return `IDENTITY_CALLBACK_IGNORED verification=${named || "none"} status=${text(status) || "none"} reason=${text(why) || "unknown"} - nothing was changed and nothing was kept.`;
}
exports.verificationIgnoredLine = verificationIgnoredLine;

/* =============================================================================
 * R1. What is checked is what is sent
 * ========================================================================== */

/** Is a value an id - plain text, or a finite number? A list, an object and
 *  an operator written as an object ({"$ne": null}, {"like": "%"}) are not.
 *  A lookup handed a LIST finds any ONE of its members: the caller's own row
 *  came back, the check passed, and the whole list - somebody else's id in it
 *  - went on to the carrier. */
function isPlainId(value) {
    return (typeof value === "string" && value !== "") || (typeof value === "number" && Number.isFinite(value));
}
exports.isPlainId = isPlainId;

/** Is every value a `where` names a plain id? Only its own text keys are
 *  looked at: a key that is a symbol (an OR the handler itself wrote) is the
 *  handler's, and what is under it is looked at too, one level down. */
function plainWhere(where) {
    if (!where || typeof where !== "object" || Array.isArray(where)) return false;
    /* a `where` that names nothing finds any row at all: it is not a lookup of one */
    if (Object.keys(where).length + Object.getOwnPropertySymbols(where).length === 0) return false;
    for (const key of Object.keys(where)) if (!isPlainId(where[key])) return false;
    for (const symbol of Object.getOwnPropertySymbols(where)) {
        const under = where[symbol];
        const parts = Array.isArray(under) ? under : [under];
        for (const part of parts) {
            if (!part || typeof part !== "object" || Array.isArray(part)) return false;
            for (const key of Object.keys(part)) if (!isPlainId(part[key])) return false;
        }
    }
    return true;
}
exports.plainWhere = plainWhere;
