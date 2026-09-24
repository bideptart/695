"use strict";
/* D-4. Auto-recharge fired three times in nine minutes for one company, because
   the only thing stopping a second run was a boolean inside one process. This
   puts the claim in the database instead: one row per company per crossing
   window, taken with INSERT, so a replay and a second process both lose. */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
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
    var _a, _b, _c, _d, _e, _f;
    const code = (_d = (_b = (_a = err === null || err === void 0 ? void 0 : err.parent) === null || _a === void 0 ? void 0 : _a.code) !== null && _b !== void 0 ? _b : (_c = err === null || err === void 0 ? void 0 : err.original) === null || _c === void 0 ? void 0 : _c.code) !== null && _d !== void 0 ? _d : err === null || err === void 0 ? void 0 : err.code;
    if (code === "ER_DUP_ENTRY")
        return true;
    const name = (_e = err === null || err === void 0 ? void 0 : err.name) !== null && _e !== void 0 ? _e : "";
    if (name === "SequelizeUniqueConstraintError")
        return true;
    return /duplicate entry/i.test(String((_f = err === null || err === void 0 ? void 0 : err.message) !== null && _f !== void 0 ? _f : ""));
}
/**
 * Takes the claim for this company and window. Only the caller that gets
 * `claimed: true` may charge. A database that cannot answer refuses the claim,
 * so a broken store means no charge rather than every charge.
 */
function claimAttempt(db_1, key_1) {
    return __awaiter(this, arguments, void 0, function* (db, key, windowMinutes = exports.DEFAULT_WINDOW_MINUTES) {
        var _a;
        const id = idempotencyKey(key, windowMinutes);
        try {
            yield db.query(INSERT_SQL, {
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
            console.error("autoRecharge: could not take the idempotency claim:", (_a = err === null || err === void 0 ? void 0 : err.message) !== null && _a !== void 0 ? _a : err);
            return { claimed: false, key: id, reason: "store_unavailable" };
        }
    });
}
function settleAttempt(db, id, outcome) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a, _b, _c;
        try {
            yield db.query(SETTLE_SQL, {
                replacements: [
                    outcome.status,
                    (_a = outcome.paymentIntentId) !== null && _a !== void 0 ? _a : null,
                    (_b = outcome.message) !== null && _b !== void 0 ? _b : null,
                    new Date(),
                    id,
                ],
            });
        }
        catch (err) {
            console.error("autoRecharge: could not settle the attempt row:", (_c = err === null || err === void 0 ? void 0 : err.message) !== null && _c !== void 0 ? _c : err);
        }
    });
}
/**
 * Gives the claim back when nothing was ever sent to the card - a missing
 * payment method, say. A claim that was used to charge is never released.
 */
function releaseAttempt(db, id) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        try {
            yield db.query(RELEASE_SQL, { replacements: [id] });
        }
        catch (err) {
            console.error("autoRecharge: could not release the claim:", (_a = err === null || err === void 0 ? void 0 : err.message) !== null && _a !== void 0 ? _a : err);
        }
    });
}
