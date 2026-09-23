#!/usr/bin/env python3
"""PA-5 / W1.1 -> W1.2 — render HAND-PATCH-INVENTORY.md: every .bak-* stamp
family on 181, per service, with count, date range, the bundle it maps to, and
whether source for it exists anywhere on 215. Reads bak-families.tsv only."""
import sys, os, collections
P, HEAD, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
rows = [l.rstrip("\n").split("\t") for l in open(os.path.join(P, "bak-families.tsv"))][1:]
LIVE = ("running-dist", "opt-service", "service-file", "freeswitch-config")

by = collections.defaultdict(list)
for c in rows:
    if c[1] not in LIVE: continue
    by[c[0]].append(c)

def esc(s): return str(s).replace("|", "\\|").strip()

out = [open(HEAD).read()]
out.append("\n## Per service — families, files, and how many have no source\n")
out.append("| service / location | families | backup files | orphan families | orphan files | first | last |\n|---|---|---|---|---|---|---|")
tf = tn = tof = ton = 0
for svc in sorted(by, key=lambda s: -sum(int(c[3]) for c in by[s])):
    cs = by[svc]
    n = sum(int(c[3]) for c in cs)
    orf = [c for c in cs if c[8] == "ORPHAN"]
    on = sum(int(c[3]) for c in orf)
    first = min(c[4] for c in cs); last = max(c[5] for c in cs)
    tf += len(cs); tn += n; tof += len(orf); ton += on
    out.append("| `%s` | %d | %d | **%d** | **%d** | %s | %s |" % (svc, len(cs), n, len(orf), on, first, last))
out.append("| **total** | **%d** | **%d** | **%d** | **%d** | | |" % (tf, tn, tof, ton))

out.append("\n---\n\n## Every stamp family, per service\n")
out.append("`source on 215?` answers the W1.2 question directly: is there anything "
           "on the build host from which this edit could be rebuilt.\n")
for svc in sorted(by, key=lambda s: -sum(int(c[3]) for c in by[s])):
    cs = sorted(by[svc], key=lambda c: (-int(c[3]), c[2]))
    out.append("\n### `%s` — %d families, %d backup files\n" % (svc, len(cs), sum(int(c[3]) for c in cs)))
    out.append("| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |\n|---|---|---|---|---|---|---|")
    for c in cs:
        svcn, scope, fam, cnt, first, last, ntf, match, kind, target = c
        if kind == "ORPHAN":
            src = "**NO — orphan hand-patch**"
            maps = "nothing writes this backup name"
        else:
            maps = "`%s` (%s match)" % (esc(match), kind)
            src = "yes — via %s" % esc(match.split(",")[0])
        out.append("| `.bak-%s` | %s | %s | %s | `%s` | %s | %s |" % (
            esc(fam), cnt, first, last, esc(target), maps, src))
open(OUT, "w").write("\n".join(out) + "\n")
print("wrote", OUT)
