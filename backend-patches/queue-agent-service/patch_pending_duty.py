#!/usr/bin/env python3
"""Duty changes asked for during a call are applied when the call ends, and
every history row says why and by whom.

Agent workday, stage 2. campaign-api now writes the duty axis (Available /
On Break + break_reason / Logged Out) onto the agent rows and parks a change
asked for mid-call as `pending_duty`. This service is the one place that
hears a call end, so it applies the parked change there, and its history
rows gain `reason`, `source` ('system' for its own) and `ended_at` on the
previous open row, the same shape campaign-api writes.

Idempotent. Usage: patch_pending_duty.py /opt/queue-agent-service/queue_agent_service.py
"""
import sys

PATH = sys.argv[1] if len(sys.argv) > 1 else "/opt/queue-agent-service/queue_agent_service.py"
src = open(PATH).read()
if "pending_duty" in src:
    print("already applied")
    sys.exit(0)
if "def record_status_change(" not in src:
    raise SystemExit("apply patch_status_history.py first")


def replace_once(old, new, what):
    global src
    n = src.count(old)
    if n != 1:
        raise SystemExit("anchor for %s matched %d times, expected 1" % (what, n))
    src = src.replace(old, new)


# 1. History rows carry reason/source and close the previous open row.
replace_once(
    '''def record_status_change(name, queue_id, previous, status, state, when):
''',
    '''def record_status_change(name, queue_id, previous, status, state, when,
                         reason="", reason_id="", source="system", by_user_uuid="", user_uuid=""):
''',
    "record signature",
)
replace_once(
    '''        "at": datetime.datetime.fromtimestamp(when, datetime.timezone.utc),
        "at_epoch": int(when),
    }
    try:
        get_database()[STATUS_HISTORY].insert_one(row)
''',
    '''        "at": datetime.datetime.fromtimestamp(when, datetime.timezone.utc),
        "at_epoch": int(when),
        "reason": reason or "",
        "reason_id": reason_id or "",
        "source": source or "system",
        "by_user_uuid": by_user_uuid or "",
        "user_uuid": user_uuid or "",
        "ended_at": None,
    }
    try:
        history = get_database()[STATUS_HISTORY]
        # Close the person's previous open row so a day reads as durations.
        latest = history.find_one({"agent": name, "ended_at": None}, sort=[("at", -1)], projection={"_id": 1})
        if latest:
            history.update_one({"_id": latest["_id"]}, {"$set": {"ended_at": row["at"]}})
        history.insert_one(row)
''',
    "record body",
)

# 2. update_agent passes the history details through.
replace_once(
    '''def update_agent(name, queue_id, assignments, increments=None):
''',
    '''def update_agent(name, queue_id, assignments, increments=None, history=None):
''',
    "update_agent signature",
)
replace_once(
    '''    if recorded and status and (previous or {}).get("status") != status:
        record_status_change(name, queue_id, previous, status,
                             (assignments or {}).get("state"),
                             (assignments or {}).get("last_status_change") or time.time())
''',
    '''    if recorded and status and (previous or {}).get("status") != status:
        meta = history or {}
        record_status_change(name, queue_id, previous, status,
                             (assignments or {}).get("state"),
                             (assignments or {}).get("last_status_change") or time.time(),
                             reason=meta.get("reason", ""), reason_id=meta.get("reason_id", ""),
                             source=meta.get("source", "system"), by_user_uuid=meta.get("by_user_uuid", ""),
                             user_uuid=meta.get("user_uuid", ""))
''',
    "update_agent record",
)

# 3. A parked duty change is applied when the call ends.
replace_once(
    '''        recorded = update_agent(name, queue_id, assignments, increments)
        # The answer just changed for this queue, so the short-lived copy is dropped
''',
    '''        history = None
        if action in ("call-end", "call-complete", "handled"):
            # A duty change asked for during the call (campaign-api parked it as
            # pending_duty) takes effect now that the call is over.
            try:
                parked = find_one_doc(AGENTS, {"name": name}, {"pending_duty": 1, "user_detail": 1})
            except Exception as e:
                parked = None
                log("warn", "pending duty not read", agent=name, error=str(e))
            pending = (parked or {}).get("pending_duty")
            if isinstance(pending, dict) and pending.get("status"):
                assignments["status"] = str(pending.get("status"))
                assignments["state"] = str(pending.get("state") or "")
                assignments["break_reason"] = ({"id": pending.get("reason_id") or "", "name": pending.get("reason") or ""}
                                               if str(pending.get("status")).lower() == "on break" else None)
                assignments["pending_duty"] = None
                detail = _as_json((parked or {}).get("user_detail")) or {}
                history = {"reason": pending.get("reason") or "", "reason_id": pending.get("reason_id") or "",
                           "source": pending.get("source") or "system", "by_user_uuid": pending.get("by_user_uuid") or "",
                           "user_uuid": str(detail.get("user_uuid") or "")}
                log("info", "pending duty applied", agent=name, status=assignments["status"])
        # history is passed only when there is one, so the older four-argument
        # shape (and anything that stubs it) keeps working.
        recorded = update_agent(name, queue_id, assignments, increments, **({"history": history} if history else {}))
        # The answer just changed for this queue, so the short-lived copy is dropped
''',
    "apply pending on call end",
)

open(PATH, "w").write(src)
print("applied")
