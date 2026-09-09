#!/usr/bin/env python3
"""Keep how a queue call was routed, on the call's own row.

Step 6 of queue routing (reporting). callcenter-queue.lua stamps cc_route_*
on the caller's channel from every answer the agent picker gives (round,
rounds, skills asked, what the caller chose, the star bar, whether the
requirement was dropped by widening or ignored because nobody held it, how
many people were held back for another caller, the queue's priority, the
number of polls, and the last reason in words). mod_xml_cdr writes them into
the CDR file; this reads them into `call_flow` - a text column every tenant's
call_history already has and nothing wrote - as one JSON object:

  {"round":2,"rounds":3,"skills":["Accounting"],"caller":["Spanish"],"bar":3,
   "dropped":false,"waived":false,"held":1,"polls":7,"priority":8,"reason":"..."}

An ordinary call, or a queue call from before the stamp existed, keeps
call_flow NULL. `call_flow` is added to COLS and MERGE_COLS and defaulted on
every row dict, so the solo insert can never KeyError on it (the 8 Sep trap).

Dry run by default; --apply writes with a dated backup.
Usage: patch_routing_record.py [--apply] [/opt/cdr-ingest.py]
"""
import datetime
import os
import shutil
import sys

TARGET = next((a for a in sys.argv[1:] if not a.startswith("--")), "/opt/cdr-ingest.py")

EDITS = [
    # 1. The reader, next to queue_fields.
    ('def parse(path):\n',
     '''def routing_fields(g):
    """How the queue routed this call, as one JSON object for `call_flow`.
    Only a queue call that carries the picker's stamps gets one; everything
    else keeps NULL, so no row outside a queue changes."""
    if str(g("cc_queue_call") or "").lower() != "true":
        return {}
    polls = g("cc_route_polls")
    if not polls:
        return {}

    def as_int(v):
        try:
            return int(str(v).strip())
        except Exception:
            return None

    def as_list(v):
        return [p for p in str(v or "").split("|") if p]

    record = {
        "round": as_int(g("cc_route_round")),
        "rounds": as_int(g("cc_route_rounds")),
        "skills": as_list(g("cc_route_skills")),
        "caller": as_list(g("cc_route_caller_skill")),
        "bar": as_int(g("cc_route_bar")),
        "dropped": str(g("cc_route_dropped") or "").lower() == "true",
        "waived": str(g("cc_route_waived") or "").lower() == "true",
        "held": as_int(g("cc_route_held")) or 0,
        "polls": as_int(polls) or 0,
        "priority": as_int(g("cc_route_priority")),
        "reason": cut(g("cc_route_reason"), 200),
    }
    return {"call_flow": json.dumps(record, separators=(",", ":"))}


def parse(path):
'''),
    # 2. Every row has the column, blank unless the queue stamped it.
    ('''        "forward_type": None,
        "forward_value": None,
        "forward_name": None,
        "waitsec": None,
        # Last, so a queue call's own verdict on missed/agent wins over
        # the general rules above.
        **queue_fields(g),
    }
''',
     '''        "forward_type": None,
        "forward_value": None,
        "forward_name": None,
        "waitsec": None,
        "call_flow": None,
        # Last, so a queue call's own verdict on missed/agent wins over
        # the general rules above.
        **queue_fields(g),
        **routing_fields(g),
    }
'''),
    # 3. Written on insert, and carried through a merge.
    ('''        "forward_type", "forward_value", "forward_name", "waitsec"]

# Fields a merge is allowed to overwrite on the already-inserted row.
MERGE_COLS = ["direction", "caller_id_number", "destination_number",
              "display_caller_number", "extension", "contact_name",
              "start_stamp", "answer_stamp", "end_stamp", "duration",
              "billsec", "hangup_cause", "status", "is_missed",
              "forward_type", "forward_value", "forward_name", "waitsec"]
''',
     '''        "forward_type", "forward_value", "forward_name", "waitsec", "call_flow"]

# Fields a merge is allowed to overwrite on the already-inserted row.
MERGE_COLS = ["direction", "caller_id_number", "destination_number",
              "display_caller_number", "extension", "contact_name",
              "start_stamp", "answer_stamp", "end_stamp", "duration",
              "billsec", "hangup_cause", "status", "is_missed",
              "forward_type", "forward_value", "forward_name", "waitsec", "call_flow"]
'''),
    ('''        "forward_type": queued.get("forward_type"),
        "forward_value": queued.get("forward_value"),
        "forward_name": queued.get("forward_name"),
        "waitsec": queued.get("waitsec"),
    }


EXTENSION_RE''',
     '''        "forward_type": queued.get("forward_type"),
        "forward_value": queued.get("forward_value"),
        "forward_name": queued.get("forward_name"),
        "waitsec": queued.get("waitsec"),
        "call_flow": queued.get("call_flow"),
    }


EXTENSION_RE'''),
]


def main():
    apply_ = "--apply" in sys.argv
    src = open(TARGET, encoding="utf-8").read()
    if "def routing_fields(" in src:
        print("already patched - nothing to do")
        return 0
    if "import json" not in src:
        print("FAILED: cdr-ingest.py does not import json; add it first")
        return 1
    out = src
    for i, (anchor, replacement) in enumerate(EDITS, 1):
        n = out.count(anchor)
        if n != 1:
            print("FAILED edit %d: anchor found %d times, expected exactly 1" % (i, n))
            print("  anchor: %r" % anchor[:90])
            return 1
        out = out.replace(anchor, replacement, 1)
        print("  edit %d ok" % i)
    # The internal merge returns its own dict; carry call_flow there too.
    marker = '        "waitsec": queued.get("waitsec"),\n    }\n'
    n = out.count(marker)
    if n != 1:
        print("FAILED edit 5 (internal merge): anchor found %d times, expected exactly 1" % n)
        return 1
    out = out.replace(marker, '        "waitsec": queued.get("waitsec"),\n        "call_flow": queued.get("call_flow"),\n    }\n', 1)
    print("  edit 5 ok")
    compile(out, TARGET, "exec")
    print("compiles cleanly")
    if not apply_:
        print("DRY RUN - pass --apply to write")
        return 0
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    backup = "/root/unified_copy_backup/cdr-ingest.py.%s.bak" % stamp
    os.makedirs("/root/unified_copy_backup", exist_ok=True)
    shutil.copy2(TARGET, backup)
    open(TARGET, "w", encoding="utf-8").write(out)
    print("backup : %s" % backup)
    print("written: %s" % TARGET)
    return 0


if __name__ == "__main__":
    sys.exit(main())
