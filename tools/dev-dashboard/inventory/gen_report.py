import html,re,sys
sys.path.insert(0,'audit2')
exec(open("audit3/audit-2026-09-28/sec_findings.py").read())
from sec_findings import FIXED
MODS=[]
def mod(key,name,ready,purpose,readywhy,short,rows,p0,p1,group="product"):
    MODS.append(dict(key=key,name=name,ready=ready,purpose=purpose,readywhy=readywhy,short=short,rows=rows,p0=p0,p1=p1,group=group))
exec(open("audit3/audit-2026-09-28/g_all.py").read(),{"mod":mod,"N":None})
import json as _j
INV=_j.load(open("audit3/audit-2026-09-28/inventory.json"));AM=_j.load(open("audit3/audit-2026-09-28/apimap.json"))
BASE={}
def bmod(key,name,ready,purpose,readywhy,short,rows,p0,p1,group="product"): BASE[key]=dict(ready=ready,rows=rows)
_ns={}
exec(open("audit2/baseline_data.py").read(),_ns)
for _m in _ns["MODS"]: BASE[_m["key"]]=dict(ready=_m["ready"],rows=_m["rows"])
def avg(rows,i):
    v=[(r[i],r[3]) for r in rows if r[i] is not None]
    return round(sum(a*w for a,w in v)/sum(w for a,w in v)) if v else None
def lost(rows,i):
    v=[r for r in rows if r[i] is not None]; W=sum(r[3] for r in v)
    return sorted([(r[0],(100-r[i])*r[3]/W) for r in v if r[i]<100],key=lambda x:-x[1])
for m in MODS:
    m['fe']=avg(m['rows'],1); m['be']=avg(m['rows'],2)
    b=BASE.get(m['key']); m['y']=b['ready'] if b else None
    if b: m['yfe']=avg(b['rows'],1); m['ybe']=avg(b['rows'],2)
    else: m['yfe']=m['ybe']=None
order_p=["onb","co","ppl","rbac","pbx","num","camp","cc","crm","inbox","ai","sms","notif","bill","meet","rep","dash","mob","sa"]
order_f=["sec","hostsec","data","rel","relia","comp"]
order_n=["qm","devapi","partner","support"]
K={m['key']:m for m in MODS}
prod=[K[k] for k in order_p]; found=[K[k] for k in order_f]; newm=[K[k] for k in order_n]
def cls(v): return "" if v is None else "lo" if v<40 else "mid" if v<70 else "hi"
def pc(v): return f'<td class="n {cls(v)}">{"–" if v is None else str(v)+"%"}</td>'
def delta(a,b):
    if a is None or b is None: return '<td class="n small">new</td>'
    d=a-b; return f'<td class="n {"hi" if d>0 else "lo" if d<0 else "small"}">{"+" if d>0 else ""}{d if d else "±0"}</td>'
def bar(v): return f'<td><div class="barw"><i style="width:{v}%;background:var(--{"red" if v<40 else "amb" if v<70 else "grn"})"></i></div></td>'
def chg(t):
    u=t.upper(); c="ok" if u.startswith("FIXED") or u.startswith("BETTER") else "p0" if u.startswith("WORSE") else "p2" if u.startswith("NEW") else "sm"
    return f'<span class="tag {c}">{html.escape(t)}</span>'
A=lambda xs,k: round(sum(x[k] for x in xs if x[k] is not None)/len([x for x in xs if x[k] is not None]))
fe,be,rd,frd=A(prod,'fe'),A(prod,'be'),A(prod,'ready'),A(found,'ready')
yfe,ybe,yrd=61,49,41; yfrd=29
def whyblock(m):
    n=len(m['rows']); c2=sum(1 for r in m['rows'] if r[3]==2); parts=[]
    for i,lab in ((1,"Frontend"),(2,"Backend")):
        v=m['fe'] if i==1 else m['be']
        if v is None: continue
        L=lost(m['rows'],i)[:3]
        parts.append(f'<li><b>{lab} {v}%</b>, the weighted average of {len([r for r in m["rows"] if r[i] is not None])} features.'+(' Biggest drags: '+'; '.join(f'{html.escape(a)} <span class="lost">−{b:.0f} pts</span>' for a,b in L)+'.' if L else ' Every feature is at 100%.')+'</li>')
    y=f' (yesterday {m["y"]}%)' if m['y'] is not None else ''
    return (f'<div class="why"><b>Why these numbers</b> <span class="small">({n} features, {c2} launch-critical ones counted twice. "pts" = how many % points each feature costs the module.)</span><ul>'+''.join(parts)+f'<li><b>Go-live ready {m["ready"]}%{y}</b>: {m["readywhy"]}</li></ul></div>')
def table(m):
    rows=''.join(f'<tr><td>{r[0]}{" <span class=w2>×2</span>" if r[3]==2 else ""}</td>{pc(r[1])}{pc(r[2])}<td>{chg(r[6])}</td><td>{r[4]}</td><td>{r[5]}</td></tr>' for r in m['rows'])
    return f'<div class="tbl"><table><thead><tr><th>Feature</th><th>FE</th><th>BE</th><th>vs 25 Sep</th><th>State now</th><th>What is missing to reach 100%</th></tr></thead><tbody>{rows}</tbody></table></div>'
def detail(m):
    p0=''.join(f'<li>{x}</li>' for x in m['p0']); p1=''.join(f'<li>{x}</li>' for x in m['p1'])
    y=f' <span class="small">(was {m["y"]}%)</span>' if m['y'] is not None else ''
    return (f'<details><summary>{m["name"]} <span class="s">Frontend <b class="{cls(m["fe"])}">{"–" if m["fe"] is None else str(m["fe"])+"%"}</b> · Backend <b class="{cls(m["be"])}">{m["be"]}%</b> · Go-live ready <b class="{cls(m["ready"])}">{m["ready"]}%</b>{y}</span></summary>'
            f'<p><b>What it should do:</b> {m["purpose"]}</p>{whyblock(m)}{table(m)}'
            +(f'<p><span class="tag p0">P0 blocks go-live</span></p><ul>{p0}</ul>' if p0 else '')
            +(f'<p><span class="tag p1">P1 soon after</span></p><ul>{p1}</ul>' if p1 else '')+'</details>')
src=open('/home/ucaas/mycountrymobile-web/docs/GO-LIVE-READINESS-AUDIT-2026-09-25.html').read()
css=src[src.index('<style>'):src.index('</style>')+8].replace('</style>','.tag.sm{background:var(--bar);color:var(--muted)}.sevC{background:var(--red);color:#fff}.sevH{background:var(--redbg);color:var(--red)}.sevM{background:var(--ambbg);color:var(--amb)}.sevL{background:var(--blubg);color:var(--blu)}\n.toc a{margin-right:14px;white-space:nowrap}\n</style>')
o=[]
o.append(f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Complete Module Audit</title>{css}</head><body><main>
<h1>Complete module audit: every API, every screen, every missing feature</h1>
<p class="sub">MyCountryMobile Unified · live backend <b>104.131.68.96</b> · <b>28 Sep 2026</b> · the 26 Sep audit plus a complete inventory of every API route group, every screen and a comparison with competitors (6 auditors) · read-only</p>
<p class="toc small"><a href="#chg">What was added</a><a href="#api">API inventory</a><a href="#miss">Missing features</a><a href="#newm">New modules</a><a href="#secr">Security report</a><a href="#sum">Module summary</a><a href="#fix">Fix list</a><a href="#sa">Super admin</a><a href="#mods">Modules in detail</a><a href="#fnd">Foundations in detail</a><a href="#nv">Not verified</a></p>
<div class="card note"><b>How to read this.</b> Every feature is scored for the screens (<b>Frontend</b>) and the server (<b>Backend</b>): 0 missing · 25 screen or stub only · 50 built but switched off or broken · 75 works with gaps · 100 proven working live. A module's % is the average of its features, with launch-critical ones (×2) counted twice. <b>Go-live ready</b> is the auditor's judgement of whether a paying customer could rely on it today. Each feature is marked against yesterday: <span class="tag ok">FIXED</span> <span class="tag ok">BETTER</span> <span class="tag sm">SAME</span> <span class="tag p0">WORSE</span> <span class="tag p2">NEW</span>.<br><span class="small">These are audit findings (CLAIMED). Only the admin allowlist was retested with a control and marked CONFIRMED. Nothing was tested with a real login, call, SMS or payment.</span></div>
<div class="kpis">
<div class="kpi"><b class="{cls(fe)}">{fe}%</b><span>Frontend built (was {yfe}% before the inventory)</span></div>
<div class="kpi"><b class="{cls(be)}">{be}%</b><span>Backend built (was {ybe}% before the inventory)</span></div>
<div class="kpi"><b class="{cls(rd)}">{rd}%</b><span>Go-live ready, product modules (auditor judgement, 26 Sep)</span></div>
<div class="kpi"><b class="{cls(frd)}">{frd}%</b><span>Go-live ready, foundations (26 Sep)</span></div>
<div class="kpi"><b class="lo">{sum(1 for s in SEC if s[0]=="Critical")} / {sum(1 for s in SEC if s[0]=="High")}</b><span>Critical / High security findings open</span></div>
</div>''')
# what was added
tot_routes=sum(v["routes"] for v in INV["api"].values()); tot_nol=sum(v["no_login"] for v in INV["api"].values()); tot_req=sum(v["requests"] for v in INV["api"].values())
svcs=sorted({g["service"] for g in AM if g["service"] not in ("frontend","admin-console")}); scr=sum(INV["screens"].values())
p0m=sum(1 for m in prod+found+newm for r in m["rows"] if str(r[6]).startswith("MISSING P0")); p1m=sum(1 for m in prod+found+newm for r in m["rows"] if str(r[6]).startswith("MISSING P1")); p2m=sum(len(v) for v in INV["missing_p2"].values())
o.append(f'<h2 id="chg">What the 28 Sep inventory added</h2><div class="card">The 26 Sep audit scored <b>274 features in 25 modules</b>. This inventory went through <b>every API route group</b> on the live server ({len(svcs)} services, {tot_routes:,} routes), <b>every screen</b> ({scr} pages in the website and the super-admin console), and <b>compared the product with RingCentral, Dialpad, Aircall, Zoom Phone, Five9, Talkdesk, Genesys and reseller consoles</b>. After removing {INV["duplicates_skipped"]} duplicates it added <b>{sum(INV["added"].values())} features that exist in the code</b>, <b>{p0m+p1m} missing features that lower the %</b> ({p0m} P0, {p1m} P1), <b>{p2m} missing features for later</b> (P2, listed, not counted) and <b>4 new modules</b>. Total now: <b>{sum(len(m["rows"]) for m in prod+found+newm)} features in {len(prod+found+newm)} modules</b>.<br><span class="small">Built % changed because every newly found and every missing feature is now counted. Go-live ready % is still the auditor judgement from 26 Sep; the next deep audit will re-score it.</span></div>')
o.append('<div class="tbl"><table><thead><tr><th>Module</th><th>Features 26 Sep</th><th>Now</th><th>Found in code</th><th>Missing (counted)</th><th>Missing later (P2)</th><th>Frontend 26→28</th><th>Backend 26→28</th></tr></thead><tbody>'+''.join(f'<tr><td><a href="#m-{m["key"]}">{m["name"]}</a></td><td class="n">{len(BASE[m["key"]]["rows"]) if m["key"] in BASE else 0}</td><td class="n"><b>{len(m["rows"])}</b></td><td class="n">{INV["added"].get(m["key"],0)}</td><td class="n">{INV["missing_added"].get(m["key"],0)}</td><td class="n">{len(INV["missing_p2"].get(m["key"],[]))}</td><td class="n">{"–" if m["yfe"] is None else str(m["yfe"])+"%"} → <b class="{cls(m["fe"])}">{"–" if m["fe"] is None else str(m["fe"])+"%"}</b></td><td class="n">{"–" if m["ybe"] is None else str(m["ybe"])+"%"} → <b class="{cls(m["be"])}">{m["be"]}%</b></td></tr>' for m in prod+found+newm)+'</tbody></table></div>')
o.append('''<h3>New problems the inventory found</h3><ul>
<li><b>Anyone can download the whole carrier number list with no login</b> (<code>GET /api/did/owned-list</code>, 100 KB, proven live). Critical.</li>
<li><b>The Firebase admin key (mobile push) was downloadable</b> from notification-api before the 25 Sep firewall rule. Treat as exposed and replace.</li>
<li><b>Routes that spend the platform's money need no login:</b> DIDWW order and reservation, do-not-call complaints, contacts, the wallet webhook (read from code).</li>
<li><b>Listen, whisper and barge never reach the switch.</b> The event exists, but nothing sends eavesdrop/three-way to FreeSWITCH.</li>
<li><b>Screens calling routes that don't exist on the live server:</b> location policies (~250 calls), role model (268), company change log, campaign lead list/summary/force-wrap/reset/change history, dashboard queue chart, website-chats tab, AI chat billing checks (410), contact linking (139), transcripts (67).</li>
<li><b>Broken in daily use:</b> call-scripts list (268 of 281 fail), compliance report (fails on "Asia/Calcutta"), recording toggle (422 of 616 fail), campaign DNC upload (wrong method), login-code country check (always 503).</li>
<li><b>Switch features that don't exist:</b> paging/intercom, busy lamps (BLF), call pickup, shared line, hot desk, call flip, T.38 fax, E911, dial-by-name, STIR/SHAKEN signing.</li>
<li><b>Other:</b> login tokens written into the socket access log; a .exe served from chat media; Kamailio has no flood protection; three timers switched off (usage meter, transcript link, carrier watchdog).</li></ul>''')
# API inventory
o.append('<h2 id="api">API inventory by module</h2><p class="small">Real usage is from the live server request logs, 25–28 Sep (live since 25 Sep, so about 3.5 days). "No login" counts routes without user login; many are webhooks, sign-in or protected another way (see the API map tab in the dashboard for each group).</p><div class="tbl"><table><thead><tr><th>Module</th><th>Route groups</th><th>Routes</th><th>No user login</th><th>Real requests</th><th>Screens</th><th>Services</th><th>Built but unused</th></tr></thead><tbody>'+''.join(f'<tr><td><a href="#m-{m["key"]}">{m["name"]}</a></td><td class="n">{a["groups"]}</td><td class="n">{a["routes"]}</td><td class="n {"mid" if a["no_login"] else ""}">{a["no_login"]}</td><td class="n">{a["requests"]:,}</td><td class="n">{INV["screens"].get(m["key"],0)}</td><td class="small">{html.escape(", ".join(a["services"]))}</td><td class="small">{html.escape("; ".join(a["unused"][:4]))}{" …" if len(a["unused"])>4 else ""}</td></tr>' for m in prod+found+newm for a in [INV["api"].get(m["key"],{"groups":0,"routes":0,"no_login":0,"requests":0,"services":[],"unused":[]})])+'</tbody></table></div>')
svc={}
for g in AM:
    if g["service"] in ("frontend","admin-console"): continue
    v=svc.setdefault(g["service"],[0,0,0,0]); v[0]+=1; v[1]+=int(g.get("routes") or 0); v[2]+=int(g.get("no_login") or 0); v[3]+=int(g.get("requests") or 0)
o.append('<h3>By backend service</h3><div class="tbl"><table><thead><tr><th>Service</th><th>Groups</th><th>Routes</th><th>No login</th><th>Requests 25–28 Sep</th></tr></thead><tbody>'+''.join(f'<tr><td><b>{k}</b></td><td class="n">{v[0]}</td><td class="n">{v[1]}</td><td class="n">{v[2]}</td><td class="n">{v[3]:,}</td></tr>' for k,v in sorted(svc.items(),key=lambda x:-x[1][3]))+'</tbody></table></div>')
# missing features
rows=[(m,r) for m in prod+found+newm for r in m["rows"] if str(r[6]).startswith("MISSING")]
o.append(f'<h2 id="miss">Missing features (do not exist at all)</h2><div class="card"><b>{p0m} P0</b> (needed at launch, counted double) · <b>{p1m} P1</b> (needed soon, counted) · <b>{p2m} P2</b> (later, listed, not counted). Sources: comparison with competitors and the API/screen inventory.</div>')
o.append('<div class="tbl"><table><thead><tr><th>Module</th><th>Missing feature</th><th>Priority</th><th>Why / reference</th></tr></thead><tbody>'+''.join(f'<tr><td class="small">{m["name"]}</td><td><b>{r[0]}</b></td><td><span class="tag {"p0" if "P0" in r[6] else "p1"}">{r[6].split()[1]}</span></td><td class="small">{r[5]}</td></tr>' for m,r in sorted(rows,key=lambda x:(x[1][6],x[0]["name"])))+'</tbody></table></div>')
o.append('<h3>For later (P2): not counted in the %</h3><div class="tbl"><table><thead><tr><th>Module</th><th>Missing feature</th><th>Why / reference</th></tr></thead><tbody>'+''.join(f'<tr><td class="small">{K[k]["name"]}</td><td>{html.escape(x["feature"])}</td><td class="small">{html.escape(x["why"])}{" · Ref: "+html.escape(x["reference"]) if x.get("reference") else ""}</td></tr>' for k in [m["key"] for m in prod+found+newm] for x in INV["missing_p2"].get(k,[]))+'</tbody></table></div>')
o.append('<h2 id="newm">New modules (not built yet)</h2><div class="tbl"><table><thead><tr><th>Module</th><th>What it would do</th><th>Missing features</th></tr></thead><tbody>'+''.join(f'<tr><td><a href="#m-{m["key"]}"><b>{m["name"]}</b></a></td><td class="small">{html.escape(m["purpose"])}</td><td class="n">{len(m["rows"])+len(INV["missing_p2"].get(m["key"],[]))}</td></tr>' for m in newm)+'</tbody></table></div><p class="small">They are kept out of the product averages because they do not exist yet and most of their features are for later.</p>')
# security report
o.append(f'<h2 id="secr">Security report</h2><div class="card alert"><b>Security today: application {K["sec"]["ready"]}% ready, server and network {K["hostsec"]["ready"]}% ready.</b> Seven items were fixed by 26 Sep; the 28 Sep inventory added 5 new findings (top of the list). {sum(1 for s in SEC if s[0]=="Critical")} critical and {sum(1 for s in SEC if s[0]=="High")} high findings remain open, including three new services reachable from the internet and a five-fold rise in password-guessing attacks. The three critical items (the login key, the email lookup and the Stage-1 fixes) are the same as yesterday.</div>')
o.append('<h3>Fixed as of the 26 Sep audit</h3><div class="tbl"><table><thead><tr><th>Item</th><th>Evidence</th></tr></thead><tbody>'+''.join(f'<tr><td><span class="tag ok">FIXED</span> {a}</td><td>{b}</td></tr>' for a,b in FIXED)+'</tbody></table></div>')
sevc={"Critical":"sevC","High":"sevH","Medium":"sevM","Low":"sevL"}
o.append('<h3>Open findings, most serious first</h3><div class="tbl"><table><thead><tr><th>#</th><th>Severity</th><th>Finding</th><th>vs 25 Sep</th><th>Fix</th></tr></thead><tbody>'+''.join(f'<tr><td>S{i}</td><td><span class="tag {sevc[s[0]]}">{s[0]}</span></td><td><b>{s[1]}</b><br><span class="small">{s[2]}</span></td><td>{chg(s[3])}</td><td>{s[4]}</td></tr>' for i,s in enumerate(SEC,1))+'</tbody></table></div>')
o.append('''<div class="card note"><b>Two secrets were exposed during this audit and should be replaced.</b> While reading settings, two auditors accidentally printed values into this Claude session's own history: the <b>Cloudflare Turnstile (robot check) secret key</b> and the <b>wholesale API key</b> in DidwwService.js. They went nowhere else, but treat them as exposed and replace both. The <b>Mongo password found in git</b> (above) also needs changing.</div>''')
o.append('<p class="small">The security scores per feature are in <a href="#m-sec">Application and API security</a> and <a href="#m-hostsec">Server and network security</a> below.</p>')
# summary
o.append('<h2 id="sum">Module summary</h2><div class="tbl"><table><thead><tr><th>#</th><th>Module</th><th>Frontend</th><th>Backend</th><th>Go-live ready</th><th>vs 25 Sep</th><th></th><th>Main reason</th></tr></thead><tbody>')
for i,m in enumerate(prod,1): o.append(f'<tr><td>{i}</td><td><a href="#m-{m["key"]}">{m["name"]}</a></td>{pc(m["fe"])}{pc(m["be"])}{pc(m["ready"])}{delta(m["ready"],m["y"])}{bar(m["ready"])}<td>{m["short"]}</td></tr>')
o.append(f'<tr><th></th><th>Average of product modules</th><th class="n">{fe}%</th><th class="n">{be}%</th><th class="n">{rd}%</th><th class="n">{"+" if rd>yrd else ""}{rd-yrd}</th><th></th><th></th></tr></tbody></table></div>')
o.append('<h3>Foundations: these decide whether ANY module can go live</h3><div class="tbl"><table><thead><tr><th>Area</th><th>Frontend</th><th>Backend</th><th>Go-live ready</th><th>vs 25 Sep</th><th></th><th>Main reason</th></tr></thead><tbody>'+''.join(f'<tr><td><a href="#m-{m["key"]}">{m["name"]}</a></td>{pc(m["fe"])}{pc(m["be"])}{pc(m["ready"])}{delta(m["ready"],m["y"])}{bar(m["ready"])}<td>{m["short"]}</td></tr>' for m in found)+'</tbody></table></div>')
# fix list status
o.append('<h2 id="fix">Work items</h2><div class="card">The fix list now lives in the password-protected developer dashboard (https://unified.mycountrymobile.com/reports/dev-dashboard/), with live-check badges, who is working on what, and the forecast. 15 items were added from this inventory: S32–S35, CC2, D6, B12–B19, B21.</div>')
sa=K['sa']
SA_AREAS=[("Access & admin security","Who can get into the console and what is recorded"),("Companies (tenants)","Open, view, change, suspend and close customer companies"),("Plans & pricing","Plans, add-ons and custom plan requests"),("Numbers, carriers & rates","Number stock, carriers, trunks and call rates"),("Money","Billing, invoices, chasing failed payments, credits and margin"),("Messaging & compliance","SMS/RCS/WhatsApp gateways, 10DLC, sender approval, do-not-call"),("AI & meetings","AI settings, AI usage and meetings across companies"),("Operations & support","Dashboards, alerts, fraud, status page, backups, support, platform service")]
SA_RULES=[(r"360",1),(r"\bai\b|meeting",6),(r"smpp|\bsms\b|rcs|whatsapp|10dlc|stir|sender|do-not-call|dnc",5),(r"login|session|allowlist|master otp|staff|action log|log in as|admin api|admin build|2-step|two-step",0),(r"did|number stock|carrier|trunk|rate|cost per country",3),(r"dashboard|report|announcement|email|alert|fraud|status page|support|backup|platform service|org settings|vendor keys",7),(r"trial|feature set|feature toggle|company|companies|provision|suspend|users across|white-label|organisation|leads review|360",1),(r"plan|add-on|addon|package",2),(r"billing|invoice|dunning|credit|margin|usage",4)]
def sa_area(n):
    for rx,k in SA_RULES:
        if re.search(rx,n,re.I): return SA_AREAS[k][0]
    return SA_AREAS[7][0]
def wav(fs,i):
    v=[(r[i],r[3]) for r in fs if r[i] is not None]
    return round(sum(a*w for a,w in v)/sum(w for a,w in v)) if v else None
sa_api=[g for g in AM if g["module"]=="sa" and g["service"] not in ("frontend","admin-console")]
sa_scr=[g for g in AM if g["service"]=="admin-console"]
sa_miss=[r for r in sa["rows"] if str(r[6]).startswith("MISSING") or (r[1]==0 and r[2]==0)]
o.append(f'<h2 id="sa">Super Admin, in detail</h2><div class="card"><b>Console screens {sa["fe"]}% · Admin backend {sa["be"]}% · Go-live ready {sa["ready"]}% (was {sa["y"]}% on 25 Sep).</b> The console is admin-unified.mycountrymobile.com, served from 104.131.68.96, and it talks to api2 /api/admin/*. The build served is the 24 Sep one (rolled back on 25 Sep 12:20) and cannot be matched to a git commit.<br><b>{len(sa["rows"])} features</b> in 8 areas · <b>{len(sa_api)} admin API groups</b>, {sum(int(g["routes"] or 0) for g in sa_api)} routes, {sum(int(g["requests"] or 0) for g in sa_api):,} real requests (25–28 Sep) · <b>{sum(int(g["routes"] or 0) for g in sa_scr)} console pages</b> in {len(sa_scr)} areas · <b>{len(sa_miss)} features missing entirely</b>.</div>')
o.append('<h3>By area</h3><div class="tbl"><table><thead><tr><th>Area</th><th>What it covers</th><th>Features</th><th>Screens built</th><th>Backend built</th><th></th><th>Missing entirely</th></tr></thead><tbody>'+''.join((lambda fs,a,b:f'<tr><td><a href="#sa-{k}"><b>{n}</b></a></td><td class="small">{d}</td><td class="n">{len(fs)}</td><td class="n {cls(a)}">{"–" if a is None else str(a)+"%"}</td><td class="n {cls(b)}">{"–" if b is None else str(b)+"%"}</td>{bar(b or 0)}<td class="n">{sum(1 for r in fs if (r[1] in (0,None)) and r[2]==0)}</td></tr>')(fs,wav(fs,1),wav(fs,2)) for k,(n,d) in enumerate(SA_AREAS) for fs in [[r for r in sa["rows"] if sa_area(r[0])==n]] if fs)+'</tbody></table></div>')
o.append(f'<div id="m-sa">{whyblock(sa)}</div>')
for k,(n,d) in enumerate(SA_AREAS):
    fs=[r for r in sa["rows"] if sa_area(r[0])==n]
    if not fs: continue
    o.append(f'<h3 id="sa-{k}">{n} <span class="small">· screens {wav(fs,1) if wav(fs,1) is not None else "–"}% · backend {wav(fs,2)}% · {len(fs)} features</span></h3><p class="small">{d}</p>'+table(dict(sa,rows=fs)))
o.append('<h3>Admin API (live server)</h3><div class="tbl"><table><thead><tr><th>Service</th><th>Group</th><th>Path</th><th>Routes</th><th>No login</th><th>Requests 25–28 Sep</th><th>What it does</th></tr></thead><tbody>'+''.join(f'<tr><td class="small">{html.escape(str(g["service"]))}</td><td><b>{html.escape(str(g["group"]))}</b></td><td><code>{html.escape(str(g["mount"] or ""))}</code></td><td class="n">{g["routes"] if g["routes"] is not None else "–"}</td><td class="n">{g["no_login"] if g["no_login"] is not None else "–"}</td><td class="n {"lo" if g["requests"]==0 else ""}">{"–" if g["requests"] is None else format(int(g["requests"]),",")}</td><td class="small">{html.escape(g.get("purpose") or "")}</td></tr>' for g in sorted(sa_api,key=lambda g:-(int(g["requests"] or 0))))+'</tbody></table></div><p class="small">0 requests = built but not used in the window. The only admin routes with no login are the branding lookup for the login page and the admin sign-in itself.</p>')
o.append('<h3>Admin console screens</h3><div class="tbl"><table><thead><tr><th>Area</th><th>Paths</th><th>Pages</th><th>Belongs to module</th><th>Notes</th></tr></thead><tbody>'+''.join(f'<tr><td><b>{html.escape(str(g["group"]))}</b></td><td><code>{html.escape(str(g["mount"] or ""))}</code></td><td class="n">{g["routes"] if g["routes"] is not None else "–"}</td><td class="small">{html.escape(K[g["module"]]["name"] if g["module"] in K else str(g["module"]))}</td><td class="small">{html.escape(g.get("purpose") or "")}</td></tr>' for g in sa_scr)+'</tbody></table></div>')
part=[K[k] for k in ("partner","support") if k in K]
o.append('<h3>What a platform owner needs that is missing entirely</h3><div class="tbl"><table><thead><tr><th>Feature</th><th>Area</th><th>Why</th></tr></thead><tbody>'+''.join(f'<tr><td><b>{r[0]}</b></td><td class="small">{sa_area(r[0])}</td><td class="small">{r[5]}</td></tr>' for r in sa_miss)+''.join(f'<tr><td><b>{r[0]}</b></td><td class="small">{m["name"]} (new module)</td><td class="small">{r[5]}</td></tr>' for m in part for r in m["rows"])+''.join(f'<tr><td>{html.escape(x["feature"])} <span class="tag p2">P2</span></td><td class="small">{K[k]["name"]} (new module)</td><td class="small">{html.escape(x["why"])}</td></tr>' for k in ("partner","support") for x in INV["missing_p2"].get(k,[]))+'</tbody></table></div>')
o.append('<h2 id="mods">Product modules in detail</h2><p class="small">Click to open. Each module shows why it scored what it did, what changed since yesterday, and what is missing on every feature.</p>')
for m in prod:
    if m['key']!='sa': o.append(f'<div id="m-{m["key"]}">{detail(m)}</div>')
o.append('<h2 id="fnd">Foundations in detail</h2>')
for m in found: o.append(f'<div id="m-{m["key"]}">{detail(m)}</div>')
o.append('<h2>New modules in detail</h2>')
for m in newm: o.append(f'<div id="m-{m["key"]}">{detail(m)}</div>')
o.append('''<h2 id="nv">What this audit could not check</h2><ul>
<li><b>Read-only checks of the live database and code were refused</b> part-way through, for the application-security and super-admin auditors, by this session's permission settings. So these are not verified: about 25 no-login route handlers, admin account and role counts, where the Master OTP code is stored, and the database user's grants. The auditors stopped as required. This needs your decision.</li>
<li><b>Anything behind a login</b> (the robot check blocks scripted login), and anything that writes, spends or sends: no calls, SMS, emails, charges or saves were made. Holes such as D-1, the invoice filter and the Zapier SMS route were found by reading the live code.</li>
<li><b>From a truly outside machine:</b> the "outside" tests used 96's own public address and 215's IPv6 address.</li>
<li><b>Cloudflare and DigitalOcean dashboards</b> (HSTS, WAF, cloud firewall) and the <b>DIDWW portal</b>.</li>
<li><b>MMS</b> was not audited. <b>Audio heard by a person</b>, desk phones and transfers need real calls.</li></ul>
<p class="small">Evidence per row comes from the eight auditor reports (hosts, files, counts, times), kept in the session scratchpad. Yesterday's report: docs/GO-LIVE-READINESS-AUDIT-2026-09-25.html.</p>
</main></body></html>''')
p='\n'.join(o); open('/home/ucaas/mycountrymobile-web/docs/GO-LIVE-READINESS-AUDIT-2026-09-28.html','w').write(p)
print(fe,be,rd,frd,len(p),len(SEC))
for m in prod+found: print(m['key'],m['fe'],m['be'],m['ready'],m['y'])
