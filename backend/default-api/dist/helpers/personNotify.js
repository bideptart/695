"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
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
exports.sendPersonNotification = exports.socketData = exports.preview = exports.escapeHtml = exports.tenantDomain = exports.deliveryPlan = exports.cleanPhone = exports.personChoice = exports.asFlag = exports.DEFAULT_CHOICE = void 0;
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
const axios_1 = __importDefault(require("axios"));
const EVENTS = ["voicemail", "missed", "sms", "forgot_password"];
const CHANNELS = ["email", "socket", "sms", "push"];
const WRAPPER_KEY = "notification_settings";
const MAX_WRAPPER_DEPTH = 4;
exports.DEFAULT_CHOICE = Object.freeze({ email: true, socket: true, sms: false, push: false });
const isPlainObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const asFlag = (v) => {
    if (v === true)
        return true;
    if (typeof v === "number")
        return v !== 0;
    if (typeof v !== "string")
        return false;
    const w = v.trim().toUpperCase();
    return w === "TRUE" || w === "YES" || w === "Y" || w === "1";
};
exports.asFlag = asFlag;
const parseIfString = (raw) => {
    if (typeof raw !== "string")
        return raw;
    const t = raw.trim();
    if (!t)
        return null;
    try {
        return JSON.parse(t);
    }
    catch (e) {
        return raw;
    }
};
const isChoice = (v) => isPlainObject(v) && (CHANNELS.some((c) => v[c] !== undefined) || v.phone !== undefined);
const unwrap = (raw) => {
    let node = raw;
    for (let depth = 0; depth < MAX_WRAPPER_DEPTH; depth += 1) {
        if (!isPlainObject(node))
            return node;
        if (EVENTS.some((e) => isChoice(node[e])))
            return node;
        if (node[WRAPPER_KEY] === undefined)
            return node;
        node = parseIfString(node[WRAPPER_KEY]);
    }
    return node;
};
/** The person's choice for one event; `saved` false when the defaults are in force. */
const personChoice = (rawSettings, type) => {
    const node = unwrap(parseIfString(rawSettings));
    const entry = isPlainObject(node) ? parseIfString(node[type]) : null;
    if (!isChoice(entry)) {
        return Object.assign(Object.assign({}, exports.DEFAULT_CHOICE), { phone: "", saved: false });
    }
    return {
        email: (0, exports.asFlag)(entry.email),
        socket: (0, exports.asFlag)(entry.socket),
        sms: (0, exports.asFlag)(entry.sms),
        push: (0, exports.asFlag)(entry.push),
        phone: entry.phone === undefined || entry.phone === null ? "" : String(entry.phone).trim(),
        saved: true,
    };
};
exports.personChoice = personChoice;
/** Digits only, at least 8 of them, or nothing. */
const cleanPhone = (v) => {
    const digits = String(v || "").replace(/[^\d]/g, "");
    return digits.length >= 8 ? digits : "";
};
exports.cleanPhone = cleanPhone;
/** Chosen AND deliverable. `why` lists what was dropped, for the log line. */
const deliveryPlan = (choice, ctx) => {
    const c = ctx || {};
    const why = [];
    const address = String(c.email || "").trim();
    const phone = (0, exports.cleanPhone)(choice.phone) || (0, exports.cleanPhone)(c.accountPhone);
    const plan = { email: false, socket: false, sms: false, push: false, phone: "", why };
    if (choice.email) {
        if (address)
            plan.email = true;
        else
            why.push("email chosen but the person has no address");
    }
    if (choice.socket) {
        if (String(c.extension || "").trim())
            plan.socket = true;
        else
            why.push("in-app chosen but the person has no extension");
    }
    if (choice.sms) {
        if (phone) {
            plan.sms = true;
            plan.phone = phone;
        }
        else
            why.push("text chosen but no number to text");
    }
    if (choice.push) {
        if (c.hasDevice)
            plan.push = true;
        else
            why.push("mobile chosen but no registered device");
    }
    return plan;
};
exports.deliveryPlan = deliveryPlan;
/** "<db_name minus mcm_>.mycountrymobile.com" - the socket session key and sip domain. */
const tenantDomain = (dbName, suffix) => {
    const base = String(dbName || "").replace(/^mcm_/, "");
    const raw = suffix === undefined ? (process.env.DOMAIN_SUFFIX || "@mycountrymobile.com") : suffix;
    const tail = String(raw || "").replace("@", ".");
    return base ? base + (tail.startsWith(".") ? tail : "." + tail) : "";
};
exports.tenantDomain = tenantDomain;
const escapeHtml = (v) => String(v || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
exports.escapeHtml = escapeHtml;
const preview = (text, n) => {
    const one = String(text || "").replace(/\s+/g, " ").trim();
    const limit = n || 160;
    return one.length > limit ? one.slice(0, limit - 1) + "…" : one;
};
exports.preview = preview;
/** The payload socket-presence-api's notificationSend reads (extension, type, domain, from, time required). */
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
exports.socketData = socketData;
const NOTIFY_URL = () => `http://127.0.0.1:${process.env.NOTIFICATION_PORT || 3002}/api/v1/notification/send`;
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
const sendPersonNotification = (a, transport) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c;
    const plan = a.plan || {};
    const on = { email: !!plan.email && !!a.email, socket: !!plan.socket && !!a.socket, sms: !!plan.sms && !!a.sms, push: !!plan.push && !!a.push };
    const summary = () => `email=${on.email ? "yes" : "no"} socket=${on.socket ? "yes" : "no"} sms=${on.sms ? "yes" : "no"} push=${on.push ? "yes" : "no"}`;
    if (!on.email && !on.socket && !on.sms && !on.push)
        return summary() + " (nothing to send)";
    const t = transport || {};
    const notes = [];
    if (on.email || on.socket || on.sms) {
        try {
            // Lazy: SmsController imports this helper, so a top-level import would be a cycle.
            const sendNotification = t.sendNotification || (yield Promise.resolve().then(() => __importStar(require("../controllers/SmsController")))).SmsController.sendNotification;
            const settings = {};
            settings[a.type] = { email: on.email, socket: on.socket, sms: on.sms, push: false };
            const requested = {
                type: a.type,
                email_notification: on.email ? { subject: a.email.subject, body: a.email.html, template: false } : null,
                socket_notification: on.socket ? { service_type: "SOCKET", data: a.socket } : null,
                sms_notification: on.sms ? { service_type: "DIDWW", data: { to: plan.phone, body: a.sms.body } } : null,
                notification_settings: settings,
            };
            const results = yield sendNotification(requested, a.to, null, null, a.companyUuid || null);
            const delivered = Array.isArray(results) ? results.map((r) => r && r.channel).filter(Boolean) : [];
            /* EmailService returns false when the provider refused, or
               { status: "202", body } (a string) when it accepted. */
            const mail = Array.isArray(results) ? results.find((r) => r && r.channel === "email") : null;
            const mailStatus = mail && mail.result && mail.result.status !== undefined ? Number(mail.result.status) : NaN;
            if (on.email && mail && (mail.result === false || (!isNaN(mailStatus) && mailStatus >= 400))) {
                notes.push("email leg reported failure");
            }
            notes.push(delivered.length ? `delivered=${delivered.join(",")}` : "no channel reported back");
        }
        catch (e) {
            const detail = ((_b = (_a = e === null || e === void 0 ? void 0 : e.response) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.message) || (((_c = e === null || e === void 0 ? void 0 : e.response) === null || _c === void 0 ? void 0 : _c.data) ? JSON.stringify(e.response.data).slice(0, 160) : "") || (e === null || e === void 0 ? void 0 : e.message) || String(e);
            notes.push(`FAILED: ${String(detail).slice(0, 200)}`);
        }
    }
    if (on.push) {
        try {
            const post = t.post || axios_1.default.post;
            yield post(NOTIFY_URL(), {
                notification_payload: {
                    type: a.type,
                    device_notification: { service_type: "FIREBASE", data: { title: a.push.title, body: a.push.body, type: a.type, user: a.push.user } },
                },
                notification_settings: { [a.type]: { email: false, socket: false, sms: false, push: true } },
            }, { timeout: 30000 });
            notes.push("push posted");
        }
        catch (e) {
            notes.push(`push FAILED: ${String((e === null || e === void 0 ? void 0 : e.message) || e).slice(0, 120)}`);
        }
    }
    return summary() + (notes.length ? " " + notes.join(" ") : "");
});
exports.sendPersonNotification = sendPersonNotification;
