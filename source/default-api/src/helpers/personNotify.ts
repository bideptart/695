/* MCM_PERSON_NOTIFY_V1
 *
 * One place that turns a person's My Account > Notifications choices into a
 * delivery, for the three events the page shows: voicemail, missed and sms.
 *
 * TypeScript mirror of default-api dist/helpers/personNotify.js (installed by
 * backend-patches/default-api/patch_notifications_person_toggles.py); the JS
 * file is the one that runs and the one the unit tests cover
 * (backend-patches/tests/person-notify.test.cjs). Keep the two in step.
 *
 * WHAT THE PAGE STORES (users.notification_settings, main database, JSON)
 *
 *   { voicemail: { email, socket, sms, push, phone },
 *     missed:    { ... }, sms: { ... }, forgot_password: { ... } }
 *
 * Flat since 3 Sep 2026; rows saved before that are wrapped one level deeper
 * ({ notification_settings: { voicemail: ... } }) and both are read here. A
 * person who never saved anything gets DEFAULT_CHOICE: e-mail + in-app on,
 * text and mobile off.
 *
 * WHAT IS SENT: one POST to notification-api (/api/v1/notification/send), which
 * fans out by the `notification_settings[type]` block it is handed - email via
 * SMTP, socket via socket-api -> socket-presence-api (found by extension +
 * domain), sms via sms-api from the platform's notification number, push to
 * the first FCM token. A channel is asked for only when chosen AND deliverable
 * (`deliveryPlan`). `sendPersonNotification` never throws at a caller.
 */
import axios from "axios";

export interface IPersonChoice {
    email: boolean;
    socket: boolean;
    sms: boolean;
    push: boolean;
    phone: string;
    saved: boolean;
}

export interface IDeliveryPlan {
    email: boolean;
    socket: boolean;
    sms: boolean;
    push: boolean;
    phone: string;
    why: string[];
}

const EVENTS = ["voicemail", "missed", "sms", "forgot_password"];
const CHANNELS = ["email", "socket", "sms", "push"];
const WRAPPER_KEY = "notification_settings";
const MAX_WRAPPER_DEPTH = 4;

export const DEFAULT_CHOICE = Object.freeze({ email: true, socket: true, sms: false, push: false });

const isPlainObject = (v: any): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

export const asFlag = (v: any): boolean => {
    if (v === true) return true;
    if (typeof v === "number") return v !== 0;
    if (typeof v !== "string") return false;
    const w = v.trim().toUpperCase();
    return w === "TRUE" || w === "YES" || w === "Y" || w === "1";
};

const parseIfString = (raw: any): any => {
    if (typeof raw !== "string") return raw;
    const t = raw.trim();
    if (!t) return null;
    try { return JSON.parse(t); } catch (e) { return raw; }
};

const isChoice = (v: any): boolean => isPlainObject(v) && (CHANNELS.some((c) => v[c] !== undefined) || v.phone !== undefined);

const unwrap = (raw: any): any => {
    let node = raw;
    for (let depth = 0; depth < MAX_WRAPPER_DEPTH; depth += 1) {
        if (!isPlainObject(node)) return node;
        if (EVENTS.some((e) => isChoice(node[e]))) return node;
        if (node[WRAPPER_KEY] === undefined) return node;
        node = parseIfString(node[WRAPPER_KEY]);
    }
    return node;
};

/** The person's choice for one event; `saved` false when the defaults are in force. */
export const personChoice = (rawSettings: any, type: string): IPersonChoice => {
    const node = unwrap(parseIfString(rawSettings));
    const entry = isPlainObject(node) ? parseIfString(node[type]) : null;
    if (!isChoice(entry)) {
        return { ...DEFAULT_CHOICE, phone: "", saved: false };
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

/** Digits only, at least 8 of them, or nothing. */
export const cleanPhone = (v: any): string => {
    const digits = String(v || "").replace(/[^\d]/g, "");
    return digits.length >= 8 ? digits : "";
};

/** Chosen AND deliverable. `why` lists what was dropped, for the log line. */
export const deliveryPlan = (
    choice: IPersonChoice,
    ctx: { email?: string | null; extension?: string | null; accountPhone?: string | null; hasDevice?: boolean },
): IDeliveryPlan => {
    const c = ctx || {};
    const why: string[] = [];
    const address = String(c.email || "").trim();
    const phone = cleanPhone(choice.phone) || cleanPhone(c.accountPhone);
    const plan: IDeliveryPlan = { email: false, socket: false, sms: false, push: false, phone: "", why };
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
    return plan;
};

/** "<db_name minus mcm_>.mycountrymobile.com" - the socket session key and sip domain. */
export const tenantDomain = (dbName: string | null | undefined, suffix?: string): string => {
    const base = String(dbName || "").replace(/^mcm_/, "");
    const raw = suffix === undefined ? (process.env.DOMAIN_SUFFIX || "@mycountrymobile.com") : suffix;
    const tail = String(raw || "").replace("@", ".");
    return base ? base + (tail.startsWith(".") ? tail : "." + tail) : "";
};

export const escapeHtml = (v: any): string => String(v || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const preview = (text: any, n?: number): string => {
    const one = String(text || "").replace(/\s+/g, " ").trim();
    const limit = n || 160;
    return one.length > limit ? one.slice(0, limit - 1) + "…" : one;
};

/** The payload socket-presence-api's notificationSend reads (extension, type, domain, from, time required). */
export const socketData = (p: Record<string, any>) => ({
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

export interface ISendArgs {
    type: "voicemail" | "missed" | "sms";
    plan: IDeliveryPlan;
    /** the person's account e-mail - how sendNotification finds them */
    to: string;
    companyUuid?: string | null;
    email?: { subject: string; html: string };
    socket?: Record<string, any>;
    sms?: { body: string };
    push?: { title: string; body: string; user: { uuid: string; devices: Array<{ device_token: string; device_type?: string }> } };
}

export interface ISendTransport {
    sendNotification?: (requested: any, email: string, res: any, req: any, companyUuid: string | null) => Promise<any>;
    post?: (url: string, body: any, opts: any) => Promise<any>;
}

/**
 * E-mail, in-app and text go through SmsController.sendNotification - the path
 * every working platform e-mail (OTP, invites, forgot-password) already takes:
 * it mails with the company's website record's provider and key (SendGrid for
 * My Country Mobile) under the UCAAS template folder. The plain
 * `service_type: SMTP` call the voicemail sender used until 15 Sep 2026 hit
 * notification-api's env SMTP login, which Gmail refuses (535), while
 * notification-api still answered 200. Mobile push goes straight to
 * notification-api's FCM leg (sendNotification has it commented out), only
 * when a device token exists. Resolves to a one-line summary; never rejects.
 */
export const sendPersonNotification = async (a: ISendArgs, transport?: ISendTransport): Promise<string> => {
    const plan = a.plan || ({} as IDeliveryPlan);
    const on = { email: !!plan.email && !!a.email, socket: !!plan.socket && !!a.socket, sms: !!plan.sms && !!a.sms, push: !!plan.push && !!a.push };
    const summary = () => `email=${on.email ? "yes" : "no"} socket=${on.socket ? "yes" : "no"} sms=${on.sms ? "yes" : "no"} push=${on.push ? "yes" : "no"}`;
    if (!on.email && !on.socket && !on.sms && !on.push) return summary() + " (nothing to send)";
    const t = transport || {};
    const notes: string[] = [];

    if (on.email || on.socket || on.sms) {
        try {
            // Lazy: SmsController imports this helper, so a top-level import would be a cycle.
            const sendNotification = t.sendNotification || (await import("@/controllers/SmsController")).SmsController.sendNotification;
            const settings: Record<string, any> = {};
            settings[a.type] = { email: on.email, socket: on.socket, sms: on.sms, push: false };
            const requested = {
                type: a.type,
                email_notification: on.email ? { subject: a.email!.subject, body: a.email!.html, template: false } : null,
                socket_notification: on.socket ? { service_type: "SOCKET", data: a.socket } : null,
                sms_notification: on.sms ? { service_type: "DIDWW", data: { to: plan.phone, body: a.sms!.body } } : null,
                notification_settings: settings,
            };
            const results = await sendNotification(requested, a.to, null, null, a.companyUuid || null);
            const delivered = Array.isArray(results) ? results.map((r: any) => r && r.channel).filter(Boolean) : [];
            /* EmailService returns false when the provider refused, or
               { status: "202", body } (a string) when it accepted. */
            const mail = Array.isArray(results) ? results.find((r: any) => r && r.channel === "email") : null;
            const mailStatus = mail && mail.result && mail.result.status !== undefined ? Number(mail.result.status) : NaN;
            if (on.email && mail && (mail.result === false || (!isNaN(mailStatus) && mailStatus >= 400))) {
                notes.push("email leg reported failure");
            }
            notes.push(delivered.length ? `delivered=${delivered.join(",")}` : "no channel reported back");
        } catch (e: any) {
            const detail = e?.response?.data?.message || (e?.response?.data ? JSON.stringify(e.response.data).slice(0, 160) : "") || e?.message || String(e);
            notes.push(`FAILED: ${String(detail).slice(0, 200)}`);
        }
    }

    if (on.push) {
        try {
            const post = t.post || axios.post;
            await post(NOTIFY_URL(), {
                notification_payload: {
                    type: a.type,
                    device_notification: { service_type: "FIREBASE", data: { title: a.push!.title, body: a.push!.body, type: a.type, user: a.push!.user } },
                },
                notification_settings: { [a.type]: { email: false, socket: false, sms: false, push: true } },
            }, { timeout: 30000 });
            notes.push("push posted");
        } catch (e: any) {
            notes.push(`push FAILED: ${String(e?.message || e).slice(0, 120)}`);
        }
    }
    return summary() + (notes.length ? " " + notes.join(" ") : "");
};
