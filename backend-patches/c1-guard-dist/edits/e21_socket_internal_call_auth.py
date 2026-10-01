"""socket-api dist/src/index.js - InternalServerCall tests a header the caller
supplies. Replace it with the socket's real peer address AND the platform's
internal service credential.

Chained AFTER e18 (MCM_TRANSCRIPT_IDENTITY_V1) - and, since 24 Sep 2026, AFTER
e31 (MCM_INCALL_AUDIT_V1) as well, which the ORDER now inserts between the two.
require_md5 below was re-measured onto e31's output the same day; e31's own
docstring explains why (audit needs to see six of the nine events in the loop
e18 finishes stamping, before esl-manager is told). The OLD pin - e18's output
directly - is kept in require_md5_notes as history, for a box that somehow
carries e18 but not e31, which this patcher still refuses correctly (exit 3).
Live on 104.194.8.181 (`mcm-api-new`) at
/var/www/prod/socket-api/dist/src/index.js, re-hashed at the
start of this work: md5 93518945669af4363c6c261adae54400, 100,560 bytes, mtime
2026-09-21 14:03:35 - unchanged.

================================================================================
THE RULE IT REALLY HAS. IT IS COMPILED IN, AND IT IS THIS
================================================================================

Three lanes recorded `InternalServerCall` as "UNREAD, only the .d.ts exists".
It is not unread any more. Webpack inlined the TypeScript source into the
bundle as an eval()-wrapped string under
`./src/middleware/InternalServerCall.ts`, and it says, in full:

    const InternalServerCall = (req, res, next) => {
        const allowedHost = "localhost";
        const allowedHostPrefixes = ["10.0.20.", "10.0.10."];
        const host = req?.hostname;
        if (host == allowedHost ||
            allowedHostPrefixes.some((prefix) => host.startsWith(prefix))) {
            next();
        } else {
            return res.status(403).json({ error: { message:
                "Access forbidden: requests only allowed from internal server #3" } });
        }
    };

`req.hostname` in Express is derived from the **Host header**, which the caller
writes. It is not the peer address and it is not a secret. So the rule is:
*anything that can open a TCP connection to socket-api's port and send
`Host: localhost` passes.* It tests what a request CLAIMS, not where it came
from. There is no secret, no IP test and no signature anywhere in it.

Measured in the bundle, with controls: `InternalServerCall` 4 occurrences (the
definition, the export, and the import in the router); `req.socket.remoteAddress`
**0**; `req.ip` **0**; `authorization` **0** - against the positive control
`req.hostname` **1** in the same middleware, and the negative control
`zzqq_not_in_this_bundle` **0**.

**WHAT WAS NOT RUN.** Whether the edge can route such a request to this port
was NOT tested and MUST NOT be: nobody sent a request. The other barriers named
in ../RESCUE-HANGUP-EVIDENCE.md section 6 - bound to 127.0.0.1:3003, dropped at
the firewall for anything but the host and the docker ranges, not proxied by
any enabled nginx site - are network facts, and they are what is actually
holding today. This edit does not depend on any of them being true.

WHAT IS BEHIND IT. Nineteen routes name `InternalServerCall`, and two name
nothing at all: `POST /api/update-asr` and
`POST /api/v1/callcenter-update-webhook`. The sharpest of the nineteen are
`POST /api/v1/transfer-call`, which forces nothing and is full call
redirection (section 2.7.3), and `POST /api/v1/monitor-call`.

================================================================================
WHAT THIS EDIT DOES, AND WHAT IT DELIBERATELY DOES NOT
================================================================================

`InternalServerCall`'s body is replaced with two tests, both report-first under
`INTERNAL_CALL_ENFORCE`:

  1 · THE SOCKET'S REAL PEER ADDRESS. `req.socket.remoteAddress` - the kernel's
      view, which no header can change - normalised out of IPv6-mapped form and
      matched against loopback, the two docker ranges the old code named
      (`10.0.20.`, `10.0.10.`) and the standard docker bridge `172.17.`.
      A FORWARDED HEADER IS NEVER TRUSTED. `X-Forwarded-For` is read for the
      log line only and never for the decision, because socket-api sets no
      `trust proxy` (measured: `trust proxy` 0 in the bundle, control
      `app.use` present) and nothing on this box proxies these routes today.
      If a future nginx site on this host does proxy them, the forwarded header
      becomes meaningful and this comment is where to change it.

  2 · THE PLATFORM'S INTERNAL SERVICE CREDENTIAL. `Authorization: Bearer
      <PRIVATE_CALL_SECRET>` - the same header and the same secret default-api's
      `middlewares/PrivateCallAuth.js` already enforces. One internal credential
      on the platform, not two.

      THE COMPARISON IS HAND-WRITTEN AND THAT IS DELIBERATE. PrivateCallAuth
      uses `crypto.createHash` + `timingSafeEqual`. This bundle CANNOT: `crypto`
      is not in it at all (measured: `crypto` 0, `createHash` 0), every node
      builtin here arrives through `__webpack_require__("fs")`-style calls that
      only resolve for modules webpack was told to include, and a bare
      `require` inside an eval()-wrapped module is not guaranteed to be Node's.
      Pulling in a module that is not in the bundle would be a crash at first
      request, which is exactly the failure mode this package exists to avoid.
      So `mcmSameSecret` folds the length difference in and then runs a FIXED
      256 iterations whatever the inputs are, which is constant-time for any
      credential of ordinary length and has no dependency at all.

  THE OLD FUNCTION IS KEPT VERBATIM, RENAMED `InternalServerCallOld`, AND IS
  NEVER CALLED. It is dead code on purpose: the replacement is a pure
  prefix-insert, so the original bytes are still on the file for an auditor to
  read and for `--rollback` to restore. The demoted host test that DOES still
  run is `hostClaim` inside the new gate, and it only reaches the log line.

================================================================================
READ THIS BEFORE TRUSTING TEST 2: THE PLATFORM'S INTERNAL CREDENTIAL IS
PUBLISHED IN socket-api's OWN BUNDLE, AND IS WHAT IS RUNNING
================================================================================

This was found while writing this edit and it is the sharpest thing in the
lane. socket-api's compiled settings object contains:

    PRIVATE_CALL_SECRET: process.env.PRIVATE_CALL_SECRET || "<a JWT literal>"

and the literal is the live credential. Compared by md5 only - the value was
never printed, copied or written down by this package:

  default-api `.env` PRIVATE_CALL_SECRET   md5 4ba642f1fd8a9066e8650db4b23436e9, 259 bytes
  socket-api bundle compiled fallback      md5 4ba642f1fd8a9066e8650db4b23436e9, 259 bytes

They are the SAME STRING. And socket-api is running on the fallback, not on an
env var: `PRIVATE_CALL_SECRET` is 0 in `/var/www/prod/socket-api/.env`
(control `PORT` 1) AND 0 in the running process's own `/proc/<pid>/environ`
(host 104.194.8.181, read-only). Its JWT payload decodes to an `iss` of
"Online JWT Builder" with a `username` and a `pass` field.

TWO CONSEQUENCES, BOTH NAMED HERE RATHER THAN QUIETLY FIXED:

  a · TEST 2 AUTHENTICATES NOTHING UNTIL THE SECRET IS ROTATED. A credential
      that is a literal inside a JavaScript file anyone with the file can read
      is not a credential. This edit therefore reads `process.env.PRIVATE_CALL_SECRET`
      ONLY - never the bundle's `secret_1.default.PRIVATE_CALL_SECRET`, which
      would resolve to the published value - and fails OPEN when the env var is
      unset. Test 1, the peer address, is the half that is worth something on
      day one. Rotating this secret on BOTH services is a hard precondition in
      ../README.md, not something this package does.

  b · THE SAME STRING IS A SOCKET LOGIN. Two places in the bundle:
      `if (!raw || raw === secret_1.default.PRIVATE_CALL_SECRET) return socket.user;`
      inside `ensureVerifiedUser`, and
      `if (authToken === secret_1.default.PRIVATE_CALL_SECRET) { socket.user = { type: "transcribe" }; }`
      at connection time. So presenting the published string as a socket
      handshake token returns EARLY from the one function every edit in this
      chain relies on, with `socket.user = {type:"transcribe"}`.
      This lane's guards degrade correctly against it - that user has no
      `domain` and no `extension`, so e18's stamp returns false and e19 sees
      `no-tenant-on-request` - but it is a bypass of the verification itself
      and it belongs to whoever owns socket-api's authentication, not to this
      edit. OPEN and named.

So: the credential test FAILS OPEN while the env var is unset - it logs
`secret-not-configured` and allows - and only becomes a real test once the ENV
step AND the rotation in the ORDER have both run. A missing env var must never
be able to take the routes down.

THE OLD HOST TEST IS KEPT, DEMOTED. It still runs, but only to log
`host-claim` beside the real result, so the first working day of report mode
shows plainly how many callers were passing on nothing but a header.

THE TWO BARE ROUTES ARE GIVEN THE SAME MIDDLEWARE, AND THAT IS THE ONE PART OF
THIS EDIT THAT COULD BREAK A MACHINE CALLER. What they publish was traced:
`asr.update` and `user.call.activity` are subscribed only by socket-api itself
and socket-presence-api (measured across every dist tree under /var/www/prod
and /opt/esl-manager on 181; control `callcenter.monitor`, found in socket-api
and esl-manager). NEITHER REACHES AN ESL COMMAND, so neither is in this
package's channel-affecting scope; they are added because they are unguarded,
not because they can move a call.

WHO CALLS THEM IS NOT ESTABLISHED, AND I SAY SO. Grepping socket-api's pm2 log
for them returns 0, but **that zero proves nothing**: neither handler contains
a `console.log`, so the log could not show them even if they ran every second.
The only meaningful zero in that window is `transfer-call ~ req.body` 0, whose
handler DOES log (control: `[take-call]` 18, `zzqqnothing` 0). Because the
caller is unknown, these two routes are wired to a SEPARATE switch,
`INTERNAL_WEBHOOK_ENFORCE`, which is independent of the other nineteen so that
an unknown machine caller can be discovered in report mode and given the
credential before anything refuses it. Do not flip it until the report lines
name a caller.

WHAT THIS FILE IS. A webpack bundle whose modules are eval()-wrapped string
literals: newlines are the two characters backslash-n and quotes are
backslash-quote. Every inserted line contains NO double quote and NO newline.
"""

MARKER = "MCM_INTERNAL_CALL_AUTH_V1"

# ---------------------------------------------------------------- anchor I1
# The whole decision, exactly as webpack inlined it.
OLD_BODY = (
    "const InternalServerCall = (req, res, next) => {\\n"
    "    const allowedHost = \\\"localhost\\\";\\n"
    "    const allowedHostPrefixes = [\\\"10.0.20.\\\", \\\"10.0.10.\\\"];\\n"
    "    const host = req === null || req === void 0 ? void 0 : req.hostname;\\n"
    "    if (host == allowedHost ||\\n"
    "        allowedHostPrefixes.some((prefix) => host.startsWith(prefix))) {\\n"
    "        next();\\n"
    "    }\\n"
    "    else {\\n"
)

NEW_BODY = (
    "/*" + MARKER + " -- the old rule tested req.hostname, which is the Host header the CALLER"
    " writes: anything that could open a socket to this port passed by claiming to be localhost."
    " It now tests the socket's REAL peer address, which no header can change, AND the platform's"
    " own internal service credential - the same Bearer default-api's PrivateCallAuth accepts."
    " A forwarded header is read for the log line only, never for the decision, because nothing"
    " on this box proxies these routes and no trust proxy is set. Report-first:"
    " INTERNAL_CALL_ENFORCE for the nineteen internal routes, INTERNAL_WEBHOOK_ENFORCE for the"
    " two that had no check at all. An unset PRIVATE_CALL_SECRET fails OPEN, so a missing env"
    " var can never take the routes down. See edits/e21_socket_internal_call_auth.py.*/\\n"
    "const mcmPeerOk = (req) => { try { "
    "const raw = String((req && req.socket && req.socket.remoteAddress) || '').trim().toLowerCase(); "
    "const ip = raw.replace(/^::ffff:/, ''); "
    "if (!ip) return { ok: false, ip: '' }; "
    "if (ip === '127.0.0.1' || ip === '::1' || ip.indexOf('127.') === 0) return { ok: true, ip: ip }; "
    "const nets = ['10.0.20.', '10.0.10.', '172.17.']; "
    "for (let n = 0; n < nets.length; n++) { if (ip.indexOf(nets[n]) === 0) return { ok: true, ip: ip }; } "
    "return { ok: false, ip: ip }; } catch (e) { return { ok: false, ip: '' }; } };\\n"
    "const mcmSameSecret = (want, given) => { "
    "const A = String(want), B = String(given), N = 256; "
    "let d = A.length ^ B.length; "
    "for (let i = 0; i < N; i++) { "
    "d |= ((i < A.length ? A.charCodeAt(i) : 0) ^ (i < B.length ? B.charCodeAt(i) : 0)); } "
    "return d === 0; };\\n"
    "const mcmSecretOk = (req) => { try { "
    "const want = String(process.env.PRIVATE_CALL_SECRET || '').trim(); "
    "if (!want) return { ok: true, why: 'secret-not-configured' }; "
    "const given = String((req && req.headers && req.headers.authorization) || '').trim(); "
    "if (!given) return { ok: false, why: 'no-credential' }; "
    "const parts = given.split(/\\\\s+/); "
    "if (parts.length !== 2 || String(parts[0]).toLowerCase() !== 'bearer') "
    "return { ok: false, why: 'malformed-credential' }; "
    "return { ok: mcmSameSecret(want, parts[1]), why: 'credential' }; } "
    "catch (e) { return { ok: false, why: 'credential-check-failed' }; } };\\n"
    "const mcmInternalGate = (req, res, next, gateName) => {\\n"
    "    const peer = mcmPeerOk(req);\\n"
    "    const cred = mcmSecretOk(req);\\n"
    "    const host = (req === null || req === void 0 ? void 0 : req.hostname) || '';\\n"
    "    const hostClaim = host === 'localhost' || host.indexOf('10.0.20.') === 0 || host.indexOf('10.0.10.') === 0;\\n"
    "    const ok = peer.ok && cred.ok;\\n"
    "    const enforce = String(process.env[gateName] || '').trim() === 'enforce';\\n"
    "    if (!ok) {\\n"
    "        console.warn(JSON.stringify({ kind: 'internal-call', decision: enforce ? 'refused' : 'would-refuse', "
    "reason: !peer.ok ? 'peer-not-internal' : cred.why, gate: gateName, path: String((req && req.path) || ''), "
    "peer_ip: peer.ip, host_claim: hostClaim, "
    "forwarded_for: String((req && req.headers && req.headers['x-forwarded-for']) || ''), "
    "at: new Date().toISOString() }));\\n"
    "        if (enforce) { return res.status(403).json({ error: { message: "
    "'Access forbidden: requests only allowed from internal server #3' } }); }\\n"
    "    }\\n"
    "    return next();\\n"
    "};\\n"
    "const mcmInternalWebhook = (req, res, next) => mcmInternalGate(req, res, next, 'INTERNAL_WEBHOOK_ENFORCE');\\n"
    "const InternalServerCall = (req, res, next) => {\\n"
    "    return mcmInternalGate(req, res, next, 'INTERNAL_CALL_ENFORCE');\\n"
    "};\\n"
    "const InternalServerCallOld = (req, res, next) => {\\n"
    "    const allowedHost = \\\"localhost\\\";\\n"
    "    const allowedHostPrefixes = [\\\"10.0.20.\\\", \\\"10.0.10.\\\"];\\n"
    "    const host = req === null || req === void 0 ? void 0 : req.hostname;\\n"
    "    if (host == allowedHost ||\\n"
    "        allowedHostPrefixes.some((prefix) => host.startsWith(prefix))) {\\n"
    "        next();\\n"
    "    }\\n"
    "    else {\\n"
)

# ---------------------------------------------------------------- anchor I2
# The export. It must now carry the webhook gate too, for the two bare routes.
OLD_EXPORT = "exports[\\\"default\\\"] = InternalServerCall;"
NEW_EXPORT = (
    "/*" + MARKER + "*/ InternalServerCall.mcmWebhook = mcmInternalWebhook; "
    "InternalServerCall.mcmPeerOk = mcmPeerOk; InternalServerCall.mcmSecretOk = mcmSecretOk;\\n"
    + OLD_EXPORT
)

# ---------------------------------------------------------------- anchor I3
OLD_ASR = "router.post(\\\"/api/update-asr\\\", async (req, res) => {"
NEW_ASR = (
    "/*" + MARKER + " -- this route had NO check at all. Its own switch,"
    " INTERNAL_WEBHOOK_ENFORCE, because its legitimate machine caller is not established.*/\\n"
    "router.post(\\\"/api/update-asr\\\", InternalServerCall_1.default.mcmWebhook, async (req, res) => {"
)

# ---------------------------------------------------------------- anchor I4
OLD_CCWH = "router.post(\\\"/api/v1/callcenter-update-webhook\\\", (req, res) => {"
NEW_CCWH = (
    "/*" + MARKER + " -- this route had NO check at all. Same separate switch as update-asr.*/\\n"
    "router.post(\\\"/api/v1/callcenter-update-webhook\\\", InternalServerCall_1.default.mcmWebhook, (req, res) => {"
)

SPEC = {
    "marker": MARKER,
    "rollback_markers": [],
    "service": "socket-api (104.194.8.181, /var/www/prod/socket-api/dist)",
    "target": "src/index.js",
    "expected_md5": "93518945669af4363c6c261adae54400",
    # THE CHAIN PIN. This edit stacks on e09 + e14 + e16 + e18 + e31, in that
    # order, since 24 Sep 2026. Re-measured onto e31's own output (see
    # edits/e31_socket_incall_audit.py). The 21 Sep live entry could not be
    # re-measured this session, because that exact dated snapshot no longer
    # exists on 181 (it has since been patched past that state) - only its
    # redacted replica survives, and that one WAS re-measured for real.
    "require_md5": [
        "1b6296772fee6cab482adb5a7fdddfd1",
        "337429bef0e19bcff4d4565d21da4878",
        "db41e2601982576a35627161668e60ec",
    ],
    "require_md5_notes": {
        "337429bef0e19bcff4d4565d21da4878":
            "the 22 Sep 11:40 (now-current) live bytes with e09, e14, e16, e18 and e31 applied -"
            " measured 24 Sep 2026 via a read-only cat of 181 onto a LOCAL copy only, which"
            " carries the live secret and was never committed or kept",
        "db41e2601982576a35627161668e60ec":
            "the SAME state, redacted, with e09, e14, e16, e18 and e31 applied - measured for"
            " real from backend-patches/live-bytes-181/20260922T1412Z/",
        "1b6296772fee6cab482adb5a7fdddfd1":
            "the 21 Sep 14:03 redacted replica with e09, e14, e16, e18 and e31 applied - measured"
            " for real from backend-patches/c1-guard-dist/live-bytes/20260921-1403/",
        # HISTORY ONLY, kept legible rather than deleted: what require_md5 held
        # before e31 existed. NOT in require_md5 above any more - a box on any
        # of these four is refused (exit 3: apply e31 first), which is correct,
        # since 176612e08ce51561a59db93e21803e85 IS the state 181 is on today.
        "176612e08ce51561a59db93e21803e85":
            "OLD PIN, pre-24-Sep: the 22 Sep 11:40 live bytes with e09, e14, e16 and e18 applied,"
            " e31 not yet applied",
        "48e83effc555a86dc5d548e2bbe8be6b":
            "OLD PIN, pre-24-Sep: the SAME bytes redacted, e31 not yet applied",
        "b9d62ca4000f4bf0dd131eef1501f4c3":
            "OLD PIN, pre-24-Sep: the 21 Sep 14:03 live bytes with e09, e14, e16 and e18 applied,"
            " e31 not yet applied",
        "e2df35f7829118380afbdc9d8f4e1a4e":
            "OLD PIN, pre-24-Sep: the SAME bytes redacted, e31 not yet applied. See"
            " docs/INCIDENT-INTERNAL-SECRET-IN-REPO-2026-09-21.md for why these replicas are"
            " redacted at all",
    },
    "anchors": [
        (OLD_BODY, 1),
        (OLD_EXPORT, 1),
        (OLD_ASR, 1),
        (OLD_CCWH, 1),
        # e18 must already be on the file.
        ("MCM_TRANSCRIPT_IDENTITY_V1", 3),
        # e31 must already be on the file - it now sits between e18 and this edit.
        ("MCM_INCALL_AUDIT_V1", 2),
        ("mcmStampTenant", 3),
        # The two sharpest routes behind this middleware must really be there.
        ("/api/v1/transfer-call", 2),
        ("/api/v1/monitor-call", 1),
        # Nothing tests a peer address or a credential today. Zero here is
        # meaningful because every row above and below is positive.
        ("req.socket.remoteAddress", 0),
        # 6 pre-e31 + 2 from e31's own reads of PRIVATE_CALL_SECRET and
        # PRIVATE_CALL_SECRET_NEXT (the latter's name contains the former's).
        ("PRIVATE_CALL_SECRET", 8),
        ("trust proxy", 0),
        # Positive controls, in the same file.
        ("req.hostname", 1),
        ("InternalServerCall_1.default", 15),
        ("Access forbidden: requests only allowed from internal server #3", 1),
        # Negative control: the search can see an absence.
        ("zzqq_not_in_this_bundle", 0),
    ],
    "edits": [
        ("the real peer address and the internal credential", OLD_BODY, NEW_BODY, 1),
        ("export the webhook gate beside the default", OLD_EXPORT, NEW_EXPORT, 1),
        ("give /api/update-asr a check at all", OLD_ASR, NEW_ASR, 1),
        ("give /api/v1/callcenter-update-webhook a check at all", OLD_CCWH, NEW_CCWH, 1),
    ],
    "install": [],
    "guard_keys": [],
}
