#!/usr/bin/env python3
# Merge the phone-system section files into one plan, in menu order.
import json, sys
ORDER = ["Call Queues","Skills","Groups","Coaching Teams","IVR Menus","Media Files"]
groups, ids = [], set()
for f in sys.argv[1:-1]:
    for g in json.load(open(f))["groups"]:
        assert g.get("section") in ORDER, (f, g["id"], g.get("section"))
        for c in g["cases"]:
            assert c["id"] not in ids, "duplicate case id " + c["id"]
            ids.add(c["id"])
        groups.append(g)
groups.sort(key=lambda g: ORDER.index(g["section"]))
json.dump({"groups": groups}, open(sys.argv[-1], "w"), ensure_ascii=False, indent=2)
print(sys.argv[-1], len(groups), "groups", sum(len(g["cases"]) for g in groups), "cases")
for s in ORDER:
    n = sum(len(g["cases"]) for g in groups if g["section"] == s)
    if n: print("  ", s, n)
