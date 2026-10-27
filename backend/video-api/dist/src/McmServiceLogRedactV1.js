"use strict";
/* MCM_SOCKET_LOG_REDACT_V1 / MCM_VIDEO_LOG_REDACT_V1 - what socket-api and video-api may write into their logs
 * (26 Oct 2026; owner rule "no user data exposed in any way").
 *
 * socket-api wrote the whole answer of every main-API call into logs/combined-<date>.log (for socket-verify: the
 * person's users row with the bcrypt password hash, the session JWT, stripe_token, the voicemail PIN, the e-mail
 * address) and every request body into logs/requests-<date>.log (publish-event bodies carry the JWT). video-api
 * wrote every request body (meeting/validate carries the JWT) and every answer (meeting passwords) into
 * logs/requests-<date>.log.
 *
 * The RULES are notification-api's, unchanged: ./McmLogRedactCoreV1.js is a byte-for-byte copy of
 * notification-api's McmNotifyLogRedactV1.js (server/analytics-kits/lib/mcm-log-redact-core-v1.js). Default-deny:
 *   never written   keys, passwords, tokens, PINs, sign-in codes, Authorization / Bearer values, bcrypt hashes,
 *                   JWTs, Stripe / AWS keys (by name AND by shape), reset / invite links
 *   masked          an e-mail address -> a***@domain, a phone number -> ***123, an outside IPv4 -> a.b.c.x,
 *                   a link -> scheme and host
 *   length only     names, texts, any field the rules do not know ("[37 chars]")
 *   kept            route, status, time taken, ids, dates, small numbers, extensions, domains, types / events /
 *                   status words, a kit's smoke reference (*-smoke-<UTC stamp>)
 * This file adds only what the two services need around those rules:
 *   middleware()    the request logger: the same file, the same two lines per request as before
 *                   ("[ts] Request: <METHOD> <host><url> - Body: {...}" / "[ts] [<ms> ms] Response: <status> -
 *                   Body: {...}"), bodies redacted; written synchronously (socket-api, as before) or with
 *                   fs.appendFile (video-api, as before: { async: true }); a NEW file is created mode 0640
 *   fileOptions()   for winston's File transports: { flags: "a", mode: 0o640 } (a new file is created 0640)
 *   winstonFormat() / installConsole()   the core's, unchanged
 * Only the WRITTEN text changes: the request the handlers see and the answer the caller gets are untouched.
 * Nothing here throws into a request.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const fs = require("fs");
const core = require("./McmLogRedactCoreV1.js");

exports.MARKERS = ["MCM_SOCKET_LOG_REDACT_V1", "MCM_VIDEO_LOG_REDACT_V1"];
exports.CORE_MARKER = core.MARKER;
exports.core = core;
const FILE_MODE = 0o640;
exports.FILE_MODE = FILE_MODE;
const WITHHELD = core.WITHHELD;

function appendSync(file, text) {
    try { fs.appendFileSync(file, text, { mode: FILE_MODE }); } catch (e) { /* a full disk must not fail the request */ }
}
function appendAsync(file, text) {
    try {
        fs.appendFile(file, text, { mode: FILE_MODE }, (error) => {
            if (error) { try { console.error("Logger write error:", (error && error.message) || "unknown"); } catch (e) { /* ignore */ } }
        });
    } catch (e) { /* ignore */ }
}

/** The request logger (replaces the body of src/middleware/Logger.ts). opts.async: fs.appendFile, as video-api did. */
function middleware(req, res, next, logFilePath, opts) {
    const append = opts && opts.async ? appendAsync : appendSync;
    const started = process.hrtime.bigint();
    const skip = req.url === "/api/v1/view-logs";
    if (!skip) {
        let line;
        try { line = core.requestLine(new Date().toISOString(), req.method, req.headers && req.headers.host, req.url, req.body); }
        catch (e) { line = `[${new Date().toISOString()}] Request: ${req.method} ${WITHHELD}\n`; }
        append(logFilePath, line);
    }
    const oldEnd = res.end;
    res.end = function (body) {
        if (!skip) {
            let line;
            try {
                const ms = Number((process.hrtime.bigint() - started) / 1000000n);
                line = core.responseLine(new Date().toISOString(), res.statusCode, ms, typeof body === "function" ? undefined : body);
            }
            catch (e) { line = `[${new Date().toISOString()}] Response: ${res.statusCode} - Body: ${WITHHELD}\n\n`; }
            append(logFilePath, line);
        }
        return oldEnd.apply(res, arguments);
    };
    next();
}
exports.middleware = middleware;

/** Options for a winston File transport: append, and a new file is created 0640. */
exports.fileOptions = () => ({ flags: "a", mode: FILE_MODE });
exports.winstonFormat = (winston) => core.winstonFormat(winston);
exports.installConsole = (target) => core.installConsole(target);

/* the line rewriters of the core, for tools/redact-existing (lib/mcm-redact-existing-v1.cjs) */
exports.redactRequestLogLine = core.redactRequestLogLine;
exports.redactWinstonLine = core.redactWinstonLine;
exports.redactFreeLine = core.redactFreeLine;
exports.isSecretKey = core.isSecretKey;
exports.isPhoneKey = core.isPhoneKey;
exports.redactValue = core.redactValue;
exports.redactJsonText = core.redactJsonText;
exports.scrubText = core.scrubText;
