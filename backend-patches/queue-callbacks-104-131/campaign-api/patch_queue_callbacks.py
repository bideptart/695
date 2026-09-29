#!/usr/bin/env python3
"""In-queue callbacks for the campaign-api bundle on 104.131.68.96.

    queue/callbacks/list     Call Queue > Callbacks: who is holding a place to be called back
    queue/callbacks/cancel   a supervisor withdrawing one (admin only)

Ported from the campaign-api that ran on 104.194.8.181 (rescued live source,
../rescue-20260921/live-src-20260921). 104.131.68.96 came up without it, so the
portal's /api/call-queue/callbacks/list has 404'd on every call since.

Additive only: one new webpack module and two route lines. No existing module is
edited except the routes module, where the two lines are inserted immediately
before `queue/agent/status` — the same place they sat on 181.

Idempotent: the marker is checked first, each anchor is asserted to occur EXACTLY
once, and a second run prints ALREADY APPLIED and leaves the md5 unchanged.

--check is the DEFAULT and writes nothing. Writing requires --apply.
(Same convention and same code shape as ../disposition-reads/patch_disposition_reads.py.)

    python3 patch_queue_callbacks.py                 # check the live bundle
    python3 patch_queue_callbacks.py /path/index.js  # check that bundle
    python3 patch_queue_callbacks.py --apply /var/www/prod/campaign-api/dist/src/index.js
"""
import hashlib
import io
import json
import os
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_TARGET = "/var/www/prod/campaign-api/dist/src/index.js"

MARK = "mcm:queue-callbacks:v1"
MODULE_KEY = "./src/services/queueCallbacks.ts"
MODULE_SOURCE = os.path.join(HERE, "queueCallbacks.module.js")

# The bundle this was written against: 104.131.68.96, built 2026-09-25 12:32:54Z,
# read 2026-09-26. A different md5 is reported, not refused: another builder's
# patch may have landed first. The anchors below decide whether it is safe.
KNOWN_MD5 = "1ce419dd5fac0737e06ef0a7283a4c70"

# --- anchors, each asserted to occur exactly once -----------------------------

# 1. Where the new module is inserted (immediately before this existing module).
ANCHOR_MODULE_SLOT = '/***/ "./src/utils/HttpException.ts"\n'

# 2. The live route line the two new routes are placed in front of. It sits INSIDE
#    the routes module's eval("...") string, so it is matched in escaped form.
ANCHOR_ROUTE_PLAIN = (
    "this.router.post(`${this.path}queue/agent/status`, "
    '(0, Validator_1.default)(queue_1.agentStatusValidation, "body"), '
    "Auth_1.Auth, this.queue.setAgentQueueStatus);"
)
ANCHOR_ROUTE = json.dumps(ANCHOR_ROUTE_PLAIN)[1:-1]

# 3. Modules the new code requires must already be in the bundle.
REQUIRED_MODULES = [
    '/***/ "./src/utils/HttpException.ts"\n',
    '/***/ "./src/base/ResponseModel.ts"\n',
    '/***/ "./src/base/BaseController.ts"\n',
    '/***/ "./src/constants/ApiErrors.ts"\n',
    '/***/ "./src/config/DatabaseManager.ts"\n',
    '/***/ "./src/middleware/Auth.ts"\n',
    '/***/ "./src/middleware/RequireAdmin.ts"\n',
    '/***/ "./src/middleware/Validator.ts"\n',
    '/***/ "mongoose"\n',
    '/***/ "joi"\n',
]

# 4. Identifiers the inserted route lines use; they must already be bound in the
#    routes module (escaped form, as they appear inside its eval string).
ROUTES_MODULE_BINDINGS = [
    json.dumps('const Auth_1 = __webpack_require__(/*! @/middleware/Auth */ "./src/middleware/Auth.ts");')[1:-1],
    json.dumps('const RequireAdmin_1 = __webpack_require__(/*! @/middleware/RequireAdmin */ "./src/middleware/RequireAdmin.ts");')[1:-1],
    json.dumps('Validator_1 = __importDefault(__webpack_require__(/*! @/middleware/Validator */ "./src/middleware/Validator.ts"));')[1:-1],
]

# 5. Things that must NOT already be there.
CONTROL_ABSENT = '/***/ "./src/zzz/not-a-real-module.ts"\n'
MUST_BE_ABSENT = [
    "queue/callbacks/list",
    "queue/callbacks/cancel",
    "queue_callbacks",
]

NEW_ROUTES_PLAIN = (
    "/* mcm:queue-callbacks:v1 - in-queue callbacks: who is holding a place to be called"
    "\n           back, and a supervisor withdrawing one (as on 104.194.8.181). */"
    '\n        const QueueCallbacks_1 = __webpack_require__(/*! @/services/queueCallbacks */ "./src/services/queueCallbacks.ts");'
    "\n        this.router.post(`${this.path}queue/callbacks/list`, Auth_1.Auth, QueueCallbacks_1.listCallbacks);"
    "\n        this.router.post(`${this.path}queue/callbacks/cancel`, Auth_1.Auth, "
    '(0, Validator_1.default)(QueueCallbacks_1.queueCallbackCancelValidation, "body"), '
    "RequireAdmin_1.RequireAdmin, QueueCallbacks_1.cancelCallback);"
    "\n        "
)
NEW_ROUTES = json.dumps(NEW_ROUTES_PLAIN)[1:-1]


def banner(key):
    """The /*!...!*/ comment banner webpack writes above each module."""
    bar = "*" * (len(key) + 8)
    return "/*!%s!*\\\n  !*** %s ***!\n  \\%s/\n" % (bar, key, bar)


def build_module_span():
    """Wrap the readable module source the way every other module in the bundle is wrapped."""
    body = io.open(MODULE_SOURCE, encoding="utf-8").read()
    inner = "{\n" + body + "\n\n//# sourceURL=webpack://mycountrymobile-campaign-api/%s?\n}" % MODULE_KEY
    return (
        '/***/ "%s"\n' % MODULE_KEY
        + banner(MODULE_KEY)
        + "(__unused_webpack_module, exports, __webpack_require__) {\n\n"
        + "eval(" + json.dumps(inner) + ");\n\n"
        + "/***/ },\n\n"
    )


def exactly_once(text, needle, label, problems):
    n = text.count(needle)
    if n != 1:
        problems.append("%s: expected exactly 1 occurrence, found %d" % (label, n))
    return n == 1


def node_check(source_text):
    """node --check the patched bytes before anything is written to the live path."""
    fd, path = tempfile.mkstemp(suffix=".js")
    try:
        with io.open(fd, "w", encoding="utf-8") as fh:
            fh.write(source_text)
        proc = subprocess.run(["node", "--check", path], capture_output=True, text=True)
        return proc.returncode == 0, (proc.stderr or proc.stdout).strip()
    finally:
        os.unlink(path)


def routes_module_text(bundle):
    key = '/***/ "./src/routes/api.ts"\n'
    i = bundle.index(key)
    return bundle[i:bundle.index("/***/ },", i)]


def main(argv):
    apply_it = "--apply" in argv
    args = [a for a in argv if not a.startswith("--")]
    target = args[0] if args else DEFAULT_TARGET

    if not os.path.exists(target):
        print("TARGET MISSING: %s" % target)
        return 2

    original = io.open(target, encoding="utf-8").read()
    before_md5 = hashlib.md5(original.encode("utf-8")).hexdigest()
    print("target      : %s" % target)
    print("md5 before  : %s%s" % (before_md5, "" if before_md5 == KNOWN_MD5 else "  (not the bundle this was written against — anchors decide)"))

    # --- idempotence: the marker is checked before anything else ---
    if MARK in original:
        print("ALREADY APPLIED (marker %r present); md5 unchanged: %s" % (MARK, before_md5))
        return 0

    # --- anchors ---
    problems = []
    exactly_once(original, ANCHOR_MODULE_SLOT, "module slot anchor", problems)
    exactly_once(original, ANCHOR_ROUTE, "queue/agent/status route anchor", problems)
    for key in REQUIRED_MODULES:
        exactly_once(original, key, "required module %s" % key.strip(), problems)
    if '/***/ "./src/routes/api.ts"\n' in original:
        routes = routes_module_text(original)
        if ANCHOR_ROUTE not in routes:
            problems.append("the route anchor is not inside the routes module")
        for b in ROUTES_MODULE_BINDINGS:
            if b not in routes:
                problems.append("routes module lacks binding: %s" % json.loads('"%s"' % b)[:70])
    else:
        problems.append("routes module ./src/routes/api.ts not found")
    for s in MUST_BE_ABSENT:
        if s in original:
            problems.append("%r is already in the bundle without the marker — refusing to add a second" % s)
    if CONTROL_ABSENT in original:
        problems.append("control string is present, so a zero from these searches would prove nothing")
    if ('/***/ "%s"\n' % MODULE_KEY) in original:
        problems.append("module %s already registered without the marker — refusing to add a second" % MODULE_KEY)

    print("control     : an invented module key occurs %d times (must be 0)" % original.count(CONTROL_ABSENT))

    if problems:
        print("REFUSED — nothing written:")
        for p in problems:
            print("  - %s" % p)
        return 2

    print("anchors     : all %d present exactly once; %d routes-module bindings present"
          % (2 + len(REQUIRED_MODULES), len(ROUTES_MODULE_BINDINGS)))

    # --- build the patched text ---
    patched = original.replace(ANCHOR_MODULE_SLOT, build_module_span() + ANCHOR_MODULE_SLOT, 1)
    patched = patched.replace(ANCHOR_ROUTE, NEW_ROUTES + ANCHOR_ROUTE, 1)

    # The only difference must be the two insertions.
    added = len(patched) - len(original)
    expected = len(build_module_span()) + len(NEW_ROUTES)
    if added != expected:
        print("REFUSED — nothing written: size grew by %d, expected exactly %d" % (added, expected))
        return 2

    after_md5 = hashlib.md5(patched.encode("utf-8")).hexdigest()

    okay, err = node_check(patched)
    print("node --check: %s" % ("PASS" if okay else "FAIL — " + err))
    if not okay:
        print("REFUSED — nothing written: the patched bundle does not parse")
        return 2

    if MARK not in patched:
        print("REFUSED — nothing written: the marker is not in the patched text")
        return 2

    if not apply_it:
        print("md5 after   : %s (predicted)" % after_md5)
        print("CHECK ONLY — nothing written. Re-run with --apply to write.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-queuecallbacks-%s" % (target, stamp)
    # Backup and rewrite in the same operation: no window where only one exists.
    io.open(backup, "w", encoding="utf-8").write(original)
    io.open(target, "w", encoding="utf-8").write(patched)
    written_md5 = hashlib.md5(io.open(target, encoding="utf-8").read().encode("utf-8")).hexdigest()
    print("APPLIED")
    print("backup      : %s" % backup)
    print("md5 after   : %s%s" % (written_md5, "" if written_md5 == after_md5 else "  MISMATCH against prediction"))
    return 0 if written_md5 == after_md5 else 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
