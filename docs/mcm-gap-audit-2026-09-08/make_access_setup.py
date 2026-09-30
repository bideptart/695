#!/usr/bin/env python3
"""Least-privilege access setup: the model, then copy-pasteable commands per section."""
import html as H, pathlib
from docx import Document
from docx.shared import Pt, RGBColor, Inches
from docx.enum.table import WD_TABLE_ALIGNMENT
HERE = pathlib.Path(__file__).parent
ACCENT = RGBColor(0x0E,0x6F,0x6A); MUTED = RGBColor(0x5C,0x64,0x70); WARN = RGBColor(0x8A,0x5A,0x00); DANGER = RGBColor(0xC6,0x28,0x28)

PRINCIPLES = [
 ("The real boundary is who owns the folder, not who has sudo",
  "A service is reloaded by running the code in its own directory as root. So anyone who can write to /var/www/prod/<service> and reload it has root on that box, whatever the sudo rules say. Give each section write access to its own services' directories and to no others. Sudo rules on top of that are useful; sudo rules on their own are decoration."),
 ("One Linux group per section",
  "Six groups. A person belongs to exactly one. Directory ownership, sudo rules and who may log in are all expressed against the group, so adding or removing a person is one command and never a review of six files."),
 ("Named keys, never a shared password",
  "One SSH key per person, with their name on it. Password logins off. Without this you cannot answer 'who changed this', which is the question you will ask on day 8."),
 ("Nobody gets production",
  "Not read-write, not read-only shell. Production access is three named integrators. Everyone else who needs to see a production symptom gets a log-reader account that can run two commands and nothing else."),
 ("Separate database users, scoped to the databases they own",
  "One database user per section, granted on the main database and on that section's own tenant databases. No section holds the credentials of another section's data, and nobody holds production's."),
 ("Staging secrets are not production secrets",
  "Generate fresh signing and encryption keys for staging. Production currently shares one signing secret with two other portals; that secret must not be handed to thirty people. Rotate production's after the ten days, as its own task."),
]

BLOCKS = [
 ("A. On both staging and the lab, once", [
  ("Create the six groups", "for n in 1 2 3 4 5 6; do groupadd -f team$n; done\ngroupadd -f deployers"),
  ("Add a person, with their own key", "useradd -m -s /bin/bash -G team2 asha\ninstall -d -m 700 -o asha -g asha /home/asha/.ssh\nprintf '%s\\n' 'ssh-ed25519 AAAA... asha@laptop' > /home/asha/.ssh/authorized_keys\nchown asha:asha /home/asha/.ssh/authorized_keys; chmod 600 /home/asha/.ssh/authorized_keys"),
  ("Only these people may log in, and only with a key", "# /etc/ssh/sshd_config.d/10-teams.conf\nPasswordAuthentication no\nPermitRootLogin prohibit-password\nAllowGroups root deployers team1 team2 team3 team4 team5 team6\n# then: sshd -t && systemctl reload ssh"),
  ("Record what everyone does", "# /etc/sudoers.d/00-logging\nDefaults log_input, log_output\nDefaults iolog_dir=/var/log/sudo-io/%{user}\n# visudo -cf /etc/sudoers.d/00-logging before saving"),
 ]),
 ("B. Per-section service ownership (the part that actually contains people)", [
  ("Give each section its own services, on staging", "# section 4 owns the messaging services\nfor s in sms-api chat-api video-api media-api; do\n  chgrp -R team4 /var/www/prod/$s\n  chmod -R g+rwX /var/www/prod/$s\n  chmod g+s /var/www/prod/$s          # new files keep the group\ndone\n# everything else stays root-only\nchmod o-rwx /var/www/prod/*"),
  ("Keep the environment files out of reach", "chown root:root /var/www/prod/*/.env\nchmod 600 /var/www/prod/*/.env\n# a service reads its own .env as root at start; a developer never needs to open it"),
  ("Let them reload only their own services", "# /etc/sudoers.d/20-team4\nCmnd_Alias T4_RELOAD = /usr/bin/pm2 reload sms-api, /usr/bin/pm2 reload chat-api, \\\n                       /usr/bin/pm2 reload video-api, /usr/bin/pm2 reload media-api, \\\n                       /usr/bin/pm2 logs sms-api --nostream *, /usr/bin/pm2 logs chat-api --nostream *\n%team4 ALL=(root) NOPASSWD: T4_RELOAD\n# visudo -cf /etc/sudoers.d/20-team4"),
  ("Sections 2 and 3 on the lab, where they restart switch services", "# /etc/sudoers.d/20-team2  (router and the switch)\nCmnd_Alias T2_SWITCH = /usr/bin/systemctl restart fs-xml-api, /usr/bin/systemctl status fs-xml-api, \\\n                       /usr/bin/systemctl restart esl-manager, /usr/bin/systemctl status esl-manager, \\\n                       /usr/bin/docker exec mcm-freeswitch fs_cli -x *\n%team2 ALL=(root) NOPASSWD: T2_SWITCH\n\n# /etc/sudoers.d/20-team3  (queue engine only)\nCmnd_Alias T3_QUEUE = /usr/bin/systemctl restart queue-agent-service, /usr/bin/systemctl status queue-agent-service, \\\n                      /usr/bin/pm2 reload campaign-api\n%team3 ALL=(root) NOPASSWD: T3_QUEUE"),
 ]),
 ("C. Databases", [
  ("One MySQL user per section, scoped to its own data", "-- section 1: main database plus its own tenant\nCREATE USER 'team1'@'%' IDENTIFIED BY '<long random>';\nGRANT SELECT, INSERT, UPDATE, DELETE ON mycountrymobile_db.* TO 'team1'@'%';\nGRANT ALL PRIVILEGES ON `mcm_team1_%`.* TO 'team1'@'%';\nFLUSH PRIVILEGES;\n-- no GRANT OPTION, no CREATE USER, no access to other tenants"),
  ("One MongoDB user per section", "use admin\ndb.createUser({user:'team3', pwd:'<long random>', roles:[\n  {role:'readWrite', db:'mcm_team3'},\n  {role:'read', db:'mycountrymobile_db'}\n]})\n// queues and agents live in Mongo, which is why section 3 needs this one"),
  ("Prove the fence works", "mysql -uteam1 -p -e \"SELECT COUNT(*) FROM mcm_team2_data.users;\"   # must fail\nmysql -uteam1 -p -e \"SELECT COUNT(*) FROM mcm_team1_data.users;\"   # must succeed\n# a grant nobody has tested is a grant you do not have"),
 ]),
 ("D. Reading production without touching it", [
  ("A log-reader account, two commands, nothing else", "useradd -m -s /bin/bash -G logreaders shreya   # on production only\n\n# /etc/sudoers.d/30-logreaders\nCmnd_Alias LOGS = /usr/bin/journalctl -u fs-xml-api *, /usr/bin/journalctl -u esl-manager *, \\\n                  /usr/bin/journalctl -u queue-agent-service *, /usr/bin/pm2 logs * --nostream *\n%logreaders ALL=(root) NOPASSWD: LOGS\n# no editors, no shell as root, no write anywhere"),
  ("Say no to the rest in the sshd config", "# production /etc/ssh/sshd_config.d/10-teams.conf\nAllowGroups root integrators logreaders\n# the six team groups are simply absent from production"),
 ]),
 ("E. Code and secrets", [
  ("Branch rules instead of trust", "# Bitbucket and GitHub, per repository:\n#  - write access only for the sections that own it (see the table)\n#  - the default branch is protected: no direct pushes\n#  - a merge needs one approval from another section member\n#  - CODEOWNERS so the router, call manager and campaign service changes\n#    require the named integrator's approval"),
  ("Secrets never travel in the repository", "# each section gets, in a password manager, only:\n#  - their staging database user and password\n#  - their own sandbox third-party keys\n# nobody receives: production .env, the production database password,\n# the carrier credentials, the payment keys, the signing secret"),
 ]),
]

TABLE = [
 ("1", "Company, people, roles, locations", "team1", "default-api, tenant-api, mycountrymobile-web",
  "staging: /var/www/prod/{default-api,tenant-api}", "mysql team1: main + mcm_team1_*", "Staging only"),
 ("2", "Phone system", "team2", "esl-manager, default-api, tenant-api, mycountrymobile-web",
  "lab: /opt/fs-xml-api-1.2.5, /etc/freeswitch, /etc/kamailio, /opt/esl-manager", "lab mysql + mongo; staging mcm_team2_*", "Lab root-equivalent, staging deploy"),
 ("3", "Contact centre, campaigns", "team3", "campaign-api, esl-manager, mycountrymobile-web",
  "lab: /opt/queue-agent-service, /var/www/prod/campaign-api", "lab mongo rw; staging mcm_team3_*", "Lab queue services, staging deploy"),
 ("4", "Messaging: SMS, fax, chat, video", "team4", "sms-api, chat-api, video-api, media-api, mycountrymobile-web",
  "staging: those four service folders", "mysql team4: main + mcm_team4_*", "Staging only"),
 ("5", "CRM, integrations, API", "team5", "crm-integration-api, contact-api, default-api, mycountrymobile-web",
  "staging: those service folders", "mysql team5: main + mcm_team5_*", "Staging only"),
 ("6", "AI and chatbot", "team6", "their own repositories", "none on ours", "read-only on staging", "Staging read-only"),
]

WARNINGS = [
 ("Two sections share the lab box", "Sections 2 and 3 both work on 695. Give each its own service directories and its own sudo rules, as above, so neither can restart the other's service by accident. Both must check the live call count before any restart."),
 ("default-api is touched by three sections", "Sections 1, 2 and 5 all have rows in it. Do not give three groups write access to one folder. Pick one owner (section 1), and the other two send changes as pull requests that section 1 merges and deploys."),
 ("Reloading is code execution", "Any rule that lets someone reload a service they can also write to is, by design, letting them run code as root on that box. That is acceptable for their own services on staging and the lab. It is exactly why none of it exists on production."),
 ("Test the fences on day 0", "Log in as one member of each section and try to do the thing they should not: write another section's folder, read another tenant's data, restart a service they do not own, ssh to production. Four commands, five minutes, and it is the only proof the setup works."),
]

def build_html():
    prin = "".join(f"<dt>{H.escape(t)}</dt><dd>{H.escape(d)}</dd>" for t,d in PRINCIPLES)
    blocks = ""
    for title, items in BLOCKS:
        inner = "".join(f'<h4>{H.escape(n)}</h4><pre><code>{H.escape(c)}</code></pre>' for n,c in items)
        blocks += f'<section class="blk"><h3>{H.escape(title)}</h3>{inner}</section>'
    rows = "".join("<tr>" + "".join(f"<td>{H.escape(c)}</td>" for c in r) + "</tr>" for r in TABLE)
    warns = "".join(f'<div class="warn"><b>{H.escape(t)}.</b> {H.escape(d)}</div>' for t,d in WARNINGS)
    return f"""<title>Least-Privilege Access Setup</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&family=Source+Serif+4:opsz,wght@8..60,600&display=swap">
<style>
:root{{--bg:#F6F5F1;--paper:#fff;--ink:#1D2129;--muted:#5C6470;--line:#DDD9D0;--accent:#0E6F6A;--code:#EEF0EA;--warn:#8A5A00}}
@media (prefers-color-scheme:dark){{:root:not([data-theme="light"]){{--bg:#15171B;--paper:#1D2026;--ink:#E7E4DC;--muted:#A3A8B1;--line:#33373F;--accent:#3FB8B0;--code:#22262D;--warn:#E0B060}}}}
:root[data-theme="dark"]{{--bg:#15171B;--paper:#1D2026;--ink:#E7E4DC;--muted:#A3A8B1;--line:#33373F;--accent:#3FB8B0;--code:#22262D;--warn:#E0B060}}
*{{box-sizing:border-box}}body{{margin:0;background:var(--bg);color:var(--ink);font:14.5px/1.5 "IBM Plex Sans",system-ui,sans-serif}}
header.top{{padding:28px 40px 8px;max-width:1060px}}h1{{font:600 30px/1.15 "Source Serif 4",Georgia,serif;margin:0 0 6px}}
.lede{{color:var(--muted);max-width:82ch;margin:0 0 10px}}
main{{padding:0 40px 80px;max-width:1060px}}
h2{{font:600 22px/1.2 "Source Serif 4",Georgia,serif;margin:30px 0 4px;padding-bottom:6px;border-bottom:2px solid var(--accent)}}
h3{{font-size:16px;margin:20px 0 4px}}h4{{margin:14px 0 5px;font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--accent)}}
dl{{margin:10px 0}}dt{{font-weight:600;margin-top:12px}}dd{{margin:2px 0 0;max-width:88ch}}
.blk{{background:var(--paper);border:1px solid var(--line);border-radius:10px;padding:6px 20px 16px;margin:0 0 14px}}
pre{{background:var(--code);border-radius:8px;padding:12px 14px;overflow-x:auto;margin:0}}
code{{font:12.5px/1.55 "IBM Plex Mono",monospace}}
.tw{{overflow-x:auto;background:var(--paper);border:1px solid var(--line);border-radius:10px;margin:12px 0}}
table{{border-collapse:collapse;width:100%;min-width:860px}}
th{{text-align:left;font:600 11px "IBM Plex Sans",sans-serif;letter-spacing:.05em;text-transform:uppercase;color:var(--muted);padding:9px 11px;border-bottom:1px solid var(--line)}}
td{{padding:9px 11px;border-bottom:1px solid var(--line);vertical-align:top;font-size:13px}}tr:last-child td{{border-bottom:0}}
.warn{{background:var(--paper);border:1px solid var(--line);border-left:4px solid var(--warn);border-radius:0 10px 10px 0;padding:11px 15px;margin:10px 0;max-width:92ch}}
@media print{{pre{{white-space:pre-wrap}}.tw{{overflow:visible}}table{{min-width:0}}}}
</style>
<header class="top"><h1>Least-Privilege Access Setup</h1><p class="lede">How to give each section exactly what it needs and nothing more, with the commands to do it. Written for whoever administers the servers. The commands are templates: replace the names and generate real passwords.</p></header>
<main>
<h2>The model, in six sentences</h2>
<dl>{prin}</dl>
<h2>Who gets what</h2>
<div class="tw"><table><thead><tr><th>Section</th><th>Area</th><th>Group</th><th>Repositories</th><th>Folders they own</th><th>Database user</th><th>Servers</th></tr></thead><tbody>{rows}</tbody></table></div>
<h2>The commands</h2>
{blocks}
<h2>Five things that catch people out</h2>
{warns}
</main>"""

def build_docx():
    doc = Document()
    st = doc.styles["Normal"]; st.font.name="Calibri"; st.font.size=Pt(10.5); st.paragraph_format.space_after=Pt(5)
    for name,size,color in (("Heading 1",20,ACCENT),("Heading 2",15,ACCENT),("Heading 3",12,None),("Heading 4",10,MUTED)):
        s=doc.styles[name]; s.font.name="Calibri"; s.font.size=Pt(size); s.font.bold=True
        if color: s.font.color.rgb=color
    doc.add_heading("Least-Privilege Access Setup", level=1)
    p=doc.add_paragraph(); r=p.add_run("How to give each section exactly what it needs and nothing more, with the commands to do it. Written for whoever administers the servers. The commands are templates: replace the names and generate real passwords."); r.font.color.rgb=MUTED
    doc.add_heading("The model, in six sentences", level=2)
    for t,d in PRINCIPLES:
        pp=doc.add_paragraph(); pp.add_run(t+". ").bold=True; pp.add_run(d)
    doc.add_heading("Who gets what", level=2)
    t=doc.add_table(rows=1, cols=7); t.style="Light Grid Accent 1"; t.alignment=WD_TABLE_ALIGNMENT.LEFT
    for c,h in enumerate(["Section","Area","Group","Repositories","Folders they own","Database user","Servers"]):
        cell=t.rows[0].cells[c]; cell.text=""; r=cell.paragraphs[0].add_run(h); r.bold=True; r.font.size=Pt(8)
    for row in TABLE:
        cells=t.add_row().cells
        for c,v in enumerate(row):
            cells[c].text=""; r=cells[c].paragraphs[0].add_run(v); r.font.size=Pt(8)
    for w,col in zip([Inches(0.5),Inches(1.2),Inches(0.6),Inches(1.6),Inches(1.5),Inches(1.2),Inches(0.9)], t.columns):
        for cell in col.cells: cell.width=w
    doc.add_heading("The commands", level=2)
    for title, items in BLOCKS:
        doc.add_heading(title, level=3)
        for n,c in items:
            doc.add_heading(n, level=4)
            pp=doc.add_paragraph(); r=pp.add_run(c); r.font.name="Consolas"; r.font.size=Pt(8.5)
    doc.add_heading("Five things that catch people out", level=2)
    for tt,d in WARNINGS:
        pp=doc.add_paragraph(); r=pp.add_run(tt+". "); r.bold=True; r.font.color.rgb=WARN; pp.add_run(d)
    out=HERE/"Cloud-PBX-Access-Setup.docx"; doc.save(out); return out

(HERE/"cloud-pbx-access-setup.html").write_text(build_html(), encoding="utf-8")
d=build_docx(); print("html", (HERE/"cloud-pbx-access-setup.html").stat().st_size, "docx", d.stat().st_size)
