#!/usr/bin/env python3
"""Missed-call alerts for calls between two people on the same account.

    python3 patch_cdr_ingest_internal_missed.py /path/to/cdr-ingest.py

WHY
---
An extension-to-extension call is stored as ONE row with direction "Local"
(merge_internal_fields): caller_id_number = the caller's extension,
destination_number = the extension that rang, is_missed = 1 when nobody
answered. The missed-call alert (MCM_MISSED_ALERT_V1/V2) never looks at those:

  * is_person_missed_call() returns False for anything that is not "Inbound";
  * person_extension() reads `extension`, which on a Local row is the CALLER;
  * the internal-merge branch of main() never calls missed_call_alert() at all.

So when one colleague rang another and nobody picked up, the person who missed
it got nothing: no bell entry under Missed Calls, no e-mail, no push. On 695
every call so far has been internal, which is why no missed-call alert has been
logged at all.

WHAT CHANGES
------------
  1. person_extension(): on a Local row the person is destination_number.
  2. is_person_missed_call(): a Local row counts too, unless the caller rang
     their own extension.
  3. missed_alert_decision(): on a Local row "number called" is left blank (the
     extension is already in the alert) and the caller's name is looked up from
     their extension, so the alert reads "Missed call from Asha Rao (1001)".
  4. main(): the internal-merge branch calls missed_call_alert() the same way the
     carrier-merge branch does, with the stored row as "before", so a call is
     never alerted twice. default-api also drops a repeat by call uuid.

Everything else (queues, voicemail, blocked callers, child legs, outbound calls)
is decided exactly as before. Idempotent: an already patched file is left alone.
"""
import sys

MARK = "MCM_MISSED_ALERT_LOCAL_V1"


def replace_once(text, old, new, what):
    count = text.count(old)
    if count != 1:
        raise SystemExit(f"anchor for {what} found {count} times, expected 1 - nothing written")
    return text.replace(old, new)


def patch(text):
    if MARK in text:
        return text, False

    # 1. who the leg rang
    text = replace_once(
        text,
        '''    label = str(r.get("forward_type") or "").strip().upper()
    if label in ("EXTENSION", "PERSON_DEVICE"):
        candidate = str(r.get("forward_value") or "").strip()
    elif label == "":
        candidate = str(r.get("extension") or "").strip()''',
        '''    label = str(r.get("forward_type") or "").strip().upper()
    local = str(r.get("direction") or "") == "Local"
    if label in ("EXTENSION", "PERSON_DEVICE"):
        candidate = str(r.get("forward_value") or "").strip()
    elif label == "" and local:
        # MCM_MISSED_ALERT_LOCAL_V1: on an extension-to-extension row `extension`
        # is the caller; the person it rang is destination_number.
        candidate = str(r.get("destination_number") or "").strip()
    elif label == "":
        candidate = str(r.get("extension") or "").strip()''',
        "person_extension",
    )

    # 2. which rows count
    text = replace_once(
        text,
        '''    if not r:
        return False
    if str(r.get("direction") or "") != "Inbound":
        return False
    try:
        if int(r.get("is_missed") or 0) != 1:''',
        '''    if not r:
        return False
    direction = str(r.get("direction") or "")
    if direction not in ("Inbound", "Local"):
        return False
    if direction == "Local":
        # MCM_MISSED_ALERT_LOCAL_V1: a colleague's call nobody answered is a
        # missed call for the person it rang - not when someone rang themselves.
        caller = str(r.get("caller_id_number") or "").replace("_web", "").strip()
        if caller and caller == str(r.get("destination_number") or "").strip():
            return False
    try:
        if int(r.get("is_missed") or 0) != 1:''',
        "is_person_missed_call",
    )

    # 3. what the alert says
    text = replace_once(
        text,
        '''    if is_person_missed_call(before):
        return None
    return {''',
        '''    if is_person_missed_call(before):
        return None
    if str(after.get("direction") or "") == "Local":
        # MCM_MISSED_ALERT_LOCAL_V1: no outside number was dialled, and the
        # caller is a colleague whose name the account already knows.
        caller = str(after.get("caller_id_number") or "").replace("_web", "").strip()
        return {
            "company_uuid": str(after.get("accountcode") or ""),
            "call_uuid": str(after.get("xml_cdr_uuid") or ""),
            "extension": person_extension(after) or "",
            "from": caller,
            "from_name": "",
            "did": "",
            "time": str(after.get("start_stamp") or ""),
            "hangup_cause": str(after.get("hangup_cause") or ""),
            "_local": True,
        }
    return {''',
        "missed_alert_decision",
    )

    text = replace_once(
        text,
        '''    secret = (env or {}).get("PRIVATE_CALL_SECRET", "")
    if not secret:
        print(f"{tag} skipped, PRIVATE_CALL_SECRET is not in the env file")
        return
    try:
        data = json.dumps(body).encode("utf-8")''',
        '''    secret = (env or {}).get("PRIVATE_CALL_SECRET", "")
    if not secret:
        print(f"{tag} skipped, PRIVATE_CALL_SECRET is not in the env file")
        return
    if body.pop("_local", False):
        body["from_name"] = colleague_name(env, body["company_uuid"], body["from"])
    try:
        data = json.dumps(body).encode("utf-8")''',
        "missed_call_alert",
    )

    text = replace_once(
        text,
        '''# Signaling IPs of carriers this platform actually uses.''',
        '''def colleague_name(env, company_uuid, extension):
    """MCM_MISSED_ALERT_LOCAL_V1: the caller's name, from their extension.
    Blank when it cannot be read - the alert then names the extension alone."""
    if not company_uuid or not re.match(r"^\\d{2,7}$", str(extension or "")):
        return ""
    conn = None
    try:
        conn = connect(env)
        with conn.cursor() as cur:
            cur.execute(
                "select first_name, last_name from users"
                " where company_uuid = %s and extension = %s and deleted_at is null limit 1",
                (company_uuid, extension),
            )
            row = cur.fetchone()
        if not row:
            return ""
        if isinstance(row, dict):
            first, last = row.get("first_name"), row.get("last_name")
        else:
            first, last = row[0], row[1]
        return f"{first or ''} {last or ''}".strip()[:60]
    except Exception:
        return ""
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass


# Signaling IPs of carriers this platform actually uses.''',
        "colleague_name",
    )

    # 4. the internal-merge branch alerts too
    text = replace_once(
        text,
        '''                            if visible:
                                push_call_update(db, partner_row["id"],
                                                  {**merged, "xml_cdr_uuid": row["_correlation_uuid"],
                                                   "b_leg_uuid": row["xml_cdr_uuid"]})
                        stats["internal"] += 1''',
        '''                            if visible:
                                push_call_update(db, partner_row["id"],
                                                  {**merged, "xml_cdr_uuid": row["_correlation_uuid"],
                                                   "b_leg_uuid": row["xml_cdr_uuid"]})
                                # MCM_MISSED_ALERT_LOCAL_V1: the merge is what says a
                                # colleague's call went unanswered; the stored row is the before.
                                missed_call_alert(env, partner_row,
                                                  {**partner_row, **merged, "xml_cdr_uuid": row["_correlation_uuid"]})
                        stats["internal"] += 1''',
        "internal merge branch",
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
