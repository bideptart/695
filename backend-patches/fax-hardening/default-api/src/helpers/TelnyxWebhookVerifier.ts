/* Proves a fax webhook actually came from Telnyx.
 *
 * `POST /api/fax/webhook/inbound` and `/webhook/failover` are mounted with no
 * `auth` middleware - they have to be, Telnyx has no session - and until this
 * existed they checked nothing at all. Anything that could reach the URL could
 * write a fax event: forge an inbound fax into a tenant's inbox with an
 * attacker-chosen media URL, flip a delivered fax to failed (which refunds it),
 * or flip a failed one to delivered, which is the one that matters most because
 * fax is used precisely where proof of delivery is the point.
 *
 * The money webhook next door already does this properly -
 * `stripe.webhooks.constructEvent` in PaymentController, with the secret held
 * per organisation. This is the same idea with Telnyx's scheme.
 *
 * Telnyx signs with Ed25519. The signed message is `timestamp|rawBody`, the
 * signature arrives base64 in `telnyx-signature-ed25519`, the timestamp in
 * `telnyx-timestamp`, and the public key belongs to the Telnyx account.
 *
 * TWO THINGS THIS NEEDS FROM THE APP, both in the README:
 *
 *   1. The RAW request body. `express.json()` gives a parsed object, and
 *      re-serialising it does not reproduce the bytes Telnyx signed (key order,
 *      whitespace and unicode escaping all differ), so the signature would
 *      never match. The body parser has to keep the buffer.
 *
 *   2. The account's public key, in the same `telnyx_details` blob that already
 *      holds `telnyx_api_key` and `telnyx_fax_connection_id`.
 */

import crypto from "crypto";

/* Telnyx's default is five minutes. Anything older is a replay: the signature
   stays valid for ever, so the timestamp is the only thing that expires. */
export const DEFAULT_TOLERANCE_SECONDS = 300;

export type VerificationFailure =
    | "missing_public_key"
    | "missing_signature"
    | "missing_timestamp"
    | "missing_raw_body"
    | "malformed_timestamp"
    | "stale_timestamp"
    | "malformed_public_key"
    | "bad_signature";

export interface VerificationResult {
    valid: boolean;
    reason?: VerificationFailure;
}

/* An Ed25519 public key is 32 raw bytes; `crypto.createPublicKey` wants DER.
   This is the fixed SPKI prefix that says "Ed25519 public key, 32 bytes
   follow" - the only part of the encoding that varies is the key itself. */
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

const toKeyObject = (publicKey: string): crypto.KeyObject | null => {
    const trimmed = String(publicKey || "").trim();
    if (!trimmed) return null;

    try {
        /* Accept a PEM as-is - some accounts hand the key over that way - and
           otherwise treat it as the base64 raw key Telnyx shows in the portal. */
        if (trimmed.includes("BEGIN PUBLIC KEY")) {
            return crypto.createPublicKey(trimmed);
        }

        const raw = Buffer.from(trimmed, "base64");
        if (raw.length !== 32) return null;

        return crypto.createPublicKey({
            key: Buffer.concat([ED25519_SPKI_PREFIX, raw]),
            format: "der",
            type: "spki",
        });
    } catch {
        return null;
    }
};

/* Never throws. A webhook that cannot be checked is a webhook that failed the
   check, and saying which failure it was is what makes the observe-mode logs
   worth reading during rollout. */
export const verifyTelnyxSignature = ({
    publicKey,
    signature,
    timestamp,
    rawBody,
    toleranceSeconds = DEFAULT_TOLERANCE_SECONDS,
    now = Date.now(),
}: {
    publicKey: string | null | undefined;
    signature: string | null | undefined;
    timestamp: string | null | undefined;
    rawBody: Buffer | string | null | undefined;
    toleranceSeconds?: number;
    now?: number;
}): VerificationResult => {
    if (!publicKey) return { valid: false, reason: "missing_public_key" };
    if (!signature) return { valid: false, reason: "missing_signature" };
    if (!timestamp) return { valid: false, reason: "missing_timestamp" };
    if (rawBody === null || rawBody === undefined || rawBody.length === 0) {
        return { valid: false, reason: "missing_raw_body" };
    }

    const sentAt = Number(String(timestamp).trim());
    if (!Number.isFinite(sentAt) || sentAt <= 0) {
        return { valid: false, reason: "malformed_timestamp" };
    }

    /* Absolute, so a clock that runs fast rejects rather than accepting a
       signature from the future indefinitely. */
    const ageSeconds = Math.abs(now / 1000 - sentAt);
    if (ageSeconds > toleranceSeconds) {
        return { valid: false, reason: "stale_timestamp" };
    }

    const key = toKeyObject(publicKey);
    if (!key) return { valid: false, reason: "malformed_public_key" };

    let signatureBytes: Buffer;
    try {
        signatureBytes = Buffer.from(String(signature).trim(), "base64");
    } catch {
        return { valid: false, reason: "bad_signature" };
    }
    if (signatureBytes.length !== 64) return { valid: false, reason: "bad_signature" };

    const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), "utf8");
    const signed = Buffer.concat([
        Buffer.from(`${String(timestamp).trim()}|`, "utf8"),
        body,
    ]);

    try {
        /* `null` algorithm: Ed25519 hashes internally, and passing a digest
           name here makes node reject the key. */
        const valid = crypto.verify(null, signed, key, signatureBytes);
        return valid ? { valid: true } : { valid: false, reason: "bad_signature" };
    } catch {
        return { valid: false, reason: "bad_signature" };
    }
};
