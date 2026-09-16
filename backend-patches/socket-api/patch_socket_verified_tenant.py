#!/usr/bin/env python3
"""socket-api: live calls and monitor actions only for the VERIFIED tenant (15 Sep 2026).

Follows patch_live_calls_monitoring.py, which fixed MAIN_API_URL so sockets are
verified at all. Four changes, all in the same live bundle.

1. THE BROWSER'S REAL ADDRESS GOES TO THE AUTH CHECK
   socket-api verifies a browser by calling default-api /api/socket-verify from
   127.0.0.1. default-api's AuthMiddleware judges the IP allowlist on the
   request's address, and when a company's allow list refuses it, it DESTROYS
   every session that person has. So the first company to switch on an allow
   list would be signed out on every socket connect. (Measured 15 Sep: of 78
   tenants none has an allow list on; one has an empty block list - safe today,
   not safe tomorrow.) nginx overwrites CF-Connecting-IP / X-Forwarded-For with
   the real client address for socket2, the same headers api2 requests carry,
   so they are forwarded to the check.

2. A SOCKET THAT FAILED TO VERIFY IS RE-CHECKED WHEN IT ASKS FOR SOMETHING
   Verification happens once, at connect. A default-api blip at that moment
   would leave a signed-in person unverified for the whole session. At most
   once a minute, a sensitive request re-runs the check.

3. LIVE CALLS ONLY FOR THE VERIFIED TENANT
   `campaign-live-calls` read live calls for whatever domain the browser named,
   and emitSwitchLiveCalls fell back to that domain too. Proven 15 Sep with a
   made-up token: the socket connected and received a tenant's live-call
   snapshot. Now the domain is the verified one; without it the request is
   answered 401 and nothing is read.

4. LISTEN / WHISPER / BARGE / TAKEOVER NEED A VERIFIED SUPERVISOR
   `call-monitor` used the browser's domain when the token did not verify, so
   an unverified socket could name another tenant's call. Now it is refused.

Usage: python3 patch_socket_verified_tenant.py [--apply]; then pm2 restart socket-api
"""

import hashlib
import os
import shutil
import sys
import tempfile
import time

BUNDLE = "/var/www/prod/socket-api/dist/src/index.js"
MARKER = "MCM_VERIFIED_TENANT_V1"

EDITS = [
    (
        "callMainApi accepts extra headers",
        'MainApiService.callMainApi = async (endpoint, method = \\"GET\\", token, data) => {',
        'MainApiService.callMainApi = async (endpoint, method = \\"GET\\", token, data, extraHeaders) => {',
    ),
    (
        "extra headers merged",
        '        const headers = {\\n'
        '            Authorization: (token === null || token === void 0 ? void 0 : token.startsWith(\\"Bearer \\")) ? token : `Bearer ${token}`,\\n'
        '        };',
        '        const headers = Object.assign({}, extraHeaders || {}, {\\n'
        '            Authorization: (token === null || token === void 0 ? void 0 : token.startsWith(\\"Bearer \\")) ? token : `Bearer ${token}`,\\n'
        '        });',
    ),
    (
        "socket-verify carries the client address",
        'callMainApi(\\"socket-verify\\", // Main API endpoint\\n'
        '                    \\"POST\\", token);',
        'callMainApi(\\"socket-verify\\", // Main API endpoint\\n'
        '                    \\"POST\\", token, undefined, (() => { /* ' + MARKER + ': the allowlist is judged on the browser, not on 127.0.0.1 */ const h = (socket && socket.handshake && socket.handshake.headers) || {}; const ip = String(h[\\"cf-connecting-ip\\"] || String(h[\\"x-forwarded-for\\"] || \\"\\").split(\\",\\")[0] || \\"\\").trim(); return ip ? { \\"cf-connecting-ip\\": ip, \\"x-forwarded-for\\": ip } : {}; })());',
    ),
    (
        "re-verify helper",
        '    static async emitSwitchLiveCalls(socket, doc, campaignResp) {',
        '    /* ' + MARKER + ': verify a socket that has no verified user, at most once a minute. */\\n'
        '    static async ensureVerifiedUser(socket) {\\n'
        '        try {\\n'
        '            if (!socket || (socket.user && socket.user.domain)) return socket && socket.user;\\n'
        '            const now = Date.now();\\n'
        '            if (socket.__mcmVerifyAt && now - socket.__mcmVerifyAt < 60000) return socket.user;\\n'
        '            socket.__mcmVerifyAt = now;\\n'
        '            const hs = socket.handshake || {};\\n'
        '            const raw = (hs.auth && typeof hs.auth.token === \\"string\\" && hs.auth.token) || (hs.query && (Array.isArray(hs.query.token) ? hs.query.token[0] : hs.query.token)) || \\"\\";\\n'
        '            if (!raw || raw === secret_1.default.PRIVATE_CALL_SECRET) return socket.user;\\n'
        '            const h = hs.headers || {};\\n'
        '            const ip = String(h[\\"cf-connecting-ip\\"] || String(h[\\"x-forwarded-for\\"] || \\"\\").split(\\",\\")[0] || \\"\\").trim();\\n'
        '            const resp = await MainApiService_1.MainApiService.callMainApi(\\"socket-verify\\", \\"POST\\", `Bearer ${raw}`, undefined, ip ? { \\"cf-connecting-ip\\": ip, \\"x-forwarded-for\\": ip } : {});\\n'
        '            const verified = resp && resp.data && resp.data.data && resp.data.data.result && resp.data.data.result.user;\\n'
        '            if (verified) socket.user = verified;\\n'
        '        }\\n'
        '        catch (error) {\\n'
        '            console.warn(\\"SocketController ~ ensureVerifiedUser: not verified:\\", (error && error.message) || error);\\n'
        '        }\\n'
        '        return socket && socket.user;\\n'
        '    }\\n'
        '    static async emitSwitchLiveCalls(socket, doc, campaignResp) {',
    ),
    (
        "live calls only for the verified tenant",
        'socket.on(\\"campaign-live-calls\\", async (doc, callback) => {\\n'
        '            doc = Object.assign(Object.assign({}, doc), { socketId: socket.id });\\n',
        'socket.on(\\"campaign-live-calls\\", async (doc, callback) => {\\n'
        '            doc = Object.assign(Object.assign({}, doc), { socketId: socket.id });\\n'
        '            /* ' + MARKER + ': the tenant comes from the verified token, never from the browser. */\\n'
        '            await SocketController.ensureVerifiedUser(socket);\\n'
        '            const verifiedLiveDomain = String((socket.user && socket.user.domain) || \\"\\").trim();\\n'
        '            if (!verifiedLiveDomain) {\\n'
        '                if (typeof callback === \\"function\\") callback({ status: 401, success: false, message: \\"Sign in again to see live calls.\\" });\\n'
        '                return;\\n'
        '            }\\n'
        '            doc.domain = verifiedLiveDomain;\\n',
    ),
    (
        "switch snapshot domain",
        'const domain = String((socket && socket.user && socket.user.domain) || (doc && doc.domain) || \\"\\").trim();',
        'const domain = String((socket && socket.user && socket.user.domain) || \\"\\").trim();',
    ),
    (
        "call-monitor refuses without a verified supervisor",
        '            const user = (socket && socket.user) || {};\\n'
        '            const trustedDomain = String(user.domain || \\"\\").trim();\\n'
        '            const trustedExtension = String(user.extension || \\"\\").trim();\\n'
        '            if (trustedDomain) data.domain = trustedDomain;\\n'
        '            if (trustedExtension) data.supervisor_extension = trustedExtension;\\n',
        '            await SocketController.ensureVerifiedUser(socket);\\n'
        '            const user = (socket && socket.user) || {};\\n'
        '            const trustedDomain = String(user.domain || \\"\\").trim();\\n'
        '            const trustedExtension = String(user.extension || \\"\\").trim();\\n'
        '            /* ' + MARKER + ': a monitor action never uses a domain the browser named. */\\n'
        '            if (!trustedDomain || !trustedExtension) {\\n'
        '                if (typeof callback === \\"function\\") callback({ status: 401, ok: false, error: \\"Sign in again to monitor calls.\\" });\\n'
        '                return;\\n'
        '            }\\n'
        '            data.domain = trustedDomain;\\n'
        '            data.supervisor_extension = trustedExtension;\\n',
    ),
]


def patch(text):
    if MARKER in text:
        return text, "already applied"
    out = text
    for name, old, new in EDITS:
        n = out.count(old)
        if n != 1:
            raise SystemExit("REFUSING (%s): expected 1 anchor, found %d" % (name, n))
        out = out.replace(old, new, 1)
    if "(doc && doc.domain)" in out[out.find("static async emitSwitchLiveCalls"):out.find("static async emitSwitchLiveCalls") + 600]:
        raise SystemExit("REFUSING: the switch snapshot still reads the browser's domain")
    if out.count(MARKER) != 4:
        raise SystemExit("REFUSING: marker count %d, expected 4" % out.count(MARKER))
    return out, "patched"


def main():
    apply = "--apply" in sys.argv
    text = open(BUNDLE).read()
    out, state = patch(text)
    print("bundle %s %s -> %s" % (state, hashlib.md5(text.encode()).hexdigest(), hashlib.md5(out.encode()).hexdigest()))
    if patch(out)[1] != "already applied":
        raise SystemExit("REFUSING: not idempotent")
    if not apply:
        tmp = tempfile.mkdtemp(prefix="socketapi-v2-dry-")
        open(os.path.join(tmp, "index.js"), "w").write(out)
        print("dry run: %s/index.js" % tmp)
        return 0
    if state == "patched":
        backup = BUNDLE + ".bak-verifiedtenant-" + time.strftime("%Y%m%d-%H%M%S")
        shutil.copy2(BUNDLE, backup)
        open(BUNDLE, "w").write(out)
        print("installed (backup %s). NOW: pm2 restart socket-api" % backup)
    return 0


if __name__ == "__main__":
    sys.exit(main())
