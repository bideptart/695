#!/usr/bin/env python3
"""Builds a diagrams.net (.drawio) file: complete AWS architecture + five-layer view + 7 sequence flows."""
import html, itertools
from xml.sax.saxutils import quoteattr
OUT = "/home/ucaas/mycountrymobile-web/docs/AWS-ARCHITECTURE-2026-09-30.drawio"

C = {  # fill, stroke
 "ext": ("#FBE9E7", "#C0392B"), "edge": ("#E8F0F8", "#2C5D8F"), "tel": ("#FDF3E1", "#B7791F"),
 "app": ("#E6F4EC", "#2E7D4F"), "ai": ("#E3F4F6", "#1F7A85"), "bus": ("#FCE8F3", "#B0306F"),
 "dat": ("#F1ECF8", "#6A4C93"), "ops": ("#F3F3F0", "#6B6B66")}
ICON = {  # aws4 resource icon, colour
 "route53": ("route_53", "#8C4FFF"), "cloudfront": ("cloudfront", "#8C4FFF"), "waf": ("waf", "#DD344C"),
 "nlb": ("network_load_balancer", "#8C4FFF"), "alb": ("application_load_balancer", "#8C4FFF"),
 "ec2": ("ec2", "#ED7100"), "ecs": ("ecs", "#ED7100"), "rds": ("rds", "#C925D1"), "s3": ("s3", "#7AA116"),
 "sqs": ("sqs", "#E7157B"), "redis": ("elasticache", "#C925D1"), "cw": ("cloudwatch", "#E7157B"),
 "secrets": ("secrets_manager", "#DD344C"), "backup": ("backup", "#7AA116"), "guard": ("guardduty", "#DD344C"),
 "ssm": ("systems_manager", "#E7157B"), "apigw": ("api_gateway", "#E7157B"), "events": ("eventbridge", "#E7157B"),
 "docdb": ("documentdb_with_mongodb_compatibility", "#C925D1"), "ecr": ("ecr", "#ED7100"), "nat": ("nat_gateway", "#8C4FFF")}

class Page:
    def __init__(s, name, w=1500, h=1400):
        s.name, s.w, s.h, s.cells, s.n = name, w, h, [], itertools.count(2)
    def id(s): return "c%d" % next(s.n)
    def add(s, xml): s.cells.append(xml)
    def box(s, x, y, w, h, kind, title, lines=(), icon=None, tag=None, align="left", size=11):
        i = s.id(); f, st = C[kind]
        body = "<b>%s</b>" % html.escape(title) + "".join("<br><font style=\"font-size:%dpx\" color=\"#555555\">%s</font>" % (size - 1, html.escape(l)) for l in lines)
        if tag: body = "<b>%s</b> " % tag + body
        pad = 44 if icon else 8
        style = "rounded=1;arcSize=6;whiteSpace=wrap;html=1;fillColor=%s;strokeColor=%s;strokeWidth=1.5;align=%s;verticalAlign=top;spacingLeft=8;spacingRight=%d;spacingTop=4;fontSize=%d;fontColor=#1C1C1A;" % (f, st, align, pad, size)
        s.add('<mxCell id="%s" value=%s style="%s" vertex="1" parent="1"><mxGeometry x="%d" y="%d" width="%d" height="%d" as="geometry"/></mxCell>' % (i, quoteattr(body), style, x, y, w, h))
        if icon:
            ic, col = ICON[icon]
            s.add('<mxCell id="%s" value="" style="sketch=0;outlineConnect=0;fontColor=#232F3E;gradientColor=none;fillColor=%s;strokeColor=#ffffff;dashed=0;verticalLabelPosition=bottom;verticalAlign=top;align=center;html=1;fontSize=12;fontStyle=0;aspect=fixed;pointerEvents=1;shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.%s;" vertex="1" parent="1"><mxGeometry x="%d" y="%d" width="30" height="30" as="geometry"/></mxCell>' % (s.id(), col, ic, x + w - 38, y + 8))
        return i
    def zone(s, x, y, w, h, kind, label, dash=True):
        f, st = C[kind]
        s.add('<mxCell id="%s" value=%s style="rounded=1;arcSize=2;whiteSpace=wrap;html=1;fillColor=none;strokeColor=%s;strokeWidth=1.5;%sverticalAlign=top;align=left;spacingLeft=12;spacingTop=4;fontSize=12;fontStyle=1;fontColor=%s;" vertex="1" parent="1"><mxGeometry x="%d" y="%d" width="%d" height="%d" as="geometry"/></mxCell>' % (s.id(), quoteattr(html.escape(label)), st, "dashed=1;dashPattern=6 4;" if dash else "", st, x, y, w, h))
    def text(s, x, y, w, t, size=11, color="#6B6B66", align="left", bold=False):
        s.add('<mxCell id="%s" value=%s style="text;html=1;whiteSpace=wrap;align=%s;verticalAlign=top;fontSize=%d;fontColor=%s;%s" vertex="1" parent="1"><mxGeometry x="%d" y="%d" width="%d" height="%d" as="geometry"/></mxCell>' % (s.id(), quoteattr(t), align, size, color, "fontStyle=1;" if bold else "", x, y, w, size + 10))
    def edge(s, a, b, kind="ln", label=None, ex=None, en=None, dashed=False, pts=None):
        col = {"ln": "#55544F", "web": "#2C5D8F", "sip": "#B7791F", "bus": "#B0306F", "db": "#6A4C93", "ai": "#1F7A85"}[kind]
        st = "edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endFill=1;strokeColor=%s;strokeWidth=2;fontSize=10;fontColor=%s;fontStyle=1;labelBackgroundColor=#ffffff;" % (col, col)
        if dashed: st += "dashed=1;"
        if ex: st += "exitX=%s;exitY=%s;exitDx=0;exitDy=0;" % ex
        if en: st += "entryX=%s;entryY=%s;entryDx=0;entryDy=0;" % en
        geo = '<mxGeometry relative="1" as="geometry"><Array as="points">%s</Array></mxGeometry>' % "".join('<mxPoint x="%d" y="%d"/>' % q for q in pts) if pts else '<mxGeometry relative="1" as="geometry"/>'
        s.add('<mxCell id="%s" value=%s style="%s" edge="1" parent="1" source="%s" target="%s">%s</mxCell>' % (s.id(), quoteattr(label or ""), st, a, b, geo))
    def arrow(s, x1, y, x2, kind, label):
        col = {"ln": "#55544F", "web": "#2C5D8F", "sip": "#B7791F", "bus": "#B0306F", "db": "#6A4C93", "back": "#55544F"}[kind]
        st = "html=1;endArrow=block;endFill=1;strokeColor=%s;strokeWidth=2;fontSize=11;fontColor=#2C5D8F;fontStyle=1;verticalAlign=bottom;labelBackgroundColor=none;%s" % (col, "dashed=1;" if kind == "back" else "")
        s.add('<mxCell id="%s" value=%s style="%s" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="%d" y="%d" as="sourcePoint"/><mxPoint x="%d" y="%d" as="targetPoint"/></mxGeometry></mxCell>' % (s.id(), quoteattr(label), st, x1, y, x2, y))
    def xml(s):
        return '<diagram name=%s id="%s"><mxGraphModel dx="1400" dy="900" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="%d" pageHeight="%d" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>%s</root></mxGraphModel></diagram>' % (quoteattr(s.name), abs(hash(s.name)) % 10**9, s.w, s.h, "".join(s.cells))

pages = []
# ---------------- Page 1: complete application ----------------
p = Page("1 · Complete application on AWS", 1440, 1340); pages.append(p)
p.text(20, 0, 1400, "AWS cloud architecture — complete application (proposal, 30 Sep 2026). Right half = owner's telephony design; left half = the rest of the application.", 14, "#1C1C1A", bold=True)
p.text(20, 28, 200, "WHO CONNECTS", 11, "#6B6B66", bold=True)
u_br = p.box(20, 46, 210, 56, "ext", "Customers' browsers", ["web app + admin console"])
u_mob = p.box(250, 46, 200, 56, "ext", "Mobile & desktop apps", ["push, WebRTC calling"])
u_ph = p.box(760, 46, 200, 56, "ext", "Desk phones / softphones", ["SIP register + calls"])
u_cr = p.box(980, 46, 200, 56, "ext", "Carriers (PSTN)", ["DIDWW, Telnyx: SIP + RTP"])
u_ad = p.box(1200, 46, 200, 56, "ext", "Admins & developers", ["console, deploys"])
p.zone(12, 118, 1400, 100, "edge", "AWS EDGE")
e_r53 = p.box(28, 148, 250, 60, "edge", "Route 53 (DNS)", ["unified · admin · api2 · sip2 · meet2"], "route53")
e_cf = p.box(296, 148, 350, 60, "edge", "CloudFront + AWS WAF + Shield", ["HTTPS, cache, attack filter, rate limits"], "cloudfront")
e_nlb = p.box(760, 148, 420, 60, "edge", "AWS NLB / DNS (owner's diagram)", ["SIP UDP/TCP 5060, TLS 5061, WSS · fixed Elastic IPs"], "nlb")
e_ssm = p.box(1200, 148, 200, 60, "edge", "SSM Session Manager", ["no public SSH"], "ssm")
p.zone(12, 234, 1400, 1090, "ops", "AWS REGION · VPC · 2 Availability Zones")
p.text(1000, 238, 400, "every service runs at least 2 copies, one per AZ", 11, "#6B6B66", "right")
p.zone(28, 268, 690, 562, "app", "APPLICATION (private subnets)")
a_web = p.box(44, 300, 300, 70, "ops", "Web app + Admin console", ["React builds on S3, served by CloudFront"], "s3")
a_alb = p.box(360, 300, 342, 70, "edge", "Application Load Balancer", ["HTTPS + WebSocket (socket.io)", "health checks, 2+ healthy copies"], "alb")
a_core = p.box(44, 386, 658, 112, "app", "③ Core APIs — ECS containers, auto-scaling", ["default-api (api2): auth, users, roles, company, numbers, billing, plans, CRM, admin", "tenant-api · security-api · media-api", "socket-api + socket-presence-api: live updates, presence, call state", "each service reads its own secrets from Secrets Manager"], "ecs")
a_cc = p.box(44, 514, 322, 146, "app", "④ Contact centre & dialler", ["campaign-api (preview / progressive /", "predictive dialler, queues, DNC)", "queue-agent-service (agent states)", "contact-api · calendar-api · video-api"], "ecs")
a_msg = p.box(380, 514, 322, 146, "app", "④ Messaging & notifications", ["sms-api: SMS, MMS, fax, 10DLC, WhatsApp,", "Instagram, STOP opt-out", "chat-api (team chat) · inbox", "notification-api: SendGrid, Firebase, in-app"], "ecs")
a_ai = p.box(44, 676, 322, 138, "ai", "⑥ AI", ["Captain AI (chat widget, assistants, KB)", "chat-agent · unified3-ai-service", "(summaries, suggestions, transcription)", "LiveKit AI voice agent"], "ecs")
a_int = p.box(380, 676, 322, 138, "app", "④ Integrations & scheduled jobs", ["CRM connectors: HubSpot, Zoho, Odoo,", "EspoCRM, Pipedrive, Composio", "EventBridge → ECS tasks: CDR ingest,", "usage meter, renewals, recordings, reports"], "events")
p.zone(732, 268, 664, 562, "tel", "TELEPHONY (owner's design)")
t_p1 = p.box(748, 300, 300, 64, "tel", "Kamailio / OpenSIPS — Proxy 1", ["SIP registrar, auth, flood protection"], "ec2")
t_p2 = p.box(1080, 300, 300, 64, "tel", "Kamailio / OpenSIPS — Proxy 2", ["same, second Availability Zone"], "ec2")
t_f1 = p.box(748, 390, 200, 60, "tel", "FreeSWITCH 1", ["media, IVR, queues, record"], "ec2")
t_f2 = p.box(964, 390, 200, 60, "tel", "FreeSWITCH 2", ["media, IVR, queues, record"], "ec2")
t_f3 = p.box(1180, 390, 200, 60, "tel", "FreeSWITCH 3", ["media, IVR, queues, record"], "ec2")
t_api = p.box(748, 474, 300, 104, "tel", "API Gateway → call-control APIs", ["(internal ALB recommended: lower latency)", "fs-xml-api: dialplan / routing brain", "fs-directory-manager: SIP users", "IVR config · recording-control · rates"], "apigw")
t_ev = p.box(1080, 474, 300, 104, "tel", "Call-Event Server (ESL)", ["esl-manager: hangup, transfer, park,", "conference, listen / whisper / barge", "call-manager-api · live-call state", "publishes events to the queue"], "ec2")
t_lk = p.box(748, 594, 300, 76, "tel", "LiveKit SIP + LiveKit server", ["AI voice calls, browser WebRTC media", "Jitsi video bridge + TURN (meet2)"], "ec2")
t_q = p.box(1080, 594, 300, 76, "bus", "AWS SQS / RabbitMQ", ["call events, jobs, retries,", "dead-letter queue (replaces NATS)"], "sqs")
t_pipe = p.box(748, 686, 632, 128, "tel", "Call pipeline after hang-up", ["FreeSWITCH writes CDR + recording → upload to S3 → transcription + AI summary", "CDR ingest → call history (RDS) → usage meter / rating → billing → reports", "toll-fraud checks run in the routing brain before dialling", "911 / E911: dedicated route + caller location with the carrier (to be built)"])
p.zone(28, 846, 1368, 164, "dat", "DATA (private)")
d_rds = p.box(44, 876, 300, 118, "dat", "Amazon RDS — MySQL", ["Multi-AZ, automatic failover", "main DB + 84 company DBs", "call history, users, billing", "point-in-time restore"], "rds")
d_mg = p.box(360, 876, 300, 118, "dat", "MongoDB (Atlas on AWS)", ["replica set over 3 AZs", "chat, AI, notifications, campaigns", "(DocumentDB only after testing)"], "docdb")
d_rd = p.box(676, 876, 330, 118, "dat", "ElastiCache — Redis", ["sessions, presence, rate limits,", "LiveKit state, caches", "Multi-AZ, password + TLS"], "redis")
d_s3 = p.box(1022, 876, 358, 118, "ops", "Amazon S3 (owner's diagram)", ["call recordings, voicemail, fax,", "chat media, web builds, backups", "lifecycle → Glacier, encrypted"], "s3")
p.zone(28, 1024, 1368, 102, "ops", "OPERATIONS")
for i, (t, s_, ic) in enumerate([("CloudWatch + SNS", "logs, alarms, status page", "cw"), ("Secrets Manager + KMS", "keys, rotation", "secrets"), ("AWS Backup", "DB + S3 backups, restore tests", "backup"), ("GuardDuty + WAF logs", "threat alerts", "guard"), ("CI/CD", "git → ECR images → ECS / EC2", "ecr")]):
    p.box(44 + i * 270, 1054, 256, 58, "ops", t, [s_], ic)
p.zone(28, 1140, 1368, 170, "ext", "OUTSIDE SERVICES (reached through the NAT Gateway, outbound only)")
for i, (t, s_) in enumerate([("Payments", "Stripe (cards, tax)"), ("Email & push", "SendGrid · Firebase"), ("AI vendors", "Gemini · Azure OpenAI · speech-to-text"), ("Carrier APIs", "DIDWW · Telnyx (numbers, SMS, fax)"), ("CRMs & social", "HubSpot · Zoho · Salesforce · Meta")]):
    p.box(44 + i * 270, 1170, 256, 58, "ext", t, [s_])
p.text(44, 1246, 1340, "The NAT Gateway lets private services call these vendors without being reachable from the internet. Carriers reach the SIP proxies and FreeSWITCH directly through fixed public IPs; call audio (RTP) goes straight to FreeSWITCH.", 11)
# edges
p.edge(u_br, e_r53, "web"); p.edge(u_mob, e_cf, "web"); p.edge(e_r53, e_cf, "web")
p.edge(e_cf, a_alb, "web"); p.edge(e_cf, a_web, "web")
p.edge(a_alb, a_core, "web")
p.edge(u_ph, e_nlb, "sip"); p.edge(u_cr, e_nlb, "sip"); p.edge(u_ad, e_ssm, "ln")
p.edge(e_nlb, t_p1, "sip", "SIP"); p.edge(e_nlb, t_p2, "sip")
p.edge(t_p1, t_f1, "sip"); p.edge(t_p1, t_f2, "sip"); p.edge(t_p2, t_f3, "sip")
p.edge(t_f1, t_api, "ln", "XML dialplan"); p.edge(t_f3, t_ev, "ln", "ESL events")
p.edge(t_ev, t_q, "bus"); p.edge(t_q, t_lk, "bus", "", ex=("0", "0.5"), en=("1", "0.5"))
p.edge(a_core, t_f1, "ln", "call control", ex=("1", "0.3"), en=("0", "0.5"))
p.edge(a_ai, d_rds, "db"); p.edge(a_int, d_mg, "db"); p.edge(t_pipe, d_rd, "db", "read / write"); p.edge(t_pipe, d_s3, "db", "recordings")

# ---------------- Page 2: five layers ----------------
q = Page("2 · Five layers (owner decision 28 Sep)", 1300, 760); pages.append(q)
q.text(20, 0, 1200, "The five-host split from docs/ARCHITECTURE-FIVE-HOST-BASE-2026-09-28.md mapped onto AWS. Each layer runs in two Availability Zones.", 14, "#1C1C1A", bold=True)
L = [("① SIP edge", "tel", ["Kamailio · LiveKit SIP", "EC2 × 2 with Elastic IPs", "UDP 5060 / TLS 5061 / WSS", "carriers allow-listed by IP"], "ec2"),
     ("② Media / switch", "tel", ["FreeSWITCH · fs-xml-api", "fs-directory-manager · IVR config", "recording-control · call-manager-api", "EC2 compute-optimised, public IP"], "ec2"),
     ("③ Core APIs", "app", ["default-api · tenant-api", "security-api · media-api", "socket-api · socket-presence-api", "ECS Fargate behind the ALB"], "ecs"),
     ("④ Async & integrations", "app", ["campaign · sms · chat · notification", "queue-agent · esl-manager · AI", "CRM connectors · scheduled jobs", "ECS + SQS/RabbitMQ + EventBridge"], "ecs"),
     ("⑤ Data", "dat", ["RDS MySQL Multi-AZ", "MongoDB Atlas on AWS", "ElastiCache Redis", "S3 for files and backups"], "rds")]
ids = []
for i, (t, k, ls, ic) in enumerate(L):
    ids.append(q.box(20 + i * 252, 60, 236, 150, k, t, ls, ic))
for a, b in zip(ids, ids[1:]): q.edge(a, b, "ln")
q.text(20, 240, 1250, "What each layer removes from the September incidents", 13, "#1C1C1A", bold=True)
fixes = [("One server loss stopped everything", "five layers, two copies each, automatic database failover"), ("No backup for days, restore never tested", "RDS / Atlas automated backups, point-in-time restore, AWS Backup"),
         ("Bus and databases reachable from the internet; root password SSH", "only load balancers and voice are public; SSM instead of SSH"), ("Secrets in .env files and in git", "Secrets Manager + KMS, one secret per service, rotation"),
         ("Hand-patched live code, no rollback", "every deploy is an image built from a git commit; one-click rollback"), ("Background jobs silently missing after the move", "EventBridge schedules + CloudWatch alarms")]
for i, (a_, b_) in enumerate(fixes):
    q.box(20 + (i % 2) * 630, 270 + (i // 2) * 76, 610, 64, "ops", a_, ["→ " + b_])

# ---------------- flow pages ----------------
def seq(name, parts, msgs, note):
    n = len(parts); w = 1240; sp = (w - 40) / n; bw = min(176, sp - 16)
    H = 110 + len(msgs) * 44 + 80
    pg = Page(name, w + 40, H); pages.append(pg)
    pg.text(20, 0, w, name, 14, "#1C1C1A", bold=True)
    cx = {}
    for i, (pid, lab, sub, k) in enumerate(parts):
        x = 20 + i * sp + sp / 2; cx[pid] = x
        f, st = C[k]
        pg.add('<mxCell id="%s" value=%s style="shape=umlLifeline;perimeter=lifelinePerimeter;whiteSpace=wrap;html=1;container=0;collapsible=0;recursiveResize=0;outlineConnect=0;size=58;fillColor=%s;strokeColor=%s;fontSize=12;" vertex="1" parent="1"><mxGeometry x="%d" y="34" width="%d" height="%d" as="geometry"/></mxCell>' % (pg.id(), quoteattr("<b>%s</b><br><font color=\"#555555\" style=\"font-size:10px\">%s</font>" % (html.escape(lab), html.escape(sub))), f, st, x - bw / 2, bw, H - 70))
    for k, (a, b, lab, kind) in enumerate(msgs):
        y = 124 + k * 44; d = 4 if cx[b] > cx[a] else -4
        pg.arrow(cx[a] + d, y, cx[b] - d, kind, "%d. %s" % (k + 1, lab))
    pg.text(20, H - 40, w, note, 11)

seq("Flow 1 · SIP account registration", [("ph", "Desk phone / app", "REGISTER", "ext"), ("nlb", "AWS NLB", "fixed IP, 5060/5061", "edge"), ("px", "Proxy 1 / Proxy 2", "Kamailio / OpenSIPS", "tel"), ("dir", "SIP users API", "fs-directory-manager", "tel"), ("db", "RDS", "users, devices", "dat")],
    [("ph", "nlb", "REGISTER", "sip"), ("nlb", "px", "balanced to a proxy", "sip"), ("px", "dir", "check user + password", "ln"), ("dir", "db", "read user", "db"), ("px", "ph", "200 OK / 401", "back")],
    "The proxy checks the user with the directory service (backed by RDS) and remembers where the phone is, so calls can reach it. Suspended users are refused here.")
seq("Flow 2 · Outbound call", [("u", "User", "INVITE", "ext"), ("px", "Proxy", "auth, limits", "tel"), ("fs", "FreeSWITCH", "leg A", "tel"), ("rt", "Routing brain", "fs-xml-api", "tel"), ("cr", "Carrier / PSTN", "leg B", "ext"), ("pp", "After hang-up", "CDR → billing", "app")],
    [("u", "px", "INVITE (leg A)", "sip"), ("px", "fs", "INVITE", "sip"), ("fs", "rt", "where should this call go?", "ln"), ("rt", "fs", "caller ID, carrier, fraud + country check", "back"), ("fs", "cr", "INVITE (leg B)", "sip"), ("cr", "fs", "200 OK: answered", "back"), ("fs", "u", "200 OK (audio as RTP)", "back"), ("fs", "pp", "hang-up: CDR + recording", "ln")],
    "The routing brain decides caller ID, carrier, country permission and toll-fraud risk before leg B. After hang-up the CDR is priced and the recording goes to S3.")
seq("Flow 3 · Inbound call", [("c", "Customer", "dials a number", "ext"), ("cr", "Carrier / PSTN", "DIDWW", "ext"), ("px", "Proxy", "Kamailio / OpenSIPS", "tel"), ("fs", "FreeSWITCH", "IVR, queue, record", "tel"), ("rt", "Routing brain", "hours, IVR, queue, AI", "tel"), ("ag", "Agent / user", "softphone, desk phone", "ext")],
    [("c", "cr", "dials the number", "sip"), ("cr", "px", "INVITE (leg A)", "sip"), ("px", "fs", "INVITE", "sip"), ("fs", "rt", "which target? (hours, holidays, blocks)", "ln"), ("rt", "fs", "IVR / queue / person / AI / voicemail", "back"), ("fs", "ag", "INVITE (leg B) to a free agent", "sip"), ("ag", "fs", "200 OK: agent answers", "back"), ("fs", "c", "connected (RTP audio)", "back")],
    "Opening hours, holidays, blocked numbers and company rules decide the target: IVR, queue (queue-agent picks a free agent), person, AI agent or voicemail.")
seq("Flow 4 · Web app and API request", [("br", "Browser", "web app", "ext"), ("cf", "CloudFront + WAF", "HTTPS, filter", "edge"), ("alb", "Load balancer", "ALB", "edge"), ("api", "default-api", "auth + permission", "app"), ("db", "RDS / Mongo / Redis", "data", "dat"), ("sk", "socket-api", "live updates", "app")],
    [("br", "cf", "HTTPS", "web"), ("cf", "alb", "allowed request", "web"), ("alb", "api", "healthy copy", "web"), ("api", "db", "read / write", "db"), ("api", "sk", "event", "bus"), ("sk", "br", "push update (WSS)", "back")],
    "Every request passes the WAF before the APIs. The API checks login and permission, works with the data, and pushes changes to other open screens.")
seq("Flow 5 · AI voice call", [("c", "Caller", "dials an AI number", "ext"), ("fs", "FreeSWITCH", "routing brain → AI", "tel"), ("lk", "LiveKit SIP + server", "audio rooms", "tel"), ("ag", "LiveKit AI agent", "voice agent", "ai"), ("v", "AI vendors", "speech + LLM", "ext"), ("db", "Mongo / RDS", "transcript, usage", "dat")],
    [("c", "fs", "INVITE", "sip"), ("fs", "lk", "SIP to LiveKit", "sip"), ("lk", "ag", "join room", "ln"), ("ag", "v", "speech ↔ text", "ln"), ("ag", "db", "transcript + minutes used", "db"), ("ag", "fs", "transfer to a person", "back")],
    "The AI agent answers from the company's knowledge base and can hand over to a person. Every AI minute must be written as usage for billing.")
seq("Flow 6 · SMS / WhatsApp message", [("cr", "Carrier / Meta", "webhook", "ext"), ("api", "default-api", "webhook route", "app"), ("sms", "sms-api", "STOP check, store", "app"), ("q", "SQS / RabbitMQ", "queue", "bus"), ("in", "Inbox", "socket push", "app"), ("db", "RDS / Mongo", "messages", "dat")],
    [("cr", "api", "inbound message", "web"), ("api", "sms", "internal call + secret", "ln"), ("sms", "q", "message event", "bus"), ("q", "in", "deliver", "bus"), ("sms", "db", "save + opt-out", "db"), ("in", "cr", "reply (outbound)", "back")],
    "Inbound texts are checked for STOP / START / HELP first, stored, and pushed to the agent's inbox. Each message is metered for billing.")
seq("Flow 7 · After the call: recordings, history, billing", [("fs", "FreeSWITCH", "CDR + WAV", "tel"), ("up", "Recording upload", "scheduled job", "app"), ("s3", "Amazon S3", "recordings", "ops"), ("tr", "Transcribe + AI", "summary", "ai"), ("cdr", "CDR ingest", "scheduled job", "app"), ("bill", "Usage meter", "rating, billing", "app")],
    [("fs", "up", "recording file", "ln"), ("up", "s3", "store + link", "ln"), ("s3", "tr", "transcribe", "ln"), ("fs", "cdr", "CDR file", "ln"), ("cdr", "bill", "call history → price", "db")],
    "These jobs stopped silently when the platform moved servers in September. On AWS they run as EventBridge schedules with CloudWatch alarms.")

doc = '<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="app.diagrams.net" agent="MyCountryMobile architecture generator" version="24.0.0" type="device">' + "".join(pg.xml() for pg in pages) + "</mxfile>\n"
open(OUT, "w").write(doc)
print("pages", len(pages), "bytes", len(doc))
