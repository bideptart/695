#!/usr/bin/env python3
"""esl-manager: close the three open HTTP routes (Section 1 work order, item 5).

Applies to the DEPLOYED bundle on the switch host (104.194.8.181):
    /opt/esl-manager/lib/index.js      (systemd esl-manager.service)

Why
---
`/start-trans`, `/testing` and `/transfer-uuid` on :5555 have no guard at all,
and `/registrations*` uses a guard that PASSES EVERYONE when
ESL_MANAGER_API_TOKEN is unset (it is unset on 104: the key is not in
/opt/esl-manager/.env). 104 has no host firewall (iptables INPUT ACCEPT), so
anyone on the internet can transfer or hang up any live call by POSTing to
:5555. Found 10 Sep, still open 14 Sep.

What changes
------------
The one guard `p(e)` becomes: allow the loopback peer (the socket's own
remoteAddress — not `req.ip`, not any header, so nothing can be spoofed
through a proxy header); otherwise require `Bearer <ESL_MANAGER_API_TOKEN>`;
with no token set, refuse. The three open routes are wrapped in that guard and
answer 401 `{ok:false,error:"unauthorised"}` like `/registrations` already does.
`/queue-stats*` (read-only counters) are left as they were.

Both real callers are on the box and unaffected:
    default-api RegistrationKickService  -> http://127.0.0.1:5555
    captain-api voice_internal.py        -> http://localhost:5555 (settings.esl_manager_url)
The WebSocket transcription feed (same server, `wss`) is not an HTTP route and
is untouched.

Apply / check
-------------
    python3 patch_route_auth.py --check [BUNDLE]
    python3 patch_route_auth.py [BUNDLE]
Idempotent, asserts every anchor exactly once, backs up to
index.js.bak-routeauth-<stamp>, node --check's the result, refuses on drift.
Restart afterwards (0-call window):  systemctl restart esl-manager
"""
import os
import re
import shutil
import subprocess
import sys
import time

DEFAULT_TARGET = "/opt/esl-manager/lib/index.js"
MARKER = "/*MCM_ROUTE_AUTH_V1*/"

OLD_GUARD = (
    'const p=e=>{const n=(process.env.ESL_MANAGER_API_TOKEN||"").trim();'
    'return!n||String(e.headers.authorization||"")===`Bearer ${n}`};'
)
NEW_GUARD = (
    MARKER
    + 'const p=e=>{const n=(process.env.ESL_MANAGER_API_TOKEN||"").trim();'
    'const r=String(e.socket&&e.socket.remoteAddress||"");'
    'if(/^(::1|127\\.\\d+\\.\\d+\\.\\d+|::ffff:127\\.\\d+\\.\\d+\\.\\d+)$/.test(r))return!0;'
    'return!!n&&String(e.headers.authorization||"")===`Bearer ${n}`};'
)

REFUSE = 'n.status(401).json({ok:!1,error:"unauthorised"})'

OLD_START_TRANS = (
    'g.use("/start-trans",(e,n)=>(c.TranscriptController.startTrans(e.body),'
    'n.status(200).json({status:"ok"}))),'
)
NEW_START_TRANS = (
    'g.use("/start-trans",(e,n)=>p(e)?(c.TranscriptController.startTrans(e.body),'
    'n.status(200).json({status:"ok"})):' + REFUSE + '),'
)

OLD_TESTING = (
    'g.use("/testing",(e,n)=>{u.CallController.testing(),n.status(200).json({status:"ok"})}),'
)
NEW_TESTING = (
    'g.use("/testing",(e,n)=>{if(!p(e))return ' + REFUSE + ';'
    'u.CallController.testing(),n.status(200).json({status:"ok"})}),'
)

OLD_TRANSFER = 'g.use("/transfer-uuid",async(e,n)=>{const t=await u.CallController.transferUuid('
NEW_TRANSFER = (
    'g.use("/transfer-uuid",async(e,n)=>{if(!p(e))return ' + REFUSE + ';'
    'const t=await u.CallController.transferUuid('
)

EDITS = [
    ("guard", OLD_GUARD, NEW_GUARD),
    ("start-trans", OLD_START_TRANS, NEW_START_TRANS),
    ("testing", OLD_TESTING, NEW_TESTING),
    ("transfer-uuid", OLD_TRANSFER, NEW_TRANSFER),
]


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    check = "--check" in sys.argv
    target = args[0] if args else DEFAULT_TARGET
    if not os.path.isfile(target):
        print("no such file:", target)
        return 2
    text = open(target, encoding="utf-8").read()

    if MARKER in text:
        for name, _old, new in EDITS:
            if new not in text:
                print("DRIFT: marker present but edit missing:", name)
                return 3
        print("already applied:", target)
        return 0

    for name, old, _new in EDITS:
        count = text.count(old)
        if count != 1:
            print("ANCHOR %s found %d times (need exactly 1) — refusing" % (name, count))
            return 3
    if check:
        print("check ok: all 4 anchors found once; not applied")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-routeauth-%s" % (target, stamp)
    shutil.copy2(target, backup)
    for _name, old, new in EDITS:
        text = text.replace(old, new, 1)
    tmp = target + ".routeauth.tmp.js"
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(text)
    rc = subprocess.call(["node", "--check", tmp])
    if rc != 0:
        os.remove(tmp)
        print("node --check failed; nothing changed. backup:", backup)
        return 4
    os.replace(tmp, target)
    print("applied:", target)
    print("backup:", backup)
    return 0


if __name__ == "__main__":
    sys.exit(main())
