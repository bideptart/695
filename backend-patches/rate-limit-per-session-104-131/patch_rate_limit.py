#!/usr/bin/env python3
"""default-api AppRateLimit: count a signed-in caller per SESSION (900/min), not per address (140/min).

104.131.68.96 came up with the pre-11-Sep RateLimit.js. On 2026-09-26 that rejected about 1 in 4
real portal API calls with 429 (Contact Center 11,077, People 2,605): an office of 7 browsers on
one address shared 140 requests a minute. 104.194.8.181 had fixed this on 11 Sep; its file is
bundled here (RateLimit.from-181-20260923.js) and this patch reproduces it byte for byte.

The strict 10/min RateLimit (sign-in and other sensitive routes) is unchanged and stays per address.

--check is the DEFAULT and writes nothing.
    python3 patch_rate_limit.py [--root DIST]            # check
    python3 patch_rate_limit.py --apply [--root DIST]    # write, with a .bak alongside
"""
import hashlib, io, os, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
REL = "middlewares/RateLimit.js"
MARK = "const sessionOrIpKey = "
PRE_MD5 = "9fd0c45de8efa2653696c2aa56577154"   # 104.131.68.96, 2026-09-25 10:40:57Z
REFERENCE = os.path.join(HERE, "RateLimit.from-181-20260923.js")   # 181's fix, as it ran
TARGET = os.path.join(HERE, "RateLimit.target.js")                  # 181's fix + signature check

A1 = 'const express_rate_limit_1 = __importDefault(require("express-rate-limit"));\n'
A2 = "    max: 140,\n"


def md5(t): return hashlib.md5(t.encode("utf-8")).hexdigest()


def main(argv):
    apply_it = "--apply" in argv
    root = argv[argv.index("--root") + 1] if "--root" in argv else "/var/www/prod/default-api/dist"
    target = os.path.join(root, REL)
    original = io.open(target, encoding="utf-8").read()
    ref = io.open(REFERENCE, encoding="utf-8").read()
    target_text = io.open(TARGET, encoding="utf-8").read()
    print("target      : %s" % target)
    print("md5 before  : %s%s" % (md5(original), "" if md5(original) == PRE_MD5 else "  (not the known pre-fix file)"))
    if original == target_text or "const signedSession = " in original:
        print("ALREADY APPLIED (session-keyed limiter present)")
        return 0
    problems = []
    for a, label in ((A1, "require anchor"), (A2, "AppRateLimit max anchor")):
        if original.count(a) != 1:
            problems.append("%s: expected exactly once, found %d" % (label, original.count(a)))
    # Build the patched text from the reference: everything the reference adds, nothing else.
    head_end = ref.index(A1) + len(A1)
    inserted = ref[head_end:ref.index("exports.RateLimit = (0,", head_end)]
    patched = original.replace(A1, A1 + inserted, 1).replace(A2, "    max: 900,\n    keyGenerator: sessionOrIpKey,\n", 1)
    if patched != ref:
        problems.append("181's fix does not reproduce byte for byte on this file — not the file the fix was written for")
    patched = target_text  # 181's fix, plus the signature check (see RateLimit.target.js)
    if problems:
        print("REFUSED — nothing written:")
        for p in problems: print("  - %s" % p)
        return 2
    tmp = "/tmp/ratelimit-check-%d.js" % os.getpid()
    io.open(tmp, "w", encoding="utf-8").write(patched)
    ok = subprocess.run(["node", "--check", tmp], capture_output=True).returncode == 0
    os.unlink(tmp)
    print("node --check: %s" % ("PASS" if ok else "FAIL"))
    if not ok:
        return 2
    print("result      : 104.194.8.181's RateLimit.js reproduced exactly, plus the signature check (md5 %s)" % md5(patched))
    if not apply_it:
        print("CHECK ONLY — nothing written. Re-run with --apply to write.")
        return 0
    backup = "%s.bak-ratelimit-session-%s" % (target, time.strftime("%Y%m%d-%H%M%S"))
    io.open(backup, "w", encoding="utf-8").write(original)
    io.open(target, "w", encoding="utf-8").write(patched)
    print("APPLIED\nbackup      : %s\nmd5 after   : %s" % (backup, md5(io.open(target, encoding="utf-8").read())))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
