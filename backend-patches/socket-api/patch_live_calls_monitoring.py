#!/usr/bin/env python3
"""Live-call monitoring, server half (15 Sep 2026). Two faults in socket-api.

1. THE SOCKET NEVER KNOWS WHO IS CONNECTED
   socket-api verifies each browser with `${MAIN_API_URL}/socket-verify`, and
   `.env` has MAIN_API_URL=http://127.0.0.1:3000. default-api mounts the route
   under /api, so every connection gets a 404:

       POST http://127.0.0.1:3000/socket-verify       -> 404
       POST http://127.0.0.1:3000/api/socket-verify   -> 401 (route exists)

   The catch block calls next() anyway, so the browser connects, but
   `socket.user` is never set. Every handler that takes the tenant "from the
   verified token" therefore has no tenant:
     - take-call (call-transfer) refuses: "no extension/domain on the token"
     - park-lots and held-calls ask the call manager for domain ""
     - call-monitor (listen/whisper/barge) falls back to the domain the BROWSER
       sends, so any socket can name any tenant's call
     - campaign-live-calls reads live calls for whatever domain the browser names
   The other two main-API calls (user/list/chat, ai/schedule/callback) are also
   under /api and 404 today for the same reason.
   Fix: MAIN_API_URL=http://127.0.0.1:3000/api. Users carry no `type`, so every
   signed-in person still reaches connectionRegister; guest and AI-bot tokens
   reach their own handlers as designed.

2. AN EMPTY SWITCH SNAPSHOT IS NEVER SENT
   emitSwitchLiveCalls asks esl-manager for the switch's own list of live calls
   and then `if (rows.length === 0) return;`. So the moment the last call ends,
   the monitoring board is never told there are none, and a call whose hang-up
   event was missed stays on screen for ever. The website (15 Sep build) treats
   a snapshot marked source "switch" + verified true as the authority on which
   calls exist, and only that snapshot removes rows - it needs the empty one.
   Fix: always send the snapshot, with `snapshot_at`. An unverified reply (the
   NATS request failed) is still sent but carries verified:false, which the
   website never lets remove anything.

Usage:
  python3 patch_live_calls_monitoring.py            dry run on copies
  python3 patch_live_calls_monitoring.py --apply    back up, install
  then: pm2 restart socket-api
"""

import hashlib
import os
import shutil
import sys
import tempfile
import time

BUNDLE = "/var/www/prod/socket-api/dist/src/index.js"
ENV = "/var/www/prod/socket-api/.env"

OLD_ENV = "MAIN_API_URL=http://127.0.0.1:3000\n"
NEW_ENV = "MAIN_API_URL=http://127.0.0.1:3000/api\n"

MARKER = "MCM_SNAPSHOT_EMPTY_V1"
# Inside a webpack eval() string: newlines are the two characters \ n.
ANCHOR = (
    '            const rows = Array.isArray(snap && snap.rows) ? snap.rows : [];\\n'
    '            if (rows.length === 0) return;\\n'
)
REPLACEMENT = (
    '            const rows = Array.isArray(snap && snap.rows) ? snap.rows : [];\\n'
    '            /* ' + MARKER + ': an empty list is an answer too. Without it the board is never\\n'
    '               told the last call ended, and a missed hang-up stays on screen. */\\n'
)
SNAP_FIELD_ANCHOR = (
    '                    source: \\"switch\\",\\n'
    '                    verified: Boolean(snap && snap.verified),\\n'
)
SNAP_FIELD_REPLACEMENT = (
    '                    source: \\"switch\\",\\n'
    '                    verified: Boolean(snap && snap.verified),\\n'
    '                    snapshot_at: new Date().toISOString(),\\n'
)


def md5(text):
    return hashlib.md5(text.encode()).hexdigest()


def patch_bundle(text):
    if MARKER in text:
        return text, "already applied"
    if text.count(ANCHOR) != 1:
        raise SystemExit("REFUSING: expected 1 early-return anchor, found %d" % text.count(ANCHOR))
    if text.count(SNAP_FIELD_ANCHOR) != 1:
        raise SystemExit("REFUSING: expected 1 snapshot field anchor, found %d" % text.count(SNAP_FIELD_ANCHOR))
    out = text.replace(ANCHOR, REPLACEMENT, 1).replace(SNAP_FIELD_ANCHOR, SNAP_FIELD_REPLACEMENT, 1)
    if "if (rows.length === 0) return;" in out:
        raise SystemExit("REFUSING: the early return is still present")
    if out.count("dash-live-calls-response") != text.count("dash-live-calls-response"):
        raise SystemExit("REFUSING: the emitter count changed")
    if not (100 < len(out) - len(text) < 600):
        raise SystemExit("REFUSING: unexpected size change %d" % (len(out) - len(text)))
    return out, "patched"


def patch_env(text):
    if NEW_ENV in text:
        return text, "already applied"
    if text.count(OLD_ENV) != 1:
        raise SystemExit("REFUSING: expected exactly one %r line in .env" % OLD_ENV.strip())
    return text.replace(OLD_ENV, NEW_ENV, 1), "patched"


def main():
    apply = "--apply" in sys.argv
    bundle = open(BUNDLE).read()
    env = open(ENV).read()
    new_bundle, b_state = patch_bundle(bundle)
    new_env, e_state = patch_env(env)
    print("bundle %s  %s -> %s" % (b_state, md5(bundle), md5(new_bundle)))
    print("env    %s" % e_state)

    # Second pass must be a no-op (idempotent).
    if patch_bundle(new_bundle)[1] != "already applied" or patch_env(new_env)[1] != "already applied":
        raise SystemExit("REFUSING: second pass is not a no-op")

    if not apply:
        tmp = tempfile.mkdtemp(prefix="socketapi-dry-")
        open(os.path.join(tmp, "index.js"), "w").write(new_bundle)
        open(os.path.join(tmp, ".env"), "w").write(new_env)
        print("dry run: patched copies in %s (node --check them). Re-run with --apply." % tmp)
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    if b_state == "patched":
        shutil.copy2(BUNDLE, BUNDLE + ".bak-livecalls-" + stamp)
        open(BUNDLE, "w").write(new_bundle)
    if e_state == "patched":
        shutil.copy2(ENV, ENV + ".bak-livecalls-" + stamp)
        open(ENV, "w").write(new_env)
    print("installed (backups *.bak-livecalls-%s). NOW: pm2 restart socket-api --update-env" % stamp)
    return 0


if __name__ == "__main__":
    sys.exit(main())
