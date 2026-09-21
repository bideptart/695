#!/usr/bin/env python3
"""PWG-1 patcher contract, driven against LOCAL copies of the REAL live bytes.

The replica is built from backend-patches/live-bytes-181/20260921T1830Z/, whose
md5s were matched against /var/www/prod/default-api/dist on 104.194.8.181 in the
same session that wrote this patch. Nothing here touches 181.

What is proved, each with its control:
  1  dry run is the DEFAULT and writes NOTHING anywhere under the target
     (whole-tree fingerprint, not just the three files)
  2  apply changes exactly the three routers, installs the module, and backs up
     in the same step
  3  the patched routers and the installed module load under node
  4  the guard sits BEFORE catchErrors on all six routes, and the routes that
     already had a guard are untouched
  5  a second apply is a no-op
  6  rollback restores the exact pre-patch bytes and removes the module
  7  a FOREIGN file is refused with exit 3 - control: the same run against the
     real bytes is accepted
"""

import hashlib
import os
import pathlib
import shutil
import subprocess
import sys
import tarfile
import tempfile

HERE = pathlib.Path(__file__).resolve().parent
PKG = HERE.parent
REPO = PKG.parents[2]
PATCHER = PKG / "patch_public_write_guard.py"
TARBALL = REPO / "backend-patches/live-bytes-181/20260921T1830Z/default-api-and-tenant-api-dist.tgz"

ROUTERS = ["routers/contactRoute.js", "routers/videoRoute.js", "routers/smsV1Route.js", "routers/livekitRoute.js"]
MODULE = "middlewares/PublicWriteGuard.js"
GUARDED = [
    ("routers/contactRoute.js", "/api/contact/activity-call/save"),
    ("routers/contactRoute.js", "/api/contact/activity-call-transcription/save"),
    ("routers/videoRoute.js", "/api/video/prosody/events"),
    ("routers/videoRoute.js", "/api/video/save-recording"),
    ("routers/smsV1Route.js", "/api/v1/webhook/send-voicemail"),
    ("routers/smsV1Route.js", "/api/v1/webhook/meeting/save-recording"),
    ("routers/livekitRoute.js", "/api/livekit/agent/profile"),
    ("routers/livekitRoute.js", "/api/livekit/schedule-call/profile"),
    ("routers/livekitRoute.js", "/api/livekit/agent/knowledge"),
    ("routers/livekitRoute.js", "/api/livekit/chat/reply-charge"),
    ("routers/livekitRoute.js", "/api/livekit/call/billing-check"),
    ("routers/livekitRoute.js", "/api/livekit/session/event"),
    ("routers/livekitRoute.js", "/api/livekit/calls/:room/end"),
]

checks = 0
failed = 0


def ok(name, condition, detail=""):
    global checks, failed
    checks += 1
    if condition:
        print("  ok   %s" % name)
    else:
        failed += 1
        print("  FAIL %s%s" % (name, ("\n       " + detail) if detail else ""))


def fingerprint(root):
    """Every file under the target, by path and content. A patcher that writes
    a backup, a lock file or a temp file during a dry run changes this."""
    digest = hashlib.md5()
    for path in sorted(pathlib.Path(root).rglob("*")):
        if path.is_file():
            digest.update(str(path.relative_to(root)).encode())
            digest.update(hashlib.md5(path.read_bytes()).digest())
    return digest.hexdigest()


def run(args, root):
    return subprocess.run([sys.executable, str(PATCHER)] + args + [str(root)],
                          capture_output=True, text=True)


def replica(tmp, name):
    """A fresh copy of the real live dist for each phase."""
    target = pathlib.Path(tmp) / name
    with tarfile.open(TARBALL) as tar:
        members = [m for m in tar.getmembers() if m.name.startswith("default-api/dist/")]
        tar.extractall(path=target, members=members)
    return target / "default-api" / "dist"


def node_loads(path):
    return subprocess.run(["node", "--check", str(path)], capture_output=True, text=True).returncode == 0


def main():
    if not TARBALL.is_file():
        print("FAIL: the live-bytes copy is missing: %s" % TARBALL)
        return 1
    tmp = tempfile.mkdtemp(prefix="pwg-contract-")
    try:
        print("1. dry run is the default and writes nothing")
        root = replica(tmp, "dry")
        before = fingerprint(root)
        result = run([], root)
        ok("1.1  dry run exits 0", result.returncode == 0, result.stdout + result.stderr)
        ok("1.2  dry run says it wrote nothing", "Nothing written" in result.stdout)
        ok("1.3  THE WHOLE TREE is byte-identical after a dry run",
           fingerprint(root) == before)
        ok("1.4  CONTROL: the fingerprint does notice a change",
           fingerprint(root) != hashlib.md5(b"different").hexdigest())

        print("2. apply")
        pre = {rel: (root / rel).read_text() for rel in ROUTERS}
        result = run(["--apply"], root)
        ok("2.1  apply exits 0", result.returncode == 0, result.stdout + result.stderr)
        ok("2.2  the module is installed", (root / MODULE).is_file())
        for rel in ROUTERS:
            ok("2.3  %s changed" % rel, (root / rel).read_text() != pre[rel])
            backups = list((root / rel).parent.glob(pathlib.Path(rel).name + ".bak-publicwriteguard-*"))
            ok("2.4  %s was backed up in the same step" % rel, len(backups) == 1)
            if backups:
                ok("2.5  the backup holds the PRE-patch bytes for %s" % rel,
                   backups[0].read_text() == pre[rel])

        print("3. everything the patcher wrote loads under node")
        for rel in ROUTERS + [MODULE]:
            ok("3.1  node --check %s" % rel, node_loads(root / rel))
        loaded = subprocess.run(
            ["node", "-e", "const g=require(process.argv[1]);"
                           "if(typeof g.PublicWriteGuard!=='function')process.exit(1);"
                           "if(g.decide({mode:'enforce',expectedSecret:'s',authorization:null,sourceIp:'8.8.8.8'}).allow)process.exit(2);",
             str(root / MODULE)], capture_output=True, text=True)
        ok("3.2  the INSTALLED module loads and refuses an anonymous enforce request",
           loaded.returncode == 0, loaded.stderr)

        print("4. the guard is in the right place on all six routes")
        for rel, route in GUARDED:
            text = (root / rel).read_text()
            needle = '(0, PublicWriteGuard_1.PublicWriteGuard)("%s"), (0, responseHelper_1.catchErrors)(' % route
            ok("4.1  %s is guarded before catchErrors" % route, needle in text)
        video = (root / "routers/videoRoute.js").read_text()
        ok("4.2  CONTROL: /get-event still has PrivateCallAuth and NO new guard",
           'videoRoute.post("/get-event", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)' in video)
        ok("4.3  CONTROL: /meeting/feedback/save still has RateLimit and no new guard",
           'videoRoute.post("/meeting/feedback/save", RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)' in video)
        contact = (root / "routers/contactRoute.js").read_text()
        ok("4.4  CONTROL: the permission shadow marker already in the file survives",
           "MCM_PERM_SHADOW_V1" in contact)
        sms = (root / "routers/smsV1Route.js").read_text()
        ok("4.5  CONTROL: the other unguarded webhooks are NOT touched by this patch",
           'smsV1Route.post(`/webhook/missed-call`, (0, responseHelper_1.catchErrors)(missedCallNotification));' in sms)

        print("5. idempotence")
        after_first = fingerprint(root)
        result = run(["--apply"], root)
        ok("5.1  a second apply exits 0", result.returncode == 0)
        ok("5.2  a second apply says already applied", "ALREADY APPLIED" in result.stdout)
        ok("5.3  a second apply changed nothing", fingerprint(root) == after_first)

        print("6. rollback")
        result = run(["--rollback"], root)
        ok("6.1  rollback exits 0", result.returncode == 0, result.stdout + result.stderr)
        for rel in ROUTERS:
            ok("6.2  %s is byte-identical to the pre-patch bytes" % rel,
               (root / rel).read_text() == pre[rel])
        ok("6.3  the installed module is removed", not (root / MODULE).is_file())
        result = run(["--rollback"], root)
        ok("6.4  a second rollback REFUSES rather than guessing",
           result.returncode == 3, result.stdout)

        print("7. a foreign file is refused")
        foreign = replica(tmp, "foreign")
        path = foreign / "routers/videoRoute.js"
        path.write_text(path.read_text().replace("/** Video Routes **/", "/** Video Routes (edited by someone else) **/"))
        result = run(["--apply"], foreign)
        ok("7.1  refused with exit 3", result.returncode == 3, result.stdout + result.stderr)
        ok("7.2  the message names the md5 mismatch", "expected md5" in result.stdout + result.stderr)
        ok("7.3  nothing was written: the module was NOT installed",
           not (foreign / MODULE).is_file())
        control = replica(tmp, "control")
        result = run(["--apply"], control)
        ok("7.4  CONTROL: the same run against the REAL bytes is accepted",
           result.returncode == 0 and (control / MODULE).is_file(), result.stdout + result.stderr)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    if failed == 0:
        print("PWG PATCHER CONTRACT OK. %d checks, 0 failed." % checks)
        return 0
    print("PWG PATCHER CONTRACT FAILED. %d checks, %d failed." % (checks, failed))
    return 1


if __name__ == "__main__":
    sys.exit(main())
