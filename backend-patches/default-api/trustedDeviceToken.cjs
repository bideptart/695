"use strict";
/* A trusted device, proven by a secret the SERVER issued.
 *
 * WHAT WAS WRONG WITH THE OLD SCHEME
 * ----------------------------------
 * Trust used to be decided by this, in sendOtp:
 *
 *     select created_at from otp
 *      where otp_receiver = ? and device_id = ? and verified = 1
 *        and created_at >= now() - interval ? day
 *
 * `device_id` is a value the BROWSER invents (getDeviceId() in the website
 * writes a uuid into localStorage) and then sends in the request body. The
 * server never issued it, cannot tell one from another, and has no record of
 * its own to check against. Anyone holding a copy of that string plus the
 * password skipped the second factor for thirty days, and nothing about the
 * copy was detectable.
 *
 * WHAT THIS IS INSTEAD
 * --------------------
 *   - The server generates 32 random bytes when a person completes a code and
 *     asked to be remembered. That secret is returned to the browser ONCE.
 *   - Only the SHA-256 of it is stored, the way a password is, so a database
 *     leak yields nothing usable.
 *   - Every use ROTATES it: the row gets a new hash and the old secret stops
 *     working immediately. A stolen copy therefore dies the next time either
 *     the thief or the real person signs in, and the loser of that race is
 *     asked for a code - which is how the theft shows up at all.
 *   - The row carries its own expiry and a revoked_at, so "Sign out of all
 *     other devices" on Security & Privacy is a real revocation rather than a
 *     hint.
 *
 * WHY NOT AN httpOnly COOKIE, WHICH IS THE USUAL ADVICE
 * -----------------------------------------------------
 * Two reasons, both checked against this deployment on 15 Sep 2026:
 *   1. `app.use(cors(corsOptions))` is COMMENTED OUT in app.js, so the API
 *      serves no credentialed CORS today. The website is on
 *      unified.mycountrymobile.com and the API on api2.mycountrymobile.com -
 *      same site, different origin - so cookies would need that middleware
 *      switched on for every portal at once. Changing the CORS posture of the
 *      whole API to ship one sign-in feature is a bad trade.
 *   2. The session token ALREADY lives in localStorage for thirty days. An
 *      attacker who can read localStorage takes that and is simply signed in;
 *      making the trust secret httpOnly would guard the side door while the
 *      front door stands open. The honest upgrade here is provenance,
 *      rotation and revocation, which is what this file provides.
 * If the session token is ever moved into a cookie, move this with it.
 *
 * Everything here is pure except newSecret(), so it unit-tests without a
 * database - see tests/trusted-device-token.test.cjs.
 */

const crypto = require("crypto");

const TOKEN_BYTES = 32;
const DEFAULT_TRUST_DAYS = 30;
const MIN_TRUST_DAYS = 1;
const MAX_TRUST_DAYS = 90;

/** The secret handed to the browser. Base64url so it survives JSON and headers. */
function newSecret() {
    return crypto.randomBytes(TOKEN_BYTES).toString("base64url");
}

/** What we store. Never keep the secret itself. */
function hashSecret(secret) {
    const s = String(secret == null ? "" : secret).trim();
    if (!s) return "";
    return crypto.createHash("sha256").update(s, "utf8").digest("hex");
}

/** A secret is only ever compared by its hash, which is the indexed lookup key. */
function looksLikeSecret(secret) {
    const s = String(secret == null ? "" : secret).trim();
    // 32 bytes of base64url is 43 chars; allow a little slack, reject junk.
    return /^[A-Za-z0-9_-]{40,64}$/.test(s);
}

function trustDays(env) {
    const raw = parseInt(String((env && env.TRUSTED_DEVICE_DAYS) || "").trim(), 10);
    if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_TRUST_DAYS;
    return Math.max(MIN_TRUST_DAYS, Math.min(MAX_TRUST_DAYS, raw));
}

function expiryFrom(now, days) {
    const base = now instanceof Date ? now.getTime() : new Date(now).getTime();
    return new Date(base + days * 86400000);
}

/* Whether a stored row may skip the code right now, and why not when it may
   not. The reason strings are logged, never shown to the person signing in -
   telling an attacker which half of a guess was right is free information. */
function isUsable(row, now) {
    const at = now instanceof Date ? now : new Date(now);
    if (!row) return { ok: false, reason: "no matching device" };
    if (row.revoked_at) return { ok: false, reason: "revoked" };
    if (!row.expires_at) return { ok: false, reason: "no expiry recorded" };
    const expires = row.expires_at instanceof Date ? row.expires_at : new Date(row.expires_at);
    if (!Number.isFinite(expires.getTime())) return { ok: false, reason: "unreadable expiry" };
    if (expires.getTime() <= at.getTime()) return { ok: false, reason: "trust expired" };
    return { ok: true, reason: "trusted" };
}

/* The whole decision for one sign-in, kept in one testable place.
   `row` is what the database returned for the presented secret's hash (or null).
   `email` is the address signing in, so a secret issued for one account can
   never wave another one through - the hash is unique, but this is the belt to
   that braces. */
function decide({ secret, row, email, now }) {
    const at = now instanceof Date ? now : new Date(now || Date.now());
    if (!secret) return { ok: false, reason: "no device secret presented" };
    if (!looksLikeSecret(secret)) return { ok: false, reason: "malformed device secret" };

    const usable = isUsable(row, at);
    if (!usable.ok) return usable;

    const rowEmail = String((row && row.email) || "").trim().toLowerCase();
    const wanted = String(email || "").trim().toLowerCase();
    if (!rowEmail || !wanted || rowEmail !== wanted) {
        return { ok: false, reason: "device belongs to another account" };
    }
    return { ok: true, reason: "trusted" };
}

/* What to write back after a successful use: a fresh secret, its hash, and the
   unchanged expiry. The window deliberately does NOT slide - "trust lasts 30
   days" has to mean thirty days from proving who you are, not thirty days from
   the last time you happened to sign in, which would never end. */
function rotation(row, now) {
    const at = now instanceof Date ? now : new Date(now || Date.now());
    const secret = newSecret();
    return {
        secret,
        token_hash: hashSecret(secret),
        last_used_at: at,
        expires_at: row && row.expires_at ? row.expires_at : null,
    };
}

/* A new trust, created when someone completes a code with the box ticked. */
function issue({ email, userUuid, deviceId, label, ip, userAgent, now, env }) {
    const at = now instanceof Date ? now : new Date(now || Date.now());
    const secret = newSecret();
    return {
        secret,
        row: {
            user_uuid: String(userUuid || "").trim() || null,
            email: String(email || "").trim().toLowerCase(),
            token_hash: hashSecret(secret),
            device_id: String(deviceId || "").trim() || null,
            label: String(label || "").slice(0, 120) || null,
            ip_address: String(ip || "").slice(0, 45) || null,
            user_agent: String(userAgent || "").slice(0, 255) || null,
            created_at: at,
            last_used_at: at,
            expires_at: expiryFrom(at, trustDays(env)),
            revoked_at: null,
        },
    };
}

/* The table this all lives in. Created on first use rather than by a migration
   because default-api's migrations only reach NEW tenants on this platform
   (the shared mycountrymobile_db is not in that path), and a sign-in that
   throws because a table is missing is a lockout. Runs once per process.

   `token_hash` is the unique lookup key: a presented secret is hashed and
   looked up directly, so an unknown secret finds nothing and costs one indexed
   read. No secret is ever stored. */
const CREATE_SQL = `
create table if not exists trusted_devices (
  id            bigint unsigned not null auto_increment primary key,
  user_uuid     varchar(191) null,
  email         varchar(100) not null,
  token_hash    char(64) not null,
  device_id     varchar(191) null,
  label         varchar(120) null,
  ip_address    varchar(45) null,
  user_agent    varchar(255) null,
  created_at    datetime not null,
  last_used_at  datetime null,
  expires_at    datetime not null,
  revoked_at    datetime null,
  unique key uq_trusted_devices_token (token_hash),
  key ix_trusted_devices_email (email),
  key ix_trusted_devices_user (user_uuid)
) engine=InnoDB default charset=utf8mb4`;

let ensured = false;

async function ensureTable(sequelize) {
    if (ensured || !sequelize) return ensured;
    await sequelize.query(CREATE_SQL);
    ensured = true;
    return true;
}

/* For tests, and for a process that wants to re-check after a database swap. */
function resetEnsured() {
    ensured = false;
}

module.exports = {
    CREATE_SQL,
    ensureTable,
    resetEnsured,
    TOKEN_BYTES,
    DEFAULT_TRUST_DAYS,
    MIN_TRUST_DAYS,
    MAX_TRUST_DAYS,
    newSecret,
    hashSecret,
    looksLikeSecret,
    trustDays,
    expiryFrom,
    isUsable,
    decide,
    rotation,
    issue,
};
