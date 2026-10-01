#!/usr/bin/env python3
"""PA-5 / W1.1 — render the Markdown reconciliation table from rows.json."""
import json, os, sys, collections
P, OUT = sys.argv[1], sys.argv[2]
rows = json.load(open(os.path.join(P, "rows.json")))

def esc(s): return str(s).replace("|", "\\|").replace("\n", " ").strip()

KINDS = ["remote branch", "remote branch (broken ref)", "patch bundle (backend-patches/)",
         "staged patch (/root/patches-staged)", "deploy dir (/root/deploy-*)",
         "loose patch (/root/patch_*.py)", "orphan hand-patch"]

def table(rs):
    out = ["| id | kind | name | what it changes | target service + file(s) | LIVE? | evidence | SUPERSEDED? | WANTED? | note |",
           "|---|---|---|---|---|---|---|---|---|---|"]
    for r in rs:
        out.append("| %s | %s | `%s` | %s | %s | **%s** | %s | %s | %s | %s |" % (
            r["id"], esc(r["kind"]), esc(r["name"]), esc(r["changes"]), esc(r["target"]),
            r["live"], esc(r["evidence"]), esc(r["superseded"]), esc(r["wanted"]), esc(r["note"])))
    return "\n".join(out)

kl = collections.Counter((r["kind"], r["live"]) for r in rows)
kw = collections.Counter((r["kind"], r["wanted"]) for r in rows)
ks = collections.Counter((r["kind"], "superseded" if r["superseded"] not in ("no", "") else "not superseded") for r in rows)

body = []
body.append(open(os.path.join(P, "preamble.md")).read())
body.append("\n## Summary — counts by kind against LIVE?\n")
body.append("| kind | rows | live yes | partly | no | unknown |\n|---|---|---|---|---|---|")
for k in KINDS:
    tot = sum(v for (kk, _), v in kl.items() if kk == k)
    if not tot: continue
    body.append("| %s | %d | %d | %d | %d | %d |" % (k, tot, kl[(k, "yes")], kl[(k, "partly")], kl[(k, "no")], kl[(k, "unknown")]))
tot = len(rows)
body.append("| **all** | **%d** | **%d** | **%d** | **%d** | **%d** |" % (
    tot, sum(1 for r in rows if r["live"] == "yes"), sum(1 for r in rows if r["live"] == "partly"),
    sum(1 for r in rows if r["live"] == "no"), sum(1 for r in rows if r["live"] == "unknown")))

body.append("\n## Summary — counts by kind against SUPERSEDED? and WANTED?\n")
body.append("| kind | rows | superseded | keep | close | needs-owner |\n|---|---|---|---|---|---|")
for k in KINDS:
    tot = sum(v for (kk, _), v in kl.items() if kk == k)
    if not tot: continue
    keep = sum(v for (kk, w), v in kw.items() if kk == k and w.startswith("keep"))
    close = kw[(k, "close")]
    no = kw[(k, "needs-owner")]
    body.append("| %s | %d | %d | %d | %d | %d |" % (k, tot, ks[(k, "superseded")], keep, close, no))

for k in KINDS:
    rs = [r for r in rows if r["kind"] == k]
    if not rs: continue
    body.append("\n---\n\n## Table — %s (%d rows)\n" % (k, len(rs)))
    body.append(table(rs))

open(OUT, "w").write("\n".join(body) + "\n")
print("wrote", OUT, len(rows), "rows")
