"use strict";
/* number-purchase-script-104-131 - one sender for the purchase emails (approval code, receipt).
 * Same channel and organisation mail settings as the sign-in code: notification-api
 * /api/v1/notification/send with the organisation's provider (SendGrid or SMTP) and its own
 * credentials. The recipient is fixed here and never taken from a request. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.send = exports.escapeHtml = exports.APPROVER_EMAIL = void 0;
const axios = require("axios");

const APPROVER_EMAIL = "admin@ucaas.co.in";
exports.APPROVER_EMAIL = APPROVER_EMAIL;
const escapeHtml = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
exports.escapeHtml = escapeHtml;

/** Sends to APPROVER_EMAIL. Throws unless the mail provider accepted it (2xx). */
const send = async (orgId, subject, html, type = "super_admin_purchase") => {
    if (!orgId) throw new Error("Organisation missing.");
    const Organisation = require("../models/Admin/Organisation").default;
    const CommonHelper = require("./CommonHelper").default;
    const org = await Organisation.findOne({ where: { uuid: orgId }, attributes: ["email_provider", "sendgrid_api_key", "username", "password", "sender_email", "no_reply_email"], raw: true });
    if (!org) throw new Error("Organisation not found.");
    const provider = org.email_provider === "SMTP" ? "SMTP" : "SENDGRID";
    const payload = {
        notification_payload: {
            type,
            email_notification: {
                service_type: provider,
                data: {
                    to: APPROVER_EMAIL,
                    subject,
                    body: html,
                    template_folder: "UCAAS",
                    smtp_details: { username: org.username || null, password: org.password ? await CommonHelper.decrypt(org.password) : null, sender_email: org.sender_email || null, no_reply_email: org.no_reply_email || null },
                    sendgrid_details: { sendgrid_api_key: org.sendgrid_api_key ? await CommonHelper.decrypt(org.sendgrid_api_key) : null, sender_email: org.sender_email || null, no_reply_email: org.no_reply_email || null },
                },
            },
        },
        notification_settings: { [type]: { email: true, socket: false, sms: false, push: false } },
    };
    const res = await axios.post(`http://127.0.0.1:${process.env.NOTIFICATION_PORT || 3002}/api/v1/notification/send`, payload, { timeout: 30000 });
    /* notification-api answers 200 even when the channel failed; the email entry carries the provider status */
    const body = res && res.data;
    const list = (body && body.data && body.data.result) || (body && body.result) || [];
    const email = Array.isArray(list) ? list.find((x) => x && x.channel === "email") : null;
    const status = String((email && email.result && email.result.status) || "");
    if (!/^2\d\d$/.test(status)) throw new Error(`Email not accepted by the mail provider${status ? ` (${status})` : ""}.`);
};
exports.send = send;
