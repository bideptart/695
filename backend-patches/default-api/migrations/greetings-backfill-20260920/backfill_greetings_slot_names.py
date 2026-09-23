"""Copy the two greetings slots that were saved under a name nothing reads.

*** THIS HAS NOT BEEN RUN. It is prepared, rehearsed read-only, and unapplied. ***

-----------------------------------------------------------------------------
WHAT IS WRONG

My Account > Greetings saved four slots. Two of them went in under short names
the switch never looks at:

    the screen wrote          the switch reads
    welcome                   welcome_greeting
    hold                      on_hold_music
    ring_tone                 ring_tone          (agree - and these two work)
    voicemail                 voicemail          (agree - and these two work)

`/opt/fs-xml-api-1.2.5/dialplan_service.py` loops `call_audio_actions` over
("ring_tone", "on_hold_music", "welcome_greeting") and `_first_greeting_block`
aliases only `voicemail`. So a person could pick a welcome greeting, be told it
was saved, and never once have it play. The screen hid it by reading BOTH
spellings back when it hydrated, so it always showed the choice it had just
failed to make real.

Lane N fixed FUTURE saves: the page now writes both names. This is the other
half - the records that already hold a real choice under the short name only.

-----------------------------------------------------------------------------
MEASURED ON THE LIVE CENTRAL DATABASE ON 104.194.8.181, 20 September 2026

Over the 4,185 `users` rows holding valid greetings JSON:

    welcome    4,162     welcome_greeting     23
    hold       4,162     on_hold_music        23
    ring_tone  4,185     voicemail         4,185     <- the CONTROL: the same
                                                        query, the same column,
                                                        the spellings both sides
                                                        agree on
    an invented slot name  0                          <- negative control

Rows that hold a REAL choice under the short name and nothing under the long
one: **9 slots across 6 people** - 5 welcome greetings and 4 hold-music
choices, three people having both.

That is a correction to the earlier record, which said "nine existing records".
Nine is the number of SLOTS. Six is the number of PEOPLE. It matters because
the row counts this script prints are per row, not per slot, and an auditor
comparing 9 against 6 should know which is which before concluding the script
is wrong.

The six, by uuid, read from 181 on 20 September 2026:

    223a8f6d-e53d-43b0-99d4-311fd2d5df70   hold only
    480594db-6e4f-4010-8293-85fea81ad39c   welcome only
    6f690590-ee4c-488f-812b-0ee6b2b8b51d   both
    c675ae56-4272-479f-87b6-6d1e5f16415c   welcome only
    d0443700-6359-484b-bfde-70dafbde5cd9   both
    f663ba0f-1cc1-4d5f-b89e-8f7d92ff3253   both

-----------------------------------------------------------------------------
WHY IT COPIES RATHER THAN RENAMES

The short names are on 4,162 records and are still READ in at least two places
in the web app - the greetings page's own hydration, and
people/update-forwarding, which falls back to `welcome`/`hold`. Renaming would
fix the switch and break the screens, which is the same trade this defect
already made once, in the other direction. So the slot is COPIED: the short
name stays exactly as it is, and the long name is added beside it.

That also makes the change additive, which is what makes the reverse clean:
undoing it removes a key rather than restoring one.

-----------------------------------------------------------------------------
WHY IT IS IDEMPOTENT BY CONSTRUCTION

Each statement's WHERE clause is the NEGATION of its own post-condition: it
selects rows where the long name is empty, and it fills the long name. After it
has run, no row matches it. A second run updates 0 rows. This is not a flag or a
marker that could be checked wrongly - there is no state to get out of step,
because the data itself is the record of whether the work is done.

-----------------------------------------------------------------------------
HOW TO USE IT

    python3 backfill_greetings_slot_names.py                # CHECK - the DEFAULT
    python3 backfill_greetings_slot_names.py --apply
    python3 backfill_greetings_slot_names.py --verify
    python3 backfill_greetings_slot_names.py --reverse

`--check` is the default and writes NOTHING. It prints the counts before, the
exact rows that would change, and what each one would become.

`--apply` backs every affected row's whole `greetings` column up into
`greetings_backfill_backup_20260920` FIRST, in the same transaction as the
update, then runs the two statements and prints the counts after. If the backup
insert fails, nothing is updated.

`--reverse` restores every backed-up row and then CHECKS the restore: it counts
rows whose `greetings` does not byte-match the backup, and fails if that count
is not zero. A reverse that says "done" without comparing is a reverse nobody
has tested.

    --database NAME   default mycountrymobile_db
    --mysql "CMD"     how to reach MySQL; default "mysql" (root socket auth on
                      181). Point it at a copy to rehearse.

-----------------------------------------------------------------------------
WHAT HAS AND HAS NOT BEEN REHEARSED

HAS, read-only against the real data on 181:
  - the row selection: it finds exactly the 6 rows listed above, and the same
    query shape finds the controls (ring_tone, voicemail) as non-zero;
  - the update expression, run AS A SELECT so it writes nothing: every affected
    row goes from 4 keys to 5, the copied slot is byte-equal to its source, and
    `ring_tone` and `voicemail` come out unchanged.

HAS, as logic, over the real blobs: tests/rehearsal.test.cjs.

HAS NOT: no write has been rehearsed against a running MySQL server. There is
no MySQL server on 215 and this account cannot reach docker, and rehearsing on
181 would have broken read-only. So `--apply` and `--reverse` have never
executed a single UPDATE anywhere. That is the honest limit of this preparation
and it is the first thing whoever runs it should know.
"""
import subprocess
import sys

DATABASE = "mycountrymobile_db"
MYSQL = "mysql"
BACKUP_TABLE = "greetings_backfill_backup_20260920"

for index, arg in enumerate(sys.argv):
    if arg == "--database" and index + 1 < len(sys.argv):
        DATABASE = sys.argv[index + 1]
    if arg == "--mysql" and index + 1 < len(sys.argv):
        MYSQL = sys.argv[index + 1]

APPLY = "--apply" in sys.argv
REVERSE = "--reverse" in sys.argv
VERIFY = "--verify" in sys.argv
CHECK = not (APPLY or REVERSE or VERIFY)

if sum([APPLY, REVERSE, VERIFY]) > 1:
    raise SystemExit("Pick one of --apply, --reverse, --verify. Not two.")

# The two predicates. Each says "this slot holds a real, enabled choice, and the
# name the switch reads holds nothing". `enabled` is compared against both JSON
# true and JSON 1 because both spellings are present in the column.
WELCOME_WHERE = """JSON_VALID(greetings)
   AND JSON_EXTRACT(greetings,'$.welcome.enabled') IN (CAST('true' AS JSON), CAST('1' AS JSON))
   AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(greetings,'$.welcome.value')),'') <> ''
   AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(greetings,'$.welcome_greeting.value')),'') = ''"""

HOLD_WHERE = """JSON_VALID(greetings)
   AND JSON_EXTRACT(greetings,'$.hold.enabled') IN (CAST('true' AS JSON), CAST('1' AS JSON))
   AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(greetings,'$.hold.value')),'') <> ''
   AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(greetings,'$.on_hold_music.value')),'') = ''"""

ANY_WHERE = f"(({WELCOME_WHERE}) OR ({HOLD_WHERE}))"


def run(sql, label):
    """One statement batch, fed to mysql on stdin. Never string-interpolated
    with anything a user typed: the only variables are the database and table
    names set above."""
    command = f"{MYSQL} -N -B {DATABASE}"
    result = subprocess.run(command, shell=True, input=sql, capture_output=True, text=True)
    if result.returncode != 0:
        raise SystemExit(f"FAILED ({label}):\n{result.stderr.strip()}")
    return result.stdout.strip()


def counts(heading):
    """Row counts, with the two controls beside them every time.

    The controls are not decoration. `ring_tone` and `voicemail` are the slots
    that have always matched on both sides and have always worked; if a run of
    this script ever moves them, the statements have hit the wrong rows, and the
    only way to notice is to have been counting them all along."""
    sql = f"""
SELECT 'rows_needing_welcome', COUNT(*) FROM users WHERE {WELCOME_WHERE}
UNION ALL SELECT 'rows_needing_hold', COUNT(*) FROM users WHERE {HOLD_WHERE}
UNION ALL SELECT 'rows_needing_either', COUNT(*) FROM users WHERE {ANY_WHERE}
UNION ALL SELECT 'CONTROL_rows_with_ring_tone', COUNT(*) FROM users
  WHERE JSON_VALID(greetings) AND JSON_CONTAINS_PATH(greetings,'one','$.ring_tone')
UNION ALL SELECT 'CONTROL_rows_with_voicemail', COUNT(*) FROM users
  WHERE JSON_VALID(greetings) AND JSON_CONTAINS_PATH(greetings,'one','$.voicemail')
UNION ALL SELECT 'CONTROL_rows_with_welcome_greeting', COUNT(*) FROM users
  WHERE JSON_VALID(greetings) AND JSON_CONTAINS_PATH(greetings,'one','$.welcome_greeting')
UNION ALL SELECT 'CONTROL_rows_with_on_hold_music', COUNT(*) FROM users
  WHERE JSON_VALID(greetings) AND JSON_CONTAINS_PATH(greetings,'one','$.on_hold_music')
UNION ALL SELECT 'NEGATIVE_CONTROL_invented_slot', COUNT(*) FROM users
  WHERE JSON_VALID(greetings) AND JSON_CONTAINS_PATH(greetings,'one','$.not_a_greeting_slot')
UNION ALL SELECT 'total_rows_with_valid_greetings', COUNT(*) FROM users WHERE JSON_VALID(greetings);
"""
    print(f"\n--- {heading} ---")
    for line in run(sql, heading).splitlines():
        name, value = line.split("\t")
        print(f"  {name:38} {value}")


def show_rows():
    """Exactly which rows, and exactly what each would become. Not a count: a
    list, so somebody can check it against the six uuids in the header."""
    # The two flags say which slot this row actually qualifies for, so the key
    # count printed is the real one. "at most N" would be true and useless: an
    # auditor comparing the printed count against the count after a run needs
    # the number that will actually appear.
    sql = f"""
SELECT uuid,
       COALESCE(JSON_UNQUOTE(JSON_EXTRACT(greetings,'$.welcome.value')),''),
       COALESCE(JSON_UNQUOTE(JSON_EXTRACT(greetings,'$.hold.value')),''),
       JSON_LENGTH(greetings),
       CASE WHEN ({WELCOME_WHERE}) THEN 1 ELSE 0 END,
       CASE WHEN ({HOLD_WHERE}) THEN 1 ELSE 0 END
  FROM users WHERE {ANY_WHERE} ORDER BY uuid;
"""
    out = run(sql, "rows")
    print("\n--- the rows that would change ---")
    if not out:
        print("  (none)")
        return
    for line in out.splitlines():
        uuid, welcome, hold, before, does_welcome, does_hold = line.split("\t")
        slots = []
        if does_welcome == "1":
            slots.append(f"welcome -> welcome_greeting ({welcome})")
        if does_hold == "1":
            slots.append(f"hold -> on_hold_music ({hold})")
        added = len(slots)
        print(f"  {uuid}  keys {before} -> {int(before) + added}  ({added} slot{'' if added == 1 else 's'})")
        for slot in slots:
            print(f"      {slot}")


def do_apply():
    """Back up and update, in ONE transaction.

    The backup is inside the transaction on purpose: if the backup cannot be
    written, nothing is updated, so there is never a changed row this script
    cannot undo.

    Two separate statements, one per slot, rather than one statement with a
    CASE. A single statement has to write SOMETHING to the other slot's key for
    every row, which means writing a JSON null under a key nobody asked for.
    Two statements each add exactly one key to exactly the rows that need it -
    proved read-only on 181: every affected row goes from 4 keys to 5.
    """
    sql = f"""
CREATE TABLE IF NOT EXISTS {BACKUP_TABLE} (
  user_uuid           VARCHAR(64) NOT NULL PRIMARY KEY,
  greetings_before    JSON NOT NULL,
  -- A CHECKSUM of `settings`, never the blob itself. `settings` holds
  -- voicemail_pin, and copying PINs into a second table to prove they were not
  -- touched would be a worse outcome than the risk it checks. The hash proves
  -- "unchanged" exactly as well and reveals nothing.
  settings_before_md5 CHAR(32) NULL,
  backed_up_at        DATETIME NOT NULL
) ENGINE=InnoDB;

START TRANSACTION;

-- INSERT IGNORE: a second run finds no rows anyway, and if it somehow did, the
-- FIRST backup is the one worth keeping.
INSERT IGNORE INTO {BACKUP_TABLE} (user_uuid, greetings_before, settings_before_md5, backed_up_at)
SELECT uuid, greetings, MD5(COALESCE(CAST(settings AS CHAR), '')), NOW() FROM users WHERE {ANY_WHERE};

UPDATE users
   SET greetings = JSON_SET(greetings,'$.welcome_greeting', JSON_EXTRACT(greetings,'$.welcome'))
 WHERE {WELCOME_WHERE};
SELECT 'welcome_rows_updated', ROW_COUNT();

UPDATE users
   SET greetings = JSON_SET(greetings,'$.on_hold_music', JSON_EXTRACT(greetings,'$.hold'))
 WHERE {HOLD_WHERE};
SELECT 'hold_rows_updated', ROW_COUNT();

COMMIT;

SELECT 'rows_backed_up', COUNT(*) FROM {BACKUP_TABLE};
"""
    print("\n--- applying ---")
    for line in run(sql, "apply").splitlines():
        if "\t" in line:
            name, value = line.split("\t")
            print(f"  {name:38} {value}")


def do_verify():
    """After the run, three things must hold: nothing is left to do, the copies
    are exact, and the two controls did not move."""
    sql = f"""
SELECT 'still_needing_work', COUNT(*) FROM users WHERE {ANY_WHERE}
UNION ALL SELECT 'backed_up_rows', COUNT(*) FROM {BACKUP_TABLE}
UNION ALL SELECT 'welcome_copies_that_are_not_exact', COUNT(*) FROM users u
  JOIN {BACKUP_TABLE} b ON b.user_uuid = u.uuid
 WHERE COALESCE(JSON_UNQUOTE(JSON_EXTRACT(b.greetings_before,'$.welcome.value')),'') <> ''
   AND NOT (JSON_EXTRACT(u.greetings,'$.welcome_greeting') = JSON_EXTRACT(u.greetings,'$.welcome'))
UNION ALL SELECT 'hold_copies_that_are_not_exact', COUNT(*) FROM users u
  JOIN {BACKUP_TABLE} b ON b.user_uuid = u.uuid
 WHERE COALESCE(JSON_UNQUOTE(JSON_EXTRACT(b.greetings_before,'$.hold.value')),'') <> ''
   AND NOT (JSON_EXTRACT(u.greetings,'$.on_hold_music') = JSON_EXTRACT(u.greetings,'$.hold'))
UNION ALL SELECT 'CONTROL_ring_tone_changed', COUNT(*) FROM users u
  JOIN {BACKUP_TABLE} b ON b.user_uuid = u.uuid
 WHERE NOT (JSON_EXTRACT(u.greetings,'$.ring_tone') <=> JSON_EXTRACT(b.greetings_before,'$.ring_tone'))
UNION ALL SELECT 'CONTROL_voicemail_changed', COUNT(*) FROM users u
  JOIN {BACKUP_TABLE} b ON b.user_uuid = u.uuid
 WHERE NOT (JSON_EXTRACT(u.greetings,'$.voicemail') <=> JSON_EXTRACT(b.greetings_before,'$.voicemail'))
UNION ALL SELECT 'CONTROL_short_welcome_changed', COUNT(*) FROM users u
  JOIN {BACKUP_TABLE} b ON b.user_uuid = u.uuid
 WHERE NOT (JSON_EXTRACT(u.greetings,'$.welcome') <=> JSON_EXTRACT(b.greetings_before,'$.welcome'))
-- The settings blob holds fourteen keys including voicemail_pin, and
-- international_calling, which is the only per-person key the switch itself
-- reads. This statement names only the `greetings` column, so settings cannot
-- change - but "cannot" is an argument and this is a measurement.
UNION ALL SELECT 'CONTROL_settings_blob_changed', COUNT(*) FROM users u
  JOIN {BACKUP_TABLE} b ON b.user_uuid = u.uuid
 WHERE b.settings_before_md5 IS NOT NULL
   AND MD5(COALESCE(CAST(u.settings AS CHAR), '')) <> b.settings_before_md5;
"""
    print("\n--- verifying ---")
    bad = 0
    for line in run(sql, "verify").splitlines():
        name, value = line.split("\t")
        print(f"  {name:38} {value}")
        if name != "backed_up_rows" and value != "0":
            bad += 1
    print("\n  VERIFIED: nothing left to do, every copy exact, controls unmoved."
          if bad == 0 else f"\n  FAILED: {bad} check(s) are not zero.")
    if bad:
        raise SystemExit(1)


def do_reverse():
    """Restore, then PROVE the restore by comparing bytes.

    The proof is the point. Restoring and printing "done" is not a reverse
    anybody has tested; counting the rows that do NOT match the backup, and
    failing when that count is not zero, is.
    """
    sql = f"""
START TRANSACTION;
UPDATE users u JOIN {BACKUP_TABLE} b ON b.user_uuid = u.uuid
   SET u.greetings = b.greetings_before;
SELECT 'rows_restored', ROW_COUNT();
COMMIT;

SELECT 'rows_not_matching_backup', COUNT(*) FROM users u
  JOIN {BACKUP_TABLE} b ON b.user_uuid = u.uuid
 WHERE NOT (u.greetings = b.greetings_before);
SELECT 'rows_needing_work_again', COUNT(*) FROM users WHERE {ANY_WHERE};
"""
    print("\n--- reversing ---")
    results = {}
    for line in run(sql, "reverse").splitlines():
        if "\t" not in line:
            continue
        name, value = line.split("\t")
        results[name] = value
        print(f"  {name:38} {value}")

    if results.get("rows_not_matching_backup") != "0":
        raise SystemExit("\n  FAILED: the restore does not match the backup. Do NOT re-apply.")
    print("\n  REVERSED, and checked: every restored row byte-matches its backup.")
    print(f"  `rows_needing_work_again` returning to its pre-apply value is the")
    print(f"  second proof - the data is back in the state that made the work")
    print(f"  necessary. The backup table {BACKUP_TABLE} is left in place; drop")
    print(f"  it by hand once somebody has looked.")


print(f"database: {DATABASE}   via: {MYSQL}")
if CHECK:
    print("mode: CHECK (the DEFAULT) - nothing will be written")
    counts("counts before")
    show_rows()
    print("\nNothing was written. Re-run with --apply to write.")
    print("NOTE: as committed, this migration has never been run anywhere.")
elif APPLY:
    print("mode: APPLY")
    counts("counts before")
    show_rows()
    do_apply()
    counts("counts after")
    print("\n`rows_needing_welcome`, `rows_needing_hold` and `rows_needing_either`")
    print("must all be 0 after. The two CONTROL counts must be unchanged.")
    print("Run --verify next.")
elif VERIFY:
    print("mode: VERIFY")
    do_verify()
elif REVERSE:
    print("mode: REVERSE")
    counts("counts before reversing")
    do_reverse()
    counts("counts after reversing")
