"""MCM_CAMPAIGN_SESSION_MODE_V1 - the judge, campaign_session.protected_session_active.

    python3 -m unittest tests/campaign_session_test.py      (from the kit folder)
    python3 campaign_session_test.py                         (next to campaign_session.py)
"""
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.getcwd())
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)

from campaign_session import protected_session_active as active  # noqa: E402

NOW = 1797000000.0


def fw(**session):
    return {"status": "online", "campaign_session": session}


class ProtectedSessionActive(unittest.TestCase):
    def test_current_protected_session(self):
        self.assertTrue(active(fw(mode="protected", campaign_id="c1", until=NOW + 900, set_at=NOW), now=NOW))
        self.assertTrue(active(fw(mode="protected", campaign_id="c1", until=NOW + 0.5), now=NOW))
        self.assertTrue(active(fw(mode="protected", until=int(NOW) + 60), now=NOW), "an int until")

    def test_expired_or_now(self):
        self.assertFalse(active(fw(mode="protected", until=NOW), now=NOW), "until == now is over")
        self.assertFalse(active(fw(mode="protected", until=NOW - 1), now=NOW))

    def test_default_clock(self):
        import time
        self.assertTrue(active(fw(mode="protected", until=time.time() + 600)))
        self.assertFalse(active(fw(mode="protected", until=time.time() - 1)))

    def test_too_far_ahead_is_not_trusted(self):
        self.assertTrue(active(fw(mode="protected", until=NOW + 3600), now=NOW))
        self.assertFalse(active(fw(mode="protected", until=NOW + 3601), now=NOW))
        self.assertFalse(active(fw(mode="protected", until=4102444800), now=NOW), "year 2100")

    def test_wrong_mode(self):
        for mode in ("off", "blended", "PROTECTED", "", None, 1, True, ["protected"]):
            self.assertFalse(active(fw(mode=mode, until=NOW + 600), now=NOW), repr(mode))
        self.assertFalse(active(fw(until=NOW + 600), now=NOW), "no mode")

    def test_bad_until(self):
        for until in (None, "1797000600", str(NOW + 600), True, False, float("nan"), float("inf"),
                      float("-inf"), [NOW + 600], {"t": NOW + 600}):
            self.assertFalse(active(fw(mode="protected", until=until), now=NOW), repr(until))
        self.assertFalse(active(fw(mode="protected"), now=NOW), "no until")

    def test_garbage_records(self):
        for forwarding in (None, "", "{}", '{"campaign_session": {"mode": "protected", "until": 9e12}}', 5, [],
                           {}, {"campaign_session": None}, {"campaign_session": "protected"},
                           {"campaign_session": ["protected"]}, {"campaign_session": 1}):
            self.assertFalse(active(forwarding, now=NOW), repr(forwarding))

    def test_never_raises(self):
        class Evil(dict):
            def get(self, *a, **k):
                raise RuntimeError("boom")
        self.assertFalse(active(Evil(), now=NOW))
        self.assertFalse(active(fw(mode="protected", until=NOW + 60), now="not a number"))

    def test_other_keys_irrelevant(self):
        record = {"status": "dnd", "dnd": True, "campaign_session": {"mode": "protected", "until": NOW + 60}}
        self.assertTrue(active(record, now=NOW))


if __name__ == "__main__":
    unittest.main(verbosity=2)
