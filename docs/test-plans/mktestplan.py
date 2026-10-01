#!/usr/bin/env python3
# Builds a shared test-plan page from a JSON case list.
import json, sys, html

src, out, title, subtitle, eyebrow, plan = sys.argv[1:7]
data = json.load(open(src))
groups = data["groups"]
ncase = sum(len(g["cases"]) for g in groups)

TPL = r"""<title>__TITLE__</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=IBM+Plex+Mono:wght@400;500;600&display=swap">
<style>
:root{
 --bg:#f4f6fb; --surface:#fff; --surface-2:#f7f9fc; --sunken:#eef1f7;
 --ink:#0f172a; --ink-2:#334155; --ink-3:#64748b; --line:#e2e8f0; --line-2:#eef2f7; --line-strong:#cbd5e1;
 --accent:#4f46e5; --accent-bg:#eef0ff; --accent-ink:#fff;
 --ok:#0f766e; --ok-bg:#e2f5f1; --bad:#d32f2f; --bad-bg:#fde9e9; --warn:#b45309; --warn-bg:#fdf1de; --info:#0e7490; --info-bg:#dcf1f7;
 --r:14px; --r-lg:18px; --shadow-sm:0 1px 2px rgba(15,23,42,.05); --shadow:0 6px 20px rgba(15,23,42,.08); --shadow-lg:0 16px 40px rgba(15,23,42,.18);
}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){
 --bg:#0b1120; --surface:#111827; --surface-2:#16202f; --sunken:#1b2537;
 --ink:#e8eef8; --ink-2:#c3cee0; --ink-3:#94a3b8; --line:#243044; --line-2:#1c2739; --line-strong:#33415a;
 --accent:#818cf8; --accent-bg:#1e2547; --accent-ink:#0b1120;
 --ok:#34d399; --ok-bg:#0f2f2a; --bad:#f87171; --bad-bg:#361618; --warn:#fbbf24; --warn-bg:#3a2a10; --info:#38bdf8; --info-bg:#0d2a3a;
 --shadow:0 6px 20px rgba(0,0,0,.4); --shadow-lg:0 16px 40px rgba(0,0,0,.5);
}}
:root[data-theme="dark"]{
 --bg:#0b1120; --surface:#111827; --surface-2:#16202f; --sunken:#1b2537;
 --ink:#e8eef8; --ink-2:#c3cee0; --ink-3:#94a3b8; --line:#243044; --line-2:#1c2739; --line-strong:#33415a;
 --accent:#818cf8; --accent-bg:#1e2547; --accent-ink:#0b1120;
 --ok:#34d399; --ok-bg:#0f2f2a; --bad:#f87171; --bad-bg:#361618; --warn:#fbbf24; --warn-bg:#3a2a10; --info:#38bdf8; --info-bg:#0d2a3a;
 --shadow:0 6px 20px rgba(0,0,0,.4); --shadow-lg:0 16px 40px rgba(0,0,0,.5);
}
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0;background:var(--bg);color:var(--ink);font-family:'Plus Jakarta Sans',system-ui,-apple-system,'Segoe UI',sans-serif;font-size:14px;line-height:1.5;-webkit-font-smoothing:antialiased}
.mono{font-family:'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:tabular-nums}
.wrap{max-width:1120px;margin:0 auto;padding:16px;padding-block:20px}
a{color:var(--accent)}
h1{font-size:26px;font-weight:800;letter-spacing:-.02em;margin:4px 0 6px;text-wrap:balance}
h2{font-size:17px;font-weight:800;margin:0}
.eyebrow{font-size:11px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--accent)}
.lead{color:var(--ink-2);margin:0;max-width:70ch}
.topbar{position:sticky;top:env(safe-area-inset-top,0px);z-index:30;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(8px);border-bottom:1px solid var(--line);margin-bottom:14px}
.topbar .in{max-width:1120px;margin:0 auto;padding:10px 16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.brand{font-weight:800;display:flex;align-items:center;gap:8px}
.dot{width:9px;height:9px;border-radius:99px;background:var(--accent)}
.grow{flex:1 1 auto}
.btn{display:inline-flex;align-items:center;gap:7px;border:1px solid var(--line-strong);background:var(--surface);color:var(--ink);border-radius:10px;padding:8px 13px;font:inherit;font-size:13px;font-weight:700;cursor:pointer}
.btn:hover{border-color:var(--accent);color:var(--accent)}
.btn.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
.btn.primary:hover{opacity:.92;color:var(--accent-ink)}
.btn:focus-visible,input:focus-visible,textarea:focus-visible,select:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
input[type=text],textarea,select{font:inherit;font-size:13px;color:var(--ink);background:var(--surface);border:1px solid var(--line-strong);border-radius:10px;padding:8px 11px;width:100%}
textarea{resize:vertical;min-height:62px;line-height:1.45}
.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg);box-shadow:var(--shadow-sm)}
.hero{padding:18px 20px;margin-bottom:14px}
.kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin:14px 0}
.kpi{background:var(--surface);border:1px solid var(--line);border-radius:var(--r);padding:11px 13px;box-shadow:var(--shadow-sm)}
.kpi b{display:block;font-size:22px;font-weight:800;letter-spacing:-.01em}
.kpi span{font-size:10.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--ink-3)}
.kpi.ok b{color:var(--ok)} .kpi.bad b{color:var(--bad)} .kpi.warn b{color:var(--warn)}
.progress{height:10px;border-radius:99px;background:var(--sunken);overflow:hidden;display:flex;margin-top:12px}
.progress i{display:block;height:100%}
.progress .p{background:var(--ok)} .progress .f{background:var(--bad)} .progress .b{background:var(--warn)}
.sections{display:flex;gap:7px;flex-wrap:wrap;margin-top:13px}
.sections button{display:inline-flex;align-items:center;gap:7px;border:1px solid var(--line-strong);background:var(--surface);border-radius:99px;padding:7px 14px;font:inherit;font-size:12.5px;font-weight:700;color:var(--ink-2);cursor:pointer}
.sections button:hover{border-color:var(--accent);color:var(--accent)}
.sections button[aria-pressed="true"]{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
.sections button i{font-style:normal;font-size:11.5px;font-weight:600;opacity:.75;font-variant-numeric:tabular-nums}
.toolbar{display:flex;gap:9px;align-items:center;flex-wrap:wrap;margin:14px 0}
.seg{display:flex;gap:3px;background:var(--sunken);border-radius:11px;padding:3px}
.seg button{border:0;background:transparent;border-radius:9px;padding:7px 11px;font:inherit;font-size:12.5px;font-weight:700;color:var(--ink-2);cursor:pointer}
.seg button[aria-pressed="true"]{background:var(--surface);color:var(--ink);box-shadow:var(--shadow-sm)}
.search{flex:1 1 220px;max-width:340px}
.who{display:flex;align-items:center;gap:7px;flex:0 1 250px}
.who label{font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-3);white-space:nowrap}
.group{margin:18px 0 0}
.ghead{display:flex;align-items:baseline;gap:10px;margin:0 0 9px;flex-wrap:wrap}
.ghead .gid{font-size:11px;font-weight:800;letter-spacing:.08em;color:var(--ink-3)}
.ghead .gcount{font-size:12px;color:var(--ink-3)}
.case{border:1px solid var(--line);border-radius:var(--r);background:var(--surface);margin-bottom:9px;box-shadow:var(--shadow-sm);overflow:hidden}
.case.s-pass{border-left:4px solid var(--ok)} .case.s-fail{border-left:4px solid var(--bad)} .case.s-block{border-left:4px solid var(--warn)}
.chead{display:flex;gap:11px;align-items:flex-start;padding:12px 14px;cursor:pointer;list-style:none}
.chead::-webkit-details-marker{display:none}
.cid{font-family:'IBM Plex Mono',monospace;font-size:11.5px;font-weight:600;color:var(--ink-3);padding-top:2px;flex:none;min-width:58px}
.ctitle{font-weight:700;flex:1 1 auto;min-width:0}
.cwhere{display:block;font-weight:500;font-size:12px;color:var(--ink-3);margin-top:2px}
.pill{display:inline-flex;align-items:center;gap:5px;border-radius:99px;padding:3px 10px;font-size:11.5px;font-weight:800;white-space:nowrap}
.pill.new{background:var(--sunken);color:var(--ink-3)}
.pill.pass{background:var(--ok-bg);color:var(--ok)} .pill.fail{background:var(--bad-bg);color:var(--bad)}
.pill.block{background:var(--warn-bg);color:var(--warn)}
.pill.known{background:var(--warn-bg);color:var(--warn)}
.copywrap{position:relative;display:inline-flex}
.cmenu{position:absolute;top:42px;right:0;z-index:40;min-width:210px;padding:6px;display:flex;flex-direction:column;gap:2px;background:var(--surface);border:1px solid var(--line);border-radius:12px;box-shadow:var(--shadow-lg)}
.cmi{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;padding:9px 11px;border:0;border-radius:8px;background:transparent;font:inherit;font-size:13px;font-weight:700;color:var(--ink);text-align:left;cursor:pointer;white-space:nowrap}
.cmi:hover,.cmi:focus-visible{background:var(--surface-2)}
.cmi-s{font-size:12px;font-weight:600;color:var(--ink-3);font-variant-numeric:tabular-nums}
.cbtn{border:1px solid var(--line-strong);background:var(--surface);border-radius:8px;padding:3px 9px;font:inherit;font-size:11.5px;font-weight:700;color:var(--ink-3);cursor:pointer;white-space:nowrap}
.cbtn:hover{border-color:var(--accent);color:var(--accent)}
.cbody{padding:0 14px 14px;border-top:1px solid var(--line-2);margin-top:2px;padding-top:12px;display:grid;grid-template-columns:1fr 1fr;gap:14px}
.lbl{font-size:10.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--ink-3);margin-bottom:5px}
ol.steps{margin:0;padding-left:19px} ol.steps li{margin-bottom:4px}
.expect{background:var(--ok-bg);color:var(--ok);border-radius:10px;padding:9px 11px;font-weight:600}
.knownbox{background:var(--warn-bg);color:var(--warn);border-radius:10px;padding:9px 11px;margin-top:9px;font-size:12.5px;font-weight:600}
.statusrow{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}
.sbtn{border:1px solid var(--line-strong);background:var(--surface);border-radius:10px;padding:7px 12px;font:inherit;font-size:12.5px;font-weight:700;color:var(--ink-2);cursor:pointer}
.sbtn[aria-pressed="true"]{color:var(--accent-ink)}
.sbtn.pass[aria-pressed="true"]{background:var(--ok);border-color:var(--ok);color:#fff}
.sbtn.fail[aria-pressed="true"]{background:var(--bad);border-color:var(--bad);color:#fff}
.sbtn.block[aria-pressed="true"]{background:var(--warn);border-color:var(--warn);color:#fff}
.sbtn.clear[aria-pressed="true"]{background:var(--ink-3);border-color:var(--ink-3);color:#fff}
.meta{font-size:11.5px;color:var(--ink-3);margin-top:7px}
.shots{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
.shot{position:relative;width:88px;height:66px;border-radius:9px;overflow:hidden;border:1px solid var(--line);background:var(--sunken);cursor:zoom-in}
.shot img{width:100%;height:100%;object-fit:cover;display:block}
.shot button{position:absolute;top:2px;right:2px;width:19px;height:19px;border-radius:99px;border:0;background:rgba(15,23,42,.72);color:#fff;font-size:12px;line-height:1;cursor:pointer;display:grid;place-items:center}
.upload{display:inline-flex;align-items:center;gap:7px;border:1px dashed var(--line-strong);border-radius:10px;padding:7px 12px;font-size:12.5px;font-weight:700;color:var(--ink-2);cursor:pointer;background:var(--surface-2)}
.upload:hover{border-color:var(--accent);color:var(--accent)}
.upload input{display:none}
.note{font-size:12.5px;color:var(--ink-3)}
.banner{border-radius:var(--r);padding:11px 14px;margin-bottom:12px;font-weight:600;font-size:13px}
.banner.info{background:var(--info-bg);color:var(--info)}
.banner.warn{background:var(--warn-bg);color:var(--warn)}
.lightbox{position:fixed;inset:0;z-index:90;background:rgba(15,23,42,.82);display:grid;place-items:center;padding:24px}
.lightbox img{max-width:100%;max-height:86vh;border-radius:12px;box-shadow:var(--shadow-lg)}
.lightbox .close{position:absolute;top:16px;right:16px}
.toast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);background:var(--ink);color:var(--bg);padding:10px 16px;border-radius:99px;font-weight:700;font-size:13px;box-shadow:var(--shadow-lg);z-index:95}
.jump{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0 0}
.jump a{font-size:12px;font-weight:700;text-decoration:none;background:var(--sunken);color:var(--ink-2);border-radius:99px;padding:5px 11px}
.jump a:hover{background:var(--accent-bg);color:var(--accent)}
@media (max-width:860px){.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.cbody{grid-template-columns:1fr}}
@media print{.topbar,.toolbar,.upload,.sbtn,.jump,.shot button,.cbtn,.cmenu{display:none!important}.case{break-inside:avoid}.cbody{display:block}}
</style>
<div class="topbar"><div class="in">
 <div class="brand"><span class="dot"></span>__TITLE__</div>
 <span class="grow"></span>
 <div class="who"><label for="tester">Tester</label><input type="text" id="tester" placeholder="Your name"></div>
 <div class="copywrap"><button class="btn" id="copybtn" aria-haspopup="true" aria-expanded="false" title="Copy test cases as text">Copy</button>
  <div class="cmenu" id="cmenu" hidden>
   <button class="cmi" data-copy-mode="all">Copy all<span class="cmi-s" id="cnt-all"></span></button>
   <button class="cmi" data-copy-mode="tested">Copy tested<span class="cmi-s" id="cnt-tested"></span></button>
  </div></div>
 <button class="btn" id="print">Print</button>
 <button class="btn" id="theme">Dark</button>
</div></div>

<div class="wrap">
 <div class="card hero">
  <div class="eyebrow">__EYEBROW__</div>
  <h1>__TITLE__</h1>
  <p class="lead">__SUBTITLE__</p>
  <div class="sections" id="sections" hidden></div>
  <div class="progress" id="bar"><i class="p" style="width:0"></i><i class="f" style="width:0"></i><i class="b" style="width:0"></i></div>
  <div class="kpis">
   <div class="kpi"><span>Test cases</span><b id="k-all">__NCASE__</b></div>
   <div class="kpi ok"><span>Passed</span><b id="k-pass">0</b></div>
   <div class="kpi bad"><span>Failed</span><b id="k-fail">0</b></div>
   <div class="kpi warn"><span>Blocked</span><b id="k-block">0</b></div>
   <div class="kpi"><span>Not run</span><b id="k-new">__NCASE__</b></div>
  </div>
  <div class="jump" id="jump"></div>
 </div>

 <div id="sync" class="banner info">Connecting to shared results…</div>

 <div class="toolbar">
  <div class="seg" id="filter">
   <button data-f="all" aria-pressed="true">All</button>
   <button data-f="new" aria-pressed="false">Not run</button>
   <button data-f="pass" aria-pressed="false">Passed</button>
   <button data-f="fail" aria-pressed="false">Failed</button>
   <button data-f="block" aria-pressed="false">Blocked</button>
   <button data-f="known" aria-pressed="false">Known issues</button>
  </div>
  <div class="search"><input type="text" id="q" placeholder="Search test cases…"></div>
  <button class="btn" id="expand">Open all</button>
 </div>

 <div id="list"></div>
 <p class="note" style="margin:22px 0 8px">Every result, note and picture is saved for everyone who opens this page. Nothing here changes the live system.</p>
</div>
<script>
const GROUPS = __DATA__;
const PLAN = '__PLAN__';
const API = (location.protocol === 'http:' || location.protocol === 'https:') ? '/reports-api' : 'https://unified.mycountrymobile.com/reports-api';
const CASES = GROUPS.flatMap(g => g.cases.map(c => ({...c, gid: g.id, gname: g.name, section: g.section || ''})));
const S = { res:{}, shots:{}, filter:'all', q:'', open:new Set(), who:'', rev:-1, online:false, busy:0, section:'all' };
const SECTIONS = [...new Set(GROUPS.map(g=>g.section).filter(Boolean))];
const inSection = g => S.section==='all' || g.section===S.section;

const LS = {
  get(k,d){ try{ const v=localStorage.getItem(k); return v==null?d:JSON.parse(v); }catch(e){ return d; } },
  set(k,v){ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} }
};
function banner(kind,text){ const el=document.getElementById('sync'); el.className='banner '+kind; el.innerHTML=text; }
function online(ok){
  S.online = ok;
  if (ok) banner('info','<b>Shared.</b> Every result, note and picture is saved on the server, so everyone who opens this link sees it within a few seconds, on any device. No sign-in needed.');
  else banner('warn','<b>Not connected.</b> Your changes are not being saved. Check the internet connection; this page keeps trying.');
}

async function api(path, body){
  const opt = body ? { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({plan:PLAN, ...body}) } : {};
  const r = await fetch(API + path, opt);
  if (r.status === 204) return null;
  if (!r.ok) { let m=''; try{ m=(await r.json()).error||''; }catch(e){} throw new Error(m || ('http '+r.status)); }
  return r.json();
}
function applyState(v){
  if (!v) return;
  S.rev = v.rev; S.res = v.results || {};
  S.shots = {};
  Object.entries(v.shots||{}).forEach(([id,m])=>{ (S.shots[m.caseId]=S.shots[m.caseId]||[]).push({id,...m}); });
  Object.values(S.shots).forEach(a=>a.sort((x,y)=>(x.at||'').localeCompare(y.at||'')));
  paint();
}
async function refresh(){
  if (S.busy) return;
  try { const v = await api('/state?plan='+encodeURIComponent(PLAN)+'&rev='+S.rev); if (!S.online) online(true); applyState(v); }
  catch(e){ if (S.online || S.rev===-1) online(false); }
}
async function boot(){
  S.who = LS.get('tester','') || '';
  document.getElementById('tester').value = S.who;
  await refresh();
  setInterval(()=>{ if (!document.hidden) refresh(); }, 3000);
  document.addEventListener('visibilitychange', ()=>{ if (!document.hidden) refresh(); });
  window.addEventListener('focus', refresh);
}

async function writeResult(id, patch){
  const cur = S.res[id] || {};
  S.res[id] = { status: cur.status||'new', note: cur.note||'', ...patch, by: S.who||cur.by||'', at: new Date().toISOString() };
  paint();
  S.busy++;
  try { const r = await api('/result', { id, ...patch, by: S.who }); if (r) { S.res[id] = r.result; S.rev = r.rev; } if (!S.online) online(true); paint(); }
  catch(e){ online(false); toast('Could not save: '+e.message); }
  finally { S.busy--; }
}

function shrink(file, maxPx, quality){
  return new Promise((res,rej)=>{
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = ()=>{
      const sc = Math.min(1, maxPx/Math.max(img.width,img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1,Math.round(img.width*sc)); c.height = Math.max(1,Math.round(img.height*sc));
      c.getContext('2d').drawImage(img,0,0,c.width,c.height);
      URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg',quality));
    };
    img.onerror = ()=>{ URL.revokeObjectURL(url); rej(new Error('that file is not a picture')); };
    img.src = url;
  });
}
async function addShots(caseId, files){
  for (const f of files) {
    if (!f.type.startsWith('image/')) { toast('Only pictures can be added.'); continue; }
    toast('Adding picture…');
    try {
      let full = await shrink(f, 1600, .78);
      for (let q=.66; full.length > 2600000 && q >= .3; q -= .12) full = await shrink(f, 1200, q);
      const thumb = await shrink(f, 240, .6);
      S.busy++;
      const r = await api('/shot', { caseId, full, thumb, name: f.name.slice(0,60), by: S.who });
      S.busy--;
      if (r) { S.rev = -1; await refresh(); toast('Picture added for everyone.'); }
    } catch(e){ S.busy = Math.max(0,S.busy-1); toast('Could not add that picture: '+e.message); }
  }
}
async function delShot(caseId, id){
  if (!confirm('Remove this picture for everyone?')) return;
  try { await api('/shot-delete', { id }); S.rev = -1; await refresh(); }
  catch(e){ toast('Could not remove it: '+e.message); }
}
function openShot(id, name){
  const box = document.createElement('div'); box.className='lightbox';
  box.innerHTML = '<button class="btn close">Close</button><img alt="'+esc(name||'Test picture')+'">';
  box.querySelector('img').src = API + '/img/' + encodeURIComponent(id);
  box.addEventListener('click', e=>{ if (e.target===box || e.target.classList.contains('close')) box.remove(); });
  document.body.appendChild(box);
}

const esc = s => String(s==null?'':s).replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const WORD = { pass:'Passed', fail:'Failed', block:'Blocked', new:'Not run' };
function statusOf(id){ return (S.res[id]&&S.res[id].status) || 'new'; }
function shown(c){
  if (S.section!=='all' && c.section!==S.section) return false;
  const st = statusOf(c.id);
  if (S.filter==='known' ? !c.known : (S.filter!=='all' && st!==S.filter)) return false;
  if (!S.q) return true;
  const hay = (c.id+' '+c.title+' '+(c.where||'')+' '+c.expected+' '+(c.known||'')+' '+c.steps.join(' ')).toLowerCase();
  return hay.includes(S.q);
}
function paint(){
  const act = document.activeElement;
  const keep = act && act.matches && act.matches('[data-note]') && act.closest('.case')
    ? { id: act.closest('.case').dataset.id, v: act.value, s: act.selectionStart } : null;

  if (SECTIONS.length > 1) {
    const secs = document.getElementById('sections');
    secs.hidden = false;
    const tile = (key,label)=>{
      const list = key==='all' ? CASES : CASES.filter(c=>c.section===key);
      const left = list.filter(c=>statusOf(c.id)==='new').length;
      return '<button data-section="'+esc(key)+'" aria-pressed="'+(S.section===key)+'">'+esc(label)+'<i>'+(left?left+' left':'done')+'</i></button>';
    };
    secs.innerHTML = tile('all','Everything') + SECTIONS.map(x=>tile(x,x)).join('');
  }
  const scope = S.section==='all' ? CASES : CASES.filter(c=>c.section===S.section);
  const counts = { pass:0, fail:0, block:0, new:0 };
  scope.forEach(c=>counts[statusOf(c.id)]++);
  document.getElementById('k-all').textContent = scope.length;
  document.getElementById('k-pass').textContent = counts.pass;
  document.getElementById('k-fail').textContent = counts.fail;
  document.getElementById('k-block').textContent = counts.block;
  document.getElementById('k-new').textContent = counts.new;
  const n = scope.length || 1;
  const bar = document.getElementById('bar').children;
  bar[0].style.width = (counts.pass/n*100)+'%'; bar[1].style.width = (counts.fail/n*100)+'%'; bar[2].style.width = (counts.block/n*100)+'%';
  document.getElementById('jump').innerHTML = GROUPS.filter(inSection).map(g=>'<a href="#g-'+esc(g.id)+'">'+esc(g.name)+'</a>').join('');

  const out = [];
  for (const g of GROUPS.filter(inSection)) {
    const cs = g.cases.filter(c=>shown({...c, section: g.section||''}));
    if (!cs.length) continue;
    out.push('<section class="group" id="g-'+esc(g.id)+'"><div class="ghead"><span class="gid">'+esc(g.id)+'</span><h2>'+esc(g.name)+'</h2>'+(S.section==='all'&&g.section?'<span class="gcount">'+esc(g.section)+'</span>':'')+'<span class="gcount">'+cs.length+' of '+g.cases.length+' shown</span></div>');
    for (const c of cs) {
      const st = statusOf(c.id), r = S.res[c.id]||{}, shots = S.shots[c.id]||[];
      out.push('<details class="case s-'+st+'" data-id="'+esc(c.id)+'"'+(S.open.has(c.id)?' open':'')+'>'+
      '<summary class="chead"><span class="cid">'+esc(c.id)+'</span>'+
      '<span class="ctitle">'+esc(c.title)+(c.where?'<span class="cwhere">'+esc(c.where)+'</span>':'')+'</span>'+
      '<button class="cbtn" data-copy="'+esc(c.id)+'" title="Copy this test case">Copy</button>'+
      (c.known?'<span class="pill known">Known issue</span>':'')+
      (shots.length?'<span class="pill new">'+shots.length+' picture'+(shots.length>1?'s':'')+'</span>':'')+
      '<span class="pill '+st+'">'+WORD[st]+'</span></summary>'+
      '<div class="cbody"><div>'+
      '<div class="lbl">What to do</div><ol class="steps">'+c.steps.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ol>'+
      '<div class="lbl" style="margin-top:11px">What should happen</div><div class="expect">'+esc(c.expected)+'</div>'+
      (c.known?'<div class="knownbox">Already known: '+esc(c.known)+'</div>':'')+
      '</div><div>'+
      '<div class="lbl">Result</div><div class="statusrow">'+
      ['pass','fail','block','clear'].map(k=>'<button class="sbtn '+k+'" data-st="'+k+'" aria-pressed="'+(k==='clear'?st==='new':st===k)+'">'+(k==='clear'?'Not run':WORD[k])+'</button>').join('')+
      '</div>'+
      '<div class="lbl">Notes for everyone</div><textarea data-note placeholder="What happened? Numbers, call ids, anything the next person needs.">'+esc(r.note||'')+'</textarea>'+
      '<div class="shots">'+shots.map(s=>'<figure class="shot" data-shot="'+esc(s.id)+'" data-name="'+esc(s.name||'')+'" title="'+esc((s.name||'picture')+(s.by?' · '+s.by:''))+'"><img src="'+API+'/img/'+encodeURIComponent(s.id)+'?size=thumb" alt="'+esc(s.name||'Test picture')+'" loading="lazy"><button data-del="'+esc(s.id)+'" title="Remove">×</button></figure>').join('')+
      '<label class="upload">+ Add picture<input type="file" accept="image/*" multiple data-up></label></div>'+
      (r.at?'<div class="meta">Last change '+esc(fmt(r.at))+(r.by?' by '+esc(r.by):'')+'</div>':'')+
      '</div></div></details>');
    }
    out.push('</section>');
  }
  document.getElementById('list').innerHTML = out.join('') || '<div class="card hero"><b>Nothing matches.</b><p class="note">Change the filter or clear the search.</p></div>';

  if (keep) {
    const ta = document.querySelector('.case[data-id="'+keep.id.replace(/"/g,'')+'"] textarea');
    if (ta) { ta.value = keep.v; ta.focus(); try { ta.setSelectionRange(keep.s, keep.s); } catch(e){} }
  }
}
function caseText(c){
  const r = S.res[c.id] || {}, st = statusOf(c.id), shots = (S.shots[c.id]||[]).length;
  const L = [c.id + ' — ' + c.title];
  if (c.where) L.push('Where: ' + c.where);
  L.push('What to do:');
  c.steps.forEach((s,i)=>L.push('  ' + (i+1) + '. ' + s));
  L.push('What should happen: ' + c.expected);
  if (c.known) L.push('Already known: ' + c.known);
  L.push('Result: ' + WORD[st] + (r.at ? ' (' + fmt(r.at) + (r.by ? ' by ' + r.by : '') + ')' : ''));
  if (r.note) L.push('Notes: ' + r.note);
  if (shots) L.push('Pictures: ' + shots);
  return L.join('\n');
}
function planText(list){
  const counts = { pass:0, fail:0, block:0, new:0 };
  CASES.forEach(c=>counts[statusOf(c.id)]++);
  const head = [document.title, location.href,
    'Copied ' + new Date().toLocaleString(),
    'Passed ' + counts.pass + ' · Failed ' + counts.fail + ' · Blocked ' + counts.block + ' · Not run ' + counts.new + ' · ' + CASES.length + ' test cases in total', ''];
  const body = [];
  for (const g of GROUPS) {
    const cs = g.cases.filter(c=>list.includes(c.id));
    if (!cs.length) continue;
    body.push('=== ' + g.id + ' ' + g.name + ' ===', '');
    cs.forEach(c=>{ body.push(caseText(c), ''); });
  }
  return head.concat(body).join('\n');
}
async function copyText(text, msg){
  try { await navigator.clipboard.writeText(text); toast(msg); return; } catch(e){}
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position='fixed'; ta.style.opacity='0';
    document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    toast(msg);
  } catch(e){ toast('Could not copy. Select the text and press Ctrl and C.'); }
}
function fmt(iso){ try { const d=new Date(iso); return d.toLocaleString(undefined,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}); } catch(e){ return iso; } }
let toastT;
function toast(msg){ let t=document.querySelector('.toast'); if(!t){ t=document.createElement('div'); t.className='toast'; document.body.appendChild(t);} t.textContent=msg; clearTimeout(toastT); toastT=setTimeout(()=>t.remove(),2600); }

document.addEventListener('click', e=>{
  const cp = e.target.closest('[data-copy]');
  if (cp) { e.preventDefault(); e.stopPropagation();
    const c = CASES.find(x=>x.id===cp.dataset.copy);
    if (c) copyText(caseText(c), 'Test case ' + c.id + ' copied.');
    return; }
  const sb = e.target.closest('.sbtn');
  if (sb) { const id = sb.closest('.case').dataset.id; const k = sb.dataset.st; writeResult(id, { status: k==='clear' ? 'new' : k }); return; }
  const del = e.target.closest('[data-del]');
  if (del) { e.preventDefault(); e.stopPropagation(); delShot(del.closest('.case').dataset.id, del.dataset.del); return; }
  const shot = e.target.closest('[data-shot]');
  if (shot) { openShot(shot.dataset.shot, shot.dataset.name); return; }
  const sec = e.target.closest('[data-section]');
  if (sec) { S.section = sec.dataset.section; paint(); window.scrollTo({top:0,behavior:'smooth'}); return; }
  const fb = e.target.closest('#filter button');
  if (fb) { S.filter = fb.dataset.f; document.querySelectorAll('#filter button').forEach(b=>b.setAttribute('aria-pressed', b===fb)); paint(); return; }
});
document.addEventListener('toggle', e=>{
  const d = e.target.closest('.case'); if (!d) return;
  if (d.open) S.open.add(d.dataset.id); else S.open.delete(d.dataset.id);
}, true);
document.addEventListener('change', e=>{
  const up = e.target.closest('[data-up]');
  if (up) { const id = up.closest('.case').dataset.id; addShots(id, [...up.files]); up.value=''; }
});
let noteT;
document.addEventListener('input', e=>{
  if (e.target.matches('[data-note]')) {
    const id = e.target.closest('.case').dataset.id, v = e.target.value;
    clearTimeout(noteT); noteT = setTimeout(()=>writeResult(id,{note:v}), 700);
  }
  if (e.target.id==='q') { S.q = e.target.value.trim().toLowerCase(); paint(); }
  if (e.target.id==='tester') { S.who = e.target.value.trim().slice(0,40); LS.set('tester', S.who); }
});
document.getElementById('expand').addEventListener('click', ()=>{
  const openAll = S.open.size < CASES.length;
  S.open = new Set(openAll ? CASES.map(c=>c.id) : []);
  document.getElementById('expand').textContent = openAll ? 'Close all' : 'Open all';
  paint();
});
const copyBtn = document.getElementById('copybtn'), copyMenu = document.getElementById('cmenu');
function testedIds(){ return CASES.filter(c=>statusOf(c.id)!=='new').map(c=>c.id); }
function closeCopyMenu(){ copyMenu.hidden = true; copyBtn.setAttribute('aria-expanded','false'); }
copyBtn.addEventListener('click', e=>{
  e.stopPropagation();
  const open = copyMenu.hidden;
  document.getElementById('cnt-all').textContent = CASES.length;
  document.getElementById('cnt-tested').textContent = testedIds().length;
  copyMenu.hidden = !open; copyBtn.setAttribute('aria-expanded', String(open));
});
copyMenu.addEventListener('click', e=>{
  const mi = e.target.closest('[data-copy-mode]'); if (!mi) return;
  const all = mi.dataset.copyMode === 'all';
  const ids = all ? CASES.map(c=>c.id) : testedIds();
  closeCopyMenu();
  if (!ids.length) { toast('Nothing has been marked passed, failed or blocked yet.'); return; }
  copyText(planText(ids), (all ? 'All ' : '') + ids.length + ' test case' + (ids.length===1?'':'s') + ' copied.');
});
document.addEventListener('click', e=>{ if (!copyMenu.hidden && !e.target.closest('.copywrap')) closeCopyMenu(); });
document.getElementById('print').addEventListener('click', ()=>window.print());
document.getElementById('theme').addEventListener('click', ()=>{
  const r = document.documentElement;
  const dark = r.getAttribute('data-theme')!=='dark' && !(r.getAttribute('data-theme')!=='light' && matchMedia('(prefers-color-scheme: dark)').matches);
  r.setAttribute('data-theme', dark?'dark':'light');
  document.getElementById('theme').textContent = dark?'Light':'Dark';
});
document.addEventListener('keydown', e=>{ if (e.key==='Escape') { const lb=document.querySelector('.lightbox'); if (lb) lb.remove(); closeCopyMenu(); } });
paint();
boot();
</script>
"""

page = (TPL
        .replace("__TITLE__", html.escape(title))
        .replace("__SUBTITLE__", html.escape(subtitle))
        .replace("__EYEBROW__", html.escape(eyebrow))
        .replace("__NCASE__", str(ncase))
        .replace("__PLAN__", plan)
        .replace("__DATA__", json.dumps(groups, ensure_ascii=False)))
open(out, "w").write(page)
print(out, ncase, "cases in", len(groups), "groups")
