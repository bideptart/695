"""Auditor's re-audit cases for d35ede6, 24 Sep 2026. Scratch clone only - never committed to the metering repo.

Each test asserts what I OBSERVED. A name ending _GAP marks an open issue, not a fix."""
import datetime
import os
import subprocess
import sys
import time
from decimal import Decimal

import conftest
from conftest import ROOT, run_script, set_switch
import seed
from test_option_a_charging import (live, q, ex, credits, wallet_of, meter_row, company, enforce, charge,  # noqa: F401
                                    fingerprint, load_mod, FROM, T0, C2, C3)


def cli(*args, env=None):
    return run_script("charge-ledger.py", *args, env=env)


def poison(main, company_uuid):
    ex(main, "create trigger audit_poison before insert on billings for each row begin "
             "if new.company_uuid = '%s' then signal sqlstate '45000' set message_text = 'audit forced failure'; "
             "end if; end" % company_uuid)


def utcnow(main):
    return q(main, "select utc_timestamp() as t")[0]["t"]


# --- re-expressions of the 10 cases that failed against d35ede6 -----------------------------
def test_v1_overlap_two_real_timer_processes_new_api(live, tmp_path):
    main = live["main"]
    for _ in range(200):
        meter_row(main, "0.0100")
    set_switch(main, "enforce", FROM)
    env = {**os.environ, "METERING_ENV_FILE": conftest.ENV_PATH, "PYTHONPATH": str(ROOT),
           "METERING_LOCK_DIR": str(tmp_path), "CHARGE_REPORT_DIR": str(tmp_path)}
    cmd = [sys.executable, str(ROOT / "charge-ledger.py"), "--apply", "--by", "timer"]
    a = subprocess.Popen(cmd, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    time.sleep(0.05)
    b = subprocess.Popen(cmd, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    oa, ob = a.communicate(timeout=120), b.communicate(timeout=120)
    assert a.returncode == 0 and b.returncode == 0, (oa, ob)
    assert credits(main) == Decimal("8.0000") and len(q(main, "select id from billings")) == 200


def test_v1_null_credits_now_stay_null_and_are_not_negative(live):
    main = live["main"]
    company(main, C2, "Null Co", credits_value=None, wallet="0.000")
    meter_row(main, "0.2000", company=C2)
    set_switch(main, "enforce", FROM)
    assert "NULL" in charge().stdout                  # dry-run flags it
    assert enforce().returncode == 0
    assert credits(main, C2) is None and wallet_of(main, C2) == Decimal("0.000")
    [w] = q(main, "select unpaid_micros from wallet_transaction where company_uuid = %s", C2)
    assert w["unpaid_micros"] == 200000


def test_v1_poison_row_isolated_healthy_company_charged(live):
    main = live["main"]
    company(main, C2, "Poison Co")
    meter_row(main, "0.2000", company=C2)
    meter_row(main, "0.3000")
    set_switch(main, "enforce", FROM)
    poison(main, C2)
    proc = enforce()
    assert proc.returncode == 3
    assert credits(main, C2) == Decimal("5.0000") and credits(main) == Decimal("9.7000")
    assert q(main, "select id from wallet_transaction where company_uuid = %s", C2) == ()


def test_v1_one_shot_reverse_all_ignores_env_enforce_without_apply(live):
    main = live["main"]
    meter_row(main, "0.2000")
    set_switch(main, "enforce", FROM)
    assert enforce().returncode == 0
    before = fingerprint(main)
    cli("--reverse-all", "--reason", "x", env={"CHARGE_MODE": "enforce"})
    assert fingerprint(main) == before
    assert cli("--reverse-all", "--reason", "x", "--apply").returncode == 0     # CONTROL
    assert credits(main) == Decimal("10.0000")


def test_v1_company_created_after_switch_is_charged(live):
    main = live["main"]
    set_switch(main, "enforce", FROM)
    company(main, C3, "Signed up tomorrow")
    meter_row(main, "0.2000", company=C3)
    assert enforce().returncode == 0
    assert credits(main, C3) == Decimal("4.8000")


# --- the real switch command -----------------------------------------------------------------
def test_v2_real_switch_command_two_people_apply_and_stamp(live):
    main = live["main"]
    assert cli("--switch", "enforce", "--enabled-by", "a", "--apply").returncode == 2
    assert cli("--switch", "enforce", "--enabled-by", "a", "--approved-by", "a", "--apply").returncode == 2
    assert cli("--switch", "enforce", "--enabled-by", "a", "--approved-by", "b").returncode == 0
    assert q(main, "select * from charge_switch") == (), "switch without --apply wrote"
    t_before = utcnow(main)
    old = meter_row(main, "1.0000", start=t_before - datetime.timedelta(seconds=5))
    time.sleep(1.1)
    assert cli("--switch", "enforce", "--enabled-by", "a", "--approved-by", "b", "--apply").returncode == 0
    sw = q(main, "select * from charge_switch")[0]
    assert sw["charge_from"] >= t_before
    new = meter_row(main, "0.2000", start=sw["charge_from"] + datetime.timedelta(seconds=1))
    assert cli("--apply").returncode == 0
    assert {int(w["ref"]) for w in q(main, "select ref from wallet_transaction")} == {new}
    assert old
    early = cli("--apply", "--from", "2026-01-01 00:00:00")
    assert early.returncode == 2 and "REFUSED" in early.stdout
    assert len(q(main, "select id from charge_switch_log")) == 1


def test_v2_rerunning_switch_enforce_restamps_and_skips_uncharged_calls_GAP(live):
    main = live["main"]
    assert cli("--switch", "enforce", "--enabled-by", "a", "--approved-by", "b", "--apply").returncode == 0
    t1 = q(main, "select charge_from from charge_switch")[0]["charge_from"]
    time.sleep(2.1)
    late = meter_row(main, "0.4000", start=t1 + datetime.timedelta(seconds=1))   # metered, not yet ticked
    assert cli("--switch", "enforce", "--enabled-by", "a", "--approved-by", "c", "--apply").returncode == 0
    assert cli("--apply").returncode == 0
    assert credits(main) == Decimal("10.0000"), "call between the two stamps was charged"
    assert late


# --- the timer's own command in dry-run --------------------------------------------------------
def test_v3_timer_command_under_dry_run_switch_writes_nothing(live):
    main = live["main"]
    company(main, C2, "Poison Co", credits_value="0.0000", wallet="0.000")
    meter_row(main, "0.2000", company=C2)                          # would be debt
    meter_row(main, "0.3000")
    poison(main, C2)
    set_switch(main, "dry-run", FROM)
    before = fingerprint(main)
    before_log = q(main, "select count(*) n from charge_switch_log")[0]["n"]
    for env in ({}, {"CHARGE_MODE": "enforce"}):
        proc = cli("--apply", "--by", "charge-ledger-timer", env=env)
        assert proc.returncode == 0, proc.stdout + proc.stderr
        assert "DRY RUN" in proc.stdout
    assert fingerprint(main) == before
    assert q(main, "select count(*) n from charge_switch_log")[0]["n"] == before_log
    set_switch(main, "enforce", FROM)                              # CONTROL
    cli("--apply")
    assert fingerprint(main) != before


def test_v3_no_switch_row_timer_refuses_and_writes_nothing(live):
    main = live["main"]
    meter_row(main, "0.2000")
    before = fingerprint(main)
    proc = cli("--apply", "--by", "charge-ledger-timer")
    assert proc.returncode == 2 and "REFUSED" in proc.stdout
    assert fingerprint(main) == before


# --- one balance, debt, never below zero -----------------------------------------------------
def test_v4_split_and_refund_go_back_where_they_came_from(live):
    main = live["main"]
    company(main, C2, "Split Co", credits_value="0.1000", wallet="1.000")
    rid = meter_row(main, "0.2500", company=C2)
    set_switch(main, "enforce", FROM)
    assert enforce().returncode == 0
    assert credits(main, C2) == Decimal("0.0000") and wallet_of(main, C2) == Decimal("0.850")
    assert cli("--reverse", str(rid), "--reason", "t", "--apply").returncode == 0
    assert credits(main, C2) == Decimal("0.1000") and wallet_of(main, C2) == Decimal("1.000")


def test_v4_debt_survives_sms_clamp_and_plan_upgrade_and_balances_never_negative(live):
    main = live["main"]
    company(main, C2, "Debt Co", credits_value="0.0500", wallet="0.000")
    for _ in range(5):
        meter_row(main, "0.2000", company=C2)
    set_switch(main, "enforce", FROM)
    assert enforce().returncode == 0
    assert credits(main, C2) == Decimal("0.0000") and wallet_of(main, C2) == Decimal("0.000")
    owed = sum(int(r["unpaid_micros"]) for r in q(main, "select unpaid_micros from wallet_transaction"))
    assert owed == 950000
    # The SMS helper writes credits = max(credits,0) - used: with credits 0 that is 0. Nothing to wipe.
    ex(main, "update companies set credits = greatest(credits, 0) where uuid = %s", C2)
    # Plan upgrade overwrites credits with the plan's grant.
    ex(main, "update companies set credits = '20.0000' where uuid = %s", C2)
    proc = enforce()
    assert "collected $0.9500" in proc.stdout, proc.stdout
    assert credits(main, C2) == Decimal("19.0500")
    assert enforce().returncode == 0 and credits(main, C2) == Decimal("19.0500"), "debt collected twice"
    mins = q(main, "select min(credits) c, min(amount) a from companies")[0]
    assert mins["c"] >= 0 and mins["a"] >= 0


def test_v4_sub_mill_remainder_is_neither_charged_nor_debt_GAP(live):
    mod = load_mod()
    # credits cover all but 0.0004; wallet has money; want rounds to 0.000
    assert mod.split(234500, "0.2341", "5.000") == (234100, 0, 0)
    # wallet-only: 0.2345 takes 0.235 from the wallet (0.0005 more than the price)
    assert mod.split(234500, "0.0000", "1.000") == (0, 235000, 0)


def test_v4_debt_collection_writes_no_customer_billing_line_GAP(live):
    main = live["main"]
    company(main, C2, "Debt Co", credits_value="0.0000", wallet="0.000")
    meter_row(main, "0.2000", company=C2)
    set_switch(main, "enforce", FROM)
    assert enforce().returncode == 0
    ex(main, "update companies set amount = '10.000' where uuid = %s", C2)       # a top-up
    n_before = len(q(main, "select id from billings where company_uuid = %s", C2))
    proc = enforce()
    assert "collected" in proc.stdout
    assert wallet_of(main, C2) == Decimal("9.800")
    assert len(q(main, "select id from billings where company_uuid = %s", C2)) == n_before


def test_v4_topup_webhook_set_absolute_reverses_a_wallet_charge_GAP(live):
    """Replays default-api add_fund: metadata.amount = wallet at checkout start + top-up; webhook SETS it."""
    main = live["main"]
    company(main, C2, "Topup Co", credits_value="0.0000", wallet="1.000")
    meter_row(main, "0.5000", company=C2)
    set_switch(main, "enforce", FROM)
    metadata_amount = wallet_of(main, C2) + Decimal("10")          # checkout starts
    assert enforce().returncode == 0                               # charger takes 0.500 from the wallet
    assert wallet_of(main, C2) == Decimal("0.500")
    ex(main, "update companies set amount = %s where uuid = %s", str(metadata_amount), C2)   # webhook
    assert wallet_of(main, C2) == Decimal("11.000"), "customer keeps the 0.50"
    ledger = sum(int(r["wallet_micros"]) for r in q(main, "select wallet_micros from wallet_transaction"))
    assert ledger == -500000                                       # ledger still says charged


# --- failures ----------------------------------------------------------------------------------
def test_v5_parked_row_exits_0_so_exit_3_alert_goes_silent_GAP(live):
    main = live["main"]
    company(main, C2, "Poison Co")
    meter_row(main, "0.2000", company=C2)
    set_switch(main, "enforce", FROM)
    poison(main, C2)
    rcs = [enforce().returncode for _ in range(12)]
    assert rcs == [3] * 12
    assert q(main, "select gave_up_at from charge_failure")[0]["gave_up_at"] is not None
    proc = enforce()
    assert proc.returncode == 0 and "gave_up=1" in proc.stdout
    st = cli("--status")
    assert "1 given up" in st.stdout


# --- locking -----------------------------------------------------------------------------------
def test_v6_company_lock_by_id_does_not_block_other_company_by_id_but_uuid_update_waits(live):
    main = live["main"]
    company(main, C2, "Other Co")
    mod = load_mod()
    a = conftest.connect_raw(conftest.MAIN_DB)
    b = conftest.connect_raw(conftest.MAIN_DB)
    other_id = q(main, "select id from companies where uuid = %s", C2)[0]["id"]
    a.begin()
    with a.cursor() as cur:
        assert mod.lock_company(cur, seed.COMPANY) is not None
    with b.cursor() as cur:
        cur.execute("set session innodb_lock_wait_timeout = 2")
        t = time.time()
        cur.execute("update companies set updated_at = updated_at where id = %s", (other_id,))
        by_id = time.time() - t
        blocked = False
        try:
            cur.execute("update companies set updated_at = updated_at where uuid = %s", (C2,))
        except Exception:
            blocked = True
    a.rollback()
    assert by_id < 1.0
    assert blocked, "an update of ANOTHER company by uuid was not blocked"


# --- voids -------------------------------------------------------------------------------------
def test_v7_void_refunds_report_not_active(live):
    main = live["main"]
    set_switch(main, "dry-run", FROM)
    assert "void refunds: NOT ACTIVE" in cli("--apply").stdout
    assert "NOT ACTIVE" in cli("--status").stdout


# --- guards the builder's suite does not pin (mutations M2, M4 survived it) ----------------------
def test_v8_hand_written_one_person_enforce_row_runs_as_dry_run(live):
    main = live["main"]
    meter_row(main, "0.2000")
    set_switch(main, "enforce", FROM, "a", "a")
    before = fingerprint(main)
    proc = cli("--apply")
    assert "same person" in proc.stdout and fingerprint(main) == before
    set_switch(main, "enforce", FROM, "a", "b")                    # CONTROL
    cli("--apply")
    assert credits(main) == Decimal("9.8000")


def test_v8_env_enforce_without_apply_under_enforce_switch_charges_nothing(live):
    main = live["main"]
    meter_row(main, "0.2000")
    set_switch(main, "enforce", FROM)
    before = fingerprint(main)
    cli(env={"CHARGE_MODE": "enforce"})
    assert fingerprint(main) == before
