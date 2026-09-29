{
/* The gate in front of the preview-event rows the browser sends.
 *
 * A preview event (`campaign-event-logs` with eventType PREVIEW_EVENT) is
 * written by whoever holds a socket. Nothing about the socket path proves
 * the payload: the event name, the ids, the seconds and the clock all come
 * from a browser, and a browser can be a script. Before a row is written:
 *
 *   1. the event name is one of the four the report understands;
 *   2. the campaign id is an ObjectId and the campaign belongs to the sender's
 *      company (checked by the repository, which holds the model; this file
 *      says what "belongs" means so the check cannot drift);
 *   3. every string is short: ids are ids, not a payload;
 *   4. the seconds are bounded and `at` is a real time near now — a row a
 *      year in the past would hide in a report nobody reads, a row in the
 *      future would count in a day that has not happened;
 *   5. one person writes at most RATE_PER_MINUTE events a minute (a burst of
 *      RATE_BURST): an agent produces two to four events per lead, never a
 *      thousand a second. Refused events are counted and logged once a
 *      minute per person, not once per event.
 *
 * Pure apart from the clock and the bucket map, so tests/previewEventGuard.test.ts
 * proves it without Mongo. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.previewEventLimiter = exports.RateLimiter = exports.campaignBelongsTo = exports.validatePreviewEvent = exports.RATE_MAX_KEYS = exports.RATE_BURST = exports.RATE_PER_MINUTE = exports.MAX_CLOCK_SKEW_MS = exports.MAX_SECONDS = exports.MAX_ID_LENGTH = void 0;
const CampaignPreviewEventModel_1 = __webpack_require__(/*! @/models/CampaignPreviewEventModel */ "./src/models/CampaignPreviewEventModel.ts");
exports.MAX_ID_LENGTH = 64;
exports.MAX_SECONDS = 86400;
/* How far from "now" a reported `at` may sit. Clock skew and a tab that was
   asleep are minutes; a day covers both with room to spare. */
exports.MAX_CLOCK_SKEW_MS = 24 * 3600 * 1000;
exports.RATE_PER_MINUTE = 120;
exports.RATE_BURST = 60;
/* How many people the limiter remembers before it forgets the quietest. */
exports.RATE_MAX_KEYS = 20000;
const isObjectId = (text) => /^[0-9a-f]{24}$/i.test(text);
const shortText = (value, what) => {
    if (value === null || value === undefined)
        return { ok: true, text: "" };
    if (typeof value !== "string" && typeof value !== "number")
        return { ok: false, message: `${what} must be text` };
    const text = String(value).trim();
    if (text.length > exports.MAX_ID_LENGTH)
        return { ok: false, message: `${what} is too long` };
    return { ok: true, text };
};
/* Shape and bounds of one event. Ownership is the repository's question. */
const validatePreviewEvent = (req, nowMs = Date.now()) => {
    const detail = req?.event && typeof req.event === "object" ? req.event : {};
    const event = String(detail?.name ?? (typeof req?.event === "string" ? req.event : "") ?? "").trim();
    if (!CampaignPreviewEventModel_1.PREVIEW_EVENT_NAMES.includes(event)) {
        return { ok: false, message: `unknown preview event "${event.slice(0, 40)}"` };
    }
    const campaignId = String(req?.campaignDetail?.campaignId ?? "").trim();
    if (!campaignId)
        return { ok: false, message: "campaignId is required" };
    if (!isObjectId(campaignId))
        return { ok: false, message: "campaignId is not a campaign id" };
    const contact = shortText(detail?.contact_id, "contact_id");
    if (!contact.ok)
        return contact;
    const number = shortText(detail?.campaign_number_id, "campaign_number_id");
    if (!number.ok)
        return number;
    if (number.text && !isObjectId(number.text))
        return { ok: false, message: "campaign_number_id is not a lead id" };
    const rawSeconds = Number(detail?.seconds ?? req?.seconds);
    const seconds = Number.isFinite(rawSeconds) ? Math.max(0, Math.min(exports.MAX_SECONDS, Math.round(rawSeconds))) : 0;
    let at = nowMs;
    if (detail?.at !== undefined && detail?.at !== null && detail?.at !== "") {
        const parsed = typeof detail.at === "number" ? detail.at : new Date(String(detail.at)).getTime();
        if (!Number.isFinite(parsed))
            return { ok: false, message: "at is not a time" };
        if (Math.abs(parsed - nowMs) > exports.MAX_CLOCK_SKEW_MS)
            return { ok: false, message: "at is too far from now" };
        at = parsed;
    }
    return {
        ok: true,
        /* MCM_PREVIEW_REASON_V1: only these two words, and only on a skip.
           The value object is built explicitly on purpose, so anything else
           a browser puts in the payload is dropped rather than stored. */
        value: { event, campaign_id: campaignId, contact_id: contact.text, campaign_number_id: number.text, seconds, at: new Date(at), reason: (event === "preview_skipped" && ["timeout", "agent"].includes(String(detail?.reason ?? "").trim().toLowerCase())) ? String(detail.reason).trim().toLowerCase() : "" },
    };
};
exports.validatePreviewEvent = validatePreviewEvent;
/* Does this campaign belong to the sender? Both ids as the records carry them. */
const campaignBelongsTo = (campaign, companyUuid) => {
    const owner = String(campaign?.company_uuid ?? "").trim();
    const sender = String(companyUuid ?? "").trim();
    return Boolean(owner) && Boolean(sender) && owner === sender;
};
exports.campaignBelongsTo = campaignBelongsTo;
class RateLimiter {
    perMinute;
    burst;
    maxKeys;
    buckets = new Map();
    constructor(perMinute = exports.RATE_PER_MINUTE, burst = exports.RATE_BURST, maxKeys = exports.RATE_MAX_KEYS) {
        this.perMinute = perMinute;
        this.burst = burst;
        this.maxKeys = maxKeys;
    }
    /* True when the event may pass; false when this person is over the rate. */
    allow(key, nowMs = Date.now()) {
        let bucket = this.buckets.get(key);
        if (!bucket) {
            if (this.buckets.size >= this.maxKeys) {
                /* Forget the least recently seen key (Map keeps insertion order;
                   a touched key is re-inserted below). */
                const oldest = this.buckets.keys().next().value;
                if (oldest !== undefined)
                    this.buckets.delete(oldest);
            }
            bucket = { tokens: this.burst, last: nowMs, refused: 0, lastLog: 0 };
        }
        else {
            this.buckets.delete(key);
            const elapsedMin = Math.max(0, nowMs - bucket.last) / 60000;
            bucket.tokens = Math.min(this.burst, bucket.tokens + elapsedMin * this.perMinute);
            bucket.last = nowMs;
        }
        this.buckets.set(key, bucket);
        if (bucket.tokens >= 1) {
            bucket.tokens -= 1;
            return true;
        }
        bucket.refused += 1;
        return false;
    }
    /* How many were refused since the last time this was asked, when a
       minute has passed — so a flood makes one log line a minute. */
    refusedToLog(key, nowMs = Date.now()) {
        const bucket = this.buckets.get(key);
        if (!bucket || !bucket.refused)
            return null;
        if (nowMs - bucket.lastLog < 60000)
            return null;
        const count = bucket.refused;
        bucket.refused = 0;
        bucket.lastLog = nowMs;
        return count;
    }
    get size() {
        return this.buckets.size;
    }
}
exports.RateLimiter = RateLimiter;
exports.previewEventLimiter = new RateLimiter();
//# sourceMappingURL=previewEventGuard.js.map

//# sourceURL=webpack://mycountrymobile-campaign-api/./src/services/previewEventGuard.ts?
}