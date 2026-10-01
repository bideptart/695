#!/usr/bin/env python3
"""In-queue callbacks, default-api half (the gateway), for 104.131.68.96.

    POST /api/call-queue/callbacks/list    -> campaign-api queue/callbacks/list
    POST /api/call-queue/callbacks/cancel  -> campaign-api queue/callbacks/cancel

The portal calls /api/call-queue/callbacks/list (routes.tsx CALL_QUEUE_CALLBACKS_LIST);
on 104.131.68.96 it has answered 404 "Cannot POST" on every call because the running
default-api never had these two routes. They are ported from the default-api that
ran on 104.194.8.181 (live-bytes-181/20260922T0758Z, identical on 21, 22, 23 Sep):
the same two route lines and the same two one-line controller methods.

Additive only, two files:
  dist/controllers/CallQueue/CallQueueControllerNew.js  two methods inserted before the
      existing forwardToCampaignApi(), which this host already has (it also has the
      constructor that binds every method; neither is touched)
  dist/routers/callQueueRoute.js  two route lines inserted after /queue-involvement,
      where they sat on 181

Requires the campaign-api half (../campaign-api, mcm:queue-callbacks:v1) to be live
first, or these forward to a 404.

--check is the DEFAULT and writes nothing. Writing requires --apply.

    python3 patch_queue_callbacks_gateway.py                       # check /var/www/prod/default-api/dist
    python3 patch_queue_callbacks_gateway.py /path/to/dist         # check that dist
    python3 patch_queue_callbacks_gateway.py --apply /var/www/prod/default-api/dist
"""
import hashlib
import io
import os
import subprocess
import sys
import time

DEFAULT_DIST = "/var/www/prod/default-api/dist"
MARK = "mcm:queue-callbacks:v1"

CONTROLLER = "controllers/CallQueue/CallQueueControllerNew.js"
ROUTER = "routers/callQueueRoute.js"

# The files this was written against: 104.131.68.96, both built 2026-09-25 10:41:01Z,
# read 2026-09-26. Reported, not refused: the anchors decide.
KNOWN_MD5 = {
    CONTROLLER: "ae41b5026758c626f189ddf9b3692bd2",
    ROUTER: "0153aa721ff90bc9df8e5fa7a86d2b33",
}

CONTROLLER_ANCHOR = "    forwardToCampaignApi(path, request, response) {\n"
CONTROLLER_INSERT = (
    "    /* mcm:queue-callbacks:v1 — in-queue callbacks: who is holding a place to be\n"
    "       called back, and a supervisor withdrawing one. campaign-api owns the ledger;\n"
    "       both calls are forwarded as they are, like every other queue call here.\n"
    "       (Ported from 104.194.8.181.) */\n"
    "    listQueueCallbacks(request, response) {\n"
    "        return __awaiter(this, void 0, void 0, function* () {\n"
    "            return this.forwardToCampaignApi(\"queue/callbacks/list\", request, response);\n"
    "        });\n"
    "    }\n"
    "    cancelQueueCallback(request, response) {\n"
    "        return __awaiter(this, void 0, void 0, function* () {\n"
    "            return this.forwardToCampaignApi(\"queue/callbacks/cancel\", request, response);\n"
    "        });\n"
    "    }\n"
)

ROUTER_ANCHOR = (
    'callQueueRoute.post("/queue-involvement", AuthMiddleware_1.default, '
    "(0, responseHelper_1.catchErrors)(callQueue.getQueueInvolvement));\n"
)
ROUTER_INSERT = (
    "/* mcm:queue-callbacks:v1 — in-queue callbacks (the ledger lives in campaign-api; forwarded verbatim). */\n"
    'callQueueRoute.post("/callbacks/list", AuthMiddleware_1.default, '
    "(0, responseHelper_1.catchErrors)(callQueue.listQueueCallbacks.bind(callQueue)));\n"
    'callQueueRoute.post("/callbacks/cancel", AuthMiddleware_1.default, '
    "(0, responseHelper_1.catchErrors)(callQueue.cancelQueueCallback.bind(callQueue)));\n"
)

# Bindings the inserted code relies on; each must already be in the file.
CONTROLLER_NEEDS = [
    "var __awaiter = ",
    "const CampaignApiService_1 = require(",
    "this.forwardToCampaignApi(",
]
ROUTER_NEEDS = [
    'const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));',
    'const responseHelper_1 = require("../helpers/responseHelper");',
    "const callQueue = new CallQueueControllerNew_1.default();",
]
MUST_BE_ABSENT = {
    CONTROLLER: ["listQueueCallbacks", "cancelQueueCallback"],
    ROUTER: ["/callbacks/list", "/callbacks/cancel"],
}


def md5(text):
    return hashlib.md5(text.encode("utf-8")).hexdigest()


def node_check(path):
    proc = subprocess.run(["node", "--check", path], capture_output=True, text=True)
    return proc.returncode == 0, (proc.stderr or proc.stdout).strip()


def main(argv):
    apply_it = "--apply" in argv
    args = [a for a in argv if not a.startswith("--")]
    dist = args[0] if args else DEFAULT_DIST

    paths = {CONTROLLER: os.path.join(dist, CONTROLLER), ROUTER: os.path.join(dist, ROUTER)}
    for rel, p in paths.items():
        if not os.path.exists(p):
            print("TARGET MISSING: %s" % p)
            return 2
    original = {rel: io.open(p, encoding="utf-8").read() for rel, p in paths.items()}

    print("dist        : %s" % dist)
    for rel in (CONTROLLER, ROUTER):
        m = md5(original[rel])
        print("md5 before  : %s  %s%s" % (m, rel, "" if m == KNOWN_MD5[rel] else "  (not the file this was written against — anchors decide)"))

    marked = [rel for rel in original if MARK in original[rel]]
    if len(marked) == 2:
        print("ALREADY APPLIED (marker %r in both files)" % MARK)
        return 0
    if marked:
        print("REFUSED — marker only in %s: a half-applied state; restore both from their .bak files first" % marked[0])
        return 2

    problems = []
    for rel, anchor in ((CONTROLLER, CONTROLLER_ANCHOR), (ROUTER, ROUTER_ANCHOR)):
        n = original[rel].count(anchor)
        if n != 1:
            problems.append("%s: anchor expected exactly once, found %d" % (rel, n))
    for need in CONTROLLER_NEEDS:
        if need not in original[CONTROLLER]:
            problems.append("%s lacks %r" % (CONTROLLER, need))
    for need in ROUTER_NEEDS:
        if need not in original[ROUTER]:
            problems.append("%s lacks %r" % (ROUTER, need))
    for rel, items in MUST_BE_ABSENT.items():
        for s in items:
            if s in original[rel]:
                problems.append("%s already contains %r without the marker — refusing to add a second" % (rel, s))
    if problems:
        print("REFUSED — nothing written:")
        for p in problems:
            print("  - %s" % p)
        return 2
    print("anchors     : both present exactly once; %d bindings present" % (len(CONTROLLER_NEEDS) + len(ROUTER_NEEDS)))

    patched = {
        CONTROLLER: original[CONTROLLER].replace(CONTROLLER_ANCHOR, CONTROLLER_INSERT + CONTROLLER_ANCHOR, 1),
        ROUTER: original[ROUTER].replace(ROUTER_ANCHOR, ROUTER_ANCHOR + ROUTER_INSERT, 1),
    }
    # The only difference must be the insertion.
    for rel, ins in ((CONTROLLER, CONTROLLER_INSERT), (ROUTER, ROUTER_INSERT)):
        if len(patched[rel]) - len(original[rel]) != len(ins) or patched[rel].replace(ins, "", 1) != original[rel]:
            print("REFUSED — nothing written: %s would change by more than the insertion" % rel)
            return 2

    # Parse-check the patched bytes in place of the originals, in a scratch copy of the two files.
    tmpdir = os.path.join("/tmp", "qcb-check-%d" % os.getpid())
    try:
        for rel in patched:
            dst = os.path.join(tmpdir, rel)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            io.open(dst, "w", encoding="utf-8").write(patched[rel])
            ok, err = node_check(dst)
            print("node --check: %s  %s" % ("PASS" if ok else "FAIL — " + err, rel))
            if not ok:
                print("REFUSED — nothing written: the patched file does not parse")
                return 2
    finally:
        subprocess.run(["rm", "-rf", tmpdir])

    if not apply_it:
        for rel in (CONTROLLER, ROUTER):
            print("md5 after   : %s  %s (predicted)" % (md5(patched[rel]), rel))
        print("CHECK ONLY — nothing written. Re-run with --apply to write.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backups = {}
    for rel in (CONTROLLER, ROUTER):
        backups[rel] = "%s.bak-queuecallbacks-%s" % (paths[rel], stamp)
        io.open(backups[rel], "w", encoding="utf-8").write(original[rel])
    for rel in (CONTROLLER, ROUTER):
        io.open(paths[rel], "w", encoding="utf-8").write(patched[rel])
    print("APPLIED")
    bad = 0
    for rel in (CONTROLLER, ROUTER):
        got = md5(io.open(paths[rel], encoding="utf-8").read())
        want = md5(patched[rel])
        print("backup      : %s" % backups[rel])
        print("md5 after   : %s  %s%s" % (got, rel, "" if got == want else "  MISMATCH against prediction"))
        bad += got != want
    return 2 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
