#!/usr/bin/env python3
"""Merges the 26 Sep audit with the 28 Sep API inventory (k1..k6) into an audit folder the dashboard can import."""
import json, re, os, glob, collections, sys, html
E = lambda x: html.escape(str(x), quote=False) if x is not None else ""
HERE = os.path.dirname(os.path.abspath(__file__))
PREV = "/home/ucaas/mycountrymobile-web/tools/dev-dashboard/audit-2026-09-26"
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "audit-2026-09-28")
os.makedirs(OUT, exist_ok=True)

MODS = []
def mod(key, name, ready, purpose, why, short, rows, p0, p1, group="product"):
    MODS.append(dict(key=key, name=name, ready=ready, purpose=purpose, why=why, short=short, rows=[list(r) for r in rows], p0=p0, p1=p1, group=group))
for f in sorted(glob.glob(PREV + "/g*.py")):
    exec(open(f).read(), {"mod": mod, "N": None})
K = {m["key"]: m for m in MODS}

STOP = set("the a an and or of for to in on with by per from via its is are be at as".split())
def toks(s): return {w for w in re.findall(r"[a-z0-9]+", s.lower()) if w not in STOP and len(w) > 1}
def similar(a, b):
    ta, tb = toks(a), toks(b)
    return bool(ta and tb) and len(ta & tb) / min(len(ta), len(tb)) >= 0.6

data = {k: json.load(open(os.path.join(HERE, k + ".json"))) for k in ["k1", "k2", "k3", "k4", "k5", "k6"] if os.path.exists(os.path.join(HERE, k + ".json"))}
newmods = {}
for k, d in data.items():
    for nm in d.get("new_modules", []):
        newmods.setdefault(nm["key"], nm)

def modkey(m, name=""):
    if m.startswith("NEW:"):
        m = m[4:]
        if m not in newmods: newmods[m] = {"key": m, "name": name or m.title(), "purpose": "", "why_new": ""}
    return m

for key, nm in newmods.items():
    if key not in K:
        K[key] = dict(key=key, name=nm.get("name") or key, ready=0, purpose=nm.get("purpose", ""), why="Does not exist yet. Proposed on 28 Sep from the comparison with competitors; mostly later (P2) features.", short=(nm.get("why_new") or nm.get("purpose") or "")[:160], rows=[], p0=[], p1=[], group="new")
        MODS.append(K[key])

added = collections.Counter(); dup = 0
def exists(m, name):
    return any(similar(name, r[0]) for r in K[m]["rows"])
def src_tag(k): return {"k1": "API inventory", "k2": "API inventory", "k3": "API inventory", "k4": "switch/voice inventory", "k5": "screen inventory", "k6": "competitor comparison"}[k]

# features that exist in code
for k, d in data.items():
    for f in d.get("new_features", []):
        m = modkey(f["module"], f.get("new_module_name", ""))
        if m not in K: continue
        if exists(m, f["feature"]): dup += 1; continue
        K[m]["rows"].append([E(f["feature"]), f.get("fe"), f.get("be"), 2 if f.get("weight") == 2 else 1, E(f.get("state", "")), E(f.get("missing", "")), "NEW (" + src_tag(k) + ")"])
        added[m] += 1
# features missing entirely
missing_p2 = collections.defaultdict(list); madd = collections.Counter()
for k, d in data.items():
    for f in d.get("missing_features", []):
        m = modkey(f["module"], f.get("new_module_name", ""))
        if m not in K: continue
        pr = f.get("priority", "P1")
        if exists(m, f["feature"]) or any(similar(f["feature"], x["feature"]) for x in missing_p2[m]): dup += 1; continue
        if pr == "P2":
            missing_p2[m].append({"feature": f["feature"], "why": f.get("why", ""), "reference": f.get("reference", "")}); continue
        K[m]["rows"].append([E(f["feature"]), 0, 0, 2 if pr == "P0" else 1, "Missing entirely (" + pr + ")", E(f.get("why", "") + (" · Ref: " + f["reference"] if f.get("reference") else "")), "MISSING " + pr])
        madd[m] += 1

# API usage per module
api = collections.defaultdict(lambda: {"groups": 0, "routes": 0, "no_login": 0, "requests": 0, "services": set(), "unused": []})
for k, d in data.items():
    for g in d.get("api_groups", []):
        if g.get("service") in ("frontend", "admin-console"): continue
        m = modkey(g.get("module", "") or "sa", g.get("new_module_name", ""))
        if m not in K: continue
        a = api[m]; a["groups"] += 1; a["routes"] += int(g.get("routes") or 0); a["no_login"] += int(g.get("no_login") or 0)
        r = g.get("requests_7d"); a["requests"] += int(r or 0); a["services"].add(g.get("service", ""))
        if r == 0: a["unused"].append(g.get("service", "") + " " + str(g.get("mount") or g.get("group")))
screens = collections.defaultdict(int)
for k, d in data.items():
    for g in d.get("api_groups", []):
        if g.get("service") in ("frontend", "admin-console"):
            m = modkey(g.get("module", "") or "sa"); screens[m] += int(g.get("routes") or 0)

def q(s): return json.dumps(s, ensure_ascii=False)
lines = ["N=None"]
for m in MODS:
    rows = ",\n  ".join("(" + ", ".join(q(v) if not isinstance(v, (int, type(None))) else ("N" if v is None else str(v)) for v in r) + ")" for r in m["rows"])
    lines.append("mod(%s,%s,%d,%s,%s,%s,[\n  %s],%s,%s,group=%s)" % (q(m["key"]), q(m["name"]), m["ready"], q(m["purpose"]), q(m["why"]), q(m["short"]), rows, q(m["p0"]), q(m["p1"]), q(m["group"])))
open(os.path.join(OUT, "g_all.py"), "w").write("\n".join(lines) + "\n")
extra = {"api": {m: dict(v, services=sorted(v["services"])) for m, v in api.items()}, "screens": screens, "missing_p2": missing_p2,
         "added": added, "missing_added": madd, "duplicates_skipped": dup, "new_modules": list(newmods.values())}
json.dump(extra, open(os.path.join(OUT, "inventory.json"), "w"), indent=1, default=list)
apimap=[dict(service=g.get("service"),group=g.get("group"),mount=g.get("mount"),routes=g.get("routes"),no_login=g.get("no_login"),requests=g.get("requests_7d"),module=modkey(g.get("module","") or "sa"),purpose=g.get("purpose",""),frontend=g.get("frontend_used"),src=k) for k,d in data.items() for g in d.get("api_groups",[])]
json.dump(apimap,open(os.path.join(OUT,"apimap.json"),"w"),indent=0)
import shutil; shutil.copy(PREV + "/sec_findings.py", OUT + "/sec_findings.py")
print("modules", len(MODS), "features", sum(len(m["rows"]) for m in MODS), "added existing", sum(added.values()), "added missing", sum(madd.values()), "P2 listed", sum(len(v) for v in missing_p2.values()), "dups", dup, "new modules", list(newmods))
