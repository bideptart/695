#!/usr/bin/env python3
"""Re-attribute the queue calls already in call_history.

The queue facts were always in the CDR files; only the reader was missing. Now
that cdr-ingest.py reads them, the same files can be replayed over the rows
they produced, so the reports have history to show instead of starting from
empty today. Nothing is inserted and no file is moved - this only fills in
forward_type / forward_value / forward_name / waitsec, and corrects the
missed flag and the agent on rows that were left with the caller's number.

Dry run by default; pass --apply to write.
"""
import glob
import importlib.util
import os
import sys

spec = importlib.util.spec_from_file_location("cdr", "/opt/cdr-ingest.py")
cdr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cdr)

FIELDS = ["forward_type", "forward_value", "forward_name", "waitsec",
          "is_missed", "extension"]


def main():
    apply_ = "--apply" in sys.argv
    env = cdr.load_env(cdr.ENV_FILE)
    main_db = cdr.connect(env)
    with main_db.cursor() as cur:
        cur.execute("select uuid, db_name from companies "
                    "where db_name is not null and db_name <> ''")
        by_uuid = {r["uuid"]: r["db_name"] for r in cur.fetchall()}

    conns, seen = {}, {"queue": 0, "no_tenant": 0, "no_row": 0,
                       "updated": 0, "same": 0}

    for path in sorted(glob.glob(os.path.join(cdr.DONE_DIR, "*.cdr.xml"))):
        if "cc_queue_id" not in open(path, encoding="utf-8", errors="ignore").read():
            continue
        row = cdr.parse(path)
        if not row or row.get("forward_type") != "QUEUE":
            continue
        seen["queue"] += 1

        db_name = by_uuid.get(row["accountcode"])
        if not db_name:
            seen["no_tenant"] += 1
            continue
        if db_name not in conns:
            conns[db_name] = cdr.connect(env, db_name)
        db = conns[db_name]

        uuid = row["xml_cdr_uuid"]
        with db.cursor() as cur:
            # A merged call is stored under its partner's uuid, with this leg
            # recorded as the b-leg - so look for either.
            cur.execute("select id, forward_value, waitsec, is_missed, extension "
                        "from call_history where xml_cdr_uuid = %s or b_leg_uuid = %s "
                        "limit 1", (uuid, uuid))
            found = cur.fetchone()
            if not found:
                seen["no_row"] += 1
                continue

            # extension means "which of our people took this call". Where the
            # queue never reached anybody there is nobody to name - but the old
            # rule had filled the column with the CALLER's own number, which
            # would credit an outside caller as one of the agents. Keep a
            # stored value only when it is somebody's extension: a merged row
            # gets the real agent from their own leg, and that must not be lost.
            fields = dict((f, row[f]) for f in FIELDS)
            if fields["extension"] is None:
                kept = str(found["extension"] or "")
                fields["extension"] = kept if (kept.isdigit() and len(kept) <= 7) else None

            if all(str(found.get(k)) == str(v) for k, v in fields.items()
                   if k in found):
                seen["same"] += 1
                continue
            if apply_:
                sets = ", ".join("`%s` = %%s" % f for f in FIELDS)
                cur.execute("update call_history set %s where id = %%s" % sets,
                            [fields[f] for f in FIELDS] + [found["id"]])
                db.commit()
            seen["updated"] += 1

    verb = "updated" if apply_ else "would update"
    print("  queue legs in CDR files : %d" % seen["queue"])
    print("  %s%s: %d" % (verb, " " * (24 - len(verb)), seen["updated"]))
    print("  already correct         : %d" % seen["same"])
    print("  no matching row         : %d" % seen["no_row"])
    print("  unknown tenant          : %d" % seen["no_tenant"])
    if not apply_:
        print("  DRY RUN - nothing written")


if __name__ == "__main__":
    main()
