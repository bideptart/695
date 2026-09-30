"""Read-only aggregate deployment checks. Never print call or credential data."""
import hashlib
import importlib.util
import json
import sys

sys.path.insert(0, "/opt")
spec = importlib.util.spec_from_file_location("meter", "/opt/usage-meter.py")
meter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(meter)
assert meter.MODE == "report"
db = meter.connect(meter.load_env(meter.ENV_FILE))
try:
    with db.cursor() as cur:
        cur.execute("select count(*) as n from usage_meter_rating_snapshots")
        count = cur.fetchone()["n"]
        cur.execute("select count(*) as n from usage_meter_rating_snapshots s left join usage_meter u "
                    "on u.db_name=s.db_name and u.call_history_id=s.call_history_id "
                    "where u.id is null or u.company_uuid<>s.company_uuid or u.mode<>'report'")
        bad_links = cur.fetchone()["n"]
        cur.execute("select snapshot_sha256, snapshot_json from usage_meter_rating_snapshots order by id desc limit 100")
        checked = 0
        for row in cur.fetchall():
            assert hashlib.sha256(row["snapshot_json"].encode()).hexdigest() == row["snapshot_sha256"]
            snapshot = json.loads(row["snapshot_json"])
            assert snapshot["mode"] == "report" and snapshot["historical_tariff_verified"] is False
            checked += 1
    assert bad_links == 0
    print(json.dumps({"mode": meter.MODE, "snapshot_rows": count, "bad_tenant_or_ledger_links": bad_links,
                      "recent_hashes_verified": checked, "historical_backfill": False}))
finally:
    db.close()
