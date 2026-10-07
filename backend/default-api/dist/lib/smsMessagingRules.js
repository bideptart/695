"use strict";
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
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.replyAllowedOnce = exports.recordKeyword = exports.isOptedOut = exports.SmsKeywordReplyModel = exports.SmsOptoutModel = exports.unregisteredUsAllowedFrom = exports.regionOf = exports.normaliseNumber = exports.classifyKeyword = exports.REPLY_WINDOW_MS = exports.START_REPLY = exports.STOP_REPLY = void 0;
const mongoose_1 = __importStar(require("mongoose"));
const google_libphonenumber_1 = require("google-libphonenumber");
/* ---- keywords ----------------------------------------------------------- */
const STOP_WORDS = new Set(["stop", "stopall", "unsubscribe", "cancel", "end", "quit", "optout", "opt-out", "revoke"]);
const START_WORDS = new Set(["start", "unstop", "optin", "opt-in", "resume"]);
const HELP_WORDS = new Set(["help", "info"]);
/** The standard confirmation lines. Fixed wording, not per company. */
exports.STOP_REPLY = "You have been unsubscribed and will receive no more messages from us. Reply START to opt back in.";
exports.START_REPLY = "You have opted back in and may receive messages from us again. Reply STOP to unsubscribe.";
/** How long one sender must wait before the same keyword is answered again. */
exports.REPLY_WINDOW_MS = 60 * 60 * 1000;
const normaliseWord = (text) => String(text !== null && text !== void 0 ? text : "")
    .trim()
    .replace(/[.!,?]+$/, "")
    .trim()
    .toLowerCase();
/** Which keyword, if any, the whole message is. "stop." counts, "please stop texting" does not. */
const classifyKeyword = (text) => {
    const word = normaliseWord(text);
    if (!word)
        return null;
    if (STOP_WORDS.has(word))
        return "stop";
    if (START_WORDS.has(word))
        return "start";
    if (HELP_WORDS.has(word))
        return "help";
    return null;
};
exports.classifyKeyword = classifyKeyword;
/* ---- numbers ------------------------------------------------------------ */
/** Digits only with a leading plus, or "" when there are no digits. */
const normaliseNumber = (value) => {
    const digits = String(value !== null && value !== void 0 ? value : "").replace(/[^0-9]/g, "");
    return digits ? `+${digits}` : "";
};
exports.normaliseNumber = normaliseNumber;
/** ISO region of a number ("US", "GB", ...) or null when it cannot be parsed. */
const regionOf = (value) => {
    const number = (0, exports.normaliseNumber)(value);
    if (!number)
        return null;
    try {
        const util = google_libphonenumber_1.PhoneNumberUtil.getInstance();
        return util.getRegionCodeForNumber(util.parse(number)) || null;
    }
    catch (_a) {
        return null;
    }
};
exports.regionOf = regionOf;
/* ---- the unregistered-US rule ------------------------------------------ */
/** Whether the company allows texts from US numbers whose 10DLC brand is not verified. Off unless switched on. */
const unregisteredUsAllowedFrom = (messaging) => {
    const rule = messaging && typeof messaging === "object" ? messaging.unregistered_us_numbers : null;
    return !!rule && rule.outbound_allowed === true;
};
exports.unregisteredUsAllowedFrom = unregisteredUsAllowedFrom;
const SmsOptoutSchema = new mongoose_1.Schema({
    company_uuid: { type: String, required: true },
    customer_number: { type: String, required: true },
    // The last of our numbers the customer texted the keyword to.
    our_number: { type: String, default: null },
    // True = do not send. START flips it back rather than deleting the row,
    // so the history of the choice survives.
    opted_out: { type: Boolean, default: true },
    source: { type: String, default: "inbound-keyword" },
    last_keyword: { type: String, default: null },
}, { timestamps: true, collection: "sms_optouts" });
SmsOptoutSchema.index({ company_uuid: 1, customer_number: 1 }, { unique: true });
exports.SmsOptoutModel = mongoose_1.default.models.SmsOptout || mongoose_1.default.model("SmsOptout", SmsOptoutSchema);
const SmsKeywordReplySchema = new mongoose_1.Schema({
    company_uuid: { type: String, required: true },
    our_number: { type: String, required: true },
    customer_number: { type: String, required: true },
    keyword: { type: String, required: true },
    sent_at: { type: Date, required: true },
}, { timestamps: false, collection: "sms_keyword_replies" });
SmsKeywordReplySchema.index({ company_uuid: 1, customer_number: 1, keyword: 1, sent_at: -1 });
// Rows are only useful inside the reply window; let the database forget them after a day.
SmsKeywordReplySchema.index({ sent_at: 1 }, { expireAfterSeconds: 24 * 60 * 60 });
exports.SmsKeywordReplyModel = mongoose_1.default.models.SmsKeywordReply || mongoose_1.default.model("SmsKeywordReply", SmsKeywordReplySchema);
/* ---- the opt-out list --------------------------------------------------- */
/** Has this customer told this company to stop? Fails CLOSED on a lookup error. */
const isOptedOut = (company_uuid, customer) => __awaiter(void 0, void 0, void 0, function* () {
    const customer_number = (0, exports.normaliseNumber)(customer);
    if (!company_uuid || !customer_number)
        return false;
    try {
        const row = yield exports.SmsOptoutModel.findOne({ company_uuid, customer_number }).lean();
        return !!(row === null || row === void 0 ? void 0 : row.opted_out);
    }
    catch (error) {
        console.error(`[SMS_OPTOUT] lookup failed, treating ${/*MCM_LOG_REDACTION_V1*/ ((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(customer_number)} as opted out:`, (error === null || error === void 0 ? void 0 : error.message) || error);
        return true;
    }
});
exports.isOptedOut = isOptedOut;
/** Record a STOP (opted out) or START (opted back in). Best effort; the caller carries on either way. */
const recordKeyword = (company_uuid, our, customer, keyword, rawText) => __awaiter(void 0, void 0, void 0, function* () {
    if (keyword !== "stop" && keyword !== "start")
        return false;
    const customer_number = (0, exports.normaliseNumber)(customer);
    if (!company_uuid || !customer_number)
        return false;
    try {
        yield exports.SmsOptoutModel.findOneAndUpdate({ company_uuid, customer_number }, {
            company_uuid,
            customer_number,
            our_number: (0, exports.normaliseNumber)(our) || null,
            opted_out: keyword === "stop",
            source: "inbound-keyword",
            last_keyword: normaliseWord(rawText),
        }, { upsert: true, new: true, setDefaultsOnInsert: true });
        console.warn(`[SMS_OPTOUT] ${keyword === "stop" ? "opted out" : "opted back in"} company=${company_uuid} customer=${/*MCM_LOG_REDACTION_V1*/ ((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(customer_number)} via=${((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })((0, exports.normaliseNumber)(our))}`);
        return true;
    }
    catch (error) {
        console.error(`[SMS_OPTOUT] failed to record ${keyword} for ${/*MCM_LOG_REDACTION_V1*/ ((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(customer_number)}:`, (error === null || error === void 0 ? void 0 : error.message) || error);
        return false;
    }
});
exports.recordKeyword = recordKeyword;
/* ---- the once-per-hour throttle ---------------------------------------- */
/**
 * May this keyword be answered for this sender now? Records the reply as
 * sent when it says yes, so the next call inside the window says no. Fails
 * CLOSED (no reply) on a lookup error.
 */
const replyAllowedOnce = (company_uuid_1, our_1, customer_1, keyword_1, ...args_1) => __awaiter(void 0, [company_uuid_1, our_1, customer_1, keyword_1, ...args_1], void 0, function* (company_uuid, our, customer, keyword, windowMs = exports.REPLY_WINDOW_MS, now = new Date()) {
    const customer_number = (0, exports.normaliseNumber)(customer);
    const our_number = (0, exports.normaliseNumber)(our);
    if (!company_uuid || !customer_number || !keyword)
        return false;
    try {
        const since = new Date(now.getTime() - windowMs);
        const recent = yield exports.SmsKeywordReplyModel.findOne({ company_uuid, customer_number, keyword, sent_at: { $gte: since } }).lean();
        if (recent)
            return false;
        yield exports.SmsKeywordReplyModel.create({ company_uuid, our_number, customer_number, keyword, sent_at: now });
        return true;
    }
    catch (error) {
        console.error(`[SMS_KEYWORD] throttle lookup failed, not replying to ${/*MCM_LOG_REDACTION_V1*/ ((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(customer_number)}:`, (error === null || error === void 0 ? void 0 : error.message) || error);
        return false;
    }
});
exports.replyAllowedOnce = replyAllowedOnce;
/*MCM_LOG_REDACTION_CUT b06d44a05efd*/
