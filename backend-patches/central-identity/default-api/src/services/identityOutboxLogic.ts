import { createHmac } from "crypto";

export interface IdentityOutboxConsumer {
    key: string;
    url: string;
    secret: string;
}

const KEY_PATTERN = /^[a-z][a-z0-9_-]{1,63}$/;

export const parseIdentityOutboxConsumers = (raw: string | undefined): IdentityOutboxConsumer[] => {
    if (!raw?.trim()) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error("IDENTITY_OUTBOX_CONSUMERS_JSON must be a JSON array");
    const seen = new Set<string>();
    return parsed.map((candidate, index) => {
        const key = String(candidate?.key || "").trim();
        const url = String(candidate?.url || "").trim();
        const secret = String(candidate?.secret || "");
        if (!KEY_PATTERN.test(key)) throw new Error(`identity consumer ${index} has an invalid key`);
        if (seen.has(key)) throw new Error(`identity consumer key is duplicated: ${key}`);
        seen.add(key);
        const protocol = new URL(url).protocol;
        if (protocol !== "https:" && protocol !== "http:") {
            throw new Error(`identity consumer ${key} must use http or https`);
        }
        if (secret.length < 16) throw new Error(`identity consumer ${key} secret must be at least 16 characters`);
        return { key, url, secret };
    });
};

export const retryDelaySeconds = (attempt: number, capSeconds = 3600): number => {
    const exponent = Math.max(0, Math.min(16, Math.floor(attempt) - 1));
    return Math.min(capSeconds, 5 * 2 ** exponent);
};

export const signIdentityEvent = (body: string, secret: string): string =>
    `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

export const safeDeliveryError = (error: any): string => {
    const status = Number(error?.response?.status || 0);
    const message = String(error?.message || error || "delivery failed").replace(/\s+/g, " ").trim();
    return `${status ? `HTTP ${status}: ` : ""}${message}`.slice(0, 2000);
};
