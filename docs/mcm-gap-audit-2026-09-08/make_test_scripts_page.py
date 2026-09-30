#!/usr/bin/env python3
"""Assemble test-scripts/m*.md into one checklist page (cloud-pbx-test-scripts.html)
and one combined markdown (CLOUD-PBX-TEST-SCRIPTS.md).

Section heading contract:  ## <id> <Feature> — <STATUS>   e.g. "## 3.4 Warm transfer — PRESENT"
Module heading contract:   # <NN Module name>
Tester progress (Pass / Fail / Skip per section) is kept in the viewer's own browser only.
"""
import html, pathlib, re, sys
import markdown

HERE = pathlib.Path(__file__).parent
SRC = sorted((HERE / "test-scripts").glob("m*.md")) or [HERE / "PRESENT-TO-WORKING-TESTS.md"]
OUT_HTML = HERE / "cloud-pbx-test-scripts.html"
OUT_MD = HERE / "CLOUD-PBX-TEST-SCRIPTS.md"

STATUS_COLOR = {"WORKING": "#2E7D32", "PRESENT": "#1565C0", "PARTIAL": "#B07514", "STORED-ONLY": "#8E24AA",
                "BROKEN": "#C62828", "MISSING": "#757575", "NOT DETERMINED": "#5D4037", "AHEAD": "#00695C",
                "EXCLUDED": "#455A64", "HOLD": "#455A64"}
STATUS_WORDS = ("WORKING", "PRESENT", "PARTIAL", "STORED-ONLY", "BROKEN", "MISSING", "NOT DETERMINED", "AHEAD", "EXCLUDED", "HOLD")
HEAD_RE = re.compile(r"^## (\d+\.\d+)\s+(.+?)\s*$")


class _H(tuple):
    def group(self, i):
        return self[i - 1]


STATUS_RE = re.compile(r"\s+—\s*(" + "|".join(re.escape(w) for w in sorted(STATUS_WORDS, key=len, reverse=True)) + r")\b", re.I)


def audit_statuses():
    """{'3.4': 'PRESENT', …} from the audit data, used when a heading carries no status."""
    import importlib.util
    out = {}
    for path in sorted((HERE / "_data").glob("aud*.py")):
        spec = importlib.util.spec_from_file_location(path.stem, path); mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        num = str(int(path.stem[3:]))
        for i, row in enumerate(mod.ROWS, 1):
            out[f"{num}.{i}"] = row[2]
    return out


AUDIT_STATUS = audit_statuses()


def parse_heading(line):
    """'## 3.7 Call park — PRESENT (ref 3.7) — on a REAL outside call' -> ('3.7', 'Call park — on a REAL outside call', 'PRESENT')."""
    m = HEAD_RE.match(line)
    if not m:
        return None
    sid, rest = m.group(1), m.group(2)
    sm = STATUS_RE.search(rest)
    if sm:
        feature = rest[:sm.start()].strip()
        status = sm.group(1).upper()
        note = rest[sm.end():].strip()
        note = re.sub(r"^\s*\(ref [^)]*\)", "", note).strip()
        note = re.sub(r"^—\s*", "", note).strip()
        if note:
            feature = feature + " — " + note
    else:
        feature, status = rest.strip(), AUDIT_STATUS.get(sid, "PRESENT")
    return _H((sid, feature, status))


MODULE_NAMES = {"01": "Numbers & identity", "02": "Inbound routing", "03": "User calling features",
                "04": "Voicemail & recording", "05": "Emergency calling", "06": "Devices & endpoints",
                "07": "Messaging & collab", "08": "Queue & contact centre", "09": "Admin & structure",
                "10": "Analytics & reporting", "11": "Integrations & API", "12": "Billing & cost", "13": "MCM-only (ahead)"}
SEC_RE = re.compile(r"^## (\d+\.\d+)\s+(.+?)(?:\s+—\s+([A-Z][A-Z -]+?))?\s*$")
MOD_RE = re.compile(r"^# (\d\d)\s+(.+?)\s*$")


def parse():
    modules, conventions, cur_mod, cur_sec = [], [], None, None
    for path in SRC:
        cur_mod, cur_sec = None, None          # a new file never continues the previous file's section
        for line in path.read_text(encoding="utf-8").splitlines():
            if cur_sec is not None and (line.startswith("### ") or (line.startswith("# ") and not MOD_RE.match(line))):
                cur_sec = None                  # appendix / supplement: ends the section, kept as module extras
            if cur_sec is None and cur_mod is not None and (line.startswith("### ") or (line.startswith("# ") and not MOD_RE.match(line)) or cur_mod.get("in_extras")):
                if HEAD_RE.match(line) or MOD_RE.match(line):
                    cur_mod["in_extras"] = False
                else:
                    cur_mod["in_extras"] = True
                    cur_mod.setdefault("extras", []).append(line)
                    continue
            m = MOD_RE.match(line)
            if m:
                cur_mod = {"num": m.group(1), "name": m.group(2), "sections": []}
                modules.append(cur_mod); cur_sec = None; continue
            s = parse_heading(line)
            if s:
                num = s.group(1).split(".")[0].zfill(2)
                if cur_mod is None or cur_mod["num"] != num:
                    cur_mod = next((m for m in modules if m["num"] == num), None)
                    if cur_mod is None:
                        cur_mod = {"num": num, "name": MODULE_NAMES.get(num, "Module " + num), "sections": []}
                        modules.append(cur_mod)
                cur_sec = {"id": s[0], "feature": s[1], "status": s[2], "body": []}
                cur_mod["sections"].append(cur_sec); continue
            if cur_sec is not None:
                cur_sec["body"].append(line)
            elif cur_mod is None and not line.startswith("# "):
                conventions.append(line)
    return modules, "\n".join(conventions).strip()


PART_RE = re.compile(r"^\**(Setup|Steps|Expected(?: today)?|Control|Evidence)\**\s*:?\**\s*(.*)$")
LIST_RE = re.compile(r"^(\d+[.)]|[-*•])\s")


def normalise(lines):
    """Turn 'Setup: …' / 'Steps' / '1. …' runs into markdown that converts cleanly:
    a blank line before every part label and before a list that follows prose."""
    out, prev = [], ""
    for raw in lines:
        line = raw.rstrip()
        m = PART_RE.match(line)
        if m:
            label, rest = m.group(1), m.group(2).strip()
            if out and out[-1] != "":
                out.append("")
            out.append(f"**{label}.** {rest}".rstrip())
        elif LIST_RE.match(line) and prev and not LIST_RE.match(prev) and not prev.startswith("   "):
            out.append(""); out.append(line)
        else:
            out.append(line)
        prev = line
    return "\n".join(out)


def status_key(s):
    for k in STATUS_COLOR:
        if s.startswith(k):
            return k
    return "NOT DETERMINED"


def render(modules, conventions):
    md = markdown.Markdown(extensions=["tables", "sane_lists"])
    total = sum(len(m["sections"]) for m in modules)
    nav = "".join(
        f'<a href="#m{m["num"]}" class="nav-mod"><span class="nav-num">{m["num"]}</span><span>{html.escape(m["name"])}</span>'
        f'<span class="nav-count" data-mod="{m["num"]}">0/{len(m["sections"])}</span></a>' for m in modules)
    body = []
    for m in modules:
        body.append(f'<section class="module" id="m{m["num"]}"><h2><span class="mod-num">{m["num"]}</span>{html.escape(m["name"])}'
                    f'<span class="mod-progress" data-mod="{m["num"]}"></span></h2>')
        for s in m["sections"]:
            k = status_key(s["status"])
            sid = "t" + s["id"].replace(".", "-")
            inner = md.reset().convert(normalise(s["body"]))
            body.append(
                f'<article class="test" id="{sid}" data-mod="{m["num"]}" data-status="{k}">'
                f'<header><span class="tid">{s["id"]}</span><h3>{html.escape(s["feature"])}</h3>'
                f'<span class="chip" style="--c:{STATUS_COLOR[k]}">{html.escape(s["status"])}</span>'
                f'<div class="verdict" role="radiogroup" aria-label="Result for {s["id"]}">'
                f'<button data-v="pass">Pass</button><button data-v="fail">Fail</button><button data-v="skip">Skip</button></div>'
                f'</header><div class="body">{inner}</div>'
                f'<label class="note-wrap">Note <input class="note" placeholder="what you saw, who ran it, when"></label></article>')
        if m.get("extras") and "".join(m["extras"]).strip():
            body.append('<article class="test extras"><header><span class="tid">+</span><h3>Additional checks for this module</h3></header>'
                        f'<div class="body">{md.reset().convert(normalise(m["extras"]))}</div></article>')
        body.append("</section>")
    conv_html = md.reset().convert(conventions) if conventions else ""
    legend = "".join(f'<span class="chip" style="--c:{c}">{k}</span>' for k, c in STATUS_COLOR.items() if k != "HOLD")
    return f"""<title>Cloud PBX Test Scripts</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&family=Source+Serif+4:opsz,wght@8..60,600&display=swap">
<style>
:root{{--bg:#F6F5F1;--paper:#FFFFFF;--ink:#1D2129;--muted:#5C6470;--line:#DDD9D0;--accent:#0E6F6A;--accent-ink:#FFFFFF;
--pass:#2E7D32;--fail:#C62828;--skip:#8A8F98;--code:#EEF0EA;--nav:#EFEDE6}}
@media (prefers-color-scheme:dark){{:root:not([data-theme="light"]){{--bg:#15171B;--paper:#1D2026;--ink:#E7E4DC;--muted:#A3A8B1;--line:#33373F;--accent:#3FB8B0;--accent-ink:#0F1B1A;--code:#262A31;--nav:#1A1D22}}}}
:root[data-theme="dark"]{{--bg:#15171B;--paper:#1D2026;--ink:#E7E4DC;--muted:#A3A8B1;--line:#33373F;--accent:#3FB8B0;--accent-ink:#0F1B1A;--code:#262A31;--nav:#1A1D22}}
*{{box-sizing:border-box}}body{{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 "IBM Plex Sans",system-ui,sans-serif}}
.wrap{{display:grid;grid-template-columns:260px minmax(0,1fr);min-height:100vh}}
nav{{background:var(--nav);border-right:1px solid var(--line);padding:20px 14px;position:sticky;top:0;height:100vh;overflow:auto}}
nav h1{{font:600 20px/1.2 "Source Serif 4",Georgia,serif;margin:0 0 4px;text-wrap:balance}}
nav .sub{{color:var(--muted);font-size:12.5px;margin:0 0 16px}}
.totals{{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:0 0 16px}}
.totals div{{background:var(--paper);border:1px solid var(--line);border-radius:6px;padding:6px 8px;text-align:center}}
.totals b{{display:block;font-size:18px;font-variant-numeric:tabular-nums}}.totals span{{font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:var(--muted)}}
.nav-mod{{display:grid;grid-template-columns:28px 1fr auto;gap:8px;align-items:center;padding:7px 8px;border-radius:6px;color:var(--ink);text-decoration:none;font-size:13.5px}}
.nav-mod:hover{{background:var(--paper)}}.nav-num{{font-family:"IBM Plex Mono",monospace;color:var(--muted)}}.nav-count{{font-family:"IBM Plex Mono",monospace;font-size:12px;color:var(--muted)}}
.tools{{margin-top:18px;display:grid;gap:6px}}.tools button,.tools select{{font:inherit;font-size:13px;padding:7px 10px;border:1px solid var(--line);border-radius:6px;background:var(--paper);color:var(--ink);cursor:pointer}}
main{{padding:28px 40px 80px;max-width:1080px}}
.intro{{background:var(--paper);border:1px solid var(--line);border-radius:10px;padding:18px 22px;margin-bottom:28px}}
.intro .env{{max-width:80ch;padding:8px 12px;border-left:3px solid var(--accent);background:var(--code);border-radius:4px}}.intro h2{{margin:0 0 8px;font:600 18px "Source Serif 4",Georgia,serif}}.intro p,.intro li{{max-width:72ch}}
.legend{{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}}
.module{{margin:0 0 36px}}.module h2{{display:flex;align-items:baseline;gap:12px;font:600 24px/1.2 "Source Serif 4",Georgia,serif;margin:0 0 14px;padding-bottom:8px;border-bottom:2px solid var(--accent)}}
.mod-num{{font:500 14px "IBM Plex Mono",monospace;color:var(--accent)}}.mod-progress{{margin-left:auto;font:400 13px "IBM Plex Mono",monospace;color:var(--muted)}}
.test{{background:var(--paper);border:1px solid var(--line);border-radius:10px;margin:0 0 14px;overflow:hidden}}
.test header{{display:grid;grid-template-columns:auto 1fr auto auto;gap:12px;align-items:center;padding:12px 18px;border-bottom:1px solid var(--line)}}
.tid{{font:500 13px "IBM Plex Mono",monospace;color:var(--accent)}}.test h3{{margin:0;font-size:16px;font-weight:600}}
.chip{{--c:#777;font:500 11px/1 "IBM Plex Mono",monospace;letter-spacing:.04em;padding:5px 8px;border-radius:999px;color:#fff;background:var(--c)}}
.verdict{{display:flex;gap:4px}}.verdict button{{font:inherit;font-size:12.5px;padding:5px 10px;border:1px solid var(--line);border-radius:6px;background:transparent;color:var(--ink);cursor:pointer}}
.verdict button:focus-visible{{outline:2px solid var(--accent);outline-offset:1px}}
.test[data-verdict="pass"] .verdict [data-v="pass"]{{background:var(--pass);border-color:var(--pass);color:#fff}}
.test[data-verdict="fail"] .verdict [data-v="fail"]{{background:var(--fail);border-color:var(--fail);color:#fff}}
.test[data-verdict="skip"] .verdict [data-v="skip"]{{background:var(--skip);border-color:var(--skip);color:#fff}}
.test[data-verdict="pass"]{{border-left:4px solid var(--pass)}}.test[data-verdict="fail"]{{border-left:4px solid var(--fail)}}.test[data-verdict="skip"]{{border-left:4px solid var(--skip)}}
.body{{padding:12px 18px 6px}}.body p{{margin:6px 0;max-width:80ch}}.body ol,.body ul{{margin:4px 0 8px;padding-left:22px;max-width:80ch}}.body li{{margin:2px 0}}
.body strong{{color:var(--accent)}}.body code{{font:13px "IBM Plex Mono",monospace;background:var(--code);padding:1px 5px;border-radius:4px}}
.body pre{{background:var(--code);padding:10px 12px;border-radius:6px;overflow-x:auto;font:13px/1.45 "IBM Plex Mono",monospace}}
.body table{{border-collapse:collapse;font-size:13.5px}}.body td,.body th{{border:1px solid var(--line);padding:4px 8px}}
.note-wrap{{display:flex;gap:10px;align-items:center;padding:8px 18px 12px;font-size:12.5px;color:var(--muted)}}
.note{{flex:1;font:inherit;font-size:13px;padding:6px 8px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--ink)}}
.hidden{{display:none}}
@media (max-width:900px){{.wrap{{grid-template-columns:1fr}}nav{{position:static;height:auto}}main{{padding:20px 16px}}.test header{{grid-template-columns:auto 1fr;grid-auto-rows:auto}}}}
@media print{{nav,.verdict,.note-wrap{{display:none}}.test{{break-inside:avoid}}}}
@media (prefers-reduced-motion:no-preference){{.test{{transition:border-color .15s}}}}
</style>
<div class="wrap">
<nav>
<h1>Cloud PBX Test Scripts</h1>
<p class="sub">{total} tests · {len(modules)} modules · 10 Sep 2026</p>
<div class="totals"><div><b id="n-pass">0</b><span>pass</span></div><div><b id="n-fail">0</b><span>fail</span></div><div><b id="n-todo">{total}</b><span>to do</span></div></div>
{nav}
<div class="tools">
<select id="filter"><option value="">Show all statuses</option>{"".join(f'<option value="{k}">{k}</option>' for k in STATUS_COLOR if k!="HOLD")}</select>
<select id="vfilter"><option value="">Show all results</option><option value="todo">Not yet run</option><option value="pass">Passed</option><option value="fail">Failed</option><option value="skip">Skipped</option></select>
<button id="export">Copy results as text</button>
<button id="reset">Clear my results</button>
</div>
</nav>
<main>
<div class="intro"><h2>How to use this</h2><p class="env"><b>Where things run today (10 Sep, 17:25 UTC).</b> The API, SIP and socket hosts moved to the new backend (104.194.8.181) this afternoon; the website is served from 215. Live on it (verified 14 Sep 01:41 UTC): every router fix (geographic routing, after-ring toll-fraud check, transfer-to-voicemail, international sub-switch, worker pool, queue member ring time, menu-key outside-number guard), the queue leg timeout, wrap-up modes, blocked callers, the number-label route, the outside-number save rule and the supervisor monitor build. Sections that depend on a specific build still start with a grep so a later rollback is caught.</p>{conv_html}
<p>Mark each test <b>Pass</b>, <b>Fail</b> or <b>Skip</b> and add a note. Results stay in your own browser; use <i>Copy results as text</i> to send them back.</p>
<div class="legend">{legend}</div></div>
{"".join(body)}
</main>
</div>
<script>
(function(){{
var KEY="pbx-test-results-v1",state={{}};
try{{state=JSON.parse(localStorage.getItem(KEY)||"{{}}")||{{}}}}catch(e){{state={{}}}}
function save(){{try{{localStorage.setItem(KEY,JSON.stringify(state))}}catch(e){{}}}}
var tests=[].slice.call(document.querySelectorAll(".test"));
function apply(){{
  var pass=0,fail=0,per={{}};
  tests.forEach(function(t){{var s=state[t.id]||{{}};if(s.v)t.dataset.verdict=s.v;else delete t.dataset.verdict;
    var n=t.querySelector(".note");if(n&&n.value!==(s.n||""))n.value=s.n||"";
    var m=t.dataset.mod;per[m]=per[m]||{{d:0,t:0}};per[m].t++;if(s.v){{per[m].d++}}if(s.v==="pass")pass++;if(s.v==="fail")fail++;}});
  document.getElementById("n-pass").textContent=pass;document.getElementById("n-fail").textContent=fail;
  document.getElementById("n-todo").textContent=tests.filter(function(t){{return !(state[t.id]||{{}}).v}}).length;
  Object.keys(per).forEach(function(m){{[].forEach.call(document.querySelectorAll('[data-mod="'+m+'"].nav-count,[data-mod="'+m+'"].mod-progress'),function(el){{el.textContent=per[m].d+"/"+per[m].t}})}});
  filter();
}}
function filter(){{
  var st=document.getElementById("filter").value,vf=document.getElementById("vfilter").value;
  tests.forEach(function(t){{var s=(state[t.id]||{{}}).v||"todo";
    var show=(!st||t.dataset.status===st)&&(!vf||s===vf);t.classList.toggle("hidden",!show)}});
}}
document.addEventListener("click",function(e){{
  var b=e.target.closest(".verdict button");if(!b)return;var t=b.closest(".test");var s=state[t.id]=state[t.id]||{{}};
  s.v=(s.v===b.dataset.v)?"":b.dataset.v;if(!s.v)delete s.v;save();apply();
}});
document.addEventListener("input",function(e){{if(!e.target.classList.contains("note"))return;var t=e.target.closest(".test");
  var s=state[t.id]=state[t.id]||{{}};s.n=e.target.value;save()}});
document.getElementById("filter").addEventListener("change",filter);document.getElementById("vfilter").addEventListener("change",filter);
document.getElementById("reset").addEventListener("click",function(){{if(confirm("Clear every result and note on this device?")){{state={{}};save();apply()}}}});
document.getElementById("export").addEventListener("click",function(){{
  var lines=["Cloud PBX test results — "+new Date().toISOString().slice(0,16).replace("T"," ")];
  tests.forEach(function(t){{var s=state[t.id]||{{}};if(!s.v&&!s.n)return;
    lines.push(t.querySelector(".tid").textContent+" "+t.querySelector("h3").textContent+" — "+(s.v||"not run").toUpperCase()+(s.n?" — "+s.n:""))}});
  var txt=lines.join("\\n");
  if(navigator.clipboard&&navigator.clipboard.writeText){{navigator.clipboard.writeText(txt).then(function(){{alert("Copied "+(lines.length-1)+" result lines.")}},function(){{prompt("Copy:",txt)}})}}else{{prompt("Copy:",txt)}}
}});
apply();
}})();
</script>"""


def main():
    modules, conventions = parse()
    modules.sort(key=lambda m: m["num"])
    if not modules:
        sys.exit("no modules parsed")
    OUT_HTML.write_text(render(modules, conventions), encoding="utf-8")
    parts = ["# Cloud PBX test scripts — every audited feature\n", conventions, ""]
    for m in modules:
        parts.append(f"\n# {m['num']} {m['name']}\n")
        for s in m["sections"]:
            parts.append(f"## {s['id']} {s['feature']} — {s['status']}\n" + "\n".join(s["body"]).strip() + "\n")
    OUT_MD.write_text("\n".join(parts), encoding="utf-8")
    n = sum(len(m["sections"]) for m in modules)
    print(f"modules {len(modules)}, tests {n}, sources {[p.name for p in SRC]}, html {OUT_HTML.stat().st_size} bytes")
    for m in modules:
        print(" ", m["num"], m["name"], len(m["sections"]))


if __name__ == "__main__":
    main()
