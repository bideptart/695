"use strict";
/* D-4. Auto-recharge fired three times in nine minutes for one company, because
   the only thing stopping a second run was a boolean inside one process. This
   puts the claim in the database instead: one row per company per crossing
   window, taken with INSERT, so a replay and a second process both lose. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_WINDOW_MINUTES = void 0;
exports.windowStart = windowStart;
exports.idempotencyKey = idempotencyKey;
exports.claimAttempt = claimAttempt;
exports.settleAttempt = settleAttempt;
exports.releaseAttempt = releaseAttempt;
exports.DEFAULT_WINDOW_MINUTES = 60;
/** Whole windows since the epoch: every sweep inside one window gets one key. */
function windowStart(at, windowMinutes = exports.DEFAULT_WINDOW_MINUTES) {
    const size = windowMinutes * 60000;
    return new Date(Math.floor(at.getTime() / size) * size);
}
/** The key Stripe is also given, so a retry at their end collapses too. */
function idempotencyKey(key, windowMinutes = exports.DEFAULT_WINDOW_MINUTES) {
    const w = windowStart(key.at, windowMinutes).toISOString().replace(/[-:.]/g, "").slice(0, 15);
    return `autorecharge:${key.companyUuid}:${w}:${key.thresholdAmount}:${key.refillAmount}`;
}
const INSERT_SQL = `
INSERT INTO auto_recharge_attempts
 (idempotency_key, company_uuid, window_start, threshold_amount, refill_amount, status, created_at)
VALUES (?, ?, ?, ?, ?, 'claimed', ?)`;
const SETTLE_SQL = `
UPDATE auto_recharge_attempts
   SET status = ?, payment_intent_id = ?, failure_message = ?, settled_at = ?
 WHERE idempotency_key = ?`;
const RELEASE_SQL = `DELETE FROM auto_recharge_attempts WHERE idempotency_key = ? AND status = 'claimed'`;
function isDuplicate(err) {
    const code = err?.parent?.code ?? err?.original?.code ?? err?.code;
    if (code === "ER_DUP_ENTRY")
        return true;
    const name = err?.name ?? "";
    if (name === "SequelizeUniqueConstraintError")
        return true;
    return /duplicate entry/i.test(String(err?.message ?? ""));
}
/**
 * Takes the claim for this company and window. Only the caller that gets
 * `claimed: true` may charge. A database that cannot answer refuses the claim,
 * so a broken store means no charge rather than every charge.
 */
async function claimAttempt(db, key, windowMinutes = exports.DEFAULT_WINDOW_MINUTES) {
    const id = idempotencyKey(key, windowMinutes);
    try {
        await db.query(INSERT_SQL, {
            replacements: [
                id,
                key.companyUuid,
                windowStart(key.at, windowMinutes),
                key.thresholdAmount,
                key.refillAmount,
                key.at,
            ],
        });
        return { claimed: true, key: id };
    }
    catch (err) {
        if (isDuplicate(err))
            return { claimed: false, key: id, reason: "already_claimed" };
        console.error("autoRecharge: could not take the idempotency claim:", err?.message ?? err);
        return { claimed: false, key: id, reason: "store_unavailable" };
    }
}
async function settleAttempt(db, id, outcome) {
    try {
        await db.query(SETTLE_SQL, {
            replacements: [
                outcome.status,
                outcome.paymentIntentId ?? null,
                outcome.message ?? null,
                new Date(),
                id,
            ],
        });
    }
    catch (err) {
        console.error("autoRecharge: could not settle the attempt row:", err?.message ?? err);
    }
}
/**
 * Gives the claim back when nothing was ever sent to the card - a missing
 * payment method, say. A claim that was used to charge is never released.
 */
async function releaseAttempt(db, id) {
    try {
        await db.query(RELEASE_SQL, { replacements: [id] });
    }
    catch (err) {
        console.error("autoRecharge: could not release the claim:", err?.message ?? err);
    }
}
