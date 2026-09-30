#!/usr/bin/env python3
"""Missed-call alerts: the CDR ingester tells default-api when a person missed
a call (15 Sep 2026).

WHY HERE

  Nothing on the platform has ever said "this person just missed a call".
  default-api has had a missed-call notifier since day one
  (SmsController.missedCallNotification, /api/v1/webhook/missed-call) and zero
  requests have ever reached it. The one process that KNOWS a call was missed
  is this ingester: it reads every CDR leg, decides is_missed, and writes the
  call_history row. So the trigger lives here, right after the row is written.

WHAT IS A MISSED CALL TO A PERSON

  A row that says ALL of:
    direction      Inbound        (you cannot miss a call you placed)
    is_missed      1              (the ingester's own verdict: no answer_stamp,
                                   not BLOCKED / SPAM)
    is_deleted     not 'Y'        (a ring-group child leg is hidden; the parent
                                   carries the verdict, so a call answered on
                                   another device never alerts)
    forward_type   EXTENSION      (the router's X-ForwardType for a person or
                                   a person's device; queue, department, menu,
                                   campaign and voicemail legs are NOT this)
    forward_value  the extension  (X-ForwardValue)
    is_voicemail   0              (a message left is the voicemail alert's job)

ONE ALERT PER CALL

  A call arrives as two legs and may be written twice: a solo insert first,
  then a merge when the partner leg lands. The alert fires on the TRANSITION
  into "missed call to a person": the solo insert when the inserted row
  already says so, or the merge when the stored row did NOT say so and the
  merged one does. A stored row that already said so is never re-alerted.
  default-api adds its own six-hour guard on the call uuid.

WHAT IS POSTED

  POST http://127.0.0.1:3000/api/internal/missed-call  (Bearer PRIVATE_CALL_SECRET
  from the same .env this ingester already reads for its database password)
    { company_uuid, call_uuid, extension, from, from_name, did, time, hangup_cause }
  Four-second timeout, never raises: a failed alert is one printed line, the
  row is already durably written and the file already moved.

REQUIRES default-api's patch_notifications_person_toggles.py to be applied
first (it mounts the route). Until then every alert is answered 404 and
printed as such - harmless, but pointless.

    python3 patch_missed_call_alert.py            # dry run
    python3 patch_missed_call_alert.py --apply    # backup + write
    FILE=/tmp/copy/cdr-ingest.py python3 patch_missed_call_alert.py --apply

Then nothing to restart: cdr-ingest.timer runs the script fresh every 10 s.
VERIFY: journalctl -u cdr-ingest.service -n 200 | grep "missed-call alert"

TO REVERSE: restore the .bak-missed-alert-* file this script writes.
"""
import hashlib, os, shutil, sys, time

FILE = os.environ.get("FILE", "/opt/cdr-ingest.py")
MARK = "MCM_MISSED_ALERT_V1"

IMPORT_OLD = "import urllib.parse\n"
IMPORT_NEW = "import urllib.parse\nimport urllib.request\n"

# The decision and the poster, inserted before the carrier-host table.
# backend-patches/tests/missed_call_decision_test.py execs DECISION_SRC.
DECISION_SRC = '''
# MCM_MISSED_ALERT_V1 - tell default-api when a PERSON missed a call.
MISSED_ALERT_URL = "http://127.0.0.1:3000/api/internal/missed-call"
MISSED_ALERT_TIMEOUT = 4.0


def is_person_missed_call(r):
    """True when this call_history row is an inbound call to one person's
    extension that nobody answered. Queue / department / menu / campaign /
    voicemail legs, blocked callers, hidden ring-group child legs and the
    caller's own outbound calls all answer False."""
    if not r:
        return False
    if str(r.get("direction") or "") != "Inbound":
        return False
    try:
        if int(r.get("is_missed") or 0) != 1:
            return False
        if int(r.get("is_voicemail") or 0) == 1:
            return False
    except (TypeError, ValueError):
        return False
    if str(r.get("is_deleted") or "N").upper() == "Y":
        return False
    if str(r.get("forward_type") or "").upper() != "EXTENSION":
        return False
    if not re.match(r"^\\d{2,7}$", str(r.get("forward_value") or "").strip()):
        return False
    if str(r.get("status") or "").upper() in ("BLOCKED", "SPAM"):
        return False
    return True


def missed_alert_decision(before, after):
    """The alert body for the row `after`, or None. `before` is what the row
    said in the database before this write (None on a fresh insert): a call
    that already counted as a person's missed call is not alerted twice."""
    if not is_person_missed_call(after):
        return None
    if is_person_missed_call(before):
        return None
    return {
        "company_uuid": str(after.get("accountcode") or ""),
        "call_uuid": str(after.get("xml_cdr_uuid") or ""),
        "extension": str(after.get("forward_value") or "").strip(),
        "from": str(after.get("display_caller_number") or after.get("caller_id_number") or ""),
        "from_name": str(after.get("contact_name") or ""),
        "did": str(after.get("caller_destination") or after.get("destination_number") or ""),
        "time": str(after.get("start_stamp") or ""),
        "hangup_cause": str(after.get("hangup_cause") or ""),
    }


def missed_call_alert(env, before, after):
    """POST the alert when the decision says so. Never raises."""
    body = missed_alert_decision(before, after)
    if not body:
        return
    tag = f"  [missed-call alert] {body['call_uuid']} ext={body['extension']} from={body['from'] or 'unknown'}:"
    if not body["company_uuid"] or not body["call_uuid"]:
        print(f"{tag} skipped, no company or call uuid on the row")
        return
    secret = (env or {}).get("PRIVATE_CALL_SECRET", "")
    if not secret:
        print(f"{tag} skipped, PRIVATE_CALL_SECRET is not in the env file")
        return
    try:
        data = json.dumps(body).encode("utf-8")
        req = urllib.request.Request(MISSED_ALERT_URL, data=data, method="POST")
        req.add_header("Content-Type", "application/json")
        req.add_header("Authorization", "Bearer " + secret)
        with urllib.request.urlopen(req, timeout=MISSED_ALERT_TIMEOUT) as resp:
            answer = resp.read(400).decode("utf-8", "replace")
        print(f"{tag} posted, {answer[:200]}")
    except Exception as exc:  # a lost alert is one line, never a lost row
        print(f"{tag} not delivered ({exc})")

'''

ANCHOR_OLD = "# Signaling IPs of carriers this platform actually uses. A leg touching one of\n"
ANCHOR_NEW = DECISION_SRC + ANCHOR_OLD

MERGE_OLD = """                            push_call_update(db, partner_row["id"],
                                              {**merged, "xml_cdr_uuid": row["_correlation_uuid"],
                                               "b_leg_uuid": row["xml_cdr_uuid"]})
                        stats["merged"] += 1
"""
MERGE_NEW = """                            push_call_update(db, partner_row["id"],
                                              {**merged, "xml_cdr_uuid": row["_correlation_uuid"],
                                               "b_leg_uuid": row["xml_cdr_uuid"]})
                            # MCM_MISSED_ALERT_V1: the merge may be what first says
                            # "a person missed this"; the stored row is the before.
                            missed_call_alert(env, partner_row,
                                              {**partner_row, **merged, "xml_cdr_uuid": row["_correlation_uuid"]})
                        stats["merged"] += 1
"""

SOLO_OLD = """                    push_call_update(db, cur.lastrowid, row)
                stats["inserted"] += 1
"""
SOLO_NEW = """                    push_call_update(db, cur.lastrowid, row)
                    # MCM_MISSED_ALERT_V1: a fresh row that already says "a person
                    # missed this" (a hidden child leg carries is_deleted and is not).
                    missed_call_alert(env, None, row)
                stats["inserted"] += 1
"""

REPLACEMENTS = [
    ("import urllib.request", IMPORT_OLD, IMPORT_NEW),
    ("decision + poster", ANCHOR_OLD, ANCHOR_NEW),
    ("merge path alert", MERGE_OLD, MERGE_NEW),
    ("solo insert alert", SOLO_OLD, SOLO_NEW),
]


def md5(p):
    return hashlib.md5(open(p, "rb").read()).hexdigest()


def patched_text(src):
    out, ok, lines = src, True, []
    for label, old, new in REPLACEMENTS:
        if new in out:
            lines.append("  [skip] %-28s already applied" % label)
            continue
        n = out.count(old)
        if n != 1:
            lines.append("  [FAIL] %-28s anchor found %d times, expected 1" % (label, n))
            ok = False
            continue
        out = out.replace(old, new)
        lines.append("  [ ok ] %-28s" % label)
    return out, ok, lines


def main():
    apply_it = "--apply" in sys.argv
    src = open(FILE, encoding="utf-8").read()
    print("file :", FILE)
    print("md5  :", md5(FILE))
    for needed in ("import json", "import re", "def push_call_update(db, row_id, fields):", "env = load_env(ENV_FILE)"):
        if needed not in src:
            sys.exit("MISSING PREREQUISITE: %r is not in this file; the ingester has changed shape." % needed)
    out, ok, lines = patched_text(src)
    print("\n".join(lines))
    if not ok:
        sys.exit("ANCHORS DID NOT MATCH - nothing written. Re-read the blocks before trying again.")
    if out == src:
        print("nothing to do - already applied")
        return
    print("size change: %+d bytes" % (len(out) - len(src)))
    compile(out, FILE, "exec")  # a syntax slip here would stop EVERY call row
    if not apply_it:
        print("DRY RUN. Nothing written. Re-run with --apply.")
        return
    bak = "%s.bak-missed-alert-%s" % (FILE, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(FILE, bak)
    open(FILE, "w", encoding="utf-8").write(out)
    print("backup:", bak)
    print("md5 now:", md5(FILE))
    print("Nothing to restart: cdr-ingest.timer runs the script fresh every 10 s.")


if __name__ == "__main__":
    main()
