/**
 * The rules of fax that need no database and no network, so they can be tested
 * on their own:  node --experimental-strip-types src/helpers/fax.test.ts
 *
 * Everything here answers a question about one fax - which thread is it in,
 * what state is it in now, may this document be sent, has it been sent
 * already, is money owed back or still owed.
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
    /* What the customer ended up paying for. null when there is nothing to
       settle - the fax was not charged, is not ours to charge, or is not
       finished - so the record is left as it is. */
    settledPages: number | null;
    settledCost: number | null;
}

const NOTHING_TO_SETTLE: Settlement = { billing: { action: "none" }, settledPages: null, settledCost: null };

/**
 * The last word on what a finished fax costs.
 *
 * The page count that was charged for came from the sender's browser. The
 * carrier's count, reported when the fax is delivered, is the one that is
 * true: fewer pages went than were paid for and the difference is owed back;
 * more went and the difference is still owed.
 *
 *   failed                      everything back (refundFor, unchanged)
 *   delivered, same or unknown  the charge stands
 *   delivered, fewer            faxRate x (billed - carrier) back, never more
 *                               than was taken; to the wallet first, then to
 *                               credits - where a charge was split, credits
 *                               were spent first and the wallet paid for the
 *                               last pages
 *   delivered, more             faxRate x (carrier - billed) still to take
 *
 * Like refundFor this is only what the settlement is worth. It must be given
 * the record as it was BEFORE the settlement was claimed, and the caller must
 * have won that claim.
 */
export const settlementFor = (fax: FaxCharge | null | undefined, newStatus: unknown): Settlement => {
    const status = String(newStatus ?? "").toLowerCase();
    if (status !== "failed" && status !== "delivered") return NOTHING_TO_SETTLE;
    if (!fax || fax.direction !== "outbound") return NOTHING_TO_SETTLE;
    if (!fax.usageChargeDeducted || fax.usageWebhookFulfilled) return NOTHING_TO_SETTLE;

    if (status === "failed") {
        return { billing: refundFor(fax, status), settledPages: 0, settledCost: 0 };
    }

    const credits = money(fax.usageCreditsDeducted);
    const wallet = money(fax.usageWalletDeducted);
    const taken = round4(credits + wallet);
    const billed = carrierPages(fax.pageCount);
    const carrier = carrierPages(fax.carrierPageCount);
    const rate = money(fax.faxRate);
    if (billed === null || carrier === null || carrier === billed) {
        return { billing: { action: "none" }, settledPages: billed ?? carrier ?? 0, settledCost: taken };
    }

    if (carrier < billed) {
        const owed = round4(rate * (billed - carrier));
        /* A pot is never given back more than came out of it. When the pot is
           the limit it is rounded DOWN, so the limit holds to the last digit. */
        const toWallet = owed <= wallet ? owed : floor4(wallet);
        const rest = round4(owed - toWallet);
        const toCredits = rest <= credits ? rest : floor4(credits);
        if (toWallet === 0 && toCredits === 0) {
            return { billing: { action: "none" }, settledPages: carrier, settledCost: taken };
        }
        return {
            billing: {
                action: "refund", credits_deducted: toCredits, wallet_deducted: toWallet,
                reason: "fewer_pages", billed_pages: billed, carrier_pages: carrier,
            },
            settledPages: carrier,
            settledCost: Math.max(round4(taken - toWallet - toCredits), 0),
        };
    }

    const amount = round4(rate * (carrier - billed));
    if (amount === 0) {
        return { billing: { action: "none" }, settledPages: carrier, settledCost: taken };
    }
    return {
        billing: { action: "charge", amount, reason: "more_pages", billed_pages: billed, carrier_pages: carrier },
        settledPages: carrier,
        settledCost: round4(taken + amount),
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
