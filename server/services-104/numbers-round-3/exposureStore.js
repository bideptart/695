"use strict";
/* Closing data exposure - the part that reads and writes the database, and the
 * guards that stand in front of routes. Thin: every decision is ./exposure's.
 *
 * Installed as dist/helpers/exposureStore.js by
 * server/services-104/apply-numbers-round-3.sh; exercised by
 * numbers-round-3/test/patched-exposure.test.cjs.
 */
Object.defineProperty(exports, "__esModule", { value: true });

const exposure = require("./exposure");

const model = (name) => {
    const loaded = require(`../models/${name}`);
    return loaded && loaded.default ? loaded.default : loaded;
};
const text = (value) => String(value === null || value === undefined ? "" : value).trim();

/* --- S4: the carrier's order callback ------------------------------------------------------- */

/** POST /api/didw/callback. Acts only on an order this platform placed and is
 *  still waiting on, and never rewrites a row that holds a number:
 *
 *    no order id in the body        nothing is done, and nothing is kept
 *    an order id no row carries     the same: it is not an order of ours
 *    a status message               kept on that order's rows
 *    a number                       written to the rows of the order that hold
 *                                   NO number yet; a row that holds one is left
 *
 *  A copy of the body is kept (wholesale_api_logs, as before) only once the
 *  order is known to be ours - the route has no sign-in, and used to store
 *  whatever anybody posted. `normalise` is the handler's own way of writing a
 *  number. Resolves to `{ ours, updated }`. */
async function applyOrderCallback(body, normalise) {
    const told = exposure.orderCallback(body);
    if (!told.ok) {
        console.error(exposure.callbackIgnoredLine({ why: "the body names no order" }));
        return { ours: false, updated: 0 };
    }
    const DIDNumber = model("DIDNumber");
    const rows = await DIDNumber.findAll({ where: { did_order_id: told.orderId }, attributes: ["uuid", "did_number", "did_order_id"] });
    if (!rows.length) {
        console.error(exposure.callbackIgnoredLine({ orderId: told.orderId, why: "no number on this platform was ordered by it" }));
        return { ours: false, updated: 0 };
    }
    await model("WholesaleApiLog").create({ action: "Call Back Webhook", response_payload: body, success: true });
    if (told.statusOnly) {
        await DIDNumber.update({ did_status_response: body }, { where: { uuid: rows.map((row) => row.uuid) } });
        return { ours: true, updated: rows.length };
    }
    const waiting = exposure.rowsWaitingForNumber(rows);
    const number = typeof normalise === "function" ? text(normalise(told.number)) : told.number;
    if (!waiting.length || !/\d/.test(number)) {
        console.error(exposure.callbackIgnoredLine({ orderId: told.orderId, why: waiting.length ? "it carries no number" : "the order's number is already on its row, and a row that holds a number is not rewritten" }));
        return { ours: true, updated: 0 };
    }
    await DIDNumber.update({ did_number: number, did_id: told.didId }, { where: { uuid: waiting.map((row) => row.uuid) } });
    return { ours: true, updated: waiting.length };
}
exports.applyOrderCallback = applyOrderCallback;

/* --- guards ----------------------------------------------------------------------------------- */

const bearer = (request) => String((request && request.headers && request.headers.authorization) || "").replace(/^Bearer\s+/i, "").trim();

/** A session, or the token the sign-up handed back - whichever the caller
 *  holds. The sign-up's token (two hours, `purpose: "signup"`, no device
 *  session) is checked by middlewares/SignupTokenAuth; anything else by the
 *  ordinary session middleware. Either way `request.auth` names the caller
 *  and the caller's own company when `next` runs. No token at all is 401. */
function sessionOrSignupToken(request, response, next) {
    const signup = require("../middlewares/SignupTokenAuth");
    const session = require("../middlewares/AuthMiddleware");
    const token = bearer(request);
    const guard = token && signup.looksLikeSignupToken(token) ? signup.signupTokenAuth : (session.default || session);
    return guard(request, response, next);
}
exports.sessionOrSignupToken = sessionOrSignupToken;

/** For a route that people who have no account yet may call (a price for
 *  somebody signing up): a request that names NO company goes through as it
 *  is. One that names a company is somebody acting for that company, and must
 *  prove it - a session or the sign-up's token - and the company must be
 *  their own. The route answered any company's billing address and plan price
 *  to anybody who named the company. */
function ownCompanyWhenNamed(request, response, next) {
    const named = exposure.namedCompany(request && request.body);
    if (!named) return next();
    return sessionOrSignupToken(request, response, () => {
        const rule = exposure.ownCompany(request.auth, named);
        if (!rule.ok) return response.status(rule.status).json({ success: false, message: rule.message });
        return next();
    });
}
exports.ownCompanyWhenNamed = ownCompanyWhenNamed;

/** After a guard has said who the caller is: a company named in the body (or
 *  the query) must be the caller's own, and is then set to it - so that a
 *  handler which reads the body's company reads the caller's. */
function ownCompanyOnly(request, response, next) {
    const own = text(request && request.auth && request.auth.company_uuid);
    if (!own) return response.status(401).json({ success: false, message: "Authentication required" });
    for (const part of [request.body, request.query]) {
        if (!part || typeof part !== "object") continue;
        const named = exposure.namedCompany(part);
        if (named && named !== own) return response.status(403).json({ success: false, message: exposure.NOT_YOUR_COMPANY });
    }
    if (request.body && typeof request.body === "object") request.body.company_uuid = own;
    return next();
}
exports.ownCompanyOnly = ownCompanyOnly;

/** A route nothing calls any more. 410, one sentence, and - when there is one
 *  - where its work is done now. Nothing is read from the request. */
function retired(instead) {
    return (request, response) => response.status(410).json({ success: false, message: instead ? `${exposure.RETIRED} ${instead}` : exposure.RETIRED });
}
exports.retired = retired;

/* --- SR1: a row is found by its id AND the caller's company ----------------------------------- */

/* A value no company has. A lookup that must be kept to the caller's company
   is given this when the request carries no company, so that it finds nothing
   - never "any company". */
const NO_COMPANY = "(no company)";

/** The caller's company, for a `where`: the session's, or a value that
 *  matches no row. Takes the request (or the session itself). */
function callerCompany(requestOrAuth) {
    const auth = requestOrAuth && requestOrAuth.auth ? requestOrAuth.auth : requestOrAuth;
    return text(auth && auth.company_uuid) || NO_COMPANY;
}
exports.callerCompany = callerCompany;
exports.NO_COMPANY = NO_COMPANY;

/* A value no row has for an id. */
const NO_ID = "(not an id)";
exports.NO_ID = NO_ID;

/** An id from a request, for a `where`: the plain text or number itself, or a
 *  value that matches no row. A list in a `where` finds any one of its
 *  members, and an operator object finds what it matches; neither is an id. */
function plainId(value) {
    return exposure.isPlainId(value) ? value : NO_ID;
}
exports.plainId = plainId;

/** The number with that uuid IF it is the caller's company's; null otherwise
 *  - one that is another company's is, to the caller, one that is not there.
 *  A uuid that is not text finds nothing. */
async function ownNumber(requestOrAuth, uuid) {
    const wanted = typeof uuid === "string" ? uuid.trim() : "";
    if (!wanted) return null;
    return model("DIDNumber").findOne({ where: { uuid: wanted, company_uuid: callerCompany(requestOrAuth) } });
}
exports.ownNumber = ownNumber;

/* --- Z4: identities, their addresses and their proofs ------------------------------------------ */

/** Is the person a row belongs to (`user_uuid`) in the caller's company? The
 *  identity tables carry the person who made the row and no company. A person
 *  who has since been removed still counts for the company they were in. */
async function ownerInCallersCompany(requestOrAuth, row) {
    const owner = text(row && row.user_uuid);
    if (!owner) return false;
    const found = await model("User").findOne({ where: { uuid: owner, company_uuid: callerCompany(requestOrAuth) }, attributes: ["uuid"], paranoid: false });
    return Boolean(found);
}
exports.ownerInCallersCompany = ownerInCallersCompany;

/** The row `where` finds in `Model` IF it belongs to somebody in the caller's
 *  company; null otherwise - a row that is another company's is, to the
 *  caller, a row that is not there. */
async function ownRow(requestOrAuth, Model, where) {
    /* Every id in the `where` is plain text or a number. A LIST found any one
       of its members - the caller's own - and the list, with somebody else's
       id in it, then went on to the carrier; an operator found whatever it
       matched. Either is answered as a row that is not there. */
    if (!exposure.plainWhere(where)) return null;
    const row = await Model.findOne({ where });
    if (!row) return null;
    return (await ownerInCallersCompany(requestOrAuth, row)) ? row : null;
}
exports.ownRow = ownRow;

/** The verification a carrier's callback is about, IF this platform started
 *  it (a row of did_address_verifications carries its id); null otherwise,
 *  and a line saying so. Never throws: if it cannot be looked up, the
 *  callback is treated as one that names nothing of ours - nothing is
 *  changed and nothing is kept. */
async function startedVerification(body) {
    const told = exposure.verificationCallback(body);
    /* (the status the callback carries is on the line, so that a genuine one
       that arrived before the verification was recorded can be put in by hand) */
    const status = exposure.callbackStatus(body);
    if (!told.ok) {
        console.error(exposure.verificationIgnoredLine({ status, why: "the body names no verification" }));
        return null;
    }
    try {
        const row = await model("Identity/didAdressVerificationModel").findOne({ where: { address_verification_id: told.id } });
        if (!row) console.error(exposure.verificationIgnoredLine({ id: told.id, status, why: "this platform started no verification with that id" }));
        return row || null;
    } catch (error) {
        console.error(exposure.verificationIgnoredLine({ id: told.id, status, why: `it could not be looked up (${text(error && error.message) || "unknown error"})` }));
        return null;
    }
}
exports.startedVerification = startedVerification;
