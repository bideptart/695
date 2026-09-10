#!/usr/bin/env python3
"""queue-agent-service: a duty change parked during a call is applied to EVERY
queue row of the person when the call ends, not only the queue the call was on.

Found 10 Sep 2026 (Stage A e2e, test A6): campaign-api parks the change as
pending_duty on all of the person's rows; the picker's call-end applied it
through update_agent(name, queue_id, ...), whose query names one queue. So the
row of the queue the call ended on went On Break while the person's other
rows stayed Available with pending_duty still set - the other queues kept
ringing somebody on lunch, and the duty list showed "next: Lunch" for ever.
The other rows now get the same status/state/break_reason and their marker
cleared; the one history row per person written by update_agent stays as is.

Idempotent. Usage: patch_pending_duty_all_rows.py [/opt/queue-agent-service/queue_agent_service.py]
"""
import io, shutil, subprocess, sys, time

TARGET = sys.argv[1] if len(sys.argv) > 1 else "/opt/queue-agent-service/queue_agent_service.py"

ANCHOR = '''        recorded = update_agent(name, queue_id, assignments, increments, **({"history": history} if history else {}))
'''
ADDITION = '''        if history is not None:
            # The parked change is the person's, not this queue's: their other
            # queue rows carry the same pending_duty and flip with it, or the
            # other queues keep ringing somebody on lunch and the duty list
            # says "next: Lunch" for ever. One history row (above) is enough.
            spread = {k: assignments[k] for k in ("status", "state", "break_reason", "pending_duty", "last_status_change")
                      if k in assignments}
            try:
                get_database()[AGENTS].update_many({"name": name, "pending_duty": {"$ne": None}}, {"$set": spread})
            except Exception as e:
                log("warn", "pending duty not applied to the other queues", agent=name, error=str(e))
'''
MARK = "pending duty not applied to the other queues"


def main():
    src = io.open(TARGET, encoding="utf8").read()
    if MARK in src:
        print("already applied"); return 0
    if src.count(ANCHOR) != 1:
        raise SystemExit("anchor matched %d times, expected 1" % src.count(ANCHOR))
    backup = TARGET + ".bak-pending-all-" + time.strftime("%Y%m%d-%H%M%S")
    shutil.copy2(TARGET, backup)
    io.open(TARGET, "w", encoding="utf8").write(src.replace(ANCHOR, ANCHOR + ADDITION, 1))
    subprocess.run([sys.executable, "-m", "py_compile", TARGET], check=True)
    print("applied; backup:", backup); return 0


if __name__ == "__main__":
    sys.exit(main())
