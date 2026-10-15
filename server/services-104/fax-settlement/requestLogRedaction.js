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

/* A log is the same few names over and over - and text made to be slow is one
   name a hundred thousand times - so what was decided about a name is kept:
   a short name, and no more of them than a real log has. */
const DECIDED = new Map();
const DECIDED_MAX = 2000;
const DECIDED_NAME_MAX = 120;

/** Is a field of this name secret whatever it holds? Never throws. */
function isSecretKey(name) {
    try {
        const key = String(name === null || name === undefined ? "" : name);
        if (!key) return false;
        const known = DECIDED.get(key);
        if (known !== undefined) return known;
        const lower = key.toLowerCase();
        let secret = SECRET_NAME_PARTS.some((part) => lower.includes(part));
        if (!secret) {
            /* camelCase forms of the two-word parts above: cardNumber, apiKey. */
            const words = wordsOf(key);
            const joined = words.join("_");
            secret = SECRET_NAME_PARTS.some((part) => joined.includes(part)) || words.some((word) => SECRET_NAME_WORDS.has(word));
        }
        if (key.length <= DECIDED_NAME_MAX) {
            if (DECIDED.size >= DECIDED_MAX) DECIDED.clear();
            DECIDED.set(key, secret);
        }
        return secret;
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
const SIGNED_TOKEN = /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;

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
    if (typeof digits !== "string" || !/^\d+$/.test(digits)) return false;
    return cardDigits(digits);
}
exports.looksLikeCardNumber = looksLikeCardNumber;
/* The same, of a string known to be digits only - by arithmetic, with no
   pattern: this is called for every run of digits a log entry has. */
function cardDigits(digits) {
    const first = digits.charCodeAt(0) - 48;
    const second = digits.charCodeAt(1) - 48;
    if (digits.length === 15) return first === 3 && (second === 4 || second === 7) && luhn(digits);
    if (digits.length !== 16) return false;
    const four = first * 1000 + second * 100 + (digits.charCodeAt(2) - 48) * 10 + (digits.charCodeAt(3) - 48);
    const scheme = first === 4
        || (first === 5 && second >= 1 && second <= 5)
        || (four >= 2221 && four <= 2720)
        || four === 6011 || (first === 6 && second === 5) || (four >= 6440 && four <= 6499)
        || (four >= 3528 && four <= 3589);
    return scheme && luhn(digits);
}

/* 15 or 16 digits, optionally in groups, standing on their own - and beginning
   as a card of some scheme begins (2 to 6): a run of digits that begins
   otherwise is never looked at twice. */
const CARD_CANDIDATE = /(?<![A-Za-z0-9_.+-])[2-6][ -]?(?:\d[ -]?){13,14}\d(?![A-Za-z0-9_-])/g;
const CARD_STARS = { 15: "*".repeat(11), 16: "*".repeat(12) };
const maskCard = (found) => {
    /* (15 or 16 characters: there is no space or dash among them) */
    let digits = found;
    if (found.length > 16) {
        digits = "";
        let from = 0;
        for (let i = 0; i < found.length; i += 1) {
            const code = found.charCodeAt(i);
            if (code === 32 || code === 45) {
                if (i > from) digits += found.slice(from, i);
                from = i + 1;
            }
        }
        digits += found.slice(from);
    }
    return cardDigits(digits) ? CARD_STARS[digits.length] + digits.slice(-4) : found;
};

/* --- names, in text that was never parsed --------------------------------- */

/* This runs on every log entry, and whoever sends a request chooses what is in
   it, so every rule below is ONE search with a fixed replacement - no function
   is called for a name that is found, and nothing is tried twice. A name is
   secret in one of two ways, exactly as isSecretKey decides (and the tests
   put thousands of made names through both to hold them together):

     a FRAGMENT anywhere in it      password, token, api_key, apiKey, api-key
                                    (whatever the letters' case)
     a WORD of it on its own        otp, email_otp, verifyOtp, OTPCode -
                                    never hotplug, slotPosition, footprint

   so each kind of text has two patterns: one for the fragments, one for the
   words. A value already hidden is skipped. */
const PART_HINT = `(?:${SECRET_NAME_PARTS.map((part) => part.replace(/_/g, '[^a-z0-9"\\\\]?')).join("|")})`;
/* A word, as wordsOf cuts a name into words: at anything that is not a letter
   or a digit, between a small letter or digit and a capital (verifyOtp), and
   before the last capital of a run that a small letter follows (OTPCode). A
   word is written in one of three ways - otp, Otp, OTP - and each has its own
   edges. The pattern that uses this is NOT case-blind. */
const wordForms = (word) => {
    const upper = word.toUpperCase();
    /* (the letters first, and only then what stands before them: a search
       can run to the next "o", and cannot run to the next "not after a letter") */
    return [
        `${word}(?<![A-Za-z0-9]${word})(?![a-z0-9])`,
        `${upper[0]}${word.slice(1)}(?![a-z0-9])`,
        `${upper}(?<![A-Z]${upper})(?![a-z0-9])(?![A-Z](?![a-z]))`,
    ];
};
const WORD_HINT = `(?:${[...SECRET_NAME_WORDS].flatMap(wordForms).join("|")})`;
/* What a text must have for any of the words to be in it at all: the three
   patterns that go by a word are not tried on a text with none of this. */
const WORD_ANYWHERE = /otp|credential/i;
const NAME_CHAR = '(?:[^"\\\\]|\\\\.)';
/* HOW A NAME IS READ, in all three kinds of text. A name is looked at ONCE for
   a fragment or a word (from its first character, within its first eighty),
   and is then read to its end in one go - there is one place a name can end,
   and it is not tried again. A pattern that instead tried every place in the
   name the fragment could begin at, and every end after it, read whatever
   followed the name again for each of them: a name packed with "cvc" and a
   megabyte of spaces after it took a second and a half. What follows the name
   - the spaces before a colon, a value - is read once. */
/* "name": "value" and "name": 123 in JSON text. The logger masks parsed JSON
   by name itself; this is for a body it could not parse, or logged as text.
   A name begins at a quote that is not itself escaped: text that is JSON
   inside a string is the next rule's, and a pattern that took every escaped
   quote for the beginning of a name took two seconds on a megabyte of them. */
const jsonPair = (hint, flags) => new RegExp(
    `(?<!\\\\)"(?=${NAME_CHAR}{0,80}?${hint})(${NAME_CHAR}{0,200}?)"(\\s*:\\s*)(?!"\\*{5}")(?:"(?:[^"\\\\]|\\\\.)*"|[^\\s,}\\]"[{][^,}\\]]*)`, flags);
const JSON_PAIR = jsonPair(PART_HINT, "gi");
const JSON_PAIR_WORD = jsonPair(WORD_HINT, "g");
const JSON_PAIR_MASKED = `"$1"$2"${MASK}"`;
/* The same pair inside JSON that was itself written into a string - \\"name\\":\\"value\\"
   - as an answer is when it is logged inside another answer. One level of it,
   and a value that is text: that is the shape the logs hold. (The name is
   whatever stands between the two escaped quotes.) */
const ESCAPED_NAME_CHAR = '[^"\\\\]';
const escapedJsonPair = (hint, flags) => new RegExp(
    `\\\\"(?=${ESCAPED_NAME_CHAR}{0,80}?${hint})(${ESCAPED_NAME_CHAR}{0,200}?)\\\\"(\\s*:\\s*)\\\\"(?!\\*{5}\\\\")(?:(?!\\\\").)*?\\\\"`, flags);
const ESCAPED_JSON_PAIR = escapedJsonPair(PART_HINT, "gi");
const ESCAPED_JSON_PAIR_WORD = escapedJsonPair(WORD_HINT, "g");
const ESCAPED_JSON_PAIR_MASKED = `\\"$1\\"$2\\"${MASK}\\"`;
/* ?name=value and &name=value, in the address or a form body. A name is a run
   of the characters a name is written in, and may have ONE other character in
   it - the one a fragment allows between its two words ("card number",
   "api+key"). Each run is taken whole, once (the `(?=(...))\\n` below is how
   a pattern says "take this and do not give any of it back"). */
const QUERY_NAME_CHAR = "[A-Za-z0-9_.%[\\]-]";
const QUERY_NAME_RUN = (group) => `(?=(${QUERY_NAME_CHAR}{0,200}))\\${group}`;
const queryPair = (hint, flags) => new RegExp(
    `([?&])(?=${QUERY_NAME_CHAR}{0,80}?${hint})(${QUERY_NAME_RUN(3)}(?:[^A-Za-z0-9"\\\\=]${QUERY_NAME_RUN(4)})?)=(?!\\*{5}(?:[&\\s"'#]|$))[^&\\s"'#]+`, flags);
const QUERY_PAIR = queryPair(PART_HINT, "gi");
const QUERY_PAIR_WORD = queryPair(WORD_HINT, "g");
const QUERY_PAIR_MASKED = `$1$2=${MASK}`;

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

/* THE SAME DOCUMENT WITH NO `direct/` BEFORE IT. A meeting's recording is also
   asked for as /api/media/<company>/video_recording/<file>, and is kept at the
   store as .../<company>/video_recording/<file>: the company's id, the kind of
   document, the file. A company's id is a uuid, so that is what is looked for
   - <uuid>/fax/<file> and <uuid>/video_recording/<file>, typed or encoded -
   whatever stands before the id. (The search goes to each "/fax/" and
   "/video_recording/" in the text and looks back for the id: it does not walk
   the text an id at a time.) */
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const COMPANY_DOCUMENT = new RegExp(`(\\/(?<=${UUID}\\/)(?:fax|video_recording)\\/)(?!\\*{5}(?:[\\s"'\\\\?#&]|$))[^/\\s"'\\\\?#&]+`, "gi");
const COMPANY_DOCUMENT_ENCODED = new RegExp(`(%2F(?<=${UUID}%2F)(?:fax|video_recording)%2F)(?!\\*{5}(?:[\\s"'\\\\?#&]|$))(?:(?!%2F)[^\\s"'\\\\?#&])+`, "gi");
/* What a text must have for either kind of address to be in it at all. */
const DOCUMENT_KIND_HINT = /(?:fax|video_recording)(?:\/|%2F)/i;

/* The file's name is what opens the document, so it is hidden wherever else
   the same entry carries it: a body that names the file beside its address
   (`fileName`, a recording's `name`), an answer that repeats it. The names are
   learned from the addresses in the text, before those are hidden; a name too
   short to be told from an ordinary word is left out, and so is an entry with
   more addresses than could be a mistake. */
const DOCUMENT_NAME_MIN = 8;
const DOCUMENT_NAMES_MAX = 64;
/* ...and no more addresses are read for their names than an entry of a real
   log has: the addresses themselves are all hidden whatever their number. */
const DOCUMENT_ADDRESSES_READ_MAX = 512;
/* What a text must have for the encoded form of an address, and for a stored
   fax's name, to be in it at all (see the rules). */
const ENCODED_ADDRESS_HINT = /direct%2F/i;
const ENCODED_KIND_HINT = /%2F(?:fax|video_recording)%2F/i;
const STORED_FAX_HINT = /\.(?:pdf|tiff?)(?![A-Za-z0-9])/i;
function documentNames(text) {
    const names = new Set();
    if (!DOCUMENT_KIND_HINT.test(text)) return names;
    const encoded = ENCODED_KIND_HINT.test(text);
    let read = 0;
    for (const pattern of [DOCUMENT_ADDRESS, DOCUMENT_ADDRESS_ENCODED, COMPANY_DOCUMENT, COMPANY_DOCUMENT_ENCODED]) {
        if ((pattern === DOCUMENT_ADDRESS_ENCODED || pattern === COMPANY_DOCUMENT_ENCODED) && !encoded) continue;
        pattern.lastIndex = 0;
        let found;
        while ((found = pattern.exec(text)) !== null) {
            const name = found[0].slice(found[1].length);
            if (name.length >= DOCUMENT_NAME_MIN && !/^\*+$/.test(name)) names.add(name);
            read += 1;
            if (names.size > DOCUMENT_NAMES_MAX || read >= DOCUMENT_ADDRESSES_READ_MAX) { pattern.lastIndex = 0; return names; }
        }
        pattern.lastIndex = 0;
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
const TAGGED_ADDRESS = /(\[(?:MASTER_OTP|MFA_REQUIRED|TRUSTED_DEVICE|ADMIN_ACCESS)\][^\n[]{0,200}?\b(?:email|by)=)([^\s@=]+@[^\s@=]+)/g;

/* --- a person's address or number, as a line may carry it -------------------- */

/* These three are called from the lines default-api writes straight to pm2's
   log - with whatever the caller sent: the sender of a text as the carrier's
   webhook gives it, the address somebody typed to sign in. No ceiling stands
   before them, and a request waits while they work. So each of them looks at
   NO MORE THAN A CONTACT'S LENGTH: an address, a number, a short list of
   either is never longer than this, and anything longer is not looked at at
   all - it is written as a fixed mask and its length. What they do with the
   rest is done a character at a time, or with a search for one character:
   nothing that can try the same text twice. (maskContact once split its text
   on "spaces, a comma, spaces": twenty thousand spaces took a third of a
   second, a hundred and fifty thousand took twenty.) They are timed with the
   rules, on text made to be slow (the timing test), every one of them. */
const CONTACT_MAX = 256;
exports.CONTACT_MAX = CONTACT_MAX;
const tooLongForAContact = (text) => `${MASK}(${text.length} chars)`;
/* What was handed over, as text: a text, a number - and nothing else is made
   into text at all (a list of a million things is not a contact, and making
   it into text is itself work that grows with it): that is a fixed mask. */
const contactText = (value) => {
    if (value === null || value === undefined) return "";
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "bigint" || typeof value === "boolean") return String(value);
    return null;
};
const isSpace = (code) => code === 32 || (code >= 9 && code <= 13);

/** An e-mail address as a log line may carry it: its first character and its
    domain. Anything that is not an address comes back as it is; anything
    longer than a contact is a fixed mask and its length. Never throws. */
function maskEmail(value) {
    try {
        const text = contactText(value);
        if (text === null) return MASK;
        if (text.length > CONTACT_MAX) return tooLongForAContact(text);
        const at = text.lastIndexOf("@");
        if (at < 1 || at === text.length - 1) return text;
        for (let i = 0; i < text.length; i += 1) if (isSpace(text.charCodeAt(i))) return text;
        if (text.slice(1, at) === MASK) return text;
        return `${text[0]}${MASK}${text.slice(at)}`;
    }
    catch (error) {
        return MASK;
    }
}
exports.maskEmail = maskEmail;

/** A telephone number as a log line may carry it: its last four digits. What
    has fewer than seven digits - a short code, "unknown", a name - comes back
    as it is; anything longer than a contact is a fixed mask and its length.
    Never throws. */
function maskPhone(value) {
    try {
        const text = contactText(value);
        if (text === null) return MASK;
        if (text.length > CONTACT_MAX) return tooLongForAContact(text);
        let digits = "";
        for (let i = 0; i < text.length; i += 1) {
            const code = text.charCodeAt(i);
            if (code >= 48 && code <= 57) digits += text[i];
        }
        return digits.length < 7 ? text : `${MASK}${digits.slice(-4)}`;
    }
    catch (error) {
        return MASK;
    }
}
exports.maskPhone = maskPhone;

/** Whoever a line names, by an address or a number - or several, with commas
    or semicolons between them: each as maskEmail or maskPhone writes it.
    Anything longer than a contact is a fixed mask and its length. Never throws. */
function maskContact(value) {
    try {
        const text = contactText(value);
        if (text === null) return MASK;
        if (text.length > CONTACT_MAX) return tooLongForAContact(text);
        let out = "";
        let from = 0;
        /* one pass: a part ends at a comma, a semicolon, or the end */
        for (let i = 0; i <= text.length; i += 1) {
            const code = i < text.length ? text.charCodeAt(i) : 44;
            if (code !== 44 && code !== 59) continue;
            out += contactPart(text.slice(from, i));
            if (i < text.length) out += text[i];
            from = i + 1;
        }
        return out;
    }
    catch (error) {
        return MASK;
    }
}
exports.maskContact = maskContact;
/* One part of a list: the spaces around it stay; a number may be written with
   spaces in it, an address may not - so a part with an address in it is taken
   a word at a time. */
function contactPart(part) {
    let lead = 0;
    while (lead < part.length && isSpace(part.charCodeAt(lead))) lead += 1;
    let end = part.length;
    while (end > lead && isSpace(part.charCodeAt(end - 1))) end -= 1;
    const core = part.slice(lead, end);
    if (!core) return part;
    if (!core.includes("@")) return `${part.slice(0, lead)}${maskPhone(core)}${part.slice(end)}`;
    let out = part.slice(0, lead);
    let from = 0;
    for (let i = 0; i <= core.length; i += 1) {
        if (i < core.length && !isSpace(core.charCodeAt(i))) continue;
        const word = core.slice(from, i);
        out += word.includes("@") ? maskEmail(word) : word;
        if (i < core.length) out += core[i];
        from = i + 1;
    }
    return out + part.slice(end);
}

/* THE RULES, in the order they are applied. Each is one step: text in, text
   out. They are a list - and exported - so that the test of how long each one
   takes (test/redaction-timing.test.cjs) runs every one of them, the very
   functions the logger runs, against text made to be slow to search; a rule
   added here is timed there without anybody remembering to. `names` is what
   documentNames learned from the entry before anything was hidden. */
const RULES = [
    { name: "a payment's client secret", run: (text) => text.replace(STRIPE_CLIENT_SECRET, `$1${MASK}`) },
    { name: "a Stripe key", run: (text) => text.replace(STRIPE_KEY, `$1${MASK}`) },
    { name: "a bearer token", run: (text) => text.replace(BEARER, `$1${MASK}`) },
    { name: "the carrier's key", run: (text) => text.replace(TELNYX_KEY, `$1${MASK}`) },
    { name: "a signed token", run: (text) => (text.includes("eyJ") ? text.replace(SIGNED_TOKEN, MASK) : text) },
    { name: "a secret name in JSON, by a fragment", run: (text) => text.replace(JSON_PAIR, JSON_PAIR_MASKED) },
    { name: "a secret name in JSON, by a word", run: (text) => (WORD_ANYWHERE.test(text) ? text.replace(JSON_PAIR_WORD, JSON_PAIR_MASKED) : text) },
    { name: "a secret name in escaped JSON, by a fragment", run: (text) => text.replace(ESCAPED_JSON_PAIR, ESCAPED_JSON_PAIR_MASKED) },
    { name: "a secret name in escaped JSON, by a word", run: (text) => (WORD_ANYWHERE.test(text) ? text.replace(ESCAPED_JSON_PAIR_WORD, ESCAPED_JSON_PAIR_MASKED) : text) },
    { name: "a secret name in an address, by a fragment", run: (text) => text.replace(QUERY_PAIR, QUERY_PAIR_MASKED) },
    { name: "a secret name in an address, by a word", run: (text) => (WORD_ANYWHERE.test(text) ? text.replace(QUERY_PAIR_WORD, QUERY_PAIR_MASKED) : text) },
    { name: "a signed address", run: (text) => text.replace(SIGNED_ADDRESS_PAIR, `$1$2=${MASK}`) },
    { name: "a document's address", run: (text) => text.replace(DOCUMENT_ADDRESS, `$1${MASK}`) },
    /* Two patterns that cannot be found by a plain search for their first
       letters (each begins by looking behind itself) are tried only on text
       that has what each of them needs: on a line of megabytes with neither,
       they were most of the time the whole redaction took. */
    { name: "a document's address, encoded", run: (text) => (ENCODED_ADDRESS_HINT.test(text) ? text.replace(DOCUMENT_ADDRESS_ENCODED, `$1${MASK}`) : text) },
    { name: "a document's address by the company's id", run: (text) => (DOCUMENT_KIND_HINT.test(text) ? text.replace(COMPANY_DOCUMENT, `$1${MASK}`) : text) },
    { name: "a document's address by the company's id, encoded", run: (text) => (ENCODED_KIND_HINT.test(text) ? text.replace(COMPANY_DOCUMENT_ENCODED, `$1${MASK}`) : text) },
    { name: "a stored fax's name", run: (text) => (STORED_FAX_HINT.test(text) ? text.replace(STORED_FAX_NAME, `${MASK}$1`) : text) },
    { name: "a card number", run: (text) => text.replace(CARD_CANDIDATE, maskCard) },
    {
        name: "a document's name, wherever else the entry has it",
        run: (text, names) => {
            let out = text;
            for (const name of names || []) {
                if (out.includes(name)) out = out.split(name).join(MASK);
            }
            return out;
        },
    },
    { name: "a person's address on a tagged line", run: (text) => (TAGGED_LINE.test(text) ? text.replace(TAGGED_ADDRESS, (found, lead, address) => `${lead}${maskEmail(address)}`) : text) },
];
exports.RULES = RULES;
/* What is done before any rule: the names are learned. Timed with the rules. */
exports.LEARNING = { name: "learning the documents' names", run: (text) => { documentNames(text); return text; } };
exports.learnedNames = documentNames;

function redact(text) {
    const names = documentNames(text);
    let out = text;
    for (const rule of RULES) out = rule.run(out, names);
    return out;
}

const WITHHELD = "\n[request log entry withheld: it could not be checked for secrets]\n";
exports.WITHHELD = WITHHELD;

/* THE CEILING. The request logger runs this on the event loop, on whatever a
   request carried, before anybody has signed in - and default-api accepts five
   megabytes of JSON. Every rule is held to a time on text made to be slow
   (test/redaction-timing.test.cjs) - but that is a list of the texts somebody
   thought of, and the second review found one the first list did not have.
   THIS is what does not rest on a list: a text this long is not searched at
   all. It is written as what it was -
   a length - and nothing of it. (The line ends it began and ended with are
   kept, so that an entry is still an entry and a line a line.) A line of a
   service log is made short BEFORE it gets here (serviceLogLine, below), so
   an ordinary large answer is summarised, not withheld. */
const SCAN_MAX = 256 * 1024;
exports.SCAN_MAX = SCAN_MAX;
/* WHICH REQUEST IT WAS is kept. An entry of the request log begins with a line
   the logger itself made - the time, the method, the address - before any
   body; and after the request's line comes the answer's, which begins with
   its status. Those are read from where they stand: the first two thousand
   characters of the entry, for the head (a pattern tied to the very start, on
   that short piece alone); and, for the status, the eighty characters after
   the first line end - found by a plain search for that one character, not a
   pattern (a request's body is written as JSON, on one line). Neither body
   is searched, and nothing of either is kept. The address is kept WITHOUT
   what follows its "?", and goes through the rules like any short text - it
   may be a document's. An entry that does not begin that way keeps nothing
   but its length. */
const HEAD_MAX = 2048;
const HEAD_OF_AN_ENTRY = /^\n?\[(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z)\] Request: ([A-Z]{1,16}) /;
const STATUS_OF_AN_ANSWER = /^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z\] Response: (\d{3}) - Body: /;
function whichRequest(text) {
    const head = text.slice(0, HEAD_MAX);
    const opened = HEAD_OF_AN_ENTRY.exec(head);
    if (!opened) return "";
    let from = opened[0].length;
    /* default-api writes "IP: <where from> URL: <address>"; the SMS service writes the address at once */
    if (head.startsWith("IP: ", from)) {
        const labelled = head.indexOf(" URL: ", from);
        if (labelled < 0 || labelled - from > 120) return "";
        from = labelled + 6;
    }
    const ends = head.indexOf(" - Body: ", from);
    if (ends < 0) return "";
    let address = head.slice(from, ends);
    const query = address.indexOf("?");
    if (query >= 0) address = address.slice(0, query);
    if (!address || address.length > 1024) return "";
    for (let i = 0; i < address.length; i += 1) if (isSpace(address.charCodeAt(i))) return "";
    const lineEnd = text.indexOf("\n", 1);
    const answered = lineEnd > 0 ? STATUS_OF_AN_ANSWER.exec(text.slice(lineEnd + 1, lineEnd + 81)) : null;
    return ` ${opened[1]} ${opened[2]} ${redact(address)}${answered ? ` -> ${answered[1]}` : ""}`;
}
const tooLongToScan = (text) => {
    let kept = "";
    try { kept = whichRequest(text); } catch (error) { kept = ""; }
    return `${text.startsWith("\n") ? "\n" : ""}[withheld: ${Buffer.byteLength(text, "utf8")} bytes, too long to scan]${kept}${text.endsWith("\n") ? "\n" : ""}`;
};

/** The log entry as it may be written to the file. Never throws: an entry that
    cannot be checked is withheld, not written as it is; one longer than the
    ceiling is withheld without being searched. */
function redactLogText(text) {
    try {
        const entry = typeof text === "string" ? text : String(text);
        return entry.length > SCAN_MAX ? tooLongToScan(entry) : redact(entry);
    }
    catch (error) {
        return WITHHELD;
    }
}
exports.redactLogText = redactLogText;

/** The same with no ceiling: for a file ALREADY ON DISK, read a line at a time
    by a process of its own (install-log-rotation.sh --scrub-old) - nobody's
    request waits for it, and a long line of an old log is searched and kept,
    not thrown away. Never for anything a request can reach. Never throws. */
function redactStoredLogText(text) {
    try {
        return redact(typeof text === "string" ? text : String(text));
    }
    catch (error) {
        return WITHHELD;
    }
}
exports.redactStoredLogText = redactStoredLogText;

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

/* A text that is cut is redacted FIRST, whole: cut first, a signed token under
   an innocent name is its first three hundred characters - its header and the
   beginning of who it is for - with nothing left for the rule to know it by,
   and a "password":"..." that the cut falls inside keeps the beginning of its
   value. (A text within the limit is not cut, and is redacted where it
   stands, in the finished line.) */
const cutText = (text, limit) => {
    if (text.length <= limit) return text;
    return `${redactLogText(text).slice(0, limit)}...[cut: ${text.length} characters in all]`;
};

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
