#!/usr/bin/env python3
"""Real-data check of the dial-digits fix. Read-only; prints counts and masked examples only.

Usage: compare-dial-fix.py <extract dir> [router admission.py]
The extract dir holds TSVs pulled read-only from 181 (see HANDOVER "Meter dial fix"):
ch.tsv (db, id, hex(destination_number), forward_type, billsec, start_stamp), plans.tsv,
companies.tsv, rates.tsv, ledger.tsv.

Three answers:
  1. router parity - the patched meter and the router gate read the same number
     for every call, and the gate refuses at $0 exactly what the meter charges;
  2. the audit's control - the untouched meter against the same gate (its 8 known gaps);
  3. which rows ALREADY IN THE LEDGER would have rated differently (count and $).
"""
import collections
import importlib.util
import json
import pathlib
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
ROUTER_REPO = pathlib.Path("/home/ucaas/UCAAS/mcm-repos/dialplan-router")
ROUTER_COMMIT = "d51467d"
FIRST_COMMIT = "a6f710d"


def load(name, path, extra_path=None):
    if extra_path:
        sys.path.insert(0, str(extra_path))
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def git_show(repo, rev, path):
    return subprocess.run(["git", "-C", str(repo), "show", f"{rev}:{path}"], capture_output=True,
                          text=True, check=True).stdout


def mask(dest):
    """Keep structure, hide the subscriber: first 3 digits kept, later digits become N."""
    out, seen = [], 0
    for ch in dest:
        if ch.isdecimal():
            seen += 1
            out.append(ch if seen <= 3 else "N")
        else:
            out.append(ch)
    return "".join(out)


def tsv(path):
    with open(path, encoding="utf8") as fh:
        return [line.rstrip("\n").split("\t") for line in fh if line.strip()]


def main():
    ext = pathlib.Path(sys.argv[1])
    tmp = pathlib.Path(tempfile.mkdtemp())
    (tmp / "usage_rating_evidence.py").write_text(git_show(ROOT, FIRST_COMMIT, "usage_rating_evidence.py"))
    (tmp / "old_meter.py").write_text(git_show(ROOT, FIRST_COMMIT, "usage-meter.py"))
    old = load("old_meter", tmp / "old_meter.py", tmp)
    new = load("new_meter", ROOT / "patches" / "meter-dial-normalise" / "usage-meter.py", tmp)
    router_path = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else tmp / "admission.py"
    if len(sys.argv) <= 2:
        router_path.write_text(git_show(ROUTER_REPO, ROUTER_COMMIT, "router/admission.py"))
    adm = load("admission", router_path)

    plans = {}
    for u, name, card, cc, pool_min, pc in tsv(ext / "plans.tsv"):
        plans[u] = {"uuid": u, "plan_name": name, "outbound_ratecard_uuid": card or None,
                    "call_countries": bytes.fromhex(cc).decode() if cc else None,
                    "intl_pool_minutes": pool_min,
                    "intl_pool_countries": bytes.fromhex(pc).decode() if pc else None}
    companies = {}
    for u, plan, db, start, deleted in tsv(ext / "companies.tsv"):
        if db:
            companies[db] = {"uuid": u, "plan_uuid": plan or None, "db_name": db}
    cards = collections.defaultdict(list)
    for rid, card, prefix, iso2, typ, rate, status, bb, pb in tsv(ext / "rates.tsv"):
        cards[card].append({"id": int(rid), "dialprefix": prefix, "alpha2code": iso2, "type": typ, "rate": rate,
                            "status": status, "billingblock": bb or None, "progressiveblock": pb or None})
    meter_rates = {c: sorted([r for r in rows if r["status"] == "A" and r["dialprefix"]],
                             key=lambda r: -len(str(r["dialprefix"]))) for c, rows in cards.items()}
    gate_rates = {}
    for c, rows in cards.items():
        by = {}
        for r in sorted((r for r in rows if r["status"] == "A" and r["dialprefix"]), key=lambda r: r["id"]):
            by.setdefault(r["dialprefix"], r)
        gate_rates[c] = by
    ledger = {(db, int(cid)): {"klass": k, "would_charge": wc} for db, cid, k, wc, *_ in tsv(ext / "ledger.tsv")}

    class Lookups:
        def __init__(self, company):
            self.c = company

        def company(self, _u):
            return dict(self.c, credits="0", amount="0")

        def plan(self, u):
            return plans.get(u)

        def rate(self, card, number):
            by = gate_rates.get(card, {})
            for i in range(len(number), 0, -1):
                if number[:i] in by:
                    return by[number[:i]]
            return None

        def pool_left(self, _c, _p):
            return 0.0

    def charges(m):
        return m["klass"] in ("INTERNATIONAL", "POOL") and (m["rate"] or 0) > 0

    memo = {}

    def cached(tag, fn, key):
        k = (tag,) + key
        if k not in memo:
            memo[k] = fn()
        return memo[k]

    rows = tsv(ext / "ch.tsv")
    stats = collections.Counter()
    digit_mismatch, verdict_new, verdict_old = [], collections.Counter(), collections.Counter()
    changed = collections.defaultdict(lambda: {"n": 0, "usd": 0.0, "examples": []})
    changed_unledgered = collections.Counter()
    for db, cid, hexdest, fwd, billsec, start in rows:
        dest = bytes.fromhex(hexdest).decode("utf8", "replace") if hexdest else ""
        stats["calls"] += 1
        if new.carrier_number(dest) != adm.gate_number(dest):
            digit_mismatch.append(mask(dest))
        c = companies.get(db)
        p = plans.get((c or {}).get("plan_uuid") or "")
        if not c or not p or not p.get("outbound_ratecard_uuid"):
            stats["no plan or card"] += 1
            continue
        rates = meter_rates.get(p["outbound_ratecard_uuid"], [])
        row = {"destination_number": dest, "billsec": int(billsec or 0), "forward_type": fwd}
        probe = dict(row, billsec=60)
        k = (dest, p["uuid"], fwd.upper() == "CAMPAIGN")
        o = cached("o", lambda: old.classify(row, c, p, rates), k + (row["billsec"],))
        n = cached("n", lambda: new.classify(row, c, p, rates), k + (row["billsec"],))
        o60 = cached("o", lambda: old.classify(probe, c, p, rates), k + (60,))
        n60 = cached("n", lambda: new.classify(probe, c, p, rates), k + (60,))
        g = cached("g", lambda: adm.intl_credit_evaluate(dest, c["uuid"], Lookups(c), fwd, False),
                   (dest, c["uuid"], fwd.upper() == "CAMPAIGN"))
        refuses = g["verdict"] == "refuse"
        if charges(n60) != refuses:
            verdict_new[(n60["klass"], g["klass"])] += 1
        if charges(o60) != refuses:
            verdict_old[(o60["klass"], g["klass"])] += 1
        if (o["klass"], o["iso2"], o["rate"]) == (n["klass"], n["iso2"], n["rate"]):
            continue
        key = (o["klass"], o["iso2"], n["klass"], n["iso2"])
        led = ledger.get((db, int(cid)))
        if led is None:
            changed_unledgered[key] += 1
            continue
        usd = n["minutes"] * (n["rate"] or 0) if n["klass"] == "INTERNATIONAL" else 0.0
        entry = changed[key]
        entry["n"] += 1
        entry["usd"] += usd
        entry["old_ledger_usd"] = entry.get("old_ledger_usd", 0.0) + float(led["would_charge"]) \
            if led["would_charge"] != "NULL" else entry.get("old_ledger_usd", 0.0)
        if len(entry["examples"]) < 4:
            entry["examples"].append(f"{mask(dest)} ({start[:10]}, {billsec}s)")

    print(f"calls {stats['calls']}, without plan or card {stats['no plan or card']}")
    print(f"1. number read differently by meter and router: {len(digit_mismatch)} {digit_mismatch[:5]}")
    print(f"   verdict mismatches, PATCHED meter vs gate at $0: {sum(verdict_new.values())} {dict(verdict_new)}")
    print(f"2. control, UNTOUCHED meter vs gate at $0: {sum(verdict_old.values())} {dict(verdict_old)}")
    total_n = sum(e["n"] for e in changed.values())
    total_usd = sum(e["usd"] for e in changed.values())
    print(f"3. ledger rows that would rate differently: {total_n}, ${total_usd:.4f} "
          "(INTERNATIONAL at the new rate x billed minutes; the ledger is NOT re-rated)")
    for key, e in sorted(changed.items(), key=lambda kv: -kv[1]["n"]):
        print(f"   {key[0]}/{key[1] or '-'} -> {key[2]}/{key[3] or '-'}: {e['n']} rows, ${e['usd']:.4f} "
              f"(ledger had ${e.get('old_ledger_usd', 0.0):.4f})  e.g. {e['examples']}")
    if changed_unledgered:
        print(f"   calls not in the ledger (unanswered or not yet metered) that would also differ: "
              f"{sum(changed_unledgered.values())} {dict(changed_unledgered)}")
    return 1 if digit_mismatch or verdict_new else 0


if __name__ == "__main__":
    sys.exit(main())
