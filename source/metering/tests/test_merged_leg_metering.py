"""D-PA4-1: a call merged after the watermark passed it must still be metered.

The audit found this and it is money. It is NOT something this lane introduced -
`git show <first-commit>:usage-meter.py` has the same mark and the same
predicates, so it is the behaviour of the script running on 181 right now.

THE EXACT LIVE SEQUENCE, reproduced here:

  1. FreeSWITCH writes one .cdr.xml per LEG. The first leg of a call arrives
     alone. cdr-ingest.py cannot yet see its sibling, decides it looks like a
     child/ring leg, and inserts it HIDDEN - is_deleted='Y'.
  2. Another, unrelated call is ingested and metered normally. The meter's
     watermark advances past the hidden row's id.
  3. The sibling leg finally arrives. cdr-ingest.py merges the pair, writing the
     real direction and billsec onto the hidden row (MERGE_COLS) and flipping
     is_deleted back to 'N' (the merge UPDATE).

The row is now a billable call sitting BELOW the watermark. A forward-only scan
never looks at it again.

Run on 215 against pa-test-pa4. Nothing here touches 104.194.8.181.
"""
import pytest

from conftest import run_script, TENANT_DB
import seed


def metered_ids(main):
    with main.cursor() as cur:
        cur.execute("select call_history_id from usage_meter where direction = 'Outbound' "
                    "order by call_history_id")
        return [int(r["call_history_id"]) for r in cur.fetchall()]


def insert_hidden_leg(tenant, uuid):
    """Step 1: a first-arriving leg, inserted hidden and not yet billable.

    This is what cdr-ingest.py does at its solo-insert path when is_child_leg()
    is true: the row exists so nothing is lost, but it is outside the meter's
    filter."""
    return seed.insert(tenant, "call_history", xml_cdr_uuid=uuid, accountcode=seed.COMPANY,
                       direction="Outbound", destination_number="447700900123",
                       caller_id_number="15550001111", billsec=0, duration=0,
                       start_stamp="2026-09-10 11:00:00", status="ANSWER",
                       is_deleted="Y", is_voicemail=0)


def apply_merge(tenant, row_id, billsec=60):
    """Step 3: the merge UPDATE, written exactly as cdr-ingest.py writes it.

    MERGE_COLS carries direction and billsec, and the merge statement sets
    is_deleted in the same UPDATE. That combination is what moves a row INTO the
    meter's filter after the mark has gone past it."""
    with tenant.cursor() as cur:
        cur.execute("update call_history set direction = %s, billsec = %s, duration = %s, "
                    "is_deleted = 'N', answer_stamp = start_stamp, hangup_cause = 'NORMAL_CLEARING' "
                    "where id = %s",
                    ("Outbound", billsec, billsec + 2, row_id))


@pytest.fixture()
def merged_fixture(db):
    seed.seed_main(db["main"], TENANT_DB)
    return db


def test_a_leg_merged_after_the_mark_is_still_metered(merged_fixture):
    """The proof. Reproduces the live sequence step by step."""
    tenant, main = merged_fixture["tenant"], merged_fixture["main"]

    hidden_id = insert_hidden_leg(tenant, "cdr-partial-leg")
    later_id = seed.add_call(tenant, direction="Outbound", destination="447700900999",
                             billsec=60, minutes_ago=5, uuid="cdr-later")
    assert hidden_id < later_id, "the hidden leg must have the lower id for this to be the real case"

    # Step 2: the meter runs. It can only see the later call; the mark goes past
    # the hidden row.
    assert run_script("usage-meter.py", "--apply").returncode == 0
    assert metered_ids(main) == [later_id], "the hidden leg should not be metered yet"

    # Step 3: the sibling arrives and the pair merges.
    apply_merge(tenant, hidden_id)

    proc = run_script("usage-meter.py", "--apply")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert metered_ids(main) == [hidden_id, later_id], (
        f"the merged call was never metered - this is the live money defect.\n{proc.stdout}")
    assert "became billable after the mark passed them" in proc.stdout, \
        "the run must say out loud that it picked up a late merge"


def test_control_the_same_call_unmerged_is_still_not_metered(merged_fixture):
    """CONTROL. The re-check must not sweep up rows that are genuinely not
    billable - otherwise the test above passes for the wrong reason."""
    tenant, main = merged_fixture["tenant"], merged_fixture["main"]
    hidden_id = insert_hidden_leg(tenant, "cdr-partial-leg")
    later_id = seed.add_call(tenant, direction="Outbound", destination="447700900999",
                             billsec=60, minutes_ago=5, uuid="cdr-later")
    assert run_script("usage-meter.py", "--apply").returncode == 0
    # No merge this time.
    assert run_script("usage-meter.py", "--apply").returncode == 0
    assert metered_ids(main) == [later_id], "a still-hidden leg must stay unmetered"


def test_a_merged_call_is_not_metered_twice(merged_fixture):
    """The re-check runs on every tick. It must never charge the same call
    again on the next one."""
    tenant, main = merged_fixture["tenant"], merged_fixture["main"]
    hidden_id = insert_hidden_leg(tenant, "cdr-partial-leg")
    seed.add_call(tenant, direction="Outbound", destination="447700900999",
                  billsec=60, minutes_ago=5, uuid="cdr-later")
    assert run_script("usage-meter.py", "--apply").returncode == 0
    apply_merge(tenant, hidden_id)
    assert run_script("usage-meter.py", "--apply").returncode == 0
    first = metered_ids(main)
    with main.cursor() as cur:
        cur.execute("select id, would_charge from usage_meter order by id")
        ledger_first = cur.fetchall()

    for _ in range(3):
        assert run_script("usage-meter.py", "--apply").returncode == 0
    assert metered_ids(main) == first, "the re-check metered a call twice"
    with main.cursor() as cur:
        cur.execute("select id, would_charge from usage_meter order by id")
        assert cur.fetchall() == ledger_first, "a figure already in the ledger was changed"


def test_the_audit_reproduction_exactly(merged_fixture):
    """The audit's own three-row reproduction, asserted row by row.

        id 7  hidden, later merged  -> must be metered
        id 8  visible               -> metered
        id 9  CONTROL, same shape   -> metered
    """
    tenant, main = merged_fixture["tenant"], merged_fixture["main"]
    seven = insert_hidden_leg(tenant, "cdr-seven")
    eight = seed.add_call(tenant, direction="Outbound", destination="447700900888",
                          billsec=60, minutes_ago=4, uuid="cdr-eight")
    assert run_script("usage-meter.py", "--apply").returncode == 0

    apply_merge(tenant, seven)
    nine = seed.add_call(tenant, direction="Outbound", destination="447700900777",
                         billsec=60, minutes_ago=3, uuid="cdr-nine")

    assert run_script("usage-meter.py", "--apply").returncode == 0
    assert metered_ids(main) == [seven, eight, nine], (
        "all three must be metered; the audit measured id 7 as never metered, never will be")


def test_the_recheck_window_is_bounded(merged_fixture, monkeypatch):
    """A merge older than the window is NOT swept up, on purpose: the
    alternative is rescanning every call a tenant has ever made, every 60
    seconds. The bound is stated rather than hidden."""
    tenant, main = merged_fixture["tenant"], merged_fixture["main"]
    hidden_id = insert_hidden_leg(tenant, "cdr-old-partial")
    for n in range(6):
        seed.add_call(tenant, direction="Outbound", destination=f"447700900{n:03d}",
                      billsec=60, minutes_ago=n + 1, uuid=f"cdr-fill-{n}")
    assert run_script("usage-meter.py", "--apply").returncode == 0
    apply_merge(tenant, hidden_id)

    # A window of 2 cannot reach back past six newer calls.
    proc = run_script("usage-meter.py", "--apply", env={"METERING_RECHECK_WINDOW": "2"})
    assert proc.returncode == 0
    assert hidden_id not in metered_ids(main)

    # CONTROL: the default window does reach it.
    proc = run_script("usage-meter.py", "--apply")
    assert proc.returncode == 0
    assert hidden_id in metered_ids(main), "the default window failed to reach a recent merge"
