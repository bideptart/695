#!/usr/bin/env python3
"""Work report for the team: every audited cloud-PBX feature, grouped by what has to
happen next (nothing / raise to standard / test / fix / build / parked), built from the
audit data (_data/aud*.py) and the test-script statuses (test-scripts/*.md)."""
import html, importlib.util, pathlib, re, sys
HERE = pathlib.Path(__file__).parent
sys.path.insert(0, str(HERE))
from make_test_scripts_page import parse as parse_tests  # noqa: E402

MODULE_NAMES = {"01": "Numbers & identity", "02": "Inbound routing", "03": "User calling", "04": "Voicemail & recording",
                "05": "Emergency calling", "06": "Devices & endpoints", "07": "Messaging & collab", "08": "Queue & contact centre",
                "09": "Admin & structure", "10": "Analytics & reporting", "11": "Integrations & API", "12": "Billing & cost", "13": "MCM-only"}

def load_rows():
    rows = []
    for p in sorted((HERE / "_data").glob("aud*.py")):
        spec = importlib.util.spec_from_file_location(p.stem, p); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
        num = p.stem[3:]
        for i, r in enumerate(m.ROWS, 1):
            rows.append({"id": f"{int(num)}.{i}", "mod": num, "feature": r[1], "status": r[2], "exists": r[3], "gap": r[7],
                         "notes": r[8], "where": r[10], "evidence": r[11], "priority": r[13]})
    return rows

def test_status():
    mods, _ = parse_tests(); out = {}
    for m in mods:
        for s in m["sections"]:
            out[s["id"].lstrip("0").replace(".0", ".") if s["id"].startswith("0") else s["id"]] = s["status"]
    return out

NONE_WORDS = ("—", "-", "", "nothing", "none")
def is_none(text):
    t = str(text or "").strip().lower()
    return t in NONE_WORDS or t.startswith("nothing vs reference") or t.startswith("nothing —")

def short(text, n=260):
    t = re.sub(r"\s+", " ", str(text or "")).strip()
    return t if len(t) <= n else t[: n - 1].rstrip() + "…"

# Parked by the owner (8-10 Sep): porting, CNAM, vanity, main-line fallback, the whole emergency
# module, in-queue callback, taxes, spam filtering, plus the four excluded rows.
HOLD_IDS = {"1.4", "1.5", "1.9", "1.13", "2.16", "5.1", "5.2", "5.3", "5.4", "5.5", "5.6", "8.4", "12.10", "3.16", "4.10", "7.1", "12.1"}

def bucket(r, tstatus):
    st = r["status"]
    if r["id"] in HOLD_IDS or tstatus in ("HOLD", "EXCLUDED") or st == "EXCLUDED":
        return "F"
    if st == "WORKING":
        return "A" if is_none(r["gap"]) else "B"
    if st == "PRESENT":
        return "C"
    if st == "PARTIAL":
        return "D"
    if st in ("MISSING", "BROKEN", "STORED-ONLY", "NOT DETERMINED"):
        return "E"
    if st == "AHEAD":
        return "A"
    return "D"

BUCKETS = [
    ("A", "Working at industry standard", "No task. Keep it covered by the test script when things change.", "#2E7D32"),
    ("B", "Working, but short of industry standard", "It works today; the task is the gap listed, so it matches what customers expect from the market leaders.", "#00695C"),
    ("C", "Built, needs proving", "The code is there; nobody has run it end to end. Task: run the test script named, record the result, fix what fails.", "#1565C0"),
    ("D", "Partial: needs fixing", "Part works, part does not. Task: close the listed gap or defect, then run the test script.", "#B07514"),
    ("E", "Missing or broken: needs building", "Not built, or built wrong. Task: build it as described, with a test.", "#C62828"),
    ("F", "Parked (owner's decision)", "On hold or excluded for now. No task until the owner reopens it.", "#455A64"),
]

def task_for(r, b):
    if b == "A": return "None."
    if b == "B": return short(r["gap"])
    if b == "C": return "Run test %s. %s" % (r["id"], short(r["gap"], 160) if not is_none(r["gap"]) else "")
    if b == "D":
        parts = [short(r["notes"], 200) if not is_none(r["notes"]) else "", short(r["gap"], 160) if not is_none(r["gap"]) else ""]
        return " ".join(p for p in parts if p)
    if b == "E": return short(r["gap"]) if not is_none(r["gap"]) else short(r["notes"])
    return short(r["notes"], 160) if not is_none(r["notes"]) else "Parked."

# The team report covers the PBX's own functionality. Carrier/regulatory items (porting,
# caller-ID name, branded calling, vanity, relay numbers, emergency calling, texting
# registration, spam filtering), the excluded rows, and the billing / integrations /
# comparison-only modules are left to the full report (--full).
PBX_EXCLUDE_MODS = {"05", "11", "12", "13"}
PBX_EXCLUDE_IDS = {"1.4", "1.5", "1.9", "1.10", "1.13", "1.15", "3.16", "4.10", "7.1", "7.2"}


def main():
    full = "--full" in sys.argv
    rows = load_rows(); ts = test_status()
    if not full:
        rows = [r for r in rows if r["mod"] not in PBX_EXCLUDE_MODS and r["id"] not in PBX_EXCLUDE_IDS]
    for r in rows:
        r["bucket"] = bucket(r, ts.get(r["id"], ""))
        r["task"] = task_for(r, r["bucket"])
    if not full:
        rows = [r for r in rows if r["bucket"] != "F"]
    buckets = BUCKETS if full else [b for b in BUCKETS if b[0] != "F"]
    counts = {b: sum(1 for r in rows if r["bucket"] == b) for b, *_ in BUCKETS}
    suffix = "-full" if full else ""
    scope_note = ("Every audited feature, including carrier, regulatory, billing and integration rows." if full else
                  "Scope: the PBX's own functionality — numbers, inbound routing, calling, voicemail and recording, devices, messaging, queues, admin, analytics. Carrier and regulatory items (porting, caller-ID name, emergency calling, texting registration) and billing/integration rows are kept in the full report.")
    # markdown
    md = ["# Cloud PBX work report — 14 Sep 2026", "", scope_note, "", "Grouped by what has to happen next. Test ids refer to the Cloud PBX Test Scripts page.", ""]
    for b, title, desc, _ in buckets:
        md += [f"## {b}. {title} ({counts[b]})", desc, "", "| Id | Feature | Area | Priority | Task | Where to work |", "|---|---|---|---|---|---|"]
        for r in sorted((x for x in rows if x["bucket"] == b), key=lambda x: (x["priority"], x["mod"], int(x["id"].split(".")[1]))):
            md.append(f"| {r['id']} | {r['feature']} | {MODULE_NAMES[r['mod']]} | P{r['priority']} | {r['task'].replace('|', '/')} | {short(r['where'], 90).replace('|', '/') if not is_none(r['where']) else ''} |")
        md.append("")
    (HERE / ("CLOUD-PBX-WORK-REPORT%s.md" % suffix.upper())).write_text("\n".join(md), encoding="utf-8")
    # html
    sec = []
    for b, title, desc, color in buckets:
        items = sorted((x for x in rows if x["bucket"] == b), key=lambda x: (x["priority"], x["mod"], int(x["id"].split(".")[1])))
        trs = "".join(
            f'<tr data-b="{b}" data-mod="{r["mod"]}" data-p="{r["priority"]}"><td class="id">{r["id"]}</td><td class="f"><b>{html.escape(r["feature"])}</b>'
            f'<div class="area">{MODULE_NAMES[r["mod"]]}</div></td><td><span class="p p{r["priority"]}">P{r["priority"]}</span></td>'
            f'<td class="st"><span class="chip" style="--c:{ {"WORKING":"#2E7D32","PRESENT":"#1565C0","PARTIAL":"#B07514","STORED-ONLY":"#8E24AA","BROKEN":"#C62828","MISSING":"#757575","NOT DETERMINED":"#5D4037","AHEAD":"#00695C","EXCLUDED":"#455A64"}.get(r["status"],"#777")}">{r["status"]}</span></td>'
            f'<td class="task">{html.escape(r["task"])}</td><td class="where">{html.escape(short(r["where"], 120)) if not is_none(r["where"]) else ""}</td>'
            f'<td class="owner"><input placeholder="name" data-key="{r["id"]}"></td></tr>' for r in items)
        sec.append(f'<section id="b{b}"><h2><span class="bnum" style="--c:{color}">{b}</span>{title} <span class="count">{counts[b]}</span></h2><p class="desc">{desc}</p>'
                   f'<div class="tw"><table><thead><tr><th>Id</th><th>Feature</th><th>Pri</th><th>Status</th><th>What to do</th><th>Where</th><th>Owner</th></tr></thead><tbody>{trs}</tbody></table></div></section>')
    total = len(rows)
    nav = "".join(f'<a href="#b{b}"><span class="bnum" style="--c:{c}">{b}</span>{t}<span class="count">{counts[b]}</span></a>' for b, t, _, c in buckets)
    page = f"""<title>Cloud PBX Work Report</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&family=Source+Serif+4:opsz,wght@8..60,600&display=swap">
<style>
:root{{--bg:#F6F5F1;--paper:#fff;--ink:#1D2129;--muted:#5C6470;--line:#DDD9D0;--accent:#0E6F6A;--code:#EEF0EA}}
@media (prefers-color-scheme:dark){{:root:not([data-theme="light"]){{--bg:#15171B;--paper:#1D2026;--ink:#E7E4DC;--muted:#A3A8B1;--line:#33373F;--accent:#3FB8B0;--code:#262A31}}}}
:root[data-theme="dark"]{{--bg:#15171B;--paper:#1D2026;--ink:#E7E4DC;--muted:#A3A8B1;--line:#33373F;--accent:#3FB8B0;--code:#262A31}}
*{{box-sizing:border-box}}body{{margin:0;background:var(--bg);color:var(--ink);font:14.5px/1.45 "IBM Plex Sans",system-ui,sans-serif}}
header{{padding:28px 40px 12px;max-width:1240px}}h1{{font:600 28px/1.15 "Source Serif 4",Georgia,serif;margin:0 0 6px;text-wrap:balance}}
.sub{{color:var(--muted);max-width:78ch;margin:0 0 14px}}
nav{{display:flex;flex-wrap:wrap;gap:8px;padding:0 40px 8px}}nav a{{display:inline-flex;align-items:center;gap:8px;padding:7px 12px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink);text-decoration:none;font-size:13.5px}}
.bnum{{--c:#777;display:inline-grid;place-items:center;width:22px;height:22px;border-radius:6px;background:var(--c);color:#fff;font:600 12px "IBM Plex Mono",monospace}}
.count{{font:500 12px "IBM Plex Mono",monospace;color:var(--muted)}}
.tools{{display:flex;flex-wrap:wrap;gap:8px;padding:8px 40px 18px}}.tools input,.tools select,.tools button{{font:inherit;font-size:13.5px;padding:7px 10px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink)}}
main{{padding:0 40px 80px;max-width:1240px}}section{{margin:0 0 30px}}
h2{{display:flex;align-items:center;gap:10px;font:600 21px/1.2 "Source Serif 4",Georgia,serif;margin:0 0 4px;padding-bottom:6px;border-bottom:2px solid var(--accent)}}
.desc{{color:var(--muted);margin:6px 0 12px;max-width:80ch}}
.tw{{overflow-x:auto;background:var(--paper);border:1px solid var(--line);border-radius:10px}}table{{border-collapse:collapse;width:100%;min-width:900px}}
th{{text-align:left;font:600 11.5px "IBM Plex Sans",sans-serif;letter-spacing:.05em;text-transform:uppercase;color:var(--muted);padding:9px 10px;border-bottom:1px solid var(--line)}}
td{{padding:9px 10px;border-bottom:1px solid var(--line);vertical-align:top}}tr:last-child td{{border-bottom:0}}
.id{{font:500 12.5px "IBM Plex Mono",monospace;color:var(--accent);white-space:nowrap}}.f{{min-width:190px}}.area{{font-size:12px;color:var(--muted)}}
.task{{max-width:520px}}.where{{max-width:220px;font-size:13px;color:var(--muted)}}
.p{{font:600 11px "IBM Plex Mono",monospace;padding:3px 6px;border-radius:5px;background:var(--code)}}.p1{{background:#FDE7E7;color:#8E1B1B}}
.chip{{--c:#777;font:500 10.5px/1 "IBM Plex Mono",monospace;letter-spacing:.04em;padding:5px 7px;border-radius:999px;color:#fff;background:var(--c);white-space:nowrap}}
.owner input{{width:110px;font:inherit;font-size:13px;padding:5px 7px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--ink)}}
tr.hide{{display:none}}
@media print{{nav,.tools{{display:none}}.tw{{overflow:visible}}table{{min-width:0}}}}
</style>
<header><h1>Cloud PBX Work Report</h1>
<p class="sub">{total} features, checked against the two reference platforms and re-checked live through 14 Sep 2026. {scope_note} Each row says what has to happen next and where. Test ids point at the Cloud PBX Test Scripts page. Type an owner's name against a row to hand it out; names stay in this browser, so use the printed or exported copy to share assignments.</p></header>
<nav>{nav}</nav>
<div class="tools"><input id="q" placeholder="Search feature or task"><select id="mod"><option value="">All areas</option>{"".join(f'<option value="{k}">{k} {v}</option>' for k,v in MODULE_NAMES.items() if full or k not in PBX_EXCLUDE_MODS)}</select><select id="pri"><option value="">All priorities</option><option value="1">P1 only</option><option value="2">P1 + P2</option></select><button id="print">Print</button></div>
<main>{"".join(sec)}</main>
<script>
(function(){{var K="pbx-work-owners-v1",st={{}};try{{st=JSON.parse(localStorage.getItem(K)||"{{}}")||{{}}}}catch(e){{}}
document.querySelectorAll(".owner input").forEach(function(i){{i.value=st[i.dataset.key]||"";i.addEventListener("input",function(){{st[i.dataset.key]=i.value;try{{localStorage.setItem(K,JSON.stringify(st))}}catch(e){{}}}})}});
function f(){{var q=document.getElementById("q").value.toLowerCase(),m=document.getElementById("mod").value,p=document.getElementById("pri").value;
document.querySelectorAll("tbody tr").forEach(function(tr){{var ok=(!m||tr.dataset.mod===m)&&(!p||Number(tr.dataset.p)<=Number(p))&&(!q||tr.textContent.toLowerCase().indexOf(q)>=0);tr.classList.toggle("hide",!ok)}})}}
["q","mod","pri"].forEach(function(id){{document.getElementById(id).addEventListener("input",f)}});document.getElementById("print").addEventListener("click",function(){{window.print()}});}})();
</script>"""
    (HERE / ("cloud-pbx-work-report%s.html" % suffix)).write_text(page, encoding="utf-8")
    print("rows", total, "buckets", counts)

if __name__ == "__main__":
    main()
