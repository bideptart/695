#!/usr/bin/env python3
"""Stop the call list showing ring legs as calls ("zukrcbhrzx", "1lazxrznin").

Found 16 Sep 2026 from a screenshot of Phone > Calls: rows whose "number" is a
browser's WebRTC contact token. None is a call anybody placed. Two shapes, both
still being written today:

1. The receiving leg of an ANSWERED extension-to-extension call.
   6670 rings 1000: the caller's leg is written as "6670 -> 1000" (right), and
   the leg the switch opened towards 1000's browser is written as a second
   call, "1000 -> 1lazxrznin". is_child_leg() leaves internal legs to
   split_internal_legs(), but that never fires: parse() relabels the caller's
   leg Outbound (the "an extension-to-extension call is outbound for the person
   who dialled" rule), so the pair is Outbound/Outbound and the Inbound/Outbound
   test fails. No internal call has been folded into a Local row since at least
   12 Sep; 65 answered receiving legs are on screen across 7 companies.
   1000 does not lose the call by hiding it: the call list shows a person rows
   where destination_number is their extension, which the caller's row is.

2. Campaign ring attempts that never answered.
   A campaign call rings every tab the agent has open; the tabs that lose
   (LOSE_RACE, NUMBER_CHANGED, NO_ANSWER, ...) are each written as an outbound
   call to their own token. is_child_leg() hides the same unanswered fragment
   for public/xfer/internal legs, never for context "campaign".
   86 such rows since 12 Sep, 5 companies. None was ever answered or merged.

What changes
------------
* is_child_leg(): an unanswered campaign fragment is hidden too.
* internal_receiving_leg() (new): given two internal user legs, returns the one
  the switch opened towards the callee (destination is a session token and it
  points back at the other leg as its parent), or None.
* main(): when that pair is found, the receiving leg is stored hidden -
  whichever order the two files arrive in (the partner row is updated to
  is_deleted='Y' if it was inserted first).
Hidden = is_deleted 'Y': stored, reversible, filtered by every list query.

Rows already written are handled by backfill_hide_ring_legs.py.

Dry run by default; --apply writes (dated backup, compiled before the swap).
cdr-ingest.timer re-reads the file every run: no restart.
Usage: patch_hide_ring_legs.py [--apply] [/opt/cdr-ingest.py]
"""
import os
import py_compile
import shutil
import sys
import tempfile
import time

TARGET = next((a for a in sys.argv[1:] if not a.startswith("--")), "/opt/cdr-ingest.py")
APPLY = "--apply" in sys.argv
MARK = "def internal_receiving_leg(x, y):"

EDITS = [
    # 1. Unanswered campaign fragments are hidden like the others.
    ("is_child_leg: campaign",
     '''    # Left visible it showed up as "5541 -> atod1uh9", a session token.
    return leg["context"] == "internal" and not leg.get("answer_stamp")
''',
     '''    # Left visible it showed up as "5541 -> atod1uh9", a session token.
    # A campaign call rings every tab the agent has open; the tabs that lose
    # (LOSE_RACE, NUMBER_CHANGED, NO_ANSWER) are the same fragment (16 Sep 2026).
    return leg["context"] in ("internal", "campaign") and not leg.get("answer_stamp")
'''),
    # 2. The pair rule, next to split_internal_legs.
    ("internal_receiving_leg",
     '''def merge_internal_fields(a, b):
''',
     '''def internal_receiving_leg(x, y):
    """Of two legs of one extension-to-extension call, the leg the switch opened
    towards the callee's browser - or None when x and y are not such a pair.

    split_internal_legs() cannot pair them: parse() relabels the caller's leg
    Outbound, so both legs read Outbound. Its receiving leg then landed as a
    call of its own, "1000 -> 1lazxrznin" (16 Sep 2026). The caller's leg is
    the call and already names the callee as destination_number, which is how
    the callee's own list finds it, so the receiving leg is hidden, never lost.
    """
    if leg_role(x) != "user" or leg_role(y) != "user":
        return None
    if x["context"] != "internal" or y["context"] != "internal":
        return None
    for recv, caller in ((x, y), (y, x)):
        if (is_session_token(recv["destination_number"])
                and recv.get("_parent_uuid") == caller["xml_cdr_uuid"]
                and recv["xml_cdr_uuid"] != caller["xml_cdr_uuid"]
                and EXTENSION_RE.match(caller["destination_number"] or "")):
            return recv
    return None


def merge_internal_fields(a, b):
'''),
    # 3a. Track the decision for this file.
    ("main: flag",
     '''                partner_row = None
                partner_raw = None
''',
     '''                partner_row = None
                partner_raw = None
                hide_receiving = False
'''),
    # 3b. Apply it once the plain merges have declined the pair.
    ("main: pair",
     '''                    # ambiguous role pairing (both carrier, or a user pair that is
''',
     '''                    receiving = internal_receiving_leg(row, partner_raw)
                    if receiving is row:
                        hide_receiving = True
                    elif receiving is partner_raw:
                        if str(partner_row.get("is_deleted") or "N").upper() != "Y":
                            if apply_:
                                cur.execute("update call_history set is_deleted = 'Y' where xml_cdr_uuid = %s",
                                            (partner_row["xml_cdr_uuid"],))
                            stats["child_legs"] += 1

                    # ambiguous role pairing (both carrier, or a user pair that is
'''),
    # 3c. Use it.
    ("main: child",
     '''                child = is_child_leg(row)
                if child:
''',
     '''                child = is_child_leg(row) or hide_receiving
                if child:
'''),
]


def main():
    src = open(TARGET, encoding="utf-8").read()
    if MARK in src:
        if all(new in src for _, _, new in EDITS):
            print("already applied:", TARGET)
            return 0
        print("REFUSED: marker present but edits incomplete - file is half-patched:", TARGET)
        return 2

    problems = ["%s: anchor found %d times (need 1)" % (name, src.count(old))
                for name, old, _ in EDITS if src.count(old) != 1]
    for name in ("def is_session_token(", "EXTENSION_RE = ", "def leg_role(", "stats[\"child_legs\"]"):
        if name not in src:
            problems.append("helper missing: " + name)
    if problems:
        print("REFUSED, nothing written:", TARGET)
        for p in problems:
            print("  -", p)
        return 2

    out = src
    for name, old, new in EDITS:
        out = out.replace(old, new, 1)
        print("edit:", name)

    if not APPLY:
        print("DRY RUN: would patch", TARGET, "(nothing written). Re-run with --apply.")
        return 0

    fd, tmp = tempfile.mkstemp(prefix=".hide-ring-", suffix=".py", dir=os.path.dirname(os.path.abspath(TARGET)))
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write(out)
    try:
        py_compile.compile(tmp, doraise=True)
    except py_compile.PyCompileError as e:
        os.unlink(tmp)
        print("REFUSED, result does not compile:", e)
        return 2
    backup = "%s.bak-hide-ring-%s" % (TARGET, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(TARGET, backup)
    shutil.copymode(TARGET, tmp)
    os.replace(tmp, TARGET)
    print("patched:", TARGET)
    print("backup: ", backup)
    return 0


if __name__ == "__main__":
    sys.exit(main())
