"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.columnFor = void 0;
exports.decide = decide;
exports.hasAllowance = hasAllowance;
exports.consumeDelivered = consumeDelivered;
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
 *                                  text, whatever its segment count.
 *
 * Only messages to a country on the plan's allowed list draw on the allowance; anything
 * else is charged at its own rate from the first message, the same rule credits follow.
 * Any failure inside consumeDelivered falls towards CHARGING, never towards free.
 *
 * dist/helpers/SmsAllowanceHelper.js is the hand-written compiled twin of this file.
 */
const Company_1 = __importDefault(require("../models/Company"));
const database_1 = require("../config/database");
const columnFor = (mime) => String(mime || "SMS").toUpperCase() === "MMS" ? "free_mms" : "free_sms";
exports.columnFor = columnFor;
const countryAllowed = (list, iso2) => (Array.isArray(list) ? list : []).some((c) => String((c === null || c === void 0 ? void 0 : c.country_code_iso2) || "").trim().toUpperCase() === String(iso2 || "").trim().toUpperCase());
/* The decision on its own, with no database in it, so it can be tested. */
function decide(row, column, destinationCountry) {
    if (!row)
        return { covered: false, left: 0 };
    if (!countryAllowed(row.allow_sms_countries, destinationCountry))
        return { covered: false, left: 0 };
    const left = Math.max(0, Number(row[column] || 0));
    return left > 0 ? { covered: true, left: left - 1 } : { covered: false, left: 0 };
}
function hasAllowance(company, isMMS, isCountryAllowed) {
    if (!company || !isCountryAllowed)
        return false;
    return Math.max(0, Number(company[isMMS ? "free_mms" : "free_sms"] || 0)) > 0;
}
function consumeDelivered(companyUuid, mime, destinationCountry) {
    return __awaiter(this, void 0, void 0, function* () {
        const column = (0, exports.columnFor)(mime);
        try {
            return yield database_1.sequelize.transaction((transaction) => __awaiter(this, void 0, void 0, function* () {
                const company = yield Company_1.default.findOne({
                    where: { uuid: companyUuid },
                    attributes: ["uuid", "allow_sms_countries", column],
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                const d = decide(company, column, destinationCountry);
                if (!d.covered)
                    return false;
                yield company.update({ [column]: d.left }, { transaction });
                return true;
            }));
        }
        catch (e) {
            console.error("plan-sms-allowance: could not consume the allowance, charging instead:", e === null || e === void 0 ? void 0 : e.message);
            return false;
        }
    });
}
