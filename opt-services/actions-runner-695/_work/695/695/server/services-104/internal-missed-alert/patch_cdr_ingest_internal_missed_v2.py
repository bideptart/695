#!/usr/bin/env python3
"""Missed-call alerts for colleague calls, round 2: the shape such a call really has.

    python3 patch_cdr_ingest_internal_missed_v2.py /path/to/cdr-ingest.py

Applies on top of MCM_MISSED_ALERT_LOCAL_V1 (patch_cdr_ingest_internal_missed.py).

WHY
---
V1 alerted on the merged "Local" row of an extension-to-extension call. Read
off the call records on 695 (13-19 Oct 2026), an UNANSWERED colleague call is
never merged: the only visible row is the caller's own leg -

    direction Outbound, context internal, caller 1000, destination 6336,
    no answer_stamp, hangup_cause ORIGINATOR_CANCEL / NO_ANSWER / ...

- and the legs that rang the other person's browser are hidden child legs.
"merged internal" was 0 in every one of 4,266 loader runs since V1 went in.
So V1's rule never saw a missed colleague call.

WHAT CHANGES
------------
colleague_missed_leg(r): that caller leg, unanswered, for a reason a person
would call "missed" (cancelled, no answer, busy, declined, offline, timed out).
Technical failures (INCOMPATIBLE_DESTINATION, NUMBER_CHANGED, LOSE_RACE, ...),
voicemail, hidden legs, queue/menu/group legs and calls to yourself are not.
It counts as the missed call of the person on destination_number, through the
same alert body V1 builds for a Local row (from = the caller's extension, name
looked up). default-api still drops a repeat by call uuid.
"""
import sys

MARK = "MCM_MISSED_ALERT_LOCAL_V2"
NEEDS = "MCM_MISSED_ALERT_LOCAL_V1"


def replace_once(text, old, new, what):
    count = text.count(old)
    if count != 1:
        raise SystemExit(f"anchor for {what} found {count} times, expected 1 - nothing written")
    return text.replace(old, new)


def patch(text):
    if MARK in text:
        return text, False
    if NEEDS not in text:
        raise SystemExit(f"{NEEDS} is not in this file - apply patch_cdr_ingest_internal_missed.py first")

    text = replace_once(
        text,
        '''def person_extension(r):''',
        '''# MCM_MISSED_ALERT_LOCAL_V2: why a colleague's call can go unanswered.
COLLEAGUE_MISSED_CAUSES = {
    "ORIGINATOR_CANCEL", "NO_ANSWER", "NO_USER_RESPONSE", "USER_BUSY", "CALL_REJECTED",
    "USER_NOT_REGISTERED", "SUBSCRIBER_ABSENT", "ALLOTTED_TIMEOUT", "RECOVERY_ON_TIMER_EXPIRE",
    "NORMAL_CLEARING",
}


def colleague_missed_leg(r):
    """MCM_MISSED_ALERT_LOCAL_V2: the caller's own leg of an extension-to-extension
    call that nobody answered - the only visible row such a call leaves."""
    if not r:
        return False
    if str(r.get("direction") or "") != "Outbound" or str(r.get("context") or "") != "internal":
        return False
    caller = str(r.get("caller_id_number") or "").replace("_web", "").strip()
    callee = str(r.get("destination_number") or "").strip()
    if not re.match(r"^\\d{2,7}$", caller) or not re.match(r"^\\d{2,7}$", callee) or caller == callee:
        return False
    if r.get("answer_stamp") or str(r.get("forward_type") or "").strip():
        return False
    try:
        if int(r.get("billsec") or 0) > 0 or int(r.get("is_voicemail") or 0) == 1:
            return False
    except (TypeError, ValueError):
        return False
    if str(r.get("is_deleted") or "N").upper() == "Y" or not str(r.get("accountcode") or "").strip():
        return False
    return str(r.get("hangup_cause") or "").upper() in COLLEAGUE_MISSED_CAUSES


def person_extension(r):''',
        "colleague_missed_leg",
    )

    text = replace_once(
        text,
        '''    local = str(r.get("direction") or "") == "Local"''',
        '''    local = str(r.get("direction") or "") == "Local" or colleague_missed_leg(r)''',
        "person_extension local",
    )

    text = replace_once(
        text,
        '''    if not r:
        return False
    direction = str(r.get("direction") or "")
    if direction not in ("Inbound", "Local"):
        return False''',
        '''    if not r:
        return False
    if colleague_missed_leg(r):
        return True
    direction = str(r.get("direction") or "")
    if direction not in ("Inbound", "Local"):
        return False''',
        "is_person_missed_call",
    )

    text = replace_once(
        text,
        '''    if str(after.get("direction") or "") == "Local":
        # MCM_MISSED_ALERT_LOCAL_V1''',
        '''    if str(after.get("direction") or "") == "Local" or colleague_missed_leg(after):
        # MCM_MISSED_ALERT_LOCAL_V1''',
        "missed_alert_decision",
    )
    return text, True


def main():
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    path = sys.argv[1]
    with open(path, encoding="utf-8") as fh:
        text = fh.read()
    new, changed = patch(text)
    if not changed:
        print(f"{path}: already patched ({MARK})")
        return
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(new)
    print(f"{path}: patched ({MARK})")


if __name__ == "__main__":
    main()
