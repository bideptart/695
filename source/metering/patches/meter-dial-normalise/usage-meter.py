#!/usr/bin/env python3
"""usage-meter: count every answered outbound minute against the company's plan.

REPORT MODE ONLY. This writes a ledger (main DB, table usage_meter) saying, for every
answered outbound call, which bucket it fell in, how many minutes it used, how many of
those the plan covered, and what it WOULD have cost. It touches no wallet, no counter
and no customer-facing screen. Charging is a later, separate switch, thrown only after
the ledger has been read against real calls for a week.

Buckets
  INTERNAL       extension to extension, short numbers, conferences: never charged
  DOMESTIC       a country on the plan's own list (US and Canada today): covered by the
                 seat's minutes - unlimited on most plans, a counted pool on the dialer
  POOL           a LANDLINE in one of the plan's pooled countries: covered while the
                 pool (plans.intl_pool_minutes, x seats) lasts, then the rate applies
  INTERNATIONAL  everything else: the destination's own rate from the first second
  CAMPAIGN       a dialer leg: minutes counted like DOMESTIC against the dialer pool;
                 the rate shown is the rate card's, for reference only
  UNRATED        no rate row matched the dialled number: flagged, never guessed

How a minute is priced: the plan's outbound rate card (call_rates, longest dialprefix
match, the same rule the rest of the platform uses), and the card's own billing
blocks (whole first block, then whole progressive blocks - billed_seconds()).

Where a call comes from: each tenant's call_history, written by /opt/cdr-ingest.py.
Reads are per tenant, idempotent on (db_name, call_history.id); a tenant that fails
does not stop the others.

Run without --apply to see what would be written. --apply writes the ledger.
"""
import glob
import json
import os
import re
import unicodedata
import sys
import datetime
import decimal

import pymysql
from usage_rating_evidence import SNAPSHOT_DDL, snapshot_for, write_report_rows

ENV_FILE = "/var/www/prod/default-api/.env"
MODE = "report"
BATCH = 2000
UNLIMITED = 999_999_999
DEFAULT_DOMESTIC = {"US", "CA"}


def load_env(path):
    env = {}
    with open(path) as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip().strip('"').strip("'")
    return env


def connect(env, db=None):
    return pymysql.connect(
        host=env["DB_HOST"], port=int(env.get("DB_PORT") or 3306),
        user=env["DB_USER"], password=env["DB_PASSWORD"],
        database=db or env["DB_NAME"], charset="utf8mb4",
        cursorclass=pymysql.cursors.DictCursor, autocommit=True,
    )


# ----------------------------------------------------------------------------- pure logic
def _int(v):
    try:
        return int(v or 0)
    except (TypeError, ValueError):
        return 0


def billed_seconds(billsec, first_block, next_block):
    """Seconds charged under a rate card: the whole first block as soon as the call
    connects, then whole progressive blocks. Same rule as the CDR ingest uses."""
    billsec = _int(billsec)
    if billsec <= 0:
        return 0
    first = _int(first_block) or 1
    step = _int(next_block) or first
    if billsec <= first:
        return first
    return first + (-(-(billsec - first) // step)) * step


def normalise(dest):
    """Digits of the dialled number in international form without '+'.
    None for anything that is not a phone number (extension, conference, token)."""
    s = str(dest or "").strip()
    if not s or not re.match(r"^\+?[\d\s\-().]+$", s):
        return None
    d = re.sub(r"\D", "", s)
    if d.startswith("011") and len(d) > 11:      # US international dialling prefix
        d = d[3:]
    elif d.startswith("00") and len(d) > 10:      # European international prefix
        d = d[2:]
    if len(d) <= 7:                               # an extension or a short code
        return None
    if len(d) == 10:                              # a bare NANP number
        d = "1" + d
    return d


meter_normalise = normalise  # the router's name for this function


# --- copied verbatim from dialplan-router router/admission.py @ d51467d (tests/test_dial_parity.py keeps them equal)
GATE_MIN_E164_DIGITS = 7  # Niue +683 xxxx and Tokelau +690 xxxx are the shortest real numbers


def gate_dial_digits(dest):
    """(leading +, ASCII digits, clean) of what the carrier is sent. Clean = only digits, one leading +, and
    separator junk (spaces, punctuation, symbols, invisible marks); a letter or a later + means not a dial string."""
    s = unicodedata.normalize("NFKC", str(dest or ""))
    plus, out, clean = False, [], True
    for ch in s:
        if ch == "+":
            if out or plus:
                clean = False  # "77701🇺🇸+1213…": a + after digits is not one number
            plus = True
        elif ch.isdecimal():
            out.append(str(unicodedata.decimal(ch)))
        elif unicodedata.category(ch)[0] in ("L", "M"):
            clean = False  # letters: a routing token or a uuid, never something a carrier dials
    return plus, "".join(out), clean


def gate_number(dest):
    """The number the gate prices: the meter's reading of the carrier-bound digits, stricter where they are unambiguous.

    00/011 reach the carrier as typed, so they always mean abroad; a typed + means E.164 from 7 digits up.
    + with exactly 10 digits stays NANP (the carrier gets the same digits as a bare 10-digit dial).
    Anything that is not a clean dial string keeps the meter's own reading of the raw text.
    """
    plus, d, clean = gate_dial_digits(dest)
    if not clean:
        return meter_normalise(dest)
    if not d:
        return None
    for prefix in ("011", "00"):
        if d.startswith(prefix) and len(d) - len(prefix) >= GATE_MIN_E164_DIGITS:
            return d[len(prefix):]
    if plus and GATE_MIN_E164_DIGITS <= len(d) <= 9:
        return d
    return meter_normalise(("+" if plus else "") + d)
# --- end of copy


def carrier_number(dest):
    """Outbound only: the number the carrier is sent, read exactly as the router's credit gate reads it."""
    return gate_number(dest)


def match_rate(digits, rates):
    """Longest dialprefix that is a prefix of the number. `rates` is the card's rows
    sorted by prefix length, longest first."""
    for r in rates:
        if digits.startswith(r["dialprefix"]):
            return r
    return None


def parse_countries(value):
    """plans.call_countries / intl_pool_countries -> set of ISO2. Accepts a JSON list of
    strings or of {country_code_iso2} objects, or a Python list already."""
    if value is None:
        return set()
    if isinstance(value, (bytes, str)):
        try:
            value = json.loads(value)
        except Exception:
            return set()
    out = set()
    for item in value if isinstance(value, list) else []:
        code = item.get("country_code_iso2") if isinstance(item, dict) else item
        if code:
            out.add(str(code).strip().upper())
    return out


def classify(row, company, plan, rates):
    """One call_history row -> the ledger fields (bucket, minutes, rate...). Pure."""
    digits = carrier_number(row.get("destination_number"))
    billsec = _int(row.get("billsec"))
    out = {
        "destination": str(row.get("destination_number") or "")[:32],
        "iso2": None, "dest_type": None, "rate": None,
        "billsec": billsec, "billed_sec": billsec, "minutes": round(billsec / 60.0, 2),
    }
    if digits is None:
        return {**out, "klass": "INTERNAL"}
    rate = match_rate(digits, rates)
    if not rate:
        return {**out, "klass": "UNRATED"}
    billed = billed_seconds(billsec, rate.get("billingblock"), rate.get("progressiveblock"))
    iso2 = str(rate.get("alpha2code") or "").upper() or None
    dtype = str(rate.get("type") or "")
    out.update({"iso2": iso2, "dest_type": dtype, "rate": float(rate.get("rate") or 0),
                "billed_sec": billed, "minutes": round(billed / 60.0, 2)})
    domestic = parse_countries(plan.get("call_countries")) or DEFAULT_DOMESTIC
    pool = parse_countries(plan.get("intl_pool_countries"))
    if str(row.get("forward_type") or "").upper() == "CAMPAIGN":
        return {**out, "klass": "CAMPAIGN"}
    if iso2 in domestic:
        return {**out, "klass": "DOMESTIC"}
    if iso2 in pool and dtype.lower() == "landline":
        return {**out, "klass": "POOL"}
    return {**out, "klass": "INTERNATIONAL"}


def cover(klass, minutes, rate, budget):
    """Split a call's minutes into covered-by-plan and charged. `budget` is a dict of
    remaining minutes per bucket for this company this cycle (None = unlimited)."""
    if klass in ("INTERNAL",):
        return minutes, 0.0
    if klass == "UNRATED":
        return 0.0, None
    if klass == "INTERNATIONAL":
        return 0.0, round(minutes * (rate or 0), 4)
    key = "pool" if klass == "POOL" else "domestic"
    left = budget.get(key)
    if left is None:                              # unlimited
        return minutes, 0.0
    covered = max(0.0, min(minutes, left))
    budget[key] = round(left - covered, 2)
    charged_min = round(minutes - covered, 2)
    return covered, round(charged_min * (rate or 0), 4)


# ----------------------------------------------------------------------------- database
LEDGER_DDL = """
CREATE TABLE IF NOT EXISTS usage_meter (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  db_name VARCHAR(64) NOT NULL,
  call_history_id BIGINT NOT NULL,
  xml_cdr_uuid VARCHAR(36) NULL,
  company_uuid VARCHAR(36) NULL,
  plan_uuid VARCHAR(36) NULL,
  start_stamp DATETIME NULL,
  direction VARCHAR(10) NULL,
  destination VARCHAR(32) NULL,
  iso2 VARCHAR(4) NULL,
  dest_type VARCHAR(10) NULL,
  klass VARCHAR(14) NOT NULL,
  billsec INT NOT NULL DEFAULT 0,
  billed_sec INT NOT NULL DEFAULT 0,
  minutes DECIMAL(10,2) NOT NULL DEFAULT 0,
  rate DECIMAL(10,4) NULL,
  covered_min DECIMAL(10,2) NOT NULL DEFAULT 0,
  would_charge DECIMAL(10,4) NULL,
  mode VARCHAR(8) NOT NULL DEFAULT 'report',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_call (db_name, call_history_id),
  KEY k_company_cycle (company_uuid, start_stamp),
  KEY k_klass (klass)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
"""

LEDGER_COLS = ["db_name", "call_history_id", "xml_cdr_uuid", "company_uuid", "plan_uuid", "start_stamp", "direction",
               "destination", "iso2", "dest_type", "klass", "billsec", "billed_sec", "minutes", "rate", "covered_min",
               "would_charge", "mode"]


def cycle_start(company):
    """The billing cycle this call falls in: the plan's start date, else the 1st of the month."""
    d = company.get("plan_start_date")
    if isinstance(d, datetime.datetime):
        return d
    if isinstance(d, datetime.date):
        return datetime.datetime.combine(d, datetime.time())
    today = datetime.date.today()
    return datetime.datetime(today.year, today.month, 1)


def load_rates(main, ratecard_uuid, cache):
    if ratecard_uuid in cache:
        return cache[ratecard_uuid]
    with main.cursor() as cur:
        cur.execute("select dialprefix, alpha2code, type, rate, billingblock, progressiveblock from call_rates "
                    "where ratecard_uuid = %s and status = 'A' and dialprefix is not null and dialprefix <> ''",
                    (ratecard_uuid,))
        rows = [dict(r) for r in cur.fetchall()]
    rows.sort(key=lambda r: -len(str(r["dialprefix"])))
    cache[ratecard_uuid] = rows
    return rows


def table_exists(main, name):
    with main.cursor() as cur:
        cur.execute("select count(*) as n from information_schema.tables where table_schema = database() and table_name = %s", (name,))
        return int(cur.fetchone()["n"]) > 0


def column_exists(main, table, column):
    with main.cursor() as cur:
        cur.execute("select count(*) as n from information_schema.columns where table_schema = database() "
                    "and table_name = %s and column_name = %s", (table, column))
        return int(cur.fetchone()["n"]) > 0


ADDON_POOL_PER_SEAT = 2000   # the "International calling pool" add-on: 2,000 landline minutes per seat bought


def addon_pool_minutes(rows):
    """Extra pooled minutes from the add-on: 2,000 per unit of 'international' held
    (ACTIVE, or CANCELLED but paid for until the period ends). Rows are dicts with
    addon_id, qty, status - pure so it can be tested without a database."""
    total = 0
    for r in rows or []:
        if (r or {}).get("addon_id") != "international":
            continue
        if (r or {}).get("status") not in ("ACTIVE", "CANCELLED"):
            continue
        total += max(0, _int(r.get("qty"))) * ADDON_POOL_PER_SEAT
    return float(total)


def budget_for(main, company, plan, since, ledger_ready, addons_ready=False):
    """Remaining covered minutes this cycle, from what the ledger already recorded.
    None means unlimited; 0.0 means no allowance at all."""
    allowance = _int(company.get("call_duration"))
    domestic = None if allowance >= UNLIMITED else float(allowance)
    seats = max(1, _int(company.get("licenses")))
    pool = float(_int(plan.get("intl_pool_minutes")) * seats)   # 0.0 when the plan has no pool
    if addons_ready:
        with main.cursor() as cur:
            cur.execute("select addon_id, qty, status from company_addons where company_uuid = %s and addon_id = 'international'",
                        (company["uuid"],))
            pool += addon_pool_minutes(cur.fetchall())
    used = {}
    if ledger_ready:
        with main.cursor() as cur:
            cur.execute("select klass, coalesce(sum(covered_min),0) as used from usage_meter "
                        "where company_uuid = %s and start_stamp >= %s and klass in ('DOMESTIC','CAMPAIGN','POOL') group by klass",
                        (company["uuid"], since))
            used = {r["klass"]: float(r["used"]) for r in cur.fetchall()}
    if domestic is not None:
        domestic = max(0.0, domestic - used.get("DOMESTIC", 0.0) - used.get("CAMPAIGN", 0.0))
    pool = max(0.0, pool - used.get("POOL", 0.0))
    return {"domestic": domestic, "pool": pool}


def run_meter(main_db, env, apply_):
    if apply_:
        with main_db.cursor() as cur:
            cur.execute(LEDGER_DDL)
            cur.execute(SNAPSHOT_DDL)
    # A dry run may happen before the schema step: read what exists, say what is missing.
    ledger_ready = table_exists(main_db, "usage_meter")
    addons_ready = table_exists(main_db, "company_addons")   # add-on purchases (plans-billing/addons); pool grows with the international add-on
    pool_ready = column_exists(main_db, "plans", "intl_pool_minutes")
    if not pool_ready:
        print("  note: plans.intl_pool_* not present yet - every non-domestic call reads as INTERNATIONAL until usage-meter.sql runs")
    if not ledger_ready:
        print("  note: usage_meter table not present yet - reading every answered outbound call from the start")

    with main_db.cursor() as cur:
        cur.execute("select uuid, db_name, plan_uuid, licenses, call_duration, plan_start_date from companies "
                    "where db_name is not null and db_name <> '' and deleted_at is null")
        companies = {r["db_name"]: dict(r) for r in cur.fetchall()}
        pool_cols = ", intl_pool_minutes, intl_pool_countries" if pool_ready else ""
        cur.execute("select uuid, plan_name, product_line, outbound_ratecard_uuid, call_countries" + pool_cols + " from plans")
        plans = {r["uuid"]: dict(r) for r in cur.fetchall()}
        watermark = {}
        if ledger_ready:
            cur.execute("select db_name, max(call_history_id) as top from usage_meter group by db_name")
            watermark = {r["db_name"]: int(r["top"] or 0) for r in cur.fetchall()}

    rate_cache = {}
    totals = {}
    seen = 0
    for db, company in sorted(companies.items()):
        plan = plans.get(company.get("plan_uuid") or "")
        if not plan or not plan.get("outbound_ratecard_uuid"):
            continue
        try:
            tenant = connect(env, db)
        except Exception as exc:
            print(f"  [{db}] cannot connect: {exc}")
            continue
        try:
            with tenant.cursor() as cur:
                cur.execute(
                    "select id, xml_cdr_uuid, accountcode, direction, destination_number, billsec, start_stamp, "
                    "forward_type, status from call_history where id > %s and direction = 'Outbound' and billsec > 0 "
                    "and (is_deleted is null or is_deleted <> 'Y') and (is_voicemail is null or is_voicemail = 0) "
                    "order by id limit %s",
                    (watermark.get(db, 0), BATCH))
                rows = cur.fetchall()
        except Exception as exc:
            print(f"  [{db}] cannot read call_history: {exc}")
            tenant.close()
            continue
        tenant.close()
        if not rows:
            continue

        rates = load_rates(main_db, plan["outbound_ratecard_uuid"], rate_cache)
        since = cycle_start(company)
        budget = budget_for(main_db, company, plan, since, ledger_ready, addons_ready)
        out_rows = []
        for r in rows:
            c = classify(r, company, plan, rates)
            budget_before = dict(budget)
            covered, charge = cover(c["klass"], c["minutes"], c["rate"], budget)
            rec = {
                "db_name": db, "call_history_id": int(r["id"]), "xml_cdr_uuid": r.get("xml_cdr_uuid"),
                "company_uuid": company["uuid"], "plan_uuid": plan["uuid"], "start_stamp": r.get("start_stamp"),
                "direction": r.get("direction"), **c, "covered_min": covered, "would_charge": charge, "mode": MODE,
            }
            digits = carrier_number(r.get("destination_number"))
            rec["rating_evidence"] = snapshot_for(
                r, company, plan, match_rate(digits, rates) if digits else None,
                budget_before, budget, rec,
            )
            out_rows.append(rec)
            t = totals.setdefault(company["uuid"], {"db": db, "plan": plan["plan_name"], "calls": 0, "by": {}})
            t["calls"] += 1
            b = t["by"].setdefault(c["klass"], {"min": 0.0, "covered": 0.0, "charge": 0.0, "unrated": 0})
            b["min"] += c["minutes"]; b["covered"] += covered
            if charge is None:
                b["unrated"] += 1
            else:
                b["charge"] += charge
        if apply_:
            seen += write_report_rows(main_db, out_rows, LEDGER_COLS)
        else:
            seen += len(out_rows)
            for rec in out_rows[:8]:
                print(f"  [{db}] #{rec['call_history_id']} {str(rec['start_stamp'])[:16]} -> {rec['destination']:>16} "
                      f"{rec['klass']:13} {rec['iso2'] or '--':2} {rec['dest_type'] or '':8} "
                      f"{rec['minutes']:6.2f} min  covered {rec['covered_min']:6.2f}  rate {rec['rate'] if rec['rate'] is not None else '-'}"
                      f"  would charge {rec['would_charge'] if rec['would_charge'] is not None else 'UNRATED'}")
            if len(out_rows) > 8:
                print(f"  [{db}] ... {len(out_rows) - 8} more")

    print()
    print(f"{'WROTE' if apply_ else 'WOULD WRITE'} {seen} ledger rows across {len(totals)} companies")
    for cu, t in totals.items():
        print(f"  {t['db']:32} {t['plan']:28} calls={t['calls']}")
        for k, b in sorted(t["by"].items()):
            extra = f"  unrated={b['unrated']}" if b["unrated"] else ""
            print(f"      {k:13} {b['min']:8.2f} min  covered {b['covered']:8.2f}  would charge ${b['charge']:.4f}{extra}")
    if not apply_:
        print("  DRY RUN - nothing written")


def main():
    apply_ = "--apply" in sys.argv
    env = load_env(ENV_FILE)
    main_db = connect(env)
    acquired = False
    try:
        with main_db.cursor() as cur:
            cur.execute("select get_lock('unified_usage_meter_report', 0) as acquired")
            acquired = int(cur.fetchone().get("acquired") or 0) == 1
        if not acquired:
            print("Another usage report is running; this tick was skipped")
            return
        run_meter(main_db, env, apply_)
    finally:
        if acquired:
            with main_db.cursor() as cur:
                cur.execute("select release_lock('unified_usage_meter_report')")
        main_db.close()


if __name__ == "__main__":
    main()
