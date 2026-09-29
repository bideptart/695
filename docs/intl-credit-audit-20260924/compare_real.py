# Compare gate verdict (balance forced to 0) with live usage-meter.py classify() on real 181 outbound numbers.
import json, sys, importlib.util, collections, datetime
S = sys.argv[1]
sys.path.insert(0, S + "/meter181")
spec = importlib.util.spec_from_file_location("meter", S + "/meter181/usage-meter.py"); meter = importlib.util.module_from_spec(spec); spec.loader.exec_module(meter)
sys.path.insert(0, S + "/build/patched")
import admission as adm
rows = json.load(open(S + "/call_history_out.json"))[0]
plans, companies, ledger = json.load(open(S + "/meta.json"))
rates = json.load(open(S + "/rates.json"))[0]
active = [r for r in rates if r["status"] == "A" and r["dialprefix"]]
by_prefix = {}
for r in sorted(active, key=lambda r: int(r["id"])):
    by_prefix.setdefault(r["dialprefix"], r)
meter_rates = sorted(active, key=lambda r: -len(str(r["dialprefix"])))
plans = {p["uuid"]: p for p in plans}
comp = {c["db_name"]: c for c in companies}
led = {(l["db_name"], int(l["call_history_id"])): l for l in ledger}

class L:
    def __init__(self, c): self.c = c
    def company(self, u): return dict(self.c, credits="0", amount="0")
    def plan(self, u): return plans.get(u)
    def rate(self, card, number):
        for i in range(len(number), 0, -1):
            r = by_prefix.get(number[:i])
            if r: return r
        return None
    def pool_left(self, c, p): return 0.0   # pool exhausted: worst case

MC = {}
diff = collections.Counter(); verdicts = collections.Counter(); examples = collections.defaultdict(list)
ledger_mismatch = collections.Counter(); lex = []
for r in rows:
    c = comp.get(r["db"]); p = plans.get((c or {}).get("plan_uuid") or "")
    if not c or not p or not p.get("outbound_ratecard_uuid"):
        verdicts["no plan/card"] += 1; continue
    key=(r["destination_number"], p["uuid"], str(r.get("forward_type") or "").upper()=="CAMPAIGN")
    if key not in MC: MC[key]=meter.classify(dict(r, billsec=60), c, p, meter_rates)
    m = MC[key]
    m_charge = m["klass"] == "INTERNATIONAL" and (m["rate"] or 0) > 0 or m["klass"] == "POOL" and (m["rate"] or 0) > 0
    g = adm.intl_credit_evaluate(r["destination_number"], c["uuid"], L(c), r.get("forward_type") or "", False)
    g_ref = g["verdict"] == "refuse"
    verdicts[(m["klass"], g["klass"], m_charge, g_ref)] += 1
    if m_charge != g_ref:
        diff[(m["klass"], g["klass"])] += 1
        examples[(m["klass"], g["klass"])].append(r["destination_number"])
    l = led.get((r["db"], int(r["id"])))
    if l and l["klass"] != m["klass"]:
        ledger_mismatch[(l["klass"], m["klass"])] += 1; lex.append((r["destination_number"], l["klass"], m["klass"]))
print("rows", len(rows))
for k, v in sorted(verdicts.items(), key=lambda kv: -kv[1]): print("  meter,gate,meter_charges,gate_refuses", k, v)
print("VERDICT MISMATCHES", sum(diff.values()))
for k, v in diff.items(): print("  ", k, v, examples[k][:8])
print("ledger(usage_meter on 181) vs live meter classify mismatches", sum(ledger_mismatch.values()), dict(ledger_mismatch), lex[:10])
