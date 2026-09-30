#!/usr/bin/env python3
"""Render the desk-phone audit (rows.py) into one self-contained HTML page and an xlsx."""
import html, importlib.util, os
here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("rows", os.path.join(here, "rows.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
ROWS, MODULES, SUMMARY = m.ROWS, m.MODULES, m.SUMMARY
STATES = ["proven","built","partial","screen-only","missing","unknown"]
LABEL = {"proven":"Proven live","built":"Built, untested","partial":"Partial","screen-only":"Screen only","missing":"Missing","unknown":"Not verified"}
def e(s): return html.escape(str(s or ""))
counts = {s: sum(1 for r in ROWS if r["ours_state"]==s) for s in STATES}
p1 = [r for r in ROWS if r["priority"]==1]
sections=[]
for code,name in MODULES:
    rs=[r for r in ROWS if r["module"]==code]
    if not rs: continue
    trs=[]
    for r in rs:
        trs.append(f"""
<tr class="row" data-state="{r['ours_state']}" data-pri="{r['priority']}" data-text="{e((r['feature']+' '+r['dialpad']+' '+r['genesys']+' '+r['market']+' '+r['ours']+' '+r['gap']).lower())}">
  <td class="feat"><div class="fname">{e(r['feature'])}</div><div class="pri p{r['priority']}">{['','Fix first','Next','Later'][r['priority']]}</div></td>
  <td class="ref"><div class="v">Dialpad</div>{e(r['dialpad'])}</td>
  <td class="ref"><div class="v">Genesys</div>{e(r['genesys'])}</td>
  <td class="ref"><div class="v">Wider market</div>{e(r['market'])}</td>
  <td class="ours"><span class="pill s-{r['ours_state']}">{LABEL[r['ours_state']]}</span><div>{e(r['ours'])}</div></td>
  <td class="gap">{e(r['gap'])}<details><summary>Sources</summary><div class="src">{e(r['sources'])}</div></details></td>
</tr>""")
    sections.append(f"""<section id="m-{code}"><h2><span class="mc">{code}</span>{e(name)}<span class="cnt">{len(rs)} rows</span></h2>
<div class="tw"><table><thead><tr><th>Feature</th><th>Dialpad</th><th>Genesys</th><th>Wider market</th><th>Ours, verified</th><th>Gap and what to do</th></tr></thead><tbody>{''.join(trs)}</tbody></table></div></section>""")
nav="".join(f'<a href="#m-{c}">{c} · {e(n)}</a>' for c,n in MODULES if any(r["module"]==c for r in ROWS))
pills="".join(f'<button class="f s-{s}" data-f="{s}">{LABEL[s]} <b>{counts[s]}</b></button>' for s in STATES)
head="".join(f"<li><b>{e(t)}</b> {e(b)}</li>" for t,b in SUMMARY["headline"])
ahead="".join(f"<li>{e(x)}</li>" for x in SUMMARY["ahead"])
std="".join(f"<li>{e(x)}</li>" for x in SUMMARY.get("standard",[]))
page=f"""<title>Desk Phone Audit</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;600;700&family=Newsreader:opsz,wght@6..72,500;6..72,600&family=JetBrains+Mono:wght@400&display=swap">
<style>
:root{{--bg:#f5f6f8;--ink:#161a1f;--muted:#59606a;--line:#dcdfe4;--card:#fff;--accent:#1f4e79;--soft:#e9edf2;
 --proven:#1c7a4a;--built:#2b6cb0;--partial:#b06f14;--screen:#9a5320;--missing:#ad3232;--unknown:#6b7280}}
@media (prefers-color-scheme:dark){{:root:not([data-theme="light"]){{--bg:#14161a;--ink:#e7e9ec;--muted:#a2a9b2;--line:#2e333a;--card:#1c1f24;--accent:#7fb2df;--soft:#232830}}}}
:root[data-theme="dark"]{{--bg:#14161a;--ink:#e7e9ec;--muted:#a2a9b2;--line:#2e333a;--card:#1c1f24;--accent:#7fb2df;--soft:#232830}}
body{{background:var(--bg);color:var(--ink);font-family:"Inter Tight",system-ui,sans-serif;font-size:14px;line-height:1.45}}
.wrap{{max-width:1640px;margin:0 auto;padding:28px 22px 80px}}
h1{{font-family:Newsreader,Georgia,serif;font-size:32px;margin:0 0 6px;text-wrap:balance}}
.sub{{color:var(--muted);max-width:72ch;margin:0 0 18px;font-size:15px}}
.kpis{{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:14px 0 20px}}
.kpi{{background:var(--card);border:1px solid var(--line);padding:12px 14px}}
.kpi .n{{font-size:26px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1}}
.kpi .l{{color:var(--muted);font-size:12px;letter-spacing:.04em;text-transform:uppercase;margin-top:6px}}
.summary{{background:var(--card);border:1px solid var(--line);padding:18px 22px;margin:0 0 22px}}
.summary h3{{margin:0 0 8px;font-size:15px}} .summary ol,.summary ul{{margin:0 0 14px 20px;padding:0}} .summary li{{margin:5px 0;max-width:112ch}}
.toolbar{{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 14px;position:sticky;top:0;background:var(--bg);padding:10px 0;z-index:3;border-bottom:1px solid var(--line)}}
.toolbar input{{flex:1;min-width:220px;padding:8px 10px;border:1px solid var(--line);background:var(--card);color:var(--ink);font:inherit}}
button.f{{border:1px solid var(--line);background:var(--card);color:var(--ink);padding:5px 10px;cursor:pointer;font:inherit;font-size:12px;border-left:4px solid var(--c)}}
button.f.on{{background:var(--soft);outline:2px solid var(--accent)}} button.f b{{font-variant-numeric:tabular-nums;margin-left:4px}}
.s-proven{{--c:var(--proven)}}.s-built{{--c:var(--built)}}.s-partial{{--c:var(--partial)}}.s-screen-only{{--c:var(--screen)}}.s-missing{{--c:var(--missing)}}.s-unknown{{--c:var(--unknown)}}
nav.mods{{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 20px}} nav.mods a{{font-size:12px;color:var(--accent);text-decoration:none;border:1px solid var(--line);padding:3px 8px;background:var(--card)}}
section{{margin:0 0 34px}} h2{{font-family:Newsreader,Georgia,serif;font-size:21px;margin:0 0 10px;display:flex;align-items:baseline;gap:10px}}
.mc{{font-family:"JetBrains Mono",monospace;color:var(--accent);font-size:14px}} .cnt{{color:var(--muted);font-size:12px;font-weight:400;margin-left:auto}}
.tw{{overflow-x:auto;border:1px solid var(--line);background:var(--card)}}
table{{border-collapse:collapse;width:100%;min-width:1450px}}
th{{text-align:left;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);padding:8px 10px;border-bottom:1px solid var(--line);background:var(--soft)}}
td{{padding:10px;border-bottom:1px solid var(--line);vertical-align:top;font-size:13px}}
td.feat{{width:140px}} .fname{{font-weight:600}} td.ref{{width:19%}} td.ours{{width:19%}} td.gap{{width:17%}}
.v{{font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin-bottom:3px}}
.pill{{display:inline-block;font-size:11px;font-weight:600;padding:2px 8px;border-radius:2px;color:#fff;background:var(--c);margin-bottom:5px}}
.pri{{font-size:11px;margin-top:6px;color:var(--muted)}} .pri.p1{{color:var(--missing);font-weight:600}} .pri.p2{{color:var(--partial)}}
details{{margin-top:6px}} summary{{cursor:pointer;font-size:11px;color:var(--muted)}} .src{{font-family:"JetBrains Mono",monospace;font-size:11px;color:var(--muted);white-space:pre-wrap;margin-top:4px}}
tr.hide{{display:none}} .legend{{color:var(--muted);font-size:12px;margin:0 0 10px;max-width:120ch}}
</style>
<div class="wrap">
<h1>Desk Phone Audit</h1>
<p class="sub">How the reference platforms provision, secure, manage and ring physical handsets, next to what our platform verifiably does today. {len(ROWS)} features across {len([c for c,_ in MODULES if any(r['module']==c for r in ROWS)])} areas. "Ours" is what the code and live calls show, not what the screens promise.</p>
<div class="kpis">
<div class="kpi"><div class="n">{len(ROWS)}</div><div class="l">Features compared</div></div>
<div class="kpi"><div class="n">{counts['proven']}</div><div class="l">Proven on real handsets</div></div>
<div class="kpi"><div class="n">{counts['built']}</div><div class="l">Built, not yet exercised</div></div>
<div class="kpi"><div class="n">{counts['partial']+counts['screen-only']}</div><div class="l">Weaker than it looks</div></div>
<div class="kpi"><div class="n">{counts['missing']}</div><div class="l">Missing outright</div></div>
<div class="kpi"><div class="n">{len(p1)}</div><div class="l">Fix-first items</div></div>
</div>
<div class="summary"><h3>What matters most, ranked by what it costs a customer</h3><ol>{head}</ol>
<h3>Where we are level or ahead</h3><ul>{ahead}</ul>
<h3>What is genuinely industry standard</h3><ul>{std}</ul>
<p class="legend"><b>Reading the states.</b> Proven live = exercised on a real handset or a real call this week. Built = present in code, not exercised end to end. Partial = works but materially weaker than the references. Screen only = the setting saves and nothing acts on it. Missing = not built anywhere.</p></div>
<div class="toolbar"><input id="q" placeholder="Search features, behaviours, gaps"> {pills} <button class="f" data-f="pri1" style="--c:var(--missing)">Fix first only</button></div>
<nav class="mods">{nav}</nav>
{''.join(sections)}
<p class="legend">Sources: the mirrored Dialpad help centre (918 articles) and its public API specification; the Genesys Cloud public API specification and Resource Center; the published documentation of RingCentral, Zoom Phone, 8x8, Webex Calling and NetSapiens, plus the handset vendors' own redirection services; and our own device service, provisioning service, switch configuration and the call tests of 7-8 September 2026. Vendor names appear only in this internal research page, never in product text.</p>
</div>
<script>
const rows=[...document.querySelectorAll('tr.row')];const q=document.getElementById('q');let state=null,pri=false;
function apply(){{const t=q.value.trim().toLowerCase();rows.forEach(r=>{{let ok=true;if(state&&r.dataset.state!==state)ok=false;if(pri&&r.dataset.pri!=='1')ok=false;if(t&&!r.dataset.text.includes(t))ok=false;r.classList.toggle('hide',!ok);}});
document.querySelectorAll('section').forEach(s=>{{s.style.display=[...s.querySelectorAll('tr.row')].some(r=>!r.classList.contains('hide'))?'':'none'}});}}
q.addEventListener('input',apply);
document.querySelectorAll('button.f').forEach(b=>b.addEventListener('click',()=>{{const f=b.dataset.f;if(f==='pri1'){{pri=!pri;b.classList.toggle('on',pri);}}else{{state=(state===f)?null:f;document.querySelectorAll('button.f').forEach(x=>{{if(x.dataset.f!=='pri1')x.classList.toggle('on',x.dataset.f===state)}});}}apply();}}));
</script>"""
open(os.path.join(here,"desk-phone-audit.html"),"w").write(page)
import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
wb=openpyxl.Workbook(); ws=wb.active; ws.title="Desk phones"
ws.append(["Area","Feature","Dialpad","Genesys","Wider market","Ours: state","Ours: evidence","Gap and action","Priority","Sources"])
for c in ws[1]: c.font=Font(bold=True)
fills={"missing":"F8D7DA","partial":"FFF3CD","screen-only":"FDE2CF","proven":"D4EDDA","built":"D6E4F5","unknown":"E9ECEF"}
mn=dict(MODULES)
for r in ROWS:
    ws.append([f"{r['module']} {mn[r['module']]}",r["feature"],r["dialpad"],r["genesys"],r["market"],LABEL[r["ours_state"]],r["ours"],r["gap"],r["priority"],r["sources"]])
    ws.cell(row=ws.max_row,column=6).fill=PatternFill("solid",fgColor=fills[r["ours_state"]])
for col,w in zip("ABCDEFGHIJ",[22,28,52,52,52,16,52,50,9,42]): ws.column_dimensions[col].width=w
for row in ws.iter_rows(min_row=2):
    for c in row: c.alignment=Alignment(wrap_text=True,vertical="top")
ws.freeze_panes="C2"; ws.auto_filter.ref=ws.dimensions
wb.save(os.path.join(here,"desk-phone-audit.xlsx"))
print("rows",len(ROWS),"counts",counts,"fix-first",len(p1))
