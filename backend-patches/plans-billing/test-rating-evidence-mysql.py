"""Exercise atomic/idempotent writes in connection-local TEMPORARY tables only.

Does not insert into or update customer usage tables. Run on the API host after
the snapshot schema exists. All test data disappears when the connection closes.
"""
import importlib.util
import json
import sys
sys.path.insert(0, "/opt")
from usage_rating_evidence import snapshot_for, write_report_rows

spec = importlib.util.spec_from_file_location("meter", "/opt/usage-meter.py")
meter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(meter)
db = meter.connect(meter.load_env(meter.ENV_FILE))


class TestCursor:
    def __init__(self, fail): self.inner = db.cursor(); self.fail = fail
    def __enter__(self): self.inner.__enter__(); return self
    def __exit__(self, *args): return self.inner.__exit__(*args)
    @property
    def rowcount(self): return self.inner.rowcount
    def execute(self, sql, params):
        if "into usage_meter_rating_snapshots " in sql:
            if self.fail: raise RuntimeError("synthetic snapshot failure")
            sql = sql.replace("into usage_meter_rating_snapshots ", "into test_usage_rating_snapshots ")
        elif "into usage_meter " in sql:
            sql = sql.replace("into usage_meter ", "into test_usage_meter ")
        else:
            raise RuntimeError("Unexpected write statement")
        return self.inner.execute(sql, params)


class TestConnection:
    def __init__(self, fail=False): self.fail = fail
    def begin(self): return db.begin()
    def commit(self): return db.commit()
    def rollback(self): return db.rollback()
    def cursor(self): return TestCursor(self.fail)


try:
    with db.cursor() as cur:
        cur.execute("create temporary table test_usage_meter like usage_meter")
        cur.execute("create temporary table test_usage_rating_snapshots like usage_meter_rating_snapshots")
    columns = ["db_name", "call_history_id", "company_uuid", "klass", "mode"]
    row = {"db_name": "synthetic_evidence_test", "call_history_id": 1,
           "company_uuid": "00000000-0000-4000-8000-000000000000", "klass": "INTERNAL", "mode": "report",
           "rating_evidence": snapshot_for({}, {}, {}, None, {}, {}, {})}
    assert write_report_rows(TestConnection(), [row], columns) == 1
    assert write_report_rows(TestConnection(), [row], columns) == 0
    try:
        write_report_rows(TestConnection(fail=True), [{**row, "call_history_id": 2}], columns)
        raise AssertionError("Snapshot failure should fail the transaction")
    except RuntimeError as exc:
        assert str(exc) == "synthetic snapshot failure"
    with db.cursor() as cur:
        cur.execute("select count(*) n from test_usage_meter")
        assert cur.fetchone()["n"] == 1
        cur.execute("select count(*) n from test_usage_rating_snapshots")
        assert cur.fetchone()["n"] == 1
    print(json.dumps({"temporary_table_insert": "passed", "duplicate": "ignored", "partial_write": "rolled_back", "customer_tables_written": False}))
finally:
    db.close()
