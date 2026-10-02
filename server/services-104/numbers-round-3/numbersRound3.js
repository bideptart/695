"use strict";
/* Numbers and fax, third round - the decisions, with no database and no network
 * in them. docs/FAX-ROUND-3.md is the specification; the section letters below
 * are its.
 *
 *   A2  what a carrier's list says about one voice number, whether a released
 *       number may be brought back, and the lines the nightly release writes
 *   A3  what a voice number costs today, worked out here and not taken from
 *       the browser, and what is kept as its monthly cost
 *   B1  what a person is told when a fax arrives on their line
 *   C   what a fax history request may ask for, and the row it is answered with
 *   F2  what a plan-renewal session may do about signing out
 *   F7  the carrier's key travels to the SMS service in a header, not a body
 *   F5  when a carrier event is kept
 *   H1  what the carrier is answered: that the event was taken, and no more
 *   F3  the access log and the error logs written through the redaction the
 *       request log already has
 *
 * NOT ONE FIGURE IS DECIDED HERE. A number's price is its package's, in
 * did_countries_package_cost; the days left in a period are the company's
 * plan's. What is missing is refused, never guessed. The only numbers typed in
 * this file are paging ceilings the specification states and waiting times.
 *
 * Installed as dist/helpers/numbersRound3.js by
 * server/services-104/apply-numbers-round-3.sh; tested by
 * numbers-round-3/test/rules.test.cjs.
 */
Object.defineProperty(exports, "__esModule", { value: true });

exports.MARKER = "MCM_NUMBERS_ROUND3_V1";

const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const oneLine = (value) => text(value).replace(/\s+/g, " ").slice(0, 240);
const digitsOf = (value) => text(value).replace(/\D/g, "");
exports.digitsOf = digitsOf;
/** "+" and the digits; "" when there are none. */
const e164 = (value) => { const digits = digitsOf(value); return digits ? `+${digits}` : ""; };
exports.e164 = e164;
/** A number that was really given: not null, not "", not a boolean, finite. */
const given = (value) => {
    if (value === null || value === undefined || value === "" || typeof value === "boolean") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
};
const dollars = (cents) => (cents / 100).toFixed(2);
const flag = (value) => value === true || value === 1 || value === "1" || text(value).toLowerCase() === "true";
const escapeHtml = (value) => text(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* =============================================================================
 * A2. Releasing a voice number
 * ========================================================================== */

/** The two ways one number is stored in did_numbers: bare digits, and with a
    leading "+". Empty when there are no digits - which must find nothing, not
    everything. */
function storedForms(didNumber) {
    const digits = digitsOf(didNumber);
    return digits ? [digits, `+${digits}`] : [];
}
exports.storedForms = storedForms;

/** What the voice carrier's list of numbers (GET dids?filter[number]=...) says
 *  about ONE number.
 *
 *    { listed: true, id, terminated, expiresAt }   it is on the account. `id`
 *                    is the carrier's own id for it, the one a release is made
 *                    by; `terminated` is true once the carrier has been told
 *                    to let it go (it stays listed until its period ends)
 *    { listed: false }                             the carrier answered, and
 *                    that number is not on the account
 *
 *  Only an exact match on the digits counts. An answer that is not a list, or
 *  a listed number with no id, is thrown: "could not be read" must never be
 *  taken for "not there", because not-there is what lets a row be archived and
 *  what refuses an Undo. */
function listedVoiceNumber(answer, didNumber) {
    const wanted = digitsOf(didNumber);
    const rows = answer && Array.isArray(answer.data) ? answer.data : null;
    if (!wanted || !rows) throw new Error("the carrier's list of numbers could not be read");
    const hit = rows.find((row) => row && row.attributes && digitsOf(row.attributes.number) === wanted);
    if (!hit) return { listed: false };
    const id = text(hit.id);
    if (!id) throw new Error("the carrier lists the number without an id to release it by");
    return { listed: true, id, terminated: hit.attributes.terminated === true, expiresAt: text(hit.attributes.expires_at) || null };
}
exports.listedVoiceNumber = listedVoiceNumber;

/* The carrier's HTTP status and its own sentence, wherever the error has them.
   Never the request: an axios error carries the request's headers, and the
   carrier's key is one of them. */
const carrierStatus = (error) => Number((error && ((error.response && error.response.status) || error.statusCode || error.status)) || 0);
const carrierDetail = (error) => {
    const data = error && error.response && error.response.data;
    const first = data && Array.isArray(data.errors) ? data.errors[0] : null;
    return oneLine((first && (first.detail || first.title)) || (typeof error === "string" ? error : error && error.message));
};

/* What a person is told when a number is released. A fax line IS given back to
   its carrier by the nightly job, and its sentence (helpers/faxSettlement:
   FAX_NUMBER_RELEASED) says so. A call number is given back only once that has
   been switched on (voiceReleaseMode), so its sentence promises what is true
   either way: 30 days, and after that it cannot be brought back. */
exports.CALL_NUMBER_RELEASED = "Number released. It is kept for 30 days in case you need it back. After that it cannot be brought back.";
function releasedSentence(isFaxLine, faxSentence) {
    return isFaxLine && text(faxSentence) ? text(faxSentence) : exports.CALL_NUMBER_RELEASED;
}
exports.releasedSentence = releasedSentence;

/* Undo of a number that is not among those waiting: never released, somebody
   else's, or past its 30 days. Nothing is said about a carrier - by then a
   call number may or may not have been given back. */
exports.UNDO_NOT_WAITING = "That number is not waiting to be released, or its 30 days are over and it can no longer be brought back.";

exports.UNDO_GONE = "The carrier no longer has this number, so it cannot be brought back.";
exports.UNDO_UNCHECKED = "This number could not be checked with the carrier just now, so it was not brought back. Nothing was changed. Please try again in a moment.";

/** May a released number be brought back? `held` is what the number's carrier
 *  has just said about it (`{ listed, terminated }`).
 *
 *  Only a number the carrier still has, and has not been told to let go, comes
 *  back. One it does not list, or lists as terminated, is gone or going:
 *  putting the row back would show the customer a number that no longer
 *  rings, and bill them for it. */
function undoDecision(held) {
    if (held && held.listed === true && held.terminated !== true) return { ok: true };
    return { ok: false, status: 409, message: exports.UNDO_GONE };
}
exports.undoDecision = undoDecision;

/** The carrier could not be asked about a number somebody wanted back. */
function undoUncheckedLine({ didNumber, companyUuid, error } = {}) {
    return `NUMBER_UNDO_UNCHECKED number=${text(didNumber) || "unknown"} company=${text(companyUuid) || "unknown"}`
        + ` reason=${carrierDetail(error) || "unknown"} - the number was NOT brought back.`;
}
exports.undoUncheckedLine = undoUncheckedLine;

/** VOICE_NUMBER_RELEASE_MODE in default-api's .env decides whether the nightly
 *  job may TELL THE VOICE CARRIER to let a number go.
 *
 *    release          it may
 *    anything else    (unset, "report", a typo) it may not: it says what it
 *                     would have done and keeps the row
 *
 *  Off unless switched on, on purpose. Telling the carrier cannot be taken
 *  back once the number's period ends; the request has never been tried
 *  against the real carrier; and the carrier account is shared with another
 *  deployment. Everything that does NOT touch the carrier - archiving a row
 *  whose number the carrier no longer has, or that is in use again - happens
 *  in either mode. */
function voiceReleaseMode(setting) {
    return text(setting).toLowerCase() === "release" ? "release" : "report";
}
exports.voiceReleaseMode = voiceReleaseMode;

/** What the nightly job does with a voice number whose 30 days are up, from
 *  what the carrier has just said about it:
 *
 *    "absent"     the carrier does not list it: nothing to give back, archive
 *    "already"    listed, and already down as terminated: archive, do not ask
 *                 a second time
 *    "terminate"  listed and live: tell the carrier to let it go, then archive
 *    "keep"       listed and live, but the company's own database could not
 *                 be found: a number is not given up on missing information
 */
function voiceReleaseStep(held, hasCompanyDatabase) {
    if (!held || held.listed !== true) return "absent";
    if (held.terminated === true) return "already";
    return hasCompanyDatabase ? "terminate" : "keep";
}
exports.voiceReleaseStep = voiceReleaseStep;

exports.NO_COMPANY_DATABASE = "the company's database could not be found and the carrier still holds the number, so it was not given back - a number is not given up on missing information";

function voiceReleaseReportLine({ didNumber, carrierId } = {}) {
    return `VOICE_NUMBER_RELEASE_REPORT number=${text(didNumber) || "unknown"} carrier_id=${text(carrierId) || "unknown"}`
        + " reason=the voice carrier still holds this number and VOICE_NUMBER_RELEASE_MODE is not `release`, so it was NOT released and the row is kept."
        + " It would have been terminated at the carrier.";
}
exports.voiceReleaseReportLine = voiceReleaseReportLine;

/** The error the nightly job throws for a number it would have released but
    may not (the mode is not `release`). It is marked, so the job can count
    these apart from what really failed. */
function voiceReleaseReport(details) {
    const error = new Error(voiceReleaseReportLine(details));
    error.voiceReleaseReport = true;
    return error;
}
exports.voiceReleaseReport = voiceReleaseReport;
exports.isVoiceReleaseReport = (error) => Boolean(error && error.voiceReleaseReport === true);

/** One line a night, after the last number: how many call numbers are waiting
 *  on a person. Each is past its 30 days, still held by the voice carrier and
 *  still being paid for, and has a VOICE_NUMBER_RELEASE_REPORT line of its own
 *  above. Written on every night that has at least one number past its 30
 *  days to look at, with 0 when none of them is waiting. */
function voiceReleasePendingLine(count) {
    const waiting = Number.isInteger(count) && count > 0 ? count : 0;
    return `VOICE_NUMBER_RELEASE_PENDING count=${waiting}`
        + (waiting
            ? ` - ${waiting === 1 ? "1 call number is" : `${waiting} call numbers are`} released more than 30 days ago, still held by the voice carrier and still being paid for.`
                + " NOT released: VOICE_NUMBER_RELEASE_MODE is not `release`. Each has a VOICE_NUMBER_RELEASE_REPORT line above."
            : " - no released call number is waiting on VOICE_NUMBER_RELEASE_MODE.");
}
exports.voiceReleasePendingLine = voiceReleasePendingLine;

/* --- a released number that is in use again ------------------------------------- */

/* The shelf (did_inventory) is the platform's own stock of call numbers, and a
   number's row there says one of six things. A number BOUGHT off the shelf
   keeps its row for good - `sold`, with the buyer's company on it - so having
   a shelf row is the ordinary state of a customer's number, and says nothing
   by itself. */
const SHELF_IN_STOCK = ["free", "held", "ordering"];

/** What the shelf says about a released row's number: is it stock again, or
 *  somebody else's? `shelf` is the number's row(s) there.
 *
 *    free, held, ordering          it is stock, to be sold again (or being sold
 *                                  this minute): reuse
 *    sold, to ANOTHER company      it was sold again after this row had it:
 *                                  reuse. A sale that names no company is not
 *                                  this row's company's either
 *    sold, to this row's company   that is the sale this row came from. Not
 *                                  reuse: the number is this company's still
 *    failed, released, no row      the shelf has nothing to say
 */
function shelfReuse(row, shelf) {
    const rows = Array.isArray(shelf) ? shelf : shelf ? [shelf] : [];
    const company = text(row && row.company_uuid);
    for (const entry of rows) {
        const status = text(entry && entry.status).toLowerCase();
        if (SHELF_IN_STOCK.includes(status)) return { reused: true, where: "shelf", status };
        if (status === "sold" && !(company && text(entry.company_uuid) === company)) return { reused: true, where: "shelf-sold", status };
    }
    return { reused: false };
}
exports.shelfReuse = shelfReuse;

/** Is a released number back in use, or back in stock? `others` are the other
 *  rows of did_numbers that hold the same number (live or released), and
 *  `shelf` is its row on the shelf (did_inventory), if it has one.
 *
 *    a live row              the number is on an account again
 *    a row released LATER    somebody had it after this, and their own 30
 *                            days are still running - or still to be dealt
 *                            with, in their turn
 *    the shelf               it is stock again, or was sold to another
 *                            company (shelfReuse). A number this row's own
 *                            company bought off the shelf is NOT reuse
 *
 *  In every one of those the number must NOT be given back to its carrier on
 *  account of THIS row, and must not be brought back by an Undo of it: it is
 *  somebody else's now, or about to be. `{ reused: false }` otherwise. */
function numberReuse(row, others, shelf) {
    const mine = row && row.deleted_at ? new Date(row.deleted_at).getTime() : NaN;
    const number = digitsOf(row && row.did_number);
    for (const other of Array.isArray(others) ? others : []) {
        if (!other || text(other.uuid) === text(row && row.uuid)) continue;
        /* only a row of the SAME number says anything about this one */
        if (!number || digitsOf(other.did_number) !== number) continue;
        if (other.deleted_at === null || other.deleted_at === undefined) return { reused: true, where: "account" };
        const theirs = new Date(other.deleted_at).getTime();
        if (!Number.isFinite(mine) || !Number.isFinite(theirs) || theirs > mine) return { reused: true, where: "released-later" };
    }
    return shelfReuse(row, shelf);
}
exports.numberReuse = numberReuse;

/** The nightly job met a released row whose number is in use again. The row
    is archived; no carrier is told anything. */
function releaseSupersededLine({ didNumber, reuse } = {}) {
    const why = reuse && reuse.where === "account" ? "the number is on an account again"
        : reuse && reuse.where === "released-later" ? "the number was on an account again and released a second time; that later release is the one that will give it back"
            : reuse && reuse.where === "shelf-sold" ? "the number was sold again from the platform's own stock, to another company"
                : `the number is in the platform's own stock (${(reuse && reuse.status) || "shelf"})`;
    return `NUMBER_RELEASE_SUPERSEDED number=${text(didNumber) || "unknown"} reason=${why}, so its carrier was NOT asked to let it go; this old row is archived.`;
}
exports.releaseSupersededLine = releaseSupersededLine;

/* --- the shelf row of a number the carrier has given up ----------------------------- */

/** What is written on the shelf row of a number once its carrier has given it
 *  up - terminated by the nightly job, or found no longer on the account. The
 *  row was `sold` to the company that released the number; it becomes
 *  `released` (the shelf's own word: not stock, not anybody's, not counted in
 *  what the stock costs). It is never put back as `free`: a number the carrier
 *  no longer has cannot be sold. `outcome` is the release's: "released",
 *  "already", "absent". */
function shelfGivenUpNote(outcome, when) {
    const day = (when instanceof Date ? when : new Date()).toISOString().slice(0, 10);
    const how = outcome === "released" ? "given back to the carrier" : outcome === "already" ? "already terminated at the carrier" : "no longer on the carrier's account";
    return `${how} ${day}, after its 30 days released`;
}
exports.shelfGivenUpNote = shelfGivenUpNote;

function shelfReleasedLine({ didNumber, rows } = {}) {
    return `NUMBER_SHELF_ROW_RELEASED number=${text(didNumber) || "unknown"} rows=${Number(rows) || 0} - the number came off the platform's own stock and its carrier has given it up; its stock row is marked released, not put back on sale.`;
}
exports.shelfReleasedLine = shelfReleasedLine;

/* --- a stock number an order took and then went on without ---------------------------- */

/** May a stock number be put back on sale? An order for several numbers takes
 *  each one that is on the shelf; when the rest of the order has to go to the
 *  carrier instead, what was taken is put back. "Taken" used to mean "this
 *  company's row says sold" - which is also what the row of a number the
 *  company bought last year says. So an order that named a stock number the
 *  company ALREADY HAD, beside a carrier number, put the customer's own
 *  number back on sale. It is put back only when all of this is true:
 *
 *    takenNow     THIS order changed the row from free/held to sold a moment
 *                 ago (the claim's own count of rows changed - never a row
 *                 that merely reads `sold`)
 *    heldRows     no row of did_numbers holds the number - on an account now,
 *                 or released and waiting out its 30 days. A number that is
 *                 somebody's, or has been released, does not go on sale
 *
 *  `{ ok: true }`, or `{ ok: false, why }`. */
function shelfPutBack({ takenNow, heldRows } = {}) {
    if (takenNow !== true) return { ok: false, why: "this order did not take it from the shelf: its row said sold before the order began" };
    /* a count, as a count: nothing else is taken for "none" */
    if (typeof heldRows !== "number" || !Number.isInteger(heldRows) || heldRows < 0) return { ok: false, why: "it could not be found out whether the number is on an account" };
    if (heldRows > 0) return { ok: false, why: "the number is on an account, or has been released and is waiting out its 30 days" };
    return { ok: true };
}
exports.shelfPutBack = shelfPutBack;

function shelfNotPutBackLine({ didNumber, why } = {}) {
    return `NUMBER_SHELF_NOT_PUT_BACK number=${text(didNumber) || "unknown"} reason=${text(why) || "unknown"} - its stock row is left as it is, and is NOT put back on sale.`;
}
exports.shelfNotPutBackLine = shelfNotPutBackLine;

/* --- the stock row of a number, when its number row is written ------------------------ */

exports.STOCK_NUMBER_TAKEN = "That number has just been taken. Please choose another.";

/** May a number row be written for this company, given what the number's
 *  stock row says once it has been taken for the company again? `shelf` is
 *  that row as it reads AFTER "free or held -> sold to this company" has been
 *  run, or nothing when the number was never in the stock.
 *
 *  Two orders of one company can both believe they have a stock number: the
 *  first takes it, the second is answered "it is already yours" (which it
 *  must be - a payment that is tried again has to find its number). If the
 *  first then fails and puts the number back, the second would write a number
 *  row for a number that is on sale. So the stock row is taken again when the
 *  number row is written - and if, in between, it was sold to somebody else,
 *  the number row is not written.
 *
 *    no stock row                     a number bought at the carrier: fine
 *    sold, to this company            fine
 *    sold, to another, or to nobody   refused: it is somebody else's
 *    released, failed, ordering       the stock has nothing to say: fine
 */
function stockRowAtWrite(shelf, company) {
    const rows = Array.isArray(shelf) ? shelf : shelf ? [shelf] : [];
    const mine = text(company);
    for (const entry of rows) {
        const status = text(entry && entry.status).toLowerCase();
        if (status === "sold" && !(mine && text(entry.company_uuid) === mine)) return { ok: false, message: exports.STOCK_NUMBER_TAKEN };
        /* free or held AFTER the claim was run cannot be: the claim takes both. If it is, the claim did not run */
        if (status === "free" || status === "held") return { ok: false, message: exports.STOCK_NUMBER_TAKEN };
    }
    return { ok: true };
}
exports.stockRowAtWrite = stockRowAtWrite;

/** The stock could not be read or written while a number row was being
 *  written. Is that an error the number row must NOT be written after?
 *
 *    a deadlock (1213), or a lock that was waited for too long (1205),
 *    INSIDE A TRANSACTION          yes. On a deadlock the database has
 *                                  already rolled the whole transaction
 *                                  back: what the caller wrote before is
 *                                  gone, and what it writes next would
 *                                  each be kept on its own. The caller must
 *                                  be told, so that it stops
 *    anything else, or the same
 *    with no transaction           no: it is said in the log, and the
 *                                  number row is written as it always was
 */
function stockErrorStops(error, inTransaction) {
    if (!inTransaction) return false;
    const of = (one) => Number(one && one.errno);
    const errno = of(error && error.parent) || of(error && error.original) || of(error);
    return errno === 1213 || errno === 1205;
}
exports.stockErrorStops = stockErrorStops;

function stockNotCheckedLine({ didNumber, why } = {}) {
    return `NUMBER_STOCK_NOT_CHECKED number=${text(didNumber) || "unknown"} reason=${text(why) || "unknown"} - the number row is written as it always was, without making sure its stock row says sold.`;
}
exports.stockNotCheckedLine = stockNotCheckedLine;

exports.UNDO_REUSED = "This number has been given out again, or returned to stock, since it was released, so it cannot be brought back.";

/** The company's own database could not be found for a released number. It
    used to be skipped there and then, every night, whatever it was - a fax
    number included, which would then never have been given back. It goes on:
    the tenant database is only needed to unhook a number from a call menu. */
function noCompanyDatabaseLine({ didNumber, companyUuid } = {}) {
    return `NUMBER_RELEASE_NO_COMPANY_DATABASE number=${text(didNumber) || "unknown"} company=${text(companyUuid) || "unknown"}`
        + " - the company's database name was not found; the release goes on without it.";
}
exports.noCompanyDatabaseLine = noCompanyDatabaseLine;

/** The nightly job is about to clear a released number's routing, the routing
    names a call menu, and the company's database - where the menu is - could
    not be found. The menu is left as it is; the release goes on. It used to
    run the update against a database called "null", fail, and keep the row
    for ever. */
function menuNotUnlinkedLine({ didNumber } = {}) {
    return `NUMBER_RELEASE_MENU_NOT_UNLINKED number=${text(didNumber) || "unknown"} - the number was routed to a call menu and the company's database could not be found, so the menu was not touched; the release goes on.`;
}
exports.menuNotUnlinkedLine = menuNotUnlinkedLine;

/** Which row CommonHelper.releaseDidForwarding acts on. It found the number by
 *  the number alone - any company's row of it, whoever was asking. A caller
 *  that has the row in hand names it (`owned`: its id and its company) and
 *  that row is the one acted on; with no row named it is as it was. A row
 *  named without both its id and its company finds nothing. */
function forwardingRow(didNumber, owned) {
    if (owned === undefined || owned === null) return { did_number: didNumber };
    const uuid = text(owned.uuid);
    const company = text(owned.company_uuid);
    return { uuid: uuid || "-", company_uuid: company || "-" };
}
exports.forwardingRow = forwardingRow;

/** The voice carrier said no, or could not be asked. The row is kept; this is
    the line. `asking` is the lookup that comes before a release. */
function voiceReleaseRefusedLine({ didNumber, carrierId, error, asking } = {}) {
    const status = carrierStatus(error);
    return `VOICE_NUMBER_RELEASE_REFUSED number=${text(didNumber) || "unknown"} carrier_id=${text(carrierId) || "unknown"}`
        + `${status ? ` status=${status}` : ""} reason=${asking ? "the voice carrier could not be asked whether it still holds the number: " : ""}${carrierDetail(error) || "unknown"}`;
}
exports.voiceReleaseRefusedLine = voiceReleaseRefusedLine;

/** The carrier no longer lists the number (or already has it down as
    terminated) when its release came due: there is nothing to give back. */
function voiceAlreadyReleasedLine({ didNumber, carrierId, terminated } = {}) {
    return `VOICE_NUMBER_ALREADY_RELEASED number=${text(didNumber) || "unknown"} carrier_id=${text(carrierId) || "none"}`
        + (terminated
            ? " reason=the voice carrier already has this number down as terminated, so it was not asked a second time; the row is archived as released."
            : " reason=the voice carrier does not list this number on the account, so there is nothing to give back; the row is archived as released.");
}
exports.voiceAlreadyReleasedLine = voiceAlreadyReleasedLine;

function voiceReleasedLine({ didNumber, carrierId } = {}) {
    return `VOICE_NUMBER_RELEASED number=${text(didNumber) || "unknown"} carrier_id=${text(carrierId) || "unknown"}`
        + " - the voice carrier accepted the termination; the row is archived as released.";
}
exports.voiceReleasedLine = voiceReleasedLine;

/** The row kept in wholesale_api_logs for a nightly release, in the shape the
    carrier calls have always been recorded in. */
function releaseAudit({ didNumber, did, outcome, carrierId } = {}) {
    const response = outcome === "absent" ? { absent_at_carrier: true }
        : outcome === "already" ? { already_terminated: true, did_id: text(carrierId) || null }
            : { terminated: true, did_id: text(carrierId) || null };
    return {
        user_uuid: (did && (did.user_uuid || did.created_by)) || null,
        company_uuid: (did && did.company_uuid) || null,
        action: "releaseNumber",
        request_payload: { api: "v3", did_number: digitsOf(didNumber) },
        response_payload: response,
        success: true,
    };
}
exports.releaseAudit = releaseAudit;

/* =============================================================================
 * A3. What a voice number costs
 * ========================================================================== */

exports.NO_PRICE = "This number's price is not set, so it cannot be bought here.";
exports.NOTHING_TO_CHARGE = "There are no days left in this billing period to charge a number for. Renew the plan, then buy the number.";

/** What POST /api/didw/create-order charges, and what it refuses.
 *
 *  The handler has always worked the sum out - the package's monthly price in
 *  proportion to the days left in the plan period - and then charged whatever
 *  amount the browser sent instead. This is that sum, made the one that is
 *  charged:
 *
 *    monthlyPrice       the package's price for one number for a month
 *    payablePerNumber   default-api's own prorated figure for ONE number
 *                       (CommonHelper.calculateDeductCost), for the days left
 *    count              how many numbers are being bought
 *    browserAmount      what the browser said; absent is fine, and a figure
 *                       more than a cent away from ours is refused with ours
 *
 *    { ok: true, cents, amount, monthlyPrice, count }
 *    { ok: false, status: 422, message }
 */
function voicePurchaseCharge({ monthlyPrice, payablePerNumber, count, browserAmount } = {}) {
    const refuse = (message) => ({ ok: false, status: 422, message });
    const monthly = given(monthlyPrice);
    if (monthly === null || monthly <= 0) return refuse(exports.NO_PRICE);
    const each = given(payablePerNumber);
    if (each === null || each < 0) return refuse(exports.NO_PRICE);
    const numbers = given(count);
    if (numbers === null || !Number.isInteger(numbers) || numbers < 1) return refuse("No numbers were chosen to buy.");
    const eachCents = Math.round(each * 100);
    if (eachCents <= 0) return refuse(exports.NOTHING_TO_CHARGE);
    const cents = eachCents * numbers;
    const said = browserAmount === undefined || browserAmount === null || browserAmount === "" ? null : Number(browserAmount);
    if (said !== null && !(Number.isFinite(said) && Math.abs(Math.round(said * 100) - cents) <= 1)) {
        return refuse(`The amount due for ${numbers === 1 ? "this number" : `these ${numbers} numbers`} is $${dollars(cents)}, not ${Number.isFinite(said) ? `$${said.toFixed(2)}` : "the amount that was sent"}. Nothing was charged - please refresh the page and try again.`);
    }
    return { ok: true, cents, amount: cents / 100, monthlyPrice: monthly, count: numbers };
}
exports.voicePurchaseCharge = voicePurchaseCharge;

/** What a new number row keeps as its monthly cost - the figure every renewal
 *  charges. The purchase states it (`monthly_cost`: the package's monthly
 *  price, which the payment carries); it used to be `amount`, the prorated
 *  first charge for the whole order, so a number bought late in a period
 *  renewed for a fraction of its price and three bought together each renewed
 *  at the price of all three. A caller that states no monthly cost is left
 *  with what it had before. */
function monthlyCostToStore(requestedData) {
    const source = requestedData || {};
    const stated = given(source.monthly_cost);
    return stated !== null && stated >= 0 ? stated : source.amount;
}
exports.monthlyCostToStore = monthlyCostToStore;

/* =============================================================================
 * B1. A fax has arrived
 * ========================================================================== */

exports.FAX_RECEIVED = "fax_received";
/* The Inbox's Fax tab in the portal. A path, not a figure; the site it is on
   is the company's own (CommonHelper.getWebsiteUrl). */
exports.FAX_INBOX_PATH = "/inbox?tab=fax";

/** What the SMS service's webhook answer says about a first arrival.
 *  `callSmsApi` hands back the axios response; its `.data` is the envelope
 *  `{ success, data: { message, result } }`. Only the boolean `true` counts:
 *  the SMS service says it once per fax, on the event that made an inbound fax
 *  "received" for the first time, and a replayed event says false. */
function faxFirstReceived(response, eventPages) {
    const envelope = response && response.data;
    const result = envelope && envelope.data && envelope.data.result;
    if (!result || typeof result !== "object" || result.first_received !== true) return { first: false, pages: null };
    const stated = given(result.fax && result.fax.pages);
    const carried = given(eventPages);
    const pages = [stated, carried].find((value) => value !== null && Number.isInteger(value) && value >= 0);
    return { first: true, pages: pages === undefined ? null : pages };
}
exports.faxFirstReceived = faxFirstReceived;

/** What the line's person is sent.
 *
 *  `socket` is what socket-presence-api's notificationSend reads: it needs
 *  extension, type, domain, from and time, stores the notice, and emits to each
 *  of the person's open sessions an event NAMED BY `type` whose payload is
 *  `payload` - so the portal receives
 *
 *      "fax_received"  { type: "fax_received", did_number, from, fax_id, pages }
 *
 *  `email` says who it is from, which line, how many pages, and where to read
 *  it. NO DOCUMENT IS ATTACHED AND NONE IS LINKED: a fax can carry medical or
 *  legal content, and e-mail is not where it belongs. Nothing here is given
 *  the document's address, so nothing here can put it in a message. */
function faxReceivedNotice({ person, domain, site, line, from, faxId, pages, now } = {}) {
    const lineNumber = e164(line);
    const sender = e164(from) || "an unknown number";
    const count = given(pages);
    const pageCount = count !== null && Number.isInteger(count) && count >= 0 ? count : null;
    const payload = { type: exports.FAX_RECEIVED, did_number: lineNumber, from: e164(from) || null, fax_id: text(faxId) || null, pages: pageCount };
    const description = `New fax from ${sender}`;
    const socket = {
        domain: text(domain),
        extension: text(person && person.extension),
        type: exports.FAX_RECEIVED,
        from: sender,
        didNumber: lineNumber,
        time: (now instanceof Date ? now : new Date()).toISOString(),
        description,
        payload,
    };
    const base = text(site).replace(/\/+$/, "");
    const link = /^https?:\/\//i.test(base) ? `${base}${exports.FAX_INBOX_PATH}` : "";
    const firstName = text(person && person.first_name);
    const pagesSentence = pageCount === null ? "" : ` It has ${pageCount} ${pageCount === 1 ? "page" : "pages"}.`;
    const html = [
        '<div style="font-family:system-ui,Segoe UI,Arial,sans-serif;color:#1F2933;line-height:1.5">',
        `<p>Hello${firstName ? ` ${escapeHtml(firstName)}` : ""},</p>`,
        `<p>A fax from <b>${escapeHtml(sender)}</b> has arrived on your fax line <b>${escapeHtml(lineNumber)}</b>.${pagesSentence}</p>`,
        link
            ? `<p><a href="${escapeHtml(link)}">Open the Fax tab of your Inbox</a> to read it.</p>`
            : "<p>Sign in and open Inbox, then Fax, to read it.</p>",
        '<p style="color:#5A6572;font-size:13px">The fax itself is not attached to this message and is not linked from it: a fax can carry private information, so it is only shown once you have signed in.</p>',
        "</div>",
    ].join("");
    return {
        type: exports.FAX_RECEIVED,
        socket,
        email: { subject: `New fax from ${sender} on ${lineNumber}`, html },
        link,
    };
}
exports.faxReceivedNotice = faxReceivedNotice;

/** Which channels the notice goes by.
 *
 *  E-mail follows the person's own choice for MESSAGES (`sms` on My Account >
 *  Notifications - `choice` is helpers/personNotify.personChoice of it): a
 *  person who has switched message e-mails off is not sent one for a fax, and
 *  somebody who never chose gets the platform's default, which is on. The
 *  in-browser notice is always sent - it is what makes the open Inbox refresh
 *  - when the person has an extension for it to be addressed to. */
function faxNoticePlan(choice, person, domain) {
    return {
        email: Boolean(choice && choice.email) && Boolean(text(person && person.email)),
        socket: Boolean(text(person && person.extension)) && Boolean(text(domain)),
        sms: false,
        push: false,
        phone: "",
    };
}
exports.faxNoticePlan = faxNoticePlan;

/** One line per fax that somebody was told about; ids and the line only. */
function faxNotifiedLine({ faxId, companyUuid, line, summary } = {}) {
    return `FAX_RECEIVED_NOTIFIED fax=${text(faxId) || "unknown"} company=${text(companyUuid) || "unknown"} line=${e164(line) || "unknown"} ${oneLine(summary)}`;
}
exports.faxNotifiedLine = faxNotifiedLine;
function faxNobodyToTellLine({ faxId, companyUuid, line } = {}) {
    return `FAX_RECEIVED_NOBODY_TO_TELL fax=${text(faxId) || "unknown"} company=${text(companyUuid) || "unknown"} line=${e164(line) || "unknown"}`
        + " - the line is not assigned to a person, so nobody was notified. The fax is in the line's history.";
}
exports.faxNobodyToTellLine = faxNobodyToTellLine;
function faxNotifyFailedLine({ faxId, companyUuid, line, error } = {}) {
    return `FAX_RECEIVED_NOTIFY_FAILED fax=${text(faxId) || "unknown"} company=${text(companyUuid) || "unknown"} line=${e164(line) || "unknown"}`
        + ` reason=${oneLine(error && error.message) || "unknown"} - the carrier was still answered; the Inbox shows the fax on its next refresh.`;
}
exports.faxNotifyFailedLine = faxNotifyFailedLine;

/* =============================================================================
 * C. A company's fax history
 * ========================================================================== */

/* The specification's ceiling on one page of history. */
exports.LEDGER_MAX_LIMIT = 200;
exports.LEDGER_DEFAULT_LIMIT = 50;
const DIRECTIONS = new Set(["outbound", "inbound"]);
const STATUSES = new Set(["delivered", "received", "failed", "pending"]);
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar day written YYYY-MM-DD, or null. */
function dayOf(value) {
    if (typeof value !== "string") return null;
    const match = DATE.exec(value.trim());
    if (!match) return null;
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? value.trim() : null;
}
exports.dayOf = dayOf;

/** The first and last day of the current month, in UTC - what an absent
    `from` or `to` means. */
function currentMonth(now = new Date()) {
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth();
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const pad = (value) => String(value).padStart(2, "0");
    return { from: `${year}-${pad(month + 1)}-01`, to: `${year}-${pad(month + 1)}-${pad(last)}` };
}
exports.currentMonth = currentMonth;

const absent = (value) => value === undefined || value === null || value === "";

/** What `POST /api/fax/ledger` was asked for:
 *  `{ from?, to?, line?, direction?, status?, page?, limit? }`.
 *
 *    { ok: true, from, to, line, direction, status, page, limit }
 *        `from` and `to` are always days (the current month where absent);
 *        `line` is "+digits" or null; `direction` and `status` are a word or null
 *    { ok: false, status: 422, message }
 */
function ledgerRequest(body, now = new Date()) {
    const source = body && typeof body === "object" && !Array.isArray(body) ? body : {};
    const refuse = (message) => ({ ok: false, status: 422, message });
    const month = currentMonth(now);
    let from = month.from;
    let to = month.to;
    if (!absent(source.from)) {
        from = dayOf(source.from);
        if (!from) return refuse("From must be a date written as YYYY-MM-DD.");
    }
    if (!absent(source.to)) {
        to = dayOf(source.to);
        if (!to) return refuse("To must be a date written as YYYY-MM-DD.");
    }
    if (from > to) return refuse("From must not be after To.");
    let line = null;
    if (!absent(source.line)) {
        if (typeof source.line !== "string" && typeof source.line !== "number") return refuse("Line must be a fax number.");
        const digits = digitsOf(source.line);
        if (!/^\+?\d{5,20}$/.test(text(source.line)) || !digits) return refuse("Line must be a fax number.");
        line = `+${digits}`;
    }
    let direction = null;
    if (!absent(source.direction)) {
        if (!DIRECTIONS.has(source.direction)) return refuse("Direction must be outbound or inbound");
        direction = source.direction;
    }
    let status = null;
    if (!absent(source.status)) {
        if (!STATUSES.has(source.status)) return refuse("Status must be delivered, received, failed or pending");
        status = source.status;
    }
    const whole = (value, fallback, sentence, most) => {
        if (absent(value)) return fallback;
        const parsed = typeof value === "number" ? value : (typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : NaN);
        if (!Number.isInteger(parsed) || parsed < 1 || (most && parsed > most)) return sentence;
        return parsed;
    };
    const page = whole(source.page, 1, "Page must be a whole number of at least 1.");
    if (typeof page === "string") return refuse(page);
    const limit = whole(source.limit, exports.LEDGER_DEFAULT_LIMIT, `Limit must be a whole number from 1 to ${exports.LEDGER_MAX_LIMIT}.`, exports.LEDGER_MAX_LIMIT);
    if (typeof limit === "string") return refuse(limit);
    return { ok: true, from, to, line, direction, status, page, limit };
}
exports.ledgerRequest = ledgerRequest;

/** Whose faxes the caller is shown.
 *
 *    somebody who may buy numbers   the company's whole history (`all`), or the
 *                                   one line they name - any line: the SMS
 *                                   service answers for the caller's company
 *                                   only, whatever number is named
 *    anybody else                   the lines assigned to them, or the one of
 *                                   THOSE they name. A line that is not theirs
 *                                   is answered as a line with no faxes
 *
 *  `{ all: true }` or `{ lines: ["+digits", ...] }` - an empty list is nobody's
 *  history and must be answered without asking. */
function ledgerScope({ seesAll, ownLines, line } = {}) {
    const mine = [...new Set((Array.isArray(ownLines) ? ownLines : []).map(e164).filter(Boolean))];
    const named = e164(line);
    if (seesAll) return named ? { lines: [named] } : { all: true };
    if (named) return { lines: mine.includes(named) ? [named] : [] };
    return { lines: mine };
}
exports.ledgerScope = ledgerScope;

/** What is sent to the SMS service's `fax/ledger`. */
function ledgerQuery(asked, scope) {
    const query = { from: asked.from, to: asked.to, page: asked.page, limit: asked.limit };
    if (asked.direction) query.direction = asked.direction;
    if (asked.status) query.status = asked.status;
    if (!scope.all) query.lines = scope.lines;
    return query;
}
exports.ledgerQuery = ledgerQuery;

/** What the SMS service's `fax/ledger` answered, or null when it cannot be
    read. */
function readLedger(response) {
    const envelope = response && response.data;
    const result = envelope && envelope.data && envelope.data.result;
    if (!result || typeof result !== "object" || !Array.isArray(result.rows)) return null;
    const total = given(result.total);
    if (total === null || total < 0) return null;
    return { from: dayOf(result.from), to: dayOf(result.to), total: Math.floor(total), rows: result.rows };
}
exports.readLedger = readLedger;

const stringOrNull = (value) => (typeof value === "string" && value.trim() ? value.trim() : null);
/** What the carrier said went wrong, as the SMS service keeps it: plain
    printable text, at most 200 characters, or nothing. */
const detailOrNull = (value) => {
    if (typeof value !== "string") return null;
    const cleaned = value.replace(/[^\x20-\x7e]/g, "").trim().slice(0, 200);
    return cleaned || null;
};
const wholeOrNull = (value) => { const parsed = given(value); return parsed !== null && Number.isInteger(parsed) && parsed >= 0 ? parsed : null; };
const moneyOrNull = (value) => { const parsed = given(value); return parsed !== null && parsed >= 0 ? parsed : null; };
const plain = (row) => (row && typeof row.get === "function" ? row.get({ plain: true }) : row);

/** The rows of the answer: the SMS service's metadata with the person the
 *  line belongs to added.
 *
 *  Each row is BUILT, field by named field, and every field is forced to its
 *  type. Nothing is copied across wholesale, so a file name, a document
 *  address or a preview cannot reach the answer even if the SMS service were
 *  to send one: this function has no line that reads it. */
function ledgerRows(smsRows, numbers, usersByUuid) {
    const owners = new Map();
    for (const number of Array.isArray(numbers) ? numbers : []) {
        const row = plain(number);
        if (row && e164(row.did_number)) owners.set(e164(row.did_number), text(row.user_uuid) || null);
    }
    const users = usersByUuid || {};
    return (Array.isArray(smsRows) ? smsRows : []).filter((row) => row && typeof row === "object").map((row) => {
        const line = e164(row.did_number) || null;
        const owner = line ? owners.get(line) || null : null;
        const person = owner ? plain(users[owner]) : null;
        return {
            fax_id: stringOrNull(row.fax_id),
            created_at: stringOrNull(row.created_at),
            finished_at: stringOrNull(row.finished_at),
            did_number: line,
            user_uuid: owner,
            user_name: person ? [person.first_name, person.last_name].map(text).filter(Boolean).join(" ") || null : null,
            direction: DIRECTIONS.has(row.direction) ? row.direction : null,
            remote_number: e164(row.remote_number) || null,
            status: stringOrNull(row.status),
            failure_reason: stringOrNull(row.failure_reason),
            failure_detail: detailOrNull(row.failure_detail),
            pages: wholeOrNull(row.pages),
            settled_pages: wholeOrNull(row.settled_pages),
            allowance_pages: wholeOrNull(row.allowance_pages) || 0,
            charged_pages: wholeOrNull(row.charged_pages) || 0,
            rate: moneyOrNull(row.rate),
            cost: moneyOrNull(row.cost) || 0,
            refunded: row.refunded === true,
        };
    });
}
exports.ledgerRows = ledgerRows;

exports.LEDGER_UNREAD = "The fax history could not be read. Please try again.";

/* =============================================================================
 * F2. A plan-renewal session signing out
 * ========================================================================== */

exports.SIGN_OUT_ROUTE = "POST:/api/logout";
exports.RENEWAL_SIGN_OUT_SELF = "A plan renewal session can only sign itself out.";

/** A plan-renewal session - the narrow session somebody whose plan has run out
 *  is given, to pay for it - may sign out. It may sign out nobody else: the
 *  sign-out route takes a `user_uuid`, and this session is not one that should
 *  be ending other people's.
 *
 *    { allowed: false }             not the sign-out route: the renewal rules
 *                                   apply as they always have
 *    { allowed: true }              let it through, whatever the plan's state
 *                                   (a session that has just renewed must still
 *                                   be able to end itself)
 *    { allowed: false, refuse }     sign-out, but for somebody else: 403
 */
function renewalSignOut(routeKey, body, sessionUserUuid) {
    if (routeKey !== exports.SIGN_OUT_ROUTE) return { allowed: false };
    const named = body && typeof body === "object" ? body.user_uuid : undefined;
    /* Named, it must be this session's own person, said as plain text:
       anything else - another person, or something that is not text at all -
       is refused rather than read generously. */
    if (named !== undefined && named !== null && named !== "" && (typeof named !== "string" || !text(sessionUserUuid) || named.trim() !== text(sessionUserUuid))) {
        return { allowed: false, refuse: exports.RENEWAL_SIGN_OUT_SELF };
    }
    return { allowed: true };
}
exports.renewalSignOut = renewalSignOut;

/* =============================================================================
 * F7. The carrier's key on its way to the SMS service
 * ========================================================================== */

/* default-api hands the SMS service the carrier's credentials with every fax
   it sends (`telnyx_details`: the API key and the fax application). They
   travelled in the request BODY - and the SMS service's request log writes
   every body. They travel in a header now, which that log does not write, and
   are taken out of the body. The SMS service's fax module reads the header
   (and, during the changeover, still accepts the body). */
exports.CARRIER_HEADER = "x-fax-carrier";
const CARRIER_ENDPOINT = "fax/send";

/** What a call to the SMS service carries, for this endpoint and body:
 *  `{ header, body }`. For anything but a fax send with usable credentials the
 *  body is handed back as it is and there is no header. The body returned for a
 *  send is a COPY without `telnyx_details`: the caller's own object is not
 *  changed. A value that could not be sent as a header (it is not plain text)
 *  stays in the body, so that a send still works. */
function carrierDetailsOutOfBody(endpoint, data) {
    const unchanged = { header: null, body: data };
    if (endpoint !== CARRIER_ENDPOINT || !data || typeof data !== "object" || Array.isArray(data)) return unchanged;
    const details = data.telnyx_details;
    if (!details || typeof details !== "object") return unchanged;
    const key = typeof details.telnyx_api_key === "string" ? details.telnyx_api_key.trim() : "";
    const application = details.telnyx_fax_connection_id === null || details.telnyx_fax_connection_id === undefined ? "" : String(details.telnyx_fax_connection_id).trim();
    if (!key || !application) return unchanged;
    const header = JSON.stringify({ telnyx_api_key: key, telnyx_fax_connection_id: application });
    if (!/^[\x20-\x7e]+$/.test(header)) return unchanged;
    const body = Object.assign({}, data);
    delete body.telnyx_details;
    return { header, body };
}
exports.carrierDetailsOutOfBody = carrierDetailsOutOfBody;

/* =============================================================================
 * F5. Keeping a carrier event
 * ========================================================================== */

/** Has the carrier's signature on a fax event been checked and found good by
 *  the time the handler runs? Only when TELNYX_WEBHOOK_MODE is `enforce`: the
 *  middleware in front of the handler then refuses everything else. In
 *  `observe` (the default) it lets every request through, so the handler must
 *  not keep a copy of one until it has matched it to a number on this
 *  platform - or anybody who can reach the address can fill the table. */
function webhookSignatureEnforced(setting) {
    return text(setting).toLowerCase() === "enforce";
}
exports.webhookSignatureEnforced = webhookSignatureEnforced;

/* =============================================================================
 * H1. What the carrier is answered
 * ========================================================================== */

/* The carrier needs to know one thing: was the event taken. The fax webhooks
   used to answer with the whole event back and, added to it, whose line it was
   - the person's id, their company's id and their name - to anybody who posted
   an event naming one of our lines; and with a different status for a number
   that is on the platform than for one that is not. They answer this, and
   nothing else. */
exports.WEBHOOK_ANSWER = Object.freeze({ success: true });
exports.WEBHOOK_RETRY = Object.freeze({ success: false });

/** What a handler's error means for the carrier.
 *
 *    { retry: false }   the event is one we will never be able to use - it
 *                       names no number of ours, it is not a fax event we can
 *                       read, it is a fax between two lines of one company.
 *                       Sending it again would change nothing: it is
 *                       answered exactly like an event that was taken, so the
 *                       answer does not say which numbers are ours
 *    { retry: true }    something that may work next time - the SMS service
 *                       did not answer, the database was away, a refund could
 *                       not be given back. The carrier is answered 503, with
 *                       nothing in it, so that it sends the event again: a
 *                       failed fax's refund depends on the event being
 *                       settled
 *
 *  An error is "ours to refuse" only when it is one of this controller's own
 *  refusals (a 4xx that did not come from the SMS service). Everything else
 *  is retried. */
function webhookFailure(error) {
    const status = Number((error && (error.statusCode || error.status)) || 0);
    const fromSmsService = Boolean(error) && (error.service === "SMS" || error.name === "SmsApiError");
    if (!fromSmsService && Number.isInteger(status) && status >= 400 && status < 500) return { retry: false, status: 200 };
    return { retry: true, status: 503 };
}
exports.webhookFailure = webhookFailure;

/** One line for an event that was not settled. The route and the reason; never
    the event. */
function webhookNotSettledLine({ route, error, retry } = {}) {
    const status = Number((error && (error.statusCode || error.status)) || 0);
    return `${retry ? "FAX_WEBHOOK_NOT_SETTLED" : "FAX_WEBHOOK_NOT_USED"} route=${text(route) || "unknown"}${status ? ` status=${status}` : ""}`
        + ` reason=${oneLine(error && error.message) || "unknown"}`
        + (retry ? " - the carrier was answered 503 so that it sends the event again." : " - the carrier was answered as for any event; it will not send this one again.");
}
exports.webhookNotSettledLine = webhookNotSettledLine;

/** Wraps a carrier webhook handler for a router. Whatever the handler would
 *  have sent is not sent - it is handed something to write to that keeps
 *  nothing - and the carrier gets `{ success: true }`, or `{ success: false }`
 *  with a 503 when the event should come again. Nothing else, on any path. */
function carrierWebhook(handler, route) {
    return async (request, response) => {
        const quiet = { statusCode: 200 };
        for (const method of ["status", "json", "send", "end", "set", "setHeader", "header", "type", "sendStatus"]) quiet[method] = () => quiet;
        try {
            await handler(request, quiet);
        }
        catch (error) {
            const failure = webhookFailure(error);
            console.error(webhookNotSettledLine({ route, error, retry: failure.retry }));
            if (failure.retry) return response.status(failure.status).json(exports.WEBHOOK_RETRY);
        }
        return response.status(200).json(exports.WEBHOOK_ANSWER);
    };
}
exports.carrierWebhook = carrierWebhook;

/* =============================================================================
 * F3. The other logs
 * ========================================================================== */

/* logs/requests-<date>.log is written through helpers/requestLogRedaction. Three
   more files carried an address line as it arrived, secrets in the query string
   and all: logs/api.log (the access log), and logs/errors-<date>.log and
   logs/combined-<date>.log (what every internal service call and every caught
   error is written to). They go through the same redaction now - on the
   finished text, so it covers whatever else is in the line as well. */

const redact = (line) => require("./requestLogRedaction").redactLogText(line);

/** The access log's stream, with every line passed through the redaction
    first. The stream itself - the open file - is the one default-api made. */
function redactedStream(stream) {
    return { write: (line) => stream.write(redact(line)) };
}
exports.redactedStream = redactedStream;

/** A winston format that redacts the finished line. It goes LAST in a logger's
    format, after the line has been made into text, and changes only that
    text.

    Before it is redacted the line is made again without the body of the
    answer it carries (helpers/requestLogRedaction: serviceLogLine). Every call
    to another service wrote that service's whole answer here - lists of
    users, of contacts - megabytes a line. A list is now written as its
    length and an object as its own fields, cut to a depth; a line with
    nothing of the kind in it is the line the logger made, untouched.
    SERVICE_LOG_BODIES=full in .env, and a restart, writes whole answers
    again (still redacted) for as long as somebody needs to read one. */
function redactedFormat(winston) {
    const MESSAGE = Symbol.for("message");
    return winston.format((info) => {
        if (typeof info[MESSAGE] === "string") {
            const helper = require("./requestLogRedaction");
            /* (a redaction helper from before the summary has no such function: the line is then redacted as it is) */
            const line = typeof helper.serviceLogLine === "function" ? helper.serviceLogLine(info, info[MESSAGE], process.env.SERVICE_LOG_BODIES) : info[MESSAGE];
            info[MESSAGE] = redact(line);
        }
        return info;
    })();
}
exports.redactedFormat = redactedFormat;
