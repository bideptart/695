"use strict";
/* What must not be readable in logs/requests-<date>.log.
 *
 * default-api's request logger writes every request and response body to that
 * file. It already replaced the value of any key whose name contains
 * "password", "token", "secret" and a few more. Two things got past it:
 *
 *   a secret under an innocent name   the fax purchase answers with Stripe's
 *                                     client secret in a field called
 *                                     `payment_intent`. Nothing in the name says
 *                                     so; the VALUE does (pi_..._secret_...).
 *   names it did not know             `otp` (every sign-in code was in the file),
 *                                     card numbers and their check digits.
 *
 * So this works on names AND on what a value looks like, and it is applied to
 * the finished log text - the address, both bodies, whatever shape they are in.
 * Only the text written to the file changes. The request the handlers see and
 * the response the caller gets are never touched: nothing here is given the
 * live objects to change, only strings and copies.
 *
 * A payment's id (pi_...) is kept and only the part after `_secret_` is hidden:
 * the id alone opens nothing, and it is what a payment is traced by.
 *
 * Pure: no file, no network. Installed as dist/helpers/requestLogRedaction.js
 * by server/services-104/apply-fax-settlement.sh; tested by fax-settlement/test/.
 */
Object.defineProperty(exports, "__esModule", { value: true });

const MASK = "*****";
exports.MASK = MASK;

/* Anywhere in the name, as the logger has always matched them. */
const SECRET_NAME_PARTS = [
    "password", "passwd", "passcode", "secret", "token", "authorization",
    "api_key", "apikey", "private_key", "privatekey",
    "card_number", "cardnumber", "cvv", "cvc",
    /* The code the log viewer is opened with travels in the address
       (/api/logs and /api/didw/logs ?securityCode=...), which is exactly where
       an access log would keep it. */
    "security_code", "securitycode", "secure_code", "securecode",
    /* The carrier's credentials as default-api hands them to the SMS service
       with every fax (`telnyx_details`: the API key and the fax application).
       The whole object is hidden where it is logged as an object, and
       `telnyx_api_key` is caught by "api_key" above wherever it is text. */
    "telnyx_details",
    /* The address of a document. A fax is fetched by its carrier with no
       sign-in, so its address is the only thing between the document and
       whoever reads this file: `mediaUrl`, `storedMediaUrl`, `media_url`,
       `original_media_url`, `preview_url` - ours and the carrier's - are
       hidden whole. (An MMS attachment's `media_urls` are the same kind of
       thing, and go the same way.) */
    "media_url", "preview_url",
];
/* Short enough to turn up inside other words, so these must be a word of the
   name on their own: `otp`, `email_otp`, `verifyOtp` - not `hotplug`.
   `credential` is what a sign-in with Google posts: the field holds Google's
   ID token for the person, which signs them in wherever it is accepted until
   it runs out. (`googleCredential`, `credentials` - the same.) */
const SECRET_NAME_WORDS = new Set(["otp", "totp", "credential", "credentials"]);

const wordsOf = (name) => name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** Is a field of this name secret whatever it holds? Never throws. */
function isSecretKey(name) {
    try {
        const key = String(name === null || name === undefined ? "" : name);
        if (!key) return false;
        const lower = key.toLowerCase();
        if (SECRET_NAME_PARTS.some((part) => lower.includes(part))) return true;
        /* camelCase forms of the two-word parts above: cardNumber, apiKey. */
        const words = wordsOf(key);
        const joined = words.join("_");
        if (SECRET_NAME_PARTS.some((part) => joined.includes(part))) return true;
        return words.some((word) => SECRET_NAME_WORDS.has(word));
    }
    catch (error) {
        return true;
    }
}
exports.isSecretKey = isSecretKey;

/* --- values that are secret whatever they are called ---------------------- */

/* Stripe: <object>_<id>_secret_<secret>. The id stays. */
const STRIPE_CLIENT_SECRET = /\b((?:pi|seti|src|cuss|vs|cs_live|cs_test)_[A-Za-z0-9]+_secret_)[A-Za-z0-9_]+/g;
/* Stripe API, restricted, ephemeral and webhook-signing keys. */
const STRIPE_KEY = /\b((?:sk|rk|ek)_(?:live|test)_|whsec_)[A-Za-z0-9]{8,}/g;
const BEARER = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{16,}/g;
/* A Telnyx API key, whatever field it is in and however the text around it is
   quoted or escaped: "KEY", a run of hex, "_", and the secret part. The first
   characters stay, as they do for a Stripe key: they say which key it was. */
const TELNYX_KEY = /\b(KEY[0-9A-Fa-f]{6})[0-9A-Fa-f]{10,}_[A-Za-z0-9]{8,}/g;
/* A signed token (JWT: three runs of base64url, the first two the encoding of
   a JSON object, which begins "eyJ"), whatever field it is in: an ID token
   from Google, a session's token, an invitation. Nothing of it is kept - its
   first two parts are the person's name and address, merely encoded. */
const SIGNED_TOKEN = /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;

const luhn = (digits) => {
    let sum = 0;
    for (let i = 0; i < digits.length; i += 1) {
        let digit = digits.charCodeAt(digits.length - 1 - i) - 48;
        if (i % 2 === 1) {
            digit *= 2;
            if (digit > 9) digit -= 9;
        }
        sum += digit;
    }
    return sum % 10 === 0;
};

/* A card number, not merely a long number: the length and leading digits of a
   card scheme AND a valid check digit. Phone numbers (15 digits at most, and
   not starting like a card), timestamps and ids are left readable. */
function looksLikeCardNumber(digits) {
    if (!/^\d+$/.test(digits)) return false;
    if (digits.length === 15) return /^3[47]/.test(digits) && luhn(digits);
    if (digits.length !== 16) return false;
    const four = Number(digits.slice(0, 4));
    const scheme = digits[0] === "4"
        || /^5[1-5]/.test(digits)
        || (four >= 2221 && four <= 2720)
        || /^(6011|65|64[4-9])/.test(digits)
        || (four >= 3528 && four <= 3589);
    return scheme && luhn(digits);
}
exports.looksLikeCardNumber = looksLikeCardNumber;

/* 15 or 16 digits, optionally in groups, standing on their own. */
const CARD_CANDIDATE = /(?<![A-Za-z0-9_.+-])(?:\d[ -]?){14,15}\d(?![A-Za-z0-9_-])/g;
const maskCard = (found) => {
    const digits = found.replace(/[ -]/g, "");
    return looksLikeCardNumber(digits) ? `${"*".repeat(digits.length - 4)}${digits.slice(-4)}` : found;
};

/* --- names, in text that was never parsed --------------------------------- */

/* This runs on every log entry, and an entry can be megabytes of JSON, so the
   search itself picks out the few names worth a second look - any name with one
   of the fragments above in it - and isSecretKey then decides. A value already
   hidden is skipped. Calling a function for every field of every row instead
   took ten times as long as everything else the logger does. */
const NAME_HINT = `(?:${[...SECRET_NAME_PARTS, ...SECRET_NAME_WORDS]
    .map((part) => part.replace(/_/g, '[^a-z0-9"\\\\]?'))
    .join("|")})`;
const NAME_CHAR = '(?:[^"\\\\]|\\\\.)';
/* "name": "value" and "name": 123 in JSON text. The logger masks parsed JSON
   by name itself; this is for a body it could not parse, or logged as text. */
const JSON_PAIR = new RegExp(
    `"(${NAME_CHAR}{0,80}?${NAME_HINT}${NAME_CHAR}{0,80}?)"(\\s*:\\s*)(?!"\\*{5}")("(?:[^"\\\\]|\\\\.)*"|[^\\s,}\\]"[{][^,}\\]]*)`, "gi");
/* The same pair inside JSON that was itself written into a string - \\"name\\":\\"value\\"
   - as an answer is when it is logged inside another answer. One level of it,
   and a value that is text: that is the shape the logs hold. */
const ESCAPED_JSON_PAIR = new RegExp(
    `\\\\"([A-Za-z0-9_.-]{0,80}?${NAME_HINT}[A-Za-z0-9_.-]{0,80}?)\\\\"(\\s*:\\s*)\\\\"(?!\\*{5}\\\\")((?:(?!\\\\").)*?)\\\\"`, "gi");
/* ?name=value and &name=value, in the address or a form body. */
const QUERY_NAME_CHAR = "[A-Za-z0-9_.%[\\]-]";
const QUERY_PAIR = new RegExp(
    `([?&])(${QUERY_NAME_CHAR}{0,80}?${NAME_HINT}${QUERY_NAME_CHAR}{0,80}?)=(?!\\*{5}(?:[&\\s"'#]|$))([^&\\s"'#]+)`, "gi");

/* A signed address: a link that works for whoever holds it, for as long as it
   lasts - the one-hour upload address the media service hands out, the
   carrier's link to a fax's preview. The address stays readable; what makes
   it work does not. These are names in an ADDRESS only (after ? or &): a field
   called "signature" in a body is somebody's e-mail sign-off, not a secret.
   `token=` and `X-Amz-Security-Token=` are already hidden by their names. */
const SIGNED_ADDRESS_PAIR = /([?&])(X-Amz-Signature|X-Amz-Credential|X-Amz-Security-Token|Signature|sig)=(?!\*{5}(?:[&\s"'#\\]|$))([^&\s"'#\\]+)/gi;

/* A document served with no sign-in - a fax, a meeting recording - wherever
   its address turns up: in the line of the request that fetched it, in an
   answer, inside escaped text, as a value of an address. The company's part
   stays readable; the file's name, which is what opens the document, does
   not. Written twice: as it is typed, and as it is when an address is carried
   inside another address (%2F for /).

   IN EVERY FORM THE ADDRESS IS WRITTEN IN. The public one is
   /api/media/direct/<company>/fax/<file>. Inside the platform the same
   document is asked for as direct/<company>/fax/<file> - the `endpoint` an
   internal call names when it fails - and at the media service's own address,
   http://localhost:<port>/api/v1/direct/<company>/fax/<file>. All three end in
   the same three parts, and the first two parts and the public prefix are no
   secret: whoever has the file's name has the document. So it is the path
   from `direct/` on that is looked for, whatever stands before it - as long
   as `direct` begins a part of a path (not "redirect/", not "indirect/"). */
const DOCUMENT_ADDRESS = /((?<![A-Za-z0-9_.~-])direct\/[^/\s"'\\?#&]+\/(?:fax|video_recording)\/)(?!\*{5}(?:[\s"'\\?#&]|$))[^/\s"'\\?#&]+/gi;
const DOCUMENT_ADDRESS_ENCODED = /((?:(?<=%2F)|(?<![A-Za-z0-9_.~%-]))direct%2F(?:(?!%2F)[^\s"'\\?#&])+%2F(?:fax|video_recording)%2F)(?!\*{5}(?:[\s"'\\?#&]|$))(?:(?!%2F)[^\s"'\\?#&])+/gi;

/* The file's name is what opens the document, so it is hidden wherever else
   the same entry carries it: a body that names the file beside its address
   (`fileName`, a recording's `name`), an answer that repeats it. The names are
   learned from the addresses in the text, before those are hidden; a name too
   short to be told from an ordinary word is left out, and so is an entry with
   more addresses than could be a mistake. */
const DOCUMENT_NAME_MIN = 8;
const DOCUMENT_NAMES_MAX = 64;
/* What a text must have for the encoded form of an address, and for a stored
   fax's name, to be in it at all (see redact). */
const ENCODED_ADDRESS_HINT = /direct%2F/i;
const STORED_FAX_HINT = /\.(?:pdf|tiff?)(?![A-Za-z0-9])/i;
function documentNames(text) {
    const names = new Set();
    if (!/direct(?:\/|%2F)/i.test(text)) return names;
    for (const pattern of [DOCUMENT_ADDRESS, DOCUMENT_ADDRESS_ENCODED]) {
        if (pattern === DOCUMENT_ADDRESS_ENCODED && !ENCODED_ADDRESS_HINT.test(text)) continue;
        for (const found of text.matchAll(pattern)) {
            const name = found[0].slice(found[1].length);
            if (name.length >= DOCUMENT_NAME_MIN && !/^\*+$/.test(name)) names.add(name);
            if (names.size > DOCUMENT_NAMES_MAX) return names;
        }
    }
    return names;
}
/* A stored fax document is named <uuid>.pdf (or .tif): that name alone, with
   the company's id - which is in every entry - is the document's address. It
   is hidden whatever field it is in, with or without an address beside it;
   the kind of file stays readable. An id on its own is not a file's name and
   is left as it is. */
const STORED_FAX_NAME = /(?<![A-Za-z0-9_-])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.(?:pdf|tiff?))(?![A-Za-z0-9])/gi;

/* The lines the sign-in and the administrators' settings write to pm2's log
   with a person's address in them: the support code used instead of the code
   sent to the person ("[MASTER_OTP] bypass used email=..."), a sign-in that
   skipped its code on a trusted device, or was refused that
   ("[TRUSTED_DEVICE]", "[MFA_REQUIRED]"), and the two settings changed
   ("[MASTER_OTP] settings changed by=...", "[ADMIN_ACCESS] allowlist saved
   by=..."). Who it was stays traceable - the first letter and the domain -
   and the address itself is not kept in pm2's log, which is read by more
   people than the audit is. */
const TAGGED_LINE = /\[(?:MASTER_OTP|MFA_REQUIRED|TRUSTED_DEVICE|ADMIN_ACCESS)\]/;
const TAGGED_ADDRESS = /(\[(?:MASTER_OTP|MFA_REQUIRED|TRUSTED_DEVICE|ADMIN_ACCESS)\][^\n]*?\b(?:email|by)=)([^\s@=]+@[^\s@=]+)/g;

/** An e-mail address as a log line may carry it: its first character and its
    domain. Anything that is not an address comes back as it is. Never throws. */
function maskEmail(value) {
    try {
        const text = String(value === null || value === undefined ? "" : value);
        const at = text.lastIndexOf("@");
        if (at < 1 || at === text.length - 1 || /\s/.test(text)) return text;
        if (text.slice(1, at) === MASK) return text;
        return `${text[0]}${MASK}${text.slice(at)}`;
    }
    catch (error) {
        return MASK;
    }
}
exports.maskEmail = maskEmail;

function redact(text) {
    const names = documentNames(text);
    let out = text
        .replace(STRIPE_CLIENT_SECRET, `$1${MASK}`)
        .replace(STRIPE_KEY, `$1${MASK}`)
        .replace(BEARER, `$1${MASK}`)
        .replace(TELNYX_KEY, `$1${MASK}`)
        .replace(SIGNED_TOKEN, MASK)
        .replace(JSON_PAIR, (pair, name, colon) => (isSecretKey(name) ? `"${name}"${colon}"${MASK}"` : pair))
        .replace(ESCAPED_JSON_PAIR, (pair, name, colon) => (isSecretKey(name) ? `\\"${name}\\"${colon}\\"${MASK}\\"` : pair))
        .replace(QUERY_PAIR, (pair, lead, name) => (isSecretKey(name) ? `${lead}${name}=${MASK}` : pair))
        .replace(SIGNED_ADDRESS_PAIR, `$1$2=${MASK}`)
        .replace(DOCUMENT_ADDRESS, `$1${MASK}`);
    /* Two patterns that cannot be found by a plain search for their first
       letters (each begins by looking behind itself) are tried only on text
       that has what each of them needs: on a line of megabytes with neither,
       they were most of the time the whole redaction took. */
    if (ENCODED_ADDRESS_HINT.test(out)) out = out.replace(DOCUMENT_ADDRESS_ENCODED, `$1${MASK}`);
    if (STORED_FAX_HINT.test(out)) out = out.replace(STORED_FAX_NAME, `${MASK}$1`);
    out = out.replace(CARD_CANDIDATE, maskCard);
    for (const name of names) {
        if (out.includes(name)) out = out.split(name).join(MASK);
    }
    if (TAGGED_LINE.test(out)) out = out.replace(TAGGED_ADDRESS, (found, lead, address) => `${lead}${maskEmail(address)}`);
    return out;
}

const WITHHELD = "\n[request log entry withheld: it could not be checked for secrets]\n";
exports.WITHHELD = WITHHELD;

/** The log entry as it may be written to the file. Never throws: an entry that
    cannot be checked is withheld, not written as it is. */
function redactLogText(text) {
    try {
        return redact(typeof text === "string" ? text : String(text));
    }
    catch (error) {
        return WITHHELD;
    }
}
exports.redactLogText = redactLogText;

/* --- what an internal call's answer is, for the log ---------------------------- */

/* default-api writes a line to combined-<date>.log for every call it makes to
   another service, and put the WHOLE answer in it: a list of users, of
   contacts, of numbers - megabytes a line, a gigabyte a day, and every row of
   it somebody's data. What a log needs of an answer is that it came, what it
   said about itself (success, a message, a count), and its shape. So:

     a list            is written as how long it was, never its rows
     text              is kept, cut where it gets long
     an object         keeps its own fields, to a depth and a width; below
                       that, how many fields it had
     anything else     (a number, true, null) is kept

   The result is a copy: the answer itself, which the caller goes on to use,
   is never touched. */
const ANSWER_TEXT_MAX = 300;
const ANSWER_DEPTH_MAX = 4;
const ANSWER_FIELDS_MAX = 40;
/* A field of the line itself that is text - the message, an error's stack -
   is kept much longer: it is what the line is for. */
const LINE_TEXT_MAX = 8000;
exports.ANSWER_LIMITS = Object.freeze({ text: ANSWER_TEXT_MAX, depth: ANSWER_DEPTH_MAX, fields: ANSWER_FIELDS_MAX, lineText: LINE_TEXT_MAX });

const cutText = (text, limit) => (text.length > limit ? `${text.slice(0, limit)}...[cut: ${text.length} characters in all]` : text);

function answerPart(value, depth) {
    if (value === null || value === undefined) return value;
    if (typeof value === "string") return cutText(value, ANSWER_TEXT_MAX);
    if (typeof value === "number" || typeof value === "boolean") return value;
    if (typeof value === "bigint") return String(value);
    if (typeof value === "function" || typeof value === "symbol") return undefined;
    if (Array.isArray(value)) return `[list of ${value.length}]`;
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
    if (value instanceof Uint8Array) return `[${value.byteLength} bytes]`;
    if (value instanceof Error) return cutText(String(value.message || value), ANSWER_TEXT_MAX);
    /* something that flows - a download's stream, a socket - has no fields worth a line */
    if (typeof value.pipe === "function" || typeof value.on === "function") return "[stream]";
    const names = Object.keys(value);
    if (depth >= ANSWER_DEPTH_MAX) return `[object with ${names.length} fields]`;
    const out = {};
    for (const name of names.slice(0, ANSWER_FIELDS_MAX)) {
        const part = answerPart(value[name], depth + 1);
        if (part !== undefined) out[name] = part;
    }
    if (names.length > ANSWER_FIELDS_MAX) out["..."] = `[${names.length - ANSWER_FIELDS_MAX} more fields]`;
    return out;
}

/** A value as a service log may carry it (above). Text within the limit, a
    number, true, false and null come back as they are - the very same value -
    so that a caller can tell that nothing was cut. Never throws: a value that
    cannot be read is said to be withheld. */
function answerForLog(value) {
    try {
        return answerPart(value, 0);
    }
    catch (error) {
        return "[withheld: it could not be read for the log]";
    }
}
exports.answerForLog = answerForLog;

/** SERVICE_LOG_BODIES in default-api's .env: are whole answers written to the
 *  service log, as they were?
 *
 *    full             they are (still through the redaction)
 *    anything else    (unset, a typo) they are not: an answer is summarised
 */
function serviceLogBodies(setting) {
    return String(setting === null || setting === undefined ? "" : setting).trim().toLowerCase() === "full" ? "full" : "summary";
}
exports.serviceLogBodies = serviceLogBodies;

/** The finished line of a service log (errors-<date>.log, combined-<date>.log),
 *  made again with every field that is not plain text or a number summarised
 *  (and text cut only where it is longer than any message or stack is).
 *  `info` is the entry as the logger holds it and `line` the text it made of
 *  it. The same text comes back when there is nothing to summarise, or when
 *  whole answers were asked for (`setting`); otherwise a new line, of the same
 *  fields. Never throws: an entry that cannot be made again is written as its
 *  level and message, and says so. Nothing of `info` is changed. */
function serviceLogLine(info, line, setting) {
    try {
        if (serviceLogBodies(setting) === "full" || !info || typeof info !== "object") return line;
        const out = {};
        let cut = false;
        for (const name of Object.keys(info)) {
            const value = info[name];
            const part = typeof value === "string" ? cutText(value, LINE_TEXT_MAX) : answerForLog(value);
            if (part !== value) cut = true;
            if (part !== undefined) out[name] = part;
        }
        return cut ? JSON.stringify(out) : line;
    }
    catch (error) {
        try {
            return JSON.stringify({ level: String(info && info.level), message: cutText(String(info && info.message), ANSWER_TEXT_MAX), note: "[the entry's other fields are withheld: they could not be summarised]" });
        }
        catch (again) {
            return '{"note":"[service log entry withheld: it could not be written]"}';
        }
    }
}
exports.serviceLogLine = serviceLogLine;

const RAW_BODY_LIMIT = 1024 * 1024;

/** What the logger should describe for a request body. Only a raw (unparsed)
    body is changed: the payment webhook's body reaches the logger as bytes, and
    was written to the file as one number per byte. Parsed, it can be masked by
    name like any other body; unparseable or large, only its size is logged.
    Returns a new value - the request's own body is not touched. Never throws. */
function bodyForLog(body) {
    try {
        if (!(body instanceof Uint8Array)) return body;
        if (body.byteLength > RAW_BODY_LIMIT) return `[raw body, ${body.byteLength} bytes]`;
        try {
            return JSON.parse(Buffer.from(body).toString("utf8"));
        }
        catch (error) {
            return `[raw body, ${body.byteLength} bytes]`;
        }
    }
    catch (error) {
        return "[request body withheld: it could not be read for the log]";
    }
}
exports.bodyForLog = bodyForLog;
