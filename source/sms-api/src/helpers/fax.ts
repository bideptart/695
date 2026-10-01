/**
 * The rules of fax that need no database and no network, so they can be tested
 * on their own:  node --experimental-strip-types src/helpers/fax.test.ts
 *
 * Everything here answers a question about one fax - which thread is it in,
 * what state is it in now, may this document be sent, is money owed back.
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

const FINAL = new Set(["delivered", "received", "failed"]);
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
}

export interface BillingAction {
    action: "refund" | "none";
    credits_deducted?: number;
    wallet_deducted?: number;
}

const money = (value: unknown): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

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
