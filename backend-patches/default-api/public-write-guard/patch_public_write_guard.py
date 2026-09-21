#!/usr/bin/env python3
"""PWG-1 - put the platform's own internal credential in front of the six
default-api write routes that today carry no middleware at all.

THE ROUTES, read from the live bytes on 104.194.8.181 on 21 Sep 2026

    routers/contactRoute.js:71  POST /api/contact/activity-call/save
    routers/contactRoute.js:75  POST /api/contact/activity-call-transcription/save
    routers/videoRoute.js:18    POST /api/video/prosody/events
    routers/videoRoute.js:19    POST /api/video/save-recording
    routers/smsV1Route.js:41    POST /api/v1/webhook/send-voicemail
    routers/smsV1Route.js:71    POST /api/v1/webhook/meeting/save-recording

In-file controls that the absence is real, not a bad grep: contactRoute.js
names AuthMiddleware_1.default on lines 70 and 80, either side of 75.
videoRoute.js uses PrivateCallAuth on 17, RateLimit on 20 and AuthMiddleware on
21-22 - four guards in a seven-line file, and 18-19 have none.

WHY A MACHINE CREDENTIAL AND NOT USER AUTH

None of the six is referenced by the unified frontend (control: the same grep
over src/ finds contact/activity/list). None is called by any service under
/var/www/prod or /opt on 181, by FreeSWITCH, prosody or the Jitsi recorder
(control: the same grep finds contact/blocked/add in contact-api). The
recording, transcription and voicemail pipelines on 181 all post to
/api/internal/* and /api/media/* instead - see /opt/recording-upload.sh:47-48,
/opt/call-transcribe.py:22-23, /opt/voicemail-process.py:24-25. Each of the six
is therefore machine-to-machine by shape, and the credential it should present
is the one internalRoute.js already requires: PRIVATE_CALL_SECRET as a Bearer
token, checked by middlewares/PrivateCallAuth.js, already sent by campaign-api.
No second scheme is invented.

REPORT FIRST. PUBLIC_WRITE_GUARD is read on every request:

    unset / anything      -> report: log "would-refuse ..." and ALLOW
    PUBLIC_WRITE_GUARD=enforce -> refuse with 403

So this can be installed and watched before it refuses anything. The evidence
says nothing legitimate will be logged - zero calls to any of the six over the
whole retained window at both the edge and inside the app - but "the evidence
says" is not the same as "a day of production said".

CHAIN POSITION - see README.md. This patcher stacks ON TOP of:
    routers/contactRoute.js   MCM_PERM_SHADOW_V1, and both blocked-numbers
                              patches (their bytes are in the live file)
    routers/smsV1Route.js     MCM_PERM_SHADOW_V2
    routers/videoRoute.js     no marker - this is the first patch to it
It pins the md5 of each live file it was written against and refuses any other.

USAGE
    python3 patch_public_write_guard.py               <default-api dist dir>
    python3 patch_public_write_guard.py --apply       <default-api dist dir>
    python3 patch_public_write_guard.py --rollback    <default-api dist dir>
    --accept-md5 <hex>   allow one drifted file whose new bytes an operator has
                         read and approved; the anchors are still asserted

Without --apply this is a dry run and writes NOTHING anywhere under the target.
"""

import hashlib
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import time

MARKER = "MCM_PUBLIC_WRITE_GUARD_V1"

MODULE_REL = "middlewares/PublicWriteGuard.js"
MODULE_SOURCE = pathlib.Path(__file__).resolve().parents[3] / "install" / "default-api" / "publicWriteGuard.js"

IMPORT_LINE = ('/*%s*/const PublicWriteGuard_1 = require("../middlewares/PublicWriteGuard");\n' % MARKER)

# md5 of each live file this patcher was written against, read on 181 on
# 21 Sep 2026 and matched byte for byte against the local copy in
# backend-patches/live-bytes-181/20260921T1830Z/.
EXPECT_MD5 = {
    "routers/contactRoute.js": "cfab70f66a38b9f5d351fc1d939d3123",
    "routers/videoRoute.js": "eba851476b0e355a06dd83ecbbaaa3e2",
    "routers/smsV1Route.js": "1027dcb567b4555281dc1ccbc7f02bf2",
    "routers/livekitRoute.js": "b15cf02c063c0e5a1f81dfc632c72722",
}

# rel -> (import anchor, [(route anchor, mounted path)])
# Each route anchor is the WHOLE line as it stands in the live file, so the
# replacement is block scoped: it cannot land on a similarly named route.
TARGETS = {
    "routers/contactRoute.js": (
        'const contactRoute = express_1.default.Router();\n',
        [
            ('contactRoute.post("/activity-call/save", (0, responseHelper_1.catchErrors)(contactActivityCallSave));',
             "/api/contact/activity-call/save"),
            ('contactRoute.post("/activity-call-transcription/save", (0, responseHelper_1.catchErrors)(contactActivityCallTranscriptionSave));',
             "/api/contact/activity-call-transcription/save"),
        ],
    ),
    "routers/videoRoute.js": (
        'const videoRoute = express_1.default.Router();\n',
        [
            ('videoRoute.post("/prosody/events", (0, responseHelper_1.catchErrors)(prosodyEvents));',
             "/api/video/prosody/events"),
            ('videoRoute.post("/save-recording", (0, responseHelper_1.catchErrors)(saveRecording));',
             "/api/video/save-recording"),
        ],
    ),
    "routers/smsV1Route.js": (
        'const smsV1Route = express_1.default.Router();\n',
        [
            ('smsV1Route.post(`/webhook/send-voicemail`, (0, responseHelper_1.catchErrors)(sendVoicemail));',
             "/api/v1/webhook/send-voicemail"),
            ('smsV1Route.post("/webhook/meeting/save-recording", (0, responseHelper_1.catchErrors)(videoRecordingWebhook));',
             "/api/v1/webhook/meeting/save-recording"),
        ],
    ),
    # PWG-2. The seven LiveKit agent callbacks. Their callers are the platform's
    # OWN agents on 181 (/opt/mcm-livekit/services/{chat-agent/server.mjs,
    # call-agent/agent_runtime/db.py}), not LiveKit Cloud, and both ALREADY send
    # Authorization: Bearer <the same secret default-api holds>. So this needs no
    # caller-side change: the sender already sends what the requirer will require.
    "routers/livekitRoute.js": (
        'const livekitRoute = express_1.default.Router();\n',
        [
            ('livekitRoute.post("/agent/profile", (0, responseHelper_1.catchErrors)(livekitAgentProfile));',
             "/api/livekit/agent/profile"),
            ('livekitRoute.post("/schedule-call/profile", (0, responseHelper_1.catchErrors)(livekitScheduleCallProfile));',
             "/api/livekit/schedule-call/profile"),
            ('livekitRoute.post("/agent/knowledge", (0, responseHelper_1.catchErrors)(livekitAgentKnowledge));',
             "/api/livekit/agent/knowledge"),
            ('livekitRoute.post("/chat/reply-charge", (0, responseHelper_1.catchErrors)(livekitChargeChatReply));',
             "/api/livekit/chat/reply-charge"),
            ('livekitRoute.post("/call/billing-check", (0, responseHelper_1.catchErrors)(livekitCheckCallBilling));',
             "/api/livekit/call/billing-check"),
            ('livekitRoute.post("/session/event", (0, responseHelper_1.catchErrors)(livekitSessionEvent));',
             "/api/livekit/session/event"),
            ('livekitRoute.post("/calls/:room/end", (0, responseHelper_1.catchErrors)(livekitEndCall));',
             "/api/livekit/calls/:room/end"),
        ],
    ),
}

# Present before and after in every file. The patch adds a guard; it must not
# disturb the guards already there or the permission shadow.
INVARIANTS = [
    "responseHelper_1.catchErrors",
    "express_1.default.Router()",
]


def md5_bytes(data):
    return hashlib.md5(data).hexdigest()


def md5(path):
    return hashlib.md5(path.read_bytes()).hexdigest()


def node_check_text(text):
    """node --check refuses a file whose name is not *.js, so the candidate is
    written to a scratch .js. Nothing is left beside the target."""
    scratch = tempfile.mkdtemp(prefix="publicwriteguard-")
    try:
        candidate = os.path.join(scratch, "candidate.js")
        with open(candidate, "w", encoding="utf-8") as handle:
            handle.write(text)
        result = subprocess.run(["node", "--check", candidate],
                                capture_output=True, text=True)
        return result.returncode == 0, (result.stderr or result.stdout).strip()
    finally:
        shutil.rmtree(scratch, ignore_errors=True)


def guarded_line(anchor, route):
    """Insert the guard as the FIRST middleware, before catchErrors, so a
    refused request never reaches the controller."""
    needle = ", (0, responseHelper_1.catchErrors)("
    if anchor.count(needle) != 1:
        raise SystemExit("ABORT: cannot place the guard in %r" % anchor)
    return anchor.replace(
        needle,
        ', (0, PublicWriteGuard_1.PublicWriteGuard)("%s"), (0, responseHelper_1.catchErrors)(' % route,
        1,
    )


def rollback(root):
    """TWO PHASE. Phase one verifies every backup and every marker and writes
    nothing; phase two only runs if all of them verified. Restoring two routers
    and refusing the third leaves the guard half installed, which is a shape
    nobody tested."""
    print("PHASE 1: verifying every backup before anything is touched")
    plan = []
    problems = 0
    for rel in TARGETS:
        path = root / rel
        if not path.is_file():
            print("  MISSING: %s" % path)
            problems += 1
            continue
        if MARKER not in path.read_text():
            print("  %s does not carry %s; this patcher did not write it" % (path, MARKER))
            problems += 1
            continue
        backups = sorted(path.parent.glob(path.name + ".bak-publicwriteguard-*"))
        if not backups:
            print("  NO BACKUP for %s" % path)
            problems += 1
            continue
        newest = backups[-1]
        if MARKER in newest.read_text():
            print("  %s already carries the marker; it is not a pre-patch file" % newest)
            problems += 1
            continue
        ok, why = node_check_text(newest.read_text())
        if not ok:
            print("  backup does not parse: %s (%s)" % (newest, why))
            problems += 1
            continue
        print("  ok: %s <- %s (backup md5 %s)" % (path, newest.name, md5(newest)))
        plan.append((path, newest))
    if problems:
        print("REFUSED: %d item(s) failed phase 1. NOTHING was written." % problems)
        return 3
    print("PHASE 2: restoring")
    for path, backup in plan:
        want = md5(backup)
        shutil.copy2(str(backup), str(path))
        got = md5(path)
        if want != got:
            print("REFUSED: restore of %s did not match the backup (%s != %s)" % (path, got, want))
            return 4
        print("restored %s (md5 %s)" % (path, got))
    module = root / MODULE_REL
    if module.is_file() and MARKER in module.read_text():
        module.unlink()
        print("removed %s (installed by this patcher)" % module)
    print("ROLLBACK COMPLETE. Reload to load the restored bytes (a deploy step).")
    return 0


def main():
    argv = sys.argv[1:]
    accepted = set()
    args = []
    i = 0
    while i < len(argv):
        token = argv[i]
        if token == "--accept-md5":
            i += 1
            if i < len(argv):
                accepted.add(argv[i].strip().lower())
        elif token.startswith("--accept-md5="):
            accepted.add(token.split("=", 1)[1].strip().lower())
        elif not token.startswith("--"):
            args.append(token)
        i += 1

    # Dry run is the DEFAULT. Writing needs --apply.
    check_only = "--apply" not in argv
    if not args:
        raise SystemExit(
            "usage: patch_public_write_guard.py [--apply|--rollback] [--accept-md5 <hex>] <default-api dist dir>\n"
            "       without --apply this is a dry run and writes nothing"
        )

    root = pathlib.Path(args[0])
    if not root.is_dir():
        raise SystemExit("ABORT: not a directory: %s" % root)

    if "--rollback" in argv:
        return rollback(root)

    if not MODULE_SOURCE.is_file():
        raise SystemExit("ABORT: the guard module is missing: %s" % MODULE_SOURCE)
    module_text = MODULE_SOURCE.read_text()
    if MARKER not in module_text:
        raise SystemExit("ABORT: %s does not carry %s" % (MODULE_SOURCE, MARKER))

    planned = []
    for rel, (import_anchor, routes) in TARGETS.items():
        path = root / rel
        if not path.is_file():
            raise SystemExit("ABORT: no such file: %s" % path)
        source = path.read_text()
        seen = md5(path)
        print("file:   %s" % path)
        print("md5:    %s" % seen)

        if MARKER in source:
            print("        ALREADY APPLIED (marker present) - skipping")
            continue

        want = EXPECT_MD5[rel]
        if seen != want:
            if seen in accepted:
                print("        md5 differs from %s but was accepted by the operator" % want)
            else:
                # A foreign file exits 3, not 1: "these are not the bytes I was
                # written for" is a different answer from "I crashed".
                print("ABORT (exit 3): %s is not a file this patcher was written for.\n"
                      "  expected md5 %s\n  found    md5 %s\n"
                      "  Re-read the live bytes, or pass --accept-md5 %s after reading them."
                      % (rel, want, seen, seen))
                return 3

        if source.count(import_anchor) != 1:
            raise SystemExit("ABORT: %s - the router anchor was found %d time(s), expected 1"
                             % (rel, source.count(import_anchor)))
        patched = source.replace(import_anchor, import_anchor + IMPORT_LINE, 1)

        for anchor, route in routes:
            n = patched.count(anchor)
            if n != 1:
                raise SystemExit("ABORT: %s - route anchor for %s found %d time(s), expected 1"
                                 % (rel, route, n))
            patched = patched.replace(anchor, guarded_line(anchor, route), 1)

        if patched == source:
            raise SystemExit("ABORT: %s - replacement produced no change" % rel)
        for inv in INVARIANTS:
            if source.count(inv) > patched.count(inv):
                raise SystemExit("ABORT: %s - this patch removed %r; it must not" % (rel, inv))
        added = patched.count("PublicWriteGuard_1.PublicWriteGuard") - source.count("PublicWriteGuard_1.PublicWriteGuard")
        if added != len(routes):
            raise SystemExit("ABORT: %s - expected %d new guard references, got %d"
                             % (rel, len(routes), added))
        planned.append((path, patched))
        print("        %d route(s) would be guarded" % len(routes))

    module_path = root / MODULE_REL
    install_module = not (module_path.is_file() and md5_bytes(module_text.encode()) == md5(module_path))
    if install_module:
        print("module: %s would be installed (md5 %s)" % (module_path, md5_bytes(module_text.encode())))
    else:
        print("module: %s already present and identical" % module_path)

    if not planned and not install_module:
        print("Nothing to do - every target already carries the marker.")
        return 0

    if check_only:
        print("CHECK ONLY: %d router(s) would change, module install=%s. Nothing written."
              % (len(planned), install_module))
        return 0

    # Every candidate parses BEFORE any of them is written.
    for path, patched in planned:
        ok, why = node_check_text(patched)
        if not ok:
            print("REFUSED: the patched %s does not parse. Nothing written.\n  %s" % (path.name, why))
            return 3
    ok, why = node_check_text(module_text)
    if not ok:
        print("REFUSED: the guard module does not parse. Nothing written.\n  %s" % why)
        return 3

    stamp = time.strftime("%Y%m%d-%H%M%S")
    if install_module:
        module_path.parent.mkdir(parents=True, exist_ok=True)
        if module_path.is_file():
            backup = module_path.with_name(module_path.name + ".bak-publicwriteguard-" + stamp)
            shutil.copy2(str(module_path), str(backup))
            print("backup: %s" % backup)
        module_path.write_text(module_text)
        print("INSTALLED %s  md5: %s" % (MODULE_REL, md5(module_path)))
    for path, patched in planned:
        backup = path.with_name(path.name + ".bak-publicwriteguard-" + stamp)
        shutil.copy2(str(path), str(backup))
        path.write_text(patched)
        print("backup: %s" % backup)
        print("PATCHED %s  new md5: %s" % (path.name, md5(path)))
    print("The guard is in REPORT mode until PUBLIC_WRITE_GUARD=enforce is set.")
    print("Next: reload (a deploy step, and it needs the owner's approval).")
    print("Rollback: patch_public_write_guard.py --rollback <dist dir>")
    return 0


if __name__ == "__main__":
    sys.exit(main())
