import copy
import datetime
import decimal
import hashlib
import json
import unittest
from usage_rating_evidence import snapshot_for, write_report_rows


class EvidenceTests(unittest.TestCase):
    def make(self, rate=None):
        return snapshot_for({"id": 1, "billsec": 60, "start_stamp": datetime.datetime(2026, 9, 18), "destination_number": "PRIVATE"},
                            {"uuid": "tenant-a", "email": "PRIVATE"}, {"uuid": "plan-a"}, rate,
                            {"pool": 2}, {"pool": 1}, {"klass": "POOL", "would_charge": 0})

    def test_snapshot_is_deterministic_and_has_no_unnecessary_personal_data(self):
        evidence = self.make({"rate": decimal.Decimal("0.0020"), "dialprefix": "44"})
        self.assertEqual(evidence, self.make({"dialprefix": "44", "rate": decimal.Decimal("0.0020")}))
        self.assertEqual(evidence["sha256"], hashlib.sha256(evidence["json"].encode()).hexdigest())
        self.assertNotIn("PRIVATE", evidence["json"])
        value = json.loads(evidence["json"])
        self.assertFalse(value["historical_tariff_verified"])
        self.assertEqual(value["mode"], "report")
        self.assertEqual(value["matched_rate"]["rate"], "0.0020")

    def test_no_rate_is_explicit_and_a_price_change_changes_hash(self):
        self.assertIsNone(json.loads(self.make()["json"])["matched_rate"])
        self.assertNotEqual(self.make({"rate": "0.01"})["sha256"], self.make({"rate": "0.02"})["sha256"])

    def test_mutating_inputs_does_not_rewrite_snapshot(self):
        budget = {"pool": 2}
        evidence = snapshot_for({}, {}, {}, None, budget, budget, {})
        budget["pool"] = 1000
        self.assertEqual(json.loads(evidence["json"])["budget_before"]["pool"], 2)

    def report(self):
        return {"db_name": "synthetic", "call_history_id": 1, "company_uuid": "tenant-a", "mode": "report", "rating_evidence": self.make()}

    def test_new_report_commits_ledger_and_snapshot_once(self):
        db = FakeConnection()
        self.assertEqual(write_report_rows(db, [self.report()], ["mode"]), 1)
        self.assertEqual(db.events, ["begin", "ledger", "snapshot", "commit"])

    def test_duplicate_report_never_overwrites_snapshot(self):
        db = FakeConnection(duplicate=True)
        self.assertEqual(write_report_rows(db, [self.report()], ["mode"]), 0)
        self.assertEqual(db.events, ["begin", "ledger", "commit"])

    def test_failed_snapshot_rolls_back_new_ledger(self):
        db = FakeConnection(fail_snapshot=True)
        with self.assertRaises(RuntimeError):
            write_report_rows(db, [self.report()], ["mode"])
        self.assertEqual(db.events, ["begin", "ledger", "snapshot", "rollback"])

    def test_charge_mode_is_rejected_before_any_write(self):
        db = FakeConnection()
        with self.assertRaises(ValueError):
            write_report_rows(db, [{**self.report(), "mode": "charge"}], ["mode"])
        self.assertEqual(db.events, [])


class FakeConnection:
    def __init__(self, duplicate=False, fail_snapshot=False):
        self.events = []
        self.duplicate = duplicate
        self.fail_snapshot = fail_snapshot
    def begin(self): self.events.append("begin")
    def commit(self): self.events.append("commit")
    def rollback(self): self.events.append("rollback")
    def cursor(self): return self
    def __enter__(self): return self
    def __exit__(self, *args): pass
    def execute(self, sql, params):
        kind = "snapshot" if "usage_meter_rating_snapshots" in sql else "ledger"
        self.events.append(kind)
        self.rowcount = 0 if kind == "ledger" and self.duplicate else 1
        if kind == "snapshot" and self.fail_snapshot: raise RuntimeError("synthetic failure")


if __name__ == "__main__": unittest.main()
