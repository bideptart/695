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

A ledger row is never deleted. If a call stops being billable after it was
metered - cdr-ingest.py later decides it was a hidden child leg, or voicemail -
the row is marked mode='voided' with a reason and stops consuming allowance.
Reversing any wallet debit it produced is charge-ledger.py's job, not this
script's: this one is report-only and moves no money.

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
import usage_meter_extras
import metering_lock

# Overridable so tests can point at a fixture env; unset it is the live path.
ENV_FILE = os.environ.get("METERING_ENV_FILE", "/var/www/prod/default-api/.env")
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


# The predicate that decides a call is billable. Named once, because the
# re-check below has to ask exactly the same question as the forward scan.
METERABLE = ("direction = 'Outbound' and billsec > 0 "
             "and (is_deleted is null or is_deleted <> 'Y') "
             "and (is_voicemail is null or is_voicemail = 0)")
SOURCE_COLS = ("id, xml_cdr_uuid, accountcode, direction, destination_number, billsec, "
               "start_stamp, forward_type, status")
# How far below the mark to look for a call that became billable late.
RECHECK_WINDOW = int(os.environ.get("METERING_RECHECK_WINDOW", "5000"))


def read_meterable(tenant, main_db, db, mark):
    """Every billable call this tenant has that is not in the ledger yet.

    D-PA4-1. A forward scan on `id > mark` alone is not enough, because a call
    can become billable AFTER the mark has already passed its id:

      1. one leg of a call arrives first and is inserted HIDDEN (is_deleted='Y')
         because it looks like a child/ring leg  -> say it gets id 7
      2. another call arrives and is metered normally                 -> id 8,
         and the mark advances to 8
      3. the first call's sibling leg finally arrives, and the merge UPDATE
         writes the real direction and billsec onto id 7 AND flips is_deleted
         back to 'N' (cdr-ingest.py MERGE_COLS plus the is_deleted in the merge
         statement)

    Row 7 is now billable, but 7 < 8, so the forward scan never looks at it
    again and that call is never charged for. So after the forward scan, a
    BOUNDED window below the mark is re-checked for billable calls that have no
    ledger row. Bounded because the alternative is rescanning every call the
    tenant has ever made, every 60 seconds.

    Safe against double-metering twice over: the ids already in the ledger are
    excluded here, and write_report_rows() still uses `insert ignore`.

    For a tenant with no late merges this returns exactly what the forward scan
    alone returned, which is why the golden regression is unaffected."""
    with tenant.cursor() as cur:
        cur.execute(f"select {SOURCE_COLS} from call_history "
                    f"where id > %s and {METERABLE} order by id limit %s", (mark, BATCH))
        rows = list(cur.fetchall())
    if mark <= 0 or RECHECK_WINDOW <= 0 or len(rows) >= BATCH:
        return rows

    floor = max(0, mark - RECHECK_WINDOW)
    with tenant.cursor() as cur:
        cur.execute(f"select id from call_history where id > %s and id <= %s and {METERABLE} order by id",
                    (floor, mark))
        candidates = [int(r["id"]) for r in cur.fetchall()]
    if not candidates:
        return rows

    metered = set()
    for start in range(0, len(candidates), 1000):
        chunk = candidates[start:start + 1000]
        holes = ", ".join(["%s"] * len(chunk))
        with main_db.cursor() as cur:
            # No `service` predicate: that column only exists after schema/002,
            # and it is redundant here anyway - a message row has a NULL
            # call_history_id and can never match a list of integers.
            cur.execute(f"select call_history_id from usage_meter "
                        f"where db_name = %s and direction = 'Outbound' "
                        f"and call_history_id in ({holes})", [db] + chunk)
            metered.update(int(r["call_history_id"]) for r in cur.fetchall())
    missing = [i for i in candidates if i not in metered][:max(0, BATCH - len(rows))]
    if not missing:
        return rows

    holes = ", ".join(["%s"] * len(missing))
    with tenant.cursor() as cur:
        cur.execute(f"select {SOURCE_COLS} from call_history where id in ({holes}) and {METERABLE}", missing)
        late = list(cur.fetchall())
    print(f"  [{db}] {len(late)} call(s) became billable after the mark passed them (late merge) - metering now")
    return sorted(late + rows, key=lambda r: int(r["id"]))


VOID_REASONS = (
    ("is_deleted = 'Y'", "hidden_child_leg"),
    ("is_voicemail = 1", "voicemail"),
    ("billsec <= 0", "zero_billsec"),
    ("direction <> 'Outbound'", "direction_changed"),
)


def reconcile_ledger(tenant, main_db, db, mark, apply_):
    """Void ledger rows whose call stopped being billable, and un-void any that
    became billable again. The mirror of the late-merge case D-PA4-1.

    cdr-ingest.py can decide AFTER a call was metered that the row was really a
    hidden child leg, or was voicemail. The ledger then holds a charge for a
    call that is no longer there. Measured on 181 on 22 Sep 2026: 113 such rows
    since 3 August across 11 companies - 72 hidden child legs and 41 voicemail.

    A ledger row is NEVER deleted. It is marked mode='voided' with a reason, so
    the history stays readable and a reversal has a row to point at. This
    function moves NO money: usage-meter.py is report-only and its header says
    so. charge-ledger.py reverses the wallet for voided rows, because that is
    the script that owns money.

    Scoped to the same bounded window as the re-check, for the same reason."""
    if mark <= 0 or RECHECK_WINDOW <= 0:
        return {}
    floor = max(0, mark - RECHECK_WINDOW)
    with main_db.cursor() as cur:
        cur.execute("select id, call_history_id, mode from usage_meter "
                    "where db_name = %s and direction = 'Outbound' "
                    "and call_history_id > %s and call_history_id <= %s "
                    "and mode in ('report', 'charged', 'voided')", (db, floor, mark))
        ledger = {int(r["call_history_id"]): r for r in cur.fetchall()}
    if not ledger:
        return {}

    ids = sorted(ledger)
    holes = ", ".join(["%s"] * len(ids))
    with tenant.cursor() as cur:
        cur.execute(f"select id, is_deleted, is_voicemail, billsec, direction "
                    f"from call_history where id in ({holes})", ids)
        source = {int(r["id"]): r for r in cur.fetchall()}

    changes = {}
    for call_id, row in ledger.items():
        call = source.get(call_id)
        if call is None:
            reason = "source_row_gone"
        else:
            reason = None
            if str(call.get("is_deleted") or "N").upper() == "Y":
                reason = "hidden_child_leg"
            elif int(call.get("is_voicemail") or 0) == 1:
                reason = "voicemail"
            elif int(call.get("billsec") or 0) <= 0:
                reason = "zero_billsec"
            elif str(call.get("direction") or "") != "Outbound":
                reason = "direction_changed"
        if reason and row["mode"] != "voided":
            changes[row["id"]] = reason
        elif not reason and row["mode"] == "voided":
            changes[row["id"]] = None          # billable again: un-void it

    if not changes or not apply_:
        return {reason or "restored": 1 for reason in changes.values()} if changes else {}

    counts = {}
    with main_db.cursor() as cur:
        for ledger_id, reason in changes.items():
            if reason:
                cur.execute("update usage_meter set mode = 'voided', void_reason = %s, "
                            "voided_at = now() where id = %s", (reason, ledger_id))
            else:
                cur.execute("update usage_meter set mode = 'report', void_reason = null, "
                            "voided_at = null where id = %s", (ledger_id,))
            key = reason or "restored"
            counts[key] = counts.get(key, 0) + 1
    return counts


def count_unclassified(tenant):
    """Answered calls no meter will ever look at, because direction is NULL.

    D-PA4-3. The outbound meter wants direction='Outbound' and the inbound
    meter wants 'Inbound', so a row with neither falls between them silently.
    Counting them does not price them - guessing a direction would be guessing
    a rate - but a number nobody can see is a number nobody fixes."""
    try:
        with tenant.cursor() as cur:
            cur.execute("select count(*) as n from call_history where billsec > 0 and direction is null "
                        "and (is_deleted is null or is_deleted <> 'Y') "
                        "and (is_voicemail is null or is_voicemail = 0)")
            return int(cur.fetchone()["n"] or 0)
    except Exception:
        return 0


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
            # mode <> 'voided': a call that turned out not to be billable must
            # give its allowance back, or the customer keeps paying for it.
            cur.execute("select klass, coalesce(sum(covered_min),0) as used from usage_meter "
                        "where company_uuid = %s and start_stamp >= %s and mode <> 'voided' "
                        "and klass in ('DOMESTIC','CAMPAIGN','POOL') group by klass",
                        (company["uuid"], since))
            used = {r["klass"]: float(r["used"]) for r in cur.fetchall()}
    if domestic is not None:
        domestic = max(0.0, domestic - used.get("DOMESTIC", 0.0) - used.get("CAMPAIGN", 0.0))
    pool = max(0.0, pool - used.get("POOL", 0.0))
    return {"domestic": domestic, "pool": pool}


def run_meter(main_db, env, apply_, message_source=None):
    if apply_:
        with main_db.cursor() as cur:
            cur.execute(LEDGER_DDL)
            cur.execute(SNAPSHOT_DDL)
    # A dry run may happen before the schema step: read what exists, say what is missing.
    ledger_ready = table_exists(main_db, "usage_meter")
    addons_ready = table_exists(main_db, "company_addons")   # add-on purchases (plans-billing/addons); pool grows with the international add-on
    pool_ready = column_exists(main_db, "plans", "intl_pool_minutes")
    void_ready = column_exists(main_db, "usage_meter", "void_reason")
    deleted_ready = column_exists(main_db, "usage_meter", "company_deleted_at")  # D-PA4-11, schema/006
    ledger_cols = (LEDGER_COLS + ["company_deleted_at"]) if deleted_ready else LEDGER_COLS
    if not pool_ready:
        print("  note: plans.intl_pool_* not present yet - every non-domestic call reads as INTERNATIONAL until usage-meter.sql runs")
    if not ledger_ready:
        print("  note: usage_meter table not present yet - reading every answered outbound call from the start")

    with main_db.cursor() as cur:
        # toll_free_duration, free_sms and free_mms are read only by the inbound
        # and message meters. Selecting them cannot change outbound rating:
        # classify(), cover() and budget_for() never look at them.
        # deleted_at is read, not filtered on: D-PA4-11 found that excluding it
        # here made a soft-deleted company's calls permanently unmetered. The
        # outbound loop below decides what to do with a deleted company; the
        # inbound/message meters still only ever see the non-deleted ones, via
        # `companies` further down, so nothing about them changes here.
        cur.execute("select uuid, db_name, plan_uuid, licenses, call_duration, plan_start_date, "
                    "toll_free_duration, free_sms, free_mms, deleted_at from companies "
                    "where db_name is not null and db_name <> ''")
        companies_all = {r["db_name"]: dict(r) for r in cur.fetchall()}
        companies = {db: c for db, c in companies_all.items() if not c.get("deleted_at")}
        pool_cols = ", intl_pool_minutes, intl_pool_countries" if pool_ready else ""
        # The four extra cards are read only by the inbound and message meters.
        cur.execute("select uuid, plan_name, product_line, outbound_ratecard_uuid, call_countries, "
                    "inbound_ratecard_uuid, sms_rate_card_uuid, mms_rate_card_uuid, fax_rate_card_uuid"
                    + pool_cols + " from plans")
        plans = {r["uuid"]: dict(r) for r in cur.fetchall()}
        watermark = {}
        if ledger_ready:
            # Outbound rows only: the inbound meter writes to this same table
            # from the same call_history, and a shared mark would let one meter
            # skip rows the other had already passed. Every row this meter has
            # ever written carries direction='Outbound' (measured on 181,
            # 21 Sep 2026: 4,748 of 4,748), so this changes nothing today.
            cur.execute("select db_name, max(call_history_id) as top from usage_meter "
                        "where direction = 'Outbound' group by db_name")
            watermark = {r["db_name"]: int(r["top"] or 0) for r in cur.fetchall()}

    rate_cache = {}
    totals = {}
    seen = 0
    unclassified = 0
    voided = {}
    for db, company in sorted(companies_all.items()):
        deleted_at = company.get("deleted_at")
        if deleted_at and not deleted_ready:
            # D-PA4-11: this database has not run schema/006 yet, so there is
            # nowhere to record that the company was deleted. Refuse to meter
            # it rather than write a row that looks like any other - the same
            # outcome as today, until the migration lands.
            continue
        plan = plans.get(company.get("plan_uuid") or "")
        unrated_reason = None
        if not plan or not plan.get("outbound_ratecard_uuid"):
            if not deleted_at:
                continue
            # D-PA4-11: a soft-deleted company can have lost its plan row or
            # its rate card entirely. Meter its calls anyway - never guessing
            # a rate - so they land UNRATED with a reason instead of vanishing.
            unrated_reason = "plan_gone" if not plan else "ratecard_gone"
            plan = plan or {}
        try:
            tenant = connect(env, db)
        except Exception as exc:
            print(f"  [{db}] cannot connect: {exc}")
            continue
        try:
            rows = read_meterable(tenant, main_db, db, watermark.get(db, 0))
            unclassified += count_unclassified(tenant)
            if void_ready:
                for reason, n in reconcile_ledger(tenant, main_db, db,
                                                  watermark.get(db, 0), apply_).items():
                    voided[reason] = voided.get(reason, 0) + n
        except Exception as exc:
            print(f"  [{db}] cannot read call_history: {exc}")
            tenant.close()
            continue
        tenant.close()
        if not rows:
            continue

        rates = [] if unrated_reason else load_rates(main_db, plan["outbound_ratecard_uuid"], rate_cache)
        since = cycle_start(company)
        budget = budget_for(main_db, company, plan, since, ledger_ready, addons_ready)
        out_rows = []
        deleted_flagged = 0
        for r in rows:
            c = classify(r, company, plan, rates)
            budget_before = dict(budget)
            covered, charge = cover(c["klass"], c["minutes"], c["rate"], budget)
            rec = {
                "db_name": db, "call_history_id": int(r["id"]), "xml_cdr_uuid": r.get("xml_cdr_uuid"),
                "company_uuid": company["uuid"], "plan_uuid": company.get("plan_uuid"), "start_stamp": r.get("start_stamp"),
                "direction": r.get("direction"), **c, "covered_min": covered, "would_charge": charge, "mode": MODE,
            }
            if deleted_ready:
                rec["company_deleted_at"] = deleted_at
                if deleted_at and r.get("start_stamp") and r["start_stamp"] > deleted_at:
                    deleted_flagged += 1   # D-PA4-11: a call placed after the company was deleted
            digits = carrier_number(r.get("destination_number"))
            rec["rating_evidence"] = snapshot_for(
                r, company, plan, match_rate(digits, rates) if digits else None,
                budget_before, budget, rec,
                unrated_reason=unrated_reason if c["klass"] == "UNRATED" else None,
            )
            out_rows.append(rec)
            t = totals.setdefault(company["uuid"], {"db": db, "plan": plan.get("plan_name") or "(deleted, no plan)", "calls": 0, "by": {}})
            t["calls"] += 1
            b = t["by"].setdefault(c["klass"], {"min": 0.0, "covered": 0.0, "charge": 0.0, "unrated": 0})
            b["min"] += c["minutes"]; b["covered"] += covered
            if charge is None:
                b["unrated"] += 1
            else:
                b["charge"] += charge
        if unrated_reason:
            print(f"  [{db}] soft-deleted company's {unrated_reason.replace('_', ' ')} - "
                  f"{len(out_rows)} call(s) metered UNRATED, never a guessed rate - D-PA4-11")
        if deleted_flagged:
            print(f"  [{db}] {deleted_flagged} call(s) placed AFTER this company was deleted "
                  f"({deleted_at}) - flagged for the switch lane, D-PA4-11")
        if apply_:
            seen += write_report_rows(main_db, out_rows, ledger_cols)
        else:
            seen += len(out_rows)
            for rec in out_rows[:8]:
                print(f"  [{db}] #{rec['call_history_id']} {str(rec['start_stamp'])[:16]} -> {rec['destination']:>16} "
                      f"{rec['klass']:13} {rec['iso2'] or '--':2} {rec['dest_type'] or '':8} "
                      f"{rec['minutes']:6.2f} min  covered {rec['covered_min']:6.2f}  rate {rec['rate'] if rec['rate'] is not None else '-'}"
                      f"  would charge {rec['would_charge'] if rec['would_charge'] is not None else 'UNRATED'}")
            if len(out_rows) > 8:
                print(f"  [{db}] ... {len(out_rows) - 8} more")

    # The two newer meters run after the outbound pass, over the same companies
    # and plans, and share nothing with it but the connection. They stand down
    # until schema/002 has added usage_meter.service.
    extra_lines = run_extra_meters(main_db, env, companies, plans, apply_, message_source)

    print()
    print(f"{'WROTE' if apply_ else 'WOULD WRITE'} {seen} ledger rows across {len(totals)} companies")
    for cu, t in totals.items():
        print(f"  {t['db']:32} {t['plan']:28} calls={t['calls']}")
        for k, b in sorted(t["by"].items()):
            extra = f"  unrated={b['unrated']}" if b["unrated"] else ""
            print(f"      {k:13} {b['min']:8.2f} min  covered {b['covered']:8.2f}  would charge ${b['charge']:.4f}{extra}")
    if voided:
        print("  ledger rows whose call stopped being billable "
              f"({'voided' if apply_ else 'would void'}):")
        for reason, n in sorted(voided.items()):
            print(f"      {reason:20} {n}")
        print("      nothing was deleted; run charge-ledger.py to reverse any wallet debit")
    if unclassified:
        print(f"  {unclassified} answered call(s) have no direction and are metered by NOBODY "
              f"(not outbound, not inbound) - see D-PA4-3")
    for line in extra_lines:
        print(line)
    if not apply_:
        print("  DRY RUN - nothing written")


def run_extra_meters(main_db, env, companies, plans, apply_, message_source):
    """Inbound calls and messages (pack W3.4). Returns lines for the summary.

    Wrapped end to end: these meters are additive, and a failure in either must
    not fail the run that produced the outbound figures above it."""
    if not usage_meter_extras.ledger_ready_for_extras(column_exists, main_db):
        return ["  note: usage_meter.service not present - inbound and message metering "
                "stood down until schema/002-usage-meter-service.up.sql has run"]
    helpers = {"connect": connect, "normalise": normalise, "match_rate": match_rate,
               "billed_seconds": billed_seconds, "load_rates": load_rates,
               "cycle_start": cycle_start}
    lines = []
    verb = "WROTE" if apply_ else "WOULD WRITE"
    try:
        n, summary = usage_meter_extras.run_inbound(main_db, env, companies, plans, apply_, helpers)
        lines.append(f"{verb} {n} inbound ledger rows")
        for db, by in sorted(summary.items()):
            lines.append(f"  {db:32} " + "  ".join(f"{k}={v}" for k, v in sorted(by.items())))
    except Exception as exc:
        lines.append(f"  inbound metering failed, outbound figures unaffected: {exc}")
    try:
        n, summary = usage_meter_extras.run_messages(main_db, env, companies, plans, apply_,
                                                     helpers, message_source)
        lines.append(f"{verb} {n} message ledger rows")
        for db, by in sorted(summary.items()):
            lines.append(f"  {db:32} " + "  ".join(f"{k}={v}" for k, v in sorted(by.items())))
    except Exception as exc:
        lines.append(f"  message metering failed, outbound figures unaffected: {exc}")
    return lines


def open_message_source(env):
    """The live message store, or None if it cannot be opened.

    SMS and MMS are in one shared MongoDB collection and fax is in a per-tenant
    MongoDB - there is no message table in MySQL anywhere on 181. See
    message_sources.py for the measurement behind that statement. None here
    means messages are not metered this tick; it never stops the other meters."""
    # A test seam: a file of already-mapped events stands in for the message
    # store. Unset in production, where this whole branch is skipped.
    fixture = os.environ.get("METERING_MESSAGE_FIXTURE")
    if fixture:
        from message_sources import FixtureMessageSource
        with open(fixture) as fh:
            return FixtureMessageSource(json.load(fh))
    if not env.get("DB_CONNECTION_STR"):
        return None
    try:
        from message_sources import MongoMessageSource
        return MongoMessageSource(env["DB_CONNECTION_STR"], env.get("DB_NAME_MONGO") or env["DB_NAME"])
    except Exception as exc:
        print(f"  note: message store not opened, messages not metered this run: {exc}")
        return None


def main():
    apply_ = "--apply" in sys.argv
    env = load_env(ENV_FILE)
    # A local lock in front of the existing named MySQL lock, which is left
    # exactly as it was. The database lock needs a connection to take it and is
    # released if that connection drops mid-run; flock is held by the kernel for
    # the life of the process and survives a SIGKILL.
    with metering_lock.single_instance(
            "usage-meter",
            on_busy="Another usage report is running; this tick was skipped") as mine:
        if not mine:
            return
        _run_locked(env, apply_)


def _run_locked(env, apply_):
    main_db = connect(env)
    acquired = False
    try:
        with main_db.cursor() as cur:
            cur.execute("select get_lock('unified_usage_meter_report', 0) as acquired")
            acquired = int(cur.fetchone().get("acquired") or 0) == 1
        if not acquired:
            print("Another usage report is running; this tick was skipped")
            return
        run_meter(main_db, env, apply_, open_message_source(env))
    finally:
        if acquired:
            with main_db.cursor() as cur:
                cur.execute("select release_lock('unified_usage_meter_report')")
        main_db.close()


if __name__ == "__main__":
    main()
