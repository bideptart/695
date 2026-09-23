#!/usr/bin/env python3
"""Drop the agent-day rollup cache so the corrected figures are recomputed.

WHY THIS IS PART OF THE CC-1 DEPLOY

`AgentDayRepository` writes one `agent_day_rollups` document per person per
CLOSED day (closed = 25 hours past midnight in the company's zone) and reads it
back instead of recomputing. Those documents were written by the old code, from
campaign calls only. After the CC-1 patches the raw rows produce a different -
correct - answer, but a closed day still answers from the cache, so a supervisor
looking at last week would see the old near-zero occupancy and conclude the
deploy did nothing.

So the cache has to go. It is a cache: every figure in it is derived from
`agent_status_history` plus the call logs, and dropping a document only costs
the seconds it takes to recompute.

THE ONE THING THAT WOULD NOT BE A CACHE

`agent_status_history` has a TTL index of STATUS_HISTORY_DAYS = 90 days
(/opt/queue-agent-service/queue_agent_service.py:323,334). A rollup for a day
whose history rows have already expired is the ONLY remaining record of that
day, and deleting it would destroy data rather than invalidate a cache. This
script therefore REFUSES to delete anything older than the retention window
minus a safety margin, and says how many it kept and why.

Dry run by default. --apply deletes.

USAGE

    set -a; . /opt/queue-agent-service/.env; set +a
    python3 clear_agent_day_rollups.py [--company <uuid>] [--from YYYY-MM-DD] [--apply]
"""

import argparse
import datetime
import os
import sys

RETENTION_DAYS = 90          # the agent_status_history TTL
SAFETY_DAYS = 7              # do not go near the edge of it
KEEP_BEFORE_DAYS = RETENTION_DAYS - SAFETY_DAYS


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--company", default="", help="one company uuid; default is every company")
    parser.add_argument("--from", dest="date_from", default="", help="only days on or after this date")
    parser.add_argument("--apply", action="store_true", help="actually delete")
    args = parser.parse_args()

    from pymongo import MongoClient
    uri = os.environ.get("MONGODB_URI") or ""
    if not uri:
        raise SystemExit(
            "MONGODB_URI is not set. Run as:\n"
            "  set -a; . /opt/queue-agent-service/.env; set +a; python3 clear_agent_day_rollups.py ..."
        )
    db = MongoClient(uri)[os.environ.get("MONGODB_DATABASE", "mycountrymobile_db")]

    today = datetime.date.today()
    floor = today - datetime.timedelta(days=KEEP_BEFORE_DAYS)
    floor_text = floor.strftime("%Y-%m-%d")
    if args.date_from and args.date_from > floor_text:
        floor_text = args.date_from

    query = {}
    if args.company:
        query["company_uuid"] = args.company

    total = db.agent_day_rollups.count_documents(query)
    deletable = dict(query)
    deletable["date"] = {"$gte": floor_text}
    n_delete = db.agent_day_rollups.count_documents(deletable)
    n_keep = total - n_delete

    print("rollup documents in scope        : %d" % total)
    print("  would drop (date >= %s) : %d" % (floor_text, n_delete))
    print("  KEPT, older than %s     : %d" % (floor_text, n_keep))
    if n_keep:
        print("    kept because agent_status_history is only retained %d days, so for those days"
              % RETENTION_DAYS)
        print("    the rollup is the last copy, not a cache. Deleting it would lose the day.")

    # A control: show that the query can see the documents it claims to count.
    sample = db.agent_day_rollups.find_one(deletable, {"date": 1, "user_uuid": 1, "summary": 1})
    if n_delete and not sample:
        raise SystemExit("ABORT: counted %d documents but could not read one back" % n_delete)
    if sample:
        summary = sample.get("summary") or {}
        print("  sample to be dropped: %s %s on_duty_s=%s on_call_s=%s"
              % (sample.get("date"), str(sample.get("user_uuid"))[:8],
                 summary.get("on_duty_s"), summary.get("on_call_s")))

    if not args.apply:
        print("\nDRY RUN - nothing deleted. Re-run with --apply.")
        return 0

    result = db.agent_day_rollups.delete_many(deletable)
    print("\ndeleted: %d" % result.deleted_count)
    left = db.agent_day_rollups.count_documents(query)
    print("left in scope: %d (expected %d)" % (left, n_keep))
    if left != n_keep:
        raise SystemExit("ABORT: the count after deleting does not match what was kept")
    print("Done. The next agent-day request for those days recomputes from raw rows.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
