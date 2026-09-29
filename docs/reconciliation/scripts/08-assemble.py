#!/usr/bin/env python3
"""PA-5 / W1.1 — assemble the reconciliation table from the measurement files
produced by scripts 01-07. Emits reconciliation.csv and the Markdown report.
Pure assembly: it invents nothing, and every LIVE? value traces to a marker hit,
a .bak family, a behavioural probe or an explicit hand-entered control row.
"""
import csv, os, re, sys
from collections import defaultdict

P = sys.argv[1]; OUTDIR = sys.argv[2]
def tsv(name, header=True):
    p = os.path.join(P, name)
    if not os.path.exists(p): return []
    rows = [l.rstrip("\n").split("\t") for l in open(p)]
    return rows[1:] if header else rows

# ---------- inputs ----------
branches = tsv("branches.tsv")
surface = {r[0]: r for r in tsv("branch-surface.tsv")}
fe = {r[0]: r for r in tsv("frontend-all.tsv")}
shape = {r[0]: r for r in tsv("bundle-shape.tsv")}
staged = {r[0]: r for r in tsv("staged.tsv", header=False)}
srcliv = {(r[0], r[1]): r for r in tsv("source-liveness.tsv")}
bakev = {r[0]: r for r in tsv("source-bakevidence.tsv")}
fams = tsv("bak-families.tsv")

# last hand-patch date per target file, for supersession
last_touch = defaultdict(str)
for c in fams:
    if c[1] in ("rollback-copy", "other"): continue
    if c[5] > last_touch[c[9]]: last_touch[c[9]] = c[5]

HOST181 = "181 (ssh mcm-api-new, hostname reliablesite)"
HOST215 = "215 (134.119.214.215, this build host)"

rows = []
def add(**k): rows.append(k)

# ---------- (a) branches ----------
n = 0
for c in branches:
    ref, remote, name, sha, ahead, behind, subj, cdate, am, a1, a2, cu = c
    if sha == "BROKEN":
        n += 1
        add(id="B%03d" % n, kind="remote branch (broken ref)", name="%s/%s" % (remote, name),
            changes="cannot be read - the object it points at is missing from this clone",
            target="unknown", live="unknown",
            evidence="git for-each-ref resolves the ref, git cat-file cannot read %s; host %s" % (
                "its commit", HOST215),
            superseded="unknown", wanted="needs-owner",
            note="re-fetch from GitHub or delete the ref; it also breaks `git fetch origin`")
        continue
    if int(ahead) == 0: continue
    n += 1
    short = "%s/%s" % (remote, name)
    sk = short
    sf = surface.get(sk, ["", "?", "?", "?", "?", "?"])
    f = fe.get(short)
    if cu == "0":
        live, ev = "yes", "git cherry origin/main %s: every commit has a patch-equivalent already in main; host %s" % (sha[:8], HOST215)
    elif f and f[3] == "yes":
        live = "partly"
        ev = 'sampled UI literal "%s" found in the current 21 Sep bundle under /home/mycountrymobile-web/dist; host %s' % (f[1][:60], HOST215)
    elif f and f[3] == "no":
        live = "no"
        ev = 'sampled UI literal "%s" absent from all 464 current-build assets (controls: 2 known-live literals hit, 2 known-absent miss); host %s' % (f[1][:60], HOST215)
    else:
        live, ev = "unknown", "no shipping UI literal in the diff; a file-by-file source-to-bundle comparison would settle it; host %s" % HOST215
    sup = []
    if a1 == "yes": sup.append("integration/customer-account-20260921")
    if a2 == "yes": sup.append("integration/all-lanes-20260920")
    if am == "yes": sup.append("origin/main (ancestor)")
    if cu == "0" and not sup: sup.append("origin/main (patch-equivalent)")
    def num(x):
        try: return int(x)
        except (TypeError, ValueError): return -1
    if cu == "0" or am == "yes": want = "close"
    elif num(sf[3]) > 0 and num(sf[2]) == 0 and num(sf[4]) == 0: want = "close"
    else: want = "needs-owner"
    add(id="B%03d" % n, kind="remote branch", name=short,
        changes=subj.strip()[:150],
        target="frontend src (%s files), docs (%s), backend-patches (%s), other (%s)" % (sf[2], sf[3], sf[4], sf[5]),
        live=live, evidence=ev,
        superseded=", ".join(sup) if sup else "no",
        wanted=want,
        note="%s commits ahead of origin/main, %s behind; %s of them have no patch-equivalent in main; tip %s" % (ahead, behind, cu, cdate[:10]))

# ---------- (b) patch bundles ----------
i = 0
for bundle in sorted(shape):
    i += 1
    s = shape[bundle]
    sl = srcliv.get(("bundle", bundle))
    be = bakev.get("bundle:" + bundle)
    if sl and sl[4] == "yes":
        live = "yes"; ev = "marker(s) %s found in %s; host %s" % (sl[5][:80], sl[7][:90], HOST181)
    elif sl and sl[4] == "partly":
        live = "partly"; ev = "%s of its markers live (%s), %s absent (%s); host %s" % (sl[2], sl[5][:50], sl[3], sl[6][:50], HOST181)
    elif sl and sl[4] == "no":
        live = "no"; ev = "marker(s) %s: zero hits in any running build; positive control in the same file succeeds (see Controls); host %s" % (sl[6][:80], HOST181)
    elif be:
        live = "partly"; ev = "no code marker, but its own backup name appears as a live .bak family: %s; host %s" % (be[2][:110], HOST181)
    else:
        live = "unknown"; ev = "bundle carries no MARKER constant and no matching .bak family on the live host; settling it needs a file-by-file diff of its dist/ or .patch payload against the running build; host %s" % HOST181
    if be and sl and sl[4] != "yes":
        ev += " | also: live .bak family %s" % be[2][:70]
    sup = "no"
    if be:
        latest = max((x.split("..")[-1].rstrip(")") for x in be[2].split(";")), default="")
        sup = "possibly a later hand-patch (its family last written %s)" % latest if latest else "no"
    want = "keep (live; source must be captured for W1.2)" if live == "yes" else ("needs-owner" if live in ("partly", "no") else "needs-owner")
    add(id="P%03d" % i, kind="patch bundle (backend-patches/)", name=bundle,
        changes=(s[9] if len(s) > 9 else "")[:150] or "(no README and no patcher docstring)",
        target=(sl[7][:90] if sl and sl[7] else "see patcher DEFAULT_DIST/TARGET"),
        live=live, evidence=ev, superseded=sup, wanted=want,
        note="%s files in the bundle, read from %s; README=%s apply.sh=%s .patch=%s .py=%s .sh=%s" % (
            s[2], s[1].replace("refs/remotes/", ""), s[3], s[4], s[5], s[7], s[8]))

# ---------- (c) staged patches on 181 ----------
j = 0
for name in sorted(staged):
    j += 1
    s = staged[name]
    sl = srcliv.get(("staged", name))
    be = bakev.get("staged:" + name)
    if sl and sl[4] == "yes":
        live = "yes"; ev = "marker(s) %s found in %s; host %s" % (sl[5][:80], sl[7][:90], HOST181)
    elif sl and sl[4] == "partly":
        live = "partly"; ev = "%s markers live, %s absent (%s); host %s" % (sl[2], sl[3], sl[6][:60], HOST181)
    elif sl and sl[4] == "no":
        live = "no"; ev = "marker(s) %s absent from every running build; host %s" % (sl[6][:70], HOST181)
    elif be:
        live = "partly"; ev = "no readable marker, but its backup name is a live .bak family: %s; host %s" % (be[2][:110], HOST181)
    else:
        live = "unknown"; ev = "no MCM_ marker and no matching .bak family; needs a file-by-file diff against the running build; host %s" % HOST181
    want = "keep (live; source must be captured for W1.2)" if live == "yes" else "needs-owner"
    add(id="S%03d" % j, kind="staged patch (/root/patches-staged)", name=name,
        changes=(s[4] if len(s) > 4 else "")[:150] or "(no README line)",
        target=(sl[7][:90] if sl and sl[7] else "see patcher TARGET"),
        live=live, evidence=ev, superseded="no", wanted=want,
        note="%s, %s file(s) on %s" % (s[1], s[2], HOST181))

# ---------- (c2) deploy dirs + loose patches: hand-entered, each with its own probe ----------
DEPLOY = [
 ("D001", "/root/deploy-central-hardening-20260918", "Central hardening bundle: dist payload + install.cjs + read-only smoke test + expected-live.json",
  "central identity/policy services in /var/www/prod", "unknown",
  "20 files, SHA256SUMS and expected-live.json present but no MCM_ marker; the bundle ships its own smoke-read-only.cjs - running it (read-only) would settle this; host " + HOST181,
  "no", "needs-owner", "ships its own verifier; not run here because this lane is read-only and the script was not reviewed"),
 ("D002", "/root/deploy-policy-registry-20260918", "Central policy registry rollout, registry version 1, incremental so it does not replace later work",
  "/var/www/prod/default-api/dist", "partly",
  "its two tokens ARE live: MCM_AUDIT_TRAIL_V1 in 9 files and MCM_PERM_SHADOW_V1 in 5 files under /var/www/prod/default-api/dist; that proves the audit-trail and perm-shadow layers it depends on are live, NOT that this bundle's own registry rows are; host " + HOST181,
  "no", "needs-owner", "the marker is shared with the audittrail/permshadow hand-patches, so it cannot separate the two - a weak marker, reported as such"),
 ("D003", "/root/deploy-projection-verification-20260918", "A copy of backend-patches for identity-projection verification",
  "identity projection consumers", "unknown",
  "9 files, no marker, duplicates repo content; needs a hash diff against backend-patches to say whether it is a copy or a fork; host " + HOST181,
  "possibly the repo's own backend-patches/", "close", "looks like a staging copy of repo content"),
 ("D004", "/root/deploy-usage-evidence-20260918", "usage-meter.py plus rating-evidence checker and tests",
  "/opt/usage-meter.py, /opt/usage_rating_evidence.py", "unknown",
  "both target files exist on the live host (/opt/usage-meter.py, /opt/usage_rating_evidence.py) but the bundle carries no marker, so presence does not prove this version is the one installed; a sha256 diff would settle it; host " + HOST181,
  "no", "needs-owner", "metering/rating engine, report mode only"),
 ("L001", "/root/patch_media_log_redaction.py", "B-NEW-7: stop media-api writing presigned Wasabi URLs into its request log",
  "/var/www/prod/media-api/dist/src/index.js", "yes",
  "MARKER mcmSafeBody found in /var/www/prod/media-api/dist/src/index.js (file mtime 2026-09-20 08:18:16, media-api pm2 start 2026-09-20 08:20:52 - process is NEWER, so it is running); host " + HOST181,
  "no", "keep (live; source must be captured for W1.2)", "the only loose patch that is both applied and restarted"),
 ("L002", "/root/patch_policy_person_fallback.py", "Let a person's own recording preference survive the office-policy gate",
  "/var/www/prod/default-api/dist", "no",
  "MARKER MCM_POLICY_PERSON_FALLBACK: 0 files in /var/www/prod/default-api/dist; positive control in the same tree (MCM_AUDIT_TRAIL_V1) hits 9 files, so the tree and the grep both work; host " + HOST181,
  "no", "needs-owner", "evidence for it is docs/AUDIT-POLICY-GATE-2026-09-20.md"),
 ("L003", "/root/patch_tenant_bind_loopback.py", "SVC-BIND-1: stop tenant-api listening on every network interface",
  "/var/www/prod/tenant-api/dist", "no",
  "MARKER MCM_TENANT_BIND_LOOPBACK_V1: 0 files in tenant-api dist. BEHAVIOURAL: tenant-api (pm2 pid 2152825) listens on *:3001 and answers HTTP 404 on 104.194.8.181:3001 from the external address. CONTROL: ports 3031-3035 are 127.0.0.1-bound and refuse the same request (http=000) while answering 404 on loopback; host " + HOST181,
  "no", "needs-owner", "this is the hole security/service-hardening-20260920 describes; it is still open"),
 ("L004", "/root/patch_trial_purchase_lock.py", "Close the till during a trial on the server, not only on the screen",
  "/var/www/prod/default-api/dist", "unknown",
  "the patcher names TARGETS but no single MARKER constant was parsed; needs its anchors grepped individually; host " + HOST181,
  "backend-patches/trial-purchase-lock (same work, in the repo on origin/claude/remove-credit-cards-unified-b9f591)", "needs-owner",
  "its frontend half IS live: \"Add-ons cannot be bought\" is in the current 21 Sep bundle on 215"),
]
for d in DEPLOY:
    add(id=d[0], kind=("deploy dir (/root/deploy-*)" if d[0][0] == "D" else "loose patch (/root/patch_*.py)"),
        name=d[1], changes=d[2], target=d[3], live=d[4], evidence=d[5], superseded=d[6], wanted=d[7], note=d[8])

# ---------- (d) orphan hand-patches ----------
k = 0
for c in fams:
    svc, scope, fam, cnt, first, last, ntf, match, kind, target = c
    if scope in ("rollback-copy", "other"): continue
    if kind != "ORPHAN": continue
    k += 1
    sup = "no"
    if last_touch.get(target, "") > last:
        sup = "a later hand-patch on the same file (%s)" % last_touch[target]
    add(id="H%03d" % k, kind="orphan hand-patch", name="%s : .bak-%s" % (svc, fam),
        changes="a hand edit to the compiled build; no README, no commit subject - the only record is the backup file's name",
        target="%s (%s file(s) in this family)" % (target, ntf),
        live="yes",
        evidence="%s backup file(s) named .bak-%s beside the running file %s, written %s to %s; host %s" % (cnt, fam, target, first, last, HOST181),
        superseded=sup, wanted="needs-owner",
        note="NO SOURCE ANYWHERE: no backend-patches bundle and no /root/patches-staged item writes this backup name. A clean rebuild reverts it silently. This is the W1.2 population.")

# ---------- write ----------
os.makedirs(OUTDIR, exist_ok=True)
cols = ["id", "kind", "name", "changes", "target", "live", "evidence", "superseded", "wanted", "note"]
hdr = ["id", "kind", "name", "what it changes", "target service + file(s)", "LIVE?", "evidence", "SUPERSEDED?", "WANTED?", "note"]
with open(os.path.join(OUTDIR, "reconciliation.csv"), "w", newline="") as f:
    w = csv.writer(f); w.writerow(hdr)
    for r in rows: w.writerow([str(r.get(c, "")).replace("\n", " ") for c in cols])
print("rows:", len(rows))
import json
json.dump(rows, open(os.path.join(P, "rows.json"), "w"))
