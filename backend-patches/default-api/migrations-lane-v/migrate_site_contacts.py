"""Lane V - give an office a real place to keep its billing contact and its
emergency address.

THIS MIGRATION HAS NOT BEEN RUN. --check is the default and connects to nothing.

WHY IT IS NEEDED
----------------
Measured on the backend host 104.131.68.96 (hostname `Unified-Backend`),
29 September 2026, MySQL root over the local socket, read-only:

    information_schema, all 85 schemas
      column_name LIKE '%emergency%' OR LIKE '%e911%'   ->  0
      table_name  LIKE '%emergenc%'  OR LIKE '%e911%'   ->  0
      CONTROL column_name LIKE '%address%'              -> 22 columns
      CONTROL table_name  LIKE '%address%'              ->  2 tables
      CONTROL table_name  LIKE '%site%'                 ->  6 tables

    mycountrymobile_db.sites -> 20 columns. Not one of them is a billing
    contact and not one of them is an emergency address.
      live rows (deleted_at IS NULL)                    -> 99
      distinct company_uuid                             -> 84
      company_uuid IS NULL                              ->  0

So today an office record has nowhere to put either thing. The screen ships
against the company settings record instead (section `office_contacts`, keyed
by office uuid) because that store is live and needs no deploy. This migration
is the proper home, and moving to it is a deliberate, separate decision.

WHY A PER-TENANT TABLE AND NOT COLUMNS ON `sites`
-------------------------------------------------
This is the part worth arguing about, so it is argued here rather than assumed.

    schemas holding `sites`                  ->  1   (mycountrymobile_db)
    schemas holding `user_template`          -> 84
    schemas holding `call_history`           -> 84   (CONTROL)
    schemas holding `site_policy_sections`   ->  1   (mycountrymobile_db)

`sites` is ONE SHARED TABLE for all 84 tenants, separated only by a
`company_uuid` column - and the live SiteController on that host still resolves
update and delete by `uuid` alone, with no company in the WHERE (see
patch_site_tenant_scope.py, marker measured 0 on this host on 29 Sep). Putting a
named person's email and a building's street address into that shared table
widens the blast radius of that bug from "rename somebody's office" to "read
somebody's emergency address".

`user_template` is per tenant. The shipped storage inherits that isolation for
free. This migration keeps it: `site_contacts` is created in EACH tenant
database, alongside `user_template`, not in the shared one.

`site_policy_sections` would have been the obvious home - right columns,
versioned, carries `updated_by` - but it is in the shared database AND appears
in ZERO deployed .js files on that host (control: the literal "sites" appears in
3), so nothing running can read it. It is neither isolated nor wired up.

WHAT THE FORWARD DIRECTION DOES
-------------------------------
Per tenant database:
  1. CREATE TABLE `site_contacts` (if it does not exist).
  2. Copy anything already stored in that tenant's "Company Default"
     `user_template.settings -> $.office_contacts` into rows.
  3. Leave the JSON blob exactly where it is. NOT deleted. A migration that
     removes its own source cannot be reversed by anything except a backup.

WHAT THE REVERSE DIRECTION DOES
-------------------------------
Per tenant database, in the exact opposite order:
  2'. Nothing. The blob was never touched, so there is nothing to put back.
  1'. DROP TABLE `site_contacts`.

The reverse is therefore total: after `--reverse`, the schema and the data are
byte-for-byte what they were before `--apply`, because the forward direction
only ADDS. That property is what `--check` asserts structurally, and what
tests/site-contacts-migration-test.cjs asserts mechanically. It has NOT been
proven by execution - nothing here has been executed - and this file does not
claim otherwise.

EMERGENCY ADDRESS - SAY IT HERE TOO
-----------------------------------
`emergency_routed` is created as a generated-free plain column with DEFAULT 0
and a CHECK that pins it to 0. Storing an emergency address does not register
it with any carrier and does not route an emergency call. The column exists so
that the day something really does route on it, turning it on is a visible
schema change somebody has to argue for - not a value that quietly became 1.

USAGE
-----
    python3 migrate_site_contacts.py                 # dry run. THE DEFAULT.
    python3 migrate_site_contacts.py --check         # same thing, spelled out
    python3 migrate_site_contacts.py --print-sql     # emit the SQL and stop
    python3 migrate_site_contacts.py --apply         # NOT RUN. Needs owner approval.
    python3 migrate_site_contacts.py --reverse       # NOT RUN. The undo.

--apply and --reverse both refuse to start unless MCM_MIGRATION_I_MEAN_IT=1 is
in the environment, because the cost of running this by reflex while reading a
report is a DDL change across 84 databases.
"""

import os
import re
import sys

TABLE = "site_contacts"
BLOB_SECTION = "office_contacts"
COMPANY_DEFAULT_NAME = "Company Default"

# --------------------------------------------------------------------------
# Forward. Every statement ADDS. Nothing here drops, alters or deletes, which
# is the only reason the reverse below can be total.
# --------------------------------------------------------------------------

FORWARD = [
    (
        "create",
        """CREATE TABLE IF NOT EXISTS `site_contacts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `uuid` VARCHAR(36) NOT NULL,
  `company_uuid` VARCHAR(36) NOT NULL,
  `site_uuid` VARCHAR(36) NOT NULL,

  -- billing contact -------------------------------------------------------
  -- `use_company_billing` = 1 means this office is named on the company
  -- contact and the five fields below are deliberately empty. Billing itself
  -- stays company-level; this table names a person, it does not split a bill.
  `use_company_billing` TINYINT(1) NOT NULL DEFAULT 1,
  `billing_full_name` VARCHAR(80) NULL,
  `billing_email` VARCHAR(120) NULL,
  `billing_phone` VARCHAR(24) NULL,
  `billing_job_title` VARCHAR(80) NULL,
  `billing_po_ref` VARCHAR(40) NULL,

  -- emergency address -----------------------------------------------------
  -- Stored. NOT registered with any carrier. Nothing in the call path reads
  -- these columns. See the module header.
  `emergency_address_line_1` VARCHAR(100) NULL,
  `emergency_address_line_2` VARCHAR(100) NULL,
  `emergency_city` VARCHAR(50) NULL,
  `emergency_state` VARCHAR(50) NULL,
  `emergency_postal_code` VARCHAR(12) NULL,
  `emergency_country` CHAR(2) NULL,
  `emergency_callback_number` VARCHAR(24) NULL,
  -- The admin was shown, and confirmed, that this does not route.
  `emergency_acknowledged_not_routed` TINYINT(1) NOT NULL DEFAULT 0,
  -- Pinned to 0 by a CHECK. Turning this on is a schema change, on purpose.
  `emergency_routed` TINYINT(1) NOT NULL DEFAULT 0,

  -- concurrency and audit -------------------------------------------------
  `version` BIGINT UNSIGNED NOT NULL DEFAULT 1,
  `updated_by` VARCHAR(36) NULL,
  `updated_by_name` VARCHAR(120) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (`id`),
  UNIQUE KEY `site_contacts_uuid_uq` (`uuid`),
  -- One row per office. The screen upserts on this.
  UNIQUE KEY `site_contacts_site_uq` (`site_uuid`),
  KEY `site_contacts_company_idx` (`company_uuid`),
  CONSTRAINT `site_contacts_not_routed_chk` CHECK (`emergency_routed` = 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci""",
    ),
    (
        "backfill",
        # Reads the blob, writes rows. INSERT IGNORE so a second run adds
        # nothing: the unique key on site_uuid is what makes this idempotent.
        """INSERT IGNORE INTO `site_contacts`
  (`uuid`, `company_uuid`, `site_uuid`,
   `use_company_billing`, `billing_full_name`, `billing_email`, `billing_phone`,
   `billing_job_title`, `billing_po_ref`,
   `emergency_address_line_1`, `emergency_address_line_2`, `emergency_city`,
   `emergency_state`, `emergency_postal_code`, `emergency_country`,
   `emergency_callback_number`, `emergency_acknowledged_not_routed`,
   `emergency_routed`, `updated_by`, `updated_by_name`)
SELECT
  UUID(),
  %(company_uuid)s,
  j.site_uuid,
  COALESCE(JSON_EXTRACT(j.row, '$.billing_contact.use_company_billing') = TRUE, 1),
  JSON_UNQUOTE(JSON_EXTRACT(j.row, '$.billing_contact.full_name')),
  JSON_UNQUOTE(JSON_EXTRACT(j.row, '$.billing_contact.email')),
  JSON_UNQUOTE(JSON_EXTRACT(j.row, '$.billing_contact.phone')),
  JSON_UNQUOTE(JSON_EXTRACT(j.row, '$.billing_contact.job_title')),
  JSON_UNQUOTE(JSON_EXTRACT(j.row, '$.billing_contact.purchase_order_ref')),
  JSON_UNQUOTE(JSON_EXTRACT(j.row, '$.emergency_address.address_line_1')),
  JSON_UNQUOTE(JSON_EXTRACT(j.row, '$.emergency_address.address_line_2')),
  JSON_UNQUOTE(JSON_EXTRACT(j.row, '$.emergency_address.city')),
  JSON_UNQUOTE(JSON_EXTRACT(j.row, '$.emergency_address.state')),
  JSON_UNQUOTE(JSON_EXTRACT(j.row, '$.emergency_address.postal_code')),
  JSON_UNQUOTE(JSON_EXTRACT(j.row, '$.emergency_address.country')),
  JSON_UNQUOTE(JSON_EXTRACT(j.row, '$.emergency_address.callback_number')),
  COALESCE(JSON_EXTRACT(j.row, '$.emergency_address.acknowledged_not_routed') = TRUE, 0),
  /* Not copied from the blob. Written as the literal 0, whatever the blob says. */
  0,
  JSON_UNQUOTE(JSON_EXTRACT(j.row, '$.emergency_address.updated_by')),
  JSON_UNQUOTE(JSON_EXTRACT(j.row, '$.emergency_address.updated_by_name'))
FROM (
  SELECT
    k.site_uuid,
    JSON_EXTRACT(t.settings, CONCAT('$."office_contacts"."', k.site_uuid, '"')) AS row
  FROM `user_template` t
  JOIN JSON_TABLE(
    JSON_KEYS(JSON_EXTRACT(t.settings, '$."office_contacts"')),
    '$[*]' COLUMNS (site_uuid VARCHAR(36) PATH '$')
  ) k ON TRUE
  WHERE t.name = 'Company Default'
    AND JSON_EXTRACT(t.settings, '$."office_contacts"') IS NOT NULL
) j""",
    ),
]

# --------------------------------------------------------------------------
# Reverse. Exactly the inverse of FORWARD, in the opposite order. The backfill
# has no inverse statement BECAUSE the forward backfill never removed its
# source: the JSON blob is still there, untouched, so dropping the table puts
# the world back exactly as it was.
# --------------------------------------------------------------------------

REVERSE = [
    ("backfill", None),  # nothing to undo - the source was never consumed
    ("create", "DROP TABLE IF EXISTS `site_contacts`"),
]


def tenant_databases(cursor):
    """Every tenant database, identified by holding `user_template`.

    Named by what it CONTAINS, not by a name pattern. `mcm_%` would also be a
    reasonable guess and would be a guess; four separate findings on this
    project have been wrong because something was searched for by its name.
    """
    cursor.execute(
        "SELECT DISTINCT table_schema FROM information_schema.tables "
        "WHERE table_name = 'user_template' ORDER BY table_schema"
    )
    return [row[0] for row in cursor.fetchall()]


def assert_reverse_is_total():
    """The structural proof, run on every --check.

    Every step in FORWARD must have a step of the same name in REVERSE, in the
    opposite order, and every forward step must be additive - no DROP, no
    DELETE, no ALTER that removes. If that holds, dropping what was created
    restores the starting state, because nothing else was changed.
    """
    forward_names = [name for name, _ in FORWARD]
    reverse_names = [name for name, _ in REVERSE]
    problems = []

    if reverse_names != list(reversed(forward_names)):
        problems.append(
            "the reverse steps are not the forward steps in the opposite order: "
            "%r vs %r" % (reverse_names, list(reversed(forward_names)))
        )

    destructive = re.compile(
        r"\b(DROP\s+(TABLE|COLUMN|DATABASE)|DELETE\s+FROM|TRUNCATE|"
        r"ALTER\s+TABLE[^;]*\bDROP\b|UPDATE\s+`?user_template`?)\b",
        re.IGNORECASE,
    )
    for name, sql in FORWARD:
        if sql and destructive.search(sql):
            problems.append(
                "forward step %r is not additive - it contains a destructive "
                "statement, so dropping the new table would NOT restore the "
                "starting state" % name
            )

    # The blob must survive the forward run, or the reverse has nothing to
    # fall back on. Asserted rather than trusted.
    joined = " ".join(sql or "" for _, sql in FORWARD)
    if "user_template" not in joined:
        problems.append("the backfill no longer reads user_template - re-read this file")

    # Each statement on its own, and anchored on the table name.
    #
    # The first version of this check was `(UPDATE|DELETE)[^;]*user_template`
    # over the whole joined text, and it FAILED - correctly refusing to let
    # anything run. The match was `ON UPDATE CURRENT_TIMESTAMP` in the CREATE,
    # with `[^;]*` running on across a statement boundary into the backfill's
    # `user_template`. A false positive, but it is recorded rather than quietly
    # tightened away: the guard did its job, and a looser guard that had been
    # written the other way round would have passed a real write.
    writes_to_blob = re.compile(
        r"\b(?:UPDATE|INSERT\s+INTO|REPLACE\s+INTO|DELETE\s+FROM|TRUNCATE(?:\s+TABLE)?)\s+"
        r"`?user_template`?\b",
        re.IGNORECASE,
    )
    for name, sql in FORWARD:
        if sql and writes_to_blob.search(sql):
            problems.append(
                "forward step %r writes to user_template; it must only read it, "
                "or the reverse has nothing to fall back on" % name
            )

    # And the one that matters most.
    if "`emergency_routed` = 0" not in (FORWARD[0][1] or ""):
        problems.append(
            "the CHECK pinning emergency_routed to 0 is missing - this table must "
            "not be able to claim an address routes"
        )

    return problems


def main():
    argv = sys.argv[1:]
    apply_mode = "--apply" in argv
    reverse_mode = "--reverse" in argv
    print_sql = "--print-sql" in argv

    if apply_mode and reverse_mode:
        raise SystemExit("ABORT: --apply and --reverse are opposites; pick one")

    print("migration: lane V - site_contacts")
    print("target: EVERY tenant database (identified by holding `user_template`)")

    problems = assert_reverse_is_total()
    if problems:
        for line in problems:
            print("FAIL  %s" % line)
        raise SystemExit("ABORT: the reverse is not total. Nothing may be run.")
    print("OK    the reverse is total: every forward step is additive and has an inverse")
    print("OK    the CHECK pinning emergency_routed to 0 is present")

    if print_sql:
        for name, sql in FORWARD:
            print("\n-- forward: %s\n%s;" % (name, sql))
        for name, sql in REVERSE:
            if sql:
                print("\n-- reverse: %s\n%s;" % (name, sql))
            else:
                print("\n-- reverse: %s\n-- (nothing to undo: the forward step "
                      "never consumed its source)" % name)
        return 0

    if not apply_mode and not reverse_mode:
        print("\n--check: the migration is well formed.")
        print("NOTHING CONNECTED, NOTHING RUN, NO DATABASE TOUCHED.")
        print("Run with --print-sql to read the exact statements.")
        return 0

    if os.environ.get("MCM_MIGRATION_I_MEAN_IT") != "1":
        raise SystemExit(
            "ABORT: --apply and --reverse change 84 databases. Set "
            "MCM_MIGRATION_I_MEAN_IT=1 and have the owner's written approval first."
        )

    raise SystemExit(
        "ABORT: execution is deliberately not implemented in this file. The "
        "owner's developer runs migrations, from the SQL above, through the "
        "agreed deployment process. This script exists to write the change "
        "down and to prove it can be undone - not to be the thing that runs it."
    )


if __name__ == "__main__":
    sys.exit(main())
