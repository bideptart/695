"""Unit tests for the meter's pure logic. No database. Run: python3 test_usage_meter.py"""
import importlib.util, os, sys, types

# The meter imports pymysql at module level; the logic under test never touches it.
if "pymysql" not in sys.modules:
    try:
        import pymysql  # noqa: F401
    except ModuleNotFoundError:
        stub = types.ModuleType("pymysql"); stub.cursors = types.SimpleNamespace(DictCursor=object)
        sys.modules["pymysql"] = stub

spec = importlib.util.spec_from_file_location("meter", os.path.join(os.path.dirname(__file__), "usage-meter.py"))
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)

RATES = sorted([
    {"dialprefix": "1",     "alpha2code": "US", "type": "Landline", "rate": 0.0100, "billingblock": 60, "progressiveblock": 60},
    {"dialprefix": "1416",  "alpha2code": "CA", "type": "Landline", "rate": 0.0100, "billingblock": 60, "progressiveblock": 60},
    {"dialprefix": "44",    "alpha2code": "GB", "type": "Landline", "rate": 0.0040, "billingblock": 1,  "progressiveblock": 1},
    {"dialprefix": "447",   "alpha2code": "GB", "type": "Mobile",   "rate": 0.0350, "billingblock": 1,  "progressiveblock": 1},
    {"dialprefix": "4487",  "alpha2code": "GB", "type": "Landline", "rate": 0.5000, "billingblock": 60, "progressiveblock": 60},  # premium range
    {"dialprefix": "49",    "alpha2code": "DE", "type": "Landline", "rate": 0.0030, "billingblock": 1,  "progressiveblock": 1},
    {"dialprefix": "91",    "alpha2code": "IN", "type": "Landline", "rate": 0.0200, "billingblock": 60, "progressiveblock": 60},
], key=lambda r: -len(r["dialprefix"]))

PLAN = {"call_countries": '[{"country_code_iso2":"US"},{"country_code_iso2":"CA"}]',
        "intl_pool_minutes": 2000, "intl_pool_countries": '["GB","DE","FR"]'}
CO = {"uuid": "c1", "call_duration": 999999999, "licenses": 3}
n = 0


def ok(cond, what):
    global n
    assert cond, what
    n += 1


# normalise
ok(m.normalise("+44 20 7946 0958") == "442079460958", "uk with plus")
ok(m.normalise("011442079460958") == "442079460958", "011 prefix stripped")
ok(m.normalise("0044207946095") == "44207946095", "00 prefix stripped")
ok(m.normalise("2125551234") == "12125551234", "bare NANP gets 1")
ok(m.normalise("1000") is None, "extension is not a number")
ok(m.normalise("conf-3way-abc") is None, "conference name")
ok(m.normalise("g9zhn984gj") is None, "session token")

# billed_seconds - whole first block, then whole progressive blocks
ok(m.billed_seconds(1, 60, 60) == 60, "1s -> 60s")
ok(m.billed_seconds(61, 60, 60) == 120, "61s -> 120s")
ok(m.billed_seconds(7, 1, 1) == 7, "1/1 billing")
ok(m.billed_seconds(0, 60, 60) == 0, "no answer -> 0")
ok(m.billed_seconds(45, None, None) == 45, "no blocks -> per second")

# longest prefix wins
ok(m.match_rate("447700900123", RATES)["type"] == "Mobile", "447 mobile beats 44")
ok(m.match_rate("442079460958", RATES)["type"] == "Landline", "44 landline")
ok(m.match_rate("448712345678", RATES)["rate"] == 0.5, "premium 4487 beats 44")
ok(m.match_rate("14165551234", RATES)["alpha2code"] == "CA", "1416 beats 1")
ok(m.match_rate("999123456789", RATES) is None, "unknown prefix")

# classify
def row(dest, billsec=90, ft=None):
    return {"destination_number": dest, "billsec": billsec, "forward_type": ft}

ok(m.classify(row("2125551234"), CO, PLAN, RATES)["klass"] == "DOMESTIC", "US is domestic")
ok(m.classify(row("14165551234"), CO, PLAN, RATES)["klass"] == "DOMESTIC", "CA is domestic")
c = m.classify(row("442079460958"), CO, PLAN, RATES)
ok(c["klass"] == "POOL" and c["dest_type"] == "Landline", "GB landline -> POOL")
ok(m.classify(row("447700900123"), CO, PLAN, RATES)["klass"] == "INTERNATIONAL", "GB MOBILE is never pooled")
ok(m.classify(row("448712345678"), CO, PLAN, RATES)["klass"] == "POOL", "premium range still classed by rate row (rate 0.50 will show in ledger)")
ok(m.classify(row("919876543210"), CO, PLAN, RATES)["klass"] == "INTERNATIONAL", "IN not in pool")
ok(m.classify(row("1000"), CO, PLAN, RATES)["klass"] == "INTERNAL", "extension internal")
ok(m.classify(row("999123456789"), CO, PLAN, RATES)["klass"] == "UNRATED", "no rate -> UNRATED")
ok(m.classify(row("2125551234", ft="CAMPAIGN"), CO, PLAN, RATES)["klass"] == "CAMPAIGN", "dialer leg")
ok(m.classify(row("2125551234", billsec=61), CO, PLAN, RATES)["minutes"] == 2.0, "61s at 60/60 = 2 min")
ok(m.classify(row("442079460958", billsec=90), CO, PLAN, RATES)["minutes"] == 1.5, "90s at 1/1 = 1.5 min")
no_pool = m.classify(row("442079460958"), CO, {**PLAN, "intl_pool_countries": None}, RATES)
ok(no_pool["klass"] == "INTERNATIONAL", "no pool configured -> international")

# cover: covered vs charged against a budget
b = {"domestic": None, "pool": 3.0}
ok(m.cover("DOMESTIC", 10.0, 0.01, b) == (10.0, 0.0), "unlimited domestic covered")
ok(m.cover("POOL", 2.0, 0.004, b) == (2.0, 0.0) and b["pool"] == 1.0, "pool covers 2 of 3")
covered, charge = m.cover("POOL", 2.0, 0.004, b)
ok(covered == 1.0 and charge == 0.004 and b["pool"] == 0.0, "pool exhausted: 1 covered, 1 charged at rate")
ok(m.cover("POOL", 5.0, 0.004, b) == (0.0, 0.02), "pool empty: all charged")
ok(m.cover("INTERNATIONAL", 3.0, 0.02, b) == (0.0, 0.06), "international charged from the first minute")
ok(m.cover("INTERNAL", 4.0, None, b) == (4.0, 0.0), "internal free")
ok(m.cover("UNRATED", 4.0, None, b) == (0.0, None), "unrated: no charge invented")
b2 = {"domestic": 2000.0, "pool": 0.0}
ok(m.cover("CAMPAIGN", 1500.0, 0.012, b2) == (1500.0, 0.0) and b2["domestic"] == 500.0, "dialer pool consumed")
ok(m.cover("CAMPAIGN", 1000.0, 0.012, b2) == (500.0, 6.0), "dialer pool overrun charged at rate")

# parse_countries accepts both shapes
ok(m.parse_countries('["gb","DE"]') == {"GB", "DE"}, "list of strings")
ok(m.parse_countries('[{"country_code_iso2":"us"}]') == {"US"}, "list of objects")
ok(m.parse_countries(None) == set() and m.parse_countries("not json") == set(), "garbage -> empty")

# the international add-on grows the pool: 2,000 a unit, active or cancelled-but-paid; ended and other add-ons do not
ok(m.addon_pool_minutes([{"addon_id": "international", "qty": 3, "status": "ACTIVE"}]) == 6000.0, "3 seats of the add-on = 6,000")
ok(m.addon_pool_minutes([{"addon_id": "international", "qty": 1, "status": "CANCELLED"}]) == 2000.0, "cancelled but paid still counts")
ok(m.addon_pool_minutes([{"addon_id": "international", "qty": 5, "status": "ENDED"}, {"addon_id": "ai-copilot", "qty": 9, "status": "ACTIVE"}]) == 0.0, "ended / other add-ons add nothing")
ok(m.addon_pool_minutes(None) == 0.0 and m.addon_pool_minutes([]) == 0.0, "no rows, no pool")

print(f"{n} assertions passed")
