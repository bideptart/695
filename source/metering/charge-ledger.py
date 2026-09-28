#!/usr/bin/env python3
"""charge-ledger: turn would_charge into a real wallet debit. Stage 4.

THIS IS THE ONLY SCRIPT IN THIS REPOSITORY THAT MOVES MONEY. Everything else
writes a report. Read the four rules before changing anything here.

  1. PER COMPANY, NEVER GLOBALLY. A company is charged only if it has a row in
     `company_billing_mode` with mode='charge'. An absent row is 'report'.
     There is no global switch and no way to write one.
  2. TWO PEOPLE. That row must carry `enabled_by` and `approved_by`, and they
     must be DIFFERENT people. One administrator cannot switch a customer from
     shadow billing to real billing alone. A company whose row fails that test
     is refused, loudly, and the run continues with the others.
  3. IDEMPOTENT ON THE LEDGER ROW. Each debit carries the idempotency key
     `usage:<usage_meter.id>`, UNIQUE in `wallet_transaction`. The debit and the
     decrement of `companies.credits` happen in ONE transaction. Replaying the
     whole run moves nothing.
  4. NEVER SILENT. `--apply` is required, exactly as the other scripts require
     it. Without it this prints what it would do and writes nothing.

Negative balances. A debit that takes a wallet below zero IS APPLIED, and the
company is named in the run summary. The meter's job is to record what was
used; refusing the NEXT call is the switch's job, through
`companies.service_status`, which the switch lane owns. Silently not charging
for a call that happened would make the ledger lie.

Reversals. A debit is never edited or deleted. A mistake is corrected by a
compensating row:

    ./charge-ledger.py --reverse <usage_meter_id> --reason "why" --apply

which writes a `reversal` keyed `reversal:usage:<id>`, credits the wallet back
by exactly the amount debited, and is itself idempotent.

Usage:
    ./charge-ledger.py [--apply] [--company <uuid>]
    ./charge-ledger.py --reverse <usage_meter_id> --reason "..." [--apply]
"""
import os
import sys

import pymysql

import metering_lock

ENV_FILE = os.environ.get("METERING_ENV_FILE", "/var/www/prod/default-api/.env")
BATCH = 2000
MICROS = 1_000_000
DEBIT = "usage_debit"
REVERSAL = "reversal"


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
    return pymysql.connect(
        host=env["DB_HOST"], port=int(env.get("DB_PORT") or 3306),
        user=env["DB_USER"], password=env["DB_PASSWORD"],
        database=db or env["DB_NAME"], charset="utf8mb4",
        cursorclass=pymysql.cursors.DictCursor, autocommit=True,
    )


# ------------------------------------------------------------------- pure logic
def to_micros(amount):
    return int(round(float(amount or 0) * MICROS))


def usage_key(usage_meter_id):
    return f"usage:{int(usage_meter_id)}"


def reversal_key(usage_meter_id):
    return f"reversal:usage:{int(usage_meter_id)}"


def two_person_ok(mode_row):
    """Two DIFFERENT named people, or this company is not charged.

    An empty string is not a person, and the same person twice is one person."""
    if not mode_row:
        return False, "no company_billing_mode row (an absent row means report)"
    if str(mode_row.get("mode") or "report") != "charge":
        return False, "mode is not 'charge'"
    enabled = str(mode_row.get("enabled_by") or "").strip()
    approved = str(mode_row.get("approved_by") or "").strip()
    if not enabled or not approved:
        return False, "enabled_by and approved_by must both be set (two-person)"
    if enabled == approved:
        return False, "enabled_by and approved_by are the same person (two-person)"
    return True, None


# ------------------------------------------------------------------- database
def column_exists(main, table, column):
    with main.cursor() as cur:
        cur.execute("select count(*) as n from information_schema.columns "
                    "where table_schema = database() and table_name = %s and column_name = %s",
                    (table, column))
        return int(cur.fetchone()["n"]) > 0


def table_exists(main, name):
    with main.cursor() as cur:
        cur.execute("select count(*) as n from information_schema.tables "
                    "where table_schema = database() and table_name = %s", (name,))
        return int(cur.fetchone()["n"]) > 0


def charge_one(main, company_uuid, usage_meter_id, amount_micros, created_by):
    """One debit: the ledger row and the wallet, in one transaction.

    Returns True if this call moved money, False if it had already been
    charged. The UNIQUE idempotency key is what makes a replay safe: the insert
    is refused, nothing is decremented, and the transaction commits empty."""
    main.begin()
    try:
        with main.cursor() as cur:
            cur.execute(
                "insert ignore into wallet_transaction "
                "(company_uuid, kind, amount_micros, currency, idempotency_key, ref, created_by) "
                "values (%s, %s, %s, 'USD', %s, %s, %s)",
                (company_uuid, DEBIT, -abs(amount_micros), usage_key(usage_meter_id),
                 str(usage_meter_id), created_by))
            if cur.rowcount != 1:
                # D-PA4-8. The debit already exists, so no money moves - but the
                # ledger's own mode column must still say what was charged, or it
                # is not a reliable record. Previously this returned here and left
                # mode='report' on a row that had in fact been debited.
                cur.execute("update usage_meter set mode = 'charged' where id = %s and mode <> 'charged'",
                            (usage_meter_id,))
                main.commit()
                return False
            cur.execute("update companies set credits = credits - %s where uuid = %s",
                        (abs(amount_micros) / MICROS, company_uuid))
            cur.execute("update usage_meter set mode = 'charged' where id = %s", (usage_meter_id,))
        main.commit()
        return True
    except Exception:
        main.rollback()
        raise


def reverse_one(main, usage_meter_id, reason, created_by, apply_):
    """Undo one debit with a compensating row. Never edits the original."""
    with main.cursor() as cur:
        cur.execute("select * from wallet_transaction where idempotency_key = %s",
                    (usage_key(usage_meter_id),))
        debit = cur.fetchone()
    if not debit:
        print(f"  usage_meter row {usage_meter_id} was never debited - nothing to reverse")
        return 1
    with main.cursor() as cur:
        cur.execute("select id from wallet_transaction where idempotency_key = %s",
                    (reversal_key(usage_meter_id),))
        if cur.fetchone():
            print(f"  usage_meter row {usage_meter_id} has already been reversed")
            return 0
    amount = abs(int(debit["amount_micros"]))
    print(f"  {'reversing' if apply_ else 'would reverse'} ${amount / MICROS:.4f} "
          f"to company {debit['company_uuid']}: {reason}")
    if not apply_:
        print("  DRY RUN - nothing written")
        return 0
    main.begin()
    try:
        with main.cursor() as cur:
            cur.execute(
                "insert into wallet_transaction "
                "(company_uuid, kind, amount_micros, currency, idempotency_key, ref, reason, created_by) "
                "values (%s, %s, %s, 'USD', %s, %s, %s, %s)",
                (debit["company_uuid"], REVERSAL, amount, reversal_key(usage_meter_id),
                 str(usage_meter_id), reason, created_by))
            cur.execute("update companies set credits = credits + %s where uuid = %s",
                        (amount / MICROS, debit["company_uuid"]))
            # A row voided because its call stopped being billable stays
            # voided - the reversal does not make the call real again.
            cur.execute("update usage_meter set mode = case when mode = 'voided' then 'voided' "
                        "else 'report' end where id = %s", (usage_meter_id,))
        main.commit()
        print("  reversed")
        return 0
    except Exception:
        main.rollback()
        raise


def reverse_voided(main, apply_, created_by):
    """Give back money debited for a call that turned out not to be billable.

    usage-meter.py marks such a row mode='voided' with a reason; it moves no
    money, because it is report-only. This is the script that owns the wallet,
    so the reversal happens here, through the SAME compensating-row path a
    manual --reverse uses. Nothing is edited or deleted.

    Idempotent: a voided row that already has a `reversal:usage:<id>` row is
    skipped, so running this on every tick gives the money back exactly once."""
    if not column_exists(main, "usage_meter", "void_reason"):
        return 0
    with main.cursor() as cur:
        cur.execute(
            "select m.id, m.void_reason, w.amount_micros, w.company_uuid "
            "  from usage_meter m "
            "  join wallet_transaction w on w.idempotency_key = concat('usage:', m.id) "
            " where m.mode = 'voided' "
            "   and not exists (select 1 from wallet_transaction r "
            "                    where r.idempotency_key = concat('reversal:usage:', m.id)) "
            " order by m.id limit %s", (BATCH,))
        rows = cur.fetchall()
    if not rows:
        return 0
    verb = "reversing" if apply_ else "would reverse"
    total = sum(abs(int(r["amount_micros"])) for r in rows)
    print(f"  {verb} {len(rows)} debit(s) for calls that are no longer billable, "
          f"${total / MICROS:.4f} in total")
    if not apply_:
        for r in rows:
            print(f"      usage_meter {r['id']}  {r['void_reason']}  "
                  f"${abs(int(r['amount_micros'])) / MICROS:.4f}")
        return 0
    done = 0
    for r in rows:
        reason = f"call no longer billable: {r['void_reason']}"
        if reverse_one(main, int(r["id"]), reason, created_by, True) == 0:
            done += 1
    return done


def run(main, apply_, only_company, created_by):
    for name in ("usage_meter", "company_billing_mode", "wallet_transaction"):
        if not table_exists(main, name):
            print(f"  {name} is not present - run schema/004-charging.up.sql first")
            return 1

    # Give money back first. A refund never waits on a charging switch: the
    # company may since have been moved back to report mode, and the debit
    # still has to be reversed.
    reversed_count = reverse_voided(main, apply_, created_by)
    if reversed_count:
        print(f"  reversed {reversed_count} debit(s) for voided calls")

    with main.cursor() as cur:
        cur.execute("select * from company_billing_mode where mode = 'charge'")
        modes = {r["company_uuid"]: r for r in cur.fetchall()}

    if only_company:
        modes = {k: v for k, v in modes.items() if k == only_company}
    if not modes:
        print("No company is in charge mode. Nothing to do.")
        print("  (an absent company_billing_mode row means 'report' - that is the default)")
        return 0

    allowed = {}
    for uuid, row in modes.items():
        ok, why = two_person_ok(row)
        if ok:
            allowed[uuid] = row
        else:
            print(f"  REFUSED {uuid}: {why}")
    if not allowed:
        print("No company passed the two-person check. Nothing charged.")
        return 0

    marks = ", ".join(["%s"] * len(allowed))
    with main.cursor() as cur:
        cur.execute(
            # usage_meter is utf8mb4_0900_ai_ci and companies is
            # utf8mb4_unicode_ci - measured on 181, and not something this
            # repository introduced. Joining them needs the collation said out
            # loud, or MySQL refuses with "Illegal mix of collations".
            f"select m.id, m.company_uuid, m.would_charge, c.credits "
            f"  from usage_meter m join companies c "
            f"    on c.uuid = m.company_uuid collate utf8mb4_unicode_ci "
            f" where m.company_uuid in ({marks}) and m.mode = 'report' "
            f"   and m.would_charge is not null and m.would_charge > 0 "
            f" order by m.id limit %s", list(allowed.keys()) + [BATCH])
        rows = cur.fetchall()

    charged = 0
    already = 0
    totals = {}
    for r in rows:
        amount = to_micros(r["would_charge"])
        if amount <= 0:
            continue
        if apply_:
            moved = charge_one(main, r["company_uuid"], r["id"], amount, created_by)
            charged += 1 if moved else 0
            already += 0 if moved else 1
        else:
            charged += 1
        totals[r["company_uuid"]] = totals.get(r["company_uuid"], 0) + amount

    verb = "DEBITED" if apply_ else "WOULD DEBIT"
    print(f"{verb} {charged} usage rows ({already} were already charged - replay moved nothing)")
    for uuid, amount in sorted(totals.items()):
        with main.cursor() as cur:
            cur.execute("select credits from companies where uuid = %s", (uuid,))
            balance = (cur.fetchone() or {}).get("credits")
        flag = ""
        if balance is not None and float(balance) < 0:
            flag = "   *** NEGATIVE BALANCE - the switch lane refuses the next call ***"
        print(f"  {uuid}  ${amount / MICROS:.4f}   balance now {balance}{flag}")
    if not apply_:
        print("  DRY RUN - nothing written, no wallet moved")
    return 0


def main():
    argv = sys.argv[1:]
    apply_ = "--apply" in argv
    created_by = _arg(argv, "--by")
    if "--reverse" in argv:
        usage_meter_id = _arg(argv, "--reverse")
        reason = _arg(argv, "--reason")
        if not usage_meter_id or not reason:
            print("--reverse <usage_meter_id> requires --reason \"why\"")
            return 2
        env = load_env(ENV_FILE)
        conn = connect(env)
        try:
            return reverse_one(conn, int(usage_meter_id), reason, created_by, apply_)
        finally:
            conn.close()

    env = load_env(ENV_FILE)
    with metering_lock.single_instance(
            "charge-ledger", on_busy="Another charge run is in progress; this tick was skipped") as mine:
        if not mine:
            return 0
        conn = connect(env)
        try:
            return run(conn, apply_, _arg(argv, "--company"), created_by)
        finally:
            conn.close()


def _arg(argv, flag):
    if flag in argv:
        index = argv.index(flag) + 1
        if index < len(argv):
            return argv[index]
    return None


if __name__ == "__main__":
    sys.exit(main() or 0)
