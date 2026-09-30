#!/usr/bin/env python3
"""Call-control comparison: our platform vs market practice. Writes a .drawio (diagram + table) and the rows as JSON."""
import html, os, json
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "gen_drawio.py")).read()
exec(src.split("pages = []")[0])
from xml.sax.saxutils import quoteattr
OUT = "/home/ucaas/mycountrymobile-web/docs/CALL-CONTROL-COMPARISON-2026-09-30.drawio"
pages = []

# ---------- page 1: side-by-side diagram ----------
p = Page("1 · Call control — ours vs market", 1500, 1040); pages.append(p)
p.text(20, 0, 1460, "How the switch talks to the application — our platform today (left) vs market practice (right). Read top to bottom: a call arrives, a decision is made, the call is controlled, then records are saved.", 14, "#1C1C1A", bold=True)
p.zone(20, 40, 700, 980, "ext", "OUR PLATFORM TODAY (104.131.68.96)")
p.zone(760, 40, 720, 980, "app", "MARKET PRACTICE (Twilio / Plivo / SignalWire / Kazoo)")
def col(x, rows):
    ids = []
    for (y, h, kind, t, ls) in rows: ids.append(p.box(x, y, 660, h, kind, t, ls, size=11))
    return ids
L = col(40, [
 (80, 70, "tel", "Phones → Kamailio → FreeSWITCH", ["FreeSWITCH also checks every phone login (directory over HTTP)", "one Kamailio, one FreeSWITCH, one server"]),
 (180, 110, "tel", "Decision: xml_curl → Python router (port 9000)", ["✅ same pattern as the market", "⚠ 10-second timeout, one address, no fallback dialplan", "⚠ IVR config goes 9002 → 9012 (extra hop; 9012 down = menus hang up)"]),
 (320, 130, "ext", "In-call logic: 22 Lua scripts inside FreeSWITCH", ["❌ start a separate curl program for API calls (60+ places)", "❌ a curl program copied into the scripts folder", "❌ API token written in functions.lua", "⚠ queue, AI, recording, voicemail rules live here"]),
 (480, 110, "ext", "Live control: ESL from Node (esl-manager) + Python router", ["⚠ two programs connected to the switch", "❌ when esl-manager stopped, hang-up/transfer/park events were silently lost"]),
 (620, 90, "ext", "Events: NATS message bus", ["❌ no check that someone is listening", "❌ messages with no listener disappear"]),
 (740, 100, "tel", "Records: CDR files on disk → cdr-ingest every 60 s", ["⚠ works, but a separate job; stopped for days after the server move", "recordings: host script uploads every 5 min"]),
 (870, 120, "ext", "Code and languages", ["Python + Node.js + Go + Lua (4 languages)", "❌ live code hand-edited on the server, no git baseline", "❌ no SIP tracing (Homer), no per-node call alarms"])])
R = col(780, [
 (80, 70, "app", "Phones → SIP proxy (Kamailio/OpenSIPS) → media servers", ["the proxy handles logins at scale; media servers only handle audio", "several media servers behind the proxy, health-checked"]),
 (180, 110, "app", "Decision: HTTP webhook returns call instructions", ["Twilio: TwiML · Plivo: Plivo XML · FreeSWITCH: xml_curl", "2–5 s timeout, a fallback URL, a default action if the app is down", "one config service, cached"]),
 (320, 130, "app", "In-call logic: in the application, not in the switch", ["Kazoo: none in the switch (Erlang controls FreeSWITCH)", "FusionPBX: Lua, but reads the database directly", "no outside programs started per call, no secrets in scripts"]),
 (480, 110, "app", "Live control: one supervised control service", ["Kazoo: ecallmgr over ESL · SignalWire: RELAY (WebSocket)", "Twilio: REST API to modify live calls", "restarts automatically, redundant"]),
 (620, 90, "app", "Events: durable queue with monitoring", ["Kazoo: RabbitMQ (AMQP) · SQS with dead-letter queues", "alarm when a queue has no consumer"]),
 (740, 100, "app", "Records: pushed in real time with retry", ["mod_json_cdr / xml_cdr POST to the API on hang-up, disk fallback", "Twilio: status callbacks · recordings uploaded on hang-up event"]),
 (870, 120, "app", "Code and languages", ["1–2 languages for the control plane", "deployed from git through CI, containers", "SIP capture (Homer), per-node metrics and alarms"])])
for a, b in zip(L, R): p.edge(a, b, "ln", "", ex=("1", "0.5"), en=("0", "0.5"), dashed=True)

# ---------- comparison rows ----------
ROWS = [
 ("Where the call goes (routing decision)", "xml_curl → Python router on port 9000; 6,771 lines", "HTTP webhook returns instructions (TwiML, Plivo XML, xml_curl)", "Twilio, Plivo, SignalWire", "MATCH", "Keep. Add caching and tests."),
 ("If the routing API is slow or down", "10 s timeout, one address, no fallback: callers hear silence or are cut", "2–5 s timeout, fallback URL, default action ('please try later')", "Twilio fallback URL, Plivo fallback_answer_url", "BEHIND", "Timeout 2–3 s, second binding, fallback dialplan."),
 ("Phone login (registration)", "FreeSWITCH asks the directory API for every login", "The SIP proxy handles logins; media servers only do audio", "Kazoo (Kamailio registrar)", "PARTLY", "At scale, move logins to Kamailio."),
 ("IVR / queue configuration", "Two hops (9002 → 9012); 9012 was down, so menus hung up", "One config service, cached, with health checks", "—", "BEHIND", "Merge into one service; alarm on failure."),
 ("In-call scripting", "22 Lua scripts holding business rules", "Logic in the application; the switch only follows instructions", "Kazoo (none in the switch), Twilio", "BEHIND", "Keep Lua for tiny steps only; move rules to the API."),
 ("How scripts call APIs", "Start a separate curl program (60+ places); curl copied into the scripts folder", "Built-in HTTP (mod_curl) or no HTTP from scripts at all", "FusionPBX, Kazoo", "BEHIND", "Load mod_curl or move the calls into the router."),
 ("Secrets in call code", "API token written in functions.lua", "Secrets only in configuration or a secrets store", "All", "BEHIND", "Move to config; replace the token."),
 ("Live call control (hang-up, transfer, park, listen)", "ESL from Node.js plus the Python router; silent loss when esl-manager stopped", "One supervised control service, redundant", "Kazoo ecallmgr, SignalWire RELAY, Twilio REST", "PARTLY", "One ESL service, supervised, with health alarms."),
 ("Events between services", "NATS; no check that anyone is listening", "Durable queue with dead-letter queues and consumer alarms", "Kazoo (RabbitMQ), AWS SQS", "BEHIND", "Consumer monitoring, or RabbitMQ/SQS."),
 ("Call records (CDR)", "Written to disk; a job reads them every 60 s", "Posted to the API on hang-up, with retry and a disk fallback", "FusionPBX (xml_cdr HTTP), Twilio callbacks", "PARTLY", "Post in real time; keep files as fallback."),
 ("Recordings", "Host script uploads every 5 min; skips calls it can't match to a company", "Uploaded on the hang-up event, linked by call ID", "Twilio, Plivo", "PARTLY", "Upload on hang-up; fix the company link."),
 ("Multi-company data", "One MySQL database per company (84)", "Shared DB with company key, or one DB per account", "Kazoo (one DB per account)", "MATCH", "Keep; track schema versions."),
 ("Queues / contact centre", "FreeSWITCH mod_callcenter + Python queue-agent", "mod_callcenter or own ACD in the application", "Common in FreeSWITCH platforms", "MATCH", "Keep; load-test."),
 ("Languages in the control plane", "Python, Node.js, Go, Lua (4)", "1–2", "Kazoo (Erlang), Twilio (Java/Go)", "BEHIND", "Standardise new work on one language (Python)."),
 ("Deploy & versions", "Hand-edited on the server; nightly snapshot to GitHub", "Built from git through CI; containers/images", "All", "BEHIND", "Deploy from git only."),
 ("Visibility (SIP traces, alarms)", "None for SIP; no per-node call alarms", "Homer SIP capture, metrics, alerts", "All carrier-grade platforms", "BEHIND", "Add Homer + CloudWatch/Grafana alarms."),
]
json.dump(ROWS, open(os.path.join(os.path.dirname(OUT), "CALL-CONTROL-COMPARISON-2026-09-30.json"), "w"), indent=1)

# ---------- page 2: table ----------
q = Page("2 · Comparison table", 1500, 120 + 40 * len(ROWS) + 60); pages.append(q)
q.text(20, 0, 1460, "Our platform vs market practice — 16 areas. MATCH = same as the market · PARTLY = right idea, gaps · BEHIND = needs work.", 14, "#1C1C1A", bold=True)
col_ = {"MATCH": "#2E7D4F", "PARTLY": "#B7791F", "BEHIND": "#C0392B"}
th = "".join('<th style="text-align:left;padding:6px 8px;border-bottom:2px solid #999;background:#F3F3F0">%s</th>' % c for c in ["Area", "Ours today", "Market practice", "Who does it", "Verdict", "What to do"])
tr = "".join("<tr>" + "".join('<td style="padding:6px 8px;border-bottom:1px solid #DDD;vertical-align:top">%s</td>' % c for c in [
    "<b>%s</b>" % html.escape(r[0]), html.escape(r[1]), html.escape(r[2]), html.escape(r[3]),
    '<b style="color:%s">%s</b>' % (col_[r[4]], r[4]), html.escape(r[5])]) + "</tr>" for r in ROWS)
q.add('<mxCell id="%s" value=%s style="text;html=1;whiteSpace=wrap;overflow=fill;align=left;verticalAlign=top;fontSize=12;" vertex="1" parent="1"><mxGeometry x="20" y="40" width="1460" height="%d" as="geometry"/></mxCell>' % (q.id(), quoteattr('<table style="border-collapse:collapse;font-size:12px;width:100%%"><tr>%s</tr>%s</table>' % (th, tr)), 40 * len(ROWS) + 40))
doc = '<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="app.diagrams.net" agent="MyCountryMobile architecture generator" version="24.0.0" type="device">' + "".join(pg.xml() for pg in pages) + "</mxfile>\n"
open(OUT, "w").write(doc)
from collections import Counter
print("pages", len(pages), "rows", len(ROWS), dict(Counter(r[4] for r in ROWS)))
