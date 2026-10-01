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
 * released number back asked the voice carrier for all of them.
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

/** Which carrier a number row goes back to when its release becomes final.
 *
 *    { carrier: "voice" }                  not a fax number: the existing path
 *    { carrier: "telnyx", carrierId }      a fax number: release it at Telnyx
 *    { carrier: "telnyx", refuse }         a fax number we cannot release - the
 *                                          row must be kept, and `refuse` says why
 *
 * A fax number is never sent down the voice carrier's path: that carrier does
 * not hold it, so the best it can do is fail, and the worst is to let the row
 * be deleted while Telnyx goes on billing for the number.
 */
function carrierReleaseFor(row, mode) {
    if (!row || !truthyFlag(row.is_fax_enabled)) return { carrier: "voice" };
    const number = text(row.did_number) || "unknown";
    const carrierId = text(row.did_id);
    if (!carrierId) {
        return {
            carrier: "telnyx",
            refuse: `FAX_NUMBER_RELEASE_REFUSED number=${number} reason=the row has no carrier id (did_id), so it cannot be released at Telnyx from here. Release it in the Telnyx portal, then remove the row.`,
        };
    }
    if (text(mode).toLowerCase() === "report") {
        return {
            carrier: "telnyx",
            refuse: `FAX_NUMBER_RELEASE_REPORT number=${number} carrier_id=${carrierId} reason=FAX_NUMBER_RELEASE_MODE=report, so the number was NOT released at Telnyx and the row is kept.`,
        };
    }
    return { carrier: "telnyx", carrierId };
}
exports.carrierReleaseFor = carrierReleaseFor;

/** Telnyx said no (or could not be asked). The row is kept; this is the line. */
function releaseRefusedLine({ didNumber, carrierId, error } = {}) {
    const raw = error && (
        (error.raw && error.raw.errors && error.raw.errors[0])
        || (error.rawErrors && error.rawErrors[0])
        || (error.errors && error.errors[0]));
    const status = Number((error && ((error.response && error.response.status) || error.statusCode || error.status)) || 0);
    const why = oneLine((raw && (raw.detail || raw.title)) || (error && error.message)) || "unknown";
    return `FAX_NUMBER_RELEASE_REFUSED number=${text(didNumber) || "unknown"} carrier_id=${text(carrierId) || "unknown"}`
        + `${status ? ` status=${status}` : ""} reason=${why}`;
}
exports.releaseRefusedLine = releaseRefusedLine;
