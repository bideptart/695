"""D-PA4-11: a soft-deleted company's calls must still be metered.

`usage-meter.py:504` used to select `where ... deleted_at is null`, so a
soft-deleted company's tenant database was never even read. Measured on
104.194.8.181, 22 Sep 2026: 4 companies soft-deleted 2026-09-08, 35 real
billable outbound calls since 3 Aug, never metered, never would be. A call
that happened is a call that happened, whether or not the company was later
deleted.

Three things fixed here, each with its own proof below:
  1. a soft-deleted company's calls ARE metered, once schema/006 has run
  2. a call placed AFTER the deletion is flagged (company_deleted_at is set
     and start_stamp > company_deleted_at) - a finding for the switch lane,
     not a reason to drop the row
  3. a soft-deleted company whose plan or rate card is itself gone gets
     UNRATED rows with a reason, never a guessed rate

Run on 215 against pa-test-pa4b. Nothing here touches 104.194.8.181.
"""
import datetime

import pytest

from conftest import run_script, run_sql_file, TENANT_DB, ROOT
import seed

# The company's own deleted_at. Calls before this are pre-deletion, calls
# after are the "a deleted company placed a call" finding.
DELETED_AT = datetime.datetime(2026, 9, 8, 12, 0, 0)

NO_OUTBOUND_PLAN = "35353535-3535-3535-3535-353535353535"
MISSING_PLAN = "39393939-3939-3939-3939-393939393939"   # a plan_uuid with no row in `plans` at all


def ledger(main):
    with main.cursor() as cur:
        cur.execute("select * from usage_meter order by call_history_id")
        return {int(r["call_history_id"]): r for r in cur.fetchall()}


def snapshots(main, **where):
    clause = " and ".join(f"{k} = %s" for k in where) or "1=1"
    with main.cursor() as cur:
        cur.execute(f"select * from usage_meter_rating_snapshots where {clause}", list(where.values()))
        return cur.fetchall()


def soft_delete(main, company_uuid=None, when=DELETED_AT):
    with main.cursor() as cur:
        cur.execute("update companies set deleted_at = %s where uuid = %s",
                    (when, company_uuid or seed.COMPANY))


def set_plan(main, plan_uuid, company_uuid=None):
    with main.cursor() as cur:
        cur.execute("update companies set plan_uuid = %s where uuid = %s",
                    (plan_uuid, company_uuid or seed.COMPANY))


def insert_no_outbound_plan(main):
    """A real plan row that has lost its outbound rate card - not a dangling
    plan_uuid, a plan with nothing to rate against."""
    seed.insert(main, "plans", uuid=NO_OUTBOUND_PLAN, plan_name="No outbound card",
                product_line="BUSINESS", outbound_ratecard_uuid=None,
                inbound_ratecard_uuid=None, sms_rate_card_uuid=seed.SMS_CARD,
                call_countries='["US"]', status="A", intl_pool_minutes=0)


def two_calls_before_and_after_deletion(tenant):
    """Two calls well before DELETED_AT (2026-09-08 12:00) and two well after,
    all relative to seed.add_call's fixed base of 2026-09-10 12:00."""
    before = [
        seed.add_call(tenant, direction="Outbound", destination="15551234567",
                     billsec=65, minutes_ago=4000, uuid="cdr-before-1"),   # 2026-09-07 17:20
        seed.add_call(tenant, direction="Outbound", destination="15559876543",
                     billsec=60, minutes_ago=3500, uuid="cdr-before-2"),   # 2026-09-08 03:20
    ]
    after = [
        seed.add_call(tenant, direction="Outbound", destination="442071234567",
                     billsec=125, minutes_ago=120, uuid="cdr-after-1"),    # 2026-09-10 10:00
        seed.add_call(tenant, direction="Outbound", destination="15551112222",
                     billsec=40, minutes_ago=60, uuid="cdr-after-2"),      # 2026-09-10 11:00
    ]
    return before, after


# --------------------------------------------------------------------- the proof
def test_a_deleted_company_mid_period_is_metered_and_the_late_calls_are_flagged(migrated):
    """The fixture reproducing the live situation: a company deleted mid-period,
    calls before and after deletion. All four must be metered; only the two
    after deletion are flagged."""
    seed.seed_main(migrated["main"], TENANT_DB)
    before, after = two_calls_before_and_after_deletion(migrated["tenant"])
    soft_delete(migrated["main"])

    proc = run_script("usage-meter.py", "--apply")
    assert proc.returncode == 0, proc.stdout + proc.stderr

    rows = ledger(migrated["main"])
    assert set(rows) == set(before + after), (
        f"a soft-deleted company's calls must all be metered once schema/006 has run.\n{proc.stdout}")
    for call_id in before + after:
        assert rows[call_id]["mode"] == "report"
        assert rows[call_id]["company_deleted_at"] == DELETED_AT, \
            "every row of a deleted company must carry that company's deleted_at"

    for call_id in before:
        assert rows[call_id]["start_stamp"] <= DELETED_AT
    for call_id in after:
        assert rows[call_id]["start_stamp"] > DELETED_AT, \
            "these calls were placed after deletion - the whole point of the fixture"

    assert "2 call(s) placed AFTER this company was deleted" in proc.stdout
    assert "flagged for the switch lane, D-PA4-11" in proc.stdout


def test_control_pre_migration_reproduces_the_old_omission(db):
    """CONTROL. Without schema/006 (the `db` fixture applies no migrations),
    the fix must not fire: a soft-deleted company is skipped exactly as it was
    before this change - the old bug, reproduced on demand."""
    seed.seed_main(db["main"], TENANT_DB)
    before, after = two_calls_before_and_after_deletion(db["tenant"])
    soft_delete(db["main"])

    proc = run_script("usage-meter.py", "--apply")
    assert proc.returncode == 0, proc.stdout + proc.stderr

    # usage_meter is created by LEDGER_DDL on first --apply, but the company
    # was never read into a ledger row - table exists, company's calls do not.
    rows = ledger(db["main"])
    assert not (set(before + after) & set(rows)), (
        "with company_deleted_at not yet a column, a deleted company's calls "
        f"must stay unmetered - same as production today.\n{proc.stdout}")


def test_control_a_non_deleted_company_in_the_same_run_is_unaffected(migrated):
    """A live company processed in the same tick as a deleted one must be rated
    exactly as before: no company_deleted_at, nothing flagged."""
    seed.seed_main(migrated["main"], TENANT_DB)
    live_call = seed.add_call(migrated["tenant"], direction="Outbound", destination="15551234567",
                              billsec=65, minutes_ago=30, uuid="cdr-live")

    assert run_script("usage-meter.py", "--apply").returncode == 0
    rows = ledger(migrated["main"])
    assert rows[live_call]["company_deleted_at"] is None
    assert rows[live_call]["mode"] == "report"
    assert rows[live_call]["klass"] == "DOMESTIC"
    assert float(rows[live_call]["rate"]) == 0.0100


# ------------------------------------------------------- plan/rate card gone
def test_deleted_company_with_no_plan_row_is_unrated_with_a_reason(migrated):
    """The plan_uuid itself points nowhere. Never guess a rate: UNRATED, with
    the reason recorded in the rating evidence, not silence."""
    seed.seed_main(migrated["main"], TENANT_DB)
    call_id = seed.add_call(migrated["tenant"], direction="Outbound", destination="15551234567",
                            billsec=65, minutes_ago=60, uuid="cdr-plan-gone")
    set_plan(migrated["main"], MISSING_PLAN)
    soft_delete(migrated["main"])

    proc = run_script("usage-meter.py", "--apply")
    assert proc.returncode == 0, proc.stdout + proc.stderr

    rows = ledger(migrated["main"])
    assert call_id in rows, "the call must still be metered, just UNRATED"
    row = rows[call_id]
    assert row["klass"] == "UNRATED"
    assert row["rate"] is None
    assert row["would_charge"] is None
    assert "plan gone" in proc.stdout

    ev = snapshots(migrated["main"], call_history_id=call_id)
    assert len(ev) == 1
    import json
    assert json.loads(ev[0]["snapshot_json"])["unrated_reason"] == "plan_gone"


def test_deleted_company_with_no_outbound_ratecard_is_unrated_with_a_reason(migrated):
    """The plan row exists but its outbound rate card is gone. Same outcome:
    UNRATED, never a guessed rate, reason recorded."""
    seed.seed_main(migrated["main"], TENANT_DB)
    insert_no_outbound_plan(migrated["main"])
    call_id = seed.add_call(migrated["tenant"], direction="Outbound", destination="15551234567",
                            billsec=65, minutes_ago=60, uuid="cdr-ratecard-gone")
    set_plan(migrated["main"], NO_OUTBOUND_PLAN)
    soft_delete(migrated["main"])

    proc = run_script("usage-meter.py", "--apply")
    assert proc.returncode == 0, proc.stdout + proc.stderr

    rows = ledger(migrated["main"])
    assert call_id in rows
    row = rows[call_id]
    assert row["klass"] == "UNRATED"
    assert row["rate"] is None
    assert row["would_charge"] is None
    assert "ratecard gone" in proc.stdout

    ev = snapshots(migrated["main"], call_history_id=call_id)
    assert len(ev) == 1
    import json
    assert json.loads(ev[0]["snapshot_json"])["unrated_reason"] == "ratecard_gone"


def test_control_a_live_company_with_no_plan_row_is_still_skipped_not_unrated(migrated):
    """CONTROL on the plan_gone branch: a company that is NOT deleted and has a
    dangling plan_uuid keeps today's behaviour exactly - skipped, not UNRATED.
    unrated_reason only ever applies to a deleted company."""
    seed.seed_main(migrated["main"], TENANT_DB)
    seed.add_call(migrated["tenant"], direction="Outbound", destination="15551234567",
                 billsec=65, minutes_ago=60, uuid="cdr-live-plan-gone")
    set_plan(migrated["main"], MISSING_PLAN)
    # deliberately NOT soft-deleted

    assert run_script("usage-meter.py", "--apply").returncode == 0
    rows = ledger(migrated["main"])
    assert not rows, "a live company with no plan row must still be skipped entirely, unchanged"
