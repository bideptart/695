#!/usr/bin/env python3
"""How long the caller is told they will wait. Run: python3 tests/wait_estimate_test.py"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import queue_agent_service as svc  # noqa: E402

NOW = 1_800_000_000
DOMAIN = "co.example.com"


def agent(ext, status="Available", state="Waiting", talk=0, answered=0, last_end=0):
    return {"name": "%s@%s" % (ext, DOMAIN), "contact": "user/%s@%s" % (ext, DOMAIN),
            "user_detail": {"extension": ext, "user_uuid": "u-" + ext},
            "status": status, "state": state, "talk_time": talk, "calls_answered": answered,
            "last_bridge_end": last_end, "last_offered_call": 0, "max_no_answer": 0, "wrap_up_time": 0}


class Estimate(unittest.TestCase):
    def test_average_handle_from_the_queues_own_calls(self):
        rows = [agent("1001", talk=600, answered=4), agent("1002", talk=300, answered=1)]
        self.assertEqual(svc.average_handle_seconds(rows), 180)  # 900/5
        self.assertEqual(svc.average_handle_seconds([agent("1001")]), svc.DEFAULT_HANDLE_SECONDS)
        self.assertEqual(svc.average_handle_seconds([]), svc.DEFAULT_HANDLE_SECONDS)

    def test_somebody_free_means_no_wait(self):
        rows = [agent("1001")]
        self.assertEqual(svc.wait_estimate(rows, True, 1, NOW), (1, 0))

    def test_estimate_divides_by_the_people_on_duty(self):
        rows = [agent("1001", status="In a queue call", state="In a queue call", talk=1200, answered=4),
                agent("1002", status="In a queue call", state="In a queue call", talk=0, answered=0)]
        # 300s average, 2 on duty, third in line -> 3 * 300 / 2
        self.assertEqual(svc.wait_estimate(rows, False, 3, NOW), (3, 450))

    def test_nobody_on_duty_says_nothing(self):
        rows = [agent("1001", status="Logged Out", state="Logged Out")]
        self.assertEqual(svc.wait_estimate(rows, False, 2, NOW), (2, None))

    def test_a_break_is_not_on_duty(self):
        rows = [agent("1001", status="On Break", state="Idle")]
        self.assertEqual(svc.wait_estimate(rows, False, 1, NOW), (1, None))

    def test_wrapping_up_counts_as_on_duty(self):
        rows = [agent("1001", last_end=NOW - 1, talk=300, answered=1)]
        rows[0]["wrap_up_time"] = 30
        position, est = svc.wait_estimate(rows, False, 1, NOW, wrap_default=30)
        self.assertEqual((position, est), (1, 300))

    def test_estimate_is_capped(self):
        rows = [agent("1001", status="In a queue call", state="In a queue call", talk=3600, answered=1)]
        self.assertEqual(svc.wait_estimate(rows, False, 50, NOW)[1], svc.MAX_ESTIMATE_SECONDS)

    def test_callers_ahead_counts_only_the_living_on_this_queue(self):
        svc._calls.clear()
        svc._calls["a"] = {"first_seen": NOW - 60, "queue": "q1", "last_seen": NOW}
        svc._calls["b"] = {"first_seen": NOW - 30, "queue": "q1", "last_seen": NOW}
        svc._calls["c"] = {"first_seen": NOW - 90, "queue": "q2", "last_seen": NOW}       # other queue
        svc._calls["d"] = {"first_seen": NOW - 90, "queue": "q1", "last_seen": NOW - 60}  # gone
        svc._calls["me"] = {"first_seen": NOW - 10, "queue": "q1", "last_seen": NOW}
        self.assertEqual(svc.callers_ahead("q1", "me", NOW - 10, NOW), 2)
        svc._calls.clear()


if __name__ == "__main__":
    unittest.main(verbosity=1)
