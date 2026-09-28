#!/usr/bin/env python3
"""cost-meter: what each metered call COST us, beside what it would be sold for.

Stage 5 of the pipeline in handover pack section 2, and the reason no margin
figure on any screen can be trusted today: `usage_meter` says what a call would
be charged for and nothing anywhere says what it cost.

A cost row needs two things the platform now has for the first time:

  1. WHICH CARRIER carried the leg - `call_carrier_attribution`, written by
     cdr-ingest.py since this repository's second commit. Before that the
     ingester worked the carrier out and discarded it.
  2. A BUY CARD for that carrier - `ratecards.type = 'Buy'`, joined to the
     carrier through `providers.ratecard_uuid`.

Measured on 104.194.8.181 (reliablesite) on 21 September 2026: `ratecards`
holds four cards and ALL FOUR are type='Sell'. There is not one Buy card on the
platform. Every provider's `ratecard_uuid` points at a uuid that is in no
`ratecards` row at all - which is defect D-3 in the pack, confirmed here.

So on live data today this script writes nothing and reports why, per reason,
in its run summary. That is the correct behaviour and it is the whole point:

    NO Buy card, or no prefix match  ->  NO ROW, and a counter.
    Never a guessed cost. A guessed cost is a made-up margin.

This is a separate script, on the same patterns as usage-meter.py - a watermark,
a bounded batch, an idempotent unique key, `--apply` required to write - so that
the working rating script is touched as little as possible.

Run without --apply to see what would be written. --apply writes the rows.
"""
import os
import sys

import pymysql

import metering_lock

ENV_FILE = os.environ.get("METERING_ENV_FILE", "/var/www/prod/default-api/.env")
BATCH = 2000
COST_TYPE = "carrier_call"
SOURCE = "estimated"
MICROS = 1_000_000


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


# ------------------------------------------------------------------- pure logic
def to_micros(amount):
    """A rate per minute times minutes, as whole millionths. Never a float in
    the database: rounding once here is auditable, rounding repeatedly is not."""
    return int(round(float(amount) * MICROS))


def cost_micros_for(minutes, buy_rate, billsec=None):
    """What the carrier charges for this call under its own buy card.

    The buy card carries its own billing blocks, which are usually not the sell
    card's - a carrier commonly bills in 6-second increments while the customer
    is billed per minute. When the card says nothing, the metered minutes are
    used as they are."""
    first = int(buy_rate.get("billingblock") or 0)
    step = int(buy_rate.get("progressiveblock") or 0) or first
    if billsec is not None and first > 0:
        billsec = int(billsec or 0)
        if billsec <= 0:
            billable = 0
        elif billsec <= first:
            billable = first
        else:
            billable = first + (-(-(billsec - first) // step)) * step
        minutes = billable / 60.0
    return to_micros(float(minutes) * float(buy_rate.get("rate") or 0))


def match_prefix(digits, rates):
    """Longest dialprefix match - the same rule the sell side uses."""
    if not digits:
        return None
    for r in rates:
        if digits.startswith(r["dialprefix"]):
            return r
    return None


def digits_of(destination):
    value = "".join(ch for ch in str(destination or "") if ch.isdigit())
    if len(value) == 10:
        value = "1" + value
    return value or None


# ------------------------------------------------------------------- database
def load_buy_rates(main, provider_uuid, cache):
    """The Buy card bound to this provider, longest prefix first.

    The join is deliberately strict: providers.ratecard_uuid must name a
    ratecards row whose type is 'Buy'. A provider pointing at a card that does
    not exist yields no rates, which yields no cost row."""
    if provider_uuid in cache:
        return cache[provider_uuid]
    with main.cursor() as cur:
        cur.execute(
            "select r.uuid as rate_uuid, r.dialprefix, r.rate, r.billingblock, r.progressiveblock "
            "from providers p "
            "join ratecards c on c.uuid = p.ratecard_uuid and c.type = 'Buy' "
            "join call_rates r on r.ratecard_uuid = c.uuid and r.status = 'A' "
            "where p.uuid = %s and r.dialprefix is not null and r.dialprefix <> ''",
            (provider_uuid,))
        rows = [dict(r) for r in cur.fetchall()]
    rows.sort(key=lambda r: -len(str(r["dialprefix"])))
    cache[provider_uuid] = rows
    return rows


def table_exists(main, name):
    with main.cursor() as cur:
        cur.execute("select count(*) as n from information_schema.tables "
                    "where table_schema = database() and table_name = %s", (name,))
        return int(cur.fetchone()["n"]) > 0


def watermark(main):
    """The highest usage_meter row already costed. Cost rows are only ever
    added, so the highest id is a safe place to resume."""
    with main.cursor() as cur:
        cur.execute("select coalesce(max(usage_meter_id), 0) as top from usage_cost "
                    "where cost_type = %s", (COST_TYPE,))
        return int(cur.fetchone()["top"] or 0)


def run(main, apply_):
    for name in ("usage_meter", "call_carrier_attribution", "usage_cost"):
        if not table_exists(main, name):
            print(f"  {name} is not present - run the migrations in schema/ first")
            return 1

    mark = watermark(main)
    with main.cursor() as cur:
        cur.execute(
            "select m.id, m.db_name, m.call_history_id, m.destination, m.minutes, m.billsec, "
            "       m.klass, m.would_charge, a.provider_uuid, a.carrier_host, a.resolution "
            "  from usage_meter m "
            "  join call_carrier_attribution a "
            "    on a.db_name = m.db_name and a.call_history_id = m.call_history_id "
            " where m.id > %s and m.service = 'CALL' "
            " order by m.id limit %s", (mark, BATCH))
        rows = cur.fetchall()

    cache = {}
    written = 0
    # Every reason a call produced no cost row, counted. A cost programme that
    # cannot say why it is incomplete is not a cost programme.
    skipped = {"no_provider": 0, "no_buy_card": 0, "no_prefix_match": 0, "not_chargeable": 0}
    out = []
    for r in rows:
        if r["klass"] in ("INTERNAL",):
            skipped["not_chargeable"] += 1
            continue
        if not r["provider_uuid"]:
            skipped["no_provider"] += 1
            continue
        buy = load_buy_rates(main, r["provider_uuid"], cache)
        if not buy:
            skipped["no_buy_card"] += 1
            continue
        rate = match_prefix(digits_of(r["destination"]), buy)
        if not rate:
            skipped["no_prefix_match"] += 1
            continue
        out.append({
            "usage_meter_id": int(r["id"]), "cost_type": COST_TYPE,
            "vendor": r["provider_uuid"],
            "cost_micros": cost_micros_for(r["minutes"], rate, r["billsec"]),
            "currency": "USD", "source": SOURCE, "buy_rate_ref": rate["rate_uuid"],
        })

    if apply_ and out:
        cols = ["usage_meter_id", "cost_type", "vendor", "cost_micros", "currency", "source", "buy_rate_ref"]
        names = ", ".join(f"`{c}`" for c in cols)
        marks = ", ".join(["%s"] * len(cols))
        with main.cursor() as cur:
            for row in out:
                cur.execute(f"insert ignore into usage_cost ({names}) values ({marks})",
                            [row[c] for c in cols])
                written += 1 if cur.rowcount == 1 else 0
    else:
        written = len(out)

    verb = "WROTE" if apply_ else "WOULD WRITE"
    total = sum(r["cost_micros"] for r in out)
    print(f"{verb} {written} cost rows from {len(rows)} metered calls")
    print(f"  estimated carrier cost: ${total / MICROS:.4f}")
    print("  no cost row written, by reason:")
    for reason, n in sorted(skipped.items()):
        print(f"      {reason:18} {n}")
    if skipped["no_buy_card"] or skipped["no_provider"]:
        print("  a call with no Buy card or no single provider gets NO row and no guess.")
    if not apply_:
        print("  DRY RUN - nothing written")
    return 0


def main():
    apply_ = "--apply" in sys.argv
    env = load_env(ENV_FILE)
    with metering_lock.single_instance(
            "cost-meter", on_busy="Another cost run is in progress; this tick was skipped") as mine:
        if not mine:
            return 0
        conn = connect(env)
        try:
            return run(conn, apply_)
        finally:
            conn.close()


if __name__ == "__main__":
    sys.exit(main() or 0)
