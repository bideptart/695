#!/usr/bin/env python3
"""PA-5 / W1.1 — group every .bak-<name>-<stamp> hand-patch backup on 181 (host
reliablesite) into stamp families, per service, and map each family to the patch
bundle or staged patch that produced it.

Matching, strongest first:
  suffix-index  the bundle/staged patcher literally writes that .bak-<name>
  exact         family name == a bundle or staged item name
  substring     one name contains the other
  ORPHAN        nothing anywhere produces that backup name -> the edit is live
                and its source exists nowhere. These are the W1.2 problem.

READ-ONLY: parses a file listing. Writes only the output path given.
Usage: 05-bak-families.py <baks-all.tsv> <bundle-names> <staged-names> <suffix-index> <out.tsv>
"""
import re, sys
from collections import defaultdict

baks, bundle_f, staged_f, sufidx_f, out = sys.argv[1:6]

known = {}
for l in open(bundle_f):
    l = l.strip()
    if l: known.setdefault(l.lower(), set()).add("bundle:" + l)
for l in open(staged_f):
    l = l.strip()
    if l: known.setdefault(l.lower(), set()).add("staged:" + l)

sufidx = defaultdict(set)
for l in open(sufidx_f):
    if "\t" not in l: continue
    src, suf = l.rstrip("\n").split("\t", 1)
    sufidx[suf.strip().lower()].add(src)

STAMP = re.compile(r'^(?P<name>.*?)[-_]?(?P<stamp>\d{8}(?:[-_]\d{4,6})?)$')
rows = []
for line in open(baks):
    line = line.rstrip("\n")
    if "\t" not in line: continue
    path, mtime = line.split("\t", 1)
    i = path.find(".bak-")
    if i < 0: continue
    target, suffix = path[:i], path[i + 5:]
    m = STAMP.match(suffix)
    fam = (m.group("name") if m else suffix) or "(unnamed)"
    fam = fam.strip("-_") or "(unnamed)"
    if re.match(r'^/var/www/prod/[^/]+/dist/', path): scope = "running-dist"
    elif re.match(r'^/var/www/prod/[^/]+/dist\.', path): scope = "rollback-copy"
    elif path.startswith("/var/www/prod/"): scope = "service-file"
    elif path.startswith("/opt/"): scope = "opt-service"
    elif path.startswith("/etc/freeswitch"): scope = "freeswitch-config"
    else: scope = "other"
    if path.startswith("/var/www/prod/"): svc = path.split("/")[4]
    elif path.startswith("/opt/"): svc = "/opt/" + path.split("/")[2].split(".")[0]
    elif path.startswith("/etc/freeswitch"):
        parts = path.split("/")
        svc = "/etc/freeswitch/" + parts[3] if len(parts) > 4 else "/etc/freeswitch"
    else: svc = "/".join(path.split("/")[:4])
    rows.append((svc, scope, fam, mtime, target, path))

fams = defaultdict(list)
for r in rows: fams[(r[0], r[1], r[2])].append(r)

with open(out, "w") as f:
    f.write("service\tscope\tfamily\tcount\tfirst\tlast\tn_target_files\tsource_match\tmatch_kind\texample_target\n")
    for (svc, scope, fam), rs in sorted(fams.items()):
        mts = sorted(x[3] for x in rs)
        targets = sorted(set(x[4] for x in rs))
        key = fam.lower()
        if key in sufidx:
            match, kind = ",".join(sorted(sufidx[key])), "suffix-index"
        elif key in known:
            match, kind = ",".join(sorted(known[key])), "exact"
        else:
            sub = set()
            for k, vs in list(sufidx.items()) + [(k, v) for k, v in known.items()]:
                if len(k) > 4 and (k in key or key in k): sub |= set(vs)
            match, kind = (",".join(sorted(sub)[:3]), "substring") if sub else ("", "ORPHAN")
        f.write("%s\t%s\t%s\t%d\t%s\t%s\t%d\t%s\t%s\t%s\n" %
                (svc, scope, fam, len(rs), mts[0], mts[-1], len(targets), match, kind, targets[0]))
print("families:", len(fams), "->", out)
