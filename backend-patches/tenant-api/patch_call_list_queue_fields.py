#!/usr/bin/env python3
"""Return waitsec and is_missed with each call in the CDR report.

report/call-list is what every date-ranged figure on the Performance screen is
built from, and it returned neither field. Two consequences:

  * How long a caller waited was unavailable, so speed of answer and service
    level had to be guessed at as "total time minus talk time" - which on a
    call that was held or transferred is not the wait at all.

  * Whether a call was answered had to be inferred from billsec > 0. A queue
    answers the caller straight away to play hold music, so a caller who gave
    up while on hold has billsec of 47 seconds and was counted as handled.
    Every abandon rate read 0%.

is_missed is now written correctly for queue calls by cdr-ingest.py, and
waitsec now carries the time on hold, so both belong in the response.

Patches the running dist and the source it was built from, together. Anchored
on the function name (unique) and the first billsectotal line inside it, and
asserts both before writing; idempotent.
"""
import datetime
import os
import shutil
import sys

BASE = "/var/www/prod/tenant-api"
TARGETS = [
    (BASE + "/dist/repositories/CallListRepository.js",
     "static async getCallListNew(",
     '                    [(0, sequelize_1.literal)("MAX(CASE WHEN waitsec REGEXP \'^[0-9]+$\' THEN CAST(waitsec AS UNSIGNED) END)"), "waitsec"],\n'
     '                    [(0, sequelize_1.literal)("MAX(is_missed)"), "is_missed"],\n'),
    (BASE + "/src/repositories/CallListRepository.ts",
     "public static async getCallListNew(",
     '                    [literal("MAX(CASE WHEN waitsec REGEXP \'^[0-9]+$\' THEN CAST(waitsec AS UNSIGNED) END)"), "waitsec"],\n'
     '                    [literal("MAX(is_missed)"), "is_missed"],\n'),
]

MARK = '"waitsec"],'


def patch(path, fn_anchor, addition):
    lines = open(path, encoding="utf-8").read().splitlines(keepends=True)

    starts = [i for i, l in enumerate(lines) if fn_anchor in l]
    if len(starts) != 1:
        return "FAILED: %s found %d times" % (fn_anchor, len(starts))
    start = starts[0]

    # the first billsectotal line inside the function's attribute list
    hit = None
    for i in range(start, min(start + 300, len(lines))):
        if '"billsectotal"],' in lines[i]:
            hit = i
            break
    if hit is None:
        return "FAILED: no billsectotal line within 300 of the function"

    window = "".join(lines[start:hit + 40])
    if MARK in window:
        return "already patched"

    lines.insert(hit + 1, addition)
    return "".join(lines)


def main():
    apply_ = "--apply" in sys.argv
    results = []
    for path, fn_anchor, addition in TARGETS:
        out = patch(path, fn_anchor, addition)
        if out.startswith("FAILED"):
            print("  %s\n    %s" % (os.path.basename(path), out))
            return 1
        results.append((path, out))
        print("  %s : %s" % (os.path.basename(path),
                             "already patched" if out == "already patched" else "ok"))

    if not apply_:
        print("DRY RUN - pass --apply to write")
        return 0

    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    os.makedirs("/root/unified_copy_backup", exist_ok=True)
    for path, out in results:
        if out == "already patched":
            continue
        backup = "/root/unified_copy_backup/%s.%s.bak" % (
            os.path.basename(path) + ("." + ("dist" if "/dist/" in path else "src")), stamp)
        shutil.copy2(path, backup)
        open(path, "w", encoding="utf-8").write(out)
        print("  wrote %s  (backup %s)" % (path, backup))
    return 0


if __name__ == "__main__":
    sys.exit(main())
