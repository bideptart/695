"""Auditor's adversarial cases, 24 Sep 2026. Scratch clone only - never committed to the repo."""
import datetime
import importlib.util
import json
import os
import subprocess
import sys
import time
from decimal import Decimal

import conftest
from conftest import ROOT, run_script, TENANT_DB
import seed
from test_option_a_charging import (live, q, credits, meter_row, enrol, company, enforce, charge,  # noqa: F401
                                    fingerprint, FROM, T0, C2, C3)


def load_mod():
    spec = importlib.util.spec_from_file_location("charge_ledger_audit", ROOT / "charge-ledger.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


# 1. two timers overlapping ------------------------------------------------------
def test_overlap_db_lock_held_by_another_run_skips_then_control_charges(live):
    main = live["main"]
    meter_row(main, "0.2000")
    enrol(main)
    holder = conftest.connect_raw(conftest.MAIN_DB)
    with holder.cursor() as cur:
        cur.execute("select get_lock('mcm_charge_ledger', 0) as g")
        assert cur.fetchone()["g"] == 1
    proc = enforce()
    assert "holds the database lock" in proc.stdout, proc.stdout
    assert credits(main) == Decimal("10.0000")
    holder.close()                                    # releases the lock
    assert enforce().returncode == 0                  # CONTROL
    assert credits(main) == Decimal("9.8000")


def test_overlap_two_real_timer_processes_same_lock_dir(live, tmp_path):
    main = live["main"]
    for _ in range(200):
        meter_row(main, "0.0100")
    enrol(main)
    env = {**os.environ, "METERING_ENV_FILE": conftest.ENV_PATH, "PYTHONPATH": str(ROOT),
           "METERING_LOCK_DIR": str(tmp_path), "CHARGE_REPORT_DIR": str(tmp_path)}
    cmd = [sys.executable, str(ROOT / "charge-ledger.py"), "--from", FROM, "--mode", "enforce"]
    a = subprocess.Popen(cmd, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    time.sleep(0.05)
    b = subprocess.Popen(cmd, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    oa, ob = a.communicate(timeout=120), b.communicate(timeout=120)
    assert a.returncode == 0 and b.returncode == 0, (oa, ob)
    assert credits(main) == Decimal("8.0000")
    assert len(q(main, "select id from billings")) == 200
    print("A:", oa[0][-300:], "\nB:", ob[0][-300:])


# 2. re-rated after it was charged ----------------------------------------------------
def test_rerated_after_charge_difference_is_silently_ignored(live):
    main = live["main"]
    rid = meter_row(main, "0.2000")
    enrol(main)
    assert enforce().returncode == 0
    with main.cursor() as cur:   # the meter (or a person) re-rates the row and puts it back to report
        cur.execute("update usage_meter set would_charge = '0.5000', mode = 'report' where id = %s", (rid,))
    proc = enforce()
    assert proc.returncode == 0
    assert credits(main) == Decimal("9.8000"), "extra 0.30 was charged"
    assert "FLAG" not in proc.stdout, "OBSERVED: re-rate is flagged"
    print(proc.stdout)


def test_rerated_between_scan_and_charge_uses_stale_scan_amount(live):
    main = live["main"]
    rid = meter_row(main, "0.2000")
    row = q(main, "select * from usage_meter where id = %s", rid)[0]
    with main.cursor() as cur:
        cur.execute("update usage_meter set would_charge = '0.5000' where id = %s", (rid,))
    mod = load_mod()
    conn = conftest.connect_raw(conftest.MAIN_DB)
    assert mod.charge_one(conn, row, "audit") == "charged"
    assert credits(main) == Decimal("9.8000"), "charged the locked (current) amount, not the scan amount"
    assert q(main, "select would_charge from usage_meter where id=%s", rid)[0]["would_charge"] == Decimal("0.5000")


# 3. company deleted mid-run --------------------------------------------------------
def test_company_hard_deleted_between_scan_and_charge(live):
    main = live["main"]
    company(main, C2, "Vanishing Co")
    rid = meter_row(main, "0.2000", company=C2)
    row = q(main, "select * from usage_meter where id = %s", rid)[0]
    with main.cursor() as cur:
        cur.execute("delete from companies where uuid = %s", (C2,))
    mod = load_mod()
    conn = conftest.connect_raw(conftest.MAIN_DB)
    result = mod.charge_one(conn, row, "audit")
    w = q(main, "select * from wallet_transaction")
    b = q(main, "select * from billings")
    print("result", result, "wallet rows", len(w), "billings rows", len(b))
    assert result == "charged" and len(w) == 1 and len(b) == 1, "OBSERVED: charge refused for a missing company"
    assert json.loads(b[0]["purchase_detail"])["credits_was_null"] is True
    assert b[0]["plan_uuid"] == "0"


def test_company_soft_deleted_between_scan_and_charge_is_still_charged(live):
    main = live["main"]
    company(main, C2, "Leaving Co")
    rid = meter_row(main, "0.2000", company=C2)
    row = q(main, "select * from usage_meter where id = %s", rid)[0]
    with main.cursor() as cur:
        cur.execute("update companies set deleted_at = utc_timestamp() where uuid = %s", (C2,))
    mod = load_mod()
    assert mod.charge_one(conftest.connect_raw(conftest.MAIN_DB), row, "audit") == "charged"
    assert credits(main, C2) == Decimal("4.8000")


# 4. credits NULL -------------------------------------------------------------------
def test_null_credits_flagged_in_dry_run_and_zeroed_in_enforce(live):
    main = live["main"]
    company(main, C2, "Null Co", credits_value=None)
    meter_row(main, "0.2000", company=C2)
    enrol(main, C2)
    dry = charge()
    assert "NULL CREDITS" in dry.stdout, dry.stdout
    assert enforce().returncode == 0
    assert credits(main, C2) == Decimal("-0.2000")


# 5. billings insert fails -> credits must roll back ---------------------------------
def test_billings_insert_failure_rolls_back_and_poisons_the_batch(live):
    main = live["main"]
    company(main, C2, "Poison Co")
    bad = meter_row(main, "0.2000", company=C2)       # lower id: scanned first
    good = meter_row(main, "0.3000")
    enrol(main)
    enrol(main, C2)
    with main.cursor() as cur:
        cur.execute(
            "create trigger audit_fail_billing before insert on billings for each row "
            "begin if new.company_uuid = '%s' then signal sqlstate '45000' set message_text = 'audit forced failure'; "
            "end if; end" % C2)
    proc = enforce()
    print("rc", proc.returncode, proc.stdout[-400:], proc.stderr[-400:])
    assert credits(main, C2) == Decimal("5.0000"), "credits moved although the billings insert failed"
    assert q(main, "select id from wallet_transaction where company_uuid = %s", C2) == ()
    assert q(main, "select mode from usage_meter where id = %s", bad)[0]["mode"] == "report"
    # What happened to the healthy company scanned after the poison row?
    good_charged = credits(main) == Decimal("9.7000")
    print("rc", proc.returncode, "healthy company charged in same tick:", good_charged)
    second = enforce()
    print("second tick rc", second.returncode, "healthy charged:", credits(main) == Decimal("9.7000"))
    assert proc.returncode != 0 and not good_charged, "OBSERVED: batch continued past the failing row"


# 6. time zone around CHARGE_FROM -----------------------------------------------------
def test_python_host_timezone_does_not_move_the_boundary(live):
    main = live["main"]
    before = meter_row(main, "1.0000", start=T0 - datetime.timedelta(seconds=1))
    at = meter_row(main, "0.2000", start=T0)
    enrol(main)
    proc = enforce(env={"TZ": "Asia/Kolkata"})
    assert proc.returncode == 0
    assert {int(w["ref"]) for w in q(main, "select ref from wallet_transaction")} == {at}
    assert before


def test_mysql_session_timezone_does_not_move_the_boundary(live):
    main = live["main"]
    with main.cursor() as cur:
        cur.execute("set global time_zone = '+05:30'")
    try:
        before = meter_row(main, "1.0000", start=T0 - datetime.timedelta(seconds=1))
        at = meter_row(main, "0.2000", start=T0)
        enrol(main)
        assert enforce().returncode == 0
        assert {int(w["ref"]) for w in q(main, "select ref from wallet_transaction")} == {at}
        assert before
    finally:
        with main.cursor() as cur:
            cur.execute("set global time_zone = 'SYSTEM'")


def test_charge_from_with_offset_or_Z_is_read_as_naive(live):
    mod = load_mod()
    assert mod.parse_charge_from("2026-09-20T00:00:00Z") == T0
    assert mod.parse_charge_from("2026-09-20 05:30:00+05:30") is None   # refused, not mis-read


# 7. one-shot commands follow CHARGE_MODE from the environment ---------------------------
def test_reverse_all_without_apply_writes_when_env_says_enforce(live):
    main = live["main"]
    meter_row(main, "0.2000")
    enrol(main)
    assert enforce().returncode == 0
    assert credits(main) == Decimal("9.8000")
    proc = run_script("charge-ledger.py", "--reverse-all", "--reason", "just looking",
                      env={"CHARGE_MODE": "enforce"})
    print(proc.stdout)
    assert credits(main) == Decimal("10.0000"), "OBSERVED: a --reverse-all without --apply stayed a dry run"


def test_enroll_without_apply_writes_when_env_says_enforce(live):
    main = live["main"]
    proc = run_script("charge-ledger.py", "--enroll", "all", "--enabled-by", "a", "--approved-by", "b",
                      env={"CHARGE_MODE": "enforce"})
    print(proc.stdout)
    assert len(q(main, "select id from company_billing_mode")) == 1, "OBSERVED: enrol without --apply wrote nothing"


# 8. a company created after --enroll all is never charged -------------------------------
def test_company_created_after_enroll_all_is_not_charged(live):
    main = live["main"]
    assert run_script("charge-ledger.py", "--enroll", "all", "--enabled-by", "a", "--approved-by", "b",
                      "--apply").returncode == 0
    company(main, C3, "Signed up tomorrow")
    meter_row(main, "0.2000", company=C3)
    meter_row(main, "0.2000")
    proc = enforce()
    assert credits(main) == Decimal("9.8000")                  # CONTROL: enrolled company charged
    assert credits(main, C3) == Decimal("5.0000"), "new company was charged"
    assert "not_enrolled" in proc.stdout or "not enrolled" in proc.stdout
