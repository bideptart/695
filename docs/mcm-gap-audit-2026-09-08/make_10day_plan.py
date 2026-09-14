#!/usr/bin/env python3
"""10-day delivery plan: 6 sections x 5 divisions (one person each), work lists drawn from the
audit rows (by id) plus named extra items, a day schedule, definition of done and hand-offs."""
import html, importlib.util, pathlib
HERE = pathlib.Path(__file__).parent
spec = importlib.util.spec_from_file_location("wr", HERE / "make_work_report.py"); wr = importlib.util.module_from_spec(spec); spec.loader.exec_module(wr)
ROWS = {r["id"]: r for r in wr.load_rows()}
TS = wr.test_status()
for r in ROWS.values():
    r["bucket"] = wr.bucket(r, TS.get(r["id"], "")); r["task"] = wr.task_for(r, r["bucket"])

# Each division: (title, goal, [row ids], [extra items], "after day 10" ids/notes, hand-offs)
PLAN = [
 ("1", "Company, people, roles & locations", "The admin side: who exists, what they may do, where they sit, what the company owns.", [
  ("1.1", "People & roles", "Every person, role and permission behaves as the screen says and as the market expects.",
   ["9.3", "9.4", "9.5", "9.6"], ["Per-operation permission checks on the routers beyond the four guarded ones (from 9.4)", "Role → template link: picking a role applies its template (from 9.6)", "Template lock on the phone-settings screen (the last leaking screen)"],
   {"9.8": "SCIM: design only, build after day 10"}, ["Hands the settings/phone screen change to 2.2 (user calling) if they touch it the same day"]),
  ("1.2", "Sites & company hours", "Locations are real objects: their own hours, their own clock, one table to run them from.",
   ["9.1", "9.2", "2.4", "2.5"], ["Hours editor that accepts several open periods per day (the router already honours them)", "Per-location opening hours stored on the site and read by the router", "Holiday list reusable across lines; reduced-hours holidays"],
   {}, ["Router change for per-location hours goes through 2.1 (inbound routing) as one patch"]),
  ("1.3", "Numbers & ownership", "A number knows what it belongs to; the pool, labels and main number all hold.",
   ["1.1", "1.2", "1.3", "1.11", "1.12", "1.14", "1.6", "1.7"], ["Owner type on a number (person / group / queue / menu / room / main) as a column, not derived from routing", "Swap and reassign-from-pool flows; cooling-off period", "Fold the five DID dist-only patches into default-api source so a rebuild cannot lose them"],
   {}, ["Carrier release for the pool (1.12) needs the wholesale API contact — raise on day 1"]),
  ("1.4", "Security, sign-in & audit", "Nobody gets in or changes something without it being controlled and recorded.",
   ["9.9", "9.10", "10.10"], ["Retire the shared master OTP as a live second factor (policy decision + code)", "Admin change log screen over company_settings_history plus a generic write hook", "Auth on the API docs and a key/rate-limit story for the public API", "Put authentication on the call manager's transfer / hang-up / transcription endpoints (found 10 Sep, no auth at all)"],
   {"SAML IdPs": "SAML is built and switched off; enabling it with named IdPs is after day 10"}, ["Call-manager auth touches the same bundle as 3.3 (supervision) — coordinate patch order"]),
  ("1.5", "People lifecycle & bulk", "Adding, removing and restoring people is safe and can be done in bulk.",
   ["9.7", "6.2"], ["Removing a person must not wipe numbers' routing or repoint colleagues' forwards (P10)", "Deleted-people tab with 72-hour restore (two endpoints; data already kept)", "Bulk admin access, bulk delete", "BYOD flag on a device and the self-setup refusal server-side"],
   {}, ["Removal routing fix interacts with 1.3 (number ownership) — agree the rule on day 1"]),
 ]),
 ("2", "Phone system", "Routing, calling, voicemail, recording and devices: the PBX itself.", [
  ("2.1", "Inbound routing", "Every way a call can arrive lands where the admin said, including menus with the full set of key actions.",
   ["2.1", "2.3", "2.6", "2.7", "2.12", "2.13"], ["Menu key actions: dial-by-name, operator, play-a-message-then-return, AI agent as a real target", "Company emergency-mode switch that diverts every flow", "Queue priority across queues in the engine (the card must not say Active before)", "Take the per-location hours router patch from 1.2"],
   {"2.2": "Flow builder: after day 10", "2.15": "Carrier failover: needs the carrier", "2.17": "API router: after day 10"}, ["Owns router patches for the section; other divisions hand router changes to this person"]),
  ("2.2", "User calling", "Everything a person does on a call works from the console and from a desk phone.",
   ["3.5", "3.6", "3.8", "3.9", "3.12", "3.13", "3.15", "3.17", "1.8"], ["Personal claimable hold queue (the other half of 3.5)", "Call flip: pull a live call to another device", "Presence dot truthfulness + custom status with timer", "*67 / *82 per-call caller-ID block", "Prove 3.9, 3.12, 3.13, 3.15 with two phones (scripts exist)"],
   {"3.14": "Executive assistant: after day 10"}, ["Sequential-ring and outside-number tests need a real mobile — book one"]),
  ("2.3", "Voicemail & recording", "Voicemail and recording match what customers expect: PIN, email, transcripts, shared boxes, consent.",
   ["4.1", "4.2", "4.4", "4.5", "4.6", "4.7", "4.8", "4.9"], ["Voicemail PIN, email notification rules, forward/flag per message", "Shared (group) mailbox with shared read state", "Verify voicemail-to-text (reported live 10 Sep) and set the badge", "Recording pause/resume; per-user automatic recording read by the router", "Two-party-consent skip by area code"],
   {"4.11": "Export to customer bucket: after day 10"}, ["Router reads for per-user recording go through 2.1"]),
  ("2.4", "Devices & endpoints", "Desk phones do what desk phones do: keys, BLF, park keys, hot-desking, reboot from the portal.",
   ["6.3", "7.7", "7.6", "6.4", "6.7", "6.9", "6.10", "6.1"], ["Provisioning templates: speed dial, BLF, park keys, group lines per vendor", "Hot-desking PIN login with 24 h auto-logout", "Mobile app: send the captcha token (login is broken today)", "Reboot / resync / firmware from the portal; device alerts", "Vendor RPS accounts for zero-touch (owner to open the accounts)"],
   {"6.6": "Native desktop apps: after day 10"}, ["BLF for park and for presence needs the presence feed from 4.5 (messaging) — agree the SUBSCRIBE format on day 2"]),
  ("2.5", "Call records & switch quality", "Every call leaves a truthful record; quality is visible.",
   ["10.1", "10.6", "10.7", "2.9", "2.10"], ["CDR normalisation: real numbers (no 77701 prefix / _web), direction, internal calls, target kind and id", "One interaction id across legs; which device answered", "Call-quality screen with MOS bands (values are captured already)", "Group voicemail and real rotation for ring groups"],
   {}, ["Least-talk-time counters live in campaign-api — owned by 3.1"]),
 ]),
 ("3", "Contact centre & campaigns", "Queues, agents, supervisors and the outbound dialer.", [
  ("3.1", "Queue routing", "Every ring strategy does what its name says; skills, last-agent and overflow are proven.",
   ["2.8", "2.10", "2.11", "2.14", "8.7"], ["Stop the queue save from wiping talk_time / calls_answered (two lines in campaign-api)", "Members-tab 'nothing to save' trap", "Overflow while waiting on a threshold", "Skills: proficiency levels; prove skills routing with a real call"],
   {}, ["Shares campaign-api with 3.4 — one branch, daily merge"]),
  ("3.2", "Agent workday", "Duty, breaks, wrap-up and dispositions behave like the reference platforms.",
   ["8.1", "8.2", "8.3", "8.8", "10.5"], ["Disposition save posts wrap-up end; console badge to Active", "Auto-off-duty on missed call; global availability vs per-queue active", "Two-level dispositions; enforce-before-release", "Agent daily stats, adherence, occupancy from the duty history"],
   {}, ["Wrap-up wiring touches the console — coordinate with 2.2 on stage-column changes"]),
  ("3.3", "Supervision & live view", "Supervisors see and act on everything live.",
   ["8.5", "8.9", "10.2", "10.4", "10.8"], ["Per-action permissions for listen/whisper/barge/take", "Service level %, drill-through, live metrics API", "Queue analytics: show campaign queues; KPI definitions (ASA/AHT/SL/abandon)", "Alerts that are measured, not just stored: SL, duty, queue size, wait"],
   {"8.6": "Screen capture: after day 10", "8.10": "Coaching teams: after day 10"}, ["Bundle patches to the call manager go through one integrator with 1.4"]),
  ("3.4", "Outbound dialer", "The campaign dialer is safe, truthful and complete.",
   ["13.3"], ["Server-side check that an agent has joined before a progressive campaign dials", "Consent / calling-window gate that does not starve agents silently (9 Sep finding)", "Campaign call records and outcomes end to end (ingest + emit)", "Answered-count and outcome bar from one source", "Authentication on the campaign routes found open (9-10 Sep audits)"],
   {}, ["Shares campaign-api and esl-manager with 3.1 and 3.3"]),
  ("3.5", "Reports & omnichannel", "Standard reports ship on schedule; the queue model is ready for chat and email.",
   ["10.3", "10.9", "10.11", "7.9"], ["Six standard CSV exports with published field definitions", "Release the scheduled-report trigger (built, not on production)", "KPI dictionary + change log", "Web chat → human agent hand-off (MVP: one queue with a channel field and capacity)"],
   {"7.9 full": "Full omnichannel model: after day 10"}, ["Web-chat hand-off depends on the chatbot team (section 6)"]),
 ]),
 ("4", "Messaging: SMS, fax, chat & video", "Everything that is not a voice call.", [
  ("4.1", "SMS", "Texting is compliant and provable end to end.",
   ["7.2"], ["Release STOP / HELP handling (built in sms-api, needs the build + reload)", "Prove one inbound and one outbound SMS end to end with a delivery receipt", "Usage line for messages (the wallet deducts without a ledger row)"],
   {}, ["10DLC status comes from the registry — hours to days, start day 1"]),
  ("4.2", "Fax", "Send, receive, and bill a fax.",
   ["7.5", "6.9"], ["Prove send + receive with a real fax line", "Fax over an ATA (T.38 / pass-through)", "Usage line for fax pages; page allowance"],
   {}, ["Needs a physical fax or a fax test service"]),
  ("4.3", "Team chat", "Channels behave like a modern team messenger.",
   ["7.3"], ["Public/private channels with irreversible privacy", "Unified SMS + chat composer", "Prove two-user messaging and a third user's exclusion"],
   {}, []),
  ("4.4", "Video meetings", "Meetings work for guests and phones, not only two browsers.",
   ["7.4"], ["Prove schedule → join → recording from two browsers", "Guest join, waiting room, participant caps", "Phone dial-in (needs a number and the bridge)"],
   {"dial-in": "PSTN dial-in: after day 10 unless the bridge exists"}, []),
  ("4.5", "Presence, paging & lamps", "People can see who is free and reach a room without dialling.",
   ["7.8", "3.17"], ["Paging / intercom groups (multicast or server-mediated)", "Presence feed the desk phones can subscribe to (for BLF in 2.4)", "Custom status with timer; calendar-driven busy"],
   {}, ["BLF format agreed with 2.4 on day 2"]),
 ]),
 ("5", "CRM, integrations & API", "The product as a citizen of the customer's other tools.", [
  ("5.1", "CRM connectors", "A call shows up in the CRM and the CRM shows up on the call.",
   ["11.1", "11.2"], ["Prove HubSpot connect → call logged on the contact", "Native call logging + screen pop per CRM with per-object rules", "Zendesk / Microsoft 365 badged honestly until wired"],
   {}, []),
  ("5.2", "Public API & webhooks", "A customer can build on the platform safely.",
   ["11.3", "11.4", "11.5"], ["API keys, scopes, rate limits, docs behind sign-in", "Signed webhook payloads, per-subscription secrets, event families", "Customer websocket subscriptions"],
   {}, ["Docs-auth overlaps 1.4 — agree who ships it (suggest 1.4)"]),
  ("5.3", "Contacts & directory sync", "Contacts come in clean and stay clean.",
   ["11.7"], ["Google contact sync origin mismatch (owner's Google console)", "Personal vs shared contacts", "Dedupe on re-upload"],
   {}, []),
  ("5.4", "Marketplace & automation", "Zapier / Make style automation.",
   ["11.8"], ["Zapier app or generic automation hooks over the webhook layer"],
   {"11.8": "Marketplace listing: after day 10; ship the hooks"}, ["Depends on 5.2"]),
  ("5.5", "Integration QA", "Every integration path is run end to end before day 10.",
   [], ["Run every script in modules 7 and 11 on the test page; file defects against the owning division", "Regression on days 8-9 for sections 1-5"],
   {}, ["Reports to all divisions; no build work"]),
 ]),
 ("6", "AI & chatbot (AI team; hand-offs only)", "Owned by the AI team, due end of this week. Listed so the PBX side knows what to hand over and what to expect back.", [
  ("6.1", "AI receptionist as a router target", "A number or a menu key can point at the AI receptionist.", ["13.4"], ["Router AI branch (today the AI answers by its own path; the router has no AI target)"], {}, ["Router work through 2.1"]),
  ("6.2", "Voicemail-to-text", "Every voicemail carries a transcript.", ["4.4"], ["Verify the 10 Sep release; badge to Active"], {}, ["Shared with 2.3"]),
  ("6.3", "AI monitoring & transcription flags", "Coming-soon flags become real or stay honestly off.", [], ["Live transcription, AI monitoring, recap: each either live or badged coming-soon"], {}, []),
  ("6.4", "AI usage meter", "The AI meter stays the one working meter.", [], ["Keep allowance → balance guard → lock behaviour; expose it in usage reports"], {}, ["Billing team"]),
  ("6.5", "Chatbot → human hand-off", "The chatbot can hand a visitor to a person.", [], ["Hand-off into the queue MVP from 3.5"], {}, ["Depends on 3.5"]),
 ]),
]

DAYS = [
 ("Day 1", "Prove. Run every test script for your rows; record pass/fail; agree hand-offs with the divisions named in your list."),
 ("Days 2–6", "Build. Smallest item first; one patch per change with anchors, backup and a test; daily merge in the shared services (router, call manager, campaign-api)."),
 ("Day 7", "Ship what is ready to production with the zero-call gate; re-run your test scripts on production."),
 ("Days 8–9", "Regression. Run the whole module's scripts, not only your rows; fix what broke; update the audit row and its badge in the same change."),
 ("Day 10", "Hand over. Every row you own is WORKING with a passed script, or is on the after-day-10 list with a one-line reason."),
]

def status_chip(st):
    c = {"WORKING": "#2E7D32", "PRESENT": "#1565C0", "PARTIAL": "#B07514", "STORED-ONLY": "#8E24AA", "BROKEN": "#C62828", "MISSING": "#757575", "NOT DETERMINED": "#5D4037", "AHEAD": "#00695C", "EXCLUDED": "#455A64"}.get(st, "#777")
    return f'<span class="chip" style="--c:{c}">{st}</span>'

md = ["# Cloud PBX — 10-day delivery plan (14 Sep 2026)", "",
      "Six sections, five divisions each, all running at the same time. Each division has its own rows from the audit, extra items, hand-offs, and an after-day-10 list. Definition of done for every row: its test script on the Cloud PBX Test Scripts page passes on production.", "",
      "## The ten days", ""] + [f"- **{d}** — {t}" for d, t in DAYS] + [""]
secs = []
people = 0
for snum, stitle, sdesc, divs in PLAN:
    md += [f"## Section {snum}. {stitle}", sdesc, ""]
    dhtml = []
    for dnum, dtitle, goal, ids, extras, after, handoffs in divs:
        people += 1
        rows = [ROWS[i] for i in ids if i in ROWS]
        md += [f"### Division {dnum} — {dtitle}", f"Goal: {goal}", "", "Audit rows:"]
        md += [f"- {r['id']} {r['feature']} [{r['status']}] — {r['task']}" for r in rows]
        if extras: md += ["", "Also build / prove:"] + [f"- {e}" for e in extras]
        if after: md += ["", "After day 10:"] + [f"- {k}: {v}" for k, v in after.items()]
        if handoffs: md += ["", "Hand-offs:"] + [f"- {h}" for h in handoffs]
        md.append("")
        trs = "".join(f'<tr><td class="id">{r["id"]}</td><td><b>{html.escape(r["feature"])}</b></td><td>{status_chip(r["status"])}</td><td>{html.escape(r["task"])}</td></tr>' for r in rows)
        extras_h = "".join(f"<li>{html.escape(e)}</li>" for e in extras)
        after_h = "".join(f"<li><b>{html.escape(k)}</b>: {html.escape(v)}</li>" for k, v in after.items())
        hand_h = "".join(f"<li>{html.escape(h)}</li>" for h in handoffs)
        dhtml.append(f'''<article class="div"><header><span class="dnum">{dnum}</span><h3>{html.escape(dtitle)}</h3></header>
<p class="goal">{html.escape(goal)}</p>
{'<div class="tw"><table><thead><tr><th>Id</th><th>Feature</th><th>Today</th><th>What to do</th></tr></thead><tbody>' + trs + '</tbody></table></div>' if rows else ''}
{'<h4>Also build / prove</h4><ul>' + extras_h + '</ul>' if extras else ''}
{'<h4>After day 10</h4><ul class="after">' + after_h + '</ul>' if after else ''}
{'<h4>Hand-offs</h4><ul class="hand">' + hand_h + '</ul>' if handoffs else ''}
</article>''')
    secs.append(f'<section id="s{snum}"><h2><span class="snum">{snum}</span>{html.escape(stitle)}<span class="count">5 divisions</span></h2><p class="desc">{html.escape(sdesc)}</p>{"".join(dhtml)}</section>')
md += ["## Can they all work at the same time?", "",
       "Yes, with three rules. (1) Shared services have one integrator each: the router (division 2.1), the call manager bundle (1.4 and 3.3 agree order), campaign-api (3.1). Everyone else hands their change to the integrator as a patch script with anchors and a test. (2) Every change ships with its audit row and screen badge updated in the same commit. (3) Nothing is 'done' without its test script passing on production. Tests that need a phone or an account are booked on day 1.", "",
       "## What will not fit in ten days", "",
       "Flow builder (2.2), SCIM (9.8), native desktop apps (6.6), executive assistant (3.14), screen capture (8.6), coaching teams (8.10), the full omnichannel queue model (7.9), carrier failover (2.15), API-driven router (2.17), marketplace listing (11.8), and anything needing vendor accounts that are not open yet (zero-touch provisioning, fax line, 10DLC registry timing). They are listed inside the divisions as after-day-10 with a reason.", ""]
(HERE / "10-DAY-PLAN.md").write_text("\n".join(md), encoding="utf-8")
nav = "".join(f'<a href="#s{n}"><span class="snum">{n}</span>{html.escape(t)}</a>' for n, t, _, _ in PLAN)
days_h = "".join(f'<li><b>{d}</b> {html.escape(t)}</li>' for d, t in DAYS)
page = f"""<title>Cloud PBX 10-Day Plan</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&family=Source+Serif+4:opsz,wght@8..60,600&display=swap">
<style>
:root{{--bg:#F6F5F1;--paper:#fff;--ink:#1D2129;--muted:#5C6470;--line:#DDD9D0;--accent:#0E6F6A;--code:#EEF0EA;--warn:#8A5A00}}
@media (prefers-color-scheme:dark){{:root:not([data-theme="light"]){{--bg:#15171B;--paper:#1D2026;--ink:#E7E4DC;--muted:#A3A8B1;--line:#33373F;--accent:#3FB8B0;--code:#262A31;--warn:#E0B060}}}}
:root[data-theme="dark"]{{--bg:#15171B;--paper:#1D2026;--ink:#E7E4DC;--muted:#A3A8B1;--line:#33373F;--accent:#3FB8B0;--code:#262A31;--warn:#E0B060}}
*{{box-sizing:border-box}}body{{margin:0;background:var(--bg);color:var(--ink);font:14.5px/1.5 "IBM Plex Sans",system-ui,sans-serif}}
header{{padding:28px 40px 10px;max-width:1180px}}h1{{font:600 30px/1.15 "Source Serif 4",Georgia,serif;margin:0 0 6px;text-wrap:balance}}
.sub{{color:var(--muted);max-width:80ch;margin:0 0 12px}}
nav{{display:flex;flex-wrap:wrap;gap:8px;padding:0 40px 14px}}nav a{{display:inline-flex;align-items:center;gap:8px;padding:7px 12px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink);text-decoration:none;font-size:13.5px}}
.snum{{display:inline-grid;place-items:center;width:22px;height:22px;border-radius:6px;background:var(--accent);color:#fff;font:600 12px "IBM Plex Mono",monospace}}
main{{padding:0 40px 80px;max-width:1180px}}
.days{{background:var(--paper);border:1px solid var(--line);border-radius:10px;padding:14px 18px;margin:0 0 26px}}.days h2{{border:0;margin:0 0 8px;font-size:18px}}.days ul{{margin:0;padding-left:18px}}.days li{{margin:4px 0;max-width:90ch}}
section{{margin:0 0 34px}}h2{{display:flex;align-items:center;gap:10px;font:600 22px/1.2 "Source Serif 4",Georgia,serif;margin:0 0 4px;padding-bottom:6px;border-bottom:2px solid var(--accent)}}
.count{{margin-left:auto;font:500 12px "IBM Plex Mono",monospace;color:var(--muted)}}.desc{{color:var(--muted);margin:6px 0 14px;max-width:80ch}}
.div{{background:var(--paper);border:1px solid var(--line);border-radius:10px;margin:0 0 14px;padding:0 0 10px;overflow:hidden}}
.div header{{display:flex;align-items:center;gap:10px;padding:12px 18px;border-bottom:1px solid var(--line)}}.dnum{{font:500 13px "IBM Plex Mono",monospace;color:var(--accent)}}.div h3{{margin:0;font-size:16.5px;font-weight:600}}
.person{{margin-left:auto;font:500 11px "IBM Plex Mono",monospace;letter-spacing:.04em;text-transform:uppercase;color:var(--muted);border:1px solid var(--line);border-radius:999px;padding:3px 8px}}
.goal{{margin:10px 18px 6px;max-width:80ch}}h4{{margin:12px 18px 4px;font-size:12px;letter-spacing:.05em;text-transform:uppercase;color:var(--muted)}}
.div ul{{margin:0 18px 6px;padding-left:18px;max-width:85ch}}.div li{{margin:3px 0}}.after li{{color:var(--warn)}}
.tw{{overflow-x:auto;margin:8px 18px 4px;border:1px solid var(--line);border-radius:8px}}table{{border-collapse:collapse;width:100%;min-width:640px}}
th{{text-align:left;font:600 11px "IBM Plex Sans",sans-serif;letter-spacing:.05em;text-transform:uppercase;color:var(--muted);padding:7px 9px;border-bottom:1px solid var(--line)}}
td{{padding:7px 9px;border-bottom:1px solid var(--line);vertical-align:top;font-size:13.5px}}tr:last-child td{{border-bottom:0}}.id{{font:500 12px "IBM Plex Mono",monospace;color:var(--accent);white-space:nowrap}}
.chip{{--c:#777;font:500 10px/1 "IBM Plex Mono",monospace;letter-spacing:.04em;padding:4px 6px;border-radius:999px;color:#fff;background:var(--c);white-space:nowrap}}
.rules{{background:var(--paper);border:1px solid var(--line);border-radius:10px;padding:14px 18px;margin:0 0 20px}}.rules h2{{border:0;font-size:18px;margin:0 0 6px}}.rules p{{max-width:85ch;margin:6px 0}}
@media print{{nav{{display:none}}.div{{break-inside:avoid}}}}
</style>
<header><h1>Cloud PBX 10-Day Plan</h1><p class="sub">Six sections, five divisions each, all running at the same time from 15 Sep. Every division has its rows from the audit, the extra items to build or prove, its hand-offs, and an honest after-day-10 list. Done means the row's test script passes on production.</p></header>
<nav>{nav}</nav>
<main>
<div class="days"><h2>The ten days, for every division</h2><ul>{days_h}</ul></div>
{"".join(secs)}
<div class="rules"><h2>Can they all work at the same time?</h2><p>Yes, with three rules. <b>One integrator per shared service:</b> the router is division 2.1, the call manager bundle is 1.4 and 3.3 in agreed order, campaign-api is 3.1; everyone else hands a change to the integrator as a patch script with anchors and a test. <b>Badge and row in the same change:</b> every shipped change updates its audit row and its screen badge. <b>No test, not done:</b> tests needing a phone, a fax line or an account are booked on day 1, not discovered on day 9.</p>
<h2>What will not fit in ten days</h2><p>Flow builder, SCIM, native desktop apps, executive assistant, screen capture, coaching teams, the full omnichannel queue model, carrier failover, the API-driven router, the marketplace listing, and anything waiting on vendor accounts (zero-touch provisioning, a fax line, the texting registry's own timing). Each is inside its division as after-day-10 with the reason, so nobody plans their ten days around it.</p></div>
</main>"""
(HERE / "cloud-pbx-10-day-plan.html").write_text(page, encoding="utf-8")

# ---- one document per section, for handing to that team ----
style = page[page.index("<style>"):page.index("</style>") + len("</style>")]
fonts = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&family=Source+Serif+4:opsz,wght@8..60,600&display=swap">'
for idx, (snum, stitle, sdesc, divs) in enumerate(PLAN):
    sec_html = secs[idx]
    smd = [f"# Section {snum}. {stitle} — 10-day plan (14 Sep 2026)", "", sdesc, "",
           "Five divisions, all running at the same time. Done for every row = its test script on the Cloud PBX Test Scripts page passes on production.", "",
           "## The ten days", ""] + [f"- **{d}** — {t}" for d, t in DAYS] + [""]
    for dnum, dtitle, goal, ids, extras, after, handoffs in divs:
        rows = [ROWS[i] for i in ids if i in ROWS]
        smd += [f"## Division {dnum} — {dtitle}", f"Goal: {goal}", ""]
        if rows: smd += ["Audit rows:"] + [f"- {r['id']} {r['feature']} [{r['status']}] — {r['task']}" for r in rows] + [""]
        if extras: smd += ["Also build / prove:"] + [f"- {e}" for e in extras] + [""]
        if after: smd += ["After day 10:"] + [f"- {k}: {v}" for k, v in after.items()] + [""]
        if handoffs: smd += ["Hand-offs:"] + [f"- {h}" for h in handoffs] + [""]
    smd += ["## Working alongside the other sections", "",
            "One integrator per shared service: router = division 2.1, call-manager bundle = 1.4 and 3.3 in agreed order, campaign-api = 3.1. Hand changes to the integrator as a patch script with anchors and a test. Every change updates its audit row and screen badge in the same commit. Nothing is done without its test script passing on production; tests that need a phone, a fax line or an account are booked on day 1.", ""]
    (HERE / f"10-DAY-PLAN-SECTION-{snum}.md").write_text("\n".join(smd), encoding="utf-8")
    spage = f"""<title>Section {snum}: {html.escape(stitle)}</title>
{fonts}
{style}
<header><h1>Section {snum}. {html.escape(stitle)}</h1><p class="sub">{html.escape(sdesc)} Five divisions, all running at the same time. Done for every row means its test script passes on production. Part of the Cloud PBX 10-Day Plan.</p></header>
<main>
<div class="days"><h2>The ten days, for every division</h2><ul>{days_h}</ul></div>
{sec_html}
<div class="rules"><h2>Working alongside the other sections</h2><p>One integrator per shared service: the router is division 2.1, the call-manager bundle is 1.4 and 3.3 in agreed order, campaign-api is 3.1. Hand changes to the integrator as a patch script with anchors and a test. Every change updates its audit row and its screen badge in the same commit. Nothing is done without its test script passing on production; tests that need a phone, a fax line or an account are booked on day 1.</p></div>
</main>"""
    (HERE / f"cloud-pbx-plan-section-{snum}.html").write_text(spage, encoding="utf-8")
print("people", people, "sections", len(PLAN), "+ per-section files")
