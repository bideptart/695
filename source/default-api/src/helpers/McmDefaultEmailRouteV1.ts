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
import axios from "axios";

export const MARKER = "MCM_DEFAULT_EMAIL_ROUTE_V1";
export const NOTIFY_TYPE = "default_api_email";
export const NOTIFY_PATH = "/api/v1/notification/send";
export const TIMEOUT_MS = 30000;

export interface MailInput {
  email?: unknown;
  subject?: unknown;
  body?: unknown;
  template?: unknown;
  template_data?: unknown;
  serviceType?: unknown;
}

export interface OrgMailRow {
  email_provider?: string | null;
  sendgrid_api_key?: string | null;
  username?: string | null;
  password?: string | null;
  sender_email?: string | null;
  no_reply_email?: string | null;
}

export interface Deps {
  findOrganisation: (recipient: string) => Promise<OrgMailRow | null>;
  decrypt: (value: string) => Promise<string>;
  post: (url: string, body: unknown, config: { timeout: number }) => Promise<{ status: number; data: any }>;
  port: () => string;
  log: { log: (...a: any[]) => void; warn: (...a: any[]) => void };
}

export class MailNotSent extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MailNotSent";
  }
}

const EMAIL = /^[^\s@<>()",;:\\]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

export const maskEmail = (value: unknown): string => {
  const s = String(value ?? "");
  const at = s.lastIndexOf("@");
  if (at < 1) return "*****";
  return `${s.slice(0, 1)}***${s.slice(at)}`;
};

export const escapeHtml = (v: unknown): string =>
  String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* A body that starts with a tag is HTML and goes as written (the scheduled-report mail escapes its own values);
   anything else is plain text: escaped, line breaks kept - so a name inside it can never become markup. */
export const toHtml = (body: string): string =>
  /^\s*</.test(body) ? body : escapeHtml(body).replace(/\r?\n/g, "<br>\n");

export interface Mail {
  to: string;
  subject: string;
  html: string;
}

export const normalise = (input: MailInput | null | undefined): Mail => {
  const to = typeof input?.email === "string" ? input.email.trim() : "";
  if (!EMAIL.test(to)) throw new MailNotSent("not one valid e-mail address");
  const subject = typeof input?.subject === "string" ? input.subject.replace(/[\r\n]+/g, " ").trim() : "";
  if (!subject) throw new MailNotSent("no subject");
  const body = typeof input?.body === "string" ? input.body : "";
  if (!body.trim()) {
    const t = typeof input?.template === "string" && input.template ? ` (template "${input.template}")` : "";
    throw new MailNotSent(`no body${t}: notification-api sends only a written body on this route`);
  }
  return { to, subject, html: toHtml(body) };
};

export const providerOf = (org: OrgMailRow): "SMTP" | "SENDGRID" => (org.email_provider === "SMTP" ? "SMTP" : "SENDGRID");

/* Only the chosen provider's details travel (notification-api reads no other). */
export const buildPayload = async (mail: Mail, org: OrgMailRow, decrypt: Deps["decrypt"]) => {
  const provider = providerOf(org);
  const data: Record<string, unknown> = {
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
      password: org.password ? await decrypt(org.password) : null,
      sender_email: org.sender_email || null,
      no_reply_email: org.no_reply_email || null,
    };
  } else {
    data.sendgrid_details = {
      sendgrid_api_key: org.sendgrid_api_key ? await decrypt(org.sendgrid_api_key) : null,
      sender_email: org.sender_email || null,
      no_reply_email: org.no_reply_email || null,
    };
  }
  return {
    provider,
    payload: {
      notification_payload: { type: NOTIFY_TYPE, email_notification: { service_type: provider, data } },
      notification_settings: { [NOTIFY_TYPE]: { email: true, socket: false, sms: false, push: false } },
    },
  };
};

/* notification-api: 200 { success, data: { message, result: [ { channel: "email", result: { status } | false } ] } } */
export const emailStatus = (responseData: any): string => {
  const list = responseData?.data?.result ?? responseData?.result ?? [];
  const entry = Array.isArray(list) ? list.find((x: any) => x && x.channel === "email") : null;
  return String(entry?.result?.status ?? "");
};

export const send = async (input: MailInput, deps: Deps) => {
  let to = "";
  try {
    const mail = normalise(input);
    to = mail.to;
    const org = await deps.findOrganisation(mail.to);
    if (!org) throw new MailNotSent("no organisation mail settings for this recipient");
    const { provider, payload } = await buildPayload(mail, org, deps.decrypt);
    const url = `http://127.0.0.1:${deps.port()}${NOTIFY_PATH}`;
    const res = await deps.post(url, payload, { timeout: TIMEOUT_MS });
    const status = emailStatus(res?.data);
    if (!/^2\d\d$/.test(status)) throw new MailNotSent(`not accepted by the mail provider${status ? ` (${status})` : ""}`);
    deps.log.log(`[${MARKER}] sent to ${maskEmail(mail.to)} via ${provider} (${status})`);
    return { sent: true, provider, status };
  } catch (error: any) {
    const why = error instanceof MailNotSent ? error.message : `notification-api: ${error?.response?.status ?? ""} ${error?.message ?? error}`.trim();
    deps.log.warn(`[${MARKER}] not sent to ${maskEmail(to || (input as any)?.email)}: ${why}`);
    throw error instanceof MailNotSent ? error : new MailNotSent(why);
  }
};

/* The running service's I/O. Read only: two SELECTs on the main database. */
export const liveDeps = (): Deps => ({
  findOrganisation: async (recipient: string) => {
    const { sequelize } = require("../config/database");
    const { QueryTypes } = require("sequelize");
    const own: any[] = await sequelize.query(
      "SELECT DISTINCT c.website_uuid AS uuid FROM users u JOIN companies c ON c.uuid = u.company_uuid " +
        "WHERE u.email = ? AND u.deleted_at IS NULL AND c.website_uuid IS NOT NULL",
      { replacements: [recipient], type: QueryTypes.SELECT },
    );
    let uuid = own.length === 1 ? own[0].uuid : null;
    if (!uuid) {
      /* website_settings.deleted_at is not a removal flag here (the model is not paranoid, and 695's one live
         organisation carries a date in it), so it is not read - as everywhere else in default-api. */
      const all: any[] = await sequelize.query("SELECT uuid FROM website_settings LIMIT 2", { type: QueryTypes.SELECT });
      uuid = all.length === 1 ? all[0].uuid : null;
    }
    if (!uuid) return null;
    const rows: any[] = await sequelize.query(
      "SELECT email_provider, sendgrid_api_key, username, password, sender_email, no_reply_email FROM website_settings WHERE uuid = ? LIMIT 1",
      { replacements: [uuid], type: QueryTypes.SELECT },
    );
    return rows[0] || null;
  },
  decrypt: (value: string) => require("./CommonHelper").default.decrypt(value),
  post: (url, body, config) => axios.post(url, body, config),
  port: () => String(process.env.NOTIFICATION_PORT || 3002),
  log: console,
});

/* What helpers/emailHelper sendEmail now returns. */
export const sendEmail = (input: MailInput) => send(input, liveDeps());
