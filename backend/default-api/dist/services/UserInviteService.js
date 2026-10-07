"use strict";
/* Invite links for new people.
 *
 * A new person never receives a password. They receive a link; the link opens
 * the public /accept-invite page; there they choose their own password. The
 * link works for INVITE_TTL_HOURS (72). An administrator can send a fresh one.
 *
 * What is stored: user_invites(user_uuid, company_uuid, token_hash, expires_at,
 * accepted_at, created_by, created_at). token_hash is sha256(token); the token
 * is only ever in the e-mail. The table is created here on first use so a box
 * that never runs migrations still works.
 *
 * Mail goes through SmsController.sendNotification - the same path as
 * forgot-password - as the branded INVITE_LINK template, with the plain HTML
 * body from helpers/inviteEmail.ts as the fallback when the notification-api
 * on the box does not have that template.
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
exports.UserInviteError = void 0;
const sequelize_1 = require("sequelize");
const bcryptjs_1 = require("bcryptjs");
const database_1 = require("../config/database");
const User_1 = __importDefault(require("../models/User"));
const Company_1 = __importDefault(require("../models/Company"));
const UserInvite_1 = __importDefault(require("../models/UserInvite"));
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const SmsController_1 = require("../controllers/SmsController");
const inviteToken_1 = require("../helpers/inviteToken");
const inviteEmail_1 = require("../helpers/inviteEmail");
/* Mirrors migrations/20260903150000-create-user-invites-table.js. */
const CREATE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS \`user_invites\` (
  \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  \`user_uuid\` VARCHAR(36) NOT NULL,
  \`company_uuid\` VARCHAR(36) NOT NULL,
  \`token_hash\` CHAR(64) NOT NULL,
  \`expires_at\` DATETIME NOT NULL,
  \`accepted_at\` DATETIME NULL DEFAULT NULL,
  \`created_by\` VARCHAR(36) NULL,
  \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`user_invites_token_hash\` (\`token_hash\`),
  KEY \`user_invites_user_uuid_created_at\` (\`user_uuid\`, \`created_at\`),
  KEY \`user_invites_company_uuid_accepted_at\` (\`company_uuid\`, \`accepted_at\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;
class UserInviteError extends Error {
    constructor(message, status = 422) {
        super(message);
        this.status = status;
    }
}
exports.UserInviteError = UserInviteError;
let tableReady = null;
class UserInviteService {
    /* Once per process. Safe to call on every request. */
    static ensureTable() {
        if (!tableReady) {
            tableReady = database_1.sequelize.query(CREATE_TABLE_SQL).then(() => undefined).catch((error) => {
                tableReady = null;
                throw error;
            });
        }
        return tableReady;
    }
    /* Make a new link for this person. Older un-accepted links stop working. */
    static createInvite(user, createdBy, transaction) {
        return __awaiter(this, void 0, void 0, function* () {
            yield UserInviteService.ensureTable();
            const now = new Date();
            const issued = (0, inviteToken_1.issueInviteToken)(now);
            yield UserInvite_1.default.update({ expires_at: now }, { where: { user_uuid: user.uuid, accepted_at: null, expires_at: { [sequelize_1.Op.gt]: now } }, transaction });
            yield UserInvite_1.default.create({
                user_uuid: user.uuid,
                company_uuid: user.company_uuid,
                token_hash: issued.tokenHash,
                expires_at: issued.expiresAt,
                created_by: createdBy,
            }, { transaction });
            return { token: issued.token, expiresAt: issued.expiresAt };
        });
    }
    /* Build and send the e-mail. Never throws: a mail failure must not undo a
       created person - the admin can press "Resend". Returns whether it went.

       Two attempts at most. First the branded template (template: true, body
       INVITE_LINK, the variables from buildInviteTemplateData). notification-api
       answers 200 either way; if its e-mail channel reports `false` - which is
       what a build without the template answers - the same mail goes again
       with template: false and the plain HTML body, which every build sends
       as-is. A second failure is a real mail failure and is reported as such. */
    static sendInviteEmail(user, token, req, inviterName) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            try {
                const company = yield Company_1.default.findOne({
                    where: { uuid: user.company_uuid },
                    attributes: ["uuid", "name"],
                    include: [{ association: "websiteSettings", attributes: ["uuid", "regards"], required: false }],
                });
                const websiteUrl = yield CommonHelper_1.default.getWebsiteUrl(user.company_uuid);
                const link = (0, inviteToken_1.buildInviteLink)(websiteUrl, token);
                const companyName = (_a = company === null || company === void 0 ? void 0 : company.name) !== null && _a !== void 0 ? _a : null;
                const projectName = (_c = (_b = company === null || company === void 0 ? void 0 : company.websiteSettings) === null || _b === void 0 ? void 0 : _b.regards) !== null && _c !== void 0 ? _c : null;
                const input = {
                    name: `${(_d = user.first_name) !== null && _d !== void 0 ? _d : ""} ${(_e = user.last_name) !== null && _e !== void 0 ? _e : ""}`.trim(),
                    inviterName: inviterName !== null && inviterName !== void 0 ? inviterName : null,
                    companyName,
                    projectName,
                    link,
                    hours: inviteToken_1.INVITE_TTL_HOURS,
                };
                const subject = (0, inviteEmail_1.inviteEmailSubject)(companyName, projectName);
                const send = (email_notification) => {
                    var _a;
                    return SmsController_1.SmsController.sendNotification({ type: "user_invite", email_notification, socket_notification: null, sms_notification: null }, user.email, null, req, (_a = user.company_uuid) !== null && _a !== void 0 ? _a : null);
                };
                const templated = yield send({
                    subject,
                    body: inviteEmail_1.INVITE_TEMPLATE_NAME,
                    template: true,
                    data: (0, inviteEmail_1.buildInviteTemplateData)(input),
                });
                if ((0, inviteEmail_1.inviteEmailWent)(templated)) {
                    return true;
                }
                console.warn(`UserInviteService: template ${inviteEmail_1.INVITE_TEMPLATE_NAME} did not send to ${/*MCM_LOG_REDACTION_V1*/ ((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(user.email)} (notification-api answered ${JSON.stringify(templated)}); sending the plain body instead`);
                const plain = yield send({
                    subject,
                    body: (0, inviteEmail_1.buildInviteEmailHtml)(input),
                    template: false,
                    data: {},
                });
                return (0, inviteEmail_1.inviteEmailWent)(plain);
            }
            catch (error) {
                console.error(`UserInviteService: invite e-mail to ${/*MCM_LOG_REDACTION_V1*/ ((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(user.email)} failed:`, (error === null || error === void 0 ? void 0 : error.message) || error);
                return false;
            }
        });
    }
    /* The public "what is this link?" question. Never says why a token is bad
       beyond invalid / expired / already used. */
    static inspect(token) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            yield UserInviteService.ensureTable();
            if (!(0, inviteToken_1.tokenLooksValid)(token)) {
                return { ok: false, state: "invalid", expired: false };
            }
            const invite = yield UserInvite_1.default.findOne({ where: { token_hash: (0, inviteToken_1.hashInviteToken)(token) } });
            if (!invite) {
                return { ok: false, state: "invalid", expired: false };
            }
            const user = yield User_1.default.findOne({
                where: { uuid: invite.user_uuid, company_uuid: invite.company_uuid },
                attributes: ["uuid", "first_name", "last_name", "email", "status"],
            });
            if (!user) {
                return { ok: false, state: "invalid", expired: false };
            }
            const name = `${(_a = user.first_name) !== null && _a !== void 0 ? _a : ""} ${(_b = user.last_name) !== null && _b !== void 0 ? _b : ""}`.trim();
            if (invite.accepted_at) {
                return { ok: false, state: "accepted", expired: false, name, email: user.email };
            }
            if ((0, inviteToken_1.isInviteExpired)(invite.expires_at)) {
                return { ok: false, state: "expired", expired: true, name, email: user.email };
            }
            return { ok: true, state: "ok", expired: false, name, email: user.email };
        });
    }
    /* Set the person's own password and switch them on. Same hashing as the
       login path (bcrypt, cost 10 - AuthController.verifyPassword does exactly
       this). Note for the switch: sip-user-data-api hands users.password (this
       hash) to FreeSWITCH as the SIP secret, so the SIP secret changes here too;
       the softphone picks the new one up at its next login. */
    static accept(token, password) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const state = yield UserInviteService.inspect(token);
            if (!state.ok) {
                const message = state.state === "expired"
                    ? "This link has expired. Ask the person who added you to send a new one."
                    : state.state === "accepted"
                        ? "This link has already been used. You can log in with your password."
                        : "This link is not valid.";
                throw new UserInviteError(message, state.state === "expired" ? 410 : 404);
            }
            const check = (0, inviteToken_1.validateInvitePassword)(password, state.email);
            if (!check.ok) {
                throw new UserInviteError((_a = check.message) !== null && _a !== void 0 ? _a : "Please choose a different password.");
            }
            if (yield CommonHelper_1.default.isBreachedPassword(String(password))) {
                throw new UserInviteError("This password has been found in a data breach. Please choose a different password.");
            }
            const tokenHash = (0, inviteToken_1.hashInviteToken)(token);
            const now = new Date();
            const hashed = yield (0, bcryptjs_1.hash)(String(password), 10);
            yield database_1.sequelize.transaction((transaction) => __awaiter(this, void 0, void 0, function* () {
                /* Claim the row first; two clicks on the same link cannot both win. */
                const [claimed] = yield UserInvite_1.default.update({ accepted_at: now }, { where: { token_hash: tokenHash, accepted_at: null, expires_at: { [sequelize_1.Op.gt]: now } }, transaction });
                if (claimed !== 1) {
                    throw new UserInviteError("This link has already been used. You can log in with your password.", 404);
                }
                const invite = yield UserInvite_1.default.findOne({ where: { token_hash: tokenHash }, transaction });
                yield User_1.default.update({ password: hashed, status: "ACTIVE" }, { where: { uuid: invite.user_uuid, company_uuid: invite.company_uuid }, transaction });
                /* Any other open link for this person is now pointless. */
                yield UserInvite_1.default.update({ expires_at: now }, { where: { user_uuid: invite.user_uuid, accepted_at: null, expires_at: { [sequelize_1.Op.gt]: now } }, transaction });
            }));
            return { email: state.email, name: state.name };
        });
    }
    /* Administrator sends a fresh link to a colleague who has not accepted yet. */
    static resend(userUuid, caller, req) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            yield UserInviteService.ensureTable();
            const user = yield User_1.default.findOne({
                where: { uuid: userUuid, company_uuid: caller.company_uuid },
                attributes: ["uuid", "company_uuid", "first_name", "last_name", "email", "status"],
            });
            if (!user) {
                throw new UserInviteError("That person is not in your company.", 404);
            }
            const latest = yield UserInvite_1.default.findOne({
                where: { user_uuid: user.uuid },
                order: [["created_at", "DESC"]],
            });
            if (latest === null || latest === void 0 ? void 0 : latest.accepted_at) {
                throw new UserInviteError("This person has already chosen a password. There is nothing to resend.", 409);
            }
            if (!latest && String((_a = user.status) !== null && _a !== void 0 ? _a : "") !== "PENDING") {
                throw new UserInviteError("This person already has a password. There is nothing to resend.", 409);
            }
            const wait = (0, inviteToken_1.resendWaitSeconds)((_b = latest === null || latest === void 0 ? void 0 : latest.created_at) !== null && _b !== void 0 ? _b : null);
            if (wait > 0) {
                throw new UserInviteError(`An invite was sent a moment ago. Please wait ${wait} seconds.`, 429);
            }
            const { token, expiresAt } = yield UserInviteService.createInvite(user, caller.uuid);
            const inviter = `${(_c = caller.first_name) !== null && _c !== void 0 ? _c : ""} ${(_d = caller.last_name) !== null && _d !== void 0 ? _d : ""}`.trim() || null;
            const sent = yield UserInviteService.sendInviteEmail(user, token, req, inviter);
            return { email: user.email, expiresAt, sent };
        });
    }
    /* People in the company whose newest invite has not been accepted. Feeds
       the "Resend invite" button on the People list. */
    static pendingForCompany(companyUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            yield UserInviteService.ensureTable();
            const rows = yield UserInvite_1.default.findAll({
                where: { company_uuid: companyUuid },
                order: [["created_at", "DESC"]],
                attributes: ["user_uuid", "accepted_at", "expires_at", "created_at"],
            });
            const newestPerUser = new Map();
            for (const row of rows) {
                if (!newestPerUser.has(row.user_uuid))
                    newestPerUser.set(row.user_uuid, row);
            }
            const pendingUuids = [...newestPerUser.values()].filter((r) => !r.accepted_at).map((r) => r.user_uuid);
            if (!pendingUuids.length)
                return [];
            const users = yield User_1.default.findAll({
                where: { uuid: { [sequelize_1.Op.in]: pendingUuids }, company_uuid: companyUuid },
                attributes: ["uuid", "email", "first_name", "last_name"],
            });
            return users.map((u) => {
                const inv = newestPerUser.get(u.uuid);
                return {
                    user_uuid: u.uuid,
                    email: u.email,
                    first_name: u.first_name,
                    last_name: u.last_name,
                    sent_at: inv.created_at,
                    expires_at: inv.expires_at,
                    expired: (0, inviteToken_1.isInviteExpired)(inv.expires_at),
                };
            });
        });
    }
}
UserInviteService.TTL_HOURS = inviteToken_1.INVITE_TTL_HOURS;
exports.default = UserInviteService;
/*MCM_LOG_REDACTION_CUT b06d44a05efd*/
