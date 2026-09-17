#!/usr/bin/env python3
"""Keep a completed CDR merge visible when the browser leg arrived first.

The browser/ring leg is deliberately inserted with is_deleted='Y'.  When its
carrier parent arrives later, the ingester folds the real inbound/outbound call
into that existing row.  The old UPDATE copied all call fields but left the
temporary hidden flag behind, so a valid completed or missed call never reached
the call log.

Dry run by default.  Pass --apply to write a dated backup and replace the target.
"""
import os
import py_compile
import shutil
import sys
import tempfile
import time


TARGET = next((arg for arg in sys.argv[1:] if not arg.startswith("--")), "/opt/cdr-ingest.py")
APPLY = "--apply" in sys.argv
MARKER = "MCM_UNHIDE_MERGED_CALL_V1"

OLD = '''                            cur.execute(
                                f"update call_history set {set_clause}, `b_leg_uuid` = %s where xml_cdr_uuid = %s",
                                [merged[c] for c in merge_cols] + [row["xml_cdr_uuid"], row["_correlation_uuid"]],
                            )'''

NEW = '''                            # MCM_UNHIDE_MERGED_CALL_V1: the stored row may be a
                            # browser/ring child that arrived first and was intentionally
                            # hidden.  It is now the canonical merged call, so make it
                            # visible.  Without this, real missed inbound calls remained
                            # is_deleted='Y' forever and never appeared in Phone > Calls.
                            cur.execute(
                                f"update call_history set {set_clause}, `b_leg_uuid` = %s, `is_deleted` = 'N' where xml_cdr_uuid = %s",
                                [merged[c] for c in merge_cols] + [row["xml_cdr_uuid"], row["_correlation_uuid"]],
                            )'''

OLD_INTERNAL = '''                            cur.execute(
                                f"update call_history set {set_clause}, `b_leg_uuid` = %s where xml_cdr_uuid = %s",
                                [merged[c] for c in MERGE_COLS] + [row["xml_cdr_uuid"], row["_correlation_uuid"]],
                            )'''

NEW_INTERNAL = '''                            # A receiving/ring leg can also be the row that
                            # arrived first for an internal pair.  Once merged it is the
                            # canonical local call and must no longer remain hidden.
                            cur.execute(
                                f"update call_history set {set_clause}, `b_leg_uuid` = %s, `is_deleted` = 'N' where xml_cdr_uuid = %s",
                                [merged[c] for c in MERGE_COLS] + [row["xml_cdr_uuid"], row["_correlation_uuid"]],
                            )'''


def main():
    source = open(TARGET, encoding="utf-8").read()
    if MARKER in source:
        print("already applied:", TARGET)
        return 0

    problems = []
    for name, old in (("carrier/user merge", OLD), ("internal merge", OLD_INTERNAL)):
        count = source.count(old)
        if count != 1:
            problems.append(f"{name}: anchor found {count} times (need 1)")
    if problems:
        print("REFUSED, nothing written:", TARGET)
        for problem in problems:
            print("  -", problem)
        return 2

    output = source.replace(OLD, NEW, 1).replace(OLD_INTERNAL, NEW_INTERNAL, 1)
    if not APPLY:
        print("DRY RUN: would patch", TARGET, "(nothing written). Re-run with --apply.")
        return 0

    directory = os.path.dirname(os.path.abspath(TARGET))
    fd, temporary = tempfile.mkstemp(prefix=".unhide-merged-", suffix=".py", dir=directory)
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        handle.write(output)
    try:
        py_compile.compile(temporary, doraise=True)
    except py_compile.PyCompileError as exc:
        os.unlink(temporary)
        print("REFUSED, result does not compile:", exc)
        return 2

    backup = f"{TARGET}.bak-unhide-merged-{time.strftime('%Y%m%d-%H%M%S')}"
    shutil.copy2(TARGET, backup)
    shutil.copymode(TARGET, temporary)
    os.replace(temporary, TARGET)
    print("patched:", TARGET)
    print("backup: ", backup)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
