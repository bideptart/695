"use strict";
/* The invite e-mail: the branded template's variables, and a plain-HTML
 * fallback body.
 *
 * First choice is the named notification-api template INVITE_LINK
 * (notification-api src/templates/ucaas/inviteLink.html), rendered by
 * notification-api with the variables from buildInviteTemplateData() plus the
 * logo / colours / footer it adds for every mail. If the notification-api on
 * the box does not have that template yet, it answers 200 with the e-mail
 * channel's result `false` (EmailService catches "Email template not found"
 * and returns false; it never throws) - inviteEmailWent() reads that answer,
 * and the sender falls back to `template: false` with buildInviteEmailHtml()
 * as the body, which every build sends as-is. The invite never fails to send
 * because a template is missing.
 *
 * Both carry the person's name, who invited them, the company, the link and
 * how long it lasts - and nothing else. No password, no extension, no e-mail
 * address. Pure: tests cover the variables, the escaping and the fallback
 * decision.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.inviteEmailWent = exports.buildInviteTemplateData = exports.buildInviteEmailHtml = exports.inviteEmailSubject = exports.INVITE_TEMPLATE_NAME = void 0;
/* The `body` notification-api turns into a template file name
   (INVITE_LINK -> inviteLink.html via CommonHelper.toCamelCase). */
exports.INVITE_TEMPLATE_NAME = "INVITE_LINK";
const escapeHtml = (value) => String(value !== null && value !== void 0 ? value : "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
const escapeAttr = (value) => escapeHtml(value);
const inviteEmailSubject = (companyName, projectName) => {
    const where = String(companyName !== null && companyName !== void 0 ? companyName : "").trim() || String(projectName !== null && projectName !== void 0 ? projectName : "").trim();
    return where ? `You have been invited to join ${where}` : "You have been invited";
};
exports.inviteEmailSubject = inviteEmailSubject;
const buildInviteEmailHtml = (input) => {
    var _a, _b, _c, _d;
    const name = escapeHtml(String((_a = input.name) !== null && _a !== void 0 ? _a : "").trim() || "there");
    const inviter = String((_b = input.inviterName) !== null && _b !== void 0 ? _b : "").trim();
    const company = String((_c = input.companyName) !== null && _c !== void 0 ? _c : "").trim();
    const project = String((_d = input.projectName) !== null && _d !== void 0 ? _d : "").trim();
    const where = company || project;
    const days = Math.max(1, Math.round(Number(input.hours) / 24));
    const link = escapeAttr(input.link);
    const opening = inviter
        ? `${escapeHtml(inviter)} has added you to ${escapeHtml(where || "the team")}.`
        : `You have been added to ${escapeHtml(where || "the team")}.`;
    return [
        `<!DOCTYPE html>`,
        `<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" />`,
        `<title>${escapeHtml((0, exports.inviteEmailSubject)(company, project))}</title></head>`,
        `<body style="margin:0;padding:0;background-color:#f3f6fa;font-family:Arial,Helvetica,sans-serif;">`,
        `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f3f6fa;">`,
        `<tr><td align="center" style="padding:28px 12px;">`,
        `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #dbe4ee;border-radius:12px;">`,
        `<tr><td style="padding:28px 32px 8px 32px;font-size:18px;line-height:28px;font-weight:700;color:#111827;">Hello ${name},</td></tr>`,
        `<tr><td style="padding:0 32px 16px 32px;font-size:15px;line-height:24px;color:#374151;">${opening} To get started, choose your own password.</td></tr>`,
        `<tr><td align="center" style="padding:8px 32px 20px 32px;">`,
        `<a href="${link}" style="display:inline-block;padding:14px 22px;border-radius:8px;background:#1d6fe8;color:#ffffff;font-size:16px;font-weight:700;text-decoration:none;">Choose my password</a>`,
        `</td></tr>`,
        `<tr><td style="padding:0 32px 8px 32px;font-size:14px;line-height:22px;color:#4b5563;">This link works for ${days} day${days === 1 ? "" : "s"}. After that, ask the person who added you to send a new one.</td></tr>`,
        `<tr><td style="padding:0 32px 8px 32px;font-size:13px;line-height:20px;color:#6b7280;">If the button does not work, copy this address into your browser:<br /><a href="${link}" style="color:#1d6fe8;word-break:break-all;">${link}</a></td></tr>`,
        `<tr><td style="padding:12px 32px 28px 32px;font-size:13px;line-height:20px;color:#6b7280;">If you were not expecting this, you can ignore this e-mail. Nothing changes until you choose a password.</td></tr>`,
        `</table></td></tr></table></body></html>`,
    ].join("");
};
exports.buildInviteEmailHtml = buildInviteEmailHtml;
const buildInviteTemplateData = (input) => {
    var _a, _b, _c, _d, _e;
    return ({
        name: String((_a = input.name) !== null && _a !== void 0 ? _a : "").trim() || "there",
        inviter_name: String((_b = input.inviterName) !== null && _b !== void 0 ? _b : "").trim(),
        company_name: String((_c = input.companyName) !== null && _c !== void 0 ? _c : "").trim() || String((_d = input.projectName) !== null && _d !== void 0 ? _d : "").trim(),
        invite_link: String((_e = input.link) !== null && _e !== void 0 ? _e : ""),
        ttl_days: Math.max(1, Math.round(Number(input.hours) / 24)),
    });
};
exports.buildInviteTemplateData = buildInviteTemplateData;
/* Did the e-mail channel go? `result` is what SmsController.sendNotification
   returns: notification-api's `data.result`, an array of
   `{ channel: "email" | "socket" | "sms" | "push", result }`. For e-mail,
   `result` is `{ status, body }` on success (status 200 from SMTP, "202" as a
   string from SendGrid) and `false` on any failure - including a template
   file notification-api does not have. Anything else (no array, no e-mail
   entry, a non-2xx status) counts as "did not go". */
const inviteEmailWent = (result) => {
    if (!Array.isArray(result))
        return false;
    const email = result.find((entry) => entry && entry.channel === "email");
    if (!email || !email.result || typeof email.result !== "object")
        return false;
    const status = Number(email.result.status);
    return Number.isFinite(status) && status >= 200 && status < 300;
};
exports.inviteEmailWent = inviteEmailWent;
