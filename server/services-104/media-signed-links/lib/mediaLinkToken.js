"use strict";
/* MCM_MEDIA_SIGNED_LINKS_V1
 *
 * Signed, short-lived, per-object links for the public media route
 *
 *     GET /api/media/direct/:uuid/:type/:file_name?exp=<unix seconds>&sig=<hex>
 *
 * which answers with NO session for two types only: `fax` (the carrier fetches
 * the PDF we hand it) and `video_recording` (the meeting recording viewer).
 * Before this the link was the object name alone, and the names are guessable
 * (`inbound-<faxId>.pdf`, `<room>_<timestamp>.webm`).
 *
 * sig = HMAC-SHA256(MEDIA_LINK_SECRET,
 *         "mcm-media-link/v1\n" + lower(uuid) + "\n" + type + "\n" + file_name + "\n" + exp)
 * as 64 lowercase hex characters. uuid/type/file_name are the DECODED path
 * segments (what Express hands the route), so the signer and the verifier agree
 * whatever percent-encoding the URL carries.
 *
 * ONE FILE, COPIED. The same file is installed as
 *     default-api  dist/helpers/mediaLinkToken.js      (verifies)
 *     sms-api      dist/src/mediaLinkToken.js          (signs fax links)
 *     video-api    dist/src/mediaLinkToken.js          (signs recording links)
 * There is no runtime link between the services beyond the default-api URL
 * they already use; the kit checks the three copies are byte-identical.
 *
 * No dependencies beyond node:crypto. CommonJS. Pure apart from reading
 * process.env and the clock, both of which a caller may override.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const crypto = require("crypto");

exports.MARKER = "MCM_MEDIA_SIGNED_LINKS_V1";
exports.VERSION = "mcm-media-link/v1";

/* How long a link may live, per type. A signer asks for at most this; the
   verifier refuses an `exp` further out than this (plus a little clock skew),
   so a leaked secret-less link can never be stretched. Fax: the carrier
   fetches media_url when it processes the send (Telnyx does not retry an
   errored outbound fax by itself), so minutes in practice; 24 h leaves room
   for a slow queue and for a person who keeps the inbox open all day.
   Video: the viewer streams it now. */
exports.MAX_TTL_SECONDS = Object.freeze({ fax: 24 * 3600, video_recording: 2 * 3600 });
exports.SIGNED_TYPES = Object.freeze(Object.keys(exports.MAX_TTL_SECONDS));
const SKEW_SECONDS = 300;

const SIG_RE = /^[0-9a-f]{64}$/;
const EXP_RE = /^[0-9]{9,12}$/;

const nowSeconds = (now) => Math.floor((typeof now === "number" ? now : Date.now()) / 1000);

function secretsFrom(env) {
    env = env || process.env;
    const out = [];
    for (const name of ["MEDIA_LINK_SECRET", "MEDIA_LINK_SECRET_PREVIOUS"]) {
        const v = String(env[name] == null ? "" : env[name]).trim();
        if (v && out.indexOf(v) === -1) out.push(v);
    }
    return out; // [current, previous?]
}
exports.secretsFrom = secretsFrom;

function canonical(uuid, type, fileName, exp) {
    return [exports.VERSION, String(uuid).trim().toLowerCase(), String(type), String(fileName), String(exp)].join("\n");
}
exports.canonical = canonical;

function hmacHex(secret, text) {
    return crypto.createHmac("sha256", String(secret)).update(text, "utf8").digest("hex");
}

/** The signature for one object and one expiry. Throws when no secret is set. */
function sign(opts) {
    const secret = opts.secret || secretsFrom(opts.env)[0];
    if (!secret) throw new Error("MEDIA_LINK_SECRET is not configured");
    return hmacHex(secret, canonical(opts.uuid, opts.type, opts.file_name, opts.exp));
}
exports.sign = sign;

/* Splits /api/media/direct/<uuid>/<type>/<file> (any prefix before /api is
   kept). Returns null for anything else. */
function parseDirectPath(pathname) {
    const parts = String(pathname || "").split("/");
    const i = parts.lastIndexOf("direct");
    if (i < 2 || parts[i - 1] !== "media" || parts[i - 2] !== "api" || parts.length !== i + 4) return null;
    const dec = (s) => { try { return decodeURIComponent(s); } catch (e) { return null; } };
    const uuid = dec(parts[i + 1]), type = dec(parts[i + 2]), file_name = dec(parts[i + 3]);
    if (!uuid || !type || !file_name) return null;
    return { uuid, type, file_name };
}
exports.parseDirectPath = parseDirectPath;

let warnedNoSecret = false;
/**
 * Adds (or replaces) exp/sig on a /api/media/direct/... link of a signed type.
 * Anything else - another host's link, another route, an unparsable string -
 * comes back unchanged. With no secret configured it also comes back unchanged
 * (and one warning is logged), so a signer never breaks a send during the grace
 * release; in enforce mode such a link is then refused by default-api, which is
 * what the kit's enforce gate checks for first.
 */
function signDirectUrl(url, opts) {
    opts = opts || {};
    if (typeof url !== "string" || url.indexOf("/api/media/direct/") === -1) return url;
    let u;
    try { u = new URL(url); } catch (e) { return url; }
    const p = parseDirectPath(u.pathname);
    if (!p || exports.SIGNED_TYPES.indexOf(p.type) === -1) return url;
    const secret = secretsFrom(opts.env)[0];
    if (!secret) {
        if (!warnedNoSecret) { warnedNoSecret = true; console.warn("[MEDIA_LINK] MEDIA_LINK_SECRET is not set - links are handed out unsigned"); }
        return url;
    }
    const max = exports.MAX_TTL_SECONDS[p.type];
    const ttl = Math.max(60, Math.min(Number(opts.ttlSeconds) || max, max));
    const exp = nowSeconds(opts.now) + ttl;
    u.searchParams.delete("exp");
    u.searchParams.delete("sig");
    u.searchParams.set("exp", String(exp));
    u.searchParams.set("sig", hmacHex(secret, canonical(p.uuid, p.type, p.file_name, exp)));
    return u.toString();
}
exports.signDirectUrl = signDirectUrl;

/* Field names that carry one of OUR fax document links in an sms-api answer. */
const FAX_URL_FIELDS = ["mediaUrl", "storedMediaUrl", "originalMediaUrl", "previewUrl"];
const isPlain = (v) => v !== null && typeof v === "object" && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
/**
 * Re-signs our own /api/media/direct/<company>/fax/<file> links wherever they
 * sit in an answer (a list of rows, one row, a webhook result), fresh each
 * time it is read. Carrier links (another host) are not ours and are left
 * alone. Returns a copy; the input is not changed. Plain objects and arrays
 * only (lean Mongo documents), depth-limited.
 */
function signFaxLinksDeep(value, opts, depth) {
    depth = depth || 0;
    if (depth > 8) return value;
    if (Array.isArray(value)) return value.map((v) => signFaxLinksDeep(v, opts, depth + 1));
    if (!isPlain(value)) return value;
    const out = {};
    for (const k of Object.keys(value)) {
        const v = value[k];
        if (typeof v === "string" && FAX_URL_FIELDS.indexOf(k) !== -1 && v.indexOf("/api/media/direct/") !== -1 && v.indexOf("/fax/") !== -1) {
            out[k] = signDirectUrl(v, opts);
        } else {
            out[k] = signFaxLinksDeep(v, opts, depth + 1);
        }
    }
    return out;
}
exports.signFaxLinksDeep = signFaxLinksDeep;

/**
 * The one decision, for default-api. Input: decoded path params and the raw
 * query values. Output:
 *   { ok: true,  signed: true }                  valid link
 *   { ok: true,  signed: false }                 no exp and no sig at all (the caller applies the mode)
 *   { ok: false, status, reason, message }       present but not valid - always refused, in every mode
 */
function verifyDirect(opts) {
    const type = String(opts.type || "");
    const max = exports.MAX_TTL_SECONDS[type];
    const exp = opts.exp, sig = opts.sig;
    const absent = (v) => v === undefined || v === null || v === "";
    if (absent(exp) && absent(sig)) return { ok: true, signed: false };
    const refuse = (status, reason, message) => ({ ok: false, status, reason, message });
    if (max === undefined) return refuse(403, "type", "This link is not valid.");
    if (typeof exp !== "string" || typeof sig !== "string" || !EXP_RE.test(exp) || !SIG_RE.test(sig))
        return refuse(403, "malformed", "This link is not valid.");
    const secrets = secretsFrom(opts.env);
    if (!secrets.length) return refuse(503, "no_secret", "Signed links are not configured on this server.");
    const now = nowSeconds(opts.now);
    const e = Number(exp);
    if (e < now) return refuse(403, "expired", "This link has expired.");
    if (e - now > max + SKEW_SECONDS) return refuse(403, "too_long", "This link is not valid.");
    const want = Buffer.from(sig, "hex");
    const text = canonical(opts.uuid, type, opts.file_name, exp);
    let good = false;
    for (const s of secrets) {
        const got = Buffer.from(hmacHex(s, text), "hex");
        /* constant time; lengths are both 32 here, checked by SIG_RE */
        if (got.length === want.length && crypto.timingSafeEqual(got, want)) good = true;
    }
    return good ? { ok: true, signed: true } : refuse(403, "bad_sig", "This link is not valid.");
}
exports.verifyDirect = verifyDirect;

/** MEDIA_LINK_MODE: "enforce" refuses unsigned links; anything else (or unset) is the grace "log" mode. */
exports.linkMode = (env) => String((env || process.env).MEDIA_LINK_MODE || "").trim().toLowerCase() === "enforce" ? "enforce" : "log";

/* For log writers. The signature of a link is masked wherever a link is
   written: plain (?sig= &sig=), HTML-escaped (&amp;sig=), JSON-unicode-escaped
   (&sig=) and percent-encoded (%26sig%3D / %3Fsig%3D). `exp` is left
   visible on purpose: it is not a secret, and it is what tells a reader of the
   log why a link was refused. Used by video-api's request logger (which had no
   redaction at all); default-api's and sms-api's requestLogRedaction carry the
   same pattern as a rule of their own. */
const SIG_IN_TEXT = /((?:[?&]|%3F|%26|&amp;|\\u0026|\\u003f)sig(?:=|%3D|\\u003d))(?!\*{5})[0-9A-Fa-f]{64}(?![0-9A-Fa-f])/gi;
exports.SIG_IN_TEXT = SIG_IN_TEXT;
exports.redactLinks = (text) => (typeof text === "string" && /sig/i.test(text) ? text.replace(SIG_IN_TEXT, "$1*****") : text);
