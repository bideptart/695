"""The mirror of D-PA4-1: a call metered first, found non-billable afterwards.

Measured on 104.194.8.181 on 22 September 2026: **113 ledger rows since 3
August across 11 companies** are for calls that `call_history` now says are not
billable - 72 later hidden as child legs, 41 later marked voicemail. Control:
6,107 ledger rows in the same window are still billable.

The live sequence, reproduced below:

  1. a call is ingested and metered normally
  2. cdr-ingest.py later decides that row was really a hidden child leg (the
     merge sets is_deleted='Y'), or marks it voicemail
  3. the ledger still holds the charge, and the allowance it consumed is still
     consumed

The ledger row is NEVER deleted. It becomes mode='voided' with a reason, and
any wallet debit it produced is reversed through the ordinary compensating-row
path.

Run on 215 against pa-test-pa4. Nothing here touches 104.194.8.181.
"""
import pytest

from conftest import run_script, TENANT_DB
import seed


def ledger(main):
    with main.cursor() as cur:
        cur.execute("select * from usage_meter order by id")
        return cur.fetchall()


def wallet(main):
    with main.cursor() as cur:
        cur.execute("select * from wallet_transaction order by id")
        return cur.fetchall()


def credits_of(main):
    with main.cursor() as cur:
        cur.execute("select credits from companies where uuid = %s", (seed.COMPANY,))
        return float(cur.fetchone()["credits"])


def hide_as_child_leg(tenant, call_id):
    """Step 2, exactly as cdr-ingest.py does it when a later merge decides the
    row was a ring/child leg."""
    with tenant.cursor() as cur:
        cur.execute("update call_history set is_deleted = 'Y' where id = %s", (call_id,))


def mark_voicemail(tenant, call_id):
    with tenant.cursor() as cur:
        cur.execute("update call_history set is_voicemail = 1 where id = %s", (call_id,))


@pytest.fixture(autouse=True)
def _seed(request):
    """Seed whichever database fixture the test asked for."""
    for name in ("migrated", "db"):
        if name in request.fixturenames:
            db = request.getfixturevalue(name)
            seed.seed_main(db["main"], TENANT_DB)
            return db
    return None


def metered_call(db, destination="447700900123", billsec=60, minutes_ago=30, uuid="cdr-v1"):
    call_id = seed.add_call(db["tenant"], direction="Outbound", destination=destination,
                            billsec=billsec, minutes_ago=minutes_ago, uuid=uuid)
    # A second call keeps the watermark above the first, as on a live system.
    seed.add_call(db["tenant"], direction="Outbound", destination="15551230000",
                  billsec=30, minutes_ago=1, uuid=uuid + "-next")
    assert run_script("usage-meter.py", "--apply").returncode == 0
    return call_id


# ------------------------------------------------------------------- the proof
@pytest.mark.parametrize("make_non_billable,expected_reason", [
    (hide_as_child_leg, "hidden_child_leg"),
    (mark_voicemail, "voicemail"),
])
def test_a_call_that_stops_being_billable_is_voided_not_deleted(
        migrated, make_non_billable, expected_reason):
    call_id = metered_call(migrated)
    before = ledger(migrated["main"])
    assert len(before) == 2
    assert all(r["mode"] == "report" for r in before)

    make_non_billable(migrated["tenant"], call_id)

    proc = run_script("usage-meter.py", "--apply")
    assert proc.returncode == 0, proc.stdout + proc.stderr

    after = ledger(migrated["main"])
    assert len(after) == len(before), "a ledger row was DELETED - it must only ever be voided"
    voided = [r for r in after if r["mode"] == "voided"]
    assert len(voided) == 1, f"expected exactly one voided row:\n{proc.stdout}"
    assert int(voided[0]["call_history_id"]) == call_id
    assert voided[0]["void_reason"] == expected_reason
    assert voided[0]["voided_at"] is not None
    assert voided[0]["would_charge"] is not None, "the original figure must be preserved"
    assert expected_reason in proc.stdout


def test_control_a_still_billable_call_is_not_voided(migrated):
    """The control. If the sweep voided everything it looked at, the test above
    would pass for the wrong reason."""
    metered_call(migrated)
    assert run_script("usage-meter.py", "--apply").returncode == 0
    rows = ledger(migrated["main"])
    assert len(rows) == 2
    assert [r["mode"] for r in rows] == ["report", "report"], \
        "a call that is still perfectly billable was voided"
    assert all(r["void_reason"] is None for r in rows)


def test_a_voided_call_that_becomes_billable_again_is_restored(migrated):
    """Symmetry. A merge can hide a row and a later merge can bring it back."""
    call_id = metered_call(migrated)
    hide_as_child_leg(migrated["tenant"], call_id)
    assert run_script("usage-meter.py", "--apply").returncode == 0
    assert [r["mode"] for r in ledger(migrated["main"]) if int(r["call_history_id"]) == call_id] \
        == ["voided"]

    with migrated["tenant"].cursor() as cur:
        cur.execute("update call_history set is_deleted = 'N' where id = %s", (call_id,))
    assert run_script("usage-meter.py", "--apply").returncode == 0
    row = [r for r in ledger(migrated["main"]) if int(r["call_history_id"]) == call_id][0]
    assert row["mode"] == "report", "a call that became billable again stayed voided"
    assert row["void_reason"] is None


def test_voiding_is_idempotent(migrated):
    call_id = metered_call(migrated)
    hide_as_child_leg(migrated["tenant"], call_id)
    assert run_script("usage-meter.py", "--apply").returncode == 0
    first = ledger(migrated["main"])
    for _ in range(3):
        assert run_script("usage-meter.py", "--apply").returncode == 0
    assert ledger(migrated["main"]) == first, "a repeat run changed an already-voided row"


def test_a_voided_call_gives_its_allowance_back(migrated):
    """The 113 live rows are all allowance-covered, so this is where they bite:
    a voided call must stop consuming the customer's minutes."""
    seed.add_call(migrated["tenant"], direction="Outbound", destination="15551234567",
                  billsec=120, minutes_ago=30, uuid="cdr-dom")
    seed.add_call(migrated["tenant"], direction="Outbound", destination="15559990000",
                  billsec=30, minutes_ago=1, uuid="cdr-dom-next")
    assert run_script("usage-meter.py", "--apply").returncode == 0
    rows = ledger(migrated["main"])
    domestic = [r for r in rows if r["klass"] == "DOMESTIC"]
    assert domestic, "the fixture did not produce a covered call"
    consumed = sum(float(r["covered_min"]) for r in domestic)
    assert consumed > 0

    hide_as_child_leg(migrated["tenant"], int(domestic[0]["call_history_id"]))
    assert run_script("usage-meter.py", "--apply").returncode == 0

    with migrated["main"].cursor() as cur:
        cur.execute("select coalesce(sum(covered_min),0) as used from usage_meter "
                    "where mode <> 'voided' and klass in ('DOMESTIC','CAMPAIGN','POOL')")
        still_consumed = float(cur.fetchone()["used"])
    assert still_consumed < consumed, \
        "a voided call is still eating the customer's allowance"


# ------------------------------------------------------- the money comes back
def test_a_debit_for_a_voided_call_is_reversed_exactly_once(migrated):
    call_id = metered_call(migrated, destination="447700900123")
    seed.insert(migrated["main"], "company_billing_mode", company_uuid=seed.COMPANY,
                mode="charge", enabled_by="admin-one", approved_by="admin-two")
    with migrated["main"].cursor() as cur:
        cur.execute("update companies set credits = '10.0000' where uuid = %s", (seed.COMPANY,))

    assert run_script("charge-ledger.py", "--apply", "--by", "admin-one").returncode == 0
    charged = credits_of(migrated["main"])
    assert charged == pytest.approx(9.8000), "the international call should have debited 0.2000"
    assert len(wallet(migrated["main"])) == 1

    # The call turns out to have been a child leg all along.
    hide_as_child_leg(migrated["tenant"], call_id)
    assert run_script("usage-meter.py", "--apply").returncode == 0

    proc = run_script("charge-ledger.py", "--apply", "--by", "admin-one")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert "no longer billable" in proc.stdout, proc.stdout

    entries = wallet(migrated["main"])
    assert len(entries) == 2, "the reversal must be a NEW row, never an edit"
    assert entries[1]["kind"] == "reversal"
    assert entries[1]["amount_micros"] == 200000
    assert "hidden_child_leg" in entries[1]["reason"]
    assert credits_of(migrated["main"]) == pytest.approx(10.0000), "the money did not come back"

    row = [r for r in ledger(migrated["main"]) if int(r["call_history_id"]) == call_id][0]
    assert row["mode"] == "voided", "the reversal must not make the call real again"

    # CONTROL: running it again must not refund twice.
    assert run_script("charge-ledger.py", "--apply", "--by", "admin-one").returncode == 0
    assert len(wallet(migrated["main"])) == 2
    assert credits_of(migrated["main"]) == pytest.approx(10.0000)


def test_control_a_debit_for_a_still_billable_call_is_not_reversed(migrated):
    metered_call(migrated, destination="447700900123")
    seed.insert(migrated["main"], "company_billing_mode", company_uuid=seed.COMPANY,
                mode="charge", enabled_by="admin-one", approved_by="admin-two")
    with migrated["main"].cursor() as cur:
        cur.execute("update companies set credits = '10.0000' where uuid = %s", (seed.COMPANY,))
    assert run_script("charge-ledger.py", "--apply", "--by", "admin-one").returncode == 0
    after_charge = credits_of(migrated["main"])

    assert run_script("usage-meter.py", "--apply").returncode == 0
    assert run_script("charge-ledger.py", "--apply", "--by", "admin-one").returncode == 0
    assert credits_of(migrated["main"]) == after_charge, \
        "a perfectly good debit was refunded"
    assert len(wallet(migrated["main"])) == 1


def test_a_voided_row_is_never_charged_in_the_first_place(migrated):
    call_id = metered_call(migrated, destination="447700900123")
    hide_as_child_leg(migrated["tenant"], call_id)
    assert run_script("usage-meter.py", "--apply").returncode == 0
    seed.insert(migrated["main"], "company_billing_mode", company_uuid=seed.COMPANY,
                mode="charge", enabled_by="admin-one", approved_by="admin-two")
    before = credits_of(migrated["main"])
    assert run_script("charge-ledger.py", "--apply", "--by", "admin-one").returncode == 0
    assert credits_of(migrated["main"]) == before, "a voided call was charged for"
    assert wallet(migrated["main"]) == ()


def test_the_meter_stands_down_before_the_void_migration(db):
    """Without schema/005 the sweep must not run, and must not crash."""
    call_id = metered_call(db)
    hide_as_child_leg(db["tenant"], call_id)
    proc = run_script("usage-meter.py", "--apply")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert all(r["mode"] == "report" for r in ledger(db["main"]))
