"use strict";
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
exports.sendEmail = exports.liveDeps = exports.send = exports.emailStatus = exports.buildPayload = exports.providerOf = exports.normalise = exports.toHtml = exports.escapeHtml = exports.maskEmail = exports.MailNotSent = exports.TIMEOUT_MS = exports.NOTIFY_PATH = exports.NOTIFY_TYPE = exports.MARKER = void 0;
/* MCM_DEFAULT_EMAIL_ROUTE_V1 (26 Oct 2026) - default-api's sendEmail, through the route every working 695 e-mail takes.
 *
 * WHY THIS EXISTS. helpers/emailHelper.ts sendEmail POSTed to notification-api
 * /api/v1/notification/send-email, a route notification-api does not have (404 "Not found error", seen in its
 * own request log on 26 Oct 13:45). The address in the comment below it (/api/v1/send-email) would not work
 * either: that route sends with notification-api's own SENDGRID_SECRET / SENDGRID_FROM, which are empty on 695
 * (it answered 422 "Unauthorized" on 5 Sep), and its validator refuses the helper's serviceType / template_data
 * keys and any template that is not a boolean.
 *
 * WHAT HAPPENS NOW. One POST to notification-api /api/v1/notification/send - the route the sign-in code, the
 * queue alerts, the meeting mails and the purchase mails already use (all answered 202 by SendGrid in October):
 *   notification_payload.type "default_api_email", email_notification { service_type: the organisation's
 *   provider (SENDGRID unless its row says SMTP), data: { to, subject, body, template: false,
 *   template_folder: "UCAAS", and ONLY that provider's details (sendgrid_details or smtp_details) } },
 *   notification_settings { default_api_email: { email: true, socket: false, sms: false, push: false } }.
 * The organisation is the recipient's (their user row's company), else the platform's only organisation; with
 * neither, nothing is sent. notification-api answers 200 even when the provider refused, so the e-mail entry's
 * own status is read: anything but 2xx rejects, and the caller records a failure as it did before.
 * A body is required. A body that starts with a tag goes as written (HTML); any other body is plain text, escaped,
 * its line breaks made <br>. A call with only a template name (Admin > Customers "Welcome Email", template "invitation")
 * is refused here: notification-api has no such template for this route. Nothing is logged but the masked
 * address, the provider and the status.
 *
 * Plain functions with their I/O passed in, so the tests run them with nothing sent.
 */
const axios_1 = __importDefault(require("axios"));
exports.MARKER = "MCM_DEFAULT_EMAIL_ROUTE_V1";
exports.NOTIFY_TYPE = "default_api_email";
exports.NOTIFY_PATH = "/api/v1/notification/send";
exports.TIMEOUT_MS = 30000;
class MailNotSent extends Error {
    constructor(message) {
        super(message);
        this.name = "MailNotSent";
    }
}
exports.MailNotSent = MailNotSent;
const EMAIL = /^[^\s@<>()",;:\\]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;
const maskEmail = (value) => {
    const s = String(value !== null && value !== void 0 ? value : "");
    const at = s.lastIndexOf("@");
    if (at < 1)
        return "*****";
    return `${s.slice(0, 1)}***${s.slice(at)}`;
};
exports.maskEmail = maskEmail;
const escapeHtml = (v) => String(v !== null && v !== void 0 ? v : "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
exports.escapeHtml = escapeHtml;
/* A body that starts with a tag is HTML and goes as written (the scheduled-report mail escapes its own values);
   anything else is plain text: escaped, line breaks kept - so a name inside it can never become markup. */
const toHtml = (body) => /^\s*</.test(body) ? body : (0, exports.escapeHtml)(body).replace(/\r?\n/g, "<br>\n");
exports.toHtml = toHtml;
const normalise = (input) => {
    const to = typeof (input === null || input === void 0 ? void 0 : input.email) === "string" ? input.email.trim() : "";
    if (!EMAIL.test(to))
        throw new MailNotSent("not one valid e-mail address");
    const subject = typeof (input === null || input === void 0 ? void 0 : input.subject) === "string" ? input.subject.replace(/[\r\n]+/g, " ").trim() : "";
    if (!subject)
        throw new MailNotSent("no subject");
    const body = typeof (input === null || input === void 0 ? void 0 : input.body) === "string" ? input.body : "";
    if (!body.trim()) {
        const t = typeof (input === null || input === void 0 ? void 0 : input.template) === "string" && input.template ? ` (template "${input.template}")` : "";
        throw new MailNotSent(`no body${t}: notification-api sends only a written body on this route`);
    }
    return { to, subject, html: (0, exports.toHtml)(body) };
};
exports.normalise = normalise;
const providerOf = (org) => (org.email_provider === "SMTP" ? "SMTP" : "SENDGRID");
exports.providerOf = providerOf;
/* Only the chosen provider's details travel (notification-api reads no other). */
const buildPayload = (mail, org, decrypt) => __awaiter(void 0, void 0, void 0, function* () {
    const provider = (0, exports.providerOf)(org);
    const data = {
        to: mail.to,
        subject: mail.subject,
        body: mail.html,
        template: false,
        data: {},
        template_folder: "UCAAS",
    };
    if (provider === "SMTP") {
        data.smtp_details = {
            username: org.username || null,
            password: org.password ? yield decrypt(org.password) : null,
            sender_email: org.sender_email || null,
            no_reply_email: org.no_reply_email || null,
        };
    }
    else {
        data.sendgrid_details = {
            sendgrid_api_key: org.sendgrid_api_key ? yield decrypt(org.sendgrid_api_key) : null,
            sender_email: org.sender_email || null,
            no_reply_email: org.no_reply_email || null,
        };
    }
    return {
        provider,
        payload: {
            notification_payload: { type: exports.NOTIFY_TYPE, email_notification: { service_type: provider, data } },
            notification_settings: { [exports.NOTIFY_TYPE]: { email: true, socket: false, sms: false, push: false } },
        },
    };
});
exports.buildPayload = buildPayload;
/* notification-api: 200 { success, data: { message, result: [ { channel: "email", result: { status } | false } ] } } */
const emailStatus = (responseData) => {
    var _a, _b, _c, _d, _e;
    const list = (_c = (_b = (_a = responseData === null || responseData === void 0 ? void 0 : responseData.data) === null || _a === void 0 ? void 0 : _a.result) !== null && _b !== void 0 ? _b : responseData === null || responseData === void 0 ? void 0 : responseData.result) !== null && _c !== void 0 ? _c : [];
    const entry = Array.isArray(list) ? list.find((x) => x && x.channel === "email") : null;
    return String((_e = (_d = entry === null || entry === void 0 ? void 0 : entry.result) === null || _d === void 0 ? void 0 : _d.status) !== null && _e !== void 0 ? _e : "");
};
exports.emailStatus = emailStatus;
const send = (input, deps) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c;
    let to = "";
    try {
        const mail = (0, exports.normalise)(input);
        to = mail.to;
        const org = yield deps.findOrganisation(mail.to);
        if (!org)
            throw new MailNotSent("no organisation mail settings for this recipient");
        const { provider, payload } = yield (0, exports.buildPayload)(mail, org, deps.decrypt);
        const url = `http://127.0.0.1:${deps.port()}${exports.NOTIFY_PATH}`;
        const res = yield deps.post(url, payload, { timeout: exports.TIMEOUT_MS });
        const status = (0, exports.emailStatus)(res === null || res === void 0 ? void 0 : res.data);
        if (!/^2\d\d$/.test(status))
            throw new MailNotSent(`not accepted by the mail provider${status ? ` (${status})` : ""}`);
        deps.log.log(`[${exports.MARKER}] sent to ${(0, exports.maskEmail)(mail.to)} via ${provider} (${status})`);
        return { sent: true, provider, status };
    }
    catch (error) {
        const why = error instanceof MailNotSent ? error.message : `notification-api: ${(_b = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.status) !== null && _b !== void 0 ? _b : ""} ${(_c = error === null || error === void 0 ? void 0 : error.message) !== null && _c !== void 0 ? _c : error}`.trim();
        deps.log.warn(`[${exports.MARKER}] not sent to ${(0, exports.maskEmail)(to || (input === null || input === void 0 ? void 0 : input.email))}: ${why}`);
        throw error instanceof MailNotSent ? error : new MailNotSent(why);
    }
});
exports.send = send;
/* The running service's I/O. Read only: two SELECTs on the main database. */
const liveDeps = () => ({
    findOrganisation: (recipient) => __awaiter(void 0, void 0, void 0, function* () {
        const { sequelize } = require("../config/database");
        const { QueryTypes } = require("sequelize");
        const own = yield sequelize.query("SELECT DISTINCT c.website_uuid AS uuid FROM users u JOIN companies c ON c.uuid = u.company_uuid " +
            "WHERE u.email = ? AND u.deleted_at IS NULL AND c.website_uuid IS NOT NULL", { replacements: [recipient], type: QueryTypes.SELECT });
        let uuid = own.length === 1 ? own[0].uuid : null;
        if (!uuid) {
            /* website_settings.deleted_at is not a removal flag here (the model is not paranoid, and 695's one live
               organisation carries a date in it), so it is not read - as everywhere else in default-api. */
            const all = yield sequelize.query("SELECT uuid FROM website_settings LIMIT 2", { type: QueryTypes.SELECT });
            uuid = all.length === 1 ? all[0].uuid : null;
        }
        if (!uuid)
            return null;
        const rows = yield sequelize.query("SELECT email_provider, sendgrid_api_key, username, password, sender_email, no_reply_email FROM website_settings WHERE uuid = ? LIMIT 1", { replacements: [uuid], type: QueryTypes.SELECT });
        return rows[0] || null;
    }),
    decrypt: (value) => require("./CommonHelper").default.decrypt(value),
    post: (url, body, config) => axios_1.default.post(url, body, config),
    port: () => String(process.env.NOTIFICATION_PORT || 3002),
    log: console,
});
exports.liveDeps = liveDeps;
/* What helpers/emailHelper sendEmail now returns. */
const sendEmail = (input) => (0, exports.send)(input, (0, exports.liveDeps)());
exports.sendEmail = sendEmail;
