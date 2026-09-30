import html
E=html.escape
OUT='/home/ucaas/mycountrymobile-web/docs/AWS-COMPLETE-ARCHITECTURE-2026-09-30.html'
parts=[]
def box(x,y,w,h,c,title,lines=(),tag=None):
    s=f'<rect class="b {c}" x="{x}" y="{y}" width="{w}" height="{h}" rx="9"/>'
    s+=f'<text class="t" x="{x+12}" y="{y+22}">{E(title)}</text>'
    for i,l in enumerate(lines): s+=f'<text class="s" x="{x+12}" y="{y+40+i*15}">{E(l)}</text>'
    if tag: s+=f'<text class="tag" x="{x+w-10}" y="{y+18}" text-anchor="end">{E(tag)}</text>'
    return s
def zone(x,y,w,h,c,label):
    return f'<rect class="z {c}" x="{x}" y="{y}" width="{w}" height="{h}" rx="12"/><text class="zh {c}" x="{x+14}" y="{y+20}">{E(label)}</text>'
def ln(d,c="ln",m="a",lab=None,lx=0,ly=0,anchor="start"):
    s=f'<path class="{c}" d="{d}" marker-end="url(#{m})"/>'
    if lab: s+=f'<text class="s {c}L" x="{lx}" y="{ly}" text-anchor="{anchor}">{E(lab)}</text>'
    return s

W,H=1420,1320
g=[]
# who connects
g.append('<text class="zh mut" x="20" y="26">WHO CONNECTS</text>')
g.append(box(20,40,210,56,"ext","Customers' browsers",["web app + admin console"]))
g.append(box(250,40,200,56,"ext","Mobile & desktop apps",["push, WebRTC calling"]))
g.append(box(760,40,200,56,"ext","Desk phones / softphones",["SIP register + calls"]))
g.append(box(980,40,200,56,"ext","Carriers (PSTN)",["DIDWW, Telnyx: SIP + RTP"]))
g.append(box(1200,40,200,56,"ext","Admins & developers",["console, deploys"]))
# edge
g.append(zone(12,112,1396,96,"edge","AWS EDGE"))
g.append(box(28,140,250,56,"edge","Route 53 (DNS)",["unified · admin · api2 · sip2 · meet2"]))
g.append(box(296,140,330,56,"edge","CloudFront + AWS WAF + Shield",["HTTPS, cache, attack filter, rate limits"]))
g.append(box(760,140,420,56,"edge","AWS NLB / DNS  (your diagram)",["SIP UDP/TCP 5060, TLS 5061, WSS · fixed Elastic IPs"]))
g.append(box(1200,140,196,56,"edge","SSM Session Manager",["no public SSH"]))
# VPC
g.append(f'<rect class="z mut" x="12" y="226" width="1396" height="1080" rx="14" style="stroke-dasharray:8 5"/><text class="zh mut" x="28" y="248">AWS REGION · VPC · 2 Availability Zones</text><text class="s" x="540" y="248">every service runs at least 2 copies, one per Availability Zone</text>')
# Application column
g.append(zone(28,262,690,560,"app","APPLICATION (private)"))
g.append(box(44,292,300,70,"ops","Web app + Admin console",["React builds on S3, served by CloudFront","unified… · admin-unified…"]))
g.append(box(360,292,342,70,"edge","Application Load Balancer",["HTTPS + WebSocket (socket.io)","health checks, 2+ healthy copies"]))
g.append(box(44,378,658,112,"app","Core APIs — ECS containers, auto-scaling",
  ["default-api (api2): auth, users, roles, company, numbers, billing, plans, CRM, admin",
   "tenant-api (per-company data) · security-api (risk checks, alerts) · media-api (files)",
   "socket-api + socket-presence-api: live updates, presence, call state to browsers",
   "Every service reads its own secrets from Secrets Manager"],tag="③"))
g.append(box(44,506,322,146,"app","Contact centre & dialler",
  ["campaign-api (preview/progressive/","  predictive dialler, queues, DNC)","queue-agent-service (agent states)","contact-api (contacts, CRM data)","calendar-api · video-api"],tag="④"))
g.append(box(380,506,322,146,"app","Messaging & notifications",
  ["sms-api: SMS, MMS, fax, 10DLC,","  WhatsApp, Instagram, STOP opt-out","chat-api (team chat) · inbox","notification-api: email (SendGrid),","  push (Firebase), in-app"],tag="④"))
g.append(box(44,668,322,138,"ai","AI",
  ["Captain AI (chat widget, assistants,","  knowledge base) · chat-agent","unified3-ai-service (summaries,","  suggestions, transcription)","LiveKit AI voice agent"],tag="⑥"))
g.append(box(380,668,322,138,"app","Integrations & scheduled jobs",
  ["CRM connectors: HubSpot, Zoho, Odoo,","  EspoCRM, Pipedrive, Composio","EventBridge Scheduler → ECS tasks:","  CDR ingest, usage meter, renewals,","  recording upload, transcribe, reports"],tag="④"))
# Telephony column (user's design)
g.append(zone(732,262,664,560,"tel","TELEPHONY (your design)"))
g.append(box(748,292,300,64,"tel","Kamailio / OpenSIPS — Proxy 1",["SIP registrar, auth, flood protection"]))
g.append(box(1080,292,300,64,"tel","Kamailio / OpenSIPS — Proxy 2",["same, second AZ"]))
g.append(box(748,380,200,58,"tel","FreeSWITCH 1",["media, IVR, queues, record"]))
g.append(box(964,380,200,58,"tel","FreeSWITCH 2",["media, IVR, queues, record"]))
g.append(box(1180,380,200,58,"tel","FreeSWITCH 3",["media, IVR, queues, record"]))
g.append(box(748,462,300,104,"tel","API Gateway → call-control APIs",["(internal ALB recommended: lower latency)","fs-xml-api: dialplan / routing brain","fs-directory-manager: SIP users","IVR config · recording-control · rates"]))
g.append(box(1080,462,300,104,"tel","Call-Event Server (ESL)",["esl-manager: hangup, transfer, park,","  conference, listen/whisper/barge","call-manager-api · live-call state","publishes events to the queue"]))
g.append(box(748,582,300,74,"tel","LiveKit SIP + LiveKit server",["AI voice calls, browser WebRTC media","Jitsi video bridge + TURN (meet2)"]))
g.append(box(1080,582,300,74,"bus","AWS SQS / RabbitMQ",["call events, jobs, retries,","dead-letter queue (replaces NATS)"]))
g.append(box(748,672,632,134,"tel","Call pipeline after hang-up",
  ["FreeSWITCH writes CDR + recording  →  recording upload to S3  →  transcription + AI summary",
   "CDR ingest → call history (RDS)  →  usage meter / rating → billing  →  reports & dashboard",
   "Toll-fraud checks (costly destinations, per-company limits) run in the routing brain before dialling",
   "911 / E911: dedicated route + caller location with the carrier (to be built)"]))
# data layer
g.append(zone(28,838,1368,162,"dat","DATA (private)"))
g.append(box(44,868,300,118,"dat","Amazon RDS — MySQL",["Multi-AZ, automatic failover","main DB + 84 company DBs","call history, users, billing","point-in-time restore"]))
g.append(box(360,868,300,118,"dat","MongoDB (Atlas on AWS)",["replica set over 3 AZs","chat, AI, notifications,","campaigns, meetings","(DocumentDB only after testing)"]))
g.append(box(676,868,330,118,"dat","ElastiCache — Redis",["sessions, presence, rate limits,","LiveKit state, caches","Multi-AZ, password + TLS"]))
g.append(box(1022,868,358,118,"ops","Amazon S3  (your diagram)",["call recordings, voicemail, fax,","chat media, web builds, backups","lifecycle → Glacier, encrypted"]))
# ops
g.append(zone(28,1014,1368,100,"mut","OPERATIONS"))
ops=[("CloudWatch + SNS","logs, alarms, status page"),("Secrets Manager + KMS","keys, rotation"),("AWS Backup","DB + S3 backups, restore tests"),("GuardDuty + WAF logs","threat alerts"),("CI/CD","git → ECR images → ECS / EC2")]
for i,(t,s) in enumerate(ops): g.append(box(44+i*270,1042,256,58,"ops",t,[s]))
# external
g.append(zone(28,1130,1368,160,"ext","OUTSIDE SERVICES  (reached through the NAT Gateway, outbound only)"))
ext=[("Payments","Stripe (cards, tax)"),("Email & push","SendGrid · Firebase"),("AI vendors","Gemini · Azure OpenAI · speech-to-text"),("Carrier APIs","DIDWW · Telnyx (numbers, SMS, fax)"),("CRMs & social","HubSpot · Zoho · Salesforce · Meta")]
for i,(t,s) in enumerate(ext): g.append(box(44+i*270,1160,256,58,"ext",t,[s]))
g.append('<text class="s" x="44" y="1250">The NAT Gateway lets private services call these vendors without being reachable from the internet. Carriers still reach the SIP proxies and FreeSWITCH directly through the fixed public IPs.</text>')

# arrows
A=[]
A.append(ln("M125,96 V140","web","aW"))
A.append(ln("M345,96 V118 H460 V140","web","aW"))
A.append(ln("M278,168 H296","web","aW"))
A.append(ln("M520,196 V292","web","aW","HTTPS / WSS",528,276))
A.append(ln("M520,362 V378","web","aW"))
A.append(ln("M860,96 V140","sip","aS"))
A.append(ln("M1080,96 V140","sip","aS"))
A.append(ln("M960,196 V292","sip","aS","SIP",966,276))
A.append(ln("M1150,196 V292","sip","aS"))
A.append(ln("M898,356 V380","sip","aS"))
A.append(ln("M1064,356 V380","sip","aS"))
A.append(ln("M1230,356 V380","sip","aS"))
A.append(ln("M848,438 V462","ln","a","XML dialplan",856,454))
A.append(ln("M1280,438 V462","ln","a","ESL events",1288,454))
A.append(ln("M1230,566 V582","bus","aB"))
A.append(ln("M1080,630 H1048","bus","aB"))
A.append(ln("M702,420 H725 V409 H748","ln","a"))
A.append(ln("M194,806 V868","db","aD"))
A.append(ln("M510,806 V868","db","aD"))
A.append(ln("M840,806 V868","db","aD","read / write",848,826))
A.append(ln("M1200,806 V868","db","aD","recordings",1208,826))
A.append(ln("M1300,96 V140","ln","a"))

css='''
:root{--bg:#f6f6f3;--card:#fff;--ink:#1c1c1a;--muted:#6b6b66;--line:#d9d8d2;--soft:#efeee9;
--edge:#e8f0f8;--edgeS:#2c5d8f;--tel:#fdf3e1;--telS:#b7791f;--app:#e6f4ec;--appS:#2e7d4f;--dat:#f1ecf8;--datS:#6a4c93;--ops:#f3f3f0;--opsS:#6b6b66;--ext:#fbe9e7;--extS:#c0392b;--ai:#e3f4f6;--aiS:#1f7a85;--bus:#fce8f3;--busS:#b0306f;--arrow:#55544f}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#121211;--card:#1c1c1a;--ink:#ecebe6;--muted:#a09f99;--line:#3a3935;--soft:#2a2927;
--edge:#1a2837;--edgeS:#86b4e3;--tel:#35291a;--telS:#e3b25c;--app:#18301f;--appS:#6fc493;--dat:#281f33;--datS:#b89be0;--ops:#232321;--opsS:#a09f99;--ext:#361c1a;--extS:#ef7b6e;--ai:#15302f;--aiS:#6cc7cf;--bus:#35182a;--busS:#ef86bd;--arrow:#bdbcb6}}
:root[data-theme="dark"]{--bg:#121211;--card:#1c1c1a;--ink:#ecebe6;--muted:#a09f99;--line:#3a3935;--soft:#2a2927;
--edge:#1a2837;--edgeS:#86b4e3;--tel:#35291a;--telS:#e3b25c;--app:#18301f;--appS:#6fc493;--dat:#281f33;--datS:#b89be0;--ops:#232321;--opsS:#a09f99;--ext:#361c1a;--extS:#ef7b6e;--ai:#15302f;--aiS:#6cc7cf;--bus:#35182a;--busS:#ef86bd;--arrow:#bdbcb6}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:1320px;margin:0 auto;padding:22px 16px 60px}
h1{font-size:26px;margin:0 0 4px}h2{font-size:19px;margin:30px 0 8px}h3{font-size:16px;margin:22px 0 6px}
.sub{color:var(--muted);margin:0 0 16px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px;margin:12px 0}
.note{border-left:4px solid var(--edgeS)}.warn{border-left:4px solid var(--telS)}
.dia{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px;overflow-x:auto;margin:10px 0}
.dia svg{display:block;width:100%;height:auto}
.big svg{min-width:1000px}.flow svg{min-width:760px}
.tbl{overflow-x:auto;background:var(--card);border:1px solid var(--line);border-radius:10px}
table{border-collapse:collapse;width:100%;font-size:14px}
th,td{padding:7px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{font-size:11.5px;text-transform:uppercase;letter-spacing:.03em;color:var(--muted)}
tr:last-child td{border-bottom:none}
.small{font-size:13px;color:var(--muted)}
.legend{display:flex;flex-wrap:wrap;gap:14px;font-size:13px;color:var(--muted);margin:8px 2px}
.legend i{display:inline-block;width:14px;height:14px;border-radius:3px;margin-right:6px;vertical-align:-2px;border:1.5px solid}
.toc a{margin-right:14px;white-space:nowrap;color:var(--edgeS)}
svg text{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;fill:var(--ink)}
svg .t{font-size:13px;font-weight:650}svg .s{font-size:11px;fill:var(--muted)}svg .tag{font-size:13px;font-weight:700;fill:var(--muted)}
svg .zh{font-size:12px;font-weight:700;letter-spacing:.04em}
svg .b{stroke-width:1.5}
svg .edge{fill:var(--edge);stroke:var(--edgeS)}svg .tel{fill:var(--tel);stroke:var(--telS)}svg .app{fill:var(--app);stroke:var(--appS)}
svg .dat{fill:var(--dat);stroke:var(--datS)}svg .ops{fill:var(--ops);stroke:var(--opsS)}svg .ext{fill:var(--ext);stroke:var(--extS)}
svg .ai{fill:var(--ai);stroke:var(--aiS)}svg .bus{fill:var(--bus);stroke:var(--busS)}
svg .z{fill:none;stroke-width:1.5;stroke-dasharray:6 4}
svg .z.edge,svg .zh.edge{stroke:var(--edgeS);fill:none}svg .zh.edge{fill:var(--edgeS);stroke:none}
svg .z.app{stroke:var(--appS);fill:none}svg .zh.app{fill:var(--appS);stroke:none}
svg .z.tel{stroke:var(--telS);fill:none}svg .zh.tel{fill:var(--telS);stroke:none}
svg .z.dat{stroke:var(--datS);fill:none}svg .zh.dat{fill:var(--datS);stroke:none}
svg .z.ext{stroke:var(--extS);fill:none}svg .zh.ext{fill:var(--extS);stroke:none}
svg .z.mut{stroke:var(--muted);fill:none}svg .zh.mut{fill:var(--muted);stroke:none}
svg .ln{stroke:var(--arrow);stroke-width:1.6;fill:none}svg .lnL{fill:var(--muted)}
svg .web{stroke:var(--edgeS);stroke-width:2;fill:none}svg .webL{fill:var(--edgeS)}
svg .sip{stroke:var(--telS);stroke-width:2;fill:none}svg .sipL{fill:var(--telS)}
svg .rtp{stroke:var(--telS);stroke-width:2;fill:none;stroke-dasharray:5 4}svg .rtpL{fill:var(--telS)}
svg .bus{stroke-width:1.5}svg path.bus{stroke:var(--busS);stroke-width:2;fill:none}
svg .db{stroke:var(--datS);stroke-width:1.8;fill:none}svg .dbL{fill:var(--datS)}
svg .fl{fill:var(--card);stroke:var(--line);stroke-width:1.5}
svg .step{font-size:11px;font-weight:700;fill:var(--edgeS)}
'''
marks=''.join(f'<marker id="{i}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="var({c})"/></marker>' for i,c in [("a","--arrow"),("aW","--edgeS"),("aS","--telS"),("aB","--busS"),("aD","--datS")])
big=f'<svg viewBox="0 0 {W} {H}" role="img" aria-label="Complete application on AWS"><defs>{marks}</defs>'+''.join(g)+''.join(A)+'</svg>'

# ---------- flows ----------
def flow(title,nodes,edges,note,h=None,w=1240):
    n=len(nodes); left=20; sp=(w-2*left)/n; bw=min(176,sp-16); cx={}
    rows=len(edges); H=96+rows*40+20
    s=[f'<svg viewBox="0 0 {w} {H}" role="img" aria-label="{E(title)}"><defs>{marks}</defs>']
    for i,(nid,lab,sub,c) in enumerate(nodes):
        x=left+i*sp+sp/2; cx[nid]=x
        s.append(f'<line x1="{x:.0f}" y1="70" x2="{x:.0f}" y2="{H-10}" stroke="var(--line)" stroke-width="1.5" stroke-dasharray="4 4"/>')
        s.append(f'<rect class="b {c}" x="{x-bw/2:.0f}" y="10" width="{bw:.0f}" height="58" rx="9"/><text class="t" x="{x:.0f}" y="34" text-anchor="middle">{E(lab)}</text><text class="s" x="{x:.0f}" y="52" text-anchor="middle">{E(sub)}</text>')
    for k,(a_,b_,lab,kind) in enumerate(edges):
        y=100+k*40; xa,xb=cx[a_],cx[b_]; cls=kind if kind!="back" else "ln"
        m={"web":"aW","sip":"aS","rtp":"aS","bus":"aB","db":"aD"}.get(kind,"a")
        d=6 if xb>xa else -6
        s.append(f'<path class="{cls}" d="M{xa+d:.0f},{y} H{xb-d:.0f}" marker-end="url(#{m})"/>')
        s.append(f'<text class="step" x="{(xa+xb)/2:.0f}" y="{y-7}" text-anchor="middle">{k+1}. {E(lab)}</text>')
    s.append('</svg>')
    return f'<h3>{E(title)}</h3><div class="dia flow">{"".join(s)}</div><p class="small">{note}</p>'

F=[]
F.append(flow("1 · SIP account registration (your design)",
 [("ph","Desk phone / app","REGISTER","ext"),("nlb","AWS NLB","fixed IP, 5060/5061","edge"),("px","Proxy 1 / Proxy 2","Kamailio/OpenSIPS","tel"),("dir","SIP users API","fs-directory-manager","tel"),("db","RDS","users, devices","dat")],
 [("ph","nlb","REGISTER","sip"),("nlb","px","balanced","sip"),("px","dir","check password","ln"),("dir","db","read user","db"),("px","ph","200 OK / 401","back")],
 "The NLB spreads registrations over both proxies. The proxy asks the directory service (backed by RDS) whether the user and password are valid, and remembers where the phone is so calls can reach it. Suspended users are refused here.",h=170))
F.append(flow("2 · Outbound call (your design, with routing and billing added)",
 [("u","User","INVITE","ext"),("px","Proxy","auth, limits","tel"),("fs","FreeSWITCH","Leg A","tel"),("rt","Routing brain","fs-xml-api","tel"),("cr","Carrier / PSTN","Leg B","ext"),("pipe","After hang-up","CDR → billing","app")],
 [("u","px","INVITE (leg A)","sip"),("px","fs","INVITE","sip"),("fs","rt","where should this call go?","ln"),("rt","fs","caller ID, carrier, fraud + country check","back"),("fs","cr","INVITE (leg B)","sip"),("cr","fs","200 OK: call answered","back"),("fs","u","200 OK (audio flows as RTP)","back"),("fs","pipe","hang-up: CDR + recording","ln")],
 "The routing brain decides caller ID, which carrier, whether the company may call that country and whether the call looks like toll fraud, before FreeSWITCH dials leg B. After hang-up the CDR is priced, and the recording goes to S3.",h=180))
F.append(flow("3 · Inbound call (your design, with routing targets added)",
 [("c","Customer","dials a number","ext"),("cr","Carrier / PSTN","DIDWW","ext"),("px","Proxy","Kamailio/OpenSIPS","tel"),("fs","FreeSWITCH","IVR, queue, record","tel"),("rt","Routing brain","hours, IVR, queue, AI","tel"),("ag","Agent / user","softphone, desk phone","ext")],
 [("c","cr","dials the number","sip"),("cr","px","INVITE (leg A)","sip"),("px","fs","INVITE","sip"),("fs","rt","which target? (hours, holidays, blocks)","ln"),("rt","fs","IVR / queue / person / AI / voicemail","back"),("fs","ag","INVITE (leg B) to a free agent","sip"),("ag","fs","200 OK: agent answers","back"),("fs","c","connected (RTP audio)","back")],
 "The routing brain checks opening hours and holidays, blocked numbers and the company's rules, then sends the call to an IVR menu, a queue (the queue-agent service picks a free agent), a person, the AI agent or voicemail.",h=180))
F.append(flow("4 · Web app and API request (added)",
 [("br","Browser","web app","ext"),("cf","CloudFront + WAF","HTTPS, filter","edge"),("alb","Load balancer","ALB","edge"),("api","default-api","auth + permission","app"),("db","RDS / Mongo / Redis","data","dat"),("sk","socket-api","live updates","app")],
 [("br","cf","HTTPS","web"),("cf","alb","allowed request","web"),("alb","api","healthy copy","web"),("api","db","read / write","db"),("api","sk","event","bus"),("sk","br","push update (WSS)","back")],
 "Every request passes the WAF (attack filter and rate limits) before it reaches the APIs. The API checks the login and the permission, then works with the data. Changes are pushed to other open screens over the socket connection.",h=180))
F.append(flow("5 · AI voice call (added)",
 [("c","Caller","dials an AI number","ext"),("fs","FreeSWITCH","routing brain → AI","tel"),("lk","LiveKit SIP + server","audio rooms","tel"),("ag","LiveKit AI agent","voice agent","ai"),("v","AI vendors","speech + LLM","ext"),("db","Mongo / RDS","transcript, usage","dat")],
 [("c","fs","INVITE","sip"),("fs","lk","SIP to LiveKit","sip"),("lk","ag","join room","ln"),("ag","v","speech ↔ text","ln"),("ag","db","transcript + minutes used","db"),("ag","fs","transfer to a person","back")],
 "The AI agent answers, uses the company's knowledge base, and can hand the caller to a person. Every AI minute must be written as usage so it can be billed (today it is not).",h=180))
F.append(flow("6 · SMS / WhatsApp message (added)",
 [("cr","Carrier / Meta","webhook","ext"),("api","default-api","webhook route","app"),("sms","sms-api","STOP check, store","app"),("q","SQS / RabbitMQ","queue","bus"),("in","Inbox","socket push","app"),("db","RDS / Mongo","messages","dat")],
 [("cr","api","inbound message","web"),("api","sms","internal call + secret","ln"),("sms","q","message event","bus"),("q","in","deliver","bus"),("sms","db","save + opt-out","db"),("in","cr","reply (outbound)","back")],
 "Inbound texts are checked for STOP/START/HELP before anything else, stored, and pushed to the agent's inbox. Replies go back out through the carrier or Meta. Each message is metered for billing.",h=180))
F.append(flow("7 · After the call: recordings, history, billing (added)",
 [("fs","FreeSWITCH","CDR + WAV","tel"),("up","Recording upload","scheduled job","app"),("s3","Amazon S3","recordings","ops"),("tr","Transcribe + AI","summary","ai"),("cdr","CDR ingest","scheduled job","app"),("bill","Usage meter","rating, billing","app")],
 [("fs","up","recording file","ln"),("up","s3","store + link","ln"),("s3","tr","transcribe","ln"),("fs","cdr","CDR file","ln"),("cdr","bill","call history → price","db")],
 "These jobs are what stopped silently when the platform moved servers in September. On AWS they run as EventBridge schedules with alarms, so a stopped job is noticed within minutes.",h=190))

# ---------- page ----------
html_page=f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>AWS Complete Architecture</title><style>{css}</style></head><body><main>
<h1>AWS cloud architecture: complete application</h1>
<p class="sub">30 Sep 2026 · your telephony diagram (Kamailio/OpenSIPS, FreeSWITCH, API Gateway, SQS/RabbitMQ, RDS, S3, Call-Event Server) kept as drawn, with the rest of the application added · a proposal: nothing is built on AWS yet</p>
<p class="toc small"><a href="#all">Full diagram</a><a href="#flows">Flows</a><a href="#map">What runs where</a><a href="#notes">Notes on the telephony diagram</a><a href="#decide">Decisions</a></p>
<div class="card note"><b>How to read it.</b> The <b>orange</b> half on the right is your telephony design. The <b>green</b> half on the left is the rest of the application: web app, APIs, contact centre, messaging, AI and integrations. Both sit on one shared <b>data</b> layer (purple) and one set of <b>operations</b> services. Only the load balancers and the SIP/media servers face the internet; everything else is private.</div>
<h2 id="all">Full diagram</h2>
<div class="dia big">{big}</div>
<div class="legend"><span><i style="background:var(--edge);border-color:var(--edgeS)"></i>AWS edge / load balancing</span><span><i style="background:var(--tel);border-color:var(--telS)"></i>Telephony (your design)</span><span><i style="background:var(--app);border-color:var(--appS)"></i>Application services</span><span><i style="background:var(--ai);border-color:var(--aiS)"></i>AI</span><span><i style="background:var(--bus);border-color:var(--busS)"></i>Queue</span><span><i style="background:var(--dat);border-color:var(--datS)"></i>Data</span><span><i style="background:var(--ops);border-color:var(--opsS)"></i>Storage & operations</span><span><i style="background:var(--ext);border-color:var(--extS)"></i>Outside the platform</span><span>orange = SIP · blue = web/API · grey = internal calls · purple = database · pink = queue</span></div>
<h2 id="flows">Flows</h2>
<p class="small">1–3 are the flows from your diagram, with the steps our platform actually performs added. 4–7 are new.</p>
{''.join(F)}
<h2 id="map">What runs where</h2>
<div class="tbl"><table><thead><tr><th>Part</th><th>Services (as they exist today)</th><th>AWS</th></tr></thead><tbody>
<tr><td><b>SIP proxies</b></td><td>Kamailio (OpenSIPS works too)</td><td>2 × EC2 with Elastic IPs behind the NLB, one per Availability Zone</td></tr>
<tr><td><b>Media</b></td><td>FreeSWITCH (3 servers in your design), IVR, queues, recording</td><td>3 × EC2 (compute-optimised), public IPs for RTP, recordings to S3</td></tr>
<tr><td><b>Call-control APIs</b></td><td>fs-xml-api (routing brain, dialplan), fs-directory-manager, callcenter-config-shim, fs-configuration-manager (IVR), recording-control, call-manager-api (rates)</td><td>ECS or EC2 behind an <b>internal</b> load balancer (your diagram shows API Gateway)</td></tr>
<tr><td><b>Call-Event Server</b></td><td>esl-manager, queue-agent-service, live-call state</td><td>EC2 or ECS next to FreeSWITCH, publishing to SQS/RabbitMQ</td></tr>
<tr><td><b>AI voice + meetings</b></td><td>LiveKit SIP, LiveKit server, LiveKit AI agent, Jitsi, TURN</td><td>EC2 with public IPs (WebRTC media)</td></tr>
<tr><td><b>Core APIs</b></td><td>default-api, tenant-api, security-api, media-api, socket-api, socket-presence-api</td><td>ECS (Fargate) behind the ALB, auto-scaling</td></tr>
<tr><td><b>Contact centre, messaging, integrations</b></td><td>campaign-api, contact-api, calendar-api, video-api, sms-api, chat-api, notification-api, CRM connectors</td><td>ECS services</td></tr>
<tr><td><b>AI apps</b></td><td>Captain AI, chat-agent, unified3-ai-service</td><td>ECS services (outbound to AI vendors)</td></tr>
<tr><td><b>Scheduled jobs</b></td><td>cdr-ingest, usage-meter, recording-upload, call-transcribe, voicemail-process, renewals, reports</td><td>EventBridge Scheduler → ECS tasks, with CloudWatch alarms</td></tr>
<tr><td><b>Queue</b></td><td>NATS today</td><td>SQS / RabbitMQ (Amazon MQ) as in your diagram, with dead-letter queues</td></tr>
<tr><td><b>Data</b></td><td>MySQL (main + 84 company DBs), MongoDB, Redis</td><td>RDS MySQL Multi-AZ · MongoDB Atlas on AWS · ElastiCache Redis</td></tr>
<tr><td><b>Files</b></td><td>recordings, voicemail, fax, chat media, backups, web builds</td><td>S3 (+ Glacier), CloudFront for the web builds</td></tr>
</tbody></table></div>
<h2 id="notes">Notes on the telephony diagram</h2>
<div class="card warn"><ol>
<li><b>All three FreeSWITCH boxes are labelled "FreeSWITCH - 1".</b> Numbering them 1, 2, 3 makes it clear they are separate servers. The arrows between them (right to left) suggest calls hop between FreeSWITCH servers; normally the proxies spread calls over them and they do not pass calls to each other.</li>
<li><b>API Gateway for call control.</b> FreeSWITCH asks the routing brain for every call (XML dialplan and SIP user lookups). An <b>internal Application Load Balancer</b> is faster and cheaper for this than API Gateway, which suits the public web APIs better.</li>
<li><b>SQS vs RabbitMQ.</b> Today the platform uses NATS. SQS is fully managed and has dead-letter queues (nothing is silently lost); RabbitMQ (Amazon MQ) is closer to how the services talk today. Either removes the "message with no listener is dropped" problem, if consumers are monitored.</li>
<li><b>RDS is not the only database.</b> The platform also needs MongoDB (chat, AI, campaigns, meetings) and Redis (sessions, presence). Both are added in the diagram.</li>
<li><b>Media needs public IPs.</b> The NLB carries SIP signalling, but call audio (RTP) goes straight to FreeSWITCH, so each FreeSWITCH server needs its own Elastic IP and an allowed RTP port range.</li>
<li><b>911 / E911</b> is not in either diagram. It needs its own route, the caller's location and an on-site alert (US law) before any launch.</li>
</ol></div>
<h2 id="decide">Decisions that are yours</h2>
<div class="card"><ol>
<li><b>Region:</b> nearest to the callers and carriers. Most numbers are US, so a US region gives better call audio for US calls; your current AWS server is in Mumbai.</li>
<li><b>API Gateway or internal load balancer</b> for call control.</li>
<li><b>SQS or RabbitMQ</b> for the queue.</li>
<li><b>MongoDB Atlas</b> (managed) or self-run MongoDB on EC2.</li>
<li><b>Kamailio or OpenSIPS:</b> the platform runs Kamailio today, so staying with it avoids a rewrite of the proxy configuration.</li>
</ol></div>
<p class="small">Related: docs/AWS-HOSTING-STRUCTURE-2026-09-30.html (the five-layer view) and docs/ARCHITECTURE-FIVE-HOST-BASE-2026-09-28.md (owner decision and inventory).</p>
</main></body></html>'''
open(OUT,'w').write(html_page); print('written',len(html_page))
