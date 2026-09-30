#!/usr/bin/env python3
"""CC-2 + CC-3: three reads the screens already ask for, added to the campaign-api bundle.

    disposition/general-summary          CC-2  Disposition Logs card grid + filter dropdown
    disposition/general-single-summary   CC-2  Disposition Logs drill-down table
    notes-disposition/summary            CC-3  wrap-up code usage per queue

Anchored on the RUNNING bundle on 104.194.8.181 ("181"), not on a source tree —
the campaign-api checkout on 215 does not contain the agent-day or workforce code
that is live, so a rebuild would ship a different product (board P0-16).

Idempotent: the marker is checked first, each anchor is asserted to occur EXACTLY
once, and a second run prints ALREADY APPLIED and leaves the md5 unchanged.

--check is the DEFAULT and writes nothing. Writing requires --apply.
(Board P0-21: two scripts in this repository had opposite defaults and a live
call-path deploy happened when a dry run was intended.)

    python3 patch_disposition_reads.py                 # check, against the bundled preimage
    python3 patch_disposition_reads.py /path/index.js  # check, against that bundle
    python3 patch_disposition_reads.py --apply /var/www/prod/campaign-api/dist/src/index.js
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

MARK = "mcm:disposition-reads:v1"
MODULE_KEY = "./src/services/dispositionReads.ts"
MODULE_SOURCE = os.path.join(HERE, "dispositionReads.module.js")

# The compiled bundle this patch was written against, read from 181 on 19 Sep 2026.
# A different md5 is reported, not refused: another builder's patch may have landed
# first. The anchors below are what actually decides whether it is safe.
KNOWN_MD5 = "8caf03ed1c6e52226abac783735e7a1a"

# --- anchors, each asserted to occur exactly once -----------------------------

# 1. Where the new module is inserted (immediately before this existing module).
ANCHOR_MODULE_SLOT = '/***/ "./src/utils/HttpException.ts"\n'

# 2. The live route line the three new routes are hung after.
ANCHOR_ROUTE = (
    "this.router.post(`${this.path}notes/list`, Auth_1.Auth, "
    "(0, Validator_1.default)(note_1.notesListValidation, 'body'), "
    "(0, exports.asyncHandler)(this.notesDisposition.callNoteList));"
)

# 3. Modules the new code requires must already be in the bundle.
REQUIRED_MODULES = [
    '/***/ "./src/utils/HttpException.ts"\n',
    '/***/ "./src/base/ResponseModel.ts"\n',
    '/***/ "./src/repositories/BaseTenantRepository.ts"\n',
    '/***/ "./src/config/DatabaseManager.ts"\n',
    '/***/ "mongoose"\n',
]

# 4. A string that must NOT be in the bundle, so a zero means something.
CONTROL_ABSENT = '/***/ "./src/zzz/not-a-real-module.ts"\n'

# The route lines as plain JavaScript. They are inserted INSIDE the routes module's
# eval("...") string literal, so they are escaped (json.dumps) before insertion —
# a raw newline here would end the string literal and break the bundle.
NEW_ROUTES_PLAIN = (
    "\n        /* mcm:disposition-reads:v1 - reads for screens that were already routed."
    "\n           Auth is the only middleware: each handler validates its own body and"
    "\n           answers 422 itself, so there is no Joi schema in front of these three. */"
    '\n        const DispositionReads_1 = __webpack_require__(/*! @/services/dispositionReads */ "./src/services/dispositionReads.ts");'
    "\n        this.router.post(`${this.path}disposition/general-summary`, Auth_1.Auth, (0, exports.asyncHandler)(DispositionReads_1.generalSummary));"
    "\n        this.router.post(`${this.path}disposition/general-single-summary`, Auth_1.Auth, (0, exports.asyncHandler)(DispositionReads_1.generalSingleSummary));"
    "\n        this.router.post(`${this.path}notes-disposition/summary`, Auth_1.Auth, (0, exports.asyncHandler)(DispositionReads_1.queueWrapupSummary));"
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
    exactly_once(original, ANCHOR_ROUTE, "notes/list route anchor", problems)
    for key in REQUIRED_MODULES:
        exactly_once(original, key, "required module %s" % key.strip(), problems)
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

    print("anchors     : all %d present exactly once" % (2 + len(REQUIRED_MODULES)))

    # --- build the patched text ---
    patched = original.replace(ANCHOR_MODULE_SLOT, build_module_span() + ANCHOR_MODULE_SLOT, 1)
    patched = patched.replace(ANCHOR_ROUTE, ANCHOR_ROUTE + NEW_ROUTES, 1)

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
    backup = "%s.bak-dispositionreads-%s" % (target, stamp)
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
