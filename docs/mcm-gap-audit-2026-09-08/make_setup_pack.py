#!/usr/bin/env python3
"""Team setup pack: environments, URLs to create, per-section access matrix, secrets to issue,
and the briefing pack each section receives. Emits HTML and a Word document from one source."""
import html as H, pathlib
from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.shared import Pt, RGBColor, Inches
HERE = pathlib.Path(__file__).parent
ACCENT = RGBColor(0x0E, 0x6F, 0x6A); MUTED = RGBColor(0x5C, 0x64, 0x70); WARN = RGBColor(0x8A, 0x5A, 0x00); DANGER = RGBColor(0xC6, 0x28, 0x28)

ENVS = [
 ("Production", "104.194.8.181 (API, switch) + 134.119.214.215 (website)", "unified.mycountrymobile.com · api2 · socket2 · sip2",
  "Real customers. NOBODY on the teams gets a login here. Three named integrators deploy; everyone else may read logs through a read-only account.",
  "Exists"),
 ("Staging", "142.93.121.121 — the old production box, now idle (0 apps running, 0 traffic, switch off)",
  "staging.mycountrymobile.com · api-staging · socket-staging · sip-staging",
  "Where all six sections work, days 1 to 6. It is a byte-identical copy of production by construction, so a change that works here works there. Needs its OWN database copy, its OWN secrets and carrier calling disabled before anyone logs in.",
  "Box ready, needs turning on"),
 ("Switch lab", "45.58.113.194 — the 695 stack, a full clone (48 cores, 251 GB)",
  "695.mycountrymobile.com · 695api · 695sip (already exist)",
  "Sections 2 and 3 only. They restart the router, FreeSWITCH and the queue engine many times a day, which drops every call on that box; they cannot do that on the shared staging.",
  "Exists and running"),
]

URLS = [
 ("staging.mycountrymobile.com", "134.119.214.215", "Website (staging build)", "nginx site + a build with the staging API baked in"),
 ("api-staging.mycountrymobile.com", "142.93.121.121", "default-api :3000", "nginx site, copy of the api2 config"),
 ("socket-staging.mycountrymobile.com", "142.93.121.121", "socket-api :3003", "nginx site, websocket upgrade headers"),
 ("sip-staging.mycountrymobile.com", "142.93.121.121", "Kamailio :8080 WSS / :5061 TLS", "DNS only; Kamailio already listens"),
 ("ai-staging.mycountrymobile.com", "142.93.121.121", "AI service", "nginx site, only if section 6 tests against staging"),
]

SECTIONS = [
 ("1", "Company, people, roles & locations",
  ["default-api (Bitbucket mycountry/default-api) — people, roles, sites, numbers, security",
   "tenant-api — company settings, templates, company-settings history",
   "mycountrymobile-web (GitHub bideptart/mycountrymobile-web) — admin-settings screens"],
  ["default-api :3000 — /api/user/*, /api/site/*, /api/did/*, /api/role/*, /api/auth/*",
   "tenant-api :3001 — /api/v1/user/company-settings/*, user templates",
   "Read-only: the router's lookup port :9000 to see a routing decision (never restart it)"],
  "Staging. Deploy rights on staging default-api and tenant-api (pm2 reload). No production login.",
  "Staging MySQL: read-write on mycountrymobile_db and the team's own tenant databases. No production database credentials, ever.",
  "TEAM1 test company, with 3 sites, 10 people, 4 numbers, one of each role",
  ["Google Workspace test tenant, only if they touch calendar or contact sync"],
  "Anything that restarts the switch. Their router changes go to division 2.1."),
 ("2", "Phone system",
  ["The switch tree on the lab box: /opt/fs-xml-api-1.2.5 (router), /etc/freeswitch, /etc/kamailio",
   "esl-manager (Bitbucket) — call control",
   "default-api + tenant-api — the screens' backends",
   "mycountrymobile-web — console, my-phone, numbers, voicemail screens"],
  ["Router :9000 (dialplan lookups) — this section owns it",
   "esl-manager :5555, FreeSWITCH via fs_cli, queue engine :9006 read-only",
   "default-api :3000 and tenant-api :3001 for the screens"],
  "Switch lab (695), root. Staging for the screens. No production login.",
  "Lab MySQL and Mongo read-write. Staging read-write on their own tenants.",
  "TEAM2 test company on the lab, plus 4 software phones or 2 desk phones and a mobile",
  ["Two desk phones (any Yealink or Poly) for the device division", "A mobile number that can receive test calls"],
  "Production. Deploys to production go through the integrator on day 7."),
 ("3", "Contact centre & campaigns",
  ["campaign-api (Bitbucket) — queues, agents, campaigns, dispositions",
   "queue engine on the lab: /opt/queue-agent-service + /etc/freeswitch/scripts/callcenter-queue.lua",
   "esl-manager — monitor, live calls",
   "mycountrymobile-web — queues, monitoring, performance screens"],
  ["campaign-api :3008 — queues, agents, campaigns",
   "queue engine :9006 — this section owns it on the lab",
   "esl-manager :5555 and the NATS bus :4222 for live events",
   "socket-api :3003 for the live dashboard"],
  "Switch lab (695), root for the queue engine. Staging for screens and reports. No production login.",
  "Lab Mongo read-write (queues live in Mongo, not MySQL). Staging read-write on their own tenants.",
  "TEAM3 test company with 3 queues, 6 agents, 1 campaign of 20 test leads that dial a number you own",
  ["Nothing external. The dialer must never point at real numbers on the lab."],
  "The live campaign data on production. Test leads only."),
 ("4", "Messaging: SMS, fax, chat & video",
  ["sms-api (Bitbucket) — texting, 10DLC", "chat-api — team messaging", "video-api — meetings",
   "default-api — fax routes", "mycountrymobile-web — messenger, video, fax screens"],
  ["sms-api :3004, chat-api :3019, video-api :3010, media-api :3005",
   "default-api :3000 fax endpoints"],
  "Staging, deploy rights on sms-api, chat-api, video-api. No production login.",
  "Staging MySQL and Mongo read-write on their own tenants.",
  "TEAM4 test company with one texting-capable number and one fax number",
  ["A texting number in the sandbox of your SMS carrier, NOT the production account",
   "The Jitsi test server or the meet2 host for video",
   "A fax test service or a physical fax line"],
  "The production texting gateway and the production 10DLC registration. A test message that reaches a real customer is a complaint."),
 ("5", "CRM, integrations & API",
  ["crm-integration-api (Bitbucket)", "contact-api", "default-api — crmRoute, webhooks",
   "mycountrymobile-web — integration screens"],
  ["crm-integration-api :3012, contact-api :3006",
   "default-api :3000 — /api/crm/*, webhook config, the public API surface"],
  "Staging, deploy rights on crm-integration-api and contact-api. No production login.",
  "Staging MySQL read-write on their own tenants.",
  "TEAM5 test company with 20 contacts",
  ["A free HubSpot developer account (not your production HubSpot)",
   "A request-bin URL for webhook tests", "A Google Cloud project for the contact-sync origin fix"],
  "Production CRM credentials. Every connector is tested against a sandbox."),
 ("6", "AI & chatbot",
  ["The AI team's own repos", "Router AI branch goes through division 2.1"],
  ["captain-api :4502 and the AI services they already use"],
  "Whatever they have today. For the router hand-off, they hand a spec to division 2.1.",
  "Their own.",
  "TEAM6 test company for the receptionist hand-off",
  ["Their existing AI provider keys"],
  "Nothing new. This section only needs the hand-off agreed."),
]

SECRETS = [
 ("Individual SSH keys", "One key per person, named. Never share a root password again — the audit already found one box where a shared login made it impossible to say who changed what."),
 ("A deploy user, not root", "On staging and the lab, create `deploy` with sudo limited to the exact commands: pm2 reload <service>, systemctl restart <service>, and nothing else. Root stays with the integrators."),
 ("Fresh staging secrets", "Staging must get its OWN JWT and encryption secrets. Production, the 695 clone and one other portal currently share one JWT secret; do not hand that secret to 30 people. Rotate production's after the ten days as a separate task."),
 ("Carrier calling OFF on staging", "Before anyone logs in: point the outbound trunk at a test destination or remove the carrier credentials. Thirty people testing calls on your live carrier account is a bill and a reputation risk."),
 ("Stop the cloned campaigns", "A cloned database carries campaigns in a running state; on a stack with carrier access they would redial real people. Set every campaign on staging and the lab to stopped before the teams start."),
 ("A test-number pool", "Numbers you own that ring nowhere real. Give each section two. Nobody tests against a customer number."),
 ("Read-only production logs", "One account per section that can read production logs and nothing else. This is how a team investigates a production defect without touching production."),
]

PACK = [
 ("Their own section plan", "Cloud-PBX-Plan-Section-N.docx", "Their five divisions, rows, hand-offs, after-day-10 list. Already produced."),
 ("The work report", "cloud-pbx-work-report.xlsx and the Google Sheet", "Every feature with status, task and owner box. Filter to their area."),
 ("The test scripts", "cloud-pbx-test-scripts.html", "One runnable script per feature: setup, steps, expected, control, evidence. This is the definition of done."),
 ("The gap audit", "mcm-gap-audit-page.html", "Why each row has its status, with the evidence and the date. Read when a row looks wrong."),
 ("The reference standard for their area", "docs/pbx-feature-reference, company-structure-reference, campaign-feature-reference, numbers-reference, performance-reporting-billing-reference", "What the two market-leading platforms do, feature by feature. This is what 'industry standard' means in the work report."),
 ("The frontend bible", "docs/frontend-bible-2026-09-04.md", "How the app is laid out, the design system, the screen patterns. For anyone touching the website."),
 ("The architecture map", "docs/backend-architecture-audit-2026-09-04.html", "Every service, port and datastore. For anyone touching a backend."),
 ("The deploy runbook", "docs/mcm-gap-audit-2026-09-08/DEPLOY-RUNBOOK.md", "How a change reaches production safely, including the zero-call gate."),
 ("The environment card", "one page you hand out with the pack", "Their URLs, their test company, their login, their server, who their integrator is. Written per section."),
 ("The house rules", "one page, same for everyone", "Patch discipline, badge-with-behaviour, no-test-no-done, and the escalation path. Written once."),
]

RULES = [
 ("Patch discipline", "Any change to a file you did not write (compiled output, a config on a server, a bundle) goes through a patch script that asserts its anchors exist exactly once, is a no-op if already applied, leaves a dated backup and syntax-checks before any restart. This caught three would-be outages in the last week."),
 ("The badge is part of the change", "If a control does not work, its screen says so. If you make it work, you change the badge in the same commit. A screen that silently claims to work is worse than a missing feature."),
 ("No test, not done", "A row is finished when its test script passes, on the environment it was built for. A zero, an empty list or a 200 response is not proof; every check needs a control that must come out differently."),
 ("One integrator per shared service", "Router: division 2.1. Call-manager bundle: 1.4 and 3.3 in agreed order. Campaign service: 3.1. Everyone else hands a patch and a test to the integrator."),
 ("Zero-call gate", "Nothing restarts a switch service while a call is up. Check the live call count first, every time."),
 ("Write it down", "Every deploy and every finding goes in the shared log with the date, what changed, the backup path and how to roll back."),
]

CHECKLIST = [
 "Turn on staging: copy the production database to 121, generate fresh secrets, disable carrier calling, stop every cloned campaign, start the services.",
 "Create the five DNS names and their nginx sites (the table above).",
 "Create one test company per section with its people, numbers and queues.",
 "Issue individual SSH keys and the limited deploy user on staging and the lab.",
 "Open the vendor accounts the teams cannot start without: two desk phones, a texting sandbox, a fax line, a HubSpot developer account.",
 "Name the three integrators and tell all six sections who they are.",
 "Hand each section its pack: their plan document, the work sheet, the test scripts, their reference standard, their environment card.",
 "Book the shared test resources: the mobile that receives calls, the fax line, the two desk phones.",
]

def build_html():
    def tbl(headers, rows, widths=None):
        th = "".join(f"<th>{H.escape(h)}</th>" for h in headers)
        tr = "".join("<tr>" + "".join(f"<td>{c}</td>" for c in row) + "</tr>" for row in rows)
        return f'<div class="tw"><table><thead><tr>{th}</tr></thead><tbody>{tr}</tbody></table></div>'
    env_rows = [(f"<b>{H.escape(n)}</b>", f'<span class="mono">{H.escape(w)}</span>', f'<span class="mono">{H.escape(u)}</span>', H.escape(p), f'<span class="chip">{H.escape(s)}</span>') for n, w, u, p, s in ENVS]
    url_rows = [(f'<span class="mono">{H.escape(a)}</span>', f'<span class="mono">{H.escape(b)}</span>', H.escape(c), H.escape(d)) for a, b, c, d in URLS]
    secs = []
    for num, title, repos, apis, servers, db, tenant, third, never in SECTIONS:
        li = lambda xs: "".join(f"<li>{H.escape(x)}</li>" for x in xs)
        secs.append(f'''<article class="sec"><header><span class="snum">{num}</span><h3>{H.escape(title)}</h3></header>
<div class="grid">
<div><h4>Code they may change</h4><ul>{li(repos)}</ul></div>
<div><h4>Services and ports they call</h4><ul>{li(apis)}</ul></div>
</div>
<div class="grid">
<div><h4>Servers</h4><p>{H.escape(servers)}</p><h4>Database</h4><p>{H.escape(db)}</p></div>
<div><h4>Test company to create</h4><p>{H.escape(tenant)}</p><h4>Outside accounts they need</h4><ul>{li(third)}</ul></div>
</div>
<p class="never"><b>Never give this section:</b> {H.escape(never)}</p></article>''')
    sec_rows = [(f"<b>{H.escape(a)}</b>", H.escape(b), H.escape(c)) for a, b, c in PACK]
    return f"""<title>Team Setup Pack</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&family=Source+Serif+4:opsz,wght@8..60,600&display=swap">
<style>
:root{{--bg:#F6F5F1;--paper:#fff;--ink:#1D2129;--muted:#5C6470;--line:#DDD9D0;--accent:#0E6F6A;--code:#EEF0EA;--warn:#8A5A00;--danger:#C62828}}
@media (prefers-color-scheme:dark){{:root:not([data-theme="light"]){{--bg:#15171B;--paper:#1D2026;--ink:#E7E4DC;--muted:#A3A8B1;--line:#33373F;--accent:#3FB8B0;--code:#262A31;--warn:#E0B060;--danger:#F08A8A}}}}
:root[data-theme="dark"]{{--bg:#15171B;--paper:#1D2026;--ink:#E7E4DC;--muted:#A3A8B1;--line:#33373F;--accent:#3FB8B0;--code:#262A31;--warn:#E0B060;--danger:#F08A8A}}
*{{box-sizing:border-box}}body{{margin:0;background:var(--bg);color:var(--ink);font:14.5px/1.5 "IBM Plex Sans",system-ui,sans-serif}}
header.top{{padding:28px 40px 8px;max-width:1120px}}h1{{font:600 30px/1.15 "Source Serif 4",Georgia,serif;margin:0 0 6px;text-wrap:balance}}
.sub{{color:var(--muted);max-width:82ch;margin:0 0 8px}}
main{{padding:0 40px 80px;max-width:1120px}}
h2{{display:flex;align-items:center;gap:10px;font:600 22px/1.2 "Source Serif 4",Georgia,serif;margin:30px 0 4px;padding-bottom:6px;border-bottom:2px solid var(--accent)}}
h2 .n{{display:inline-grid;place-items:center;width:26px;height:26px;border-radius:7px;background:var(--accent);color:#fff;font:600 13px "IBM Plex Mono",monospace}}
.lede{{color:var(--muted);max-width:82ch;margin:8px 0 12px}}
.tw{{overflow-x:auto;background:var(--paper);border:1px solid var(--line);border-radius:10px;margin:10px 0 6px}}
table{{border-collapse:collapse;width:100%;min-width:720px}}
th{{text-align:left;font:600 11px "IBM Plex Sans",sans-serif;letter-spacing:.05em;text-transform:uppercase;color:var(--muted);padding:9px 11px;border-bottom:1px solid var(--line)}}
td{{padding:9px 11px;border-bottom:1px solid var(--line);vertical-align:top;font-size:13.5px}}tr:last-child td{{border-bottom:0}}
.mono{{font:500 12.5px "IBM Plex Mono",monospace;color:var(--accent)}}
.chip{{font:500 10.5px/1 "IBM Plex Mono",monospace;padding:5px 7px;border-radius:999px;background:var(--code);color:var(--muted);white-space:nowrap}}
.sec{{background:var(--paper);border:1px solid var(--line);border-radius:10px;margin:0 0 14px;padding:0 0 12px}}
.sec header{{display:flex;align-items:center;gap:10px;padding:12px 18px;border-bottom:1px solid var(--line)}}
.snum{{display:inline-grid;place-items:center;width:24px;height:24px;border-radius:7px;background:var(--accent);color:#fff;font:600 12px "IBM Plex Mono",monospace}}
.sec h3{{margin:0;font-size:16.5px}}
.grid{{display:grid;grid-template-columns:1fr 1fr;gap:0 22px;padding:0 18px}}
@media (max-width:820px){{.grid{{grid-template-columns:1fr}}}}
h4{{margin:12px 0 4px;font-size:11.5px;letter-spacing:.05em;text-transform:uppercase;color:var(--muted)}}
.sec ul{{margin:0;padding-left:18px}}.sec li{{margin:3px 0;font-size:13.5px}}.sec p{{margin:2px 0;font-size:13.5px}}
.never{{margin:12px 18px 0;padding:9px 12px;border-left:3px solid var(--danger);background:var(--code);border-radius:0 6px 6px 0;font-size:13.5px}}
.callout{{background:var(--paper);border:1px solid var(--line);border-left:4px solid var(--warn);border-radius:0 10px 10px 0;padding:12px 16px;margin:12px 0}}
ol.check{{background:var(--paper);border:1px solid var(--line);border-radius:10px;padding:14px 18px 14px 38px;margin:10px 0}}ol.check li{{margin:6px 0;max-width:88ch}}
dl{{margin:8px 0}}dt{{font-weight:600;margin-top:10px}}dd{{margin:2px 0 0 0;color:var(--ink);max-width:88ch}}
@media print{{.tw{{overflow:visible}}table{{min-width:0}}}}
</style>
<header class="top"><h1>Team Setup Pack</h1><p class="sub">What to build, issue and hand over before the ten days start on 15 September 2026: three environments, five new addresses, an access list per section, the accounts and secrets to create, and the documents each team receives. Written so you can work down it and tick things off.</p></header>
<main>

<h2><span class="n">1</span>Environments</h2>
<p class="lede">Three tiers, not six. Sections are teams, not products: all six edit one application and one API, so a separate address per team would only mean six builds of the same thing. Isolation comes from a test company per section inside a shared environment, which is exactly how the product isolates real customers.</p>
{tbl(["Tier", "Machine", "Addresses", "Who and why", "State"], env_rows)}
<div class="callout"><b>The lucky part.</b> Production moved to the new backend last week, which leaves the old production box (142.93.121.121) completely idle: no applications running, no traffic, switch off. It is identical to production by construction, so it becomes staging with no build work, only configuration.</div>

<h2><span class="n">2</span>Addresses to create</h2>
<p class="lede">Five DNS records and four nginx sites. The website one needs a build with the staging API baked in, because the API host is fixed at build time.</p>
{tbl(["Name", "Points at", "Serves", "What to set up"], url_rows)}
<p class="lede">A per-team address such as company.mycountrymobile.com is possible and cheap, but it buys nothing on its own: six addresses would still reach one API and one database. Only create them if a team needs its own switch, which is the case for sections 2 and 3, and those already have the 695 names.</p>

<h2><span class="n">3</span>Access by section</h2>
<p class="lede">Give each section the smallest set that lets it finish its rows. Nobody gets a production login; the day-7 deploy goes through the integrators.</p>
{"".join(secs)}

<h2><span class="n">4</span>Accounts and secrets to issue</h2>
<p class="lede">Do these before the first person logs in. Four of them are safety, not paperwork.</p>
<dl>{"".join(f"<dt>{H.escape(t)}</dt><dd>{H.escape(d)}</dd>" for t, d in SECRETS)}</dl>

<h2><span class="n">5</span>The pack each section receives</h2>
<p class="lede">Nine documents exist already; two are one-pagers to write per section and once for everyone.</p>
{tbl(["Document", "Where it is", "What it is for"], sec_rows)}

<h2><span class="n">6</span>House rules, same for every section</h2>
<dl>{"".join(f"<dt>{H.escape(t)}</dt><dd>{H.escape(d)}</dd>" for t, d in RULES)}</dl>

<h2><span class="n">7</span>Your checklist before day 1</h2>
<ol class="check">{"".join(f"<li>{H.escape(c)}</li>" for c in CHECKLIST)}</ol>
<div class="callout"><b>The one that will bite if skipped.</b> Staging carries a copy of the customer database. Until carrier calling is off and the cloned campaigns are stopped, a team testing the dialer can ring real customers from a test environment. Do that step first, before the addresses or the accounts.</div>
</main>"""

def build_docx():
    doc = Document()
    st = doc.styles["Normal"]; st.font.name = "Calibri"; st.font.size = Pt(10.5); st.paragraph_format.space_after = Pt(6)
    for name, size, color in (("Heading 1", 20, ACCENT), ("Heading 2", 15, ACCENT), ("Heading 3", 12, None), ("Heading 4", 10, MUTED)):
        s = doc.styles[name]; s.font.name = "Calibri"; s.font.size = Pt(size); s.font.bold = True
        if color: s.font.color.rgb = color
    doc.add_heading("Team Setup Pack", level=1)
    p = doc.add_paragraph(); r = p.add_run("What to build, issue and hand over before the ten days start on 15 September 2026: three environments, five new addresses, an access list per section, the accounts and secrets to create, and the documents each team receives."); r.font.size = Pt(10); r.font.color.rgb = MUTED

    def table(headers, rows, widths):
        t = doc.add_table(rows=1, cols=len(headers)); t.style = "Light Grid Accent 1"; t.alignment = WD_TABLE_ALIGNMENT.LEFT
        for c, h in enumerate(headers):
            cell = t.rows[0].cells[c]; cell.text = ""; r = cell.paragraphs[0].add_run(h); r.bold = True; r.font.size = Pt(9)
        for row in rows:
            cells = t.add_row().cells
            for c, v in enumerate(row):
                cells[c].text = ""; r = cells[c].paragraphs[0].add_run(v); r.font.size = Pt(9)
        for w, col in zip(widths, t.columns):
            for cell in col.cells: cell.width = w

    doc.add_heading("1. Environments", level=2)
    doc.add_paragraph("Three tiers, not six. Sections are teams, not products: all six edit one application and one API, so a separate address per team would only mean six builds of the same thing. Isolation comes from a test company per section inside a shared environment, which is how the product isolates real customers.")
    table(["Tier", "Machine", "Addresses", "Who and why", "State"], [[n, w, u, p_, s] for n, w, u, p_, s in ENVS], [Inches(0.8), Inches(1.5), Inches(1.5), Inches(2.4), Inches(0.8)])
    p = doc.add_paragraph(); r = p.add_run("The lucky part: production moved to the new backend last week, which leaves the old production box (142.93.121.121) completely idle — no applications running, no traffic, switch off. It is identical to production by construction, so it becomes staging with configuration only, no build work."); r.font.color.rgb = WARN

    doc.add_heading("2. Addresses to create", level=2)
    doc.add_paragraph("Five DNS records and four nginx sites. The website one needs a build with the staging API baked in, because the API host is fixed at build time.")
    table(["Name", "Points at", "Serves", "What to set up"], [list(u) for u in URLS], [Inches(2.1), Inches(1.3), Inches(1.6), Inches(2.0)])
    doc.add_paragraph("A per-team address such as company.mycountrymobile.com is possible and cheap, but buys nothing on its own: six addresses would still reach one API and one database. Only create them where a team needs its own switch, which is sections 2 and 3, and those already have the 695 names.")

    doc.add_heading("3. Access by section", level=2)
    doc.add_paragraph("Give each section the smallest set that lets it finish its rows. Nobody gets a production login; the day-7 deploy goes through the integrators.")
    for num, title, repos, apis, servers, db, tenant, third, never in SECTIONS:
        doc.add_heading(f"Section {num}. {title}", level=3)
        for head, items in (("Code they may change", repos), ("Services and ports they call", apis), ("Outside accounts they need", third)):
            doc.add_heading(head, level=4)
            for it in items:
                pp = doc.add_paragraph(style="List Bullet"); pp.add_run(it).font.size = Pt(10)
        for head, val in (("Servers", servers), ("Database", db), ("Test company to create", tenant)):
            pp = doc.add_paragraph(); pp.add_run(head + ": ").bold = True; pp.add_run(val)
        pp = doc.add_paragraph(); r = pp.add_run("Never give this section: " + never); r.font.color.rgb = DANGER; r.bold = True

    doc.add_heading("4. Accounts and secrets to issue", level=2)
    doc.add_paragraph("Do these before the first person logs in. Four of them are safety, not paperwork.")
    for t, d in SECRETS:
        pp = doc.add_paragraph(); pp.add_run(t + ". ").bold = True; pp.add_run(d)

    doc.add_heading("5. The pack each section receives", level=2)
    table(["Document", "Where it is", "What it is for"], [list(x) for x in PACK], [Inches(1.9), Inches(2.4), Inches(2.7)])

    doc.add_heading("6. House rules, same for every section", level=2)
    for t, d in RULES:
        pp = doc.add_paragraph(); pp.add_run(t + ". ").bold = True; pp.add_run(d)

    doc.add_heading("7. Your checklist before day 1", level=2)
    for c in CHECKLIST:
        doc.add_paragraph(c, style="List Number")
    pp = doc.add_paragraph(); r = pp.add_run("The one that will bite if skipped: staging carries a copy of the customer database. Until carrier calling is off and the cloned campaigns are stopped, a team testing the dialer can ring real customers from a test environment. Do that step first, before the addresses or the accounts."); r.font.color.rgb = WARN; r.bold = True
    out = HERE / "Cloud-PBX-Team-Setup-Pack.docx"; doc.save(out); return out

(HERE / "cloud-pbx-team-setup-pack.html").write_text(build_html(), encoding="utf-8")
d = build_docx()
print("html", (HERE / "cloud-pbx-team-setup-pack.html").stat().st_size, "docx", d.stat().st_size)
