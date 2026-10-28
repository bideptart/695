"use strict";
/* Plan-expiry notices by e-mail. Installed as dist/helpers/licensing/notices.js.

   Rows are written by the lifecycle job (licensing_notices, one per company,
   kind and day - the unique key). This module SENDS the unsent ones when
   LICENSING_NOTICES_EMAIL=on (default OFF), through the platform's EXISTING
   mail path: SmsController.sendNotification({ email_notification: { subject,
   body, template:false } }, email, null, null, company_uuid) - the same call the
   number-purchase failure mail and checkPlanExpiry use (the company's own
   organisation settings: sender, SendGrid/SMTP, branding). No new mail setup;
   no key, address list or body is logged.

   Recipients: the Account Owner and the Location Admins (resolved roles ADMIN
   and MANAGER) who are ACTIVE and have an e-mail. Sent rows get sent_at; a
   failure leaves the row unsent (attempts + 1) and it is retried on the next
   run; nothing here can block or undo a lifecycle move. */

const on = () => String(process.env.LICENSING_NOTICES_EMAIL || "").trim().toLowerCase() === "on";
const MAX_ATTEMPTS = 10;

const esc = (v) => String(v === null || v === undefined ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtDay = (iso) => {
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
};

/** Subject and plain lines for one notice. ctx = { orgName, dueDate, nextOn, nextState } */
function compose(kind, ctx) {
  const org = ctx.orgName || "your organization";
  const due = ctx.dueDate ? fmtDay(ctx.dueDate) : "";
  const next = ctx.nextOn ? fmtDay(ctx.nextOn) : "";
  const pay = "Open Admin settings › Licensing and press Renew now, or add funds under Billing › Credit & payment.";
  const T = {
    renewal_due: [`Your subscription renews on ${due}`, [`The subscription of ${org} renews on ${due}.`, "Make sure the card on file is current or that your credits cover the renewal, so nothing is interrupted.", pay]],
    past_due: [`Payment needed: the renewal of ${due} is past due`, [`We could not take the renewal of ${org} that was due on ${due}.`, "Everything keeps working for now.", next ? `If it is still unpaid on ${next}, outgoing calls, new users, buying numbers and campaigns will be paused.` : "", pay]],
    restricted: [`Your account is restricted until payment`, [`The renewal of ${org} due on ${due} is still unpaid.`, "Incoming calls and voicemail keep working; outgoing calls, new users, buying numbers and campaigns are paused.", next ? `On ${next} the account will be suspended.` : "", pay]],
    suspended: [`Your account is suspended`, [`The renewal of ${org} due on ${due} has not been paid, so the account is suspended.`, "Users cannot sign in and the lines tell callers the service is suspended. Your users and numbers are kept.", "An administrator can still sign in to pay; paying restores everything in one step.", pay]],
    closed_export_offered: [`Your account is closed`, [`The account of ${org} has been closed after the unpaid renewal of ${due}.`, "Your numbers are held for you and you can ask for an export of your data.", "Contact support to reopen the account or to port your numbers."]],
    final_release_notice: [`Final notice: your numbers will be released`, [`The account of ${org} has been closed since the unpaid renewal of ${due}.`, next ? `Unless it is paid or a port-out is requested, its phone numbers will be released on or after ${next}.` : "Unless it is paid or a port-out is requested, its phone numbers will be released.", "A released number cannot be recovered. Contact support now to keep or port your numbers."]],
    trial_ended: [`Your free trial has ended`, [`The free trial of ${org} has ended and calling has stopped.`, "Buy a plan to carry on: open Admin settings › Licensing and press Renew now."]],
  }[kind];
  if (!T) return null;
  const lines = T[1].filter(Boolean);
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1f2937">${lines.map((l) => `<p>${esc(l)}</p>`).join("")}</div>`;
  return { subject: T[0], lines, html };
}

/** The existing platform mail call. Returns normally on success. */
function createPlatformMailer(deps = {}) {
  const sms = deps.SmsController || (() => require("../../controllers/SmsController").SmsController);
  return {
    async send({ companyUuid, to, subject, html }) {
      const S = typeof sms === "function" && !sms.sendNotification ? sms() : sms;
      const r = await S.sendNotification({ type: "licensing_notice", email_notification: { subject, body: html, template: false } }, to, null, null, companyUuid);
      if (r === false || (r && r.success === false)) throw new Error("mail not accepted");
      return true;
    },
  };
}

/** Sends every unsent notice of every company. Never throws. */
async function sendPending({ store, mailer, orgIds, contextFor, log = () => {} }) {
  const out = { sent: 0, failed: 0, skipped: 0 };
  for (const orgId of orgIds) {
    let rows;
    try { rows = await store.listUnsentNotices(orgId, MAX_ATTEMPTS); } catch (e) { log(`[licensing notices] ${orgId}: could not read (${e && e.message})`); continue; }
    if (!rows.length) continue;
    let ctx;
    let recipients;
    try {
      ctx = await contextFor(orgId);
      recipients = (await store.listPeople(orgId)).filter((p) => (p.role === "ADMIN" || p.role === "MANAGER") && p.email && (!p.status || p.status === "ACTIVE")).map((p) => p.email);
    } catch (e) { log(`[licensing notices] ${orgId}: no context (${e && e.message})`); continue; }
    for (const n of rows) {
      const msg = compose(n.kind, Object.assign({}, ctx, { dueDate: ctx.dueDate }));
      if (!msg || !recipients.length) {
        await store.markNotice(orgId, n, { sentAt: new Date().toISOString(), error: !msg ? "no template" : "no recipient" });
        out.skipped++;
        continue;
      }
      let failed = 0;
      for (const to of Array.from(new Set(recipients))) {
        try { await mailer.send({ companyUuid: orgId, to, subject: msg.subject, html: msg.html }); } catch (e) { failed++; }
      }
      if (failed === 0) { await store.markNotice(orgId, n, { sentAt: new Date().toISOString() }); out.sent++; }
      else { await store.markNotice(orgId, n, { error: `${failed} of ${recipients.length} not sent` }); out.failed++; }
    }
  }
  if (out.sent || out.failed || out.skipped) log(`[licensing notices] sent ${out.sent}, failed ${out.failed} (retried next run), skipped ${out.skipped}`);
  return out;
}

module.exports = { on, compose, createPlatformMailer, sendPending, MAX_ATTEMPTS };
