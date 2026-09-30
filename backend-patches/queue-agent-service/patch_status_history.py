#!/usr/bin/env python3
"""Record how long each agent spends in each status.

The agents record only ever holds the CURRENT status and the moment it last
changed. Nothing anywhere kept the previous ones, so no report could say how
long anybody had been available, on a break, or on a call - and occupancy, the
share of duty time actually spent talking, is not computable from a single
snapshot. That is why the figure the screens labelled "Occupancy" was really
"how many of the people online are on a call this second".

This adds one append-only row per genuine status change: who, which queue,
from what to what, and when. A day of ordinary work is a handful of rows per
person. Rows expire after 90 days on a TTL index, so the collection cannot
grow without bound and nothing has to prune it.

Nothing about routing changes. The write sits in the same bookkeeping path as
every other counter, where a failure is logged and swallowed rather than
allowed to disturb a call.

Idempotent; every edit asserts its anchor first.
"""
import datetime
import os
import shutil
import sys

TARGET = "/opt/queue-agent-service/queue_agent_service.py"

HISTORY = '''
STATUS_HISTORY = "agent_status_history"
STATUS_HISTORY_DAYS = 90
_history_index_ready = False


def _ensure_history_index():
    """A TTL index, created once, so old rows drop out on their own."""
    global _history_index_ready
    if _history_index_ready:
        return
    try:
        get_database()[STATUS_HISTORY].create_index(
            "at", expireAfterSeconds=STATUS_HISTORY_DAYS * 24 * 60 * 60)
        _history_index_ready = True
    except Exception as e:
        # Worth one line, but never worth failing a status change over.
        log("warn", "status history index not created", error=str(e))


def record_status_change(name, queue_id, previous, status, state, when):
    """Append one row saying who moved to which status, and from when.

    Read forward, consecutive rows for the same person give the length of every
    status they were in - which is the only way to answer how long somebody was
    on duty, and so the only way to work out occupancy.
    """
    _ensure_history_index()
    extension, _, domain = str(name or "").partition("@")
    row = {
        "agent": name,
        "extension": extension,
        "domain": domain,
        "queue_uuid": str(queue_id or ""),
        "status": status,
        "previous_status": (previous or {}).get("status") or "",
        "state": state or (previous or {}).get("state") or "",
        "at": datetime.datetime.fromtimestamp(when, datetime.timezone.utc),
        "at_epoch": int(when),
    }
    try:
        get_database()[STATUS_HISTORY].insert_one(row)
    except Exception as e:
        log("error", "status history not recorded", agent=name, error=str(e))

'''

EDITS = [
    # the recorder, above the bookkeeping function that will call it
    ("def update_agent(name, queue_id, assignments, increments=None):",
     HISTORY.lstrip("\n") + "\ndef update_agent(name, queue_id, assignments, increments=None):"),

    # read the old status first, and log the move once the write lands
    ('''    try:
        return update_doc(AGENTS, query, changes)
    except Exception as e:
        log("error", "agent update failed", agent=name, error=str(e))
        return False''',
     '''    # Only a status change needs the old value, and only a status change is
    # worth a history row - call-start and call-end carry no status, so the
    # busiest paths do not pay for this read at all.
    status = (assignments or {}).get("status")
    previous = None
    if status:
        try:
            previous = find_one_doc(AGENTS, query,
                                    {"status": 1, "state": 1, "last_status_change": 1})
        except Exception as e:
            log("warn", "previous status not read", agent=name, error=str(e))

    try:
        recorded = update_doc(AGENTS, query, changes)
    except Exception as e:
        log("error", "agent update failed", agent=name, error=str(e))
        return False

    if recorded and status and (previous or {}).get("status") != status:
        record_status_change(name, queue_id, previous, status,
                             (assignments or {}).get("state"),
                             (assignments or {}).get("last_status_change") or time.time())
    return recorded'''),
]


def main():
    apply_ = "--apply" in sys.argv
    src = open(TARGET, encoding="utf-8").read()

    if "def record_status_change(" in src:
        print("already patched - nothing to do")
        return 0

    out = src
    for i, (anchor, replacement) in enumerate(EDITS, 1):
        n = out.count(anchor)
        if n != 1:
            print("FAILED edit %d: anchor found %d times, expected exactly 1" % (i, n))
            print("  anchor: %r" % anchor[:80])
            return 1
        out = out.replace(anchor, replacement, 1)
        print("  edit %d ok" % i)

    compile(out, TARGET, "exec")
    print("compiles cleanly")

    if not apply_:
        print("DRY RUN - pass --apply to write")
        return 0

    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    os.makedirs("/root/unified_copy_backup", exist_ok=True)
    backup = "/root/unified_copy_backup/queue_agent_service.py.%s.bak" % stamp
    shutil.copy2(TARGET, backup)
    open(TARGET, "w", encoding="utf-8").write(out)
    print("backup : %s" % backup)
    print("written: %s" % TARGET)
    return 0


if __name__ == "__main__":
    sys.exit(main())
