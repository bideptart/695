/**
 * The rules of fax that need no database and no network, so they can be tested
 * on their own:  node --experimental-strip-types src/helpers/fax.test.ts
 *
 * Everything here answers a question about one fax - which thread is it in,
 * what state is it in now, may this document be sent, has it been sent
 * already, is money owed back or still owed - or about one fax line's month:
 * how many of its included pages are left, and what it used - or about a
 * company's history: which faxes are being asked for, and what may be said
 * about each of them.
 * Keep it free of imports from the rest of the service.
 */

export type FaxDirection = "outbound" | "inbound";

export const digitsOf = (value: unknown): string => String(value ?? "").replace(/\D/g, "");

/** `+12125550100`, or "" when there is nothing to format. */
export const toE164 = (value: unknown): string => {
    const digits = digitsOf(value);
    return digits ? `+${digits}` : "";
};

/**
 * One thread per pair of numbers, always OUR number first.
 *
 * The portal reads this id from the address bar and splits it on "_" to work
 * out who the other party is. Digits only: a "+" in a query string is decoded
 * as a space, and an id that changes shape on a page reload opens the wrong
 * thread.
 */
export const threadIdFor = (ourNumber: unknown, theirNumber: unknown): string =>
    `${digitsOf(ourNumber)}_${digitsOf(theirNumber)}`;

/* What the carrier calls each step, and the one word we keep for it. The portal
   prints the word as it is, and colours "delivered" / "received" green and
   "failed" red. */
const EVENT_STATUS: Record<string, string> = {
    "fax.queued": "queued",
    "fax.media.processed": "processing",
    "fax.media.processing.started": "processing",
    "fax.sending.started": "sending",
    "fax.receiving.started": "receiving",
    "fax.delivered": "delivered",
    "fax.received": "received",
    "fax.failed": "failed",
};

/** null for an event that says nothing about where the fax has got to. */
export const statusFromEvent = (eventType: unknown): string | null =>
    EVENT_STATUS[String(eventType ?? "").trim().toLowerCase()] ?? null;

const FINAL_STATUSES = ["delivered", "received", "failed"];
const FINAL = new Set(FINAL_STATUSES);
const ORDER: Record<string, number> = { queued: 1, processing: 2, sending: 3, receiving: 3 };

export const isFinalStatus = (status: unknown): boolean => FINAL.has(String(status ?? "").toLowerCase());

/**
 * Webhooks arrive out of order and more than once. A fax that has finished
 * stays finished - a late "sending" must not turn a delivered fax back into a
 * pending one, and a late "failed" must not un-deliver it (and refund it).
 */
export const shouldAdvance = (current: unknown, next: unknown): boolean => {
    const to = String(next ?? "").toLowerCase();
    if (!to) return false;
    const from = String(current ?? "").toLowerCase();
    if (!from) return true;
    if (isFinalStatus(from)) return false;
    if (isFinalStatus(to)) return true;
    return (ORDER[to] ?? 0) >= (ORDER[from] ?? 0);
};

export interface FaxCharge {
    direction?: string | null;
    usageChargeDeducted?: boolean | null;
    usageWebhookFulfilled?: boolean | null;
    usageCreditsDeducted?: number | null;
    usageWalletDeducted?: number | null;
    /* What the settlement by page count needs on top of the above. */
    pageCount?: number | null;
    carrierPageCount?: number | null;
    faxRate?: number | null;
    /* How many of pageCount came out of the line's monthly allowance and so
       were not charged for. Money was taken for the rest. */
    allowancePages?: number | null;
}

export interface BillingAction {
    action: "refund" | "charge" | "none";
    /* refund: what to give back, and to where. */
    credits_deducted?: number;
    wallet_deducted?: number;
    /* charge: what is still owed. */
    amount?: number;
    /* Present when the carrier's page count, not a failure, is the cause. */
    reason?: "fewer_pages" | "more_pages";
    billed_pages?: number;
    carrier_pages?: number;
}

const money = (value: unknown): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

/* Four decimal places is what the services agreed on for a settlement amount.
   (default-api rounds again as it applies one: credits to four places, the
   wallet to three.) The small nudges are for binary fractions:
   0.0291 * 10000 is 290.99999999999994. */
const round4 = (value: number): number => Math.round((value + Number.EPSILON) * 10000) / 10000;
const floor4 = (value: number): number => Math.floor(value * 10000 + 1e-6) / 10000;

/**
 * What default-api should do about the charge it took before sending.
 *
 * Only an outbound fax that was charged, has not already been settled, and has
 * just FAILED is refunded - and it is refunded exactly what was taken, from
 * where it was taken. The caller still has to claim the settlement atomically;
 * this only says what the claim is worth.
 */
export const refundFor = (fax: FaxCharge | null | undefined, newStatus: unknown): BillingAction => {
    if (String(newStatus ?? "").toLowerCase() !== "failed") return { action: "none" };
    if (!fax || fax.direction !== "outbound") return { action: "none" };
    if (!fax.usageChargeDeducted || fax.usageWebhookFulfilled) return { action: "none" };
    const credits = money(fax.usageCreditsDeducted);
    const wallet = money(fax.usageWalletDeducted);
    if (credits === 0 && wallet === 0) return { action: "none" };
    return { action: "refund", credits_deducted: credits, wallet_deducted: wallet };
};

export interface Settlement {
    billing: BillingAction;
    /* How many pages went in the end, and what was paid for them (money only:
       a page that came out of the allowance costs nothing). null when there is
       nothing to settle - the fax was neither charged nor counted against an
       allowance, is not ours to settle, or is not finished - so the record is
       left as it is. */
    settledPages: number | null;
    settledCost: number | null;
    /* Of settledPages, the ones money was taken for. */
    settledChargedPages: number | null;
    /* Pages to give back to the line's allowance, now, by whoever won the
       settlement. 0 when there are none. */
    allowanceReturn: number;
}

const NOTHING_TO_SETTLE: Settlement = {
    billing: { action: "none" }, settledPages: null, settledCost: null, settledChargedPages: null, allowanceReturn: 0,
};

/** The fax's allowance pages: a whole number, never more than the fax has pages. */
const allowancePagesOf = (fax: FaxCharge, billed: number | null): number => {
    const parsed = Number(fax.allowancePages);
    if (!Number.isInteger(parsed) || parsed <= 0) return 0;
    return Math.min(parsed, billed ?? 0);
};

/**
 * The last word on what a finished fax costs, in money and in allowance pages.
 *
 * The page count that was charged for came from the sender's browser. The
 * carrier's count, reported when the fax is delivered, is the one that is
 * true: fewer pages went than were paid for and the difference is owed back;
 * more went and the difference is still owed.
 *
 * A fax's pages are of two kinds: `allowancePages` came out of the line's
 * monthly allowance and cost nothing, and money was taken for the rest. A fax
 * can be all of one kind - one wholly inside the allowance was never charged,
 * and is settled all the same, so that its pages can be given back.
 *
 *   failed                      everything back: the money (refundFor,
 *                               unchanged) and every allowance page
 *   delivered, same or unknown  the charge and the allowance pages stand
 *   delivered, fewer            the missing pages come off the CHARGED pages
 *                               first: faxRate x that many back, never more
 *                               than was taken; to the wallet first, then to
 *                               credits - where a charge was split, credits
 *                               were spent first and the wallet paid for the
 *                               last pages. Only what is still missing after
 *                               that goes back to the allowance
 *   delivered, more             faxRate x (carrier - billed) still to take.
 *                               The extra pages are charged even if the line
 *                               has allowance left: nobody claimed it for them
 *
 * `billing` is about money and nothing else; default-api acts on it. The
 * allowance pages are given back by this service itself.
 *
 * Like refundFor this is only what the settlement is worth. It must be given
 * the record as it was BEFORE the settlement was claimed, and the caller must
 * have won that claim.
 */
export const settlementFor = (fax: FaxCharge | null | undefined, newStatus: unknown): Settlement => {
    const status = String(newStatus ?? "").toLowerCase();
    if (status !== "failed" && status !== "delivered") return NOTHING_TO_SETTLE;
    if (!fax || fax.direction !== "outbound") return NOTHING_TO_SETTLE;
    if (fax.usageWebhookFulfilled) return NOTHING_TO_SETTLE;

    const charged = Boolean(fax.usageChargeDeducted);
    const billed = carrierPages(fax.pageCount);
    const allowance = allowancePagesOf(fax, billed);
    if (!charged && allowance === 0) return NOTHING_TO_SETTLE;

    if (status === "failed") {
        return {
            billing: refundFor(fax, status), settledPages: 0, settledCost: 0, settledChargedPages: 0,
            allowanceReturn: allowance,
        };
    }

    /* No money was taken for a fax that was not charged, whatever else its
       record says. */
    const credits = charged ? money(fax.usageCreditsDeducted) : 0;
    const wallet = charged ? money(fax.usageWalletDeducted) : 0;
    const taken = round4(credits + wallet);
    const carrier = carrierPages(fax.carrierPageCount);
    const rate = money(fax.faxRate);
    /* The pages the allowance did not cover, and the ones of them that were
       paid for - all of them, or none when the fax was not charged. */
    const beyond = Math.max((billed ?? 0) - allowance, 0);
    const paid = charged ? beyond : 0;
    if (billed === null || carrier === null || carrier === billed) {
        return {
            billing: { action: "none" }, settledPages: billed ?? carrier ?? 0, settledCost: taken,
            settledChargedPages: billed === null ? carrier ?? 0 : paid, allowanceReturn: 0,
        };
    }

    if (carrier < billed) {
        const missing = billed - carrier;
        const offCharged = Math.min(missing, beyond);
        const allowanceReturn = Math.min(missing - offCharged, allowance);
        const stillPaid = charged ? beyond - offCharged : 0;
        /* When no charged page is left, everything that was taken is owed -
           not rate x pages, which can differ from it by a rounding. */
        const owed = beyond > 0 && offCharged === beyond ? taken : round4(rate * offCharged);
        /* A pot is never given back more than came out of it. When the pot is
           the limit it is rounded DOWN, so the limit holds to the last digit. */
        const toWallet = owed <= wallet ? owed : floor4(wallet);
        const rest = round4(owed - toWallet);
        const toCredits = rest <= credits ? rest : floor4(credits);
        if (toWallet === 0 && toCredits === 0) {
            return {
                billing: { action: "none" }, settledPages: carrier, settledCost: taken,
                settledChargedPages: stillPaid, allowanceReturn,
            };
        }
        return {
            billing: {
                action: "refund", credits_deducted: toCredits, wallet_deducted: toWallet,
                reason: "fewer_pages", billed_pages: billed, carrier_pages: carrier,
            },
            settledPages: carrier,
            settledCost: Math.max(round4(taken - toWallet - toCredits), 0),
            settledChargedPages: stillPaid,
            allowanceReturn,
        };
    }

    const extra = carrier - billed;
    const amount = round4(rate * extra);
    if (amount === 0) {
        return {
            billing: { action: "none" }, settledPages: carrier, settledCost: taken,
            settledChargedPages: paid, allowanceReturn: 0,
        };
    }
    return {
        billing: { action: "charge", amount, reason: "more_pages", billed_pages: billed, carrier_pages: carrier },
        settledPages: carrier,
        settledCost: round4(taken + amount),
        settledChargedPages: paid + extra,
        allowanceReturn: 0,
    };
};

export type MediaCheck =
    | { ok: true; fileName: string }
    | { ok: false; reason: string };

/**
 * May this document be handed to the carrier on this company's behalf?
 *
 * The portal uploads the PDF to our own media store and sends back its public
 * address. Without a check that address is just text: any URL would be fetched
 * by the carrier and faxed, including another company's document, whose address
 * differs only by a uuid. So it must be on our own API, under THIS company's
 * fax folder, and name a single file.
 */
export const checkMediaUrl = (mediaUrl: unknown, companyUuid: unknown, allowedOrigins: string[]): MediaCheck => {
    let url: URL;
    try {
        url = new URL(String(mediaUrl ?? "").trim());
    } catch {
        return { ok: false, reason: "The fax document address is not a valid URL." };
    }
    if (!["https:", "http:"].includes(url.protocol)) {
        return { ok: false, reason: "The fax document address is not a valid URL." };
    }
    const origins = allowedOrigins.map((origin) => origin.replace(/\/+$/, "").toLowerCase()).filter(Boolean);
    if (origins.length > 0 && !origins.includes(url.origin.toLowerCase())) {
        return { ok: false, reason: "The fax document must be uploaded through the portal." };
    }
    const company = String(companyUuid ?? "").trim().toLowerCase();
    const parts = url.pathname.split("/").filter(Boolean);
    /* /api/media/direct/<company>/fax/<file> */
    const sound =
        parts.length === 6 &&
        parts[0] === "api" && parts[1] === "media" && parts[2] === "direct" &&
        Boolean(company) && decodeSafe(parts[3]).toLowerCase() === company &&
        parts[4] === "fax";
    if (!sound) {
        return { ok: false, reason: "The fax document does not belong to this account." };
    }
    const fileName = decodeSafe(parts[5]);
    if (!fileName || fileName.includes("/") || fileName.includes("\\") || fileName.includes("..")) {
        return { ok: false, reason: "The fax document name is not valid." };
    }
    return { ok: true, fileName };
};

const decodeSafe = (value: string): string => {
    try {
        return decodeURIComponent(value);
    } catch {
        return "";
    }
};

/** The origins a fax document may come from: where the portal's uploads are served. */
export const publicApiOrigins = (env: Record<string, string | undefined>): string[] => {
    const found: string[] = [];
    for (const candidate of [env.PUBLIC_API_URL, env.WEBHOOK_URL]) {
        try {
            if (candidate) found.push(new URL(candidate).origin);
        } catch {
            /* a malformed setting is the same as no setting */
        }
    }
    return [...new Set(found)];
};

/** Pages as the carrier counted them, or null when it did not say. */
export const carrierPages = (value: unknown): number | null => {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

/**
 * How many pages a fax is, as far as anybody knows: the carrier's count when
 * it has given one, else the count on the record - what the sender asked for -
 * else null. Never 0: a fax of no pages is a fax nobody has counted yet.
 */
export const faxPages = (fax: { carrierPageCount?: unknown; pageCount?: unknown } | null | undefined): number | null =>
    carrierPages(fax?.carrierPageCount) ?? carrierPages(fax?.pageCount);

/* --- what the carrier said went wrong ---------------------------------------- */

export const MAX_FAILURE_DETAIL = 200;

/**
 * The carrier's own account of a failure - `internal_failure_reason` on its
 * event, something like `fs_fax_diconnected_after_permitted_retries` - as it
 * may be kept and shown. It is what the carrier asks for when a fax that
 * failed is taken up with it; `failureReason` beside it is the short word.
 *
 * It is text from outside, so it is kept plain: the printable characters of
 * ASCII and nothing else - no line break to split a log line or a CSV row
 * with, nothing a screen would draw as something it is not - and no more than
 * 200 of them. Anything that is not text, or has nothing left, is no detail.
 */
export const cleanFailureDetail = (value: unknown): string | null => {
    if (typeof value !== "string") return null;
    const plain = value.replace(/[^\x20-\x7E]/g, "").trim().slice(0, MAX_FAILURE_DETAIL).trim();
    return plain || null;
};

/* --- the document's own name ---------------------------------------------------- */

export const MAX_FILE_NAME = 120;
const PDF = ".pdf";
/* Characters that draw nothing or change how what follows is drawn: control
   characters (CR, LF, NUL, tab...), the line and paragraph separators, and the
   "format" ones - zero-width, right-to-left overrides - that can make a name
   read as another, and half of a character that takes two. Built from text:
   the service is compiled for a version of the language older than the one
   it runs on. */
const UNSEEN = new RegExp("[\\p{Cc}\\p{Cf}\\p{Cs}\\u2028\\u2029]", "gu");

/**
 * The name of the file somebody attached, as it may be kept and shown - or
 * null when what was sent is not a name.
 *
 * The composer sends it as `fileName`. Without it the only name a fax has is
 * the one in its address, which the media store made up (a random id), and
 * that is what the person saw in their history.
 *
 * IT IS A LABEL. It is whatever a browser said, so nothing may ever be found,
 * fetched or stored by it: the document is where `mediaUrl` says it is. So it
 * is made harmless to show and to keep, and nothing more is asked of it:
 *
 *   only the last part of a path   `a/b\c.pdf` is `c.pdf`. No `/` or `\`
 *                                  is ever in it
 *   nothing unseen                 control and format characters are dropped
 *   no leading dots                and no space either end
 *   it ends `.pdf`                 added when it does not
 *   at most 120 characters         the front of the name is kept, and `.pdf`
 *
 * It is not escaped for a web page: the portal draws it as text, and escaping
 * it here would show the escapes.
 */
export const cleanFileName = (value: unknown): string | null => {
    if (typeof value !== "string") return null;
    const parts = value.replace(UNSEEN, "").split(/[/\\]/).map((part) => part.trim()).filter(Boolean);
    const last = parts.length > 0 ? parts[parts.length - 1] : "";
    const named = /\.pdf$/i.test(last) ? last.slice(0, -PDF.length) : last;
    let stem = named.replace(/^[.\s]+/, "").trim().slice(0, MAX_FILE_NAME - PDF.length);
    /* A cut that fell between the two halves of one character leaves half a character. */
    if (/[\uD800-\uDBFF]$/.test(stem)) stem = stem.slice(0, -1);
    stem = stem.trim();
    /* Only dots is no name: `....`, and `.pdf` once its ending is taken off. */
    if (!stem || /^\.+$/.test(stem)) return null;
    return `${stem}${PDF}`;
};

/* --- the carrier's copy of what was sent ------------------------------------------ */

/**
 * Does this send ask the carrier to keep a preview of the fax? Only the
 * boolean `true` does. The composer no longer asks; a portal built before
 * that still sends `storePreview: true`, and is still given its preview.
 * "true" in quotes is not the boolean, and is not a yes.
 */
export const asksForPreview = (value: unknown): boolean => value === true;

/**
 * May a preview link on a carrier event be kept on this fax? For a fax we
 * sent, only if the send asked for a preview and the record says so: a link
 * nobody asked for is the document, held by the carrier, at an address that
 * works for whoever has it - not something to collect because it was offered.
 * (A fax whose record does not say - one a carrier event reached before the
 * send was recorded, or one sent before this was noted - did not ask, as far
 * as anybody can tell.) A received fax is as it was.
 */
export const keepsPreview = (direction: unknown, fax: { previewRequested?: unknown } | null | undefined): boolean =>
    direction === "inbound" || fax?.previewRequested === true;

/* --- when the whole charge went back ------------------------------------------------ */

/**
 * "The whole charge went back", as the database is to work it out at the
 * moment a fax is settled, from the fax's record as it stands then: the fax
 * FAILED, money had been taken for it, and there was some to give back. That
 * is exactly when refundFor answers with a refund.
 *
 * It is worked out there, in the update that claims the settlement, and not
 * written a moment later: a fax marked settled must never be left saying the
 * wrong thing about its money because a second write was lost.
 *
 * A failed fax that was never charged - wholly inside the line's allowance, or
 * not charged at all - had no charge to go back. Its allowance pages are given
 * back all the same; that is not a refund.
 */
export const refundedInFull = (newStatus: unknown): Record<string, unknown> | boolean => {
    if (String(newStatus ?? "").toLowerCase() !== "failed") return false;
    const taken = (field: string) => ({ $max: [{ $ifNull: [field, 0] }, 0] });
    return {
        $and: [
            { $eq: ["$direction", "outbound"] },
            { $eq: ["$usageChargeDeducted", true] },
            { $gt: [{ $add: [taken("$usageCreditsDeducted"), taken("$usageWalletDeducted")] }, 0] },
        ],
    };
};

/* --- the carrier's credentials --------------------------------------------- */

/* default-api knows which carrier account a company's faxes go out on and says
   so with every send. It used to say so in the body, as `telnyx_details` - and
   this service writes every request's body to a log file that is kept. A
   header is not written there. So the credentials now come in a header, and
   the body is still read for as long as a default-api that has not changed yet
   is sending them the old way. */
export const FAX_CARRIER_HEADER = "x-fax-carrier";
export const FAX_NOT_CONFIGURED = "Fax is not configured for this account.";

export type SendBody =
    | { ok: true; body: any }
    | { ok: false; reason: string };

/**
 * The body of a send as the repository should see it: with the carrier's
 * credentials the header carried, when it carried any.
 *
 * The header's value is the JSON text of
 * `{ "telnyx_api_key": "...", "telnyx_fax_connection_id": "..." }`.
 *
 *   no header            the body as it arrived, `telnyx_details` and all -
 *                        the old way, untouched
 *   a header that reads  a NEW body, the old one's fields plus the header's
 *                        credentials. The header wins over credentials in the
 *                        body. The request's own body is never written to: it
 *                        is what the request log shows, and whatever else
 *                        reads it must not find a key there that was kept out
 *   a header that is     refused, with the sentence a send with no credentials
 *   not that             gets, and nothing of the header in it. It is not
 *                        passed over in favour of the body: a default-api that
 *                        sends a header it cannot be read by has a fault, and
 *                        a fax quietly sent on other credentials would hide it
 *
 * Whether there are credentials at all is not decided here: the repository
 * refuses a send that has none, wherever they did not come from.
 */
export const sendBodyWithCarrier = (body: unknown, header: unknown): SendBody => {
    if (header === undefined) return { ok: true, body };
    if (typeof header !== "string") return { ok: false, reason: FAX_NOT_CONFIGURED };
    let said: any;
    try {
        said = JSON.parse(header);
    } catch {
        return { ok: false, reason: FAX_NOT_CONFIGURED };
    }
    const apiKey = said?.telnyx_api_key;
    const connectionId = said?.telnyx_fax_connection_id;
    if (typeof apiKey !== "string" || !apiKey.trim() || typeof connectionId !== "string" || !connectionId.trim()) {
        return { ok: false, reason: FAX_NOT_CONFIGURED };
    }
    const rest = body !== null && typeof body === "object" && !Array.isArray(body) ? body : {};
    return { ok: true, body: { ...rest, telnyx_details: { telnyx_api_key: apiKey, telnyx_fax_connection_id: connectionId } } };
};

/* --- sending the same fax twice ------------------------------------------- */

const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{16,64}$/;

/** The portal's one-per-composed-fax key: 16-64 of A-Z a-z 0-9 _ - */
export const isIdempotencyKey = (value: unknown): boolean =>
    typeof value === "string" && IDEMPOTENCY_KEY.test(value);

/* A send that has held its claim this long without a fax id to show for it
   died on the way; the carrier call itself gives up after 20 seconds. */
export const CLAIM_IN_FLIGHT_MS = 2 * 60 * 1000;
/* How long a key is remembered. The database drops claims at this age too, but
   only about once a minute and only once its index exists - so the age is
   checked here as well, and the answer does not depend on either. */
export const CLAIM_LIFETIME_MS = 24 * 60 * 60 * 1000;

export interface SendClaim {
    faxId?: string | null;
    claimedAt?: Date | string | number | null;
    from?: string | null;
    to?: string | null;
}

export type ClaimVerdict = "duplicate" | "in_flight" | "take_over" | "different_fax";

/**
 * A send arrives with a key somebody has already claimed. What now?
 *
 *   take_over      the claim is too old to count, or its owner never got as
 *                  far as a fax id: this request may have it
 *   duplicate      that fax went: answer with it, send nothing
 *   in_flight      that fax is being sent right now: refuse, send nothing
 *   different_fax  the key belongs to a fax between other numbers. The portal
 *                  never does this; without the check a key would be a way to
 *                  read back a fax sent from a colleague's line
 */
export const claimVerdict = (
    claim: SendClaim, request: { from: string; to: string }, now: Date | number,
): ClaimVerdict => {
    const claimedAt = new Date(claim.claimedAt ?? NaN).getTime();
    /* A claim with no readable time is as old as can be. */
    const age = Number.isFinite(claimedAt) ? Number(now) - claimedAt : Infinity;
    if (age >= CLAIM_LIFETIME_MS) return "take_over";
    if (!claim.faxId && age >= CLAIM_IN_FLIGHT_MS) return "take_over";
    if (claim.from !== request.from || claim.to !== request.to) return "different_fax";
    return claim.faxId ? "duplicate" : "in_flight";
};

/* --- reading a conversation ----------------------------------------------- */

/** The unread count as stored on a thread: a whole number, 0 when absent. */
export const unreadOf = (value: unknown): number => {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 0;
};

/**
 * Does this read of a conversation count as having seen it? The first page
 * does, unless the caller says it is only looking (`peek: true`) - the portal
 * does that when a filter hides part of the conversation.
 */
export const clearsUnread = (page: number, peek: unknown): boolean => page === 1 && peek !== true;

const DIRECTIONS = ["outbound", "inbound"];
const STATUS_CHOICES = ["delivered", "received", "failed", "pending"];

export type HistoryFilter =
    | { ok: true; where: Record<string, unknown> }
    | { ok: false; reason: string };

/**
 * The optional direction and status choices on a conversation, as the extra
 * conditions of the database query. "pending" is not a status of its own: it
 * is every status that is not final, including ones the carrier may add.
 */
export const historyFilter = (filters: { direction?: unknown; status?: unknown } | null | undefined): HistoryFilter => {
    const where: Record<string, unknown> = {};
    const direction = filters?.direction;
    if (direction !== undefined) {
        if (typeof direction !== "string" || !DIRECTIONS.includes(direction)) {
            return { ok: false, reason: "Direction must be outbound or inbound" };
        }
        where.direction = direction;
    }
    const status = filters?.status;
    if (status !== undefined) {
        if (typeof status !== "string" || !STATUS_CHOICES.includes(status)) {
            return { ok: false, reason: "Status must be delivered, received, failed or pending" };
        }
        where.status = status === "pending" ? { $nin: [...FINAL_STATUSES] } : status;
    }
    return { ok: true, where };
};

/* --- the page allowance ----------------------------------------------------- */

/* Each fax line includes a number of pages a month. This service keeps the
   count; default-api knows how many are included (it is a setting on the fax
   licence) and says so on every claim. Nothing here knows a figure of its own. */

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const LINE = /^\+?\d{5,20}$/;
const WHOLE = /^\d{1,15}$/;

export const MAX_FAX_PAGES = 1000;
/* A company may hold any number of lines; this only bounds one request. */
export const MAX_USAGE_LINES = 1000;

/** A calendar month in UTC, the way the allowance counts by it: `2026-10`. */
export const isAllowancePeriod = (value: unknown): boolean => typeof value === "string" && PERIOD.test(value);

/** The month a moment falls in, in UTC - not in the server's own time zone. */
export const periodOf = (now: Date | number): string => new Date(now).toISOString().slice(0, 7);

/** The first moment of a period and the first moment of the next. */
export const periodBounds = (period: string): { start: Date; end: Date } => {
    const year = Number(period.slice(0, 4));
    const month = Number(period.slice(5, 7));
    return { start: new Date(Date.UTC(year, month - 1, 1)), end: new Date(Date.UTC(year, month, 1)) };
};

/**
 * A fax line as these calls name it - its number - as digits, or "" when it is
 * not one. default-api keeps numbers with and without the "+", so both are
 * taken, and so is a bare number.
 */
export const lineDigits = (value: unknown): string => {
    let text = "";
    if (typeof value === "string") text = value.trim();
    if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) text = String(value);
    return LINE.test(text) ? text.replace("+", "") : "";
};

/* A figure may arrive as 7 or as "7": default-api reads some of them out of
   JSON somebody typed. Anything else - 7.5, "7 pages", true, [7] - is not one. */
const wholeNumber = (value: unknown): number | null => {
    if (typeof value === "number") return Number.isSafeInteger(value) ? value : null;
    if (typeof value === "string" && WHOLE.test(value)) return Number(value);
    return null;
};

/**
 * The id of one line's count for one month: `<company>:<line digits>:<period>`.
 * The last two parts have a fixed form with no ":" in them, so two different
 * triples can never make the same id - and a company can only ever name its
 * own counts, because its id is the front of every one.
 */
export const allowanceKey = (companyId: string, line: string, period: string): string => `${companyId}:${line}:${period}`;

export const ALLOWANCE_MESSAGES = {
    line: "Line must be a fax number",
    pages: "Pages must be a whole number from 1 to 1000",
    included: "Included pages must be a whole number, 0 or more",
    period: "Period must be a month, as YYYY-MM",
    lines: "Lines must be a list of up to 1000 fax numbers",
    sendPages: "Allowance pages must be a whole number from 0 to the page count",
    sendPeriod: "Allowance period must be a month, as YYYY-MM",
};

export type AllowanceRequest =
    | { ok: true; line: string; pages: number; included: number; period: string }
    | { ok: false; reason: string };

/**
 * A claim on a line's allowance, or a give-back, as default-api sends it.
 * `included` is only part of a claim. A claim with no period is for the
 * current month; a give-back has to say which month it is giving back to -
 * the month the claim answered with - or a fax sent in the last second of
 * September would be given back to October.
 */
export const checkAllowanceRequest = (
    body: { line?: unknown; pages?: unknown; included?: unknown; period?: unknown } | null | undefined,
    kind: "claim" | "release", now: Date | number,
): AllowanceRequest => {
    const line = lineDigits(body?.line);
    if (!line) return { ok: false, reason: ALLOWANCE_MESSAGES.line };
    const pages = wholeNumber(body?.pages);
    if (pages === null || pages < 1 || pages > MAX_FAX_PAGES) return { ok: false, reason: ALLOWANCE_MESSAGES.pages };
    let included = 0;
    if (kind === "claim" && body?.included !== undefined && body?.included !== null) {
        const parsed = wholeNumber(body.included);
        if (parsed === null || parsed < 0) return { ok: false, reason: ALLOWANCE_MESSAGES.included };
        included = parsed;
    }
    const period = body?.period;
    if (period === undefined || period === null) {
        if (kind === "release") return { ok: false, reason: ALLOWANCE_MESSAGES.period };
        return { ok: true, line, pages, included, period: periodOf(now) };
    }
    if (typeof period !== "string" || !PERIOD.test(period)) return { ok: false, reason: ALLOWANCE_MESSAGES.period };
    return { ok: true, line, pages, included, period };
};

export interface AllowanceSplit {
    /* Of the pages asked for: how many the allowance covers, and how many are
       left to be paid for. free + charged = pages. */
    free: number;
    charged: number;
    /* The line's free pages taken this period, after this claim. */
    used: number;
    remaining: number;
}

/**
 * How a claim for `pages` falls on a line that has already used `usedBefore`
 * of its `included` pages: free while there is room, charged after.
 *
 * This says what a claim is worth; it does not make it safe. The count is
 * moved in the database by one update that applies the same rule to the value
 * it finds there (FaxRepository.claimAllowance), so two claims at once cannot
 * both read "one page left" and both take it.
 *
 * A line that is already over - its allowance was lowered during the month -
 * gets nothing free, and its count is left where it is.
 */
export const allowanceSplit = (pages: number, included: number, usedBefore: number): AllowanceSplit => {
    const before = Math.max(usedBefore, 0);
    const free = Math.min(pages, Math.max(included - before, 0));
    const used = before + free;
    return { free, charged: pages - free, used, remaining: Math.max(included - used, 0) };
};

export type SendAllowance =
    | { ok: true; pages: number; period: string | null }
    | { ok: false; reason: string };

/**
 * What a send says about the allowance: how many of its pages default-api
 * claimed from it, and for which month. Kept on the fax so that the pages can
 * be given back to that month when the fax is settled.
 *
 * No pages and no period is a fax the allowance has nothing to do with. Pages
 * with no period are counted in the current month, like a claim with none.
 */
export const sendAllowance = (
    body: { allowance_pages?: unknown; allowance_period?: unknown; pageCount?: unknown } | null | undefined,
    now: Date | number,
): SendAllowance => {
    let pages = 0;
    if (body?.allowance_pages !== undefined && body?.allowance_pages !== null) {
        const parsed = wholeNumber(body.allowance_pages);
        const pageCount = Number(body?.pageCount) || 0;
        if (parsed === null || parsed < 0 || parsed > pageCount) return { ok: false, reason: ALLOWANCE_MESSAGES.sendPages };
        pages = parsed;
    }
    const period = body?.allowance_period;
    if (period === undefined || period === null) {
        return { ok: true, pages, period: pages > 0 ? periodOf(now) : null };
    }
    if (typeof period !== "string" || !PERIOD.test(period)) return { ok: false, reason: ALLOWANCE_MESSAGES.sendPeriod };
    return { ok: true, pages, period };
};

/* --- what a line used in a month -------------------------------------------- */

export type UsageRequest =
    | { ok: true; period: string; lines: Array<{ asked: unknown; digits: string }> }
    | { ok: false; reason: string };

export const checkUsageRequest = (
    body: { lines?: unknown; period?: unknown } | null | undefined, now: Date | number,
): UsageRequest => {
    const asked = body?.lines;
    if (!Array.isArray(asked) || asked.length > MAX_USAGE_LINES) return { ok: false, reason: ALLOWANCE_MESSAGES.lines };
    const lines: Array<{ asked: unknown; digits: string }> = [];
    for (const one of asked) {
        const digits = lineDigits(one);
        if (!digits) return { ok: false, reason: ALLOWANCE_MESSAGES.lines };
        lines.push({ asked: one, digits });
    }
    const period = body?.period;
    if (period === undefined || period === null) return { ok: true, period: periodOf(now), lines };
    if (typeof period !== "string" || !PERIOD.test(period)) return { ok: false, reason: ALLOWANCE_MESSAGES.period };
    return { ok: true, period, lines };
};

const DAY_MS = 24 * 60 * 60 * 1000;

/* What one fax counts for, as the database works it out from the fax's own
   record. A line's usage is these three added up over its month, and a row of
   the company's history is these three for one fax: the same expressions, so
   that the history of a line and its usage cannot tell two stories.

     pages          what it settled at when it has been settled, else what was
                    asked for
     charged pages  the pages money was taken for: what the settlement left
                    standing; before that, the pages beyond the fax's allowance
                    pages if it was charged at all. (A fax settled before
                    allowances existed was charged for every page.)
     cost           what it settled at; before that, what was taken */
const SETTLED = { $ne: [{ $ifNull: ["$settledPages", null] }, null] };
const WAS_CHARGED = { $eq: ["$usageChargeDeducted", true] };
const USAGE_PAGES = { $ifNull: ["$settledPages", { $ifNull: ["$pageCount", 0] }] };
const USAGE_CHARGED_PAGES = {
    $cond: [
        SETTLED,
        { $ifNull: ["$settledChargedPages", "$settledPages"] },
        {
            $cond: [
                WAS_CHARGED,
                { $max: [{ $subtract: [{ $ifNull: ["$pageCount", 0] }, { $ifNull: ["$allowancePages", 0] }] }, 0] },
                0,
            ],
        },
    ],
};
const USAGE_COST = {
    $ifNull: [
        "$settledCost",
        {
            $cond: [
                WAS_CHARGED,
                { $add: [{ $ifNull: ["$usageCreditsDeducted", 0] }, { $ifNull: ["$usageWalletDeducted", 0] }] },
                0,
            ],
        },
    ],
};

/**
 * One question to the database for every line asked about: the faxes sent
 * from each line in the period, added up, and with them each line's allowance
 * count for the period.
 *
 * It answers with two kinds of row, told apart by their `_id`:
 *   { _id: "+12125550100", faxes, pages, charged_pages, cost }   from the faxes
 *   { _id: "<company>:12125550100:2026-10", used }               the counts
 *
 * Which month a fax belongs to: the month its allowance was claimed in, when
 * the send said (`allowancePeriod`); otherwise the month it was created. The
 * two only differ for a fax sent as a month turns - and then the first is the
 * month `used` counted it in. The day either side is there so that an index on
 * the creation time can still narrow the search.
 *
 * What is added up, per outbound fax that did not fail, is what that fax
 * counts for: USAGE_PAGES, USAGE_CHARGED_PAGES and USAGE_COST, above.
 */
export const usagePipeline = (
    companyId: string, lines: string[], period: string, countsCollection: string,
): Array<Record<string, unknown>> => {
    const { start, end } = periodBounds(period);
    return [
        {
            $match: {
                companyId,
                direction: "outbound",
                localNumber: { $in: lines.map((line) => `+${line}`) },
                status: { $ne: "failed" },
                createdAt: { $gte: new Date(start.getTime() - DAY_MS), $lt: new Date(end.getTime() + DAY_MS) },
                $or: [
                    { allowancePeriod: period },
                    { allowancePeriod: null, createdAt: { $gte: start, $lt: end } },
                ],
            },
        },
        {
            $group: {
                _id: "$localNumber",
                faxes: { $sum: 1 },
                pages: { $sum: USAGE_PAGES },
                charged_pages: { $sum: USAGE_CHARGED_PAGES },
                cost: { $sum: USAGE_COST },
            },
        },
        {
            $unionWith: {
                coll: countsCollection,
                pipeline: [
                    { $match: { _id: { $in: lines.map((line) => allowanceKey(companyId, line, period)) } } },
                    { $project: { used: 1 } },
                ],
            },
        },
    ];
};

export interface LineUsage {
    line: unknown;
    used: number;
    faxes: number;
    pages: number;
    charged_pages: number;
    cost: number;
}

const count = (value: unknown): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
};

/**
 * The rows usagePipeline came back with, as one answer per line asked about -
 * in the order asked, each named as it was asked, and with zeros for a line
 * that sent nothing. Money is rounded to the four places a settlement uses:
 * the database added up binary fractions.
 */
export const usageAnswer = (
    companyId: string, period: string, lines: Array<{ asked: unknown; digits: string }>, rows: Array<Record<string, any>>,
): LineUsage[] => {
    const found = new Map<string, Record<string, any>>();
    for (const row of rows) found.set(String(row?._id), row);
    return lines.map(({ asked, digits }) => {
        const faxes = found.get(`+${digits}`);
        const counted = found.get(allowanceKey(companyId, digits, period));
        return {
            line: asked,
            used: count(counted?.used),
            faxes: count(faxes?.faxes),
            pages: count(faxes?.pages),
            charged_pages: count(faxes?.charged_pages),
            cost: round4(money(faxes?.cost)),
        };
    });
};

/* --- a company's fax history -------------------------------------------------- */

/* One row per fax, sent or received: when, on which line, who with, how it
   ended and what it cost. Nothing of the document - not its name, not where it
   is kept. Which lines a person may ask about is default-api's to decide; this
   service answers for the caller's company and for nothing wider. */

/* How many rows an answer carries when the caller does not say, and the most
   it may ask for. They bound one request; they are not figures of the
   business. */
export const DEFAULT_LEDGER_LIMIT = 50;
export const MAX_LEDGER_LIMIT = 200;

export const LEDGER_MESSAGES = {
    from: "From must be a date, as YYYY-MM-DD",
    to: "To must be a date, as YYYY-MM-DD",
    order: "From must not be after to",
    page: "Page must be a whole number, 1 or more",
    limit: "Limit must be a whole number from 1 to 200",
};

const LEDGER_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The first moment, in UTC, of a day named as `2026-10-02` - or null when that is not a day. */
const dayStart = (value: unknown): Date | null => {
    if (typeof value !== "string" || !LEDGER_DAY.test(value)) return null;
    const start = new Date(`${value}T00:00:00.000Z`);
    /* The 30th of February is read as the 2nd of March, or not read at all.
       A day that does not come back as itself is not one. */
    if (!Number.isFinite(start.getTime()) || start.toISOString().slice(0, 10) !== value) return null;
    return start;
};

export const isLedgerDate = (value: unknown): boolean => dayStart(value) !== null;

export type LedgerRequest =
    | {
        ok: true;
        /* The two days used, as they are said back to the caller, and the
           moments the search runs between: from `start`, up to but not
           including `end` - the first moment of the day after `to`. */
        from: string; to: string; start: Date; end: Date;
        /* null: every fax of the company. A list - an empty one too - is the
           faxes of those lines and of no others. */
        lines: string[] | null;
        /* The direction and status conditions, as historyFilter makes them. */
        where: Record<string, unknown>;
        page: number; limit: number;
    }
    | { ok: false; reason: string };

/**
 * What a question about the history asks for, or the one sentence that says
 * what is wrong with it.
 *
 * `from` and `to` are days in UTC and both are included: the 1st to the 3rd is
 * three whole days. Without them the answer is for the current month, like a
 * usage question with no period. A fax belongs to the day it was created.
 *
 * `lines` left out asks for every fax of the company. That is the wide answer,
 * so it has to be asked for by leaving the field out: a `lines` that is
 * present and is not a list - null included - is refused, never read as "all
 * of them".
 */
export const checkLedgerRequest = (
    body: {
        from?: unknown; to?: unknown; lines?: unknown; direction?: unknown; status?: unknown; page?: unknown; limit?: unknown;
    } | null | undefined,
    now: Date | number,
): LedgerRequest => {
    const month = periodBounds(periodOf(now));
    let start = month.start;
    if (body?.from !== undefined && body?.from !== null) {
        const day = dayStart(body.from);
        if (day === null) return { ok: false, reason: LEDGER_MESSAGES.from };
        start = day;
    }
    let end = month.end;
    if (body?.to !== undefined && body?.to !== null) {
        const day = dayStart(body.to);
        if (day === null) return { ok: false, reason: LEDGER_MESSAGES.to };
        end = new Date(day.getTime() + DAY_MS);
    }
    if (start.getTime() >= end.getTime()) return { ok: false, reason: LEDGER_MESSAGES.order };

    let lines: string[] | null = null;
    if (body?.lines !== undefined) {
        const asked = body.lines;
        if (!Array.isArray(asked) || asked.length > MAX_USAGE_LINES) return { ok: false, reason: ALLOWANCE_MESSAGES.lines };
        const found: string[] = [];
        for (const one of asked) {
            const digits = lineDigits(one);
            if (!digits) return { ok: false, reason: ALLOWANCE_MESSAGES.lines };
            if (!found.includes(digits)) found.push(digits);
        }
        lines = found;
    }

    const filter = historyFilter({ direction: body?.direction, status: body?.status });
    if (filter.ok === false) return { ok: false, reason: filter.reason };

    let page = 1;
    if (body?.page !== undefined && body?.page !== null) {
        const parsed = wholeNumber(body.page);
        if (parsed === null || parsed < 1) return { ok: false, reason: LEDGER_MESSAGES.page };
        page = parsed;
    }
    /* More than the ceiling is refused, not quietly cut down: a caller who
       asked for 500 rows and was given 200 would take them for all there are. */
    let limit = DEFAULT_LEDGER_LIMIT;
    if (body?.limit !== undefined && body?.limit !== null) {
        const parsed = wholeNumber(body.limit);
        if (parsed === null || parsed < 1 || parsed > MAX_LEDGER_LIMIT) return { ok: false, reason: LEDGER_MESSAGES.limit };
        limit = parsed;
    }

    return {
        ok: true,
        from: start.toISOString().slice(0, 10),
        to: new Date(end.getTime() - DAY_MS).toISOString().slice(0, 10),
        start, end, lines, where: filter.where, page, limit,
    };
};

/* Everything a row is made from, by name. A field that is not named here does
   not leave the database, so a row cannot carry one by accident - whatever is
   added to a fax's record later. There is no file name here, no address of
   the document or its preview, no event id, and nobody's id. */
const LEDGER_FIELDS = {
    faxId: 1, createdAt: 1, finishedAt: 1, direction: 1, status: 1, failureReason: 1, failureDetail: 1,
    localNumber: 1, remoteNumber: 1, from: 1, to: 1,
    pageCount: 1, carrierPageCount: 1, settledPages: 1, allowancePages: 1, allowanceReturned: 1,
    faxRate: 1, usageRefunded: 1,
    /* What usage counts this fax for: worked out by the same expressions. */
    usagePages: USAGE_PAGES, usageChargedPages: USAGE_CHARGED_PAGES, usageCost: USAGE_COST,
};

/**
 * One question to the database for a page of the history and the size of the
 * whole of it: the company's faxes created in the range - of the lines named,
 * when lines are named - cut down to the fields a row is made from, then both
 * counted and put in order, newest first.
 *
 * Faxes created in the same millisecond are ordered by their `_id` as well, so
 * that turning a page never shows one twice or leaves one out.
 *
 * A line is matched as usage matches it: on its digits, with the "+" the
 * record keeps it with.
 */
export const ledgerPipeline = (
    companyId: string,
    asked: { start: Date; end: Date; lines: string[] | null; where: Record<string, unknown>; page: number; limit: number },
): Array<Record<string, unknown>> => [
    {
        $match: {
            ...asked.where,
            ...(asked.lines === null ? {} : { localNumber: { $in: asked.lines.map((line) => `+${line}`) } }),
            createdAt: { $gte: asked.start, $lt: asked.end },
            /* Last, so that nothing above could ever stand in its place. */
            companyId,
        },
    },
    { $project: LEDGER_FIELDS },
    {
        $facet: {
            rows: [
                { $sort: { createdAt: -1, _id: -1 } },
                { $skip: (asked.page - 1) * asked.limit },
                { $limit: asked.limit },
                { $project: { _id: 0 } },
            ],
            total: [{ $count: "count" }],
        },
    },
];

export interface LedgerRow {
    fax_id: string;
    created_at: string | null;
    finished_at: string | null;
    did_number: string;
    direction: FaxDirection;
    remote_number: string | null;
    status: string;
    failure_reason: string | null;
    failure_detail: string | null;
    pages: number;
    settled_pages: number | null;
    allowance_pages: number;
    charged_pages: number;
    rate: number | null;
    cost: number;
    refunded: boolean;
}

const isoOf = (value: unknown): string | null => {
    if (value === null || value === undefined) return null;
    const at = new Date(value as any);
    return Number.isFinite(at.getTime()) ? at.toISOString() : null;
};

/**
 * One fax as ledgerPipeline hands it over, as the row the caller is given.
 * Every field of the row is written out here: nothing is copied across
 * wholesale, so what the database sent and what the caller receives are two
 * lists, and a field has to be on both to get out.
 *
 *   pages            how many pages the fax is. For a fax usage counts, what
 *                    usage counts it for: what it settled at - the carrier's
 *                    count when the carrier gave one - and until then the
 *                    count asked for. A received fax's count is the carrier's.
 *                    A fax that FAILED settles at no pages and is in nobody's
 *                    usage; it shows the carrier's count when there is one,
 *                    else what was asked for - how big the fax was that did
 *                    not go. 0 when nobody has counted
 *   settled_pages    what it settled at; null until it has been settled
 *   allowance_pages  pages still standing against the line's allowance for
 *                    this fax: claimed, less given back. A received fax has
 *                    none
 *   charged_pages    the pages money was taken for, as usage counts them
 *   rate             per page, as recorded when it was sent; null when no
 *                    rate was recorded - a send that names none is kept as 0
 *   cost             what was paid for it in the end, as usage counts it:
 *                    what it settled at; nothing when the whole charge went
 *                    back; before it is settled, what is being held for it
 *   refunded         the whole charge went back, because the fax failed. A
 *                    failed fax nothing was charged for had none to go back
 *
 * Money is a number of dollars, to the four places a settlement uses, and no
 * figure here is ever below zero.
 */
export const ledgerRow = (fax: Record<string, any> | null | undefined): LedgerRow => {
    const inbound = fax?.direction === "inbound";
    const refunded = fax?.usageRefunded === true;
    const settled = fax?.settledPages !== null && fax?.settledPages !== undefined;
    return {
        fax_id: String(fax?.faxId ?? ""),
        created_at: isoOf(fax?.createdAt),
        finished_at: isoOf(fax?.finishedAt),
        /* A record always says which number is ours. One written by hand may
           not, and then the direction says which end we are. */
        did_number: toE164(fax?.localNumber || (inbound ? fax?.to : fax?.from)),
        direction: inbound ? "inbound" : "outbound",
        remote_number: toE164(fax?.remoteNumber || (inbound ? fax?.from : fax?.to)) || null,
        status: String(fax?.status ?? ""),
        failure_reason: fax?.failureReason ? String(fax.failureReason) : null,
        /* The carrier's own words for it; cleaned again on the way out, whatever the record holds. */
        failure_detail: cleanFailureDetail(fax?.failureDetail),
        pages: fax?.status === "failed" ? faxPages(fax) ?? 0 : count(fax?.usagePages),
        settled_pages: settled ? count(fax?.settledPages) : null,
        allowance_pages: inbound ? 0 : Math.max(count(fax?.allowancePages) - count(fax?.allowanceReturned), 0),
        charged_pages: count(fax?.usageChargedPages),
        rate: money(fax?.faxRate) || null,
        cost: refunded ? 0 : round4(money(fax?.usageCost)),
        refunded,
    };
};

export interface LedgerAnswer {
    from: string;
    to: string;
    total: number;
    page: number;
    limit: number;
    rows: LedgerRow[];
}

/**
 * The answer to a question about the history: the two days used, how many
 * faxes the whole filtered range holds, and this page of them. Given nothing -
 * the question that names no line is never put to the database - it is the
 * empty answer.
 */
export const ledgerAnswer = (
    asked: { from: string; to: string; page: number; limit: number },
    found: { rows?: Array<Record<string, any>>; total?: Array<{ count?: unknown }> } | null | undefined,
): LedgerAnswer => ({
    from: asked.from,
    to: asked.to,
    total: count(found?.total?.[0]?.count),
    page: asked.page,
    limit: asked.limit,
    rows: (Array.isArray(found?.rows) ? found.rows : []).map((fax) => ledgerRow(fax)),
});
