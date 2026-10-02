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
   name on their own: `otp`, `email_otp`, `verifyOtp` - not `hotplug`. */
const SECRET_NAME_WORDS = new Set(["otp", "totp"]);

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
   inside another address (%2F for /). */
const DOCUMENT_ADDRESS = /(\/api\/media\/direct\/[^/\s"'\\?#&]+\/(?:fax|video_recording)\/)(?!\*{5}(?:[\s"'\\?#&]|$))[^/\s"'\\?#&]+/gi;
const DOCUMENT_ADDRESS_ENCODED = /(%2Fapi%2Fmedia%2Fdirect%2F(?:(?!%2F)[^\s"'\\?#&])+%2F(?:fax|video_recording)%2F)(?!\*{5}(?:[\s"'\\?#&]|$))(?:(?!%2F)[^\s"'\\?#&])+/gi;

function redact(text) {
    return text
        .replace(STRIPE_CLIENT_SECRET, `$1${MASK}`)
        .replace(STRIPE_KEY, `$1${MASK}`)
        .replace(BEARER, `$1${MASK}`)
        .replace(TELNYX_KEY, `$1${MASK}`)
        .replace(JSON_PAIR, (pair, name, colon) => (isSecretKey(name) ? `"${name}"${colon}"${MASK}"` : pair))
        .replace(ESCAPED_JSON_PAIR, (pair, name, colon) => (isSecretKey(name) ? `\\"${name}\\"${colon}\\"${MASK}\\"` : pair))
        .replace(QUERY_PAIR, (pair, lead, name) => (isSecretKey(name) ? `${lead}${name}=${MASK}` : pair))
        .replace(SIGNED_ADDRESS_PAIR, `$1$2=${MASK}`)
        .replace(DOCUMENT_ADDRESS, `$1${MASK}`)
        .replace(DOCUMENT_ADDRESS_ENCODED, `$1${MASK}`)
        .replace(CARD_CANDIDATE, maskCard);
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
