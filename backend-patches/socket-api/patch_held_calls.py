#!/usr/bin/env python3
"""socket-api: relay "held-calls" from the console to esl-manager (read-only).

Applies to the DEPLOYED bundle (production 104.194.8.181):
    /var/www/prod/socket-api/dist/src/index.js   (pm2 socket-api)
That dist is webpack eval-devtool output: each module is a JSON-escaped string,
so anchors are written as plain JS and escaped with esc() exactly as the
monitor relay patch did.

What it adds (one socket handler, marked MCM_HELD_RELAY, inserted right before
the transcript event loop, after the park relay):
    socket.on("held-calls", cb)  ->  NATS request callcenter.held.calls {domain}
                                     -> cb({status, ok, rows})
The tenant domain is stamped from the verified token (socket.user), never taken
from the browser. Same code in src/controllers/SocketController.ts (source).

Usage
-----
    python3 patch_park_lots.py --check [BUNDLE]
    python3 patch_park_lots.py [BUNDLE]
Idempotent; the anchor must match exactly once; dated backup; node --check.
"""
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import time

BUNDLE_DEFAULT = "/var/www/prod/socket-api/dist/src/index.js"
VALIDATED_MD5 = "d00368d6"  # prefix, production 14 Sep 2026 (monitor relay build)
APPLIED_MARKER = "MCM_HELD_RELAY"


def esc(text):
    """Escape plain JS the way webpack's eval devtool does."""
    return json.dumps(text)[1:-1]


A_TRANSCRIPT_LOOP = esc(
    '        for (let event of [\n'
    '            "transcript",\n'
    '            "transcript-stop",\n'
)
PARK_HANDLER = esc(
    '        /* MCM_HELD_RELAY: calls on hold anywhere in this tenant, for the console strip\'s Take.\n'
    '           Read-only; the tenant comes from the verified token. */\n'
    '        socket.on("held-calls", async (_event, callback) => {\n'
    '            const user = (socket && socket.user) || {};\n'
    '            const trustedDomain = String(user.domain || "").trim();\n'
    '            const data = { type: "held-calls", domain: trustedDomain, requested_by: user.uuid || user.user_uuid || "" };\n'
    '            const resp = await NatsController_1.NatsController.publishEvent("callcenter.held.calls", data, 8000);\n'
    '            const result = resp && typeof resp === "object" && "ok" in resp ? resp : { ok: false, rows: [], error: "call manager did not answer" };\n'
    '            if (typeof callback === "function") {\n'
    '                callback(Object.assign({ status: result.ok ? 200 : 422 }, result));\n'
    '            }\n'
    '        });\n'
)
NEEDED = (esc('socket.on("call-monitor", async (_event, callback) => {'), esc('socket.on("park-lots", async (_event, callback) => {'))


def md5(path):
    h = hashlib.md5()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    check_only = "--check" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--check"]
    bundle = args[0] if args else BUNDLE_DEFAULT
    if not os.path.isfile(bundle):
        raise SystemExit("ABORT: not found: %s" % bundle)
    with io.open(bundle, "r", encoding="utf-8") as fh:
        src = fh.read()
    if APPLIED_MARKER in src:
        print("already applied, no-op")
        return
    if src.count(A_TRANSCRIPT_LOOP) != 1:
        raise SystemExit("ABORT: expected the transcript-loop anchor exactly once, found %d" % src.count(A_TRANSCRIPT_LOOP))
    for ident in NEEDED:
        if ident not in src:
            raise SystemExit("ABORT: bundle lacks the monitor relay this patch sits beside")
    current = md5(bundle)
    print(("CHECK " if check_only else "APPLY ") + bundle + "  md5=" + current + ("" if current.startswith(VALIDATED_MD5) else "  (differs from the validated build; anchors still matched)"))
    out = src.replace(A_TRANSCRIPT_LOOP, PARK_HANDLER + A_TRANSCRIPT_LOOP, 1)
    if out.count(APPLIED_MARKER) != 1:
        raise SystemExit("ABORT: result should carry the marker once, has %d" % out.count(APPLIED_MARKER))
    if check_only:
        print("check ok: anchor matched once, patch would apply")
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-heldcalls-%s" % (bundle, stamp)
    shutil.copy2(bundle, backup)
    with io.open(bundle, "w", encoding="utf-8") as fh:
        fh.write(out)
    r = subprocess.run(["node", "--check", bundle], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if r.returncode != 0:
        shutil.copy2(backup, bundle)
        raise SystemExit("ABORT: node --check failed, restored backup:\n%s" % r.stderr.decode("utf-8", "replace"))
    print("applied. backup: %s" % backup)
    print("next: pm2 restart socket-api; probe: emit held-calls from a signed-in console, expect {status:200, rows:[...]}")


if __name__ == "__main__":
    main()
