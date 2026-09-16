#!/usr/bin/env python3
"""Record menu key presses in the call log again.

FreeSWITCH writes <digits_dialed> on every CDR ("none" when nothing was
pressed). The previous writer stored it - 7,080 of 8,545 rows before 9 Sep
2026 carry a value - and /opt/cdr-ingest.py, which replaced it, never reads
the field. So 0 of 1,988 calls since then have it and menu reporting is blind.

Four edits, all additive:
  1. COLS           - so the insert writes the column
  2. row dict       - read it off the leg, stored verbatim to match the old rows
  3. MERGE_COLS     - so a merged pair keeps it
  4. merge_fields   - prefer the leg that actually has digits over "none"

Edits 3 and 4 go together: every MERGE_COLS key MUST exist on the merged row
or the update raises KeyError and the timer fails every 10 seconds.

Usage:  patch_digits_dialed.py [--check] [--file PATH]
  --check  report what would change and exit; touches nothing.
"""
import argparse
import datetime
import py_compile
import shutil
import sys
import tempfile

TARGET = "/opt/cdr-ingest.py"
MARKER = "digits_dialed"

EDITS = [
    (
        "COLS",
        '        "forward_type", "forward_value", "forward_name", "waitsec", "call_flow",\n'
        '        "mos", "quality_percentage", "jitter_ms", "packet_loss_pct", "rtp_packets"]',

        '        "forward_type", "forward_value", "forward_name", "waitsec", "call_flow",\n'
        '        "mos", "quality_percentage", "jitter_ms", "packet_loss_pct", "rtp_packets",\n'
        '        "digits_dialed"]',
    ),
    (
        "row dict",
        '        "hangup_cause": cut(hangup, 30),',

        '        "hangup_cause": cut(hangup, 30),\n'
        '        # Which keys the caller pressed in a menu. FreeSWITCH writes this on\n'
        '        # every leg, using the word "none" when nothing was pressed; stored\n'
        '        # verbatim because that is the convention the 8,545 rows before\n'
        '        # 9 Sep 2026 already use. Dropping it blinded menu reporting.\n'
        '        "digits_dialed": cut(g("digits_dialed"), 10),',
    ),
    (
        "MERGE_COLS",
        '              "forward_type", "forward_value", "forward_name", "waitsec", "call_flow",\n'
        '              "mos", "quality_percentage", "jitter_ms", "packet_loss_pct", "rtp_packets"]',

        '              "forward_type", "forward_value", "forward_name", "waitsec", "call_flow",\n'
        '              "mos", "quality_percentage", "jitter_ms", "packet_loss_pct", "rtp_packets",\n'
        '              "digits_dialed"]',
    ),
    (
        "merge_fields",
        '        "hangup_cause": cut(hangup_cause, 30),\n'
        '        "status": cut(status, 30),',

        '        "hangup_cause": cut(hangup_cause, 30),\n'
        '        # Menu key presses land on whichever leg was in the menu - the\n'
        '        # carrier leg for a call from outside. "none" is the switch\'s word\n'
        '        # for "nothing pressed", so a real entry on either leg beats it.\n'
        '        # This key must exist: it is in MERGE_COLS and the update reads\n'
        '        # every MERGE_COLS key by name.\n'
        '        "digits_dialed": (next((d for d in (carrier.get("digits_dialed"),\n'
        '                                            user.get("digits_dialed"))\n'
        '                                if d and d.lower() != "none"), None)\n'
        '                          or carrier.get("digits_dialed")\n'
        '                          or user.get("digits_dialed")),\n'
        '        "status": cut(status, 30),',
    ),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--file", default=TARGET)
    args = ap.parse_args()

    src = open(args.file, encoding="utf-8").read()

    if MARKER in src:
        print("already applied: %r is already in %s - nothing to do." % (MARKER, args.file))
        return 0

    # Every anchor must match exactly once, or the file is not the one this
    # patch was written against and we stop before touching anything.
    for name, anchor, _ in EDITS:
        n = src.count(anchor)
        if n != 1:
            print("ABORT: anchor %r matched %d times, expected exactly 1." % (name, n))
            return 1
    print("all %d anchors matched exactly once" % len(EDITS))

    out = src
    for name, anchor, replacement in EDITS:
        out = out.replace(anchor, replacement, 1)
        print("  applied: %s" % name)

    # Assert the result rather than trusting the replacement.
    if out.count('"digits_dialed"') < 3 or out.count('g("digits_dialed")') != 1:
        print("ABORT: result does not look right, refusing to write.")
        return 1

    with tempfile.NamedTemporaryFile("w", suffix=".py", delete=False, encoding="utf-8") as fh:
        fh.write(out)
        tmp = fh.name
    try:
        py_compile.compile(tmp, doraise=True)
    except py_compile.PyCompileError as exc:
        print("ABORT: patched file does not compile:\n%s" % exc)
        return 1
    print("patched file compiles")

    if args.check:
        print("--check: nothing written. %s is unchanged." % args.file)
        return 0

    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-digits-%s" % (args.file, stamp)
    shutil.copy2(args.file, backup)
    shutil.copy2(tmp, args.file)
    print("backup: %s" % backup)
    print("written: %s" % args.file)
    print("The timer starts a fresh python every 10 s, so no restart is needed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
