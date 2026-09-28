"""Pack W3.4, with its control.

    Proof.   One inbound call and one SMS each produce exactly one ledger row
             with a rate, an allowance decision and a snapshot.
    Control. Re-run the meter: no duplicate rows (idempotency holds).

Run on 215 (134.119.214.215) against the throwaway container pa-test-pa4.
Nothing here touches 104.194.8.181.
"""
import json
import os

import pytest

from conftest import run_script, ROOT, TENANT_DB
import seed
import usage_meter_extras as extras
import message_sources


def message_fixture(tmp_path, events):
    path = tmp_path / "messages.json"
    path.write_text(json.dumps({TENANT_DB: events}, default=str))
    os.environ["METERING_MESSAGE_FIXTURE"] = str(path)
    return str(path)


def one_sms(source_id="6500000000000000000000a1", units=1, service="SMS",
            destination="15557654321", delivered=True):
    return {"source_id": source_id, "service": service, "direction": "Outbound",
            "destination": destination, "units": units,
            "created_at": "2026-09-10 11:00:00", "delivered": delivered}


def ledger(main, **where):
    clause = " and ".join(f"{k} = %s" for k in where) or "1=1"
    with main.cursor() as cur:
        cur.execute(f"select * from usage_meter where {clause} order by id", list(where.values()))
        return cur.fetchall()


def snapshots(main, **where):
    clause = " and ".join(f"{k} = %s" for k in where) or "1=1"
    with main.cursor() as cur:
        cur.execute(f"select * from usage_meter_rating_snapshots where {clause}", list(where.values()))
        return cur.fetchall()


# --------------------------------------------------------------------- the proof
def test_one_inbound_call_and_one_sms_each_produce_one_rated_row(migrated, tmp_path):
    seed.seed_main(migrated["main"], TENANT_DB, tollfree_seconds=0, free_sms=0)
    seed.add_call(migrated["tenant"], direction="Inbound", destination="15551234567",
                  caller="15559998888", billsec=65, minutes_ago=30)
    message_fixture(tmp_path, [one_sms()])

    proc = run_script("usage-meter.py", "--apply")
    assert proc.returncode == 0, proc.stdout + proc.stderr

    inbound = ledger(migrated["main"], service="CALL", direction="Inbound")
    assert len(inbound) == 1, f"expected one inbound row, got {len(inbound)}: {inbound}"
    row = inbound[0]
    assert row["klass"] == extras.INBOUND_DID
    assert float(row["rate"]) == 0.0050, "the inbound card's rate was not applied"
    assert float(row["minutes"]) == 2.00, "65s on a 60s block is two whole minutes"
    assert float(row["would_charge"]) == 0.0100, "2 minutes at 0.0050 is 0.0100"
    assert float(row["covered_min"]) == 0.0, "no toll-free allowance was configured"

    sms = ledger(migrated["main"], service="SMS")
    assert len(sms) == 1, f"expected one SMS row, got {len(sms)}: {sms}"
    m = sms[0]
    assert m["klass"] == extras.MESSAGE_RATED
    assert float(m["rate"]) == 0.0080
    assert float(m["would_charge"]) == 0.0080, "one segment at 0.0080"
    assert float(m["covered_units"]) == 0.0, "the plan had no free messages"
    assert m["call_history_id"] is None, "a message has no call_history id"
    assert m["source_id"] == "6500000000000000000000a1"

    # Every new row carries evidence, like every old one.
    assert len(snapshots(migrated["main"], service="CALL", source_id=str(row["source_id"]))) == 1
    assert len(snapshots(migrated["main"], service="SMS", source_id=m["source_id"])) == 1
    evidence = snapshots(migrated["main"], service="SMS")[0]
    assert len(evidence["snapshot_sha256"]) == 64
    body = json.loads(evidence["snapshot_json"])
    assert body["matched_rate"]["rate"] is not None, "the snapshot must name the rate it used"


# --------------------------------------------------------------------- the control
def test_control_a_second_run_writes_no_duplicates(migrated, tmp_path):
    seed.seed_main(migrated["main"], TENANT_DB)
    seed.add_call(migrated["tenant"], direction="Inbound", destination="15551234567",
                  caller="15559998888", billsec=65, minutes_ago=30)
    message_fixture(tmp_path, [one_sms()])

    assert run_script("usage-meter.py", "--apply").returncode == 0
    first = ledger(migrated["main"])
    assert len(first) == 2, f"expected the inbound call and the SMS, got {first}"

    assert run_script("usage-meter.py", "--apply").returncode == 0
    second = ledger(migrated["main"])
    assert [r["id"] for r in second] == [r["id"] for r in first], "the re-run wrote new rows"
    assert len(snapshots(migrated["main"])) == 2, "the re-run wrote new evidence"


def test_control_the_fixture_can_produce_a_second_row(migrated, tmp_path):
    """The idempotency control above must be able to fail. A different message
    id must produce a second row."""
    seed.seed_main(migrated["main"], TENANT_DB)
    message_fixture(tmp_path, [one_sms()])
    assert run_script("usage-meter.py", "--apply").returncode == 0
    assert len(ledger(migrated["main"], service="SMS")) == 1

    message_fixture(tmp_path, [one_sms(), one_sms(source_id="6500000000000000000000b2")])
    assert run_script("usage-meter.py", "--apply").returncode == 0
    assert len(ledger(migrated["main"], service="SMS")) == 2, \
        "a genuinely new message did not produce a row - the test above proves nothing"


# --------------------------------------------------------------------- never guessed
def test_no_inbound_card_is_free_not_a_guessed_rate(migrated):
    seed.seed_main(migrated["main"], TENANT_DB, inbound_card=None)
    seed.add_call(migrated["tenant"], direction="Inbound", destination="15551234567",
                  billsec=65, minutes_ago=30)
    assert run_script("usage-meter.py", "--apply").returncode == 0
    row = ledger(migrated["main"], direction="Inbound")[0]
    assert row["klass"] == extras.INBOUND_FREE
    assert float(row["would_charge"]) == 0.0
    assert row["rate"] is None, "a plan with no inbound card must not carry a rate"


def test_a_card_that_matches_nothing_is_unrated_not_zero(migrated):
    """The live shape on 181: 72 of 72 companies point at an inbound card that
    holds no rate rows. That must read as UNRATED, not as free."""
    seed.seed_main(migrated["main"], TENANT_DB)
    with migrated["main"].cursor() as cur:
        cur.execute("delete from call_rates where ratecard_uuid = %s", (seed.IN_CARD,))
    seed.add_call(migrated["tenant"], direction="Inbound", destination="15551234567",
                  billsec=65, minutes_ago=30)
    assert run_script("usage-meter.py", "--apply").returncode == 0
    row = ledger(migrated["main"], direction="Inbound")[0]
    assert row["klass"] == extras.UNRATED
    assert row["would_charge"] is None, "UNRATED must be NULL, never a charge of zero"


def test_tollfree_inbound_consumes_the_tollfree_allowance(migrated):
    seed.seed_main(migrated["main"], TENANT_DB, tollfree_seconds=180)
    seed.add_call(migrated["tenant"], direction="Inbound", destination="18005551234",
                  billsec=65, minutes_ago=30)
    assert run_script("usage-meter.py", "--apply").returncode == 0
    row = ledger(migrated["main"], direction="Inbound")[0]
    assert row["klass"] == extras.INBOUND_TOLLFREE
    assert float(row["rate"]) == 0.0300, "the longer 1800 prefix must win"
    assert float(row["covered_min"]) == 2.00, "3 minutes of allowance covers a 2 minute call"
    assert float(row["would_charge"]) == 0.0


def test_free_sms_allowance_is_consumed_before_anything_is_rated(migrated, tmp_path):
    seed.seed_main(migrated["main"], TENANT_DB, free_sms=1)
    message_fixture(tmp_path, [one_sms(source_id="6500000000000000000000a1"),
                               one_sms(source_id="6500000000000000000000a2")])
    assert run_script("usage-meter.py", "--apply").returncode == 0
    rows = ledger(migrated["main"], service="SMS")
    assert len(rows) == 2
    assert float(rows[0]["covered_units"]) == 1.0, "the first message is free"
    assert float(rows[0]["would_charge"]) == 0.0
    assert float(rows[1]["covered_units"]) == 0.0, "the allowance was one message"
    assert float(rows[1]["would_charge"]) == 0.0080


def test_an_undelivered_message_is_not_metered(migrated, tmp_path):
    seed.seed_main(migrated["main"], TENANT_DB)
    message_fixture(tmp_path, [one_sms(delivered=False)])
    assert run_script("usage-meter.py", "--apply").returncode == 0
    assert ledger(migrated["main"], service="SMS") == ()


def test_the_new_meters_stand_down_before_the_migration(db, tmp_path):
    """`db` is the UNMIGRATED schema. The new meters must refuse; the old one
    must still work."""
    seed.seed_main(db["main"], TENANT_DB)
    seed.add_call(db["tenant"], direction="Outbound", destination="15551234567",
                  billsec=65, minutes_ago=30)
    seed.add_call(db["tenant"], direction="Inbound", destination="15551234567",
                  billsec=65, minutes_ago=20)
    message_fixture(tmp_path, [one_sms()])
    proc = run_script("usage-meter.py", "--apply")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert "stood down until schema/002" in proc.stdout
    assert len(ledger(db["main"], direction="Outbound")) == 1, "the old meter must still run"
    assert ledger(db["main"], direction="Inbound") == ()


# --------------------------------------------------------------------- the real shapes
def test_the_live_sms_document_shape_maps_correctly():
    """Mapped from the field names and values measured in `did_message_lists`
    on 181 on 21 Sep 2026 - segments are strings, direction is capitalised, and
    the dialled number is on the thread, not the message."""
    doc = {"_id": "6500000000000000000000a1", "companyId": seed.COMPANY, "chatId": "chat-1",
           "direction": "Outbound", "messageMimeType": "sms", "dlrStatus": "Delivered",
           "messageSegments": "5", "chargedSegments": "5", "destinationCountry": "CA",
           "free_sms_used": 0, "createdAt": "2026-09-10T11:00:00Z"}
    event = message_sources.map_sms_document(doc, {"chatId": "chat-1", "to": "15557654321",
                                                   "from": "15551110000"})
    assert event["service"] == "SMS"
    assert event["direction"] == "Outbound"
    assert event["destination"] == "15557654321", "the number comes from the thread"
    assert event["units"] == 5, "chargedSegments arrives as a string"
    assert event["delivered"] is True


def test_a_rejected_message_and_a_thread_less_message_are_not_meterable():
    base = {"_id": "x", "chatId": "c", "direction": "Outbound", "messageMimeType": "mms",
            "chargedSegments": "1", "createdAt": None}
    thread = {"chatId": "c", "to": "15557654321"}
    assert message_sources.map_sms_document({**base, "dlrStatus": "Rejected"}, thread)["delivered"] is False
    assert message_sources.map_sms_document({**base, "dlrStatus": "Delivered"}, thread)["service"] == "MMS"
    # No thread means no dialled number, and a guessed destination is a guessed rate.
    assert message_sources.map_sms_document({**base, "dlrStatus": "Delivered"}, None) is None


def test_the_live_fax_document_shape_maps_correctly():
    """`fax_histories` uses lower-case directions, the opposite of SMS."""
    event = message_sources.map_fax_document(
        {"_id": "6500000000000000000000c3", "direction": "outbound", "to": "15557654321",
         "from": "15551110000", "pageCount": 3, "status": "delivered", "createdAt": None})
    assert event["service"] == "FAX"
    assert event["direction"] == "Outbound", "lower case must normalise to one word"
    assert event["units"] == 3
    assert event["delivered"] is True
