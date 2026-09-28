"""Cost rows (pack W3.1 / contract 3.7) and charging (pack W4.1), with controls.

    W4.1 proof.   Flip one company to charging; one call debits the wallet by
                  exactly would_charge, once.
    W4.1 control. Re-run over the same call: the wallet does not move again.

Run on 215 against pa-test-pa4. Nothing here touches 104.194.8.181.
"""
import pytest

from conftest import run_script, TENANT_DB
import seed


def credits_of(main, company=seed.COMPANY):
    with main.cursor() as cur:
        cur.execute("select credits from companies where uuid = %s", (company,))
        return float(cur.fetchone()["credits"])


def wallet(main):
    with main.cursor() as cur:
        cur.execute("select * from wallet_transaction order by id")
        return cur.fetchall()


def costs(main):
    with main.cursor() as cur:
        cur.execute("select * from usage_cost order by id")
        return cur.fetchall()


def meter_one_international_call(db):
    """One GB mobile call: 45s -> 1 minute at 0.2000 sell = 0.2000."""
    seed.add_call(db["tenant"], direction="Outbound", destination="447700900123",
                  billsec=45, minutes_ago=30)
    assert run_script("usage-meter.py", "--apply").returncode == 0
    with db["main"].cursor() as cur:
        cur.execute("select * from usage_meter where klass = 'INTERNATIONAL'")
        row = cur.fetchone()
    assert row and float(row["would_charge"]) == 0.2000, row
    return row


def attribute(db, call_history_id, provider=seed.PROVIDER, host=seed.CARRIER_HOST):
    """Stand in for cdr-ingest.py having written the attribution."""
    seed.insert(db["main"], "call_carrier_attribution", db_name=TENANT_DB,
                call_history_id=call_history_id, provider_uuid=provider,
                carrier_host=host, resolution="provider", direction="Outbound")


def enable_charging(db, enabled_by="admin-one", approved_by="admin-two"):
    seed.insert(db["main"], "company_billing_mode", company_uuid=seed.COMPANY,
                mode="charge", enabled_by=enabled_by, approved_by=approved_by)


# ------------------------------------------------------------------------ cost
def test_a_buy_card_produces_a_cost_row_in_micros(migrated):
    seed.seed_main(migrated["main"], TENANT_DB)
    row = meter_one_international_call(migrated)
    attribute(migrated, row["call_history_id"])

    proc = run_script("cost-meter.py", "--apply")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    rows = costs(migrated["main"])
    assert len(rows) == 1, f"expected one cost row: {proc.stdout}"
    cost = rows[0]
    assert cost["vendor"] == seed.PROVIDER
    assert cost["source"] == "estimated"
    assert cost["cost_micros"] == 90000, "1 minute at a 0.0900 buy rate is 90,000 micros"
    assert cost["buy_rate_ref"] == "r-buy-44", "the cost must name the rate row it used"
    # Margin, from the two ledgers: 0.2000 sell - 0.0900 cost.
    assert float(row["would_charge"]) - cost["cost_micros"] / 1_000_000 == pytest.approx(0.11)


def test_no_buy_card_means_no_row_and_a_counter(migrated):
    """The live shape on 181: four rate cards, all type='Sell', no Buy card
    anywhere. That must produce no cost row and an honest count, never a guess."""
    seed.seed_main(migrated["main"], TENANT_DB)
    with migrated["main"].cursor() as cur:
        cur.execute("update ratecards set type = 'Sell' where uuid = %s", (seed.BUY_CARD,))
    row = meter_one_international_call(migrated)
    attribute(migrated, row["call_history_id"])

    proc = run_script("cost-meter.py", "--apply")
    assert proc.returncode == 0
    assert costs(migrated["main"]) == ()
    assert "no_buy_card        1" in proc.stdout, proc.stdout


def test_an_ambiguous_carrier_means_no_row_and_a_counter(migrated):
    seed.seed_main(migrated["main"], TENANT_DB)
    row = meter_one_international_call(migrated)
    attribute(migrated, row["call_history_id"], provider=None, host=seed.CARRIER_HOST)
    proc = run_script("cost-meter.py", "--apply")
    assert costs(migrated["main"]) == ()
    assert "no_provider        1" in proc.stdout, proc.stdout


def test_cost_rows_are_idempotent(migrated):
    seed.seed_main(migrated["main"], TENANT_DB)
    row = meter_one_international_call(migrated)
    attribute(migrated, row["call_history_id"])
    assert run_script("cost-meter.py", "--apply").returncode == 0
    first = costs(migrated["main"])
    assert run_script("cost-meter.py", "--apply").returncode == 0
    assert [r["id"] for r in costs(migrated["main"])] == [r["id"] for r in first]


# -------------------------------------------------------------------- charging
def test_w41_proof_one_call_debits_the_wallet_by_exactly_would_charge(migrated):
    seed.seed_main(migrated["main"], TENANT_DB, credits="10.0000")
    row = meter_one_international_call(migrated)
    enable_charging(migrated)
    before = credits_of(migrated["main"])

    proc = run_script("charge-ledger.py", "--apply", "--by", "admin-one")
    assert proc.returncode == 0, proc.stdout + proc.stderr

    entries = wallet(migrated["main"])
    assert len(entries) == 1, f"expected exactly one debit: {entries}"
    assert entries[0]["kind"] == "usage_debit"
    assert entries[0]["amount_micros"] == -200000, "0.2000 is 200,000 micros, debited"
    assert entries[0]["idempotency_key"] == f"usage:{row['id']}"
    assert credits_of(migrated["main"]) == pytest.approx(before - 0.2000)


def test_w41_control_a_second_run_does_not_move_the_wallet(migrated):
    seed.seed_main(migrated["main"], TENANT_DB, credits="10.0000")
    meter_one_international_call(migrated)
    enable_charging(migrated)
    assert run_script("charge-ledger.py", "--apply", "--by", "admin-one").returncode == 0
    after_first = credits_of(migrated["main"])
    entries_first = wallet(migrated["main"])

    assert run_script("charge-ledger.py", "--apply", "--by", "admin-one").returncode == 0
    assert credits_of(migrated["main"]) == after_first, "the replay moved the wallet"
    assert [e["id"] for e in wallet(migrated["main"])] == [e["id"] for e in entries_first]


def test_control_a_genuinely_new_call_does_move_the_wallet(migrated):
    """The idempotency control must be able to fail."""
    seed.seed_main(migrated["main"], TENANT_DB, credits="10.0000")
    meter_one_international_call(migrated)
    enable_charging(migrated)
    assert run_script("charge-ledger.py", "--apply", "--by", "admin-one").returncode == 0
    after_first = credits_of(migrated["main"])

    seed.add_call(migrated["tenant"], direction="Outbound", destination="447700900999",
                  billsec=45, minutes_ago=10)
    assert run_script("usage-meter.py", "--apply").returncode == 0
    assert run_script("charge-ledger.py", "--apply", "--by", "admin-one").returncode == 0
    assert credits_of(migrated["main"]) == pytest.approx(after_first - 0.2000), \
        "a new call did not debit - the control above proves nothing"


def test_a_company_without_two_people_is_refused(migrated):
    seed.seed_main(migrated["main"], TENANT_DB, credits="10.0000")
    meter_one_international_call(migrated)
    enable_charging(migrated, enabled_by="admin-one", approved_by="admin-one")
    before = credits_of(migrated["main"])

    proc = run_script("charge-ledger.py", "--apply", "--by", "admin-one")
    assert proc.returncode == 0
    assert "the same person" in proc.stdout, proc.stdout
    assert wallet(migrated["main"]) == (), "a single approver charged a customer"
    assert credits_of(migrated["main"]) == before


def test_a_company_with_no_mode_row_is_never_charged(migrated):
    seed.seed_main(migrated["main"], TENANT_DB, credits="10.0000")
    meter_one_international_call(migrated)
    before = credits_of(migrated["main"])
    proc = run_script("charge-ledger.py", "--apply", "--by", "admin-one")
    assert proc.returncode == 0
    assert "No company is in charge mode" in proc.stdout
    assert credits_of(migrated["main"]) == before


def test_without_apply_nothing_moves(migrated):
    seed.seed_main(migrated["main"], TENANT_DB, credits="10.0000")
    meter_one_international_call(migrated)
    enable_charging(migrated)
    before = credits_of(migrated["main"])
    proc = run_script("charge-ledger.py", "--by", "admin-one")
    assert proc.returncode == 0
    assert "DRY RUN" in proc.stdout
    assert wallet(migrated["main"]) == ()
    assert credits_of(migrated["main"]) == before


def test_a_negative_balance_is_debited_anyway_and_reported(migrated):
    """Recording what was used is this script's job. Refusing the NEXT call is
    the switch's job."""
    seed.seed_main(migrated["main"], TENANT_DB, credits="0.0500")
    meter_one_international_call(migrated)
    enable_charging(migrated)
    proc = run_script("charge-ledger.py", "--apply", "--by", "admin-one")
    assert proc.returncode == 0
    assert credits_of(migrated["main"]) == pytest.approx(-0.1500)
    assert "NEGATIVE BALANCE" in proc.stdout, proc.stdout


def test_a_reversal_gives_the_money_back_exactly_once(migrated):
    seed.seed_main(migrated["main"], TENANT_DB, credits="10.0000")
    row = meter_one_international_call(migrated)
    enable_charging(migrated)
    before = credits_of(migrated["main"])
    assert run_script("charge-ledger.py", "--apply", "--by", "admin-one").returncode == 0

    proc = run_script("charge-ledger.py", "--reverse", str(row["id"]),
                      "--reason", "billed in error", "--apply", "--by", "admin-two")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert credits_of(migrated["main"]) == pytest.approx(before)

    entries = wallet(migrated["main"])
    assert len(entries) == 2, "a reversal must be a new row, never an edit"
    assert entries[0]["kind"] == "usage_debit" and entries[1]["kind"] == "reversal"
    assert entries[1]["amount_micros"] == 200000
    assert entries[1]["reason"] == "billed in error"

    # Reversing twice must not give the money back twice.
    proc = run_script("charge-ledger.py", "--reverse", str(row["id"]),
                      "--reason", "again", "--apply", "--by", "admin-two")
    assert proc.returncode == 0
    assert "already been reversed" in proc.stdout
    assert credits_of(migrated["main"]) == pytest.approx(before)
    assert len(wallet(migrated["main"])) == 2
