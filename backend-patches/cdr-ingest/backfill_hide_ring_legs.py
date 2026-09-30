#!/usr/bin/env python3
"""Hide the ring legs already sitting in the call list as calls.

Companion to patch_hide_ring_legs.py, which stops new ones. Marks
is_deleted = 'Y' (hidden, reversible - nothing is deleted) on rows whose
"number" is a browser's WebRTC token, in exactly the two shapes the patch
handles:

  internal  the receiving leg of an extension-to-extension call, and ONLY when
            the caller's row is there and visible: its xml_cdr_uuid is this
            row's bridge_uuid and its destination_number is this row's
            extension. The caller's row is what the callee's list shows.
  campaign  a ring attempt that never answered (no answer_stamp, billsec 0)
            and was never merged (b_leg_uuid NULL).

The token test is the live writer's own is_session_token().
Every other token row (a handful of default/public/queue ones, mostly from
before the 11 Sep fix) is listed but left alone.

Dry run by default: prints what it would hide per company.
    python3 backfill_hide_ring_legs.py            # dry run
    python3 backfill_hide_ring_legs.py --apply    # write
Writes the hidden ids to /root/backfill_hide_ring_legs-<stamp>.tsv first, so
the change can be undone:  update call_history set is_deleted='N' where id in (...)
"""
import importlib.util
import sys
import time

spec = importlib.util.spec_from_file_location("cdr", "/opt/cdr-ingest.py")
cdr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cdr)

CANDIDATES = """
select r.id, r.context, r.start_stamp, r.extension, r.display_caller_number,
       r.destination_number, r.hangup_cause,
       (r.answer_stamp is null and coalesce(r.billsec, 0) = 0) as unanswered,
       r.b_leg_uuid is null as unmerged,
       exists(select 1 from call_history p
               where p.xml_cdr_uuid = r.bridge_uuid
                 and p.destination_number = r.extension
                 and p.is_deleted = 'N'
                 and p.id <> r.id) as has_caller_row
  from call_history r
 where r.is_deleted = 'N'
   and r.display_caller_number regexp '^[0-9a-z]{8,20}$'
   and r.display_caller_number regexp '[a-z]'
"""


def decide(r):
    if not cdr.is_session_token(r["display_caller_number"]):
        return None
    if r["context"] == "internal" and r["has_caller_row"]:
        return "internal receiving leg"
    if r["context"] == "campaign" and r["unanswered"] and r["unmerged"]:
        return "campaign ring attempt"
    return None


def main():
    apply_ = "--apply" in sys.argv
    env = cdr.load_env(cdr.ENV_FILE)
    main_db = cdr.connect(env)
    with main_db.cursor() as cur:
        cur.execute("select distinct db_name from companies where db_name is not null and db_name <> ''")
        dbs = sorted(r["db_name"] for r in cur.fetchall())

    stamp = time.strftime("%Y%m%d-%H%M%S")
    log_path = "/root/backfill_hide_ring_legs-%s.tsv" % stamp
    log = open(log_path, "w") if apply_ else None
    totals = {}
    left = 0
    for db in dbs:
        try:
            conn = cdr.connect(env, db)
            with conn.cursor() as cur:
                cur.execute(CANDIDATES)
                rows = cur.fetchall()
        except Exception as exc:
            print("  [%s] skipped: %s" % (db, exc))
            continue
        hide = []
        for r in rows:
            why = decide(r)
            if why:
                hide.append((r, why))
            elif cdr.is_session_token(r["display_caller_number"]):
                left += 1
        if not hide:
            conn.close()
            continue
        by = {}
        for r, why in hide:
            by[why] = by.get(why, 0) + 1
            totals[why] = totals.get(why, 0) + 1
        print("  [%s] %s" % (db, ", ".join("%s %d" % kv for kv in sorted(by.items()))))
        if apply_:
            ids = [r["id"] for r, _ in hide]
            for r, why in hide:
                log.write("%s\t%s\t%s\t%s\t%s\n" % (db, r["id"], why, r["start_stamp"], r["display_caller_number"]))
            log.flush()
            with conn.cursor() as cur:
                cur.execute("update call_history set is_deleted = 'Y' where is_deleted = 'N' and id in (%s)"
                            % ",".join(["%s"] * len(ids)), ids)
                if cur.rowcount != len(ids):
                    print("  [%s] note: %d of %d rows changed" % (db, cur.rowcount, len(ids)))
            conn.commit()
        conn.close()

    print("")
    for why, n in sorted(totals.items()):
        print("  %s: %d" % (why, n))
    print("  other token rows left alone: %d" % left)
    if apply_:
        log.close()
        print("  APPLIED. Hidden ids: %s" % log_path)
    else:
        print("  DRY RUN - nothing written")


if __name__ == "__main__":
    main()
