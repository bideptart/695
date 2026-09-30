"use strict";
/* MCM_PERSON_NOTIFY_V1
 *
 * One place that turns a person's My Account > Notifications choices into a
 * delivery, for the three events the page shows: voicemail, missed and sms.
 *
 * WHAT THE PAGE STORES (users.notification_settings, main database, JSON)
 *
 *   { voicemail: { email, socket, sms, push, phone },
 *     missed:    { ... }, sms: { ... }, forgot_password: { ... } }
 *
 * The shape is flat since 3 Sep 2026. Rows saved before that are wrapped one
 * level deeper ({ notification_settings: { voicemail: ... } }) and a few people
 * still carry that; both are read here. A person who never saved anything gets
 * DEFAULT_CHOICE: email + in-app on, text and mobile off - what "no preference"
 * has meant on this platform since the voicemail e-mail first shipped.
 *
 * WHAT IS SENT
 *
 * E-mail, in-app and text go through SmsController.sendNotification - the path
 * every platform e-mail that works (OTP, invites, forgot-password) already
 * takes. It resolves the company's website record and mails with THAT
 * provider and key (SendGrid for My Country Mobile; SMTP where a record says
 * so) under the UCAAS template folder, then posts ONE request to
 * notification-api (/api/v1/notification/send), which fans out by the
 * `notification_settings[type]` block it is handed:
 *   email  -> the website's provider (SendGrid / SMTP)
 *   socket -> socket-api "notification-send" -> NATS user.notification.send ->
 *             socket-presence-api stores it and nudges the person's open tabs
 *             (it finds them by `extension` + `domain`, so both are required)
 *   sms    -> sms-api "sms/send-notification-didww" from the platform's
 *             notification number (SMS_NOTIFICATION_FROM), body only
 * Mobile push goes straight to notification-api's FCM leg (sendNotification
 * has that leg commented out), only when a device token exists.
 *
 * Why not the plain `service_type: SMTP` call the voicemail sender made until
 * 15 Sep 2026: that hits notification-api's env SMTP login, which Gmail
 * refuses ("535 Username and Password not accepted"); notification-api still
 * answers 200 and logs "SMTP email response: false", so the caller believed
 * it had mailed. Four such "sends" in the log, none delivered.
 *
 * A channel is only asked for when the person chose it AND it can be delivered
 * (an address for email, a number for sms, a device token for push). That is
 * `deliveryPlan`, and the block sent to notification-api is exactly that plan,
 * never the raw column - so a stale "push: true" with no device costs nothing
 * but a warning line.
 *
 * Nothing in here throws at a caller: `sendPersonNotification` resolves to a
 * one-line summary either way, so a mail server hiccup can never fail a
 * voicemail, an inbound text or a CDR row. The pure functions have no I/O and
 * are covered by backend-patches/tests/person-notify.test.cjs.
 *
 * Same file, byte for byte, as default-api dist/helpers/personNotify.js (installed
 * by patch_notifications_person_toggles.py) and the TypeScript mirror in
 * mcm-repos/default-api/src/helpers/personNotify.ts.
 */

const EVENTS = ["voicemail", "missed", "sms", "forgot_password"];
const CHANNELS = ["email", "socket", "sms", "push"];
const WRAPPER_KEY = "notification_settings";
const MAX_WRAPPER_DEPTH = 4;

/* The rule for a person who never opened the page. */
const DEFAULT_CHOICE = Object.freeze({ email: true, socket: true, sms: false, push: false });

const isPlainObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/* true / "true" / "YES" / "Y" / "1" / 1 mean on; everything else is off. */
const asFlag = (v) => {
    if (v === true) return true;
    if (typeof v === "number") return v !== 0;
    if (typeof v !== "string") return false;
    const w = v.trim().toUpperCase();
    return w === "TRUE" || w === "YES" || w === "Y" || w === "1";
};

const parseIfString = (raw) => {
    if (typeof raw !== "string") return raw;
    const t = raw.trim();
    if (!t) return null;
    try { return JSON.parse(t); } catch (e) { return raw; }
};

const isChoice = (v) => isPlainObject(v) && (CHANNELS.some((c) => v[c] !== undefined) || v.phone !== undefined);

/* Peel the pre-3-Sep wrapper(s) until an event key is visible. */
const unwrap = (raw) => {
    let node = raw;
    for (let depth = 0; depth < MAX_WRAPPER_DEPTH; depth += 1) {
        if (!isPlainObject(node)) return node;
        if (EVENTS.some((e) => isChoice(node[e]))) return node;
        if (node[WRAPPER_KEY] === undefined) return node;
        node = parseIfString(node[WRAPPER_KEY]);
    }
    return node;
};

/**
 * The person's choice for one event, every channel a boolean, the phone as text.
 *   { email, socket, sms, push, phone, saved }
 * `saved` is false when the person never chose anything for this event (the
 * defaults are in force) - it is written to the log line so a default delivery
 * is distinguishable from a chosen one.
 */
const personChoice = (rawSettings, type) => {
    const node = unwrap(parseIfString(rawSettings));
    const entry = isPlainObject(node) ? parseIfString(node[type]) : null;
    if (!isChoice(entry)) {
        return Object.assign({}, DEFAULT_CHOICE, { phone: "", saved: false });
    }
    return {
        email: asFlag(entry.email),
        socket: asFlag(entry.socket),
        sms: asFlag(entry.sms),
        push: asFlag(entry.push),
        phone: entry.phone === undefined || entry.phone === null ? "" : String(entry.phone).trim(),
        saved: true,
    };
};

/* A phone number as the SMS sender wants it: digits only, at least 8 of them. */
const cleanPhone = (v) => {
    const digits = String(v || "").replace(/[^\d]/g, "");
    return digits.length >= 8 ? digits : "";
};

/**
 * Which channels to actually ask for: the person's choice, gated by whether the
 * channel can be delivered at all.
 *   email  needs an address           (the person's account e-mail)
 *   socket needs an extension         (socket-presence finds the tabs by it)
 *   sms    needs a number             (the one typed on the page for this event,
 *                                      else the account phone)
 *   push   needs a device token
 * Returns { email, socket, sms, push, phone, why[] } - `why` says what was
 * dropped and why, for the log line.
 */
const deliveryPlan = (choice, ctx) => {
    const c = ctx || {};
    const why = [];
    const address = String(c.email || "").trim();
    const phone = cleanPhone(choice.phone) || cleanPhone(c.accountPhone);
    const plan = { email: false, socket: false, sms: false, push: false, phone: "" };
    if (choice.email) {
        if (address) plan.email = true; else why.push("email chosen but the person has no address");
    }
    if (choice.socket) {
        if (String(c.extension || "").trim()) plan.socket = true; else why.push("in-app chosen but the person has no extension");
    }
    if (choice.sms) {
        if (phone) { plan.sms = true; plan.phone = phone; } else why.push("text chosen but no number to text");
    }
    if (choice.push) {
        if (c.hasDevice) plan.push = true; else why.push("mobile chosen but no registered device");
    }
    return Object.assign(plan, { why });
};

/* The socket-presence session key for a tenant: "<db_name minus mcm_>" plus the
   domain suffix the login response uses (DOMAIN_SUFFIX, "@" read as "."). Same
   value AuthController hands the browser as sip_credentials.domain and
   cdr-ingest uses as the tenant room. */
const tenantDomain = (dbName, suffix) => {
    const base = String(dbName || "").replace(/^mcm_/, "");
    const raw = suffix === undefined ? (process.env.DOMAIN_SUFFIX || "@mycountrymobile.com") : suffix;
    const tail = String(raw || "").replace("@", ".");
    return base ? base + (tail.startsWith(".") ? tail : "." + tail) : "";
};

const escapeHtml = (v) => String(v || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* The first `n` characters of a text, on one line, with an ellipsis when cut. */
const preview = (text, n) => {
    const one = String(text || "").replace(/\s+/g, " ").trim();
    const limit = n || 160;
    return one.length > limit ? one.slice(0, limit - 1) + "…" : one;
};

/**
 * The in-app payload socket-presence-api's notificationSend reads. It refuses
 * anything without extension, type, domain, from and time; "missedcall",
 * "voicemail" and "sms" are the `type` words it knows and writes a line for.
 */
const socketData = (p) => ({
    domain: String(p.domain || ""),
    type: String(p.type || ""),
    value: String(p.value || ""),
    from: String(p.from || "").trim(),
    name: String(p.name || ""),
    didNumber: String(p.did || "").trim(),
    didName: String(p.didName || ""),
    time: p.time ? new Date(p.time).toISOString() : new Date().toISOString(),
    duration: p.duration === undefined || p.duration === null ? "" : String(p.duration),
    vmFile: String(p.vmFile || ""),
    accountCode: String(p.userUuid || ""),
    tenant_uuid: String(p.companyUuid || ""),
    extension: String(p.extension || ""),
    call_id: String(p.callId || ""),
    message: p.message === undefined ? undefined : String(p.message),
    persist: true,
});

const NOTIFY_URL = () => `http://127.0.0.1:${process.env.NOTIFICATION_PORT || 3002}/api/v1/notification/send`;

/**
 * Post one notification for a person.
 *   type      "voicemail" | "missed" | "sms"
 *   plan      from deliveryPlan()
 *   to        the person's account e-mail (how sendNotification finds them)
 *   companyUuid
 *   email     { subject, html }                      used when plan.email
 *   socket    from socketData()                       used when plan.socket
 *   sms       { body }  (to = plan.phone)             used when plan.sms
 *   push      { title, body, user:{uuid,devices:[{device_token,device_type}]} }
 *
 * E-MAIL, IN-APP AND TEXT go through SmsController.sendNotification, the path
 * every working platform e-mail (OTP, invites, forgot-password) already takes:
 * it resolves the company's website record and mails with THAT provider and
 * key (SendGrid or SMTP, per the record) under the UCAAS template folder. The
 * plain `service_type: SMTP` call the voicemail sender used until 15 Sep hit
 * notification-api's env SMTP login, which Gmail refuses ("535 Username and
 * Password not accepted") - so notification-api answered 200, logged "SMTP
 * email response: false", and the caller believed it had mailed. It had not.
 *
 * MOBILE goes straight to notification-api's FCM leg (sendNotification has
 * that leg commented out), only when a device token exists.
 *
 * `transport` is injectable for tests: { sendNotification, post }.
 * Resolves to "email=yes socket=no sms=no push=no" style text; never rejects.
 */
const sendPersonNotification = async (args, transport) => {
    const a = args || {};
    const plan = a.plan || {};
    const on = { email: !!plan.email && !!a.email, socket: !!plan.socket && !!a.socket, sms: !!plan.sms && !!a.sms, push: !!plan.push && !!a.push };
    const summary = () => `email=${on.email ? "yes" : "no"} socket=${on.socket ? "yes" : "no"} sms=${on.sms ? "yes" : "no"} push=${on.push ? "yes" : "no"}`;
    if (!on.email && !on.socket && !on.sms && !on.push) return summary() + " (nothing to send)";
    const t = transport || {};
    const notes = [];

    if (on.email || on.socket || on.sms) {
        try {
            const sendNotification = t.sendNotification || require("../controllers/SmsController").SmsController.sendNotification;
            const settings = {};
            settings[a.type] = { email: on.email, socket: on.socket, sms: on.sms, push: false };
            const requested = {
                type: a.type,
                email_notification: on.email ? { subject: a.email.subject, body: a.email.html, template: false } : null,
                socket_notification: on.socket ? { service_type: "SOCKET", data: a.socket } : null,
                sms_notification: on.sms ? { service_type: "DIDWW", data: { to: plan.phone, body: a.sms.body } } : null,
                notification_settings: settings,
            };
            const results = await sendNotification(requested, a.to, null, null, a.companyUuid || null);
            const delivered = Array.isArray(results) ? results.map((r) => r && r.channel).filter(Boolean) : [];
            /* notification-api answers 200 whatever the mail server said; the
               e-mail leg's own result is what says whether it left. */
            /* EmailService returns false when the provider refused, or
               { status: "202", body } (a string) when it accepted. */
            const mail = Array.isArray(results) ? results.find((r) => r && r.channel === "email") : null;
            const mailStatus = mail && mail.result && mail.result.status !== undefined ? Number(mail.result.status) : NaN;
            if (on.email && mail && (mail.result === false || (!isNaN(mailStatus) && mailStatus >= 400))) {
                notes.push("email leg reported failure");
            }
            notes.push(delivered.length ? `delivered=${delivered.join(",")}` : "no channel reported back");
        } catch (e) {
            const detail = (e && e.response && e.response.data && (e.response.data.message || JSON.stringify(e.response.data).slice(0, 160))) || (e && e.message) || String(e);
            notes.push(`FAILED: ${String(detail).slice(0, 200)}`);
        }
    }

    if (on.push) {
        try {
            const post = t.post || require("axios").post;
            await post(NOTIFY_URL(), {
                notification_payload: {
                    type: a.type,
                    device_notification: { service_type: "FIREBASE", data: { title: a.push.title, body: a.push.body, type: a.type, user: a.push.user } },
                },
                notification_settings: { [a.type]: { email: false, socket: false, sms: false, push: true } },
            }, { timeout: 30000 });
            notes.push("push posted");
        } catch (e) {
            notes.push(`push FAILED: ${String((e && e.message) || e).slice(0, 120)}`);
        }
    }
    return summary() + (notes.length ? " " + notes.join(" ") : "");
};

module.exports = {
    DEFAULT_CHOICE,
    personChoice,
    deliveryPlan,
    tenantDomain,
    socketData,
    sendPersonNotification,
    escapeHtml,
    preview,
    cleanPhone,
    asFlag,
};
