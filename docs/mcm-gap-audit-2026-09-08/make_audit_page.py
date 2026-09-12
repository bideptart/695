#!/usr/bin/env python3
"""Render the gap audit as one filterable HTML page (Artifact-ready: no html/head/body tags)."""
import importlib.util, json, pathlib, collections, html
HERE = pathlib.Path(__file__).parent
KEYS = ["module","feature","status","exists","backend","switch","acted","missing","structural","gap","buildable","evidence","verified","priority","source"]
rows = []
for p in sorted((HERE/"_data").glob("aud*.py")):
    s = importlib.util.spec_from_file_location(p.stem, p); m = importlib.util.module_from_spec(s); s.loader.exec_module(m)
    for r in m.ROWS:
        rows.append(dict(zip(KEYS, r)) | {"sheet": m.SHEET})
sc = collections.Counter(r["status"] for r in rows); pc = collections.Counter(r["priority"] for r in rows)
mods = []
for r in rows:
    if r["sheet"] not in mods: mods.append(r["sheet"])
ORDER = ["WORKING","PRESENT","PARTIAL","STORED-ONLY","BROKEN","MISSING","NOT DETERMINED","AHEAD","EXCLUDED"]

PAGE = r"""<title>MCM Gap Audit</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700&family=Source+Serif+4:ital,wght@0,400;0,600;1,400&family=IBM+Plex+Mono:wght@400;500&display=swap">
<style>
:root{--bg:#F7F6F2;--ink:#1B1F1E;--muted:#5C6462;--line:#D9D6CE;--card:#FFFFFF;--accent:#0F7C74;--accent-ink:#FFFFFF;
 --working:#2E7D32;--present:#1565C0;--partial:#B07514;--stored:#8E24AA;--broken:#C62828;--missing:#6B6F6E;--nd:#6D4C41;--ahead:#00695C;--excluded:#455A64;--chipbg:#ECEAE3}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){--bg:#15181A;--ink:#ECEAE3;--muted:#A3ABA8;--line:#2E3436;--card:#1D2224;--accent:#3FB8AE;--accent-ink:#0B1414;
 --working:#66BB6A;--present:#64B5F6;--partial:#FFB74D;--stored:#CE93D8;--broken:#EF5350;--missing:#A3ABA8;--nd:#BCAAA4;--ahead:#4DB6AC;--excluded:#90A4AE;--chipbg:#262C2E}}
:root[data-theme="dark"]{--bg:#15181A;--ink:#ECEAE3;--muted:#A3ABA8;--line:#2E3436;--card:#1D2224;--accent:#3FB8AE;--accent-ink:#0B1414;
 --working:#66BB6A;--present:#64B5F6;--partial:#FFB74D;--stored:#CE93D8;--broken:#EF5350;--missing:#A3ABA8;--nd:#BCAAA4;--ahead:#4DB6AC;--excluded:#90A4AE;--chipbg:#262C2E}
body{background:var(--bg);color:var(--ink);font-family:Archivo,system-ui,sans-serif;font-size:14px;line-height:1.45}
.wrap{max-width:1180px;margin:0 auto;padding:28px 20px 60px}
h1{font-family:'Source Serif 4',Georgia,serif;font-weight:600;font-size:32px;margin:0 0 4px;text-wrap:balance}
.sub{color:var(--muted);max-width:70ch;margin:0 0 18px}
.legend{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:0 0 18px}
.legend button{all:unset;cursor:pointer;display:flex;flex-direction:column;gap:2px;padding:10px 12px;border:1px solid var(--line);border-radius:6px;background:var(--card)}
.legend button:focus-visible,.bar button:focus-visible,.bar input:focus-visible,.bar select:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.legend button.on{border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
.legend .n{font-family:'IBM Plex Mono',monospace;font-size:22px;font-weight:500;font-variant-numeric:tabular-nums}
.legend .l{font-size:11px;letter-spacing:.06em;text-transform:uppercase;font-weight:600}
.legend .d{font-size:11px;color:var(--muted)}
.bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 16px;position:sticky;top:0;background:var(--bg);padding:8px 0;z-index:2;border-bottom:1px solid var(--line)}
.bar input{flex:1 1 220px;padding:8px 10px;border:1px solid var(--line);border-radius:6px;background:var(--card);color:var(--ink);font:inherit}
.bar select,.bar button{padding:7px 10px;border:1px solid var(--line);border-radius:6px;background:var(--card);color:var(--ink);font:inherit;cursor:pointer}
.bar button.on{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}
.count{font-family:'IBM Plex Mono',monospace;color:var(--muted);font-size:12px;margin-left:auto}
.mod{font-family:'Source Serif 4',Georgia,serif;font-size:20px;font-weight:600;margin:26px 0 10px;padding-bottom:4px;border-bottom:1px solid var(--line)}
.card{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:14px 16px;margin:0 0 10px}
.card.p1{border-left:4px solid var(--broken)}
.head{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:baseline;margin-bottom:8px}
.head h3{margin:0;font-size:16px;font-weight:600}
.pill{font-size:11px;font-weight:700;letter-spacing:.05em;padding:2px 8px;border-radius:999px;color:#fff}
.prio{font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--muted)}
.prio b{color:var(--ink)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:8px 18px;margin:0}
.grid div{font-size:13px}
.grid dt{font-size:10.5px;letter-spacing:.07em;text-transform:uppercase;color:var(--muted);font-weight:600;margin:0 0 2px}
.grid dd{margin:0}
.ev{grid-column:1/-1;font-family:'IBM Plex Mono',monospace;font-size:12px;color:var(--muted);border-top:1px dashed var(--line);padding-top:6px}
.ev b{color:var(--ink);font-weight:500}
.chip{display:inline-block;background:var(--chipbg);border-radius:4px;padding:1px 6px;font-size:11px;margin-right:6px}
.empty{color:var(--muted);padding:30px;text-align:center}
</style>
<div class="wrap">
<h1>MCM Gap Audit</h1>
<p class="sub">Every row of the 138-feature reference checked against what MCM actually does today (8 September 2026), plus five things MCM has that the references lack. Each card names the check that was run and what it returned. Click a status to filter; the red bar marks priority 1.</p>
<div class="legend" id="legend"></div>
<div class="bar">
 <input id="q" type="search" placeholder="Search feature, evidence, path…" aria-label="Search">
 <select id="mod" aria-label="Module"><option value="">All modules</option>__MODOPTS__</select>
 <select id="prio" aria-label="Priority"><option value="">Any priority</option><option value="1">Priority 1</option><option value="2">Priority 2</option><option value="3">Priority 3</option></select>
 <button id="issues" type="button">Issues only (broken · structural · P1)</button>
 <span class="count" id="count"></span>
</div>
<div id="out"></div>
</div>
<script>
const ROWS=__DATA__;
const COL={"WORKING":"var(--working)","PRESENT":"var(--present)","PARTIAL":"var(--partial)","STORED-ONLY":"var(--stored)","BROKEN":"var(--broken)","MISSING":"var(--missing)","NOT DETERMINED":"var(--nd)","AHEAD":"var(--ahead)","EXCLUDED":"var(--excluded)"};
const DESC={"WORKING":"proven by a live test","PRESENT":"exists, not exercised end to end","PARTIAL":"works, materially weaker","STORED-ONLY":"saves; nothing acts on it","BROKEN":"exists and is defective","MISSING":"searched with a control; absent","NOT DETERMINED":"could not establish this pass","AHEAD":"MCM has it; references do not","EXCLUDED":"owner: out of scope for now"};
const ORDER=__ORDER__, COUNTS=__COUNTS__;
let status=new Set(), issues=false;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const legend=document.getElementById('legend');
ORDER.forEach(s=>{const b=document.createElement('button');b.type='button';
 b.innerHTML=`<span class="n" style="color:${COL[s]}">${COUNTS[s]||0}</span><span class="l" style="color:${COL[s]}">${s}</span><span class="d">${DESC[s]}</span>`;
 b.onclick=()=>{status.has(s)?status.delete(s):status.add(s);b.classList.toggle('on');render();};legend.appendChild(b);});
const q=document.getElementById('q'),mod=document.getElementById('mod'),prio=document.getElementById('prio'),ib=document.getElementById('issues');
[q,mod,prio].forEach(e=>e.addEventListener('input',render)); ib.onclick=()=>{issues=!issues;ib.classList.toggle('on');render();};
function cell(k,v){return v&&v!=="—"?`<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`:'';}
function render(){
 const t=q.value.trim().toLowerCase();
 const rows=ROWS.filter(r=>(!status.size||status.has(r.status))&&(!mod.value||r.sheet===mod.value)&&(!prio.value||String(r.priority)===prio.value)
  &&(!issues||r.status==="BROKEN"||r.priority===1||/STRUCTURAL|SECURITY|REGULATORY|COMPLIANCE/.test(r.structural))
  &&(!t||Object.values(r).join(' ').toLowerCase().includes(t)));
 document.getElementById('count').textContent=rows.length+' of '+ROWS.length+' rows';
 let h='',cur='';
 rows.forEach(r=>{if(r.sheet!==cur){cur=r.sheet;h+=`<h2 class="mod">${esc(cur)}</h2>`;}
  h+=`<article class="card ${r.priority===1?'p1':''}"><div class="head"><h3>${esc(r.feature)}</h3><span class="pill" style="background:${COL[r.status]}">${r.status}</span><span class="prio">priority <b>${r.priority}</b> · ${esc(r.verified)} · ${esc(r.gap)}</span></div>
  <dl class="grid">${cell('What exists in MCM',r.exists)}${cell('Backend / API',r.backend)}${cell('Switch enforcement',r.switch)}${cell('Acted on?',r.acted)}${cell('Missing vs reference',r.missing)}${cell('Structural / error notes',r.structural)}${cell('Buildable now',r.buildable)}
  <div class="ev"><b>Evidence:</b> ${esc(r.evidence)}<br><span class="chip">source</span>${esc(r.source)}</div></dl></article>`;});
 document.getElementById('out').innerHTML=h||'<p class="empty">Nothing matches.</p>';
}
render();
</script>
"""
page = PAGE.replace("__MODOPTS__", "".join(f'<option value="{html.escape(m)}">{html.escape(m)}</option>' for m in mods))
page = page.replace("__DATA__", json.dumps(rows, ensure_ascii=False)).replace("__ORDER__", json.dumps(ORDER)).replace("__COUNTS__", json.dumps(sc))
out = HERE / "mcm-gap-audit-page.html"; out.write_text(page)
print("wrote", out, out.stat().st_size, "bytes")
print("status:", dict(sc)); print("priority:", dict(sorted(pc.items()))); print("rows:", len(rows))
