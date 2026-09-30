"use strict";
/* plan-sms-allowance
 *
 * The plan promises "N texts a month". Until now nothing honoured it: every delivered
 * message was charged to the wallet from the first one. This is the allowance-first
 * step the AI meter already takes for replies, applied to texts and picture messages.
 *
 *   companies.free_sms / free_mms  what is left this cycle. Written from the plan at
 *                                  sign-up, plan change and renewal by
 *                                  CommonHelper.getPlanAiFreeMinutes (yearly = 12x),
 *                                  exactly as ai_message_free_reply is.
 *   hasAllowance()                 at SEND time: a message may go even with an empty
 *                                  wallet while free texts remain.
 *   consumeDelivered()             at DELIVERY time (the moment money used to be taken):
 *                                  take one free text, inside a row lock, and tell the
 *                                  caller not to charge. One delivered message = one
 *                                  text, whatever its segment count - that is what a
 *                                  customer means by "a text".
 *
 * Only messages to a country on the plan's allowed list draw on the allowance; anything
 * else is charged at its own rate from the first message, the same rule credits follow.
 * Any failure inside consumeDelivered falls towards CHARGING, never towards free.
 *
 * Hand-written in the shape tsc emits, so it can sit in dist/helpers beside the rest.
 * Mirrored in src/helpers/SmsAllowanceHelper.ts.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.consumeDelivered = exports.hasAllowance = exports.decide = exports.columnFor = void 0;
const Company_1 = require("../models/Company");
const database_1 = require("../config/database");

const columnFor = (mime) => (String(mime || "SMS").toUpperCase() === "MMS" ? "free_mms" : "free_sms");
exports.columnFor = columnFor;

const countryAllowed = (list, iso2) =>
    (Array.isArray(list) ? list : []).some((c) =>
        String((c && c.country_code_iso2) || "").trim().toUpperCase() === String(iso2 || "").trim().toUpperCase());

/* The decision on its own, with no database in it, so it can be tested. */
function decide(row, column, destinationCountry) {
    if (!row) return { covered: false, left: 0 };
    if (!countryAllowed(row.allow_sms_countries, destinationCountry)) return { covered: false, left: 0 };
    const left = Math.max(0, Number(row[column] || 0));
    return left > 0 ? { covered: true, left: left - 1 } : { covered: false, left: 0 };
}
exports.decide = decide;

function hasAllowance(company, isMMS, isCountryAllowed) {
    if (!company || !isCountryAllowed) return false;
    return Math.max(0, Number(company[isMMS ? "free_mms" : "free_sms"] || 0)) > 0;
}
exports.hasAllowance = hasAllowance;

async function consumeDelivered(companyUuid, mime, destinationCountry) {
    const column = columnFor(mime);
    try {
        return await database_1.sequelize.transaction(async (transaction) => {
            const company = await Company_1.default.findOne({
                where: { uuid: companyUuid },
                attributes: ["uuid", "allow_sms_countries", column],
                transaction,
                lock: transaction.LOCK.UPDATE,
            });
            const d = decide(company, column, destinationCountry);
            if (!d.covered) return false;
            await company.update({ [column]: d.left }, { transaction });
            return true;
        });
    } catch (e) {
        console.error("plan-sms-allowance: could not consume the allowance, charging instead:", e && e.message);
        return false;
    }
}
exports.consumeDelivered = consumeDelivered;
