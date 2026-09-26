"""Exempt loopback-only /api/socket-verify from AppRateLimit in default-api dist/app.js.

Refuses to write unless the anchor occurs exactly once and the patch is not already present.
"""
import sys

path = sys.argv[1]
src = open(path).read()

OLD = """        const isWebhookRoute = webhookEndpoints.has(normalizedPath);
        if (!isApiRoute || isPaymentRoute || isWebhookRoute) {
            return next();
        }"""

NEW = """        const isWebhookRoute = webhookEndpoints.has(normalizedPath);
        /* socket-api verifies every socket handshake by calling this endpoint
           from the same host. All of those calls share one IP, so the 140/min
           AppRateLimit turned portal socket connects into 429s once more than
           a handful of users were online. Only the direct loopback call is
           exempt: traffic through nginx also arrives from 127.0.0.1 but always
           carries X-Forwarded-For, so it stays limited. The route itself still
           requires a valid token (AuthMiddleware). */
        const remoteAddress = req.socket && req.socket.remoteAddress;
        const isInternalSocketVerify = normalizedPath === "/api/socket-verify"
            && !req.headers["x-forwarded-for"]
            && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(remoteAddress);
        if (!isApiRoute || isPaymentRoute || isWebhookRoute || isInternalSocketVerify) {
            return next();
        }"""

if "isInternalSocketVerify" in src:
    sys.exit("already patched - nothing written")
n = src.count(OLD)
if n != 1:
    sys.exit(f"anchor found {n} times, expected 1 - nothing written")
open(path, "w").write(src.replace(OLD, NEW))
print("patched")
