#!/usr/bin/env python3
"""Render the feature reference as one self-contained, filterable HTML page.

Reads the same _data/modNN.py files as build_workbook.py and writes a single page
with search, per-module filtering and gap toggles. Useful when the reader cannot
easily download a workbook, and it renders long prose cells far better than a
spreadsheet cell does. Publish it as an Artifact for a link that opens anywhere.
"""
import importlib.util, json, pathlib, sys, html

HERE = pathlib.Path(__file__).parent
sys.path.insert(0, str(HERE / "_data"))
COLS = ["Module","Feature","Plain description","How it works","Structure / placement","Permissions",
        "How performance shows up","How it reports","Reporting mechanics","Charges (Dialpad)","Security",
        "Coding / API surface","Connected features","Genesys behaviour","Dialpad behaviour",
        "Industry-standard note","Sources","Confidence"]

mods = []
for p in sorted((HERE / "_data").glob("mod*.py")):
    s = importlib.util.spec_from_file_location(p.stem, p)
    m = importlib.util.module_from_spec(s); s.loader.exec_module(m)
    mods.append((m.SHEET, m.ROWS))

def nd(v): return isinstance(v, str) and v.startswith("NOT DOCUMENTED")
def partial(v): return isinstance(v, str) and "NOT DOCUMENTED" in v and not nd(v)

rows, sheets = [], []
for sheet, rs in mods:
    sheets.append(sheet)
    for n, r in enumerate(rs, 1):
        rows.append({
            "sheet": sheet, "n": n, "cells": list(r),
            "charge": "none" if nd(r[9]) else ("partial" if partial(r[9]) else "yes"),
            "gaps": sum(1 for c in r if nd(c)),
            "conf": r[17].split(".")[0].strip(),
        })

stats = {
    "rows": len(rows),
    "modules": len(sheets),
    "ndcells": sum(r["gaps"] for r in rows),
    "chargeNone": sum(1 for r in rows if r["charge"] == "none"),
    "chargePartial": sum(1 for r in rows if r["charge"] == "partial"),
}
payload = json.dumps({"cols": COLS, "sheets": sheets, "rows": rows, "stats": stats},
                     ensure_ascii=False).replace("</", "<\\/")

TPL = """<title>Cloud PBX Feature Reference</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@500;600;700&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600&family=IBM+Plex+Mono:wght@400;500&display=swap">
<style>
:root{
  --paper:#FBFBFC; --card:#FFFFFF; --sunk:#F1F3F6; --line:#DFE3EA; --line-soft:#EDF0F4;
  --ink:#161B24; --ink-2:#4A5464; --ink-3:#77808F;
  --accent:#0F5C6B; --accent-soft:#E4F0F1; --accent-ink:#0A3F49;
  --warn:#B07514; --warn-soft:#FBF0DC; --crit:#A8443F; --crit-soft:#FAE9E7;
  --shadow:0 1px 2px rgba(20,28,40,.05),0 8px 24px -16px rgba(20,28,40,.24);
}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){
  --paper:#0E1218; --card:#151B23; --sunk:#1A212B; --line:#2A3341; --line-soft:#212936;
  --ink:#E8ECF2; --ink-2:#A4AEBE; --ink-3:#7A8494;
  --accent:#6FC6D2; --accent-soft:#152A30; --accent-ink:#9FDCE4;
  --warn:#E0A94A; --warn-soft:#2E2415; --crit:#E58A83; --crit-soft:#2E1B1A;
  --shadow:0 1px 2px rgba(0,0,0,.4),0 8px 24px -16px rgba(0,0,0,.7);
}}
:root[data-theme="dark"]{
  --paper:#0E1218; --card:#151B23; --sunk:#1A212B; --line:#2A3341; --line-soft:#212936;
  --ink:#E8ECF2; --ink-2:#A4AEBE; --ink-3:#7A8494;
  --accent:#6FC6D2; --accent-soft:#152A30; --accent-ink:#9FDCE4;
  --warn:#E0A94A; --warn-soft:#2E2415; --crit:#E58A83; --crit-soft:#2E1B1A;
  --shadow:0 1px 2px rgba(0,0,0,.4),0 8px 24px -16px rgba(0,0,0,.7);
}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);
  font-family:"Source Serif 4",Georgia,serif;font-size:15px;line-height:1.55;}
h1,h2,h3,.ui{font-family:Archivo,"Helvetica Neue",Arial,sans-serif}
code,.mono{font-family:"IBM Plex Mono",ui-monospace,Menlo,monospace}
.wrap{max-width:1240px;margin:0 auto;padding:0 20px}

header{border-bottom:1px solid var(--line);background:var(--card)}
.head{display:flex;flex-wrap:wrap;gap:20px;align-items:flex-end;justify-content:space-between;padding:26px 0 20px}
h1{font-size:23px;font-weight:700;letter-spacing:-.01em;margin:0 0 4px;text-wrap:balance}
.sub{color:var(--ink-2);font-size:14px;margin:0}
.statrow{display:flex;gap:26px;flex-wrap:wrap}
.stat{display:flex;flex-direction:column;gap:1px}
.stat b{font-family:Archivo,sans-serif;font-size:21px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1.1}
.stat span{font-family:Archivo,sans-serif;font-size:10.5px;text-transform:uppercase;letter-spacing:.09em;color:var(--ink-3)}
.stat.warn b{color:var(--warn)} .stat.crit b{color:var(--crit)}

.layout{display:grid;grid-template-columns:236px minmax(0,1fr);gap:28px;padding:24px 0 64px;align-items:start}
@media(max-width:880px){.layout{grid-template-columns:1fr}}
aside{position:sticky;top:16px}
@media(max-width:880px){aside{position:static}}
.filt{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:14px;box-shadow:var(--shadow)}
.lbl{font-family:Archivo,sans-serif;font-size:10.5px;text-transform:uppercase;letter-spacing:.09em;color:var(--ink-3);margin:0 0 7px}
input[type=search]{width:100%;padding:8px 10px;border:1px solid var(--line);border-radius:6px;background:var(--sunk);
  color:var(--ink);font-family:Archivo,sans-serif;font-size:13px}
input[type=search]:focus-visible,button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.mods{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:1px}
.mods button{display:flex;justify-content:space-between;gap:8px;width:100%;text-align:left;background:none;border:0;
  padding:6px 8px;border-radius:5px;cursor:pointer;color:var(--ink-2);font-family:Archivo,sans-serif;font-size:12.5px}
.mods button:hover{background:var(--sunk);color:var(--ink)}
.mods button[aria-pressed=true]{background:var(--accent-soft);color:var(--accent-ink);font-weight:600}
.mods .ct{font-variant-numeric:tabular-nums;color:var(--ink-3);font-size:11.5px}
.toggles{display:flex;flex-direction:column;gap:6px}
.toggles label{display:flex;gap:8px;align-items:flex-start;font-family:Archivo,sans-serif;font-size:12.5px;color:var(--ink-2);cursor:pointer}
.toggles input{margin-top:3px;accent-color:var(--accent)}
hr{border:0;border-top:1px solid var(--line-soft);margin:14px 0}

.count{font-family:Archivo,sans-serif;font-size:12.5px;color:var(--ink-3);margin:0 0 10px}
.list{display:flex;flex-direction:column;gap:8px}
.row{background:var(--card);border:1px solid var(--line);border-radius:8px;overflow:hidden;box-shadow:var(--shadow)}
.row>summary{list-style:none;cursor:pointer;padding:13px 16px;display:grid;
  grid-template-columns:1fr auto;gap:6px 16px;align-items:start}
.row>summary::-webkit-details-marker{display:none}
.row>summary:hover{background:var(--sunk)}
.eyebrow{font-family:Archivo,sans-serif;font-size:10.5px;text-transform:uppercase;letter-spacing:.09em;color:var(--ink-3)}
.name{font-family:Archivo,sans-serif;font-size:15px;font-weight:600;margin:1px 0 3px;text-wrap:balance}
.desc{color:var(--ink-2);font-size:14px;margin:0;max-width:68ch}
.flags{display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end;align-self:center}
.chip{font-family:"IBM Plex Mono",monospace;font-size:10.5px;padding:2px 7px;border-radius:99px;
  border:1px solid var(--line);color:var(--ink-3);white-space:nowrap}
.chip.warn{background:var(--warn-soft);border-color:transparent;color:var(--warn)}
.chip.crit{background:var(--crit-soft);border-color:transparent;color:var(--crit)}
.body{border-top:1px solid var(--line-soft);padding:4px 16px 16px}
.fld{display:grid;grid-template-columns:168px minmax(0,1fr);gap:14px;padding:11px 0;border-bottom:1px solid var(--line-soft)}
.fld:last-child{border-bottom:0}
@media(max-width:720px){.fld{grid-template-columns:1fr;gap:3px}}
.fld dt{font-family:Archivo,sans-serif;font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:var(--ink-3);padding-top:2px}
.fld dd{margin:0;max-width:78ch;overflow-wrap:anywhere}
.fld dd.mono{font-size:12.5px;line-height:1.6;color:var(--ink-2)}
.miss{display:inline-block;font-family:"IBM Plex Mono",monospace;font-size:11.5px;
  background:var(--crit-soft);color:var(--crit);padding:1px 7px;border-radius:4px}
.empty{padding:44px 16px;text-align:center;color:var(--ink-3);font-family:Archivo,sans-serif;font-size:13.5px}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
</style>

<header><div class="wrap head">
  <div>
    <h1>Cloud PBX feature reference</h1>
    <p class="sub">138 leaf features, benchmarked against the reference products. Every claim carries a citation; gaps say so.</p>
  </div>
  <div class="statrow" id="stats"></div>
</div></header>

<div class="wrap layout">
  <aside>
    <div class="filt">
      <p class="lbl">Search</p>
      <input type="search" id="q" placeholder="feature, term, endpoint…" aria-label="Search features">
      <hr>
      <p class="lbl">Module</p>
      <ul class="mods" id="mods"></ul>
      <hr>
      <p class="lbl">Show only</p>
      <div class="toggles">
        <label><input type="checkbox" id="fCharge"> Charges not fully documented</label>
        <label><input type="checkbox" id="fGaps"> Has undocumented columns</label>
      </div>
    </div>
  </aside>
  <main>
    <p class="count" id="count"></p>
    <div class="list" id="list"></div>
  </main>
</div>

<script type="application/json" id="data">__DATA__</script>
<script>
const D = JSON.parse(document.getElementById('data').textContent);
const S = {mod:'all', q:'', charge:false, gaps:false};
const esc = s => String(s).replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const MONO = new Set([11]); // API surface column renders in the utility face

document.getElementById('stats').innerHTML = `
  <div class="stat"><b>${D.stats.rows}</b><span>features</span></div>
  <div class="stat"><b>${D.stats.modules}</b><span>modules</span></div>
  <div class="stat warn"><b>${D.stats.chargePartial}</b><span>partial price</span></div>
  <div class="stat crit"><b>${D.stats.chargeNone}</b><span>no price</span></div>
  <div class="stat"><b>${D.stats.ndcells}</b><span>cells undocumented</span></div>`;

function counts(){
  const m = {all: D.rows.length};
  D.sheets.forEach(s => m[s] = D.rows.filter(r => r.sheet === s).length);
  return m;
}
const C = counts();
document.getElementById('mods').innerHTML =
  [['all','All modules']].concat(D.sheets.map(s => [s, s.replace(/^\\d+\\s/, '')]))
   .map(([v,l]) => `<li><button data-m="${esc(v)}" aria-pressed="${v==='all'}">
     <span>${esc(l)}</span><span class="ct">${C[v]}</span></button></li>`).join('');

function match(r){
  if (S.mod !== 'all' && r.sheet !== S.mod) return false;
  if (S.charge && r.charge === 'yes') return false;
  if (S.gaps && r.gaps === 0) return false;
  if (S.q && !r.cells.join(' ').toLowerCase().includes(S.q)) return false;
  return true;
}
function render(){
  const hits = D.rows.filter(match);
  document.getElementById('count').textContent =
    `${hits.length} of ${D.rows.length} features` + (S.q ? ` matching “${S.q}”` : '');
  document.getElementById('list').innerHTML = hits.length ? hits.map(r => {
    const chips = [
      r.charge === 'none' ? '<span class="chip crit">no price</span>'
      : r.charge === 'partial' ? '<span class="chip warn">partial price</span>' : '',
      r.gaps ? `<span class="chip">${r.gaps} undocumented</span>` : '',
      `<span class="chip">${esc(r.conf)}</span>`
    ].join('');
    const fields = r.cells.map((c, i) => (i < 2) ? '' : `
      <div class="fld"><dt>${esc(D.cols[i])}</dt>
      <dd class="${MONO.has(i) ? 'mono' : ''}">${
        String(c).startsWith('NOT DOCUMENTED')
          ? `<span class="miss">${esc(c)}</span>` : esc(c)}</dd></div>`).join('');
    return `<details class="row"><summary>
        <div><p class="eyebrow">${esc(r.sheet)} · ${r.n}</p>
          <p class="name">${esc(r.cells[1])}</p>
          <p class="desc">${esc(r.cells[2])}</p></div>
        <div class="flags">${chips}</div>
      </summary><dl class="body">${fields}</dl></details>`;
  }).join('') : '<p class="empty">Nothing matches those filters.</p>';
}
document.getElementById('mods').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  S.mod = b.dataset.m;
  document.querySelectorAll('#mods button').forEach(x =>
    x.setAttribute('aria-pressed', x === b));
  render();
});
document.getElementById('q').addEventListener('input', e => {
  S.q = e.target.value.trim().toLowerCase(); render();
});
document.getElementById('fCharge').addEventListener('change', e => { S.charge = e.target.checked; render(); });
document.getElementById('fGaps').addEventListener('change', e => { S.gaps = e.target.checked; render(); });
render();
</script>
"""
out = HERE / "feature-reference-page.html"
out.write_text(TPL.replace("__DATA__", payload), encoding="utf-8")
print(f"wrote {out}  ({out.stat().st_size/1024:.0f} KB, {stats['rows']} rows)")
