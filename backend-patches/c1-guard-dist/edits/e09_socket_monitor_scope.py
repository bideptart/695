"""socket-api dist/src/index.js - carry the claim, and re-resolve at monitor time.

Live on 104.194.8.181 (`mcm-api-new`) at /var/www/prod/socket-api/dist/src/index.js,
md5 89a61bd6334946c2bb7cf56c67535df0, 99,729 bytes. Counted in it:

    may_monitor       0 occurrences
    queue_uuids       0 occurrences
    socket-verify     2 occurrences   <- positive control, the two call sites
    callcenter.monitor 2 occurrences  <- positive control, the publish sites

The browser-facing monitor handler proves the tenant domain off the socket and
refuses you your own call. It checks NO role and NO queue. That is the hole.

THREE EDITS

  1 and 2  the two places socket.user is set from a verified token also take
           `monitor` off it. C2 mints the claim as a SIBLING of `user`, and
           both sites read `...result.user` and nothing else, so without this
           the claim is dropped on the floor.

  3        the monitor handler re-resolves BEFORE it publishes. A claim minted
           once per token would otherwise stay usable for the token's whole
           life after a membership was removed. mcmMonitorScopeNow returns the
           held claim while it is inside its own max_age_seconds and otherwise
           calls socket-verify again, so the window is the max age and not the
           token lifetime. It then forwards `allowed_queue_uuids` for the
           switch to intersect: null means every queue, [] means none, and the
           two must stay different downstream.

THE SWITCH. `MONITOR_SCOPE_ENFORCE`, default **report**, matching the pattern
proven in backend-patches/c2-recordings-scope. Anything but the exact word
`enforce` is report mode: it logs one `would-refuse` line per action and lets
the request through, so a supervisor whose real job is wider than their
membership row says is SEEN before they are refused. Only `enforce` returns
403. A typo cannot silently start refusing customers.

WHAT THIS FILE IS. A webpack bundle whose modules are eval()-wrapped string
literals: newlines are the two characters backslash-n and quotes are
backslash-quote. Every inserted line therefore contains no double quote and no
newline, so it needs no escaping and cannot corrupt the enclosing string.
`node --check` proves the outer file parses; exercise/verify-patched-behaviour.cjs
additionally decodes all nine eval modules and parses each one, with a control
that proves the check can fail.

There is no socket-api source in either bundle. Both edits are determined by
default-api's response shape, read from the live AuthController on the same
host, and by this file's own live bytes.
"""

MARKER = "MCM_C2_SOCKET_MONITOR_V1"


def _take(result_expr):
    """Attach the minted claim. No double quote, no newline: this is inside eval()."""
    return (
        "/*" + MARKER + "*/ "
        "(function(){ try { const r = (" + result_expr + "); const m = r && r.monitor; "
        "const ok = !!m && m.may_monitor === true; "
        "const q = ok ? (m.queue_uuids === null ? null : (Array.isArray(m.queue_uuids) ? m.queue_uuids.map(String) : [])) : []; "
        "const claims = ok ? { may_monitor: true, queue_uuids: q, resolved_at: m.resolved_at, max_age_seconds: m.max_age_seconds } "
        ": { may_monitor: false, queue_uuids: [] }; "
        "if (socket.user && typeof socket.user === 'object') { socket.user.monitor = claims; } "
        "} catch (e) { if (socket.user && typeof socket.user === 'object') { socket.user.monitor = { may_monitor: false, queue_uuids: [] }; } } })();"
    )


OLD_USE = ('socket.user = (_j = (_h = (_g = mainApiResponse === null || mainApiResponse === void 0 ? void 0 '
           ': mainApiResponse.data) === null || _g === void 0 ? void 0 : _g.data) === null || _h === void 0 '
           '? void 0 : _h.result) === null || _j === void 0 ? void 0 : _j.user;')
NEW_USE = OLD_USE + " " + _take(
    "mainApiResponse && mainApiResponse.data && mainApiResponse.data.data && mainApiResponse.data.data.result")

OLD_ENSURE = "if (verified) socket.user = verified;"
NEW_ENSURE = OLD_ENSURE + " " + _take("resp && resp.data && resp.data.data && resp.data.data.result")

# The helper goes beside ensureVerifiedUser: same eval module, same MainApiService_1.
OLD_HELPER = "static async ensureVerifiedUser(socket) {"
NEW_HELPER = (
    "/*" + MARKER + "*/ "
    "static async mcmMonitorScopeNow(socket) { try { "
    "const held = socket && socket.user && socket.user.monitor; "
    "const at = Date.parse(String((held && held.resolved_at) || '')); "
    "const maxAge = Number((held && held.max_age_seconds) || 0); "
    "const age = Number.isFinite(at) ? (Date.now() - at) / 1000 : Infinity; "
    "if (held && held.may_monitor === true && Number.isFinite(at) && maxAge > 0 && age >= 0 && age <= maxAge) return held; "
    "const hs = (socket && socket.handshake) || {}; "
    "const raw = (hs.auth && typeof hs.auth.token === 'string' && hs.auth.token) || (hs.query && (Array.isArray(hs.query.token) ? hs.query.token[0] : hs.query.token)) || ''; "
    "if (!raw) return { may_monitor: false, queue_uuids: [] }; "
    "const h = hs.headers || {}; "
    "const ip = String(h['cf-connecting-ip'] || String(h['x-forwarded-for'] || '').split(',')[0] || '').trim(); "
    "const resp = await MainApiService_1.MainApiService.callMainApi('socket-verify', 'POST', 'Bearer ' + raw, undefined, ip ? { 'cf-connecting-ip': ip, 'x-forwarded-for': ip } : {}); "
    "const r = resp && resp.data && resp.data.data && resp.data.data.result; "
    "const fresh = r && r.monitor; "
    "if (r && r.user && socket) { socket.user = Object.assign({}, r.user); } "
    "const out = (fresh && fresh.may_monitor === true) ? { may_monitor: true, queue_uuids: (fresh.queue_uuids === null ? null : (Array.isArray(fresh.queue_uuids) ? fresh.queue_uuids.map(String) : [])), resolved_at: fresh.resolved_at, max_age_seconds: fresh.max_age_seconds } : { may_monitor: false, queue_uuids: [] }; "
    "if (socket && socket.user && typeof socket.user === 'object') { socket.user.monitor = out; } "
    "return out; "
    "} catch (e) { return { may_monitor: false, queue_uuids: [] }; } } "
    + OLD_HELPER
)

OLD_HANDLER = ("            data.domain = trustedDomain;\\n"
               "            data.supervisor_extension = trustedExtension;")
NEW_HANDLER = (
    "            /*" + MARKER + "*/ "
    "const mcmScope = await SocketController.mcmMonitorScopeNow(socket); "
    "const mcmEnforce = String(process.env.MONITOR_SCOPE_ENFORCE || '').trim() === 'enforce'; "
    "if (mcmScope.may_monitor !== true) { "
    "console.warn(JSON.stringify({ kind: 'monitor-scope', decision: mcmEnforce ? 'refused' : 'would-refuse', "
    "reason: 'no watchable contact centre', requested_by: (socket.user && (socket.user.uuid || socket.user.user_uuid)) || '', "
    "domain: trustedDomain, at: new Date().toISOString() })); "
    "if (mcmEnforce) { if (typeof callback === 'function') callback({ status: 403, ok: false, "
    "error: 'You can only listen to calls in the contact centres you look after.' }); return; } } "
    "data.allowed_queue_uuids = (mcmScope.may_monitor === true) ? mcmScope.queue_uuids : []; "
    "data.monitor_scope_enforced = mcmEnforce;\\n"
    + OLD_HANDLER
)

SPEC = {
    "marker": MARKER,
    "service": "socket-api (104.194.8.181, /var/www/prod/socket-api/dist)",
    "target": "src/index.js",
    "expected_md5": "89a61bd6334946c2bb7cf56c67535df0",
    # THE BASE PIN. Anchors alone let this edit apply to bytes nobody in this
    # programme had read: another session rewrote the live bundle on 21 Sep at
    # 14:03. Both bases are NAMED rather than one quietly replacing the other.
    "require_md5": [
        "89a61bd6334946c2bb7cf56c67535df0",
        "93518945669af4363c6c261adae54400",
        "a68e821e0cd3fbb1d59f89392cef6abc",
        "22228aaa304a379d0c84e226ac0d05fa",
        "f5d4d2f16ec7c518ad6079fb29da4174",
        "fc272eaf055d3ccf4a034d7050950585",
    ],
    "require_md5_notes": {
        "f5d4d2f16ec7c518ad6079fb29da4174":
            "181 on 22 Sep 11:40:55, 100,600 bytes, read read-only",
        "fc272eaf055d3ccf4a034d7050950585":
            "the SAME bytes with the 259-byte secret redacted - the 22 Sep replica",
        "89a61bd6334946c2bb7cf56c67535df0": "the 15 Sep pinned replica this edit was written against",
        "93518945669af4363c6c261adae54400": "181 on 21 Sep 14:03:35, 100,560 bytes, read read-only",
        # Each redacted replica is named OUTRIGHT beside the live md5 it stands
        # for. The pin is not widened to "anything of about the right shape":
        # these are four exact files, two live and two the harness patches.
        "a68e821e0cd3fbb1d59f89392cef6abc":
            "the 15 Sep replica with the 259-byte secret redacted - the copy in this repository. "
            "See docs/INCIDENT-INTERNAL-SECRET-IN-REPO-2026-09-21.md",
        "22228aaa304a379d0c84e226ac0d05fa":
            "the 21 Sep 14:03 bytes with the same redaction - the copy in this repository, "
            "committed at backend-patches/c1-guard-dist/live-bytes/20260921-1403/ and at "
            "backend-patches/live-bytes-181/20260921T1806Z/",
    },
    "anchors": [
        ("MCM_VERIFIED_TENANT_V1", 4),
        ("ensureVerifiedUser", 4),
        ("MainApiService_1.MainApiService.callMainApi", 4),
        (OLD_USE, 1),
        (OLD_ENSURE, 1),
        (OLD_HELPER, 1),
        (OLD_HANDLER, 1),
    ],
    "edits": [
        ("claims on the handshake verification", OLD_USE, NEW_USE, 1),
        ("claims on the once-a-minute re-verification", OLD_ENSURE, NEW_ENSURE, 1),
        ("mcmMonitorScopeNow beside ensureVerifiedUser", OLD_HELPER, NEW_HELPER, 1),
        ("re-resolve and refuse before publishing a monitor action", OLD_HANDLER, NEW_HANDLER, 1),
    ],
    "install": [],
    "guard_keys": [],
}
