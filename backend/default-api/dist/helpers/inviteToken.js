"use strict";
/* Invite links: the token, its hash, the 72-hour window, and the password rule.
 *
 * Pure - no database, no request. Everything the invite endpoints decide on
 * lives here so it can be unit-tested without the API running.
 *
 * The person gets a 32-byte random token in a link. The database keeps only
 * its sha256, so a copy of the table cannot be turned into a working link.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.resendWaitSeconds = exports.buildInviteLink = exports.randomTemporaryPassword = exports.validateInvitePassword = exports.hashesMatch = exports.isInviteExpired = exports.issueInviteToken = exports.inviteExpiry = exports.tokenLooksValid = exports.hashInviteToken = exports.RESEND_COOLDOWN_SECONDS = exports.TEMP_PASSWORD_LENGTH = exports.INVITE_MIN_PASSWORD_LENGTH = exports.INVITE_TTL_HOURS = void 0;
const crypto_1 = require("crypto");
exports.INVITE_TTL_HOURS = 72;
exports.INVITE_MIN_PASSWORD_LENGTH = 12;
/* The password column is VARCHAR(150) with bcrypt; the create validator caps a
   password at 30 characters, so the throw-away one must fit under that. */
exports.TEMP_PASSWORD_LENGTH = 24;
/* One resend per person per minute, so a stuck "Resend" button cannot flood a mailbox. */
exports.RESEND_COOLDOWN_SECONDS = 60;
const TOKEN_BYTES = 32;
const TOKEN_HEX_RE = /^[0-9a-f]{64}$/;
const hashInviteToken = (token) => (0, crypto_1.createHash)("sha256").update(String(token !== null && token !== void 0 ? token : ""), "utf8").digest("hex");
exports.hashInviteToken = hashInviteToken;
const tokenLooksValid = (token) => typeof token === "string" && TOKEN_HEX_RE.test(token);
exports.tokenLooksValid = tokenLooksValid;
const inviteExpiry = (now = new Date()) => new Date(now.getTime() + exports.INVITE_TTL_HOURS * 60 * 60 * 1000);
exports.inviteExpiry = inviteExpiry;
const issueInviteToken = (now = new Date()) => {
    const token = (0, crypto_1.randomBytes)(TOKEN_BYTES).toString("hex");
    return { token, tokenHash: (0, exports.hashInviteToken)(token), expiresAt: (0, exports.inviteExpiry)(now) };
};
exports.issueInviteToken = issueInviteToken;
const isInviteExpired = (expiresAt, now = new Date()) => {
    if (!expiresAt)
        return true;
    const at = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
    if (Number.isNaN(at.getTime()))
        return true;
    return at.getTime() <= now.getTime();
};
exports.isInviteExpired = isInviteExpired;
/* Constant-time compare of two hex hashes, so a wrong token costs the same
   time as a nearly-right one. */
const hashesMatch = (a, b) => {
    const ba = Buffer.from(String(a !== null && a !== void 0 ? a : ""), "utf8");
    const bb = Buffer.from(String(b !== null && b !== void 0 ? b : ""), "utf8");
    if (ba.length !== bb.length || ba.length === 0)
        return false;
    return (0, crypto_1.timingSafeEqual)(ba, bb);
};
exports.hashesMatch = hashesMatch;
/* The rule the accept page and the server both apply: 12 or more characters,
   not the person's own e-mail address (any case), no leading/trailing spaces
   that would be lost in a form. */
const validateInvitePassword = (password, email) => {
    if (typeof password !== "string" || password.length === 0) {
        return { ok: false, message: "Please choose a password." };
    }
    if (password !== password.trim()) {
        return { ok: false, message: "A password cannot start or end with a space." };
    }
    if (password.length < exports.INVITE_MIN_PASSWORD_LENGTH) {
        return { ok: false, message: `Your password must be at least ${exports.INVITE_MIN_PASSWORD_LENGTH} characters long.` };
    }
    const normalisedEmail = String(email !== null && email !== void 0 ? email : "").trim().toLowerCase();
    if (normalisedEmail && password.toLowerCase() === normalisedEmail) {
        return { ok: false, message: "Your password cannot be your e-mail address." };
    }
    return { ok: true };
};
exports.validateInvitePassword = validateInvitePassword;
/* A throw-away password for the new row. Nobody ever sees it: the person sets
   their own through the link. Built from crypto randomness, not Math.random,
   and it satisfies the create validator (6-30 chars) and the usual
   upper/lower/digit/symbol expectations so nothing downstream rejects it. */
const randomTemporaryPassword = (length = exports.TEMP_PASSWORD_LENGTH) => {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    const bytes = (0, crypto_1.randomBytes)(length);
    let out = "";
    for (let i = 0; i < length; i++) {
        out += alphabet[bytes[i] % alphabet.length];
    }
    /* Guarantee one of each class regardless of the draw. */
    return `A1!${out.slice(3)}`;
};
exports.randomTemporaryPassword = randomTemporaryPassword;
/* The link the e-mail carries. The base is whatever the platform already uses
   for its links (CommonHelper.getWebsiteUrl - the same one forgot-password
   uses); the page is the new public /accept-invite route. */
const buildInviteLink = (websiteUrl, token) => {
    const base = String(websiteUrl !== null && websiteUrl !== void 0 ? websiteUrl : "").trim().replace(/\/+$/, "");
    return `${base}/accept-invite?token=${encodeURIComponent(token)}`;
};
exports.buildInviteLink = buildInviteLink;
/* Seconds a caller has to wait before another resend for the same person. 0 = go ahead. */
const resendWaitSeconds = (lastSentAt, now = new Date()) => {
    if (!lastSentAt)
        return 0;
    const at = lastSentAt instanceof Date ? lastSentAt : new Date(lastSentAt);
    if (Number.isNaN(at.getTime()))
        return 0;
    const elapsed = Math.floor((now.getTime() - at.getTime()) / 1000);
    return elapsed >= exports.RESEND_COOLDOWN_SECONDS ? 0 : exports.RESEND_COOLDOWN_SECONDS - elapsed;
};
exports.resendWaitSeconds = resendWaitSeconds;
