"use strict";
/* Proves a fax webhook actually came from Telnyx.
 *
 * `/api/fax/webhook/inbound` and `/webhook/failover` are mounted with no `auth`
 * middleware - they have to be, Telnyx has no session - and until this existed
 * they checked nothing at all. Anything that could reach the URL could write a
 * fax event: forge an inbound fax into a tenant's inbox with an attacker-chosen
 * media URL, or flip a delivered fax to failed - which refunds it, because the
 * inbound handler acts on `billing.action === "refund"` from the reply.
 *
 * Telnyx signs with Ed25519. The signed message is `timestamp|rawBody`, the
 * signature arrives base64 in `telnyx-signature-ed25519`, the timestamp in
 * `telnyx-timestamp`, and the public key belongs to the Telnyx account.
 *
 * This is the compiled twin of
 * backend-patches/fax-hardening/default-api/src/helpers/TelnyxWebhookVerifier.ts.
 * /var/www/prod/default-api ships dist/ with no src/, so this file is installed
 * directly; keep the two in step if either is ever edited.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifyTelnyxSignature = exports.DEFAULT_TOLERANCE_SECONDS = void 0;
const crypto = require("crypto");

/* Telnyx's default is five minutes. Anything older is a replay: the signature
   stays valid for ever, so the timestamp is the only thing that expires. */
exports.DEFAULT_TOLERANCE_SECONDS = 300;

/* An Ed25519 public key is 32 raw bytes; `crypto.createPublicKey` wants DER.
   This is the fixed SPKI prefix that says "Ed25519 public key, 32 bytes
   follow" - the only part of the encoding that varies is the key itself. */
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

const toKeyObject = (publicKey) => {
    const trimmed = String(publicKey || "").trim();
    if (!trimmed)
        return null;
    try {
        /* Accept a PEM as-is - some accounts hand the key over that way - and
           otherwise treat it as the base64 raw key Telnyx shows in the portal. */
        if (trimmed.includes("BEGIN PUBLIC KEY")) {
            return crypto.createPublicKey(trimmed);
        }
        const raw = Buffer.from(trimmed, "base64");
        if (raw.length !== 32)
            return null;
        return crypto.createPublicKey({
            key: Buffer.concat([ED25519_SPKI_PREFIX, raw]),
            format: "der",
            type: "spki",
        });
    }
    catch (_a) {
        return null;
    }
};

/* Never throws. A webhook that cannot be checked is a webhook that failed the
   check, and saying which failure it was is what makes the observe-mode logs
   worth reading during rollout. */
const verifyTelnyxSignature = ({ publicKey, signature, timestamp, rawBody, toleranceSeconds = exports.DEFAULT_TOLERANCE_SECONDS, now = Date.now(), }) => {
    if (!publicKey)
        return { valid: false, reason: "missing_public_key" };
    if (!signature)
        return { valid: false, reason: "missing_signature" };
    if (!timestamp)
        return { valid: false, reason: "missing_timestamp" };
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
    if (!key)
        return { valid: false, reason: "malformed_public_key" };
    let signatureBytes;
    try {
        signatureBytes = Buffer.from(String(signature).trim(), "base64");
    }
    catch (_a) {
        return { valid: false, reason: "bad_signature" };
    }
    if (signatureBytes.length !== 64)
        return { valid: false, reason: "bad_signature" };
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
    }
    catch (_b) {
        return { valid: false, reason: "bad_signature" };
    }
};
exports.verifyTelnyxSignature = verifyTelnyxSignature;
