#!/usr/bin/env python3
"""A row with `disconnected_at` set keeps its status but is never rung.

Runs against a COPY of the service with patch_disconnected_state.py applied,
so the test proves the patch and not a hand edit. Pass the service file as
the first argument (default: the live copy fetched beside this repo).

Run:  python3 tests/disconnected_state_test.py [queue_agent_service.py]"""
import importlib.util
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SOURCE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(HERE), "queue_agent_service.py")
PATCH = os.path.join(os.path.dirname(HERE), "patch_disconnected_state.py")

NOW = 1_800_000_000
DOMAIN = "co.example.com"


def load_patched():
    work = tempfile.mkdtemp(prefix="qas-disc-")
    target = os.path.join(work, "queue_agent_service.py")
    shutil.copy(SOURCE, target)
    # The service imports its sibling module; take it from beside the source,
    # else from the recorded running copy.
    for candidate in (os.path.join(os.path.dirname(os.path.abspath(SOURCE)), "queue_exit.py"),
                      os.path.join(os.path.dirname(HERE), "running", "queue_exit.py")):
        if os.path.exists(candidate):
            shutil.copy(candidate, os.path.join(work, "queue_exit.py"))
            break
    out = subprocess.run([sys.executable, PATCH, target], capture_output=True, text=True)
    if out.returncode != 0:
        raise SystemExit("patch failed: %s %s" % (out.stdout, out.stderr))
    again = subprocess.run([sys.executable, PATCH, target], capture_output=True, text=True)
    assert "already applied" in again.stdout, "patch is not idempotent"
    subprocess.run([sys.executable, "-m", "py_compile", target], check=True)
    sys.path.insert(0, work)  # so the service finds its sibling module
    spec = importlib.util.spec_from_file_location("qas_patched", target)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


svc = load_patched()


def agent(ext, status="Available", state="Waiting", **extra):
    row = {"name": "%s@%s" % (ext, DOMAIN), "contact": "user/%s@%s" % (ext, DOMAIN),
           "user_detail": {"name": "P" + ext, "extension": ext, "user_uuid": "u-" + ext},
           "status": status, "state": state, "last_bridge_end": 0, "talk_time": 0,
           "calls_answered": 0, "last_offered_call": 0, "last_status_change": NOW - 30}
    row.update(extra)
    return row


class DisconnectedState(unittest.TestCase):
    def setUp(self):
        # No switch view of live channels in a unit test.
        svc.busy_agent_names = lambda: set()

    def test_available_row_is_ringable(self):
        self.assertTrue(svc.is_ringable(agent("1001"), NOW))
        self.assertEqual(svc.duty_state(agent("1001"), NOW), svc.AVAILABLE)

    def test_disconnected_available_row_keeps_status_but_is_not_rung(self):
        row = agent("1002", state="Disconnected", disconnected_at=NOW - 5)
        self.assertEqual(row["status"], "Available")
        self.assertEqual(svc.duty_state(row, NOW), svc.DISCONNECTED)
        self.assertFalse(svc.is_ringable(row, NOW))

    def test_disconnected_break_row_is_not_rung_either(self):
        row = agent("1003", status="On Break", state="Disconnected", disconnected_at=NOW - 5)
        self.assertEqual(svc.duty_state(row, NOW), svc.DISCONNECTED)
        self.assertFalse(svc.is_ringable(row, NOW))

    def test_zero_or_missing_stamp_means_connected(self):
        self.assertEqual(svc.duty_state(agent("1004", disconnected_at=0), NOW), svc.AVAILABLE)
        self.assertEqual(svc.duty_state(agent("1005", disconnected_at=None), NOW), svc.AVAILABLE)
        self.assertEqual(svc.duty_state(agent("1006", disconnected_at="oops"), NOW), svc.AVAILABLE)

    def test_a_real_call_still_wins(self):
        # Marked disconnected mid-call: the call is real until the switch says otherwise.
        row = agent("1007", state="In a queue call", disconnected_at=NOW - 5)
        self.assertEqual(svc.duty_state(row, NOW), svc.ON_A_CALL)

    def test_logged_out_wins_over_a_stale_stamp(self):
        row = agent("1008", status="Logged Out", state="Logged Out", disconnected_at=NOW - 500)
        self.assertEqual(svc.duty_state(row, NOW), svc.OFF_DUTY)

    def test_explain_counts_them(self):
        rows = [agent("1009", state="Disconnected", disconnected_at=NOW - 5),
                agent("1010", status="On Break", state="Idle")]
        text = svc.explain(rows, [], svc.RING_ALL, 0, 1, 0, NOW)
        self.assertIn("1 disconnected", text)
        self.assertIn("1 on a break", text)


if __name__ == "__main__":
    sys.argv = sys.argv[:1]
    unittest.main(verbosity=2)
