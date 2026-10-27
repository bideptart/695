"use strict";
/* MCM_NOTIFY_LOG_REDACT_V1 - what notification-api may write into its logs (26 Oct 2026).
 *
 * notification-api wrote every request body and every response body into logs/requests-<date>.log: the
 * organisation's decrypted SendGrid API key and SMTP password (sent by default-api with every sign-in code
 * e-mail), the sign-in codes themselves, every recipient's address, every message, phone numbers. Its winston
 * logs (combined-<date>.log) kept the whole answer of every SMS / socket call, and console.* lines can carry
 * the same objects into pm2's out / error logs.
 *
 * The rule, everywhere this module is used:
 *   never written     keys, passwords, tokens, SMTP / SendGrid credentials, Authorization headers, sign-in
 *                     codes, PINs, reset / invite links (they open an account)
 *   masked            an e-mail address -> a***@domain, a phone number -> ***123 (last 3 digits), an IPv4
 *                     address -> a.b.c.x, a link -> its scheme and host only
 *   length only       message bodies, subjects, names, free text: "[37 chars]"
 *   kept              route, status, timing, the notification type, channel switches, provider (service_type,
 *                     provider) and the provider's status, ids (uuid / ObjectId / pi_...), dates, numbers,
 *                     extensions, domains, and a smoke reference (".*-smoke-<UTC stamp>") so a kit's smoke
 *                     request can still be found.
 * Strings are DEFAULT-DENY: a field this module does not know keeps only its length.
 *
 * Only what is WRITTEN changes. The request the handlers see and the answer the caller gets are never touched:
 * every function here works on copies. Nothing here throws into a request: an entry that cannot be redacted is
 * written as "[log entry withheld: it could not be redacted]".
 *
 * Installed as dist/src/McmNotifyLogRedactV1.js by server/analytics-kits/apply-notification-log-redaction.sh and
 * as src/helpers/McmNotifyLogRedactV1.js in the build source (the same file). Pure apart from middleware()'s
 * append to the request log. Tested by notification-log-redaction/test/.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const fs = require("fs");
const util = require("util");

const MARKER = "MCM_NOTIFY_LOG_REDACT_V1";
exports.MARKER = MARKER;
const REDACTED = "[redacted]";
exports.REDACTED = REDACTED;
const WITHHELD = "[log entry withheld: it could not be redacted]";
exports.WITHHELD = WITHHELD;
const MAX_DEPTH = 12;
const MAX_ARRAY = 100;
const MAX_KEYS = 300;
const MAX_KEPT_TEXT = 300;

/* --------------------------------------------------------------------------------------------------------- */
/* names                                                                                                      */

const wordsOf = (name) => String(name)
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
const norm = (name) => wordsOf(name).join("_");

/* Anywhere in the (normalised) name. */
const SECRET_PARTS = ["password", "passwd", "passcode", "passphrase", "secret", "token", "authorization", "api_key",
    "apikey", "private_key", "privatekey", "credential", "cookie", "session_id", "sessionid", "secure_code",
    "security_code", "signature", "card_number", "cardnumber", "cvv", "cvc", "client_secret", "access_key",
    "refresh", "jwt", "bearer", "telnyx_details", "x_secure"];
/* As a word of the name on its own (otp, email_otp, verifyOtp - not hotplug). */
const SECRET_WORDS = new Set(["otp", "totp", "pin", "pwd", "pass", "auth", "username", "user_name", "login_key"]);
/* The whole name. */
const SECRET_NAMES = new Set(["code", "verification_code", "verify_code", "auth_code", "otp_code", "sms_code",
    "reset_code", "confirm_code", "confirmation_code", "key", "x_api_key", "forgot_password_link", "reset_link",
    "reset_url", "magic_link", "login_link", "invite_link", "invite_url", "invitation_link", "payment_link",
    "join_url", "activation_link", "verify_link", "verification_link"]);

function isSecretKey(name) {
    try {
        const n = norm(name);
        if (!n) return false;
        if (SECRET_NAMES.has(n)) return true;
        if (SECRET_PARTS.some((p) => n.includes(p))) return true;
        const w = n.split("_");
        if (w.some((x) => SECRET_WORDS.has(x))) return true;
        return SECRET_WORDS.has(n);
    }
    catch (e) { return true; }
}
exports.isSecretKey = isSecretKey;

const PHONE_WORDS = new Set(["phone", "mobile", "msisdn", "cell", "telephone", "tel", "fax", "whatsapp"]);
const PHONE_NAMES = new Set(["to", "from", "caller_id", "callerid", "caller", "callee", "did", "did_number",
    "didnumber", "number", "phone_number", "contact_phone", "destination", "dest", "source_number", "from_number",
    "to_number", "ani", "dnis", "cli", "recipient", "recipients", "sender", "caller_number", "called_number",
    "user_caller_id", "outbound_caller_id", "cid_num", "cid_number"]);
function isPhoneKey(name) {
    const n = norm(name);
    if (PHONE_NAMES.has(n)) return true;
    return n.split("_").some((x) => PHONE_WORDS.has(x));
}
exports.isPhoneKey = isPhoneKey;

/* Free text: only its length is written. */
const BODY_NAMES = new Set(["body", "text", "html", "content", "msg", "message", "description", "summary",
    "subject", "title", "note", "notes", "comment", "comments", "transcript", "transcription", "caption",
    "greeting", "signature_text", "template_data", "message_body", "sms_body", "email_body"]);
function isBodyKey(name) { return BODY_NAMES.has(norm(name)); }

/* Kept as written (after the text scrub below), when short. */
const KEEP_NAMES = new Set(["type", "service_type", "servicetype", "template", "template_folder", "channel",
    "provider", "status", "success", "level", "method", "route", "path", "url_path", "domain", "extension",
    "db_name", "severity", "category", "mode", "scope_type", "scope_country", "device_type", "platform",
    "join_status", "source", "role", "socket_status", "did_type", "did_country", "did_state", "currency", "purpose",
    "channel_category", "alert_group", "alert_key", "metric_unit", "window_label", "source_service", "action_type",
    "failure_code", "failure_decline_code", "payment_type", "brand", "timezone", "notification_type",
    "request_type", "sound", "priority", "ttl", "state", "event", "action", "kind", "label", "unit", "reason",
    "project_name", "api_name", "content_type", "encoding", "error_code", "status_code", "response_code",
    "command", "is_ucaa_s", "is_ucaas", "direction", "persist", "reminder_mode", "metric", "window", "env",
    "node_env", "name_of_template", "template_name", "service", "notification_kind", "deliver_status",
    "delivery_status", "message_status", "sms_status", "error_type", "smoke_ref", "smoke", "ref", "endpoint",
    "response_status", "duration_ms", "http_method"]);
/* Kept in an ANSWER (response bodies, winston meta): what the service says about itself. */
const KEEP_IN_ANSWER = new Set(["message", "error", "detail", "details_message", "reason"]);
const isKeepKey = (name, side) => {
    const n = norm(name);
    return KEEP_NAMES.has(n) || (side !== "request" && KEEP_IN_ANSWER.has(n));
};
const isIdKey = (name) => { const n = norm(name); return n === "id" || n === "uuid" || /(^|_)(uuid|id|ids|guid)$/.test(n); };
const isIpKey = (name) => { const w = wordsOf(name); return w.includes("ip") || norm(name) === "ip_address" || norm(name) === "remote_addr"; };
const isLocationKey = (name) => { const w = wordsOf(name); return w.includes("geolocation") || w.includes("location") || w.includes("address") || w.includes("user_agent") || (w.includes("user") && w.includes("agent")); };

/* --------------------------------------------------------------------------------------------------------- */
/* values                                                                                                     */

const EMAIL_RE = /[A-Za-z0-9._%+'-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/g;
const EMAIL_WHOLE = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
function maskEmail(addr) {
    const s = String(addr);
    const at = s.lastIndexOf("@");
    if (at < 1) return "***";
    return `${s[0]}***@${s.slice(at + 1)}`;
}
exports.maskEmail = maskEmail;
function maskPhone(value) {
    const s = String(value);
    const digits = s.replace(/\D/g, "");
    if (digits.length < 4) return digits.length ? "***" : `[${s.length} chars]`;
    return `${s.trim().startsWith("+") ? "+" : ""}***${digits.slice(-3)}`;
}
exports.maskPhone = maskPhone;
const IPV4_RE = /(?<![\w.])((?:25[0-5]|2[0-4]\d|1?\d?\d)\.(?:25[0-5]|2[0-4]\d|1?\d?\d)\.(?:25[0-5]|2[0-4]\d|1?\d?\d))\.(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\w.])/g;
const IPV6_WHOLE = /^[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}$/i;
/* loopback and private addresses are the platform's own, not a person's: kept */
function isInternalIp(ip) {
    const m = String(ip).replace(/^::ffff:/i, "").match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
    if (!m) return String(ip) === "::1";
    const a = Number(m[1]), b = Number(m[2]);
    return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || a === 0;
}
function maskIp(value) {
    const s = String(value).trim();
    if (isInternalIp(s)) return s;
    if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.x$/.test(s)) return s;
    const v4 = s.replace(/^::ffff:/i, "");
    const m = v4.match(/^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/);
    if (m) return `${m[1]}.x`;
    if (IPV6_WHOLE.test(s)) return `${s.split(":").slice(0, 2).join(":")}:x`;
    return `[${s.length} chars]`;
}
exports.maskIp = maskIp;
function maskUrl(value) {
    const s = String(value);
    const m = s.match(/^([a-z][a-z0-9+.-]*:\/\/)([^/?#\s]*)/i);
    if (!m) return `[${s.length} chars]`;
    const host = m[2].replace(/^[^@]*@/, ""); /* user:password@host */
    return `${m[1]}${host}/…`;
}
exports.maskUrl = maskUrl;

/* A kit's smoke reference (default-email-route-smoke-20261026T134500Z, notify-log-smoke-...) stays findable. */
const SMOKE_REF_RE = /\b[a-z0-9][a-z0-9-]{0,60}-smoke-\d{8}T\d{6}Z\b/g;
function refsIn(s) { const m = String(s).match(SMOKE_REF_RE); return m ? Array.from(new Set(m)).slice(0, 3) : []; }
function lengthOnly(s) {
    const str = String(s);
    const refs = refsIn(str);
    return `[${str.length} chars${refs.length ? `; ref ${refs.join(", ref ")}` : ""}]`;
}
exports.lengthOnly = lengthOnly;
const PLACEHOLDER = /^\[[^\[\]]{1,200}\]$/;
const isPlaceholder = (s) => PLACEHOLDER.test(s);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OBJECTID_RE = /^[0-9a-f]{24}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const TIME_RE = /^\d{1,2}:\d{2}(?::\d{2})?(?:\s?[AP]M)?$/i;
const SMALL_NUMBER_RE = /^-?\d{1,4}(?:\.\d+)?$/;
const ID_TOKEN_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const MASKED_EMAIL_RE = /^[^@\s]\*\*\*@[A-Za-z0-9.-]+$/;
const MASKED_PHONE_RE = /^\+?\*\*\*\d{0,3}$/;

/* --- free text: what gets past every name ---------------------------------------------------------------- */
const SECRET_VALUE_RES = [
    [/\bSG\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, "SG.[redacted]"],
    [/\b(Bearer|Basic|Digest|Token)(\s+)(?!\[redacted\])[A-Za-z0-9._~+/=-]{8,}/gi, "$1$2[redacted]"],
    [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, "[redacted jwt]"],
    [/\b((?:pi|seti|src|cs_live|cs_test)_[A-Za-z0-9]+_secret_)[A-Za-z0-9_]+/g, "$1[redacted]"],
    [/\b(?:sk|rk|ek)_(?:live|test)_[A-Za-z0-9]{8,}/g, "[redacted stripe key]"],
    [/\bwhsec_[A-Za-z0-9]{8,}/g, "[redacted]"],
    [/\b(KEY[0-9A-Fa-f]{6})[0-9A-Fa-f]{10,}_[A-Za-z0-9]{8,}/g, "$1[redacted]"],
    [/\bAKIA[0-9A-Z]{16}\b/g, "[redacted aws key]"],
    [/\$2[aby]\$\d{2}\$[A-Za-z0-9./]{53}/g, "[redacted hash]"],
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, "[redacted private key]"],
    /* user:password@host in an address */
    [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/:@"'<>]+:[^\s/@"'<>]+@/gi, "$1[redacted]@"],
];
/* name: value pairs in JSON, escaped JSON, util.inspect output, query strings and headers. */
const PAIR_RE = /(\\?["'`]?)([A-Za-z_][A-Za-z0-9_.-]{0,60})\1(\s*(?::|=|=>)\s*)(\\"(?:(?!\\").){0,100000}\\"|"(?:[^"\\]|\\.){0,100000}"|'(?:[^'\\]|\\.){0,100000}'|`[^`]{0,100000}`|[^\s,;&}\]\)"'<>]+)/g;
const CODE_PHRASE_RE = /\b(otp|one[- ]time (?:pass(?:word|code)|code)|verification code|security code|sign[- ]in code|login code|passcode|pin|code)(\s*(?:is|:|=|-)?\s*)(\d{4,8})\b/gi;
const CODE_FIRST_RE = /\b(\d{4,8})(\s+is your\b)/gi;
const PHONE_RUN_RE = /(?<![\w.\-/%:#*])(\+?\(?\d[\d \-()]{5,20}\d)(?![\w.\-/%])/g;

function maskPhoneRun(run) {
    const digits = run.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15) return run;
    if (/^\d{4}-\d{2}-\d{2}$/.test(run) || /^\d{2}-\d{2}-\d{4}$/.test(run)) return run;
    return maskPhone(run);
}

function quoteLike(q, inner) {
    if (q.startsWith("\\")) return `\\"${inner}\\"`;
    if (q === '"' || q === "'" || q === "`") return `${q}${inner}${q}`;
    return inner;
}

/* A value seen under a secret name is hidden wherever else it turns up in the same entry (a code repeated in a
   subject, a password echoed in an error). Digits only as a whole number (a code 2026 must not eat a year inside
   1720260); other text from 6 characters (an SMTP user "info" must not eat "level":"info"). */
function replaceSecrets(s, secrets) {
    if (secrets && secrets.size) {
        for (const v of secrets) {
            if (typeof v !== "string" || !s.includes(v)) continue;
            if (/^\d{4,}$/.test(v)) s = s.replace(new RegExp(`(?<!\\d)${v}(?!\\d)`, "g"), REDACTED);
            else if (v.length >= 6) s = s.split(v).join(REDACTED);
        }
    }
    return s;
}

/** Text of any shape, made safe by what it looks like: secret-shaped values, name: value pairs whose name is
    secret / free text / a phone, sign-in code phrases, e-mail addresses, IPv4 addresses, phone numbers, and
    every value in `secrets`. Never throws. */
function scrubText(input, secrets) {
    try {
        let s = typeof input === "string" ? input : String(input);
        if (!s) return s;
        for (const [re, rep] of SECRET_VALUE_RES) s = s.replace(re, rep);
        s = s.replace(PAIR_RE, (whole, q, name, sep, value) => {
            const quoted = /^\\?["'`]/.test(value);
            const vq = !quoted ? "" : value.startsWith('\\"') ? '\\"' : value[0];
            const inner = !quoted ? value : value.startsWith('\\"') ? value.slice(2, -2) : value.slice(1, -1);
            if (inner === "" || inner === "null" || inner === "undefined" || isPlaceholder(inner)) return whole;
            if (isSecretKey(name)) return `${q}${name}${q}${sep}${quoteLike(vq, REDACTED)}`;
            if (isBodyKey(name) && quoted && !isKeepKey(name, "answer")) return `${q}${name}${q}${sep}${quoteLike(vq, lengthOnly(inner))}`;
            if (isPhoneKey(name) && /\d{4,}/.test(inner.replace(/[\s\-()]/g, "")) && !EMAIL_WHOLE.test(inner)) return `${q}${name}${q}${sep}${quoteLike(vq, maskPhone(inner))}`;
            return whole;
        });
        s = s.replace(CODE_PHRASE_RE, "$1$2[redacted]").replace(CODE_FIRST_RE, "[redacted]$2");
        s = s.replace(EMAIL_RE, (m) => (MASKED_EMAIL_RE.test(m) ? m : maskEmail(m)));
        s = s.replace(IPV4_RE, (m, head) => (isInternalIp(m) ? m : `${head}.x`));
        s = s.replace(PHONE_RUN_RE, (m) => maskPhoneRun(m));
        return replaceSecrets(s, secrets);
    }
    catch (e) { return WITHHELD; }
}
exports.scrubText = scrubText;

/** The last pass over JSON text built from a redacted copy: only secret-shaped values and the secrets
    collected while redacting (every string in the copy has already been through the rules above). */
function finalPass(text, secrets) {
    try {
        let s = text;
        for (const [re, rep] of SECRET_VALUE_RES) s = s.replace(re, rep);
        s = s.replace(CODE_PHRASE_RE, "$1$2[redacted]");
        return replaceSecrets(s, secrets);
    }
    catch (e) { return WITHHELD; }
}

/* --------------------------------------------------------------------------------------------------------- */
/* structures                                                                                                 */

function collectSecret(ctx, v) {
    if (!ctx.secrets) return;
    if (typeof v === "string" && v.length >= 4) ctx.secrets.add(v);
    else if (typeof v === "number" && String(v).length >= 4) ctx.secrets.add(String(v));
    else if (v && typeof v === "object" && ctx.secrets.size < 200) {
        try { for (const x of Object.values(v)) collectSecret(ctx, x); } catch (e) { /* ignore */ }
    }
}

function redactString(s, key, ctx, parent) {
    if (s === "" || isPlaceholder(s)) return s;
    if (MASKED_EMAIL_RE.test(s) || MASKED_PHONE_RE.test(s)) return s;
    if (/^[a-z][a-z0-9+.-]*:\/\/[^/?#\s]*\/…$/i.test(s)) return s;
    if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.x$/.test(s)) return s;
    if (EMAIL_WHOLE.test(s.trim())) return maskEmail(s.trim());
    if (key !== undefined && isPhoneKey(key)) {
        if (s.includes("@")) return scrubText(s).replace(/[^@,;\s]+@/g, "***@");
        return /\d{4,}/.test(s.replace(/[\s\-()+.]/g, "")) ? maskPhone(s) : (/^\d{1,3}$/.test(s) ? s : lengthOnly(s));
    }
    if (key !== undefined && isIpKey(key)) return maskIp(s);
    if (key !== undefined && isLocationKey(key)) return lengthOnly(s);
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return maskUrl(s);
    if (key !== undefined && isBodyKey(key) && !isKeepKey(key, ctx.side)) {
        /* a template's body is the template's NAME (otp, missed_call ...) */
        if (norm(key) === "body" && parent && parent.template && /^[A-Za-z0-9_-]{1,64}$/.test(s)) return s;
        return lengthOnly(s);
    }
    if (UUID_RE.test(s) || OBJECTID_RE.test(s) || ISO_DATE_RE.test(s) || TIME_RE.test(s) || SMALL_NUMBER_RE.test(s)) return s;
    if (/^(true|false|null|undefined|none|n\/a)$/i.test(s)) return s;
    if (key !== undefined && isKeepKey(key, ctx.side)) {
        const t = scrubText(s, ctx.secrets);
        return t.length <= MAX_KEPT_TEXT ? t : `${t.slice(0, MAX_KEPT_TEXT)}…[${s.length} chars]`;
    }
    if (key !== undefined && isIdKey(key) && ID_TOKEN_RE.test(s) && !/^\+?\d{7,}$/.test(s)) {
        return scrubText(s, ctx.secrets);
    }
    if (ctx.side === "console" && key === undefined) return scrubText(s, ctx.secrets);
    return lengthOnly(s);
}

function redactNode(value, key, ctx, depth, parent) {
    if (value === null || value === undefined || typeof value === "boolean") return value;
    if (ctx.underSecret && typeof value !== "object") {
        if (value === "" || value === 0) return value;
        collectSecret(ctx, value);
        return REDACTED;
    }
    if (key !== undefined && isSecretKey(key) && !ctx.underSecret) {
        if (value === "" || value === false || value === 0) return value;
        if (typeof value === "object" && !Buffer.isBuffer(value)) {
            /* e.g. notification_settings.otp = { email: true, sms: false }: the switches stay, any text or
               number inside is hidden */
            ctx.underSecret = true;
            try { return redactNode(value, key, ctx, depth, parent); }
            finally { ctx.underSecret = false; }
        }
        collectSecret(ctx, value);
        return REDACTED;
    }
    if (typeof value === "number" || typeof value === "bigint") {
        if (key !== undefined && isPhoneKey(key) && String(value).length >= 4) return maskPhone(String(value));
        return typeof value === "bigint" ? String(value) : value;
    }
    if (typeof value === "string") return redactString(value, key, ctx, parent);
    if (typeof value === "function") return "[function]";
    if (typeof value === "symbol") return "[symbol]";
    if (depth > MAX_DEPTH) return "[deeper levels not logged]";
    if (Buffer.isBuffer(value) || value instanceof Uint8Array) return `[${value.length} bytes]`;
    if (value instanceof Date) return isNaN(value.getTime()) ? "[invalid date]" : value.toISOString();
    if (ctx.seen.has(value)) return "[circular]";
    ctx.seen.add(value);
    try {
        if (value instanceof Error) {
            const out = {
                name: value.name,
                message: scrubText(String(value.message), ctx.secrets),
            };
            for (const k of ["code", "status", "statusCode", "responseCode", "command", "errno", "syscall"]) {
                if (value[k] !== undefined) out[k] = redactNode(value[k], k, ctx, depth + 1, value);
            }
            if (value.response !== undefined) out.response = redactNode(value.response && value.response.data !== undefined ? { status: value.response.status, data: value.response.data } : value.response, "response", ctx, depth + 1, value);
            if (value.stack && ctx.side === "console") out.stack = scrubText(String(value.stack).split("\n").slice(1, 8).join("\n"), ctx.secrets);
            return out;
        }
        if (Array.isArray(value)) {
            const out = value.slice(0, MAX_ARRAY).map((v) => redactNode(v, key, ctx, depth + 1, parent));
            if (value.length > MAX_ARRAY) out.push(`[${value.length - MAX_ARRAY} more]`);
            return out;
        }
        if (value instanceof Map) return redactNode(Object.fromEntries(value), key, ctx, depth, parent);
        if (value instanceof Set) return redactNode(Array.from(value), key, ctx, depth, parent);
        const proto = Object.getPrototypeOf(value);
        const plain = proto === null || proto === Object.prototype;
        /* sockets, streams, agents, requests: never walk into them */
        if (!plain && (typeof value.pipe === "function" || typeof value.on === "function" || typeof value.write === "function")) {
            return `[${(value.constructor && value.constructor.name) || "object"}]`;
        }
        const out = {};
        let n = 0;
        for (const k of Object.keys(value)) {
            if (++n > MAX_KEYS) { out["[more keys]"] = Object.keys(value).length - MAX_KEYS; break; }
            let outKey = k;
            if (EMAIL_WHOLE.test(k)) outKey = maskEmail(k);
            else if (/^\+?\d{7,15}$/.test(k)) outKey = maskPhone(k);
            let v;
            try { v = value[k]; } catch (e) { v = "[unreadable]"; }
            out[outKey] = redactNode(v, k, ctx, depth + 1, value);
        }
        return out;
    }
    finally { ctx.seen.delete(value); }
}

/** A redacted COPY of any value. side: "request" | "answer" | "console". Never throws. */
function redactValue(value, side, secrets) {
    const ctx = { side: side || "request", seen: new Set(), secrets: secrets || new Set() };
    try { return redactNode(value, undefined, ctx, 0, null); }
    catch (e) { return WITHHELD; }
}
exports.redactValue = redactValue;

/** JSON text of a redacted copy, with any secret value seen anywhere in it removed from the rest. */
function redactJsonText(value, side) {
    const secrets = new Set();
    const copy = redactValue(value, side, secrets);
    let text;
    try { text = JSON.stringify(copy === undefined ? null : copy); } catch (e) { return WITHHELD; }
    return finalPass(text, secrets);
}
exports.redactJsonText = redactJsonText;

/** A request address: the path is scrubbed; every query value is masked by its name and shape. */
function redactUrl(url) {
    try {
        const s = String(url == null ? "" : url);
        const q = s.indexOf("?");
        const path = scrubText(q < 0 ? s : s.slice(0, q));
        if (q < 0) return path;
        const query = s.slice(q + 1).split("&").map((pair) => {
            const eq = pair.indexOf("=");
            if (eq < 0) return scrubText(pair);
            const name = pair.slice(0, eq);
            let raw = pair.slice(eq + 1);
            let val;
            try { val = decodeURIComponent(raw.replace(/\+/g, " ")); } catch (e) { val = raw; }
            let dn = name;
            try { dn = decodeURIComponent(name); } catch (e) { /* keep */ }
            if (isSecretKey(dn)) return `${name}=${REDACTED}`;
            const r = redactNode(val, dn, { side: "request", seen: new Set(), secrets: new Set() }, 0, null);
            /* a smoke reference / id / enum / date stays as it was typed */
            return `${name}=${r === val ? raw : encodeURIComponent(String(r)).replace(/%5B/g, "[").replace(/%5D/g, "]").replace(/%20/g, "+").replace(/%40/g, "@").replace(/%E2%80%A6/g, "…")}`;
        }).join("&");
        return `${path}?${query}`;
    }
    catch (e) { return "[address withheld]"; }
}
exports.redactUrl = redactUrl;

/** A response body as it reaches res.end: string, Buffer or nothing. */
function redactAnswerBody(body) {
    try {
        if (body === undefined || body === null) return String(body);
        let s = Buffer.isBuffer(body) || body instanceof Uint8Array ? (body.length > 1024 * 1024 ? null : Buffer.from(body).toString("utf8")) : typeof body === "string" ? body : null;
        if (s === null) return typeof body === "object" && body.length !== undefined ? `[${body.length} bytes]` : redactJsonText(body, "answer");
        const t = s.trim();
        if (t.startsWith("{") || t.startsWith("[")) {
            try { return redactJsonText(JSON.parse(t), "answer"); } catch (e) { /* not JSON */ }
        }
        const scrubbed = scrubText(s);
        return scrubbed.length <= MAX_KEPT_TEXT && !/[<>]/.test(scrubbed) ? scrubbed : lengthOnly(s);
    }
    catch (e) { return WITHHELD; }
}
exports.redactAnswerBody = redactAnswerBody;

/** A request body as express parsed it (object), or raw text. */
function redactRequestBody(body) {
    try {
        if (body === undefined) return "undefined";
        if (typeof body === "string" || Buffer.isBuffer(body)) {
            const s = Buffer.isBuffer(body) ? body.toString("utf8") : body;
            try { return redactJsonText(JSON.parse(s), "request"); } catch (e) { return JSON.stringify(lengthOnly(s)); }
        }
        return redactJsonText(body, "request");
    }
    catch (e) { return WITHHELD; }
}
exports.redactRequestBody = redactRequestBody;

const requestLine = (iso, method, host, url, body) =>
    `[${iso}] Request: ${method} ${scrubText(String(host || ""))}${redactUrl(url)} - Body: ${redactRequestBody(body)}\n`;
/* The time taken goes BEFORE "Response:", so "Response: <status> - Body: " reads as it always has (other kits'
   checks match that text). */
const responseLine = (iso, status, ms, body) =>
    `[${iso}] ${ms === null || ms === undefined ? "" : `[${ms} ms] `}Response: ${status} - Body: ${redactAnswerBody(body)}\n\n`;
exports.requestLine = requestLine;
exports.responseLine = responseLine;

function append(file, text) {
    try { fs.appendFileSync(file, text); } catch (e) { /* a full disk must not fail the request */ }
}

/** The request logger (replaces src/middleware/Logger.ts's body). Same file, same two lines per request,
    the same "Request: <METHOD> <host><url> - Body:" / "Response: <status>" shape; the response line also has
    the time taken. */
function middleware(req, res, next, logFilePath) {
    const started = process.hrtime.bigint();
    const skip = req.url === "/api/v1/view-logs";
    if (!skip) {
        let line;
        try { line = requestLine(new Date().toISOString(), req.method, req.headers && req.headers.host, req.url, req.body); }
        catch (e) { line = `[${new Date().toISOString()}] Request: ${req.method} ${WITHHELD}\n`; }
        append(logFilePath, line);
    }
    const oldEnd = res.end;
    res.end = function (body) {
        if (!skip) {
            let line;
            try {
                const ms = Number((process.hrtime.bigint() - started) / 1000000n);
                line = responseLine(new Date().toISOString(), res.statusCode, ms, typeof body === "function" ? undefined : body);
            }
            catch (e) { line = `[${new Date().toISOString()}] Response: ${res.statusCode} - Body: ${WITHHELD}\n\n`; }
            append(logFilePath, line);
        }
        return oldEnd.apply(res, arguments);
    };
    next();
}
exports.middleware = middleware;

/** console.log / info / warn / error / debug / trace write redacted copies of their arguments. Once per process. */
function installConsole(target) {
    const c = target || console;
    if (c[MARKER]) return false;
    for (const m of ["log", "info", "warn", "error", "debug", "trace"]) {
        const orig = c[m];
        if (typeof orig !== "function") continue;
        c[m] = function (...args) {
            let safe;
            try {
                const secrets = new Set();
                safe = args.map((a) => (typeof a === "string" ? a : redactValue(a, "console", secrets)));
                safe = safe.map((a) => (typeof a === "string" ? scrubText(a, secrets) : a));
            }
            catch (e) { safe = [WITHHELD]; }
            return orig.apply(this, safe);
        };
    }
    Object.defineProperty(c, MARKER, { value: true, enumerable: false });
    return true;
}
exports.installConsole = installConsole;

/** A winston format: the message is scrubbed, every other field redacted as an answer. */
function winstonFormat(winston) {
    return winston.format((info) => {
        try {
            const secrets = new Set();
            const meta = {};
            for (const k of Object.keys(info)) if (k !== "level" && k !== "timestamp" && k !== "message") meta[k] = info[k];
            const red = redactValue(meta, "answer", secrets);
            for (const k of Object.keys(meta)) info[k] = red[k];
            if (typeof info.message !== "string") info.message = JSON.stringify(redactValue(info.message, "answer", secrets));
            info.message = scrubText(info.message, secrets);
        }
        catch (e) {
            for (const k of Object.keys(info)) if (k !== "level" && k !== "timestamp") delete info[k];
            info.message = WITHHELD;
        }
        return info;
    })();
}
exports.winstonFormat = winstonFormat;

/* --------------------------------------------------------------------------------------------------------- */
/* lines already on disk (tools/redact-existing.cjs)                                                          */

const REQ_LINE = /^(\[[^\]]{10,40}\] Request: )(\S+) (\S*?)( - Body: )(.*)$/s;
const RESP_LINE = /^(\[[^\]]{10,40}\] (?:\[\d+ ms\] )?Response: )(\S+)()( - Body: )(.*)$/s;
/** One line of logs/requests-<date>.log, old format or new, as the new logger would have written it. */
function redactRequestLogLine(line) {
    try {
        let m = line.match(REQ_LINE);
        if (m) {
            const target = m[3];
            const slash = target.indexOf("/");
            const host = slash < 0 ? target : target.slice(0, slash);
            const url = slash < 0 ? "" : target.slice(slash);
            const raw = m[5];
            let body;
            try { body = JSON.parse(raw); }
            catch (e) { return `${m[1]}${m[2]} ${scrubText(host)}${redactUrl(url)}${m[4]}${JSON.stringify(lengthOnly(raw))}`; }
            return `${m[1]}${m[2]} ${scrubText(host)}${redactUrl(url)}${m[4]}${redactJsonText(body, "request")}`;
        }
        m = line.match(RESP_LINE);
        if (m) return `${m[1]}${m[2]}${m[3] || ""}${m[4]}${redactAnswerBody(m[5])}`;
        if (line.trim() === "") return line;
        return redactFreeLine(line);
    }
    catch (e) { return WITHHELD; }
}
exports.redactRequestLogLine = redactRequestLogLine;

/** One line of a winston JSON log (combined- / errors-). */
function redactWinstonLine(line) {
    try {
        const t = line.trim();
        if (!t) return line;
        let o;
        try { o = JSON.parse(t); } catch (e) { return redactFreeLine(line); }
        if (!o || typeof o !== "object" || Array.isArray(o)) return redactJsonText(o, "answer");
        const secrets = new Set();
        const meta = {};
        for (const k of Object.keys(o)) if (!(k === "level" || k === "timestamp" || (k === "message" && typeof o[k] === "string"))) meta[k] = o[k];
        const red = redactValue(meta, "answer", secrets);
        const out = {};
        for (const k of Object.keys(o)) out[k] = Object.prototype.hasOwnProperty.call(meta, k) ? red[k] : o[k];
        if (typeof out.message === "string") out.message = scrubText(out.message, secrets);
        return finalPass(JSON.stringify(out), secrets);
    }
    catch (e) { return WITHHELD; }
}
exports.redactWinstonLine = redactWinstonLine;

/** Any other text line (pm2's out / error logs: console output, util.inspect dumps). */
function redactFreeLine(line) {
    return scrubText(line);
}
exports.redactFreeLine = redactFreeLine;

exports._internal = { norm, wordsOf, isBodyKey, isKeepKey, isIdKey, util };
