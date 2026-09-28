"""Immutable evidence for report-only ratings, not an effective-dated tariff.

Snapshots describe inputs observed when the meter ran. They deliberately do not
claim those inputs were in force when an older call occurred. No wallet, invoice
or entitlement writes are permitted here.
"""
import datetime
import decimal
import hashlib
import json

SNAPSHOT_DDL = """
CREATE TABLE IF NOT EXISTS usage_meter_rating_snapshots (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  db_name VARCHAR(64) NOT NULL,
  call_history_id BIGINT NOT NULL,
  company_uuid VARCHAR(36) NOT NULL,
  evidence_version INT NOT NULL,
  snapshot_sha256 CHAR(64) NOT NULL,
  snapshot_json LONGTEXT NOT NULL,
  observed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_usage_rating_evidence (db_name, call_history_id),
  KEY k_usage_rating_company (company_uuid, observed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
"""


def _json_default(value):
    if isinstance(value, decimal.Decimal):
        return str(value)
    if isinstance(value, (datetime.datetime, datetime.date)):
        return value.isoformat()
    raise TypeError("Unsupported rating evidence value")


def snapshot_for(row, company, plan, rate, budget_before, budget_after, result, unrated_reason=None):
    """Allowlisted inputs only; no names, email, payment data or dialled number.

    unrated_reason (D-PA4-11): why a soft-deleted company's row is UNRATED
    when it is not simply an unmatched destination - plan_gone or
    ratecard_gone. Omitted from the snapshot when there is no such reason, so
    every snapshot written before this stays byte-identical if regenerated."""
    take = lambda source, keys: {key: source.get(key) for key in keys}
    snapshot = {
        "evidence_version": 1,
        "rating_algorithm": "usage-meter-report-v1",
        "mode": "report",
        "input_time_basis": "observed_at_rating_not_historical_effective_tariff",
        "historical_tariff_verified": False,
        "source": take(row, ("id", "xml_cdr_uuid", "start_stamp", "direction", "billsec", "forward_type")),
        "company": take(company, ("uuid", "plan_uuid", "licenses", "call_duration", "plan_start_date")),
        "plan": take(plan, ("uuid", "product_line", "outbound_ratecard_uuid", "call_countries", "intl_pool_minutes", "intl_pool_countries")),
        "matched_rate": take(rate, ("dialprefix", "alpha2code", "type", "rate", "billingblock", "progressiveblock")) if rate else None,
        "budget_before": dict(budget_before),
        "budget_after": dict(budget_after),
        "result": take(result, ("klass", "billsec", "billed_sec", "minutes", "rate", "covered_min", "would_charge")),
    }
    if unrated_reason:
        snapshot["unrated_reason"] = unrated_reason
    # Serialize immediately so later mutable budget/plan objects cannot alter it.
    body = json.dumps(snapshot, sort_keys=True, separators=(",", ":"), default=_json_default, allow_nan=False)
    return {"version": 1, "json": body, "sha256": hashlib.sha256(body.encode("utf-8")).hexdigest()}


def write_report_rows(connection, rows, columns):
    """Ledger and evidence commit together. Retries never replace old evidence."""
    for row in rows:
        if row.get("mode") != "report" or not row.get("rating_evidence"):
            raise ValueError("Only report rows with rating evidence can be written")
    cols = ", ".join(f"`{key}`" for key in columns)
    marks = ", ".join(["%s"] * len(columns))
    written = 0
    connection.begin()
    try:
        with connection.cursor() as cursor:
            for row in rows:
                # Main holds a named meter lock before reading its watermark and
                # budgets. A duplicate is still handled idempotently, never updated.
                cursor.execute(f"insert ignore into usage_meter ({cols}) values ({marks})", [row[key] for key in columns])
                if cursor.rowcount != 1:
                    continue
                evidence = row["rating_evidence"]
                cursor.execute(
                    "insert into usage_meter_rating_snapshots "
                    "(db_name, call_history_id, company_uuid, evidence_version, snapshot_sha256, snapshot_json) "
                    "values (%s, %s, %s, %s, %s, %s)",
                    (row["db_name"], row["call_history_id"], row["company_uuid"], evidence["version"], evidence["sha256"], evidence["json"]),
                )
                written += 1
        connection.commit()
        return written
    except Exception:
        connection.rollback()
        raise
