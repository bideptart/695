"""Overlap, interruption and resume (pack L2, L3, F2).

    F2 pass condition: kill the meter mid-batch -> no duplicate and no missing
                       ledger rows.
    L2/L3:             the timers fire every 10 and 60 seconds; two runs must
                       never both meter the same rows.

Run on 215 against pa-test-pa4. Nothing here touches 104.194.8.181.
"""
import os
import signal
import subprocess
import sys
import time

import pytest

from conftest import run_script, ROOT, TENANT_DB
import metering_lock
import seed


def ledger_ids(main):
    with main.cursor() as cur:
        cur.execute("select id, db_name, call_history_id, klass from usage_meter order by id")
        return cur.fetchall()


def call_ids(tenant):
    with tenant.cursor() as cur:
        cur.execute("select id from call_history where direction = 'Outbound' and billsec > 0 order by id")
        return [r["id"] for r in cur.fetchall()]


# --------------------------------------------------------------------- the lock
def test_two_runs_cannot_overlap(tmp_path, monkeypatch):
    """L2/L3. The second holder of the same lock is refused, not queued."""
    monkeypatch.setattr(metering_lock, "LOCK_DIR", str(tmp_path))
    with metering_lock.single_instance("probe") as first:
        assert first is True
        with metering_lock.single_instance("probe") as second:
            assert second is False, "two processes both believed they held the lock"


def test_control_the_lock_is_released_when_the_run_ends(tmp_path, monkeypatch):
    """CONTROL. A lock that is never released would also make the test above
    pass, and would be a far worse bug."""
    monkeypatch.setattr(metering_lock, "LOCK_DIR", str(tmp_path))
    with metering_lock.single_instance("probe") as first:
        assert first is True
    with metering_lock.single_instance("probe") as again:
        assert again is True, "the lock was not released"


def test_an_unwritable_lock_directory_does_not_stop_metering(monkeypatch):
    """A machine where the lock cannot be taken still meters: the MySQL lock and
    the unique keys are what make a double run harmless."""
    monkeypatch.setattr(metering_lock, "LOCK_DIR", "/definitely/not/a/directory")
    with metering_lock.single_instance("probe") as mine:
        assert mine is True


def test_the_meter_refuses_a_second_concurrent_run(db, tmp_path):
    seed.seed_main(db["main"], TENANT_DB)
    seed.add_call(db["tenant"], direction="Outbound", destination="15551234567",
                  billsec=65, minutes_ago=30)
    lock_dir = str(tmp_path)
    held = open(os.path.join(lock_dir, "usage-meter.lock"), "w")
    import fcntl
    fcntl.flock(held.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    try:
        proc = run_script("usage-meter.py", "--apply", env={"METERING_LOCK_DIR": lock_dir})
        assert proc.returncode == 0
        assert "this tick was skipped" in proc.stdout, proc.stdout
        assert ledger_ids(db["main"]) == (), "a refused run still wrote rows"
    finally:
        held.close()


# --------------------------------------------------------------------- F2
@pytest.mark.parametrize("stop_signal", [signal.SIGKILL, signal.SIGTERM])
def test_f2_killed_mid_run_leaves_no_duplicate_and_no_missing_row(db, tmp_path, stop_signal):
    """Kill the meter while it is working, then let it finish on the next tick.

    The ledger must end up with exactly one row per call: no duplicate from the
    part that had already been written, and none missing from the part that had
    not."""
    seed.seed_main(db["main"], TENANT_DB)
    for n in range(400):
        seed.add_call(db["tenant"], direction="Outbound",
                      destination=f"1555{n:07d}", billsec=60 + n, minutes_ago=n + 1,
                      uuid=f"cdr-kill-{n}")
    expected = call_ids(db["tenant"])
    assert len(expected) == 400

    env = {**os.environ, "METERING_ENV_FILE": os.environ["METERING_ENV_FILE"],
           "PYTHONPATH": str(ROOT), "METERING_LOCK_DIR": str(tmp_path)}
    proc = subprocess.Popen([sys.executable, str(ROOT / "usage-meter.py"), "--apply"],
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env, cwd=str(ROOT))
    # Kill it while it is in the middle of the work, not before it starts.
    time.sleep(0.35)
    killed = proc.poll() is None
    proc.send_signal(stop_signal)
    proc.wait(timeout=30)

    partial = ledger_ids(db["main"])
    # The test is only worth anything if the run really was interrupted.
    assert killed, "the meter finished before it could be killed - raise the row count"
    assert len(partial) < len(expected), (
        f"the interrupted run had already written all {len(partial)} rows - "
        "nothing was actually interrupted")

    # The next tick, as the timer would run it.
    assert run_script("usage-meter.py", "--apply",
                      env={"METERING_LOCK_DIR": str(tmp_path)}).returncode == 0
    final = ledger_ids(db["main"])

    seen = [r["call_history_id"] for r in final]
    assert len(seen) == len(set(seen)), "a call was metered twice"
    assert sorted(seen) == sorted(expected), (
        f"rows went missing: {len(expected) - len(seen)} of {len(expected)} "
        f"(the interrupted run had written {len(partial)}, killed mid-run: {killed})")


def test_the_watermark_resumes_rather_than_restarting(db, tmp_path):
    """L3. A second run must read only what the first did not."""
    seed.seed_main(db["main"], TENANT_DB)
    for n in range(5):
        seed.add_call(db["tenant"], direction="Outbound", destination=f"1555{n:07d}",
                      billsec=60, minutes_ago=n + 1, uuid=f"cdr-wm-{n}")
    assert run_script("usage-meter.py", "--apply").returncode == 0
    first = ledger_ids(db["main"])
    assert len(first) == 5

    seed.add_call(db["tenant"], direction="Outbound", destination="15559990000",
                  billsec=60, minutes_ago=99, uuid="cdr-wm-new")
    proc = run_script("usage-meter.py", "--apply")
    assert proc.returncode == 0
    assert "WROTE 1 ledger rows" in proc.stdout, proc.stdout
    final = ledger_ids(db["main"])
    assert len(final) == 6
    assert [r["id"] for r in final[:5]] == [r["id"] for r in first], "existing rows were rewritten"
