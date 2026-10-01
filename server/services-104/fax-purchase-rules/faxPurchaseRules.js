"use strict";
/* What may be bought as a fax number, and who may buy it - decided on the
 * server.
 *
 * Until this existed the only thing between a signed-in user and a fax number
 * purchase was the portal's own screen: the routes checked that somebody was
 * signed in and nothing else. The screen offers United States local numbers,
 * hides the option on a trial, and names the person the line is for; a request
 * sent by hand could ask for a toll-free number, buy on a trial plan, and the
 * number landed on whoever paid.
 *
 * The offer is stated here, not read from `fax_number_coverage`: that table
 * also has United States toll-free switched on, and widening what is sold is
 * the owner's decision, not a row's. The portal states the same offer in
 * src/lib/fax-offer.ts - change both together.
 *
 * Pure: no database, no express. Installed as dist/helpers/faxPurchaseRules.js
 * by server/services-104/apply-fax-purchase-rules.sh; tested by
 * fax-purchase-rules/test/.
 */
Object.defineProperty(exports, "__esModule", { value: true });

exports.FAX_OFFER = Object.freeze({ countryIso: "US", didType: "L", numberType: "local" });

const OFFER_MESSAGE = "Fax numbers are sold as United States local numbers only.";
const ok = Object.freeze({ ok: true });
const refuse = (message) => ({ ok: false, message });
const text = (value) => String(value === null || value === undefined ? "" : value).trim();

/** Each field is checked only when the request carries it. */
function checkFaxOffer({ countryIso, didType, numberType } = {}) {
    if (countryIso !== undefined && text(countryIso).toUpperCase() !== exports.FAX_OFFER.countryIso) return refuse(OFFER_MESSAGE);
    if (didType !== undefined && text(didType).toUpperCase() !== exports.FAX_OFFER.didType) return refuse(OFFER_MESSAGE);
    if (numberType !== undefined && text(numberType).toLowerCase() !== exports.FAX_OFFER.numberType) return refuse(OFFER_MESSAGE);
    return ok;
}
exports.checkFaxOffer = checkFaxOffer;

/* A US local number: +1, then ten digits, the area code not starting 0 or 1 and
   not a toll-free code. The country of a +1 number cannot be told from its
   digits alone (Canada shares the plan) - the package check in the purchase
   does that. This catches what the digits CAN tell: another country, a
   malformed number, a toll-free number bought through the reservation route. */
const TOLL_FREE_CODES = new Set(["800", "833", "844", "855", "866", "877", "888"]);
function checkUsLocalNumber(didNumber) {
    const digits = text(didNumber).replace(/\D/g, "");
    if (digits.length !== 11 || digits[0] !== "1" || digits[1] === "0" || digits[1] === "1") return refuse(OFFER_MESSAGE);
    if (TOLL_FREE_CODES.has(digits.slice(1, 4))) return refuse(OFFER_MESSAGE);
    return ok;
}
exports.checkUsLocalNumber = checkUsLocalNumber;

/* The same two conditions, in the same words, as the portal's
   useCanBuyNumbers (add-number-new/inline-add-number-drawer.tsx). */
function checkPlanState(company) {
    if (!company) return refuse("Company does not exist.");
    if (text(company.is_trial).toUpperCase() === "Y") {
        return refuse("Buying numbers isn’t available on a trial. Upgrade your plan to add numbers.");
    }
    if (text(company.plan_status).toUpperCase() === "EXPIRED") {
        return refuse("You cannot add numbers until your subscription is renewed.");
    }
    return ok;
}
exports.checkPlanState = checkPlanState;

/** The person a fax line is bought for must exist and be in the buyer's company.
    One message for both failures, so the route cannot be used to test uuids. */
function checkAssignee(assignee, companyUuid) {
    const theirs = assignee ? text(assignee.company_uuid) : "";
    if (!assignee || !theirs || theirs !== text(companyUuid)) return refuse("That person is not on this account.");
    return ok;
}
exports.checkAssignee = checkAssignee;

/** Who the provisioned number belongs to: the named person, else the buyer. */
function ownerOfPurchasedNumber(metadata, buyerUuid) {
    return text(metadata && metadata.did_assign_user_uuid) || text(buyerUuid);
}
exports.ownerOfPurchasedNumber = ownerOfPurchasedNumber;
