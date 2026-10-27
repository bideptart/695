"use strict";
/* MCM_NOTIFY_PUBLIC_GUARD_V1 - what notification-api's express.static("public") may hand out (26 Oct 2026; owner
 * rule "no user data exposed in any way"; security fixes are in scope).
 *
 * notification-api keeps its Firebase Admin SDK service-account key (FCM_SERVICE_ACCOUNT_FILE_NAME), the cached FCM
 * OAuth access token (fcm_token.json, written by NotificationService) and voip_push.php in public/, and
 * src/app.ts:38 mounted express.static("public") in front of every check: any process on the host could fetch
 * them over HTTP on port 3002 (200, no host check - the static mount runs before InternalServerCall).
 * The service itself reads them from disk (path.resolve(__dirname, "../../public/...")); nothing fetches them over
 * HTTP (all services, the build sources and the frontend searched, 26 Oct 2026).
 *
 * guard(staticMiddleware) wraps the static mount. DEFAULT-DENY: it serves only a file whose extension is a plain
 * web asset (images, fonts, audio / video, css) and whose name does not look like a credential; every other request
 * goes on exactly as if the file were not there (to the request logger, the internal-host check, the routes and the
 * 404), so a key, a token cache, a .json, .php, .pem / .p8 / .p12, a dotfile is never handed out. The files stay
 * where they are: the service goes on reading them from disk.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const path = require("path");

const MARKER = "MCM_NOTIFY_PUBLIC_GUARD_V1";
exports.MARKER = MARKER;
const ALLOWED = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".ico", ".bmp", ".avif", ".css", ".woff", ".woff2",
    ".ttf", ".otf", ".eot", ".mp3", ".wav", ".ogg", ".m4a", ".mp4", ".webm"]);
exports.ALLOWED = ALLOWED;
const CREDENTIAL_NAME = /(^|[._-])(token|tokens|secret|secrets|key|keys|private|credential|credentials|adminsdk|firebase|service[-_]?account|apns|voip|cert|certificate|passwd|password)([._-]|$)/i;

/** May this request path be served from public/? (pure; exported for the tests) */
function allowed(urlPath) {
    let p;
    try { p = decodeURIComponent(String(urlPath || "").split("?")[0]); } catch (e) { return false; }
    if (!p || p.includes("\0")) return false;
    const parts = p.split(/[\\/]+/).filter(Boolean);
    if (!parts.length) return false;
    if (parts.some((x) => x.startsWith(".") || x === "..")) return false;
    const base = parts[parts.length - 1];
    if (CREDENTIAL_NAME.test(base)) return false;
    return ALLOWED.has(path.extname(base).toLowerCase());
}
exports.allowed = allowed;

/** express middleware: the static mount, for allowed files only; anything else continues as if not there. */
function guard(staticMiddleware) {
    return function mcmPublicGuard(req, res, next) {
        let ok = false;
        try { ok = (req.method === "GET" || req.method === "HEAD") && allowed(req.path !== undefined ? req.path : req.url); } catch (e) { ok = false; }
        if (!ok) return next();
        return staticMiddleware(req, res, next);
    };
}
exports.guard = guard;
