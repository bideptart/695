"use strict";
/* Taking an invite back. PE-4.
 *
 * A NEW FILE, not an edit. `services/UserInviteService.js` on 104.194.8.181 is
 * 300 lines of live code carrying the whole invite flow; adding a method to it
 * by anchor would mean rewriting a file every other invite path depends on, and
 * a botched anchor there breaks accept and resend as well as revoke. This sits
 * beside it, imports it, and adds nothing to it.
 *
 * WHAT REVOKE DOES, AND THE FOUR THINGS IT DELIBERATELY DOES NOT DO
 *
 *   It does:      expire every unaccepted invite row for that person, so every
 *                 link in every copy of that e-mail stops working at once.
 *   It does NOT:  delete the person. Revoking an invite and removing somebody
 *                 are different decisions, and Remove already exists with its
 *                 own 72-hour restore.
 *   It does NOT:  change users.status. A PENDING person stays PENDING — they
 *                 still cannot sign in, which is correct, and flipping them to
 *                 anything else would either lock out or let in.
 *   It does NOT:  touch an ACCEPTED invite. Somebody who has already chosen a
 *                 password has an account; taking "the invite" back from them
 *                 would be theatre, and it answers 409 saying so.
 *   It does NOT:  work across companies. The person is looked up scoped to the
 *                 caller's company_uuid, exactly as resend does.
 *
 * WHO MAY DO IT, AND WHERE IT IS WRITTEN DOWN (PE-4-b)
 *
 * The route carries `RequireInScope` as well as `RequireAdminRole`, exactly as
 * `/api/user/restore/:uuid` does. Without it a Location admin could revoke an
 * invite for somebody outside their offices — every other people verb is scoped
 * and this one was not. The target uuid comes from the BODY here rather than
 * the path, because that is where this route takes it; `RequireInScope` is
 * given a reader for it and reads nothing else.
 *
 * Scope is on ADMIN_SCOPE_ENFORCE, which on 181 was `report` on 21 Sep 2026 —
 * so today it writes down what it would have refused and lets it through, the
 * same as every other scoped verb. The guard being absent and the guard being
 * in report mode look identical from outside, which is why it is worth mounting
 * now: when the switch moves, this route moves with the others instead of being
 * found later.
 *
 * Every revoke is recorded through `AuditLogService` as `people.invite.revoke`,
 * beside `people.restore` and `people.remove`. Taking somebody's access away
 * before they ever had it is exactly the kind of thing an administrator is
 * later asked about. `AuditLogService.record` never throws, so a logging
 * failure cannot fail the revoke.
 *
 * WHY EXPIRE RATHER THAN DELETE THE ROW
 *
 * The row is the audit trail: who invited whom, when, and whether they ever
 * accepted. `scripts/report-invited-but-active.cjs` reads it, and deleting it
 * would make a revoked invite indistinguishable from one that was never sent.
 * `expires_at = now` is what resend already does to the previous link
 * (UserInviteService.createInvite), so a revoked link and a superseded link
 * fail through the same code path and give the person the same words.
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
exports.revokeHandler = exports.recordRevoke = exports.auditEventFor = exports.revokeInvite = exports.decideRevoke = void 0;

const sequelize_1 = require("sequelize");
const User_1 = __importDefault(require("../models/User"));
const UserInvite_1 = __importDefault(require("../models/UserInvite"));
const UserInviteService_1 = require("./UserInviteService");
const AuditLogService_1 = __importDefault(require("./AuditLogService"));
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));

/**
 * The decision, with no database in it.
 *
 * Pulled out so it can be tested without MySQL — `tests/invite-revoke.test.cjs`
 * drives every branch of this, including the pair the brief asks for. The
 * function below is then only the reading and the writing.
 *
 * Returns `{ ok }` or `{ ok: false, status, message }`.
 */
const decideRevoke = (user, latestInvite) => {
    if (!user) {
        return { ok: false, status: 404, message: "That person is not in your company." };
    }
    if (latestInvite && latestInvite.accepted_at) {
        return {
            ok: false,
            status: 409,
            message: "This person has already chosen a password, so there is no invite to take back. Suspend or remove them instead.",
        };
    }
    if (!latestInvite && String(user.status || "") !== "PENDING") {
        return {
            ok: false,
            status: 409,
            message: "This person has a password already. There is no invite to take back.",
        };
    }
    return { ok: true };
};
exports.decideRevoke = decideRevoke;

const revokeInvite = (userUuid, caller) => __awaiter(void 0, void 0, void 0, function* () {
    yield UserInviteService_1.default.ensureTable();

    const user = yield User_1.default.findOne({
        where: { uuid: userUuid, company_uuid: caller.company_uuid },
        attributes: ["uuid", "company_uuid", "first_name", "last_name", "email", "status"],
    });

    const latest = user
        ? yield UserInvite_1.default.findOne({
            where: { user_uuid: user.uuid },
            order: [["created_at", "DESC"]],
        })
        : null;

    const decision = (0, exports.decideRevoke)(user, latest);
    if (!decision.ok) {
        throw new UserInviteService_1.UserInviteError(decision.message, decision.status);
    }

    /* EVERY unaccepted row, not just the newest. A person resent three times
       has three live rows; taking back only the last one would leave two
       working links behind, which is the opposite of what the button says. */
    const now = new Date();
    const [changed] = yield UserInvite_1.default.update({ expires_at: now }, {
        where: {
            user_uuid: user.uuid,
            accepted_at: null,
            expires_at: { [sequelize_1.Op.gt]: now },
        },
    });

    return { email: user.email, revoked: Number(changed) || 0, uuid: user.uuid };
});
exports.revokeInvite = revokeInvite;

/**
 * The audit line for a revoke.
 *
 * Separated from the handler so `tests/decisions.test.cjs` can assert the shape
 * of what gets written without a database: the action name, the entity and the
 * summary are the three things somebody reading the log a year later needs, and
 * a typo in any of them is invisible until then.
 */
const auditEventFor = (result) => ({
    action: "people.invite.revoke",
    entity_type: "person",
    entity_uuid: result.uuid,
    summary: result.revoked > 0
        ? `Took back the invite for ${result.email}`
        : `Tried to take back the invite for ${result.email}; there was no live link`,
    changes: { invite_links_expired: { from: null, to: result.revoked } },
});
exports.auditEventFor = auditEventFor;

const recordRevoke = (req, auth, result) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    let clientIp = null;
    try {
        clientIp = yield CommonHelper_1.default.getClientIp(req);
    }
    catch (_c) {
        clientIp = null;
    }
    yield AuditLogService_1.default.record({
        company_uuid: auth.company_uuid,
        actor_uuid: (_a = auth.uuid) !== null && _a !== void 0 ? _a : null,
        actor_role: (_b = auth.role) !== null && _b !== void 0 ? _b : null,
        acting_for_uuid: null,
        client_ip: clientIp,
    }, (0, exports.auditEventFor)(result));
});
exports.recordRevoke = recordRevoke;

/**
 * The route handler.
 *
 * Here rather than as a method on `InviteController.js` deliberately: that file
 * is live and an anchored insertion into a class body is a much riskier edit
 * than adding a file and one route line. The reply envelope is copied from
 * `InviteController.resend` so the browser's error handling needs no special
 * case — `{ success, data: { message, result } }` on the way out, and
 * `{ success: false, message }` with the status on the way down.
 */
const revokeHandler = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const auth = req.auth;
    const { user_uuid } = ((_a = req.body) !== null && _a !== void 0 ? _a : {});
    const target = String(user_uuid !== null && user_uuid !== void 0 ? user_uuid : "").trim();
    if (!target) {
        return res.status(400).json({ success: false, message: "user_uuid is required." });
    }
    /* You cannot take back your own invite: an unaccepted invite means you have
       never signed in, so there is no token to make this request with — but an
       administrator locking themselves out of their own row is cheap to rule
       out and expensive to discover. */
    if (target === String((auth === null || auth === void 0 ? void 0 : auth.uuid) || "")) {
        return res.status(409).json({ success: false, message: "You cannot take back your own invite." });
    }
    try {
        const result = yield (0, exports.revokeInvite)(target, {
            uuid: auth.uuid,
            company_uuid: auth.company_uuid,
        });
        /* Written down beside people.restore and people.remove. Never throws,
           and deliberately not awaited into the reply: an audit table that is
           slow must not make revoke look broken. */
        void (0, exports.recordRevoke)(req, auth, result);
        return res.status(200).json({
            success: 1,
            data: {
                message:
                    result.revoked > 0
                        ? "Invite taken back. That link no longer works."
                        : "There was no live link to take back. Nothing changed.",
                result: { ok: true, email: result.email, revoked: result.revoked },
            },
        });
    }
    catch (error) {
        if (error instanceof UserInviteService_1.UserInviteError) {
            return res.status(error.status || 400).json({ success: false, message: error.message });
        }
        console.error("inviteRevoke.revokeHandler:", (error === null || error === void 0 ? void 0 : error.message) || error);
        return res.status(500).json({ success: false, message: "The invite could not be taken back. Please try again." });
    }
});
exports.revokeHandler = revokeHandler;
