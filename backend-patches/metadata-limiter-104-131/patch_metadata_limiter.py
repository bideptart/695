#!/usr/bin/env python3
"""default-api: take the strict 10/min per-address limiter off /api/admin/organisation/get-meta-data.

Every portal page load calls get-meta-data (branding). On 104.131.68.96 it sits behind the
sign-in limiter (RateLimit: 10/min per address), so an office shares 10 page loads a minute:
28 Sep, 33 of 819 real page loads answered 429; a load test showed the 11th call in a minute
refused. 104.194.8.181 removed that limiter from this route on 13 Sep for the same reason;
this reproduces its line and comment. The route stays under AppRateLimit (900/min per session,
per address when anonymous), like every /api route.

--check is the DEFAULT. --apply writes, with a .bak alongside.   [--root DIST]
"""
import hashlib, io, os, subprocess, sys, time
REL = "routers/Admin/organisationRoute.js"
MARK = "13 Sep 2026: the strict 10-per-minute PER-ADDRESS limiter was on this route."
KNOWN_MD5 = "c59f73130ffb8a4521c27bfbc10b738f"   # 104.131.68.96, 2026-09-25 10:41:01Z
OLD = ('organisationRoutes.post("/get-meta-data", RateLimit_1.RateLimit, (0, validator_1.validate)'
       '(OrganisationValidator_1.getMetaDataValidator), (0, responseHelper_1.catchErrors)(organisation.getMetaData));\n')
NEW = ('/* 13 Sep 2026: the strict 10-per-minute PER-ADDRESS limiter was on this route.\n'
       '   It guards sign-in and brute-force targets; get-meta-data is an ordinary screen\n'
       '   load (808 calls in 30h) and an office behind one address shares the bucket, so\n'
       '   testers locked each other out - 27 of the 41 rate-limit refusals on the platform\n'
       '   were this one route. The global AppRateLimit (900/min per session) still applies\n'
       '   to every /api route, so this stays protected. */\n'
       '/* 28 Sep 2026: re-applied on 104.131.68.96, which came up without it (33 of 819\n'
       '   real page loads refused on 28 Sep). Wording above is 104.194.8.181\'s. */\n'
       'organisationRoutes.post("/get-meta-data", (0, validator_1.validate)'
       '(OrganisationValidator_1.getMetaDataValidator), (0, responseHelper_1.catchErrors)(organisation.getMetaData));\n')
def md5(t): return hashlib.md5(t.encode("utf-8")).hexdigest()
def main(argv):
    apply_it = "--apply" in argv
    root = argv[argv.index("--root") + 1] if "--root" in argv else "/var/www/prod/default-api/dist"
    target = os.path.join(root, REL); original = io.open(target, encoding="utf-8").read()
    print("target      : %s\nmd5 before  : %s%s" % (target, md5(original), "" if md5(original) == KNOWN_MD5 else "  (anchors decide)"))
    if MARK in original: print("ALREADY APPLIED"); return 0
    if original.count(OLD) != 1:
        print("REFUSED — the get-meta-data line is not exactly as expected (found %d)" % original.count(OLD)); return 2
    patched = original.replace(OLD, NEW, 1)
    tmp = os.path.join(os.path.dirname(target), ".mcm-check-%d.js" % os.getpid())
    io.open(tmp, "w", encoding="utf-8").write(patched)
    ok = subprocess.run(["node", "--check", tmp], capture_output=True).returncode == 0; os.unlink(tmp)
    print("node --check: %s" % ("PASS" if ok else "FAIL"))
    if not ok: return 2
    if not apply_it: print("md5 after   : %s (predicted)\nCHECK ONLY — nothing written." % md5(patched)); return 0
    backup = "%s.bak-metadata-limiter-%s" % (target, time.strftime("%Y%m%d-%H%M%S"))
    io.open(backup, "w", encoding="utf-8").write(original); io.open(target, "w", encoding="utf-8").write(patched)
    print("APPLIED\nbackup      : %s\nmd5 after   : %s" % (backup, md5(io.open(target, encoding="utf-8").read()))); return 0
if __name__ == "__main__": sys.exit(main(sys.argv[1:]))
