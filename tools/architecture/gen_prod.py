#!/usr/bin/env python3
"""Production AWS design for 1,000 concurrent calls: diagram with names, sizing, naming/network, readiness. Writes .drawio."""
import html, os
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "gen_drawio.py")).read()
exec(src.split("pages = []")[0])
from xml.sax.saxutils import quoteattr
OUT = "/home/ucaas/mycountrymobile-web/docs/AWS-PRODUCTION-1000-CALLS-2026-09-30.drawio"
R = "use1"   # region code in names (us-east-1); change to aps1 for Mumbai
N = lambda role, az=None, nn=None: "-".join(x for x in ["mcm", "prod", R, role, az, nn] if x)
pages = []

# ---------------- Page 1: production diagram ----------------
p = Page("1 · Production — 1,000 concurrent calls", 1720, 1510); pages.append(p)
p.text(20, 0, 1680, "MyCountryMobile Unified — AWS production design for 1,000 concurrent calls (proposal, 30 Sep 2026). Names follow mcm-prod-use1-&lt;role&gt;-&lt;az&gt;-&lt;nn&gt;. Survives the loss of a whole Availability Zone.", 14, "#1C1C1A", bold=True)
u = [p.box(20, 40, 250, 58, "ext", "Agents' browsers & apps", ["~1,500 agents · WebRTC · socket.io"]),
     p.box(290, 40, 230, 58, "ext", "Customers & admins", ["web app · admin console"]),
     p.box(900, 40, 250, 58, "ext", "Desk phones / softphones", ["~2,000 SIP registrations"]),
     p.box(1170, 40, 270, 58, "ext", "Carriers — DIDWW / Telnyx", ["trunks sized for 1,200 channels, 60 CPS"]),
     p.box(1460, 40, 240, 58, "ext", "Admins / developers", ["SSM only, no public SSH"])]
p.zone(12, 112, 1696, 94, "edge", "EDGE (global)")
r53 = p.box(28, 138, 300, 60, "edge", "Route 53 — mycountrymobile.com", ["app · api2 · admin · meet · status · sip"], "route53")
cf = p.box(346, 138, 330, 60, "edge", "CloudFront " + N("cf-web") + " + WAF " + N("waf"), ["HTTPS, cache, attack filter, rate limits"], "cloudfront")
nlb = p.box(900, 138, 540, 60, "edge", "NLB " + N("nlb-sip") + " · 2 Elastic IPs (one per AZ)", ["UDP/TCP 5060 · TLS 5061 · WSS 443 → Kamailio  (sip.mycountrymobile.com)"], "nlb")
ssm = p.box(1460, 138, 240, 60, "edge", "SSM Session Manager", ["audited admin access"], "ssm")
p.zone(12, 222, 1696, 1096, "ops", "REGION us-east-1 · VPC " + N("vpc") + " 10.20.0.0/16")
p.text(1300, 226, 400, "every tier has capacity in both AZs; one AZ alone carries 1,200 calls", 11, "#6B6B66", "right")
alb = p.box(620, 262, 480, 58, "edge", "Public ALB " + N("alb-web"), ["HTTPS + WebSocket → ECS services in both AZs"], "alb")
albi = p.box(620, 334, 480, 58, "edge", "Internal ALB " + N("alb-voice"), ["call-control API for FreeSWITCH (dialplan, directory)"], "alb")

def az(x0, a, cidr):
    p.zone(x0, 406, 830, 740, "mut" if False else "ops", "AVAILABILITY ZONE us-east-1" + a + "   (subnets " + cidr + ")")
    ids = {}
    p.zone(x0 + 12, 434, 806, 238, "tel", "Public voice subnets · sn-pub-sip-" + a + " / sn-pub-media-" + a)
    ids["sip"] = p.box(x0 + 24, 462, 250, 88, "tel", N("sip", a, "01"), ["Kamailio (SIP edge, registrar)", "c7i.xlarge · 4 vCPU · 8 GB", "Elastic IP · pike + fail2ban", "dispatcher → FreeSWITCH (health-checked)"], "ec2", size=10)
    ids["fs"] = []
    for i in range(3):
        ids["fs"].append(p.box(x0 + 288 + i * 176, 462, 166, 110, "tel", N("fs", a, "0%d" % (i + 1)), ["FreeSWITCH", "c7i.4xlarge · 16 vCPU", "32 GB · gp3 200 GB", "Elastic IP · RTP", "≤ 400 calls each"], "ec2", size=10))
    ids["ce"] = p.box(x0 + 24, 562, 250, 98, "tel", N("callevt", a, "01"), ["Call-Event Server (ESL)", "esl-manager + queue-agent", "c7i.large · runs next to FS", "publishes to Amazon MQ"], "ec2", size=10)
    ids["lk"] = p.box(x0 + 288, 584, 250, 76, "tel", N("lk", a, "01") + " · " + N("jvb", a, "01"), ["LiveKit + LiveKit SIP (AI voice)", "Jitsi bridge + TURN · c7i.2xlarge ×2"], "ec2", size=10)
    ids["nat"] = p.box(x0 + 552, 584, 254, 76, "ops", "NAT Gateway " + N("nat", a), ["outbound only: Stripe, SendGrid,", "AI vendors, carrier APIs, CRMs"], "nat", size=10)
    p.zone(x0 + 12, 684, 806, 262, "app", "Private app subnet · sn-prv-app-" + a + " · ECS cluster " + N("ecs"))
    svc = [("default-api", "2–6 tasks · 2 vCPU/4 GB"), ("socket-api + presence", "2–4 · WebSocket"), ("tenant / security / media", "1–3 each"),
           ("fs-xml-api (routing brain)", "2–4 · behind alb-voice"), ("fs-directory / IVR config", "2 each · alb-voice"), ("campaign-api (dialler)", "1–2 · leader election"),
           ("sms / chat / notification", "1–3 each"), ("AI: Captain, unified3, agents", "1–4 each"), ("CRM connectors · jobs", "1 each · EventBridge")]
    for i, (t, s) in enumerate(svc):
        p.box(x0 + 24 + (i % 3) * 262, 712 + (i // 3) * 76, 250, 64, "ai" if t.startswith("AI") else "app", t, [s], "ecs" if i != 8 else "events", size=10)
    p.zone(x0 + 12, 958, 806, 176, "dat", "Private data subnet · sn-prv-data-" + a)
    ids["rds"] = p.box(x0 + 24, 986, 250, 136, "dat", "RDS MySQL " + ("primary" if a == "a" else "standby"), [N("rds-mysql"), "db.r7g.2xlarge · 8 vCPU · 64 GB", "gp3 1 TB, auto-grow", "Multi-AZ " + ("(writer)" if a == "a" else "(automatic failover)"), "+ read replica for reports" if a == "b" else "main DB + 84 company DBs"], "rds", size=10)
    ids["redis"] = p.box(x0 + 288, 986, 250, 136, "dat", "ElastiCache Redis " + ("primary" if a == "a" else "replica"), [N("redis"), "cache.r7g.large", "Multi-AZ, automatic failover", "sessions, presence, rate limits"], "redis", size=10)
    ids["mongo"] = p.box(x0 + 552, 986, 254, 136, "dat", "MongoDB Atlas node (" + a + ")", [N("mongo"), "M40 · 3-node replica set", "(third node in us-east-1c)", "VPC peering / PrivateLink"], "docdb", size=10)
    return ids

A = az(20, "a", "10.20.0.0/19")
B = az(870, "b", "10.20.32.0/19")
# shared
p.zone(20, 1160, 1680, 150, "ops", "SHARED SERVICES (regional)")
sh = [("S3 buckets", [N("recordings"), N("media"), N("web") + " · " + N("backups")], "s3"),
      ("Amazon MQ (RabbitMQ)", [N("mq"), "mq.m7g.large · 3-node cluster", "call events, jobs, dead-letter"], "sqs"),
      ("Secrets Manager + KMS", ["mcm/prod/<service>/<key>", "rotation on, no .env files"], "secrets"),
      ("Monitoring", ["CloudWatch + SNS alarms", "Homer SIP capture " + N("homer", "a", "01"), "GuardDuty · AWS Backup"], "cw"),
      ("Deploys", ["ECR " + N("ecr") + "/<service>", "CI → images → ECS rolling", "EC2 via SSM + AMIs"], "ecr")]
for i, (t, ls, ic) in enumerate(sh):
    p.box(36 + i * 332, 1190, 316, 108, "ops", t, ls, ic, size=10)
p.zone(12, 1332, 1696, 120, "ext", "OUTSIDE SERVICES (outside AWS)")
for i, (t, s) in enumerate([("Carrier trunks", "DIDWW / Telnyx: 1,200 channels, 60 CPS, 2 trunks"), ("Payments", "Stripe"), ("Email & push", "SendGrid · Firebase"), ("AI vendors", "Gemini · Azure OpenAI · STT"), ("CRMs & social", "HubSpot · Zoho · Salesforce · Meta")]):
    p.box(36 + i * 332, 1362, 316, 58, "ext", t, [s], size=10)
p.text(20, 1466, 1680, "Voice path: carrier / phone → NLB → Kamailio (either AZ) → least-loaded healthy FreeSWITCH (any AZ) → RTP audio directly to that FreeSWITCH's Elastic IP. Web path: browser → CloudFront + WAF → public ALB → ECS. Call control: FreeSWITCH → internal ALB → routing brain on ECS.", 11)
# edges
p.edge(u[0], cf, "web", ex=("0.5","1"), en=("0.25","0"), pts=[(145,112),(428,112)]); p.edge(u[1], r53, "web", ex=("0.2","1"), en=("0.8","0")); p.edge(r53, cf, "web"); p.edge(cf, alb, "web", "HTTPS / WSS")
p.edge(u[2], nlb, "sip"); p.edge(u[3], nlb, "sip"); p.edge(u[4], ssm, "ln")
p.edge(nlb, A["sip"], "sip", "SIP", ex=("0.12","1"), en=("0.5","0"), pts=[(965,250),(149,250)]); p.edge(nlb, B["sip"], "sip", ex=("0.5","1"), en=("0.5","0"), pts=[(1170,250),(1170,420),(1025,420)])
p.edge(A["sip"], A["fs"][0], "sip"); p.edge(B["sip"], B["fs"][0], "sip")
p.edge(A["fs"][2], albi, "ln", "dialplan", ex=("0.5", "0"), en=("0", "0.5")); p.edge(B["fs"][0], albi, "ln", "", ex=("0.5", "0"), en=("1", "0.5"))

# ---------------- Page 2: capacity & sizing ----------------
def table_page(name, intro, header, rows, widths, h=None, note=""):
    pg = Page(name, 1720, h or (140 + 34 * len(rows) + 120)); pages.append(pg)
    pg.text(20, 0, 1680, name, 15, "#1C1C1A", bold=True)
    pg.text(20, 30, 1680, intro, 12, "#444444")
    th = "".join('<th style="text-align:left;padding:6px 8px;border-bottom:2px solid #999;background:#F3F3F0;width:%dpx">%s</th>' % (w, html.escape(c)) for c, w in zip(header, widths))
    tr = "".join("<tr>" + "".join('<td style="padding:6px 8px;border-bottom:1px solid #DDD;vertical-align:top">%s</td>' % c for c in r) + "</tr>" for r in rows)
    val = '<table style="border-collapse:collapse;font-size:12px;width:100%%"><tr>%s</tr>%s</table>' % (th, tr)
    pg.add('<mxCell id="%s" value=%s style="text;html=1;whiteSpace=wrap;overflow=fill;align=left;verticalAlign=top;fontSize=12;" vertex="1" parent="1"><mxGeometry x="20" y="70" width="1680" height="%d" as="geometry"/></mxCell>' % (pg.id(), quoteattr(val), 40 + 34 * len(rows)))
    if note: pg.text(20, 90 + 34 * len(rows) + 30, 1680, note, 12, "#444444")

B_ = lambda s: "<b>%s</b>" % s
table_page("2 · Capacity & sizing for 1,000 concurrent calls",
 "Assumptions: 1,000 simultaneous calls at peak, average call 3 minutes, ~1,500 agents online, up to 60 new calls per second during predictive dialling bursts, every call recorded, some WebRTC (Opus) calls transcoded to G.711. Numbers are planning figures; they must be proven with a load test (SIPp + WebRTC bots) at 1,200 calls before go-live.",
 ["Tier", "Name(s)", "Instance / plan", "Count", "Load it must carry", "Why this size"],
 [[B_("SIP edge"), N("sip", "a|b", "01"), "c7i.xlarge (4 vCPU, 8 GB)", "2 (1 per AZ)", "~2,000 registrations, 60 CPS, ~1,500 WSS/TLS connections", "Kamailio handles thousands of CPS per core; TLS/WSS is the main cost. One node alone carries the full load."],
  [B_("FreeSWITCH media"), N("fs", "a|b", "01..03"), "c7i.4xlarge (16 vCPU, 32 GB, gp3 200 GB)", "6 (3 per AZ)", "1,000 calls ≈ 2,000 media legs, recording, some transcoding", "Rated ≤ 400 calls each at ≤ 60% CPU with recording + partial transcoding. 6 × 400 = 2,400; losing a whole AZ leaves 1,200 ≥ 1,000."],
  [B_("Call-event (ESL)"), N("callevt", "a|b", "01"), "c7i.large", "2 (+ sidecar per FS)", "hang-up / transfer / park / monitor events for 1,000 calls", "Light CPU; kept next to FreeSWITCH for low latency."],
  [B_("Routing brain + directory"), "ECS: fs-xml-api, fs-directory, IVR config", "Fargate 2 vCPU / 4 GB", "4 → 8 tasks", "~60 lookups/s peak (dialplan + auth)", "Latency-critical; internal ALB, not API Gateway."],
  [B_("RTP bandwidth"), "—", "—", "—", "≈ 180 Mbit/s each way (G.711 incl. overhead), ≈ 200,000 packets/s total", "Spread over 6 nodes ≈ 35k pps each; well inside c7i limits."],
  [B_("Core APIs"), "ECS: default-api, tenant, security, media", "Fargate 2 vCPU / 4 GB", "6 → 18 tasks", "1,500 agents' screens + dialler + webhooks", "Auto-scale on CPU and request count; 2+ tasks per AZ."],
  [B_("Realtime"), "ECS: socket-api, socket-presence", "Fargate 2 vCPU / 4 GB", "4 → 8 tasks", "~1,500 WebSocket connections, presence for 2,000 users", "Sticky sessions on the ALB; Redis adapter."],
  [B_("Dialler & queues"), "ECS: campaign-api, queue-agent", "Fargate 2 vCPU / 4 GB", "2 each (leader election)", "predictive dialling up to 60 CPS", "Only one leader dials; the other takes over."],
  [B_("AI voice"), N("lk", "a|b", "01") + " + agent tasks", "c7i.2xlarge + Fargate", "2 + scale", "sized separately per AI call volume (e.g. 100 AI calls)", "Each AI call needs speech-to-text + LLM; cost grows per call."],
  [B_("MySQL"), N("rds-mysql"), "db.r7g.2xlarge Multi-AZ + 1 read replica", "1 + standby + replica", "≈ 160,000 calls/day → 5 M CDR rows/month", "Replica takes reports so dashboards never slow calls."],
  [B_("MongoDB"), N("mongo"), "Atlas M40, 3 nodes", "3", "chat, AI, campaigns, meetings", "Replica set across 3 AZs."],
  [B_("Redis"), N("redis"), "cache.r7g.large Multi-AZ", "2", "sessions, presence, rate limits", "Automatic failover."],
  [B_("Queue"), N("mq"), "Amazon MQ RabbitMQ mq.m7g.large", "3-node cluster", "call events + jobs", "Durable queues, dead-letter, consumer monitoring."],
  [B_("Recordings"), N("recordings"), "S3 Standard → Glacier after 90 days", "—", "≈ 8,000 call-hours/day ≈ 115 GB/day as MP3 (≈ 3.5 TB/month); ~8× more if kept as WAV", "Convert to MP3/Opus on upload; lifecycle rules."],
  [B_("Carrier trunks"), "DIDWW / Telnyx", "capacity group ≥ 1,200 channels, ≥ 60 CPS", "2 carriers", "today: 5 inbound channels in total", "The first hard limit; order before anything else."]],
 [170, 280, 260, 150, 380, 440])

# ---------------- Page 3: naming, network, security ----------------
table_page("3 · Naming, network and security groups",
 "Naming: mcm-&lt;env&gt;-&lt;region&gt;-&lt;role&gt;-&lt;az&gt;-&lt;nn&gt; (e.g. mcm-prod-use1-fs-a-01). Tags on everything: Project=mcm, Env=prod, Role=&lt;role&gt;, Owner, CostCenter. Use aps1 instead of use1 if the region is Mumbai. Internal DNS: Route 53 private zone mcm.internal (fs-a-01.voice.mcm.internal).",
 ["Item", "Name", "Value / rule"],
 [[B_("VPC"), N("vpc"), "10.20.0.0/16 · us-east-1a, us-east-1b (+ 1c for MongoDB)"],
  [B_("Public SIP subnets"), "sn-pub-sip-a / -b", "10.20.0.0/24 · 10.20.32.0/24"],
  [B_("Public media subnets"), "sn-pub-media-a / -b", "10.20.1.0/24 · 10.20.33.0/24 (Elastic IP per FreeSWITCH)"],
  [B_("Public ALB/NAT subnets"), "sn-pub-edge-a / -b", "10.20.2.0/24 · 10.20.34.0/24"],
  [B_("Private app subnets"), "sn-prv-app-a / -b", "10.20.8.0/21 · 10.20.40.0/21 (ECS tasks)"],
  [B_("Private data subnets"), "sn-prv-data-a / -b", "10.20.16.0/24 · 10.20.48.0/24"],
  [B_("SG: SIP NLB → Kamailio"), "sg-" + N("sip-edge"), "in: UDP/TCP 5060, TCP 5061, TCP 443 (WSS) from carriers' IP list + phones · out: SIP to sg-fs"],
  [B_("SG: FreeSWITCH"), "sg-" + N("fs"), "in: SIP 5080 only from sg-sip-edge · RTP UDP 16384–32768 from anywhere · ESL 8021 only from sg-callevt · nothing else"],
  [B_("SG: call-event"), "sg-" + N("callevt"), "out: ESL to sg-fs, AMQP to sg-mq"],
  [B_("SG: public ALB"), "sg-" + N("alb-web"), "in: 443 from CloudFront prefix list only"],
  [B_("SG: internal voice ALB"), "sg-" + N("alb-voice"), "in: 443/80 from sg-fs only"],
  [B_("SG: app (ECS)"), "sg-" + N("app"), "in: from sg-alb-web / sg-alb-voice on service ports only"],
  [B_("SG: data"), "sg-" + N("data"), "in: 3306 / 6379 from sg-app and sg-callevt only; no public access"],
  [B_("SG: queue"), "sg-" + N("mq"), "in: 5671 (AMQPS) from sg-app and sg-callevt"],
  [B_("Public DNS"), "Route 53", "app., api2., admin., meet., status. → CloudFront · sip. → NLB (2 Elastic IPs)"],
  [B_("Secrets"), "Secrets Manager", "mcm/prod/<service>/<key> · one secret per service · automatic rotation · KMS key " + N("kms")]],
 [260, 360, 1060])

# ---------------- Page 4: readiness ----------------
table_page("4 · Is this ready for live production?",
 "The AWS design is a sound production shape. On its own it is not enough: these items decide whether 1,000 calls actually work. P0 = must be done before live traffic.",
 ["#", "Item", "Why it matters", "Priority"],
 [["1", B_("Carrier capacity"), "DIDWW currently allows 5 inbound calls at once in total. Order ≥ 1,200 channels and ≥ 60 CPS, on two carriers, with the new Elastic IPs allow-listed.", "P0"],
  ["2", B_("Load test at 1,200 calls"), "The live switch has never carried more than 24 calls at once. SIPp + WebRTC bot test, including recording, IVR, queues and the dialler, before any customer traffic.", "P0"],
  ["3", B_("Application blockers from the audit"), "Open security holes (login key, no-login routes, number-list leak), hand-patched code with no git baseline, SMS and IVR broken. Infrastructure does not fix these.", "P0"],
  ["4", B_("911 / E911"), "Emergency routing, caller location and on-site alerts (US law) must exist before live calling.", "P0"],
  ["5", B_("Kamailio dispatcher + health checks"), "Calls go only to healthy FreeSWITCH nodes; a crashed node is taken out within seconds. Calls on a node that dies are dropped: document this.", "P0"],
  ["6", B_("Media on public IPs"), "Each FreeSWITCH needs its own Elastic IP and correct ext-rtp-ip / ext-sip-ip (the September outage was a wrong advertised address).", "P0"],
  ["7", B_("SIP monitoring"), "Homer SIP capture + per-node call and CPU alarms: without it 1,000-call faults cannot be diagnosed.", "P1"],
  ["8", B_("Routing brain latency"), "Every call asks the routing API; use the internal ALB (not API Gateway) and keep it in the same AZs.", "P1"],
  ["9", B_("Backups + disaster recovery"), "RDS/Atlas point-in-time restore tested; S3 cross-region copy of recordings; a written plan for a region loss.", "P1"],
  ["10", B_("Deploy from git"), "Containers and AMIs built only from git; no hand edits on servers.", "P1"]],
 [40, 320, 1180, 120])

doc = '<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="app.diagrams.net" agent="MyCountryMobile architecture generator" version="24.0.0" type="device">' + "".join(pg.xml() for pg in pages) + "</mxfile>\n"
open(OUT, "w").write(doc); print("pages", len(pages), "bytes", len(doc))
