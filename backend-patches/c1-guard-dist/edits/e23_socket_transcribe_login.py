"""socket-api dist/src/index.js - the internal service credential is also a
SOCKET LOGIN, in two places, and one of them returns early from the function the
whole guard chain stands on. Require the socket's real peer address as well as
the credential, report-first.

Chained AFTER e22 (MCM_INTERNAL_SECRET_SOURCE_V1). Live on 104.194.8.181
(`mcm-api-new`) at /var/www/prod/socket-api/dist/src/index.js, pristine md5
93518945669af4363c6c261adae54400.

================================================================================
THE TWO PLACES, AS THEY ARE COMPILED IN TODAY
================================================================================

1 · `SocketController.ensureVerifiedUser` - the function e14, e16 and e18 all
    call before they stamp a verified tenant on an event:

        if (!raw || raw === secret_1.default.PRIVATE_CALL_SECRET) return socket.user;

    A socket presenting the string as its handshake token RETURNS EARLY, so the
    `socket-verify` call to default-api never happens. This is a bypass of the
    verification, not merely a shortcut past it.

2 · the connection middleware, `exports.io.use(...)`:

        if (authToken === secret_1.default.PRIVATE_CALL_SECRET) {
            socket.user = { type: "transcribe" };
        }

    which logs the socket in as an identity that belongs to no company.

Both compare with `===`, which is not constant time, and both read the value
from the bundle's own settings - which, before e22, was a literal compiled into
the file. Anyone holding that literal was a valid socket login.

================================================================================
WHO LEGITIMATELY USES THE `transcribe` LOGIN - AND THE HONEST ANSWER IS NOBODY
WE CAN NAME
================================================================================

Searched on 181, read-only, 21 Sep 2026, over every file under /opt,
/var/www/prod and /etc/freeswitch, excluding node_modules:

  `transcribe-con`     found ONLY in socket-api's own bundle and its .bak files
  `transcribe-detail`  socket-api's bundle, and chat-api's bundle once
  CONTROL `socket.io`  17 files - the walk does reach client code

So nothing on this host opens that socket. chat-api's single reference is the
other end of the NATS subject socket-api publishes (`chat.transcribe.detail`),
not a client. The unified frontend does not use it either: `transcribe-con` in
this repository matches only the committed replica of the bundle (control:
`socket.io` matches three files under src/).

**The consumer is therefore NOT ESTABLISHED, and it may be off-host.** That is
precisely why this edit is REPORT-FIRST. `INTERNAL_SOCKET_ENFORCE` is unset when
it ships: a socket that would be refused is logged and allowed. A working day of
those lines names the real consumer, or proves there is none, BEFORE anything
refuses. Do not flip it before then.

================================================================================
WHAT THIS EDIT DOES
================================================================================

`mcmInternalSocketDecide(socket, token, where)` is added beside the constant-time
comparator e22 installed in the settings module, so both call sites - which are
in different webpack modules and both already import it as `secret_1` - share
ONE decision.

  THE CREDENTIAL. Compared with e22's `mcmInternalTokenOk`, constant time, and
  accepting `PRIVATE_CALL_SECRET_NEXT` as well, so a socket client can be moved
  to the new value at any point in the rotation. An unset secret matches
  nothing, so the credential path is DEAD rather than open.

  THE PEER ADDRESS. The kernel's view of who opened the connection, which no
  header can change, read in this order:
      socket.request.connection.remoteAddress   the raw node socket
      socket.conn.remoteAddress                 engine.io's copy
      socket.handshake.address                  socket.io's copy of the same
  normalised out of IPv6-mapped form, and required to be loopback or one of the
  docker ranges e21 already names (`10.0.20.`, `10.0.10.`, `172.17.`).

  A FORWARDED HEADER IS NEVER READ FOR THE DECISION. `x-forwarded-for` and
  `cf-connecting-ip` go into the log line only.

  READ THIS BEFORE TRUSTING THE PEER TEST. A loopback peer means the real client
  ONLY while nothing proxies this port. Measured on 181 on 21 Sep: no enabled
  nginx site mentions port 3003 at all (`grep -rln 3003 /etc/nginx/sites-enabled/`
  returns nothing), and the firewall drops new connections to 3003 from anything
  but loopback, the host's own address and `172.16.0.0/12` (`iptables -S`, chain
  MCM-APP-PORTS). IF AN NGINX SITE IS EVER PUT IN FRONT OF THIS PORT, every
  browser in the world becomes a loopback peer and this test becomes worthless.
  The replacement would then be a header that THAT nginx sets itself and strips
  from the incoming request - never one the client can write. This paragraph is
  where to change it.

WHAT A `transcribe` SOCKET CAN REACH, AND WHY NO ALLOWLIST IS ADDED HERE.
`SocketController.connection` dispatches on `socket.user.type` and RETURNS into
`connectionTranscribe` for this identity, so a transcribe socket has exactly
three handlers bound and no others exist on it:

    transcribe-con      join the `transcribe` room
    transcribe-detail   publish NATS `chat.transcribe.detail`
    disconnect          a log line

None of the call-control events e14 to e19 guard is ever registered on such a
socket. The second belt is the stamp itself: `{type:"transcribe"}` has no
`domain` and no `extension`, so `mcmStampTenant` returns false and the switch
half reads `no-tenant-on-request`. The harness asserts BOTH, because an
allowlist that duplicates a dispatch that already exists is a second thing to
keep in step with the first.

WHAT HAPPENS UNDER ENFORCE. `ensureVerifiedUser` stops returning early: it
clears `socket.user` and returns null, so every stamp downstream fails closed.
The connection middleware refuses the handshake through `next(new Error(...))`,
which is socket.io's own refusal path. Under report - the shipped default -
neither happens; one line is logged and today's behaviour continues.
"""

MARKER = "MCM_INTERNAL_SOCKET_LOGIN_V1"

# ---------------------------------------------------------------- anchor T1
# e22's comparator, in the settings module. The decision goes beside it so both
# call sites share one.
OLD_SHARED = "    mcmSameInternalSecret: mcmSameInternalSecret,\\n"

NEW_SHARED = (
    "    mcmSameInternalSecret: mcmSameInternalSecret,\\n"
    "    /*" + MARKER + " -- the internal credential is also a SOCKET LOGIN, and in"
    " ensureVerifiedUser it returns EARLY, skipping the verification every call-control guard"
    " stands on. It now needs the socket's REAL peer address as well as the credential. A"
    " forwarded header is never read for the decision - only for the log line - and a loopback"
    " peer only means the real client while nothing proxies this port, which is true on this"
    " host today and is measured in edits/e23_socket_transcribe_login.py. Report-first under"
    " INTERNAL_SOCKET_ENFORCE: unset logs a would-refuse line and allows.*/\\n"
    "    mcmInternalSocketDecide: (socket, token, where) => { try { "
    "const t = mcmInternalTokenOk(token); "
    "if (!t.ok) return { matched: false, allow: false, reason: t.which }; "
    "const req = (socket && socket.request) || {}; "
    "const hs = (socket && socket.handshake) || {}; "
    "const raw = String((req.connection && req.connection.remoteAddress) "
    "|| (req.socket && req.socket.remoteAddress) "
    "|| (socket && socket.conn && socket.conn.remoteAddress) "
    "|| hs.address || '').trim().toLowerCase(); "
    "const ip = raw.replace(/^::ffff:/, ''); "
    "const nets = ['10.0.20.', '10.0.10.', '172.17.']; "
    "let peerOk = ip === '127.0.0.1' || ip === '::1' || ip.indexOf('127.') === 0; "
    "for (let i = 0; i < nets.length; i++) { if (ip.indexOf(nets[i]) === 0) peerOk = true; } "
    "const enforce = String(process.env.INTERNAL_SOCKET_ENFORCE || '').trim() === 'enforce'; "
    "if (peerOk && ip) return { matched: true, allow: true, reason: 'peer-internal', peer_ip: ip, which: t.which }; "
    "const h = (hs.headers) || {}; "
    "console.warn(JSON.stringify({ kind: 'internal-socket', "
    "decision: enforce ? 'refused' : 'would-refuse', reason: ip ? 'peer-not-internal' : 'peer-unreadable', "
    "where: String(where || ''), peer_ip: ip, credential: t.which, "
    "forwarded_for: String(h['x-forwarded-for'] || ''), cf_ip: String(h['cf-connecting-ip'] || ''), "
    "at: new Date().toISOString() })); "
    "return { matched: true, allow: !enforce, reason: ip ? 'peer-not-internal' : 'peer-unreadable', "
    "peer_ip: ip, which: t.which }; } "
    "catch (e) { return { matched: false, allow: false, reason: 'decide-failed' }; } },\\n"
)

# ---------------------------------------------------------------- anchor T2
# The early return inside ensureVerifiedUser.
OLD_EARLY = "if (!raw || raw === secret_1.default.PRIVATE_CALL_SECRET) return socket.user;"

NEW_EARLY = (
    "/*" + MARKER + " -- this line used to return EARLY for anything presenting the internal"
    " credential, so the socket-verify call below never ran. The credential now also needs an"
    " internal peer address. Under enforce the user is cleared, so every stamp downstream fails"
    " closed.*/ "
    "if (!raw) return socket.user;\\n"
    "            const mcmInt = secret_1.default.mcmInternalSocketDecide(socket, raw, 'ensureVerifiedUser');\\n"
    "            if (mcmInt.matched) { if (mcmInt.allow) return socket.user; socket.user = null; return null; }"
)

# ---------------------------------------------------------------- anchor T3
# The connection middleware's credential login.
OLD_LOGIN = (
    "if (authToken === secret_1.default.PRIVATE_CALL_SECRET) {\\n"
    "                    socket.user = { type: \\\"transcribe\\\" };\\n"
    "                }\\n"
    "                else {\\n"
)

NEW_LOGIN = (
    "/*" + MARKER + " -- a bare credential used to be a socket login from anywhere this port"
    " could be reached. It now needs an internal peer address too, and under enforce the"
    " handshake is refused through socket.io's own next(error) path. A transcribe socket gets"
    " only transcribe-con, transcribe-detail and disconnect: SocketController.connection"
    " dispatches on the type and returns, so no call-control handler is ever bound to it.*/\\n"
    "                const mcmInt = secret_1.default.mcmInternalSocketDecide(socket, authToken, 'connection');\\n"
    "                if (mcmInt.matched && mcmInt.allow) {\\n"
    "                    socket.user = { type: \\\"transcribe\\\" };\\n"
    "                }\\n"
    "                else if (mcmInt.matched) {\\n"
    "                    return next(new Error('Unauthorized: the internal credential is not accepted from this address'));\\n"
    "                }\\n"
    "                else {\\n"
)

SPEC = {
    "marker": MARKER,
    "rollback_markers": [],
    "service": "socket-api (104.194.8.181, /var/www/prod/socket-api/dist)",
    "target": "src/index.js",
    "expected_md5": "93518945669af4363c6c261adae54400",
    # THE CHAIN PIN. This edit stacks on e09 + e14 + e16 + e18 + e31 + e21 + e22,
    # since 24 Sep 2026 (e31 inserted between e18 and e21). Re-measured on the
    # 22 Sep redacted base, which this repo can reproduce for real; the OLD
    # PINS below (pre-e31) are kept as history, not carried forward.
    "require_md5": [
        "cb5f34b22de99cb378926b2cc6d1ea24",
        "24b366a4fb22e49c4c9fe891807dd58d",
    ],
    "require_md5_notes": {
        "cb5f34b22de99cb378926b2cc6d1ea24":
            "the 22 Sep 11:40 redacted base with e09, e14, e16, e18, e31, e21 and e22 applied -"
            " measured for real from backend-patches/live-bytes-181/20260922T1412Z/",
        "24b366a4fb22e49c4c9fe891807dd58d":
            "the 21 Sep 14:03 redacted base with e09, e14, e16, e18, e31, e21 and e22 applied -"
            " measured for real from live-bytes/20260921-1403/",
        "6af0f66936c0e2de4dc81c46cf081617": "OLD PIN, pre-24-Sep: same without e31. No longer accepted",
        "496973a51ab1a7519a0ff9a743822eef": "OLD PIN, pre-24-Sep: 21 Sep 14:03 live, without e31. No longer accepted",
    },
    "anchors": [
        (OLD_SHARED, 1),
        (OLD_EARLY, 1),
        (OLD_LOGIN, 1),
        # e22 must already be on the file, and its dual-secret support with it.
        ("MCM_INTERNAL_SECRET_SOURCE_V1", 1),
        ("mcmInternalTokenOk", 3),
        # 3 pre-e31 + 1 from e31's own read of PRIVATE_CALL_SECRET_NEXT.
        ("PRIVATE_CALL_SECRET_NEXT", 4),
        # The dispatch this edit relies on instead of adding an allowlist.
        ("static connectionTranscribe(socket) {", 1),
        ("return SocketController.connectionTranscribe(socket);", 1),
        # Nothing tests a socket's peer address or names the switch today.
        ("mcmInternalSocketDecide", 0),
        ("INTERNAL_SOCKET_ENFORCE", 0),
        # Positive controls, in the same file.
        ("socket.handshake", 13),
        ("secret_1.default.PRIVATE_CALL_SECRET", 4),
        # Negative control: the search can see an absence.
        ("zzqq_not_in_this_bundle", 0),
    ],
    "edits": [
        ("one shared peer-plus-credential decision, beside the comparator", OLD_SHARED, NEW_SHARED, 1),
        ("ensureVerifiedUser stops returning early on a bare credential", OLD_EARLY, NEW_EARLY, 1),
        ("the connection login needs an internal peer address too", OLD_LOGIN, NEW_LOGIN, 1),
    ],
    "install": [],
    "guard_keys": [],
}
