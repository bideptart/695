#!/usr/bin/env python3
"""A merged call whose legs carried no audio must still merge.

Target: /opt/cdr-ingest.py. MERGE_COLS gained the five audio-quality columns
on 9 Sep 2026, and merge_fields() fills them from _worse_quality(), which
returns {} when neither leg has a MOS. The merge update then reads
merged["mos"] and dies with KeyError, the file stays in the queue, and every
later record waits behind it. Returning the five keys as None (the row's
honest value: not measured) is the fix.

    python3 patch_cdr_merge_quality_keys.py --check [PATH]
    python3 patch_cdr_merge_quality_keys.py [PATH]
"""
import os, py_compile, shutil, sys, time

DEFAULT_TARGET = "/opt/cdr-ingest.py"
OLD = '''    scored = [leg for leg in (a, b) if leg.get("mos") is not None]
    if not scored:
        return {}
'''
NEW = '''    scored = [leg for leg in (a, b) if leg.get("mos") is not None]
    if not scored:
        # Every MERGE_COLS key must exist on the merged row: "not measured"
        # is NULL, not a missing key (that raised KeyError on the update).
        return {k: None for k in keys}
'''


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    target = args[0] if args else DEFAULT_TARGET
    src = open(target).read()
    if NEW in src:
        raise SystemExit("already applied")
    if src.count(OLD) != 1:
        raise SystemExit("anchor found %d times" % src.count(OLD))
    out = src.replace(OLD, NEW)
    if "--check" in sys.argv:
        print("ok: would patch", target); return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-merge-quality-%s" % (target, stamp)
    shutil.copy2(target, backup)
    open(target + ".tmp", "w").write(out)
    py_compile.compile(target + ".tmp", doraise=True)
    os.replace(target + ".tmp", target)
    print("patched %s (backup %s)" % (target, backup))


if __name__ == "__main__":
    main()
