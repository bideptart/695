"use strict";
/* Optimistic concurrency for a person's own record. MA-5.
 *
 * -----------------------------------------------------------------------------
 * ADDITIVE, AND THAT IS THE WHOLE DESIGN
 *
 * A body with no `if_updated_at` behaves EXACTLY as it does today: this
 * middleware calls next() and reads nothing. Every existing caller — the mobile
 * app, the admin screens, the presence writer, any integration — is unaffected
 * and needs no release of its own. Only a caller that opts in by sending the
 * version it read gets the check.
 *
 * That matters more than usual here. `POST /api/update-user-setting` is called
 * by five account screens and by code paths nobody on this lane has read; a
 * version check that defaulted to ON would 409 all of them the moment it was
 * deployed, and the failure would look like "saving is broken".
 *
 * -----------------------------------------------------------------------------
 * WHAT THE BROWSER HAS TO BE GIVEN FIRST
 *
 * There is nothing for a screen to send today: the `User.findOne` inside
 * `UserController.info` on 104.194.8.181 lists 22 attributes and `updated_at`
 * is not one of them (read 21 Sep 2026). So this package's patcher makes two
 * changes and they only work together —
 *
 *   1. add "updated_at" to that attributes list, so `/api/user/info` returns it;
 *   2. mount this middleware on the two saving routes.
 *
 * Applying (2) without (1) is harmless and does nothing, because no client can
 * send a version it was never given. Applying (1) without (2) is also harmless.
 * They are separate steps in the patcher for exactly that reason.
 *
 * -----------------------------------------------------------------------------
 * WHY A SECOND-RESOLUTION TIMESTAMP IS ENOUGH HERE, AND WHERE IT IS NOT
 *
 * `users.updated_at` is a DATETIME with no fractional seconds, so two writes
 * inside the same second are indistinguishable and the second one is NOT
 * refused. This does not make the check pointless: the window it closes is the
 * one that actually bites — a screen loaded minutes ago — and the browser-side
 * rebase in `src/lib/account-concurrency.ts` covers the same window without
 * any server at all. What it means is that this must never be described as a
 * lock. `users.profile_version` is a bigint and is the right column the day
 * anything writes it monotonically for these paths; `readRecordVersion` on the
 * browser side already prefers it, so the day it is returned, nothing else
 * changes.
 *
 * NOT DEPLOYED. Nothing here has been run against a server or a database.
 */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.IfUpdatedAt = exports.STALE_MESSAGE = exports.sameVersion = exports.versionSent = void 0;

const User_1 = __importDefault(require("../models/User"));

exports.STALE_MESSAGE =
    "Somebody changed this while you had it open, so it was not saved on top of them. Nothing was altered. The current version is included; read it again and send your change once more.";

/** The version the caller claims to have read, or null when they sent none. */
const versionSent = (body) => {
    var _a;
    const raw = (_a = body === null || body === void 0 ? void 0 : body.if_updated_at) !== null && _a !== void 0 ? _a : null;
    if (raw === null || raw === undefined) return null;
    const text = String(raw).trim();
    return text === "" ? null : text;
};
exports.versionSent = versionSent;

/**
 * Is the version the caller sent the version the row holds?
 *
 * Compared as instants, not as text. The browser receives the timestamp as
 * whatever JSON the driver produced and sends back whatever it received, and
 * a string comparison would refuse every save over a trailing "Z" or a
 * millisecond the driver added. An unparseable version on either side is
 * treated as "cannot tell", which ALLOWS the save: a version check that refuses
 * when it is confused would make saving impossible for a reason nobody could
 * see, and the browser-side rebase is still underneath it.
 *
 * Pure, so `tests/if-updated-at.test.cjs` can drive it without a database.
 */
const sameVersion = (sent, stored) => {
    if (sent === null || sent === undefined) return true;
    const a = new Date(String(sent)).getTime();
    const b = stored instanceof Date ? stored.getTime() : new Date(String(stored)).getTime();
    if (!Number.isFinite(a) || !Number.isFinite(b)) return true;
    /* To the second. users.updated_at is a DATETIME with no fractional part,
       so a driver that hands back milliseconds must not be called different
       from a column that never had them. */
    return Math.floor(a / 1000) === Math.floor(b / 1000);
};
exports.sameVersion = sameVersion;

const IfUpdatedAt = (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    const sent = (0, exports.versionSent)(req === null || req === void 0 ? void 0 : req.body);
    /* The whole backward-compatibility promise, in one line. */
    if (sent === null) return next();

    try {
        const auth = req.auth;
        /* The person is the TOKEN, or the path on the admin route — never the
           body. This middleware must not become the place a body starts
           choosing whose row gets read. */
        const uuid = String(((_a = req === null || req === void 0 ? void 0 : req.params) === null || _a === void 0 ? void 0 : _a.uuid) || (auth === null || auth === void 0 ? void 0 : auth.uuid) || "").trim();
        if (!uuid) return next();

        const row = yield User_1.default.findOne({ where: { uuid }, attributes: ["uuid", "updated_at"] });
        if (!row) return next();

        if ((0, exports.sameVersion)(sent, row.updated_at)) {
            /* The body must not reach the handler carrying this: `update` and
               `updateUserSetting` both spread parts of req.body, and an unknown
               column name in an UPDATE is a 500. */
            delete req.body.if_updated_at;
            return next();
        }

        return res.status(409).json({
            success: false,
            message: exports.STALE_MESSAGE,
            data: { result: { uuid: row.uuid, updated_at: row.updated_at } },
        });
    }
    catch (error) {
        /* Allow, and say so in the log. A caller that opted in still has the
           browser-side rebase under it, and refusing every save because this
           middleware could not read one column would be a far larger fault than
           the race it exists to catch. */
        console.error("IfUpdatedAt: version check failed, allowing:", (error === null || error === void 0 ? void 0 : error.message) || error);
        if ((_b = req === null || req === void 0 ? void 0 : req.body) === null || _b === void 0 ? void 0 : _b.if_updated_at) delete req.body.if_updated_at;
        return next();
    }
});
exports.IfUpdatedAt = IfUpdatedAt;
exports.default = exports.IfUpdatedAt;
