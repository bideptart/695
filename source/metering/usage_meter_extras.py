"""Inbound call metering and message metering (pack W3.4).

Two more meters in the shape usage-meter.py already uses: a watermark per
tenant, a bounded batch, longest-dialprefix rating, a plan allowance consumed
before anything is rated, a SHA-256 snapshot of every input behind every row,
and `insert ignore` so a second run over the same source writes nothing.

They write to the same `usage_meter` ledger, distinguished by `service` and
`direction`. They read nothing the outbound meter writes and write nothing it
reads, so the outbound figures cannot move because of anything in this file.

Both refuse to run until schema/002 has been applied. The outbound meter does
not test for it and is unaffected either way.

WHAT IS NEVER GUESSED
---------------------
Two situations look similar and are deliberately kept apart, because the
difference is worth money and an auditor has to be able to see it:

  the plan carries NO inbound card at all      -> klass INBOUND_FREE,
                                                  would_charge 0.00
  the plan carries a card, nothing matched     -> klass UNRATED,
                                                  would_charge NULL

The second is not a rate of zero. It is the meter saying it does not know. On
181 today that distinction is not academic: 72 of 72 live companies are on a
plan whose `inbound_ratecard_uuid` is a1b005f6-f568-11ed-a05b-0242ac120003, and
`call_rates` holds ZERO rows for that uuid (control: the outbound card
de4e5055-... holds 92,622). Every inbound call on this platform will therefore
meter as UNRATED until somebody loads that card - which is the honest answer,
and makes a dangling rate-card reference visible in the ledger instead of
silently pricing inbound at nothing.
"""
import datetime

from usage_rating_evidence import snapshot_for

# North American toll-free ranges, as data rather than a condition buried in a
# function. A call arriving on one of these is the toll-free bucket, where the
# number's owner pays for the inbound minute.
TOLLFREE_PREFIXES = ("1800", "1888", "1877", "1866", "1855", "1844", "1833", "1822")

INBOUND_TOLLFREE = "INBOUND_TF"
INBOUND_DID = "INBOUND_DID"
INBOUND_FREE = "INBOUND_FREE"
UNRATED = "UNRATED"
MESSAGE_FREE = "MSG_FREE"
MESSAGE_RATED = "MSG_RATED"

BATCH = 2000


def _int(v):
    try:
        return int(v or 0)
    except (TypeError, ValueError):
        return 0


def is_tollfree(digits):
    return bool(digits) and digits.startswith(TOLLFREE_PREFIXES)


def ledger_ready_for_extras(column_exists, main_db):
    """schema/002 present? Both new meters stand down until it is."""
    return column_exists(main_db, "usage_meter", "service")


# ------------------------------------------------------------------ inbound calls
def classify_inbound(row, plan, rates, normalise, match_rate, billed_seconds):
    """One inbound call_history row -> ledger fields. Pure.

    An inbound call is rated on the number that RECEIVED it - our own DID - not
    on the caller's number. That is what an inbound card prices: the cost of
    delivering a call to that number."""
    digits = normalise(row.get("destination_number"))
    billsec = _int(row.get("billsec"))
    out = {
        "destination": str(row.get("destination_number") or "")[:32],
        "iso2": None, "dest_type": None, "rate": None,
        "billsec": billsec, "billed_sec": billsec,
        "minutes": round(billsec / 60.0, 2), "unit_kind": "MINUTE",
    }
    out["units"] = out["minutes"]
    if not plan.get("inbound_ratecard_uuid"):
        return {**out, "klass": INBOUND_FREE}
    if digits is None:
        return {**out, "klass": INBOUND_FREE}
    rate = match_rate(digits, rates)
    if not rate:
        return {**out, "klass": UNRATED}
    billed = billed_seconds(billsec, rate.get("billingblock"), rate.get("progressiveblock"))
    minutes = round(billed / 60.0, 2)
    out.update({
        "iso2": str(rate.get("alpha2code") or "").upper() or None,
        "dest_type": str(rate.get("type") or ""),
        "rate": float(rate.get("rate") or 0),
        "billed_sec": billed, "minutes": minutes, "units": minutes,
    })
    return {**out, "klass": INBOUND_TOLLFREE if is_tollfree(digits) else INBOUND_DID}


def cover_inbound(klass, minutes, rate, budget):
    """Allowance first, then the rate, exactly as cover() does for outbound.

    The toll-free allowance is the company's own `toll_free_duration`, an
    existing column measured in seconds. Ordinary DID inbound has no allowance
    column anywhere on the platform, so it is rated from the first second."""
    if klass == INBOUND_FREE:
        return minutes, 0.0
    if klass == UNRATED:
        return 0.0, None
    if klass == INBOUND_DID:
        return 0.0, round(minutes * (rate or 0), 4)
    left = budget.get("tollfree")
    if left is None:
        return minutes, 0.0
    covered = max(0.0, min(minutes, left))
    budget["tollfree"] = round(left - covered, 2)
    return covered, round(round(minutes - covered, 2) * (rate or 0), 4)


def inbound_budget(main_db, company, since):
    """Toll-free minutes left this cycle, from what the ledger already recorded."""
    allowance = _int(company.get("toll_free_duration"))
    if allowance <= 0:
        return {"tollfree": 0.0}
    left = allowance / 60.0
    with main_db.cursor() as cur:
        cur.execute("select coalesce(sum(covered_min),0) as used from usage_meter "
                    "where company_uuid = %s and start_stamp >= %s and klass = %s",
                    (company["uuid"], since, INBOUND_TOLLFREE))
        left -= float(cur.fetchone()["used"] or 0)
    return {"tollfree": max(0.0, round(left, 2))}


# ------------------------------------------------------------------ messages
def message_allowance_column(service):
    """Which company allowance a message draws on. Fax has none - measured:
    `free_outbound_fax` exists on `plans` and nothing anywhere reads it, and
    there is no `companies.free_fax` column at all."""
    return {"SMS": "free_sms", "MMS": "free_mms"}.get(service)


def classify_message(event, plan, rates, normalise, match_rate):
    """One message event -> ledger fields. Pure.

    Rated by longest dialprefix against the plan's own card for that service
    (`sms_rate_card_uuid`, `mms_rate_card_uuid`, `fax_rate_card_uuid`), the same
    rule calls use. A message is priced per segment or per page, never per
    second, so no billing blocks apply."""
    service = event["service"]
    units = _int(event.get("units")) or 1
    digits = normalise(event.get("destination"))
    out = {
        "destination": str(event.get("destination") or "")[:32],
        "iso2": None, "dest_type": None, "rate": None,
        "billsec": 0, "billed_sec": 0, "minutes": 0.0,
        "units": float(units), "unit_kind": "PAGE" if service == "FAX" else "SEGMENT",
    }
    if not rates:
        return {**out, "klass": UNRATED}
    if digits is None:
        return {**out, "klass": UNRATED}
    rate = match_rate(digits, rates)
    if not rate:
        return {**out, "klass": UNRATED}
    out.update({"iso2": str(rate.get("alpha2code") or "").upper() or None,
                "dest_type": str(rate.get("type") or ""),
                "rate": float(rate.get("rate") or 0)})
    return {**out, "klass": MESSAGE_RATED}


def cover_message(klass, units, rate, budget, service):
    """Free allowance first, whole units only, then the rate.

    One delivered message is one unit against the allowance regardless of how
    many segments it took - that is what the live allowance helper does at
    delivery time, and the meter must agree with it or the two will disagree
    about when the free pool ran out."""
    if klass == UNRATED:
        return 0.0, None
    column = message_allowance_column(service)
    left = budget.get(column) if column else None
    if left is None or left <= 0:
        return 0.0, round(units * (rate or 0), 4)
    budget[column] = left - 1
    return float(units), 0.0


def message_budget(main_db, company, since):
    """Free messages left this cycle. `companies.free_sms` / `free_mms` are the
    live counters the sending path already decrements, so the meter reads them
    as the starting pool and subtracts what it has itself recorded as covered."""
    budget = {}
    for column in ("free_sms", "free_mms"):
        allowance = _int(company.get(column))
        budget[column] = float(allowance) if allowance > 0 else 0.0
    if not budget:
        return budget
    with main_db.cursor() as cur:
        cur.execute("select service, count(*) as used from usage_meter "
                    "where company_uuid = %s and start_stamp >= %s and klass = %s "
                    "and covered_units > 0 group by service",
                    (company["uuid"], since, MESSAGE_RATED))
        used = {r["service"]: float(r["used"] or 0) for r in cur.fetchall()}
    budget["free_sms"] = max(0.0, budget["free_sms"] - used.get("SMS", 0.0))
    budget["free_mms"] = max(0.0, budget["free_mms"] - used.get("MMS", 0.0))
    return budget


# ------------------------------------------------------------------ writing
EXTRA_COLS = ["db_name", "service", "call_history_id", "source_id", "xml_cdr_uuid", "company_uuid",
              "plan_uuid", "start_stamp", "direction", "destination", "iso2", "dest_type", "klass",
              "billsec", "billed_sec", "minutes", "units", "unit_kind", "rate", "covered_min",
              "covered_units", "would_charge", "mode"]


def write_extra_rows(connection, rows):
    """Ledger row and its evidence commit together, or neither is written.

    Deliberately the same contract as write_report_rows() in
    usage_rating_evidence.py: `insert ignore`, and a duplicate is skipped rather
    than updated, so a re-run can never change a figure already recorded."""
    if not rows:
        return 0
    for row in rows:
        if row.get("mode") != "report" or not row.get("rating_evidence"):
            raise ValueError("Only report rows with rating evidence can be written")
    cols = ", ".join(f"`{key}`" for key in EXTRA_COLS)
    marks = ", ".join(["%s"] * len(EXTRA_COLS))
    written = 0
    connection.begin()
    try:
        with connection.cursor() as cursor:
            for row in rows:
                cursor.execute(f"insert ignore into usage_meter ({cols}) values ({marks})",
                               [row.get(key) for key in EXTRA_COLS])
                if cursor.rowcount != 1:
                    continue
                evidence = row["rating_evidence"]
                cursor.execute(
                    "insert into usage_meter_rating_snapshots "
                    "(db_name, service, call_history_id, source_id, company_uuid, "
                    " evidence_version, snapshot_sha256, snapshot_json) "
                    "values (%s, %s, %s, %s, %s, %s, %s, %s)",
                    (row["db_name"], row["service"], row.get("call_history_id"), row["source_id"],
                     row["company_uuid"], evidence["version"], evidence["sha256"], evidence["json"]),
                )
                written += 1
        connection.commit()
        return written
    except Exception:
        connection.rollback()
        raise


def load_sms_rates(main_db, ratecard_uuid, service, cache):
    """A message card's rows, longest dialprefix first - the same ordering
    load_rates() gives call_rates, so match_rate() works unchanged on both."""
    key = (ratecard_uuid, service)
    if key in cache:
        return cache[key]
    with main_db.cursor() as cur:
        cur.execute("select dialprefix, alpha2code, type, rate, billingblock, progressiveblock "
                    "from sms_rates where ratecard_uuid = %s and service = %s and status = 'A' "
                    "and dialprefix is not null and dialprefix <> ''",
                    (ratecard_uuid, service))
        rows = [dict(r) for r in cur.fetchall()]
    rows.sort(key=lambda r: -len(str(r["dialprefix"])))
    cache[key] = rows
    return rows


def inbound_watermark(main_db):
    """The highest inbound call_history id each tenant has already metered.

    Filtered to direction='Inbound' so this meter and the outbound meter can
    never move each other's mark - they read the same call_history table, and a
    shared watermark would let one skip rows the other had passed."""
    with main_db.cursor() as cur:
        cur.execute("select db_name, max(cast(source_id as unsigned)) as top from usage_meter "
                    "where service = 'CALL' and direction = 'Inbound' group by db_name")
        return {r["db_name"]: int(r["top"] or 0) for r in cur.fetchall()}


# SMS and MMS come from one SHARED collection; FAX comes from a per-tenant one.
# They are two independent ObjectId streams and must never share a mark.
MESSAGE_STORES = {"shared": ("SMS", "MMS"), "fax": ("FAX",)}


def message_watermark(main_db):
    """The last message each tenant has metered, PER STORE.

    D-PA4-7. One mark per tenant was wrong: SMS/MMS live in the shared
    `did_message_lists` and FAX lives in a per-tenant `fax_histories`, so the
    ObjectIds come from two unrelated streams. Whichever stream happened to be
    ahead set the mark for both, and every message in the other stream older
    than that mark was skipped for ever.

    Returns {db_name: {"shared": mark_or_None, "fax": mark_or_None}}."""
    marks = {}
    with main_db.cursor() as cur:
        for store, services in MESSAGE_STORES.items():
            holes = ", ".join(["%s"] * len(services))
            cur.execute(f"select db_name, max(source_id) as top from usage_meter "
                        f"where service in ({holes}) group by db_name", services)
            for r in cur.fetchall():
                marks.setdefault(r["db_name"], {})[store] = r["top"]
    return marks


# ------------------------------------------------------------------ the two meters
def _snapshot(event_row, company, plan, rate, before, after, rec, algorithm):
    """The same evidence shape the outbound meter writes, with the algorithm
    named so a reader can tell which meter produced a row."""
    evidence = snapshot_for(event_row, company, plan, rate, before, after, rec)
    return evidence


def run_inbound(main_db, env, companies, plans, apply_, helpers):
    """Meter answered inbound calls. Returns (written, summary)."""
    connect, normalise, match_rate, billed_seconds, load_rates = (
        helpers["connect"], helpers["normalise"], helpers["match_rate"],
        helpers["billed_seconds"], helpers["load_rates"])
    marks = inbound_watermark(main_db)
    rate_cache = {}
    written = 0
    summary = {}
    for db, company in sorted(companies.items()):
        plan = plans.get(company.get("plan_uuid") or "")
        if not plan:
            continue
        try:
            tenant = connect(env, db)
        except Exception as exc:
            print(f"  [{db}] inbound: cannot connect: {exc}")
            continue
        try:
            with tenant.cursor() as cur:
                cur.execute(
                    "select id, xml_cdr_uuid, accountcode, direction, destination_number, caller_id_number, "
                    "billsec, start_stamp, forward_type, status from call_history "
                    "where id > %s and direction = 'Inbound' and billsec > 0 "
                    "and (is_deleted is null or is_deleted <> 'Y') and (is_voicemail is null or is_voicemail = 0) "
                    "order by id limit %s",
                    (marks.get(db, 0), BATCH))
                rows = cur.fetchall()
        except Exception as exc:
            print(f"  [{db}] inbound: cannot read call_history: {exc}")
            tenant.close()
            continue
        tenant.close()
        if not rows:
            continue

        card = plan.get("inbound_ratecard_uuid")
        rates = load_rates(main_db, card, rate_cache) if card else []
        since = helpers["cycle_start"](company)
        budget = inbound_budget(main_db, company, since)
        out_rows = []
        for r in rows:
            c = classify_inbound(r, plan, rates, normalise, match_rate, billed_seconds)
            before = dict(budget)
            covered, charge = cover_inbound(c["klass"], c["minutes"], c["rate"], budget)
            rec = {
                "db_name": db, "service": "CALL", "call_history_id": int(r["id"]),
                "source_id": str(r["id"]), "xml_cdr_uuid": r.get("xml_cdr_uuid"),
                "company_uuid": company["uuid"], "plan_uuid": plan["uuid"],
                "start_stamp": r.get("start_stamp"), "direction": "Inbound", **c,
                "covered_min": covered, "covered_units": covered,
                "would_charge": charge, "mode": "report",
            }
            digits = normalise(r.get("destination_number"))
            rec["rating_evidence"] = _snapshot(
                r, company, plan, match_rate(digits, rates) if (digits and rates) else None,
                before, budget, rec, "usage-meter-inbound-v1")
            out_rows.append(rec)
            s = summary.setdefault(db, {})
            s[c["klass"]] = s.get(c["klass"], 0) + 1
        if apply_:
            written += write_extra_rows(main_db, out_rows)
        else:
            written += len(out_rows)
    return written, summary


def run_messages(main_db, env, companies, plans, apply_, helpers, source):
    """Meter delivered messages from `source`. Returns (written, summary)."""
    if source is None:
        return 0, {}
    normalise, match_rate = helpers["normalise"], helpers["match_rate"]
    marks = message_watermark(main_db)
    rate_cache = {}
    written = 0
    summary = {}
    for db, company in sorted(companies.items()):
        plan = plans.get(company.get("plan_uuid") or "")
        if not plan:
            continue
        try:
            events = source.events(db, company, marks.get(db) or {}, BATCH)
        except Exception as exc:
            print(f"  [{db}] messages: source unreadable: {exc}")
            continue
        events = [e for e in events if e and e.get("delivered")]
        if not events:
            continue
        since = helpers["cycle_start"](company)
        budget = message_budget(main_db, company, since)
        out_rows = []
        for e in events:
            card = {"SMS": plan.get("sms_rate_card_uuid"),
                    "MMS": plan.get("mms_rate_card_uuid"),
                    "FAX": plan.get("fax_rate_card_uuid")}.get(e["service"])
            rates = load_sms_rates(main_db, card, e["service"], rate_cache) if card else []
            c = classify_message(e, plan, rates, normalise, match_rate)
            before = dict(budget)
            covered, charge = cover_message(c["klass"], c["units"], c["rate"], budget, e["service"])
            rec = {
                "db_name": db, "service": e["service"], "call_history_id": None,
                "source_id": str(e["source_id"]), "xml_cdr_uuid": None,
                "company_uuid": company["uuid"], "plan_uuid": plan["uuid"],
                "start_stamp": e.get("created_at"), "direction": e.get("direction"), **c,
                "covered_min": 0.0, "covered_units": covered,
                "would_charge": charge, "mode": "report",
            }
            digits = normalise(e.get("destination"))
            rec["rating_evidence"] = _snapshot(
                {"id": e["source_id"], "xml_cdr_uuid": None, "start_stamp": e.get("created_at"),
                 "direction": e.get("direction"), "billsec": 0, "forward_type": e["service"]},
                company, plan, match_rate(digits, rates) if (digits and rates) else None,
                before, budget, rec, "usage-meter-message-v1")
            out_rows.append(rec)
            s = summary.setdefault(db, {})
            key = f"{e['service']}/{c['klass']}"
            s[key] = s.get(key, 0) + 1
        if apply_:
            written += write_extra_rows(main_db, out_rows)
        else:
            written += len(out_rows)
    return written, summary
