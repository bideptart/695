#!/usr/bin/env python3
"""P0-5 - media-api must admit the real internal caller, not whoever types the
right Host header.

HOST: 104.194.8.181 ("181", hostname reliablesite). 142.93.121.121 is RETIRED and
must never be targeted.

TARGET: /var/www/prod/media-api/dist/src/index.js
        md5 2deaa39dfb28631088dcd57777c08eb8, mtime 2026-08-13 10:40:08, 44691 bytes
        (read from 181 on 2026-09-20; the patcher re-asserts its anchors and
        aborts if the compiled file has drifted).


THE COMPILED SHAPE - THIS IS THE PART THAT CHANGED THE PATCH
------------------------------------------------------------
media-api's dist is NOT tsc per-file output like default-api's. It is a single
webpack bundle, and every module body lives inside a JavaScript STRING passed to
eval():

    eval("{\\nObject.defineProperty(exports, ...\\nconst InternalServerCall = ...");

Two consequences, both of which this patcher handles explicitly:

  1. The bytes to edit are ESCAPED. A newline is the two characters \\n, a double
     quote is \\", a backslash is \\\\. The patcher therefore encodes its anchors
     with the same escaping webpack used, and PROVES the encoder is right by
     requiring the encoded OLD text to appear exactly once in the live file.

  2. `node --check <bundle>` does NOT parse inside an eval string. It would say
     "syntax ok" on a module this patch had turned into garbage. So the patcher
     decodes the whole patched module back out and writes it to the path given by
     --emit-module, for the apply script to run `node --check` against. Checking
     only the bundle would be a false pass.


THE HOLE, PROVED LIVE ON 181 ON 2026-09-20
-------------------------------------------
The gate is applied globally (`this.app.use(InternalServerCall_1.default)` in
src/app.ts, after cors/hpp/helmet/json/urlencoded/static/Logger and before every
route), and it reads `req.hostname` - which express derives from the
client-supplied Host header:

    const host = req?.hostname;
    if (host === "localhost" || ["10.0.20.", "10.0.10.", 'localhost',
        'localhost:5173'].some((p) => host.startsWith(p))) next();

Attack and control, run on 181 against a BOGUS company/file so no customer audio
was touched (getPresignedUrl never checks the object exists, so a made-up key
still returns 200 with a presigned URL - which makes it a clean, harmless
discriminator):

    ATTACK   src 104.194.8.181 (public iface), Host: localhost   -> 200 + presigned URL
    ATTACK   src 172.17.0.1    (docker0),      Host: localhost   -> 200 + presigned URL
    ATTACK   src 172.18.0.1    (floatchat br), Host: 10.0.20.7   -> 200 + presigned URL
    CONTROL  src 104.194.8.181,               Host: evil.example -> 403 refused
    CONTROL  loopback,                        Host: localhost    -> 200

The control is what makes the attack mean something: the gate is working exactly
as written, and what it is gating on is the header, not the caller.

media-api carries NO user identity - default-api calls it over loopback with no
Authorization header (services/MediaApiService.js: `http://localhost:3005/...`,
no auth header attached). So anything that passes this gate can presign ANY
object in the `mcm-live` Wasabi bucket for ANY company: recordings, voicemail,
everything. The per-file "may THIS person hear THIS file" decision lives in
default-api's mediaRoute and is already proven working; it is bypassed entirely
by talking to media-api directly.


WHAT IS AND IS NOT REACHABLE TODAY - SAY THIS PLAINLY
------------------------------------------------------
NOT the internet, today. 3005 is DROPped for new connections from outside by the
iptables chain MCM-APP-PORTS, and no loaded nginx server proxies it. Proved
behaviourally on 2026-09-20 from 215 (134.119.214.215): TCP connect to
104.194.8.181:3005 hangs the full 8 s timeout, while 104.194.8.181:443 connects
in 166 ms (control). `nginx -T` on 181: proxy_pass to :3005 = 0, control
proxy_pass to :3000 = 4.

BUT, and this is why it is worth fixing rather than filing:

  * The process binds `*:3005`, not loopback. (An earlier note of mine said
    "binds loopback". That was wrong; `ss -lntp` on 181 shows `*:3005`.)
  * MCM-APP-PORTS RETURNs (i.e. permits) source 127/8, 104.194.8.181/32,
    172.16/12 and anything arriving on `lo`. Two third-party containers -
    floatchat-git-postgres-1 at 172.18.0.3 and floatchat-git-redis-1 at
    172.18.0.2 - sit inside 172.16/12. Anything running there, and anything
    running anywhere on 181 as any user, reaches this port today and needs no
    credential at all.
  * The firewall is 6 days old. /etc/iptables/rules.v4 and its backups date from
    2026-09-14. media-api's own request log shows internet vulnerability scanners
    hitting this port - /api/session/properties, /_next, /api - on 10, 11, 12, 13
    and 14 September, and none after. For at least those five days the only thing
    between the public internet and every customer's call recordings was the Host
    header. Those scanners were refused 403 only because they sent their real
    Host. One `Host: localhost` and they were in.

So: defence in depth against the internet, but a live no-credential hole for
anything already on the box - and the outer layer protecting it is an iptables
chain that did not exist a week ago.


THE FIX: LOOPBACK ONLY, AND THAT IS A DELIBERATE CHOICE
--------------------------------------------------------
Read the real TCP peer (`req.socket.remoteAddress`), which the client cannot
forge, and admit ONLY loopback. X-Forwarded-For is deliberately NOT consulted:
nothing proxies media-api, so forwarding headers here would re-open the same hole
in a new spelling.

Why not also admit 10/8 and 172.16/12, as my earlier source draft did? Because
172.16/12 is exactly where the callers that can actually reach this port today
live. Admitting it would close the case the firewall already closes and leave the
case the firewall does not.

The evidence that loopback-only breaks nothing, with its control:

  * Twelve days of media-api's own request log (2026-09-09 .. 2026-09-20,
    ~41,000 requests) contain exactly two Host values on requests that SUCCEEDED:
    `localhost:3005` and `127.0.0.1:3005`. Every other Host value in those logs
    (104.194.8.181:3005, 104.194.8.181, evil.example, 10.0.20.1, 10.0.20.7,
    localhost) was a scanner or a deliberate probe, and every single one was
    already answered 403. That is the control: the log distinguishes admitted
    from refused, and no refused request was ever a real caller.
  * Both known callers are configured for loopback: default-api
    dist/services/MediaApiService.js builds
    `http://localhost:${process.env.MEDIA_PORT}/api/v1/...` with MEDIA_PORT=3005,
    and chat-api's .env has MEDIA_API_URL=http://localhost:3005/api/v1.
  * FreeSWITCH and LiveKit run on the docker `host` network, so if they ever call
    media-api they call it as loopback too.

What this evidence does NOT prove: a Host header of `localhost:3005` does not by
itself prove the peer was loopback. A 90-second live sample of `ss` on 181 caught
zero established connections to 3005 (the connections are too short-lived), so
that sample is NOT evidence either way and is not offered as any. The refusal log
below exists precisely because of that gap.

REFUSAL LOGGING. Every refused peer is printed once per 10 minutes as
`MCM_MEDIA_PEER_GATE_V1 refused peer=<ip> host=<Host> url=<path>`. If a real
caller is being caught by this patch, it appears in `pm2 logs media-api` within
seconds of the reload rather than as a silent failure in a phone call. Bounded:
at most one line per distinct peer per 10 minutes, and the map is capped at 256
peers so a scanner cannot grow it.


SOURCE TWIN
-----------
docs/security-fixes-20260920/p05-media-api-InternalServerCall.diff, and the same
change is written into the media-api repo on 215 at
/home/ucaas/UCAAS/mcm-repos/media-api/src/middleware/InternalServerCall.ts
(branch main, clean apart from that one file, no builder in flight). NOTE: the
working-tree version there still admits 10/8 and 172.16/12 - the twin diff in
this bundle is the corrected, loopback-only form, and it is the one to keep.


USAGE
-----
    python3 patch_media_internal_peer_gate.py --check <bundle>
    python3 patch_media_internal_peer_gate.py <bundle> [--emit-module <path.js>]

Idempotent: the marker is checked first; every anchor is asserted to appear
exactly once; a second run prints ALREADY APPLIED and leaves the file byte
identical. The backup is written in the same operation that rewrites the file.
"""

import hashlib
import pathlib
import shutil
import sys
import time

MARKER = "MCM_MEDIA_PEER_GATE_V1"

MODULE_TAG = "webpack://callmama-media-api/./src/middleware/InternalServerCall.ts"

REQUIRED_SYMBOLS = {
    "InternalServerCall_1.default": "the app.use() that installs this gate",
    'exports["default"] = InternalServerCall;': "the module's export of the gate",
}

# ---------------------------------------------------------------------------
# The webpack escaping. enc() must reproduce, byte for byte, how webpack wrote
# the module into the eval string; the anchor-count assertions below are what
# prove it did.
# ---------------------------------------------------------------------------
_ESCAPES = {"\\": "\\\\", '"': '\\"', "\n": "\\n", "\r": "\\r", "\t": "\\t"}


def enc(text):
    return "".join(_ESCAPES.get(ch, ch) for ch in text)


def dec(text):
    out = []
    i = 0
    rev = {"\\": "\\", '"': '"', "n": "\n", "r": "\r", "t": "\t"}
    while i < len(text):
        ch = text[i]
        if ch == "\\" and i + 1 < len(text) and text[i + 1] in rev:
            out.append(rev[text[i + 1]])
            i += 2
        else:
            out.append(ch)
            i += 1
    return "".join(out)


OLD_GATE = '''const InternalServerCall = (req, res, next) => {
    const allowedHost = "localhost";
    const allowedHostPrefixes = ["10.0.20.", "10.0.10.", 'localhost', 'localhost:5173'];
    const host = req === null || req === void 0 ? void 0 : req.hostname;
    if (host === allowedHost || allowedHostPrefixes.some((prefix) => host.startsWith(prefix))) {
        next();
    }
    else {
        return res.status(403).json({
            error: {
                message: "Access forbidden: requests only allowed from internal server",
            },
        });
    }
};
'''

NEW_GATE = '''/* ''' + MARKER + ''' - P0-5, 20 September 2026.

   media-api carries NO user identity: default-api calls it over loopback with no
   Authorization header, so the per-file "may THIS person hear THIS file"
   decision cannot live here. It lives in default-api's mediaRoute
   (RequirePermission "reports.action.call_recording_listen" plus the
   company-ownership check on the uuid in the path) and is proven working. This
   gate's whole job is narrower and absolute: let ONLY the internal caller in, so
   that default-api's authorisation is the only way a recording is ever served.

   It used to trust req.hostname, which express derives from the client-supplied
   Host header, so any caller able to reach the port passed it by sending
   "Host: localhost". Proved on 181 on 2026-09-20: a request arriving on a
   NON-loopback source address carrying Host: localhost returned 200 and a
   presigned Wasabi URL, while the same request with Host: evil.example returned
   403. The header, not the caller, was the gate.

   It now reads the real TCP peer, which the client cannot forge.
   X-Forwarded-For is deliberately NOT consulted: nothing proxies media-api
   (nginx -T on 181: proxy_pass :3005 = 0, control :3000 = 4), so believing a
   forwarding header here would re-open the same hole in a new spelling.

   LOOPBACK ONLY, deliberately. Twelve days of this service's own request log
   show every request that SUCCEEDED arriving as localhost:3005 or
   127.0.0.1:3005; default-api (MediaApiService) and chat-api (MEDIA_API_URL)
   are both configured for loopback. Admitting 172.16/12 would have left the
   callers that can actually reach this port today - processes in this box's
   docker bridges - able to presign any company's recording with no credential. */
const MCM_INTERNAL_PEER = /^(?:::1|(?:::ffff:)?127\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3})$/;
/* One line per distinct refused peer per 10 minutes, capped at 256 peers, so a
   legitimate caller broken by this change is visible in `pm2 logs media-api`
   immediately instead of failing silently inside a phone call. */
const MCM_PEER_SEEN = new Map();
const mcmLogRefusal = (peer, req) => {
    try {
        const now = Date.now();
        const last = MCM_PEER_SEEN.get(peer) || 0;
        if (now - last < 600000) {
            return;
        }
        if (MCM_PEER_SEEN.size > 256) {
            MCM_PEER_SEEN.clear();
        }
        MCM_PEER_SEEN.set(peer, now);
        console.warn(MARKER_TEXT + " refused peer=" + (peer || "<none>") +
            " host=" + String((req && req.headers && req.headers.host) || "<none>") +
            " url=" + String((req && req.originalUrl) || (req && req.url) || "<none>"));
    }
    catch (e) {
        /* logging must never be able to refuse or admit a request */
    }
};
const InternalServerCall = (req, res, next) => {
    var _mcmSock;
    const peer = String((((_mcmSock = req === null || req === void 0 ? void 0 : req.socket) === null || _mcmSock === void 0 ? void 0 : _mcmSock.remoteAddress)) || "").trim();
    if (peer && MCM_INTERNAL_PEER.test(peer)) {
        next();
    }
    else {
        mcmLogRefusal(peer, req);
        return res.status(403).json({
            error: {
                message: "Access forbidden: requests only allowed from internal server",
            },
        });
    }
};
'''.replace("MARKER_TEXT", '"' + MARKER + '"')


def md5(path):
    return hashlib.md5(path.read_bytes()).hexdigest()


def find_module_line(lines):
    """Return the 0-based index of the single bundle line holding this module."""
    hits = [i for i, l in enumerate(lines) if l.startswith('eval("') and MODULE_TAG in l]
    if len(hits) != 1:
        raise SystemExit(
            "ABORT: expected exactly one bundle line carrying %r, found %d - the "
            "compiled bundle has drifted; re-read it before patching"
            % (MODULE_TAG, len(hits))
        )
    return hits[0]


def main():
    argv = sys.argv[1:]
    check_only = "--check" in argv
    emit_module = None
    if "--emit-module" in argv:
        j = argv.index("--emit-module")
        if j + 1 >= len(argv):
            raise SystemExit("ABORT: --emit-module needs a path")
        emit_module = pathlib.Path(argv[j + 1])
        del argv[j:j + 2]
    args = [a for a in argv if a != "--check"]
    if not args:
        raise SystemExit(
            "usage: patch_media_internal_peer_gate.py [--check] "
            "[--emit-module <path.js>] <media-api/dist/src/index.js>"
        )

    path = pathlib.Path(args[0])
    if not path.is_file():
        raise SystemExit("ABORT: no such file: %s" % path)

    source = path.read_text()
    print("file:   %s" % path)
    print("md5:    %s" % md5(path))

    if MARKER in source:
        print("ALREADY APPLIED (marker %s present) - nothing to do" % MARKER)
        print("md5 unchanged: %s" % md5(path))
        return 0

    # Symbols are compared in their ESCAPED form, because that is how they sit in
    # the bundle: exports["default"] is written exports[\"default\"] inside eval().
    for symbol, why in REQUIRED_SYMBOLS.items():
        if enc(symbol) not in source:
            raise SystemExit("ABORT: %r not found - %s" % (symbol, why))

    lines = source.split("\n")
    idx = find_module_line(lines)

    old_raw = enc(OLD_GATE)
    n = source.count(old_raw)
    if n != 1:
        raise SystemExit(
            "ABORT: expected the vulnerable gate exactly once, found %d.\n"
            "       Either the compiled bundle has drifted, or the escaping this "
            "patcher uses no longer matches webpack's. Do NOT force it - re-read "
            "the live module first." % n
        )
    if old_raw not in lines[idx]:
        raise SystemExit("ABORT: the vulnerable gate is not on the module line it should be on")

    new_raw = enc(NEW_GATE)
    patched_line = lines[idx].replace(old_raw, new_raw, 1)

    # --- structural proof, not a hope: the patched module must decode cleanly,
    # must contain the new gate exactly once, and must round-trip back to the
    # same escaped bytes we are about to write.
    if not (patched_line.startswith('eval("') and patched_line.endswith('");')):
        raise SystemExit("ABORT: the patched module line is no longer an eval(\"...\"); statement")
    body = dec(patched_line[len('eval("'):-len('");')])
    if body.count(NEW_GATE) != 1:
        raise SystemExit("ABORT: the decoded module does not contain the new gate exactly once")
    if OLD_GATE in body:
        raise SystemExit("ABORT: the vulnerable gate survived in the decoded module")
    if enc(body) != patched_line[len('eval("'):-len('");')]:
        raise SystemExit("ABORT: the module does not round-trip through the escaper")
    if body.count("const InternalServerCall = (req, res, next) =>") != 1:
        raise SystemExit("ABORT: the decoded module no longer declares the gate exactly once")
    if body.index("const MCM_INTERNAL_PEER") > body.index("MCM_INTERNAL_PEER.test("):
        raise SystemExit("ABORT: MCM_INTERNAL_PEER would be used before it is declared")

    lines[idx] = patched_line
    patched = "\n".join(lines)
    if patched == source:
        raise SystemExit("ABORT: replacement produced no change")

    if emit_module is not None:
        # The bundle's own `node --check` cannot see inside eval(). This is the
        # file the apply script syntax-checks instead.
        emit_module.write_text("(function(exports, req, res, next){\n" + body + "\n});\n")
        print("module: %s   (decoded - node --check THIS, not only the bundle)" % emit_module)

    if check_only:
        print("CHECK ONLY: the vulnerable gate was found exactly once, the patched")
        print("            module decodes, round-trips and declares one gate.")
        print("            The patch fits. Nothing written.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = path.with_name(path.name + ".bak-peergate-" + stamp)
    shutil.copy2(str(path), str(backup))        # backup in the same operation as the rewrite
    path.write_text(patched)
    print("backup: %s" % backup)
    print("PATCHED. new md5: %s" % md5(path))
    print("Next: node --check the EMITTED MODULE, then the bundle, then reload")
    print("      (a separate, owner-approved step).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
