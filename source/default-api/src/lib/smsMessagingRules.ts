/* The messaging rules the SMS gateway applies on top of Company > Messaging.
 *
 * Three things live here, all used by SmsController on the two paths every
 * customer text takes - POST /api/v1/sms/send (outbound, incl. Zapier and the
 * HELP/STOP auto-replies) and POST /api/v1/webhook/sms/inbound-sms (inbound
 * from the carrier):
 *
 *   1. STOP / START / HELP keyword handling. A whole-message match on the CTIA
 *      keyword sets, the opt-out list a send has to respect, and the once-per-
 *      sender-per-hour throttle on auto-replies so a customer who texts HELP
 *      five times gets one answer and is billed for one.
 *   2. The opt-out list itself: `sms_optouts` in the shared Mongo database
 *      (the same one sms-api writes its message lists into). Scoped to the
 *      COMPANY, not the number: the FCC revocation rule (in force 11 Apr 2026)
 *      says a STOP covers every future text from the sender, so a STOP to the
 *      support line also stops the billing line.
 *   3. The "unregistered US numbers" rule: whether a text from a US number may
 *      leave when the company's 10DLC brand is not verified.
 *
 * Every reader here fails in the safe direction and says so in a log line:
 * an opt-out lookup that errors counts as opted out (a skipped text is
 * recoverable, a text to someone who said STOP is not); a throttle lookup that
 * errors counts as "already replied" (one missed auto-reply beats a loop).
 *
 * The models use explicit snake_case collection names to match the rest of
 * that database (did_message_lists, sms_logs, brands...). sms-api's own
 * SmsOptoutModel points at the same collection so the two services agree.
 */

import mongoose, { Schema } from "mongoose";
import { PhoneNumberUtil } from "google-libphonenumber";

/* ---- keywords ----------------------------------------------------------- */

const STOP_WORDS = new Set(["stop", "stopall", "unsubscribe", "cancel", "end", "quit", "optout", "opt-out", "revoke"]);
const START_WORDS = new Set(["start", "unstop", "optin", "opt-in", "resume"]);
const HELP_WORDS = new Set(["help", "info"]);

export type SmsKeyword = "stop" | "start" | "help" | null;

/** The standard confirmation lines. Fixed wording, not per company. */
export const STOP_REPLY = "You have been unsubscribed and will receive no more messages from us. Reply START to opt back in.";
export const START_REPLY = "You have opted back in and may receive messages from us again. Reply STOP to unsubscribe.";

/** How long one sender must wait before the same keyword is answered again. */
export const REPLY_WINDOW_MS = 60 * 60 * 1000;

const normaliseWord = (text: unknown): string =>
    String(text ?? "")
        .trim()
        .replace(/[.!,?]+$/, "")
        .trim()
        .toLowerCase();

/** Which keyword, if any, the whole message is. "stop." counts, "please stop texting" does not. */
export const classifyKeyword = (text: unknown): SmsKeyword => {
    const word = normaliseWord(text);
    if (!word) return null;
    if (STOP_WORDS.has(word)) return "stop";
    if (START_WORDS.has(word)) return "start";
    if (HELP_WORDS.has(word)) return "help";
    return null;
};

/* ---- numbers ------------------------------------------------------------ */

/** Digits only with a leading plus, or "" when there are no digits. */
export const normaliseNumber = (value: unknown): string => {
    const digits = String(value ?? "").replace(/[^0-9]/g, "");
    return digits ? `+${digits}` : "";
};

/** ISO region of a number ("US", "GB", ...) or null when it cannot be parsed. */
export const regionOf = (value: unknown): string | null => {
    const number = normaliseNumber(value);
    if (!number) return null;
    try {
        const util = PhoneNumberUtil.getInstance();
        return util.getRegionCodeForNumber(util.parse(number)) || null;
    } catch {
        return null;
    }
};

/* ---- the unregistered-US rule ------------------------------------------ */

/** Whether the company allows texts from US numbers whose 10DLC brand is not verified. Off unless switched on. */
export const unregisteredUsAllowedFrom = (messaging: any): boolean => {
    const rule = messaging && typeof messaging === "object" ? messaging.unregistered_us_numbers : null;
    return !!rule && rule.outbound_allowed === true;
};

/* ---- models ------------------------------------------------------------- */

export interface ISmsOptout {
    company_uuid: string;
    customer_number: string;
    our_number: string | null;
    opted_out: boolean;
    source: string | null;
    last_keyword: string | null;
}

const SmsOptoutSchema = new Schema<ISmsOptout>(
    {
        company_uuid: { type: String, required: true },
        customer_number: { type: String, required: true },
        // The last of our numbers the customer texted the keyword to.
        our_number: { type: String, default: null },
        // True = do not send. START flips it back rather than deleting the row,
        // so the history of the choice survives.
        opted_out: { type: Boolean, default: true },
        source: { type: String, default: "inbound-keyword" },
        last_keyword: { type: String, default: null },
    },
    { timestamps: true, collection: "sms_optouts" },
);
SmsOptoutSchema.index({ company_uuid: 1, customer_number: 1 }, { unique: true });

export const SmsOptoutModel = mongoose.models.SmsOptout || mongoose.model<ISmsOptout>("SmsOptout", SmsOptoutSchema);

export interface ISmsKeywordReply {
    company_uuid: string;
    our_number: string;
    customer_number: string;
    keyword: string;
    sent_at: Date;
}

const SmsKeywordReplySchema = new Schema<ISmsKeywordReply>(
    {
        company_uuid: { type: String, required: true },
        our_number: { type: String, required: true },
        customer_number: { type: String, required: true },
        keyword: { type: String, required: true },
        sent_at: { type: Date, required: true },
    },
    { timestamps: false, collection: "sms_keyword_replies" },
);
SmsKeywordReplySchema.index({ company_uuid: 1, customer_number: 1, keyword: 1, sent_at: -1 });
// Rows are only useful inside the reply window; let the database forget them after a day.
SmsKeywordReplySchema.index({ sent_at: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

export const SmsKeywordReplyModel =
    mongoose.models.SmsKeywordReply || mongoose.model<ISmsKeywordReply>("SmsKeywordReply", SmsKeywordReplySchema);

/* ---- the opt-out list --------------------------------------------------- */

/** Has this customer told this company to stop? Fails CLOSED on a lookup error. */
export const isOptedOut = async (company_uuid: string, customer: unknown): Promise<boolean> => {
    const customer_number = normaliseNumber(customer);
    if (!company_uuid || !customer_number) return false;
    try {
        const row: any = await SmsOptoutModel.findOne({ company_uuid, customer_number }).lean();
        return !!row?.opted_out;
    } catch (error: any) {
        console.error(`[SMS_OPTOUT] lookup failed, treating ${customer_number} as opted out:`, error?.message || error);
        return true;
    }
};

/** Record a STOP (opted out) or START (opted back in). Best effort; the caller carries on either way. */
export const recordKeyword = async (
    company_uuid: string,
    our: unknown,
    customer: unknown,
    keyword: SmsKeyword,
    rawText: unknown,
): Promise<boolean> => {
    if (keyword !== "stop" && keyword !== "start") return false;
    const customer_number = normaliseNumber(customer);
    if (!company_uuid || !customer_number) return false;
    try {
        await SmsOptoutModel.findOneAndUpdate(
            { company_uuid, customer_number },
            {
                company_uuid,
                customer_number,
                our_number: normaliseNumber(our) || null,
                opted_out: keyword === "stop",
                source: "inbound-keyword",
                last_keyword: normaliseWord(rawText),
            },
            { upsert: true, new: true, setDefaultsOnInsert: true },
        );
        console.warn(`[SMS_OPTOUT] ${keyword === "stop" ? "opted out" : "opted back in"} company=${company_uuid} customer=${customer_number} via=${normaliseNumber(our)}`);
        return true;
    } catch (error: any) {
        console.error(`[SMS_OPTOUT] failed to record ${keyword} for ${customer_number}:`, error?.message || error);
        return false;
    }
};

/* ---- the once-per-hour throttle ---------------------------------------- */

/**
 * May this keyword be answered for this sender now? Records the reply as
 * sent when it says yes, so the next call inside the window says no. Fails
 * CLOSED (no reply) on a lookup error.
 */
export const replyAllowedOnce = async (
    company_uuid: string,
    our: unknown,
    customer: unknown,
    keyword: string,
    windowMs: number = REPLY_WINDOW_MS,
    now: Date = new Date(),
): Promise<boolean> => {
    const customer_number = normaliseNumber(customer);
    const our_number = normaliseNumber(our);
    if (!company_uuid || !customer_number || !keyword) return false;
    try {
        const since = new Date(now.getTime() - windowMs);
        const recent = await SmsKeywordReplyModel.findOne({ company_uuid, customer_number, keyword, sent_at: { $gte: since } }).lean();
        if (recent) return false;
        await SmsKeywordReplyModel.create({ company_uuid, our_number, customer_number, keyword, sent_at: now });
        return true;
    } catch (error: any) {
        console.error(`[SMS_KEYWORD] throttle lookup failed, not replying to ${customer_number}:`, error?.message || error);
        return false;
    }
};
