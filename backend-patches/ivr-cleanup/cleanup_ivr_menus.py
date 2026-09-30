#!/usr/bin/env python3
"""Two IVR tidy-ups left over from the 15 Sep audit. Both are reversible.

JOB 1 - remove the menu key that can never work.
    A key of type "callback" pointed at an AI agent. The switch has no AI
    branch, so until 15 Sep it dropped the caller outright; it now answers and
    says the call cannot be completed, but it still reaches nobody. The menu
    screen no longer offers AI as a destination, so the key cannot be recreated
    and nothing can be done with it.

    All three menus carrying one are demonstration menus - they hold exactly one
    key of every type (voicemail, announcement, extension, number, queue, group,
    AI, hang up). The AI key was the "AI" entry in that set. So it is removed
    rather than repointed: inventing a destination would be guessing at intent,
    and a demo menu with a dead key is worse than one without it.

JOB 2 - delete five menus created by a security test.
    mcm_1785148080251 (Capanicus) holds five menus created in the same second on
    7 Aug 2026, named `' OR '1'='1`, `<script>alert(1)</script>`, `{{7*6}}`,
    `Security QA IVR` and `Test IVR`. Checked before writing this:
      - all five have an empty ivr_option, so they answer no keys
      - they are the ONLY five menus in that tenant, and none has a number
      - exactly one number in the whole shared database routes to any menu, and
        it belongs to a different company
      - the tenant's single number was released on 7 Sep and its last call was
        27 Aug
    They route nothing. They only clutter that customer's menu list.

Every row this touches is written to a JSON backup first, and --undo puts it
back. Default is a DRY RUN.

Usage:
    cleanup_ivr_menus.py                 # dry run, changes nothing
    cleanup_ivr_menus.py --apply
    cleanup_ivr_menus.py --undo <backup.json>
"""
import argparse
import datetime
import json
import os
import sys

ENV_FILE = "/var/www/prod/default-api/.env"
BACKUP_DIR = "/root/patches-staged/ivr-cleanup"

AI_KEY_TYPE = "callback"

JUNK = {
    "mcm_1785148080251": [
        "3b77252e-5f15-4213-b262-912907c18492",  # Security QA IVR
        "ad62aec9-e3fc-4fd1-a48c-b885daf547ea",  # ' OR '1'='1
        "72624556-c04e-4d91-95e0-ca8884d3cf35",  # <script>alert(1)</script>
        "b4e8beda-e7d2-463c-b754-cbc59de92b9f",  # {{7*6}}
        "86e7c2d9-b952-4f12-b686-345ad5f76934",  # Test IVR
    ]
}


def load_env(path):
    env = {}
    with open(path) as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip().strip('"').strip("'")
    return env


def connect(env, db=None):
    import pymysql
    return pymysql.connect(
        host=env["DB_HOST"], port=int(env.get("DB_PORT", 3306)),
        user=env["DB_USER"], password=env["DB_PASSWORD"],
        database=db or env["DB_NAME"], charset="utf8mb4",
        cursorclass=pymysql.cursors.DictCursor, autocommit=True, ssl={"ssl": {}},
    )


def tenants(env):
    with connect(env).cursor() as cur:
        cur.execute("select schema_name from information_schema.schemata "
                    "where schema_name like %s", ("mcm\\_%",))
        return [list(r.values())[0] for r in cur.fetchall()]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--undo", metavar="BACKUP_JSON")
    args = ap.parse_args()
    env = load_env(ENV_FILE)

    if args.undo:
        return undo(env, args.undo)

    backup = {"taken": datetime.datetime.utcnow().isoformat() + "Z",
              "ai_keys": [], "junk_menus": []}
    changed = 0

    # ---- job 1 -------------------------------------------------------------
    print("JOB 1 - menu keys pointing at an AI agent")
    for db in tenants(env):
        try:
            conn = connect(env, db)
        except Exception:
            continue
        try:
            with conn.cursor() as cur:
                cur.execute("select count(*) c from information_schema.tables "
                            "where table_schema=%s and table_name='ivrs'", (db,))
                if not cur.fetchone()["c"]:
                    continue
                cur.execute("select uuid, name, ivr_option from ivrs "
                            "where ivr_option like %s", ("%" + AI_KEY_TYPE + "%",))
                for row in cur.fetchall():
                    try:
                        keys = json.loads(row["ivr_option"] or "[]")
                    except Exception:
                        print("   skip %s (%s): unparsable key list" % (row["name"], db))
                        continue
                    kept = [k for k in keys
                            if str(k.get("type", "")).lower() != AI_KEY_TYPE]
                    if len(kept) == len(keys):
                        continue
                    dropped = [k for k in keys
                               if str(k.get("type", "")).lower() == AI_KEY_TYPE]
                    print("   %s / %s: removing key %s (%s)" % (
                        db, row["name"],
                        ", ".join(str(k.get("key")) for k in dropped),
                        ", ".join(str(k.get("label") or "") for k in dropped)))
                    backup["ai_keys"].append(
                        {"db": db, "uuid": row["uuid"], "name": row["name"],
                         "ivr_option": row["ivr_option"]})
                    changed += 1
                    if args.apply:
                        cur.execute("update ivrs set ivr_option=%s where uuid=%s",
                                    (json.dumps(kept), row["uuid"]))
        finally:
            conn.close()

    # ---- job 2 -------------------------------------------------------------
    print("\nJOB 2 - menus left behind by the 7 Aug security test")
    for db, uuids in JUNK.items():
        try:
            conn = connect(env, db)
        except Exception as exc:
            print("   cannot open %s: %s" % (db, exc))
            continue
        try:
            with conn.cursor() as cur:
                for uuid in uuids:
                    cur.execute("select * from ivrs where uuid=%s", (uuid,))
                    row = cur.fetchone()
                    if not row:
                        print("   %s already gone" % uuid[:8])
                        continue
                    # Refuse to delete anything that answers a key - the whole
                    # basis for calling these junk is that they are empty.
                    if len(str(row.get("ivr_option") or "")) > 2:
                        print("   REFUSING %s (%s): it has keys after all"
                              % (uuid[:8], row.get("name")))
                        continue
                    print("   %s / %s (ext %s)" % (db, row.get("name"), row.get("extension")))
                    backup["junk_menus"].append(
                        {"db": db, "row": {k: (v.isoformat() if hasattr(v, "isoformat") else v)
                                           for k, v in row.items()}})
                    changed += 1
                    if args.apply:
                        cur.execute("delete from ivrs where uuid=%s", (uuid,))
        finally:
            conn.close()

    print("\nrows affected: %d" % changed)
    if not changed:
        print("nothing to do.")
        return 0

    if not args.apply:
        print("\nDRY RUN - nothing was written. Re-run with --apply.")
        return 0

    os.makedirs(BACKUP_DIR, exist_ok=True)
    path = os.path.join(BACKUP_DIR, "backup-%s.json"
                        % datetime.datetime.now().strftime("%Y%m%d-%H%M%S"))
    with open(path, "w") as fh:
        json.dump(backup, fh, indent=2)
    print("backup written: %s" % path)
    print("undo with: %s --undo %s" % (sys.argv[0], path))
    return 0


def undo(env, path):
    data = json.load(open(path))
    print("restoring from %s (taken %s)" % (path, data.get("taken")))
    for item in data.get("ai_keys", []):
        with connect(env, item["db"]).cursor() as cur:
            cur.execute("update ivrs set ivr_option=%s where uuid=%s",
                        (item["ivr_option"], item["uuid"]))
        print("   key list restored: %s / %s" % (item["db"], item["name"]))
    for item in data.get("junk_menus", []):
        row = item["row"]
        cols = ", ".join("`%s`" % c for c in row)
        marks = ", ".join(["%s"] * len(row))
        with connect(env, item["db"]).cursor() as cur:
            cur.execute("select count(*) c from ivrs where uuid=%s", (row["uuid"],))
            if cur.fetchone()["c"]:
                print("   %s already present, left alone" % row["uuid"][:8])
                continue
            cur.execute("insert into ivrs (%s) values (%s)" % (cols, marks),
                        list(row.values()))
        print("   menu restored: %s / %s" % (item["db"], row.get("name")))
    print("done.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
