#!/usr/bin/env python3
"""RE-AUDIT R-6 - the table that makes "apply to everyone" undoable.

ADDITIVE. One new table, `apply_scope_runs`. Nothing existing is altered, no
column is dropped or widened, and nothing is backfilled. The apply-scope
endpoint works without it; `undo` simply answers, honestly, that it cannot help
until the table is there.

NOT RUN. This has not been executed against any database on any host, and the
owner's rule is that a role migration runs on a sandbox database only and NEVER
on 181.

SAFETY, the same contract every patcher in this programme carries:

    --check      THE DEFAULT. Prints the exact SQL and writes nothing. It also
                 reports whether the table already exists, so the operator can
                 see a no-op before choosing one.
    --apply      Creates the table. A second --apply is a NO-OP: the statement
                 is CREATE TABLE IF NOT EXISTS and the script re-reads the
                 schema afterwards to prove the shape is the one it wanted.
    --rollback   Drops the table - and REFUSES to drop one that holds rows
                 unless --discard-rows is also given, because dropping the
                 record of what a run overwrote is the exact harm R-6 is about.

Two phases on every write: the schema is read before and read again after, and
a mismatch is an error rather than a cheerful message.

    python3 migrate_apply_scope_runs.py --dsn <mysql-dsn> [--apply|--rollback]
    python3 migrate_apply_scope_runs.py --sql-only        # just print the SQL
"""

import argparse
import sys

TABLE = "apply_scope_runs"

CREATE_SQL = """CREATE TABLE IF NOT EXISTS `apply_scope_runs` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `run_id` VARCHAR(64) NOT NULL,
  `company_uuid` VARCHAR(64) NOT NULL,
  `actor_uuid` VARCHAR(64) NULL,
  `level` VARCHAR(16) NOT NULL,
  `office_uuid` VARCHAR(64) NULL,
  `feature` VARCHAR(64) NOT NULL,
  `settings_path` VARCHAR(128) NOT NULL,
  `scope` VARCHAR(16) NOT NULL,
  `snapshot` JSON NOT NULL,
  `undone_at` DATETIME NULL,
  `created_at` DATETIME NOT NULL,
  `updated_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `apply_scope_runs_run_id` (`run_id`),
  KEY `apply_scope_runs_company_uuid` (`company_uuid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;"""

DROP_SQL = "DROP TABLE IF EXISTS `apply_scope_runs`;"

EXPECTED_COLUMNS = [
    "id", "run_id", "company_uuid", "actor_uuid", "level", "office_uuid",
    "feature", "settings_path", "scope", "snapshot", "undone_at",
    "created_at", "updated_at",
]


def connect(dsn):
    try:
        import pymysql  # noqa: F401
    except ImportError:
        raise SystemExit(
            "REFUSING: pymysql is not installed here. Run with --sql-only and\n"
            "hand the SQL to the operator, or install the driver on the box that\n"
            "will run this."
        )
    import pymysql
    from urllib.parse import urlparse

    parts = urlparse(dsn)
    if parts.scheme not in ("mysql", "mysql+pymysql"):
        raise SystemExit("REFUSING: --dsn must be a mysql:// URL.")
    return pymysql.connect(
        host=parts.hostname,
        port=parts.port or 3306,
        user=parts.username,
        password=parts.password,
        database=(parts.path or "/").lstrip("/"),
        autocommit=False,
    )


def describe(cursor):
    """The table's shape, or None. Read before AND after every write."""
    cursor.execute(
        "SELECT COLUMN_NAME FROM information_schema.COLUMNS "
        "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = %s ORDER BY ORDINAL_POSITION",
        (TABLE,),
    )
    rows = [row[0] for row in cursor.fetchall()]
    return rows or None


def row_count(cursor):
    cursor.execute("SELECT COUNT(*) FROM `%s`" % TABLE)
    return cursor.fetchone()[0]


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dsn", help="mysql://user:pass@host:port/dbname")
    parser.add_argument("--apply", action="store_true", help="create the table (default is --check)")
    parser.add_argument("--rollback", action="store_true", help="drop the table")
    parser.add_argument("--discard-rows", action="store_true",
                        help="allow --rollback to drop a table that holds runs")
    parser.add_argument("--sql-only", action="store_true", help="print the SQL and exit")
    args = parser.parse_args()

    if args.sql_only or not args.dsn:
        print("-- forward")
        print(CREATE_SQL)
        print()
        print("-- reverse")
        print(DROP_SQL)
        if not args.dsn:
            print("\nNo --dsn given, so nothing was connected to and nothing was run.")
        return 0

    if args.apply and args.rollback:
        raise SystemExit("REFUSING: pick one of --apply or --rollback.")

    connection = connect(args.dsn)
    try:
        cursor = connection.cursor()
        before = describe(cursor)
        print("table   %s" % TABLE)
        print("before  %s" % ("absent" if before is None else "%d columns" % len(before)))

        if args.rollback:
            if before is None:
                print("\nNothing to do: the table is not there. A second rollback is a no-op.")
                return 0
            held = row_count(cursor)
            print("rows    %d" % held)
            if held and not args.discard_rows:
                print(
                    "\nREFUSING: this table holds %d run%s. Dropping it throws away the\n"
                    "record of what each one overwrote, which is the exact harm this\n"
                    "table exists to prevent. Re-run with --discard-rows if that is\n"
                    "really what you mean." % (held, "" if held == 1 else "s")
                )
                return 3
            cursor.execute(DROP_SQL)
            connection.commit()
            after = describe(cursor)
            if after is not None:
                raise SystemExit("REFUSING TO CLAIM SUCCESS: the table is still there after the drop.")
            print("\ndropped. verified absent on a second read.")
            return 0

        if before is not None:
            missing = [name for name in EXPECTED_COLUMNS if name not in before]
            if missing:
                print("\nREFUSING: a table called %s already exists and is missing %s.\n"
                      "This migration will not reshape somebody else's table." % (TABLE, ", ".join(missing)))
                return 3
            print("\nNothing to do. The table is already there with the right columns,\n"
                  "so a second run is a no-op - which is the point.")
            return 0

        if not args.apply:
            print("\n--check only. Nothing was written. The SQL that WOULD run:\n")
            print(CREATE_SQL)
            print("\nRe-run with --apply to create it. Reverse is --rollback.")
            return 0

        cursor.execute(CREATE_SQL)
        connection.commit()
        after = describe(cursor)
        if after is None:
            raise SystemExit("REFUSING TO CLAIM SUCCESS: the table is not there after the create.")
        missing = [name for name in EXPECTED_COLUMNS if name not in after]
        if missing:
            raise SystemExit("REFUSING TO CLAIM SUCCESS: created, but missing %s." % ", ".join(missing))
        print("\ncreated. verified on a second read: %d columns, all expected ones present." % len(after))
        print("NOT RELOADED. default-api still has no model for this table until the\n"
              "dist patch is applied and the process is restarted, which needs the\n"
              "owner's approval.")
        return 0
    finally:
        connection.close()


if __name__ == "__main__":
    sys.exit(main())
