#!/usr/bin/env python3
"""Setup cards: the shared step, then one card per section — exactly what to create, grant and
check before that team starts. Emits one page, one Word file per card, and a combined Word file."""
import html as H, pathlib
from docx import Document
from docx.shared import Pt, RGBColor, Inches
HERE = pathlib.Path(__file__).parent
ACCENT = RGBColor(0x0E, 0x6F, 0x6A); MUTED = RGBColor(0x5C, 0x64, 0x70); WARN = RGBColor(0x8A, 0x5A, 0x00)

# (key, title, subtitle, [(group, [steps])], handover, done_when)
CARDS = [
("0", "Shared setup — do this once, before any section",
 "Nothing below can start until staging exists and is safe. Half a day of work.",
 [("Make the old production box into staging (142.93.121.121)", [
    "It is idle: no applications running, no traffic, the switch is off. Nothing to uninstall.",
    "Copy today's production database onto it, so the teams work against realistic data.",
    "Generate NEW signing and encryption secrets for it and put them in each service's .env. Do not reuse production's — production currently shares one signing secret with two other portals, and thirty people must not hold it.",
    "Turn carrier calling off: remove the outbound trunk credentials, or point the trunk at a test destination. This is the step that stops a test call reaching a real customer.",
    "Set every campaign in the copied database to stopped. A cloned database carries campaigns in a running state and the dialer would redial real people.",
    "Start the services: pm2 start /root/ecosystem.config.js, then the switch units (router, queue engine, call manager, Kamailio, FreeSWITCH).",
    "Check it answers: the API on :3000, the socket service on :3003, the router on :9000."]),
  ("Create the five addresses", [
    "staging.mycountrymobile.com → 134.119.214.215 (the web box), new nginx site.",
    "api-staging.mycountrymobile.com → 142.93.121.121, nginx site copied from the api2 config.",
    "socket-staging.mycountrymobile.com → 142.93.121.121, nginx site with the websocket upgrade headers.",
    "sip-staging.mycountrymobile.com → 142.93.121.121, DNS only; Kamailio already listens on :8080 and :5061.",
    "ai-staging.mycountrymobile.com → 142.93.121.121, only if section 6 tests against staging."]),
  ("Build and publish the staging website", [
    "Create /etc/mycountrymobile-web/.env.staging from .env.production, changing api2 to api-staging, socket2 to socket-staging, sip2 to sip-staging.",
    "Build with: npx vite build --mode staging   (never npm run build -- --mode; the flag is dropped and you get the production API baked in).",
    "Before publishing, check the built files name the staging hosts and not api2.",
    "Publish to the new site root and open it once."]),
  ("Issue logins", [
    "One named SSH key per person on staging and on the lab. No shared root password.",
    "A deploy user on both boxes whose sudo is limited to reloading the specific services, nothing else. Root stays with the three integrators.",
    "One read-only account per section that can read production logs and nothing else."]),
  ("Name the three integrators", [
    "Router: the person on division 2.1. Call-manager bundle: divisions 1.4 and 3.3, in an agreed order. Campaign service: division 3.1.",
    "Tell all six sections who they are on day 1."])],
 [], "Someone who is not you can sign in to staging.mycountrymobile.com, place a call between two test users, and the call does not reach the carrier."),

("1", "Company, people, roles & locations",
 "Staging only. No switch work, so nothing this team does can drop a call.",
 [("Create their test company", [
    "Company TEAM1 on staging.",
    "Three sites, each with a different timezone, so the location work is visible.",
    "Ten people: one owner, one admin, one sub-admin, one manager, and six agents. This team's rows are about who may do what, so they need one of every role to test against.",
    "Four numbers: one pointed at a person, one at a group, one at a menu, one left unassigned in the pool."]),
  ("Grant code access", [
    "Bitbucket: default-api, tenant-api (write, on a branch).",
    "GitHub: mycountrymobile-web (write, on a branch)."]),
  ("Grant server access", [
    "Staging, as the deploy user. They may reload default-api and tenant-api and nothing else.",
    "Staging database: read-write on the main database and on the TEAM1 tenant database only.",
    "Read-only production logs.",
    "No production login."]),
  ("Outside accounts", [
    "A Google Workspace test tenant, only if they take the contact or calendar rows."])],
 ["Their section plan document", "The work sheet filtered to Company and Admin", "The test scripts for modules 1 and 9",
  "docs/company-structure-reference — the market standard for company, sites and roles", "docs/people-and-teams-sheet.md"],
 "They can sign in as each of the five roles and see a different set of screens."),

("2", "Phone system",
 "The lab box is theirs to restart. Screens go to staging. This is the team that needs real hardware.",
 [("Give them the lab", [
    "The 695 stack (45.58.113.194) with root. They will restart the router, FreeSWITCH and Kamailio many times a day.",
    "Tell them the rule that matters: check the live call count before any restart, every time."]),
  ("Create their test company", [
    "Company TEAM2 on the lab.",
    "Six people, each with a browser phone and at least one with a desk phone.",
    "Two room phones (no owner, their own extension), because the room-phone rows need one.",
    "Four numbers: one to a person, one to a menu, one to a group, one to voicemail.",
    "A voicemail box with two messages already in it, so the voicemail rows have something to work on."]),
  ("Hardware to provide", [
    "Two desk phones, any Yealink or Poly, on the same network as the lab or reachable from it.",
    "One mobile that can receive calls, for the outside-number and sequential-ring rows.",
    "Software phones for the rest: the test harness at /root/mcm-patches-10sep/kamailio-bye/tests already registers and places calls, and it proved park, transfer and call waiting last night."]),
  ("Grant code access", [
    "Bitbucket: esl-manager, default-api, tenant-api (write, on a branch).",
    "GitHub: mycountrymobile-web (write, on a branch).",
    "The switch tree on the lab: /opt/fs-xml-api-1.2.5, /etc/freeswitch, /etc/kamailio."]),
  ("Grant server access", [
    "Lab: root. Staging: deploy user for the screens.",
    "Lab database: read-write. Staging: read-write on the TEAM2 tenant only.",
    "No production login. Their day-7 deploy goes through the router integrator, who is on this team."])],
 ["Their section plan document", "The work sheet filtered to Phone system", "The test scripts for modules 2, 3, 4 and 6",
  "docs/pbx-feature-reference — the market standard, feature by feature", "docs/desk-phone-audit-8sep2026 for the device rows",
  "The patch-script rule from the house rules page: this team edits files nobody wrote by hand"],
 "Two software phones on the lab can call each other, hold, transfer and park, and the console shows it."),

("3", "Contact centre & campaigns",
 "Shares the lab with section 2 for the switch, owns the queue engine on it.",
 [("Agree the split with section 2", [
    "Same lab box. Section 2 owns the router and FreeSWITCH; section 3 owns the queue engine and the campaign service.",
    "Neither restarts the other's service without a word. Both check the live call count first."]),
  ("Create their test company", [
    "Company TEAM3 on the lab.",
    "Three queues: one simple, one with skills, one with an overflow rule, because those are three different rows.",
    "Six agents who can go on and off duty, with break reasons configured.",
    "One campaign with twenty test leads. Every lead must be a number you own or a number that rings nowhere. Never a customer number, even on the lab."]),
  ("Grant code access", [
    "Bitbucket: campaign-api, esl-manager (write, on a branch).",
    "GitHub: mycountrymobile-web (write, on a branch).",
    "The queue engine on the lab: /opt/queue-agent-service and the queue script in /etc/freeswitch/scripts."]),
  ("Grant server access", [
    "Lab: root for the queue engine and the campaign service.",
    "Lab Mongo: read-write. Queues and agents live in Mongo, not MySQL, which surprises people on their first day.",
    "Staging: deploy user for the screens and reports.",
    "No production login."]),
  ("Warn them about one thing", [
    "The campaign dialer on a cloned database will dial whatever the leads say. Confirm the twenty test leads before the first campaign run, not after."])],
 ["Their section plan document", "The work sheet filtered to Contact centre", "The test scripts for module 8 and the queue rows in module 2",
  "docs/campaign-feature-reference and docs/call-queues-and-ivr-sheet.md",
  "The agent workday model in docs — duty, breaks, wrap-up and the timers, already researched"],
 "A call into a queue on the lab rings an agent, the supervisor can listen, and the dashboard shows it live."),

("4", "Messaging: SMS, fax, chat & video",
 "Staging only. The risk here is not calls, it is messages reaching real people.",
 [("Create their test company", [
    "Company TEAM4 on staging.",
    "Four people, so chat and video have more than two participants.",
    "One texting-capable number from your carrier's sandbox, not the production account.",
    "One fax number."]),
  ("Outside accounts to open", [
    "A sandbox account with your SMS carrier. A test message sent from the production gateway to a real handset is a complaint, and the 10DLC registration is attached to the production account.",
    "A fax test service, or a physical fax line the team can use.",
    "The video host: they can use the existing meet2 server; confirm it is reachable from their machines."]),
  ("Grant code access", [
    "Bitbucket: sms-api, chat-api, video-api, media-api (write, on a branch).",
    "GitHub: mycountrymobile-web (write, on a branch)."]),
  ("Grant server access", [
    "Staging, deploy user, may reload the four services above.",
    "Staging database: read-write on the TEAM4 tenant.",
    "No production login and no production texting credentials."])],
 ["Their section plan document", "The work sheet filtered to Messaging", "The test scripts for module 7",
  "The 10DLC notes in the audit: registration lives in the texting service and calls the registry with your own account"],
 "Two of their test users can message each other, and a text sent from staging does not appear on the production gateway."),

("5", "CRM, integrations & API",
 "Staging only. Everything they touch is a third party, so the accounts matter more than the servers.",
 [("Create their test company", [
    "Company TEAM5 on staging.",
    "Two people and twenty contacts, some deliberately duplicated so the dedupe row has something to fix."]),
  ("Outside accounts to open", [
    "A free HubSpot developer account. Not your production HubSpot: a test call must not log against a real customer record.",
    "A request-bin style URL for the webhook rows.",
    "A Google Cloud project, for the contact-sync origin fix. That one needs your Google console, so do it yourself and hand them the result."]),
  ("Grant code access", [
    "Bitbucket: crm-integration-api, contact-api, default-api (write, on a branch).",
    "GitHub: mycountrymobile-web (write, on a branch)."]),
  ("Grant server access", [
    "Staging, deploy user, may reload the integration services.",
    "Staging database: read-write on the TEAM5 tenant.",
    "No production login and no production CRM credentials."]),
  ("One shared decision", [
    "Putting a login in front of the API documentation belongs to either this section or section 1. Decide on day 1; today the documentation is public on production, which hands anyone the full route list."])],
 ["Their section plan document", "The work sheet filtered to Integrations", "The test scripts for module 11",
  "The architecture map, so they can see every service and port before they design the public API"],
 "A call on staging appears against a contact in their HubSpot developer account."),

("6", "AI & chatbot",
 "Owned by your AI team, finishing this week. They need almost nothing new; what they need is two agreements.",
 [("Create their test company", [
    "Company TEAM6 on staging, with one number pointed at the AI receptionist."]),
  ("Agree the router hand-off", [
    "Today the AI answers by its own path; the call router has no AI target, so a menu key cannot point at it.",
    "The AI team writes a one-page spec of what the router should hand over and what comes back. Division 2.1 builds the router side. Agree the spec on day 1, not day 8."]),
  ("Agree the chat hand-off", [
    "The chatbot needs a way to pass a visitor to a person. Division 3.5 is building the queue side. Same rule: agree the shape on day 1."]),
  ("Grant access", [
    "Whatever they use today, unchanged. Plus staging, read-only, so they can see the receptionist in the product.",
    "No new production access."])],
 ["Their section plan document", "The two hand-off specs, once written", "The test scripts for the AI rows in module 13"],
 "A number on staging reaches the AI receptionist, and both hand-off specs are written and accepted by 2.1 and 3.5."),
]

def build_html():
    cards = []
    for key, title, sub, groups, handover, done in CARDS:
        gh = ""
        for gname, steps in groups:
            gh += f'<h4>{H.escape(gname)}</h4><ol>' + "".join(f"<li>{H.escape(s)}</li>" for s in steps) + "</ol>"
        hand = f'<h4>Hand them</h4><ul class="hand">' + "".join(f"<li>{H.escape(x)}</li>" for x in handover) + "</ul>" if handover else ""
        cards.append(f'''<section class="card" id="c{key}"><header><span class="num">{key}</span><div><h2>{H.escape(title)}</h2><p class="sub">{H.escape(sub)}</p></div></header>
<div class="body">{gh}{hand}<p class="done"><b>Set up correctly when:</b> {H.escape(done)}</p></div></section>''')
    nav = "".join(f'<a href="#c{k}"><span class="num">{k}</span>{H.escape(t.split(" — ")[0])}</a>' for k, t, *_ in CARDS)
    return f"""<title>Section Setup Cards</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&family=Source+Serif+4:opsz,wght@8..60,600&display=swap">
<style>
:root{{--bg:#F6F5F1;--paper:#fff;--ink:#1D2129;--muted:#5C6470;--line:#DDD9D0;--accent:#0E6F6A;--code:#EEF0EA;--warn:#8A5A00}}
@media (prefers-color-scheme:dark){{:root:not([data-theme="light"]){{--bg:#15171B;--paper:#1D2026;--ink:#E7E4DC;--muted:#A3A8B1;--line:#33373F;--accent:#3FB8B0;--code:#262A31;--warn:#E0B060}}}}
:root[data-theme="dark"]{{--bg:#15171B;--paper:#1D2026;--ink:#E7E4DC;--muted:#A3A8B1;--line:#33373F;--accent:#3FB8B0;--code:#262A31;--warn:#E0B060}}
*{{box-sizing:border-box}}body{{margin:0;background:var(--bg);color:var(--ink);font:14.5px/1.5 "IBM Plex Sans",system-ui,sans-serif}}
header.top{{padding:28px 40px 8px;max-width:1000px}}h1{{font:600 30px/1.15 "Source Serif 4",Georgia,serif;margin:0 0 6px}}
.lede{{color:var(--muted);max-width:80ch;margin:0 0 10px}}
nav{{display:flex;flex-wrap:wrap;gap:8px;padding:0 40px 14px}}nav a{{display:inline-flex;align-items:center;gap:8px;padding:7px 12px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink);text-decoration:none;font-size:13.5px}}
.num{{display:inline-grid;place-items:center;width:24px;height:24px;border-radius:7px;background:var(--accent);color:#fff;font:600 12px "IBM Plex Mono",monospace;flex:none}}
main{{padding:0 40px 80px;max-width:1000px}}
.card{{background:var(--paper);border:1px solid var(--line);border-radius:12px;margin:0 0 18px;overflow:hidden}}
.card header{{display:flex;gap:12px;align-items:flex-start;padding:14px 20px;border-bottom:1px solid var(--line)}}
.card h2{{margin:0;font:600 19px/1.25 "Source Serif 4",Georgia,serif}}.card .sub{{margin:3px 0 0;color:var(--muted);font-size:13.5px;max-width:78ch}}
.body{{padding:4px 20px 16px}}
h4{{margin:16px 0 6px;font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--accent)}}
ol,ul{{margin:0;padding-left:20px}}li{{margin:5px 0;max-width:86ch}}
ul.hand li{{color:var(--ink)}}
.done{{margin:16px 0 0;padding:10px 13px;background:var(--code);border-left:3px solid var(--accent);border-radius:0 7px 7px 0;max-width:88ch}}
@media print{{nav{{display:none}}.card{{break-inside:avoid}}}}
</style>
<header class="top"><h1>Section Setup Cards</h1><p class="lede">One card per section: exactly what to create, grant and check before that team starts. Card 0 is shared and comes first; nothing else works until it is done. Each card ends with a single check that tells you the setup is right.</p></header>
<nav>{nav}</nav>
<main>{"".join(cards)}</main>"""

def card_doc(key, title, sub, groups, handover, done, doc=None, save=True):
    own = doc is None
    if own:
        doc = Document()
        st = doc.styles["Normal"]; st.font.name = "Calibri"; st.font.size = Pt(10.5); st.paragraph_format.space_after = Pt(5)
        for name, size, color in (("Heading 1", 19, ACCENT), ("Heading 2", 14, ACCENT), ("Heading 3", 11, None), ("Heading 4", 10, MUTED)):
            s = doc.styles[name]; s.font.name = "Calibri"; s.font.size = Pt(size); s.font.bold = True
            if color: s.font.color.rgb = color
    doc.add_heading(("Setup card " + key + " — " if key != "0" else "") + title, level=1 if own else 2)
    p = doc.add_paragraph(); r = p.add_run(sub); r.font.size = Pt(10); r.font.color.rgb = MUTED
    for gname, steps in groups:
        doc.add_heading(gname, level=3 if own else 3)
        for s in steps:
            doc.add_paragraph(s, style="List Number")
    if handover:
        doc.add_heading("Hand them", level=3)
        for x in handover:
            doc.add_paragraph(x, style="List Bullet")
    p = doc.add_paragraph(); p.add_run("Set up correctly when: ").bold = True; p.add_run(done)
    if own and save:
        out = HERE / f"Cloud-PBX-Setup-Card-{key}.docx"; doc.save(out); return out
    return doc

(HERE / "cloud-pbx-setup-cards.html").write_text(build_html(), encoding="utf-8")
made = [card_doc(*c) for c in CARDS]
comb = Document()
st = comb.styles["Normal"]; st.font.name = "Calibri"; st.font.size = Pt(10.5); st.paragraph_format.space_after = Pt(5)
for name, size, color in (("Heading 1", 20, ACCENT), ("Heading 2", 15, ACCENT), ("Heading 3", 11, None), ("Heading 4", 10, MUTED)):
    s = comb.styles[name]; s.font.name = "Calibri"; s.font.size = Pt(size); s.font.bold = True
    if color: s.font.color.rgb = color
comb.add_heading("Section Setup Cards", level=1)
p = comb.add_paragraph(); r = p.add_run("One card per section: exactly what to create, grant and check before that team starts. Card 0 is shared and comes first."); r.font.color.rgb = MUTED
for i, c in enumerate(CARDS):
    if i: comb.add_page_break()
    card_doc(*c, doc=comb, save=False)
out = HERE / "Cloud-PBX-Setup-Cards.docx"; comb.save(out); made.append(out)
for f in made: print(f.name, f.stat().st_size)
