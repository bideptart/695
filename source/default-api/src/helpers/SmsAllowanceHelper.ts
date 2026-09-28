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
import Company from "@/models/Company";
import { sequelize } from "@/config/database";

export type AllowanceColumn = "free_sms" | "free_mms";

export const columnFor = (mime: unknown): AllowanceColumn =>
    String(mime || "SMS").toUpperCase() === "MMS" ? "free_mms" : "free_sms";

const countryAllowed = (list: unknown, iso2: unknown): boolean =>
    (Array.isArray(list) ? list : []).some((c: any) =>
        String(c?.country_code_iso2 || "").trim().toUpperCase() === String(iso2 || "").trim().toUpperCase());

/* The decision on its own, with no database in it, so it can be tested. */
export function decide(row: any, column: AllowanceColumn, destinationCountry: unknown): { covered: boolean; left: number } {
    if (!row) return { covered: false, left: 0 };
    if (!countryAllowed(row.allow_sms_countries, destinationCountry)) return { covered: false, left: 0 };
    const left = Math.max(0, Number(row[column] || 0));
    return left > 0 ? { covered: true, left: left - 1 } : { covered: false, left: 0 };
}

export function hasAllowance(company: any, isMMS: boolean, isCountryAllowed: boolean): boolean {
    if (!company || !isCountryAllowed) return false;
    return Math.max(0, Number(company[isMMS ? "free_mms" : "free_sms"] || 0)) > 0;
}

export async function consumeDelivered(companyUuid: string, mime: unknown, destinationCountry: unknown): Promise<boolean> {
    const column = columnFor(mime);
    try {
        return await sequelize.transaction(async (transaction) => {
            const company: any = await Company.findOne({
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
    } catch (e: any) {
        console.error("plan-sms-allowance: could not consume the allowance, charging instead:", e?.message);
        return false;
    }
}
