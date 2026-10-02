"use strict";
/* What a fax ends up costing, and which carrier a fax number goes back to -
 * the decisions, with no database and no network in them.
 *
 * default-api charges for a fax before the SMS service sends it, from a page
 * count the browser supplied. Three things can make that first charge wrong:
 *
 *   the fax had already been sent   the SMS service recognises the request (same
 *                                   idempotency key), sends nothing, and says
 *                                   `duplicate: true`. The charge goes back.
 *   the carrier sent fewer pages    the SMS service's webhook answer says
 *                                   `billing.action = "refund"` with what to
 *                                   give back. default-api already acted on that.
 *   the carrier sent more pages     `billing.action = "charge"` with an amount.
 *                                   Taken like a send's charge; if it cannot be
 *                                   taken, one FAX_SETTLEMENT_SHORTFALL line.
 *
 * And one thing about the number itself: a fax number is held at Telnyx, every
 * other number at the voice carrier. The nightly job that finally gives a
 * released number back asked the voice carrier for all of them - and so did
 * the Release button, for any number at all, without asking whose it was.
 *
 * A released fax number is treated like every other released number: it is
 * taken out of service at once, can be brought back for 30 days, and is then
 * given back to its carrier by the nightly job. That job is the one place a
 * fax number leaves Telnyx.
 *
 * It is given back BY ITS NUMBER, not by an id kept on the row. The id a
 * number order answers with is the order line's, not the number's: deleting by
 * it fails, and reading that failure as "already gone" would archive a number
 * Telnyx still holds and bills for. So the carrier is asked for the number
 * first (helpers/faxCarrier), and the only thing that means "already released"
 * is the carrier not listing that number on the account.
 *
 * The field names are the ones in docs/FAX-V2-CONTRACT.md. Installed as
 * dist/helpers/faxSettlement.js by server/services-104/apply-fax-settlement.sh;
 * tested by fax-settlement/test/.
 */
Object.defineProperty(exports, "__esModule", { value: true });

const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const oneLine = (value) => text(value).replace(/\s+/g, " ").slice(0, 240);

/** Money as the contract states it: 4 decimal places, never negative. */
function money(value) {
    const parsed = Number(value);
    if (typeof value === "boolean" || value === null || value === "" || !Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.round((parsed + Number.EPSILON) * 10000) / 10000;
}
exports.money = money;

const pages = (value) => {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
};

/* --- sending the same fax twice ------------------------------------------- */

/** What the SMS service said about a send. `callSmsApi` hands back the axios
    response; its `.data` is the SMS service's envelope
    `{ success, data: { message, result } }`. */
function sendResult(faxApiResponse) {
    const envelope = faxApiResponse && faxApiResponse.data;
    const result = envelope && envelope.data && envelope.data.result;
    return result && typeof result === "object" ? result : null;
}
exports.sendResult = sendResult;

/** Only the boolean `true` counts: a duplicate is refunded, so "truthy" is not
    good enough. */
function isDuplicateSend(faxApiResponse) {
    const result = sendResult(faxApiResponse);
    return Boolean(result) && result.duplicate === true;
}
exports.isDuplicateSend = isDuplicateSend;

/** `data.fax_details` for a send that turned out to be a repeat. */
function duplicateFaxDetails({ faxRate, pageCount } = {}) {
    return {
        duplicate: true,
        usage_charge_deducted: false,
        fax_cost: 0,
        fax_rate: faxRate,
        page_count: pageCount,
    };
}
exports.duplicateFaxDetails = duplicateFaxDetails;

/** The charge came back as an error and so is still held. One line, so it can
    be given back by hand. */
function duplicateRefundFailedLine({ companyUuid, reservation, error } = {}) {
    const held = reservation || {};
    return `FAX_DUPLICATE_REFUND_FAILED company=${text(companyUuid) || "unknown"}`
        + ` credits=${money(held.creditsDeducted).toFixed(4)} wallet=${money(held.walletDeducted).toFixed(4)}`
        + ` reason=${oneLine(error && error.message) || "unknown"}`;
}
exports.duplicateRefundFailedLine = duplicateRefundFailedLine;

/* --- the carrier's page count --------------------------------------------- */

/** The extra charge a webhook answer asks for, or null when it asks for none.
    `billing` is `data.result.billing` of the SMS service's webhook answer. */
function extraChargeFrom(billing) {
    if (!billing || typeof billing !== "object" || billing.action !== "charge") return null;
    const amount = money(billing.amount);
    if (amount <= 0) return null;
    return {
        amount,
        reason: text(billing.reason) || "more_pages",
        billedPages: pages(billing.billed_pages),
        carrierPages: pages(billing.carrier_pages),
    };
}
exports.extraChargeFrom = extraChargeFrom;

/** The line the contract asks for when the extra charge could not be taken. */
function shortfallLine({ companyUuid, faxId, amount, billedPages, carrierPages, error } = {}) {
    const counted = billedPages !== null && billedPages !== undefined && carrierPages !== null && carrierPages !== undefined
        ? ` billed_pages=${billedPages} carrier_pages=${carrierPages}`
        : "";
    return `FAX_SETTLEMENT_SHORTFALL company=${text(companyUuid) || "unknown"} fax=${text(faxId) || "unknown"}`
        + ` amount=${money(amount).toFixed(4)}${counted} reason=${oneLine(error && error.message) || "unknown"}`;
}
exports.shortfallLine = shortfallLine;

/* --- giving a fax number back --------------------------------------------- */

const truthyFlag = (value) => value === true || value === 1 || value === "1" || text(value).toLowerCase() === "true";

/** Is this number row a fax number? The flag arrives as a boolean from the
    model and as 1/0 from a plain query. */
function isFaxNumber(row) {
    return Boolean(row) && truthyFlag(row.is_fax_enabled);
}
exports.isFaxNumber = isFaxNumber;

/* What the release routes answer. The first is said for a number that is some
   other company's exactly as for one that does not exist, so the route cannot
   be used to find out which numbers are in use. The second is the sentence the
   portal shows; it is the one the 30-day release has always answered with. */
exports.NUMBER_NOT_ON_ACCOUNT = "That number is not on this account.";
exports.FAX_NUMBER_RELEASED = "Number released. It is kept for 30 days in case you need it back, then given back to the carrier.";

/** The two ways one number is stored in did_numbers: with a leading "+" (fax
    numbers, and most others) and as bare digits. Empty when there are no
    digits to look for - which must find nothing, not everything. */
function storedNumberForms(didNumber) {
    const digits = text(didNumber).replace(/\D/g, "");
    return digits ? [digits, `+${digits}`] : [];
}
exports.storedNumberForms = storedNumberForms;

/** Which carrier a number row goes back to when its release becomes final.
 *
 *    { carrier: "voice" }                  not a fax number: the existing path
 *    { carrier: "telnyx", carrierId }      a fax number: find it at Telnyx by
 *                                          its number and release it there.
 *                                          `carrierId` is the id kept on the
 *                                          row, for the log only - it may be
 *                                          empty, and it is never trusted
 *    { carrier: "telnyx", refuse }         a fax number that must be kept, and
 *                                          `refuse` says why
 *
 * A fax number is never sent down the voice carrier's path: that carrier does
 * not hold it, so the best it can do is fail, and the worst is to let the row
 * be deleted while Telnyx goes on billing for the number.
 */
function carrierReleaseFor(row, mode) {
    if (!isFaxNumber(row)) return { carrier: "voice" };
    const number = text(row.did_number) || "unknown";
    const carrierId = text(row.did_id);
    if (text(mode).toLowerCase() === "report") {
        return {
            carrier: "telnyx",
            refuse: `FAX_NUMBER_RELEASE_REPORT number=${number} carrier_id=${carrierId || "none"} reason=FAX_NUMBER_RELEASE_MODE=report, so the number was NOT released at Telnyx and the row is kept.`,
        };
    }
    return { carrier: "telnyx", carrierId };
}
exports.carrierReleaseFor = carrierReleaseFor;

/** The number as the carrier lists it: "+" and its digits. Empty when there
    are none - which must look nothing up, not everything. */
function e164(didNumber) {
    const digits = text(didNumber).replace(/\D/g, "");
    return digits ? `+${digits}` : "";
}
exports.e164 = e164;

/** What the carrier's list of numbers says about ONE number.
 *
 *    { listed: true, id, status, connectionId }   it is on the account; `id`
 *                                                 is the number's own id, the
 *                                                 one a release is made by
 *    { listed: false }                            the carrier answered, and
 *                                                 that number is not on it
 *
 * Only an exact match counts: the carrier's filter also matches numbers that
 * merely contain the digits. An answer that is not a list, or a listed number
 * with no id, is thrown - "could not be read" must never be taken for "not
 * there", because not-there is what lets a row be archived. */
function listedNumber(answer, didNumber) {
    const wanted = e164(didNumber);
    const rows = answer && Array.isArray(answer.data) ? answer.data : null;
    if (!wanted || !rows) throw new Error("the carrier's list of numbers could not be read");
    const hit = rows.find((row) => row && e164(row.phone_number) === wanted);
    if (!hit) return { listed: false };
    const id = text(hit.id);
    if (!id) throw new Error("the carrier lists the number without an id to release it by");
    return { listed: true, id, status: text(hit.status) || null, connectionId: text(hit.connection_id) || null };
}
exports.listedNumber = listedNumber;

/* The carrier's HTTP status, wherever this version of its library put it. */
const carrierStatus = (error) => Number((error && ((error.response && error.response.status) || error.statusCode || error.status)) || 0);

/** Was the carrier's answer a 404? The nightly job no longer reads a 404 as
    "already released" - a release made by the wrong id is a 404 too - and
    asks the carrier for the number instead (listedNumber). Kept because a
    tree patched before that still calls it until it is patched again. */
function isCarrierNotFound(error) {
    return carrierStatus(error) === 404;
}
exports.isCarrierNotFound = isCarrierNotFound;

/** The line for a fax number Telnyx no longer had when its release came due. */
function alreadyReleasedLine({ didNumber, carrierId } = {}) {
    return `FAX_NUMBER_ALREADY_RELEASED number=${text(didNumber) || "unknown"} carrier_id=${text(carrierId) || "none"}`
        + " reason=Telnyx does not list this number on the account, so there is nothing to give back; the row is archived as released.";
}
exports.alreadyReleasedLine = alreadyReleasedLine;

/** Telnyx said no (or could not be asked). The row is kept; this is the line.
    `asking` is the lookup that comes before a release: whether Telnyx still
    holds the number could not be found out. */
function releaseRefusedLine({ didNumber, carrierId, error, asking } = {}) {
    const raw = error && (
        (error.error && error.error.errors && error.error.errors[0])
        || (error.raw && error.raw.errors && error.raw.errors[0])
        || (error.rawErrors && error.rawErrors[0])
        || (error.errors && error.errors[0]));
    const status = carrierStatus(error);
    const why = oneLine((raw && (raw.detail || raw.title)) || (error && error.message)) || "unknown";
    return `FAX_NUMBER_RELEASE_REFUSED number=${text(didNumber) || "unknown"} carrier_id=${text(carrierId) || "unknown"}`
        + `${status ? ` status=${status}` : ""} reason=${asking ? "Telnyx could not be asked whether it still holds the number: " : ""}${why}`;
}
exports.releaseRefusedLine = releaseRefusedLine;
