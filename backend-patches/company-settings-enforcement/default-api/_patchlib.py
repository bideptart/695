"""Shared bones of the anchored dist patches in this folder: dry run by default,
every anchor must match exactly once, idempotent (an applied patch is skipped),
backup before write, md5 before and after. Same shape as
backend-patches/default-api/patch_report_agents_extensions.py."""
import hashlib, os, shutil, sys, time


def md5(p):
    return hashlib.md5(open(p, "rb").read()).hexdigest()


def run(file_env_default, replacements, tag, restart="pm2 restart default-api"):
    path = os.environ.get("FILE", file_env_default)
    apply_it = "--apply" in sys.argv
    src = open(path, encoding="utf-8").read()
    out = src
    print("file :", path)
    print("md5  :", md5(path))
    ok = True
    for label, old, new in replacements:
        # The new text always contains its anchor, so its presence alone says
        # "applied"; checking `old not in out` as well would re-apply every
        # patch whose replacement keeps the anchor line, doubling it.
        if new in out:
            print("  [skip] %-40s already applied" % label)
            continue
        n = out.count(old)
        if n != 1:
            print("  [FAIL] %-40s anchor found %d times, expected 1" % (label, n))
            ok = False
            continue
        out = out.replace(old, new)
        print("  [ ok ] %-40s" % label)
    if not ok:
        sys.exit("ANCHORS DID NOT MATCH - nothing written.")
    print("size change: %+d bytes" % (len(out) - len(src)))
    if out == src:
        print("nothing to do")
        return
    if not apply_it:
        print("DRY RUN. Nothing written. Re-run with --apply.")
        return
    bak = "%s.bak-%s-%s" % (path, tag, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(path, bak)
    open(path, "w", encoding="utf-8").write(out)
    print("backup:", bak)
    print("md5 now:", md5(path))
    print("Now:", restart)
