#!/usr/bin/env python3
"""Render the routing comparison (rows.py) into one self-contained HTML page and an xlsx."""
import html, json, importlib.util, sys, os
here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("rows", os.path.join(here, "rows.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
ROWS, MODULES, SUMMARY = m.ROWS, m.MODULES, m.SUMMARY
STATES = ["proven","built","partial","screen-only","missing","unknown"]
STATE_LABEL = {"proven":"Proven live","built":"Built, untested","partial":"Partial","screen-only":"Screen only","missing":"Missing","unknown":"Not verified"}
def esc(s): return html.escape(str(s or ""))
counts = {s: sum(1 for r in ROWS if r["ours_state"]==s) for s in STATES}
p1 = [r for r in ROWS if r["priority"]==1]
sections = []
for code, name in MODULES:
    rows = [r for r in ROWS if r["module"]==code]
    if not rows: continue
    trs = []
    for r in rows:
        trs.append(f"""
<tr class="row" data-state="{r['ours_state']}" data-pri="{r['priority']}" data-text="{esc((r['feature']+' '+r['dialpad']+' '+r['genesys']+' '+r['ours']+' '+r['gap']).lower())}">
  <td class="feat"><div class="fname">{esc(r['feature'])}</div><div class="pri p{r['priority']}">{['','Fix first','Next','Later'][r['priority']]}</div></td>
  <td class="ref"><div class="vendor">Dialpad</div>{esc(r['dialpad'])}</td>
  <td class="ref"><div class="vendor">Genesys</div>{esc(r['genesys'])}</td>
  <td class="ours"><span class="pill s-{r['ours_state']}">{STATE_LABEL[r['ours_state']]}</span><div>{esc(r['ours'])}</div></td>
  <td class="gap">{esc(r['gap'])}<details><summary>Sources · {esc(r['confidence'])}</summary><div class="src">{esc(r['sources'])}</div></details></td>
</tr>""")
    sections.append(f"""<section id="mod-{code}"><h2><span class="mcode">{code}</span>{esc(name)}<span class="mcount">{len(rows)} rows</span></h2>
<div class="tablewrap"><table><thead><tr><th>Feature</th><th>Dialpad</th><th>Genesys</th><th>Ours, verified</th><th>Gap and what to do</th></tr></thead><tbody>{''.join(trs)}</tbody></table></div></section>""")
nav = "".join(f'<a href="#mod-{c}">{c} · {esc(n)}</a>' for c, n in MODULES if any(r["module"]==c for r in ROWS))
pills = "".join(f'<button class="f s-{s}" data-f="{s}">{STATE_LABEL[s]} <b>{counts[s]}</b></button>' for s in STATES)
summary_html = "".join(f"<li><b>{esc(t)}</b> {esc(b)}</li>" for t, b in SUMMARY["headline"])
ahead_html = "".join(f"<li>{esc(x)}</li>" for x in SUMMARY["ahead"])
page = f"""<title>Routing Parity Audit</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Serif:wght@500;600&family=IBM+Plex+Mono:wght@400;500&display=swap">
<style>
:root{{--bg:#f7f6f2;--ink:#1d2126;--muted:#5b6470;--line:#d9d6cd;--card:#ffffff;--accent:#0f5d7a;--accent-ink:#ffffff;
 --proven:#1f7a4d;--built:#2b6cb0;--partial:#b7791f;--screen:#a05a2c;--missing:#b23a3a;--unknown:#6b7280;--soft:#eeece5;}}
@media (prefers-color-scheme: dark){{:root:not([data-theme="light"]){{--bg:#151719;--ink:#e8e6e0;--muted:#a3a89f;--line:#33373c;--card:#1d2023;--accent:#6fb7d3;--accent-ink:#0b1a20;--soft:#24282c;}}}}
:root[data-theme="dark"]{{--bg:#151719;--ink:#e8e6e0;--muted:#a3a89f;--line:#33373c;--card:#1d2023;--accent:#6fb7d3;--accent-ink:#0b1a20;--soft:#24282c;}}
body{{background:var(--bg);color:var(--ink);font-family:"IBM Plex Sans",system-ui,sans-serif;line-height:1.45;font-size:14px}}
.wrap{{max-width:1500px;margin:0 auto;padding:28px 24px 80px}}
h1{{font-family:"IBM Plex Serif",Georgia,serif;font-size:30px;margin:0 0 6px;text-wrap:balance}}
.sub{{color:var(--muted);max-width:70ch;margin:0 0 18px}}
.kpis{{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:14px 0 20px}}
.kpi{{background:var(--card);border:1px solid var(--line);padding:12px 14px}}
.kpi .n{{font-size:26px;font-weight:600;font-variant-numeric:tabular-nums;line-height:1}}
.kpi .l{{color:var(--muted);font-size:12px;letter-spacing:.04em;text-transform:uppercase;margin-top:6px}}
.summary{{background:var(--card);border:1px solid var(--line);padding:18px 22px;margin:0 0 22px}}
.summary h3{{margin:0 0 8px;font-size:15px}} .summary ol,.summary ul{{margin:0 0 12px 20px;padding:0}} .summary li{{margin:5px 0;max-width:110ch}}
.toolbar{{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 14px;position:sticky;top:0;background:var(--bg);padding:10px 0;z-index:3;border-bottom:1px solid var(--line)}}
.toolbar input{{flex:1;min-width:220px;padding:8px 10px;border:1px solid var(--line);background:var(--card);color:var(--ink);font:inherit}}
button.f{{border:1px solid var(--line);background:var(--card);color:var(--ink);padding:5px 10px;cursor:pointer;font:inherit;font-size:12px;border-left:4px solid var(--c)}}
button.f.on{{background:var(--soft);outline:2px solid var(--accent)}}
button.f b{{font-variant-numeric:tabular-nums;margin-left:4px}}
.s-proven{{--c:var(--proven)}}.s-built{{--c:var(--built)}}.s-partial{{--c:var(--partial)}}.s-screen-only{{--c:var(--screen)}}.s-missing{{--c:var(--missing)}}.s-unknown{{--c:var(--unknown)}}
nav.mods{{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 20px}} nav.mods a{{font-size:12px;color:var(--accent);text-decoration:none;border:1px solid var(--line);padding:3px 8px;background:var(--card)}}
section{{margin:0 0 34px}} h2{{font-family:"IBM Plex Serif",Georgia,serif;font-size:20px;margin:0 0 10px;display:flex;align-items:baseline;gap:10px}}
.mcode{{font-family:"IBM Plex Mono",monospace;color:var(--accent);font-size:14px}} .mcount{{color:var(--muted);font-size:12px;font-weight:400;margin-left:auto}}
.tablewrap{{overflow-x:auto;border:1px solid var(--line);background:var(--card)}}
table{{border-collapse:collapse;width:100%;min-width:1100px}} th{{text-align:left;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);padding:8px 10px;border-bottom:1px solid var(--line);background:var(--soft)}}
td{{padding:10px;border-bottom:1px solid var(--line);vertical-align:top;font-size:13px}}
td.feat{{width:150px}} .fname{{font-weight:600}} td.ref{{width:24%}} td.ours{{width:22%}} td.gap{{width:22%}}
.vendor{{font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin-bottom:3px}}
.pill{{display:inline-block;font-size:11px;font-weight:600;padding:2px 8px;border-radius:2px;color:#fff;background:var(--c);margin-bottom:5px}}
.pri{{font-size:11px;margin-top:6px;color:var(--muted)}} .pri.p1{{color:var(--missing);font-weight:600}} .pri.p2{{color:var(--partial)}}
details{{margin-top:6px}} summary{{cursor:pointer;font-size:11px;color:var(--muted)}} .src{{font-family:"IBM Plex Mono",monospace;font-size:11px;color:var(--muted);white-space:pre-wrap;margin-top:4px}}
tr.hide{{display:none}} .legend{{color:var(--muted);font-size:12px;margin:0 0 10px;max-width:120ch}}
</style>
<div class="wrap">
<h1>Routing Parity Audit</h1>
<p class="sub">How the two reference platforms route, ring and hand off calls, feature by feature, next to what our switch verifiably does today. {len(ROWS)} rows across {len([c for c,_ in MODULES if any(r['module']==c for r in ROWS)])} modules. "Ours" is what the code and live tests show, not what the screens promise.</p>
<div class="kpis">
<div class="kpi"><div class="n">{len(ROWS)}</div><div class="l">Features compared</div></div>
<div class="kpi"><div class="n">{counts['proven']}</div><div class="l">Proven on the live switch</div></div>
<div class="kpi"><div class="n">{counts['built']}</div><div class="l">Built, not yet exercised</div></div>
<div class="kpi"><div class="n">{counts['partial']+counts['screen-only']}</div><div class="l">Weaker than the screen says</div></div>
<div class="kpi"><div class="n">{counts['missing']}</div><div class="l">Missing outright</div></div>
<div class="kpi"><div class="n">{len(p1)}</div><div class="l">Fix-first items</div></div>
</div>
<div class="summary"><h3>What matters most, ranked by how much it changes a customer's experience</h3><ol>{summary_html}</ol>
<h3>Where we are level or ahead</h3><ul>{ahead_html}</ul>
<p class="legend"><b>Reading the states.</b> Proven live = exercised by a real call on the switch (5-8 Sep). Built = present in switch or API code, not exercised end to end. Partial = works but materially weaker than the reference. Screen only = the setting saves and nothing on the switch reads it. Missing = not built anywhere. Not verified = could not be settled from code or a test.</p></div>
<div class="toolbar"><input id="q" placeholder="Search features, behaviours, gaps"> {pills} <button class="f" data-f="pri1" style="--c:var(--missing)">Fix first only</button></div>
<nav class="mods">{nav}</nav>
{''.join(sections)}
<p class="legend">Sources: the mirrored Dialpad help centre (918 articles, read offline), the public Genesys Cloud API specification and Resource Center, and our own switch, router, queue service and API code plus the call tests of 5-8 Sep. Vendor names appear only in this internal research page, never in product text.</p>
</div>
<script>
const rows=[...document.querySelectorAll('tr.row')];const q=document.getElementById('q');let state=null,pri=false;
function apply(){{const t=q.value.trim().toLowerCase();rows.forEach(r=>{{let ok=true;if(state&&r.dataset.state!==state)ok=false;if(pri&&r.dataset.pri!=='1')ok=false;if(t&&!r.dataset.text.includes(t))ok=false;r.classList.toggle('hide',!ok);}});
document.querySelectorAll('section').forEach(s=>{{s.style.display=[...s.querySelectorAll('tr.row')].some(r=>!r.classList.contains('hide'))?'':'none'}});}}
q.addEventListener('input',apply);
document.querySelectorAll('button.f').forEach(b=>b.addEventListener('click',()=>{{const f=b.dataset.f;if(f==='pri1'){{pri=!pri;b.classList.toggle('on',pri);}}else{{state=(state===f)?null:f;document.querySelectorAll('button.f').forEach(x=>{{if(x.dataset.f!=='pri1')x.classList.toggle('on',x.dataset.f===state)}});}}apply();}}));
</script>"""
open(os.path.join(here,"routing-parity-audit.html"),"w").write(page)
# xlsx
import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
wb=openpyxl.Workbook(); ws=wb.active; ws.title="Routing parity"
hdr=["Module","Feature","Dialpad","Genesys","Ours: state","Ours: evidence","Gap and action","Priority","Sources","Confidence"]
ws.append(hdr)
for c in ws[1]: c.font=Font(bold=True)
fills={"missing":"F8D7DA","partial":"FFF3CD","screen-only":"FDE2CF","proven":"D4EDDA","built":"D6E4F5","unknown":"E9ECEF"}
mname=dict(MODULES)
for r in ROWS:
    ws.append([f"{r['module']} {mname[r['module']]}",r["feature"],r["dialpad"],r["genesys"],STATE_LABEL[r["ours_state"]],r["ours"],r["gap"],r["priority"],r["sources"],r["confidence"]])
    ws.cell(row=ws.max_row,column=5).fill=PatternFill("solid",fgColor=fills[r["ours_state"]])
for col,w in zip("ABCDEFGHIJ",[18,28,55,55,16,55,55,9,45,12]): ws.column_dimensions[col].width=w
for row in ws.iter_rows(min_row=2):
    for c in row: c.alignment=Alignment(wrap_text=True,vertical="top")
ws.freeze_panes="C2"; ws.auto_filter.ref=ws.dimensions
wb.save(os.path.join(here,"routing-parity-audit.xlsx"))
print("rows",len(ROWS),"counts",counts,"p1",len(p1))
