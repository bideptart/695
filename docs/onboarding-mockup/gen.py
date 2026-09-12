import json, textwrap
HEAD = '''<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=IBM+Plex+Mono:wght@400;500;600&display=swap">
  <style>
    body { margin: 0; background: #eef1f8; color: #0d1526; font-family: 'Plus Jakarta Sans', 'Segoe UI', system-ui, sans-serif; font-size: 13px; -webkit-font-smoothing: antialiased; }
    a { color: #1d4ed8; } a:hover { color: #2563eb; }
    * { box-sizing: border-box; }
  </style>
</helmet>
'''
TAIL = '''</x-dc>
</body>
</html>
'''
# --- tokens lifted from src/components/mcm/mcm-page.css ---
INK, INK2, INK3, INK4 = "#0d1526", "#3d4a63", "#6b7891", "#93a0b8"
LINE, LINE2, SURF, SURF2 = "#dfe5f0", "#eaeef6", "#ffffff", "#f6f8fc"
ACC, ACCI, ACCW, ACCE = "#2563eb", "#1d4ed8", "#e8efff", "#c3d6ff"
LIVE, LIVEW, WARN, WARNW, CRIT, CRITW = "#0d9488", "#dcf5f1", "#c2670a", "#fdf0dc", "#d32f2f", "#fde9e9"
SHADOW_SM = "0 1px 2px rgba(13,21,38,0.06), 0 1px 1px rgba(13,21,38,0.04)"
MONO = "'IBM Plex Mono', ui-monospace, Menlo, monospace"

def svg(kind, color=INK3, size=16):
    paths = {
        "check": '<path d="M4 8.5l2.5 2.5L12 5.5"/>',
        "circle": '<circle cx="8" cy="8" r="6"/>',
        "arrow": '<path d="M3 8h10M9 4l4 4-4 4"/>',
        "phone": '<path d="M3.5 2.5h2.6l1.2 3-1.6 1.1a8 8 0 0 0 3.7 3.7l1.1-1.6 3 1.2v2.6a1 1 0 0 1-1.1 1A11 11 0 0 1 2.5 3.6a1 1 0 0 1 1-1.1z"/>',
        "pin": '<path d="M8 14s4.5-4.2 4.5-7.5a4.5 4.5 0 0 0-9 0C3.5 9.8 8 14 8 14z"/><circle cx="8" cy="6.5" r="1.6"/>',
        "users": '<circle cx="6" cy="5.5" r="2.5"/><path d="M1.5 13.5a4.5 4.5 0 0 1 9 0M10.5 3.5a2.5 2.5 0 0 1 0 5M12 9.5a4.5 4.5 0 0 1 2.5 4"/>',
        "building": '<rect x="2.5" y="2.5" width="11" height="11" rx="1"/><path d="M6 6h1.5M8.5 6H10M6 9h1.5M8.5 9H10M7 13.5v-2.5h2v2.5"/>',
        "hash": '<path d="M5.5 2.5l-1 11M11.5 2.5l-1 11M2.5 6h11M2.5 10h11"/>',
        "clock": '<circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/>',
        "headset": '<path d="M3 9V8a5 5 0 0 1 10 0v1"/><rect x="2" y="9" width="3" height="4" rx="1"/><rect x="11" y="9" width="3" height="4" rx="1"/><path d="M12.5 13v1.5H9"/>',
        "rocket": '<path d="M9.5 2.5c2.5 0 4 1.5 4 4L8 12l-2-2 3.5-7.5zM6 10l-3 1 1-3M4.5 13.5l1.5-1.5"/>',
        "warn": '<path d="M8 2.5l6 11H2z"/><path d="M8 6.5v3M8 11.5v.5"/>',
        "search": '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5l3 3"/>',
        "plus": '<path d="M8 3v10M3 8h10"/>',
        "mail": '<rect x="2" y="3.5" width="12" height="9" rx="1.5"/><path d="M2.5 4.5L8 9l5.5-4.5"/>',
    }
    return f'<svg width="{size}" height="{size}" viewBox="0 0 16 16" fill="none" stroke="{color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="flex: 0 0 auto;">{paths[kind]}</svg>'

def btn(label, kind="primary", icon=None, extra=""):
    bg = {"primary": ACC, "ghost": SURF2, "live": LIVE}[kind]
    col = "#fff" if kind != "ghost" else INK2
    border = LINE if kind == "ghost" else "transparent"
    sh = f"box-shadow: {SHADOW_SM};" if kind == "primary" else ""
    ic = svg(icon, col) if icon else ""
    return f'<div style="display: inline-flex; align-items: center; justify-content: center; gap: 7px; height: 40px; padding: 0 18px; border-radius: 11px; font-size: 13.5px; font-weight: 700; letter-spacing: -0.01em; border: 1px solid {border}; background: {bg}; color: {col}; white-space: nowrap; {sh} {extra}">{ic}<span>{label}</span></div>'

def tag(label, tone="plain"):
    styles = {
        "plain": f"background: {LINE2}; color: {INK3}; border: 1px solid transparent;",
        "on": f"background: {LIVEW}; color: {LIVE}; border: 1px solid transparent;",
        "warn": f"background: {WARNW}; color: {WARN}; border: 1px solid transparent;",
        "acc": f"background: {ACCW}; color: {ACCI}; border: 1px solid {ACCE};",
        "crit": f"background: {CRITW}; color: {CRIT}; border: 1px solid transparent;",
    }[tone]
    return f'<span style="display: inline-flex; align-items: center; gap: 3px; padding: 1px 6px; border-radius: 5px; font-size: 10px; font-weight: 700; letter-spacing: 0.01em; {styles}">{label}</span>'

def badge(label, cls="on"):
    bg, col = {"on": (LIVEW, LIVE), "warn": (WARNW, WARN), "app": (ACCW, ACCI), "off": (LINE2, INK3)}[cls]
    return f'<span style="font-size: 9.5px; font-weight: 700; letter-spacing: 0.07em; text-transform: uppercase; padding: 2px 6px; border-radius: 8px; background: {bg}; color: {col}; white-space: nowrap;">{label}</span>'

def field(label, value, hint=None, width="100%", mono=False):
    fam = f"font-family: {MONO};" if mono else ""
    h = f'<p style="margin: 0; font-size: 12px; line-height: 1.55; color: {INK3};">{hint}</p>' if hint else ""
    return f'''<div style="display: flex; flex-direction: column; gap: 6px; width: {width}; min-width: 0;">
  <div style="display: flex; align-items: center; gap: 8px;"><span style="color: {INK2}; font-size: 12px; font-weight: 700; letter-spacing: 0.01em;">{label}</span></div>
  <div style="width: 100%; min-height: 34px; padding: 6px 10px; border: 1px solid {LINE}; border-radius: 8px; background: {SURF}; font-size: 13px; color: {INK}; display: flex; align-items: center; {fam}">{value}</div>
  {h}
</div>'''

def select(label, value, hint=None, width="100%"):
    h = f'<p style="margin: 0; font-size: 12px; line-height: 1.55; color: {INK3};">{hint}</p>' if hint else ""
    return f'''<div style="display: flex; flex-direction: column; gap: 6px; width: {width}; min-width: 0;">
  <div style="display: flex; align-items: center; gap: 8px;"><span style="color: {INK2}; font-size: 12px; font-weight: 700; letter-spacing: 0.01em;">{label}</span></div>
  <div style="width: 100%; min-height: 34px; padding: 6px 10px; border: 1px solid {LINE}; border-radius: 8px; background: {SURF}; font-size: 13px; color: {INK}; display: flex; align-items: center; justify-content: space-between;"><span>{value}</span><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="{INK3}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l4 4 4-4"/></svg></div>
  {h}
</div>'''

def setcard(title, desc, body, badge_html="", icon=None, note=None):
    ic = f'<span style="display: inline-flex; width: 30px; height: 30px; align-items: center; justify-content: center; border-radius: 8px; background: {ACCW}; flex: 0 0 auto;">{svg(icon, ACCI)}</span>' if icon else ""
    n = f'<p style="margin: 0; padding: 10px 16px; border-top: 1px solid {LINE}; font-size: 12px; line-height: 1.5; color: {INK3};">{note}</p>' if note else ""
    return f'''<section style="flex: 0 0 auto; background: {SURF}; border: 1px solid {LINE}; border-radius: 12px; margin-bottom: 12px;">
  <header style="display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 13px 16px 11px; border-bottom: 1px solid {LINE};">
    <div style="display: flex; align-items: center; gap: 10px; min-width: 0;">{ic}<div style="min-width: 0;">
      <div style="display: flex; align-items: center; gap: 8px;"><h3 style="margin: 0; font-size: 13.5px; font-weight: 650; letter-spacing: -0.01em; color: {INK};">{title}</h3>{badge_html}</div>
      <p style="margin: 3px 0 0; font-size: 12px; line-height: 1.5; color: {INK3}; max-width: 62ch;">{desc}</p>
    </div></div>
  </header>
  <div style="padding: 4px 16px;">{body}</div>
  {n}
</section>'''

def setrow(label, desc, control, last=False):
    bb = "" if last else f"border-bottom: 1px solid {LINE2};"
    return f'''<div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; padding: 12px 0; {bb}">
  <div style="min-width: 0; flex: 1 1 auto;">
    <span style="display: inline-flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 550; color: {INK};">{label}</span>
    <p style="margin: 4px 0 0; font-size: 12px; line-height: 1.55; color: {INK3}; max-width: 66ch;">{desc}</p>
  </div>
  <div style="flex: 0 0 auto; min-width: 0; max-width: 280px; width: 280px; padding-top: 1px;">{control}</div>
</div>'''

def toggle(on=True):
    bg = ACC if on else LINE
    x = 18 if on else 2
    return f'<span style="display: inline-flex; width: 36px; height: 20px; border-radius: 10px; background: {bg}; position: relative;"><span style="position: absolute; top: 2px; left: {x}px; width: 16px; height: 16px; border-radius: 8px; background: #fff; box-shadow: {SHADOW_SM};"></span></span>'

STEPS = [
    ("company", "Company", "Company details and defaults", "building"),
    ("locations", "Locations", "Where your people sit", "pin"),
    ("people", "People", "Invite your team", "users"),
    ("deskphones", "Desk phones", "Plug in phones on desks (optional)", "phone"),
    ("numbers", "Numbers", "Your main line and direct numbers", "hash"),
    ("callhandling", "Call handling", "What happens when someone calls", "clock"),
    ("contactcentre", "Contact centre", "Queues and supervisors (optional)", "headset"),
    ("golive", "Go live", "Make a test call", "rocket"),
]

def shell(step_key, title, subtitle, body, next_label="Save and continue", back=True, right_note=None):
    """The wizard frame: MCM header, step rail on the left, content, footer actions."""
    rail = ""
    idx = [s[0] for s in STEPS].index(step_key) if step_key else -1
    for i, (key, name, _, icon) in enumerate(STEPS):
        done = i < idx
        current = i == idx
        col = LIVE if done else (ACCI if current else INK3)
        mark = svg("check", LIVE) if done else svg(icon, col)
        bg = ACCW if current else "transparent"
        weight = 700 if current else 550
        rail += f'<div style="display: flex; align-items: center; gap: 10px; padding: 9px 12px; border-radius: 10px; background: {bg}; color: {col}; font-weight: {weight}; font-size: 13px;"><span style="display: inline-flex; width: 22px; height: 22px; align-items: center; justify-content: center; border-radius: 11px; border: 1px solid {LIVE if done else (ACCE if current else LINE)}; background: {LIVEW if done else SURF};">{mark}</span><span>{name}</span></div>'
    backb = btn("Back", "ghost") if back else ""
    rn = f'<div style="margin-top: 14px; padding: 12px 14px; border: 1px dashed {ACCE}; border-radius: 12px; background: {ACCW}; font-size: 12px; line-height: 1.55; color: {ACCI};">{right_note}</div>' if right_note else ""
    return f'''<div style="width: 1440px; min-height: 980px; background: #eef1f8; display: flex; flex-direction: column;">
  <div style="display: flex; align-items: center; justify-content: space-between; height: 60px; padding: 0 32px; background: {SURF}; border-bottom: 1px solid {LINE};">
    <div style="display: flex; align-items: center; gap: 10px;"><span style="display: inline-flex; gap: 2px; align-items: flex-end;"><span style="width: 4px; height: 8px; background: {ACC}; border-radius: 1px;"></span><span style="width: 4px; height: 12px; background: {ACC}; border-radius: 1px;"></span><span style="width: 4px; height: 16px; background: {ACC}; border-radius: 1px;"></span></span><span style="font-weight: 800; letter-spacing: -0.03em; font-size: 18px;">MCM</span><span style="color: {INK4}; font-size: 12px; margin-left: 6px;">Company setup</span></div>
    <div style="display: flex; align-items: center; gap: 14px; font-size: 12.5px; color: {INK2};"><span>Signed in as <strong>Saurabh Powar</strong> · TestersCompany</span>{btn("Finish later", "ghost")}</div>
  </div>
  <div style="display: flex; gap: 28px; padding: 28px 32px 32px; flex: 1 1 auto;">
    <aside style="width: 232px; flex: 0 0 auto; display: flex; flex-direction: column; gap: 4px;">
      <div style="font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: {INK4}; padding: 0 12px 8px;">Eight steps</div>
      {rail}
      {rn}
    </aside>
    <main style="flex: 1 1 auto; min-width: 0; max-width: 1040px;">
      <div style="display: flex; align-items: flex-end; gap: 14px; margin-bottom: 20px; flex-wrap: wrap;"><div style="flex: 1 1 320px;"><h1 style="margin: 0; font-size: 23px; font-weight: 800; letter-spacing: -0.035em;">{title}</h1><p style="margin: 3px 0 0; font-size: 13px; color: {INK3}; max-width: 64ch;">{subtitle}</p></div></div>
      {body}
      <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 8px; padding-top: 16px; border-top: 1px solid {LINE};">{backb}<div style="display: flex; gap: 10px; margin-left: auto;">{btn("Skip for now", "ghost")}{btn(next_label, "primary", "arrow")}</div></div>
    </main>
  </div>
</div>'''

files = {}

# ---------------- Main: the checklist hub ----------------
hub_rows = ""
status = {"company": ("done", "Saved 2 minutes ago"), "locations": ("done", "1 location: Sioux Falls office"), "people": ("current", "1 of 10 licences used"), "deskphones": ("optional", "3 phones auto-provision the moment they are plugged in"), "numbers": ("todo", "No main number yet"), "callhandling": ("todo", "Waiting on a main number"), "contactcentre": ("optional", "On your plan. Set up when you are ready."), "golive": ("todo", "Unlocks after call handling")}
for key, name, sub, icon in STEPS:
    st, line = status[key]
    if st == "done":
        mark, lab, tone, action = svg("check", LIVE), "Done", "on", btn("Review", "ghost")
    elif st == "current":
        mark, lab, tone, action = svg(icon, ACCI), "In progress", "acc", btn("Continue", "primary", "arrow")
    elif st == "optional":
        mark, lab, tone, action = svg(icon, INK3), "Optional", "plain", btn("Set up", "ghost")
    else:
        mark, lab, tone, action = svg(icon, INK4), "Not started", "plain", btn("Start", "ghost")
    hub_rows += f'''<div style="display: flex; align-items: center; gap: 16px; padding: 16px 18px; border-bottom: 1px solid {LINE2};">
  <span style="display: inline-flex; width: 36px; height: 36px; align-items: center; justify-content: center; border-radius: 18px; border: 1px solid {LIVE if st=="done" else LINE}; background: {LIVEW if st=="done" else SURF2};">{mark}</span>
  <div style="flex: 1 1 auto; min-width: 0;"><div style="display: flex; align-items: center; gap: 8px;"><span style="font-size: 14px; font-weight: 700; letter-spacing: -0.01em;">{name}</span>{tag(lab, tone)}</div><div style="margin-top: 3px; font-size: 12px; color: {INK3};">{sub} · {line}</div></div>
  {action}
</div>'''
hub = f'''<div style="width: 1440px; min-height: 900px; background: #eef1f8; display: flex; flex-direction: column;">
  <div style="display: flex; align-items: center; justify-content: space-between; height: 60px; padding: 0 32px; background: {SURF}; border-bottom: 1px solid {LINE};">
    <div style="display: flex; align-items: center; gap: 10px;"><span style="display: inline-flex; gap: 2px; align-items: flex-end;"><span style="width: 4px; height: 8px; background: {ACC}; border-radius: 1px;"></span><span style="width: 4px; height: 12px; background: {ACC}; border-radius: 1px;"></span><span style="width: 4px; height: 16px; background: {ACC}; border-radius: 1px;"></span></span><span style="font-weight: 800; letter-spacing: -0.03em; font-size: 18px;">MCM</span><span style="color: {INK4}; font-size: 12px; margin-left: 6px;">Company setup</span></div>
    <div style="display: flex; align-items: center; gap: 14px; font-size: 12.5px; color: {INK2};"><span>Signed in as <strong>Saurabh Powar</strong> · TestersCompany</span>{btn("Go to the app", "ghost")}</div>
  </div>
  <div style="display: flex; gap: 28px; padding: 36px 32px; flex: 1 1 auto; justify-content: center;">
    <main style="width: 860px; flex: 0 0 auto;">
      <div style="display: flex; align-items: flex-end; gap: 14px; margin-bottom: 20px;"><div style="flex: 1 1 320px;"><h1 style="margin: 0; font-size: 23px; font-weight: 800; letter-spacing: -0.035em;">Let's get TestersCompany taking calls</h1><p style="margin: 3px 0 0; font-size: 13px; color: {INK3}; max-width: 64ch;">Eight short steps, in the order each one needs the last. Two are optional. Leave any time; everything you have done is kept.</p></div></div>
      <div style="display: flex; align-items: center; gap: 14px; padding: 14px 18px; background: {SURF}; border: 1px solid {LINE}; border-radius: 12px; margin-bottom: 14px;">
        <div style="flex: 1 1 auto;"><div style="display: flex; justify-content: space-between; font-size: 12px; font-weight: 700; color: {INK2};"><span>2 of 8 done</span><span style="color: {INK3}; font-weight: 500;">About 15 minutes left</span></div><div style="margin-top: 8px; height: 6px; border-radius: 3px; background: {LINE2}; overflow: hidden;"><div style="width: 25%; height: 100%; background: {ACC};"></div></div></div>
      </div>
      <div style="background: {SURF}; border: 1px solid {LINE}; border-radius: 18px; overflow: hidden;">{hub_rows}</div>
      <div style="display: flex; align-items: flex-start; gap: 10px; margin-top: 14px; padding: 12px 14px; border-radius: 12px; background: {WARNW}; color: {WARN}; font-size: 12.5px; line-height: 1.5;">{svg("warn", WARN)}<span><strong>You cannot receive calls yet.</strong> Your company has no phone number. Step 4 fixes that and takes about two minutes.</span></div>
    </main>
    <aside style="width: 300px; flex: 0 0 auto; display: flex; flex-direction: column; gap: 12px;">
      <div style="padding: 16px; background: {SURF}; border: 1px solid {LINE}; border-radius: 12px;"><div style="font-size: 13px; font-weight: 700; margin-bottom: 6px;">Need a hand?</div><p style="margin: 0; font-size: 12px; line-height: 1.55; color: {INK3};">Book a 20-minute setup call and we do it with you on screen.</p><div style="margin-top: 12px;">{btn("Book a setup call", "ghost", "phone")}</div></div>
      <div style="padding: 16px; background: {SURF}; border: 1px solid {LINE}; border-radius: 12px;"><div style="font-size: 13px; font-weight: 700; margin-bottom: 6px;">Your plan</div><p style="margin: 0; font-size: 12px; line-height: 1.55; color: {INK3};">Business · 10 licences · Contact centre included</p><div style="margin-top: 10px; display: flex; gap: 6px;">{tag("Trial ends 24 Sep", "warn")}</div></div>
    </aside>
  </div>
</div>'''
files["Main.dc.html"] = hub

# ---------------- Step 1: Company ----------------
body = setcard("About the company", "Shown on invoices and to people you invite.", 
  f'''<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; padding: 10px 0;">
{field("Company name", "TestersCompany")}
{select("Industry", "Professional services")}
{select("Country", "United States")}
{select("Time zone", "(GMT-06:00) Central Time")}
</div>''', badge("Active", "on"), "building")
body += setcard("Emergency address", "Where responders are sent when someone dials 911 from a desk phone or the app. Every location gets its own in the next step.",
  f'''<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; padding: 10px 0;">
{field("Street address", "2400 S Minnesota Ave, Suite 120")}
{field("City", "Sioux Falls")}
{field("State", "South Dakota")}
{field("ZIP", "57105", mono=True)}
</div>''', badge("Required", "warn"), "pin", note="We check this address against the emergency database before you go live. A number cannot be turned on without one.")
body += setcard("Defaults for everyone", "Set once here; every person and number you add later starts with these. You can change any of them per person afterwards.",
  setrow("Business hours", "Monday to Friday, 9:00 to 17:00 in the company time zone. Numbers and people inherit this.", select("", "Mon–Fri · 9:00–17:00"))
  + setrow("Record calls", "Off to start. Turning it on plays a notice to callers, as the law requires in most states.", f'<div style="display: flex; justify-content: flex-end;">{toggle(False)}</div>')
  + setrow("International calling", "Off to start. Turn it on per person, or for everyone here.", f'<div style="display: flex; justify-content: flex-end;">{toggle(False)}</div>')
  + setrow("Texting", "On. STOP and HELP replies are handled for you.", f'<div style="display: flex; justify-content: flex-end;">{toggle(True)}</div>', last=True),
  badge("Active", "on"), "clock")
files["StepCompany.dc.html"] = shell("company", "Company details and defaults", "Step 1 of 8 · Tell us who you are and set the rules every person and number will inherit.", body,
  right_note="Why first? Everything you add afterwards, people and numbers alike, copies these defaults. Setting them once here means no one has to fix fifty people later.")

# ---------------- Step 2: Locations ----------------
loc_row = lambda name, addr, people, em, main: f'''<div style="display: flex; align-items: center; gap: 16px; padding: 14px 16px; border-bottom: 1px solid {LINE2};">
  <span style="display: inline-flex; width: 34px; height: 34px; align-items: center; justify-content: center; border-radius: 9px; background: {ACCW};">{svg("pin", ACCI)}</span>
  <div style="flex: 1 1 auto; min-width: 0;"><div style="display: flex; align-items: center; gap: 8px;"><span style="font-size: 13.5px; font-weight: 700;">{name}</span>{tag("Main office", "acc") if main else ""}</div><div style="margin-top: 2px; font-size: 12px; color: {INK3};">{addr}</div></div>
  <div style="width: 120px; font-size: 12px; color: {INK2};">{people}</div>
  <div style="width: 170px;">{em}</div>
  {btn("Edit", "ghost")}
</div>'''
body = f'''<div style="background: {SURF}; border: 1px solid {LINE}; border-radius: 12px; margin-bottom: 12px; overflow: hidden;">
  <div style="display: flex; align-items: center; justify-content: space-between; padding: 13px 16px 11px; border-bottom: 1px solid {LINE};"><div><h3 style="margin: 0; font-size: 13.5px; font-weight: 650;">Locations</h3><p style="margin: 3px 0 0; font-size: 12px; color: {INK3};">A location is a physical place: it carries the address, the emergency address, its own hours and, later, its own main number.</p></div>{btn("Add a location", "primary", "plus")}</div>
  {loc_row("Sioux Falls office", "2400 S Minnesota Ave, Suite 120, Sioux Falls, SD 57105", "1 person", tag("Emergency address verified", "on"), True)}
  {loc_row("Remote workers", "No fixed address · people set their own emergency address at sign-in", "0 people", tag("Per person", "plain"), False)}
</div>'''
body += setcard("Hours by location", "Each location keeps the company hours unless you change them here.", 
  setrow("Sioux Falls office", "Inherits company hours.", select("", "Same as company · Mon–Fri 9–17"))
  + setrow("Remote workers", "Inherits company hours.", select("", "Same as company · Mon–Fri 9–17"), last=True), badge("Active", "on"), "clock")
files["StepLocations.dc.html"] = shell("locations", "Where your people sit", "Step 2 of 8 · One location is enough to start. Add more when you have people in more than one place.", body,
  right_note="One merged location, not three layers. It carries the address, the emergency address, hours and a main number, so a small company never meets a setting it does not need.")

# ---------------- Step 3: People ----------------
def prow(name, email, role, loc, st):
    tone = {"Active": "on", "Invited": "warn", "Not sent": "plain"}[st]
    return f'''<div style="display: grid; grid-template-columns: 1.4fr 1.6fr 1fr 1fr 0.8fr 0.6fr; align-items: center; gap: 12px; padding: 11px 16px; border-bottom: 1px solid {LINE2}; font-size: 12.5px;">
  <div style="display: flex; align-items: center; gap: 10px;"><span style="display: inline-flex; width: 28px; height: 28px; align-items: center; justify-content: center; border-radius: 14px; background: {ACCW}; color: {ACCI}; font-size: 11px; font-weight: 700;">{''.join(w[0] for w in name.split()[:2])}</span><span style="font-weight: 650;">{name}</span></div>
  <div style="color: {INK2};">{email}</div>
  <div>{select("", role)}</div>
  <div style="color: {INK2};">{loc}</div>
  <div>{tag(st, tone)}</div>
  <div style="text-align: right; color: {INK3}; font-size: 12px;">{'Resend' if st=='Invited' else ''}</div>
</div>'''
body = f'''<div style="display: flex; align-items: center; gap: 14px; padding: 14px 18px; background: {SURF}; border: 1px solid {LINE}; border-radius: 12px; margin-bottom: 12px;">
  <div style="flex: 1 1 auto;"><div style="display: flex; justify-content: space-between; font-size: 12px; font-weight: 700; color: {INK2};"><span>4 of 10 licences used</span><span style="color: {INK3}; font-weight: 500;">6 more people on this plan</span></div><div style="margin-top: 8px; height: 6px; border-radius: 3px; background: {LINE2}; overflow: hidden;"><div style="width: 40%; height: 100%; background: {ACC};"></div></div></div>
  {btn("Add licences", "ghost")}
</div>
<div style="background: {SURF}; border: 1px solid {LINE}; border-radius: 12px; margin-bottom: 12px; overflow: hidden;">
  <div style="display: flex; align-items: center; justify-content: space-between; padding: 13px 16px 11px; border-bottom: 1px solid {LINE};"><div><h3 style="margin: 0; font-size: 13.5px; font-weight: 650;">People</h3><p style="margin: 3px 0 0; font-size: 12px; color: {INK3};">Each person gets an email with a sign-in link. They show as Invited until they accept.</p></div><div style="display: flex; gap: 8px;">{btn("Import from Google Workspace", "ghost")}{btn("Import a list", "ghost")}{btn("Invite people", "primary", "mail")}</div></div>
  <div style="display: grid; grid-template-columns: 1.4fr 1.6fr 1fr 1fr 0.8fr 0.6fr; gap: 12px; padding: 8px 16px; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: {INK4}; border-bottom: 1px solid {LINE2};"><span>Name</span><span>Email</span><span>Role</span><span>Location</span><span>Status</span><span></span></div>
  {prow("Saurabh Powar", "saurabh@mcmbpo.com", "Account owner", "Sioux Falls office", "Active")}
  {prow("Umar Ansari", "umar@mcmbpo.com", "Group admin", "Sioux Falls office", "Invited")}
  {prow("Priya Nair", "priya@mcmbpo.com", "Agent", "Remote workers", "Invited")}
  {prow("Dan Whitfield", "dan@mcmbpo.com", "Agent", "Sioux Falls office", "Not sent")}
</div>'''
body += setcard("Roles, in plain words", "Reach comes from the role. You can narrow it per person later under People.",
  f'''<div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; padding: 10px 0;">
  <div style="padding: 12px; border: 1px solid {LINE}; border-radius: 10px;"><div style="font-weight: 700; font-size: 12.5px;">Account owner</div><p style="margin: 4px 0 0; font-size: 12px; color: {INK3}; line-height: 1.5;">Everything, everywhere. Billing included.</p></div>
  <div style="padding: 12px; border: 1px solid {LINE}; border-radius: 10px;"><div style="font-weight: 700; font-size: 12.5px;">Location admin</div><p style="margin: 4px 0 0; font-size: 12px; color: {INK3}; line-height: 1.5;">Runs one location: its people, numbers and hours.</p></div>
  <div style="padding: 12px; border: 1px solid {LINE}; border-radius: 10px;"><div style="font-weight: 700; font-size: 12.5px;">Group admin</div><p style="margin: 4px 0 0; font-size: 12px; color: {INK3}; line-height: 1.5;">Runs the departments they manage and their lines.</p></div>
  <div style="padding: 12px; border: 1px solid {LINE}; border-radius: 10px;"><div style="font-weight: 700; font-size: 12.5px;">Agent</div><p style="margin: 4px 0 0; font-size: 12px; color: {INK3}; line-height: 1.5;">Their own numbers, calls and settings.</p></div>
</div>''', badge("Active", "on"), "users")
files["StepPeople.dc.html"] = shell("people", "Invite your team", "Step 3 of 8 · Add people against your licence count. They can start using the app before a number exists; calls arrive once step 4 is done.", body, next_label="Send invites and continue",
  right_note="Checked against the licence count as you type, so nobody finds out at checkout. Invited stays Invited until the person signs in.")

# ---------------- Step 3b: Desk phones (optional) ----------------
phrow = lambda model, mac, who, st, tone: f'''<div style="display: grid; grid-template-columns: 1.3fr 1.2fr 1.2fr 0.8fr; align-items: center; gap: 12px; padding: 11px 16px; border-bottom: 1px solid {LINE2}; font-size: 12.5px;">
  <div style="font-weight: 650;">{model}</div><div style="font-family: {MONO}; color: {INK2};">{mac}</div><div>{select("", who)}</div><div>{tag(st, tone)}</div>
</div>'''
body = f'''<div style="display: flex; align-items: flex-start; gap: 12px; padding: 14px 16px; border: 1px solid {LINE}; border-radius: 12px; background: {SURF}; margin-bottom: 12px;">
  {svg("phone", ACCI, 20)}
  <div style="flex: 1 1 auto;"><div style="font-size: 13px; font-weight: 700;">Most teams use the app on a computer or mobile and skip this.</div><p style="margin: 3px 0 0; font-size: 12px; line-height: 1.5; color: {INK3};">If you have desk phones, add each one by the code on its label. It sets itself up the moment it is plugged in: no menus on the handset. Yealink, Poly, Grandstream, Fanvil and Cisco SPA are supported.</p></div>
</div>
<div style="background: {SURF}; border: 1px solid {LINE}; border-radius: 12px; margin-bottom: 12px; overflow: hidden;">
  <div style="display: flex; align-items: center; justify-content: space-between; padding: 13px 16px 11px; border-bottom: 1px solid {LINE};"><div><h3 style="margin: 0; font-size: 13.5px; font-weight: 650;">Phones</h3><p style="margin: 3px 0 0; font-size: 12px; color: {INK3};">A phone follows the person it is assigned to. A shared phone in a meeting room is assigned to the room instead.</p></div><div style="display: flex; gap: 8px;">{btn("Add many from a list", "ghost")}{btn("Add a phone", "primary", "plus")}</div></div>
  <div style="display: grid; grid-template-columns: 1.3fr 1.2fr 1.2fr 0.8fr; gap: 12px; padding: 8px 16px; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: {INK4}; border-bottom: 1px solid {LINE2};"><span>Model</span><span>Code on the label (MAC)</span><span>Assigned to</span><span>Status</span></div>
  {phrow("Yealink T46U", "80:5E:C0:4A:12:9B", "Saurabh Powar", "Online", "on")}
  {phrow("Poly VVX 250", "64:16:7F:0C:88:21", "Umar Ansari", "Waiting to be plugged in", "warn")}
  {phrow("Yealink CP925 (room)", "80:5E:C0:77:03:4E", "Meeting room 1", "Waiting to be plugged in", "warn")}
</div>'''
body += setcard("Phone defaults", "Applied to every phone above. Change per phone later under Desk phones.",
  setrow("Connection", "Encrypted (TLS and SRTP). Older models fall back automatically.", select("", "Encrypted"))
  + setrow("Admin password on the handset", "Set once here so nobody has to know the factory default.", field("", "••••••••", mono=True))
  + setrow("Buy or rent phones", "We ship pre-registered phones; plug in and they work.", btn("See phones", "ghost"), last=True), badge("Active", "on"), "phone")
files["StepDeskPhones.dc.html"] = shell("deskphones", "Plug in phones on desks", "Step 4 of 8, optional · Skip this if everyone uses the app. Come back from Admin › Desk phones at any time.", body, next_label="Save and continue",
  right_note="Dialpad step 5 (desk phones), kept because we already provision five brands by MAC. Optional, after People, so a phone always has someone to belong to.")

# ---------------- Step 4: Numbers ----------------
nrow = lambda num, kind, to, st, tone: f'''<div style="display: grid; grid-template-columns: 1.2fr 0.8fr 1.4fr 0.9fr; align-items: center; gap: 12px; padding: 11px 16px; border-bottom: 1px solid {LINE2}; font-size: 12.5px;">
  <div style="font-family: {MONO}; font-weight: 600;">{num}</div><div style="color: {INK2};">{kind}</div><div>{select("", to)}</div><div>{tag(st, tone)}</div>
</div>'''
body = f'''<div style="display: flex; align-items: flex-start; gap: 12px; padding: 14px 16px; border: 1px solid {ACCE}; border-radius: 12px; background: {ACCW}; margin-bottom: 12px;">
  <span style="display: inline-flex; width: 28px; height: 28px; align-items: center; justify-content: center; border-radius: 14px; background: {SURF};"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="{ACCI}" stroke-width="1.5" stroke-linecap="round"><path d="M8 2.5a5.5 5.5 0 1 1-5.3 4"/><path d="M2.5 2.5v4h4"/></svg></span>
  <div style="flex: 1 1 auto;"><div style="font-size: 13px; font-weight: 700; color: {ACCI};">Setting up your company workspace…</div><p style="margin: 3px 0 0; font-size: 12px; line-height: 1.5; color: {ACCI};">This happens once, when your first number is added. If it does not finish within a minute we retry it for you and tell you here. You will not be left with a half-made account.</p></div>
  {tag("Attempt 1 of 3", "acc")}
</div>
<div style="background: {SURF}; border: 1px solid {LINE}; border-radius: 12px; margin-bottom: 12px; overflow: hidden;">
  <div style="padding: 13px 16px 11px; border-bottom: 1px solid {LINE};"><h3 style="margin: 0; font-size: 13.5px; font-weight: 650;">Your main number</h3><p style="margin: 3px 0 0; font-size: 12px; color: {INK3};">The number on your website and your business cards. Pick one now; port your existing number later from Numbers.</p></div>
  <div style="display: flex; gap: 12px; padding: 14px 16px; align-items: flex-end;">
    {select("Country", "United States", width="200px")}
    {field("Area code or city", "605 · Sioux Falls", width="260px")}
    {btn("Search", "ghost", "search")}
  </div>
  <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; padding: 0 16px 16px;">
    <div style="padding: 12px; border: 2px solid {ACC}; border-radius: 10px; background: {ACCW}; font-family: {MONO}; font-weight: 600; font-size: 13.5px;">+1 605 971 3935<div style="margin-top: 4px; font-family: 'Plus Jakarta Sans', sans-serif; font-weight: 500; font-size: 11px; color: {ACCI};">Selected · $1.00/month</div></div>
    <div style="padding: 12px; border: 1px solid {LINE}; border-radius: 10px; font-family: {MONO}; font-weight: 600; font-size: 13.5px;">+1 605 971 4402<div style="margin-top: 4px; font-family: 'Plus Jakarta Sans', sans-serif; font-weight: 500; font-size: 11px; color: {INK3};">$1.00/month</div></div>
    <div style="padding: 12px; border: 1px solid {LINE}; border-radius: 10px; font-family: {MONO}; font-weight: 600; font-size: 13.5px;">+1 605 971 5518<div style="margin-top: 4px; font-family: 'Plus Jakarta Sans', sans-serif; font-weight: 500; font-size: 11px; color: {INK3};">$1.00/month</div></div>
    <div style="padding: 12px; border: 1px solid {LINE}; border-radius: 10px; font-family: {MONO}; font-weight: 600; font-size: 13.5px;">+1 605 971 6077<div style="margin-top: 4px; font-family: 'Plus Jakarta Sans', sans-serif; font-weight: 500; font-size: 11px; color: {INK3};">$1.00/month</div></div>
  </div>
</div>
<div style="background: {SURF}; border: 1px solid {LINE}; border-radius: 12px; margin-bottom: 12px; overflow: hidden;">
  <div style="display: flex; align-items: center; justify-content: space-between; padding: 13px 16px 11px; border-bottom: 1px solid {LINE};"><div><h3 style="margin: 0; font-size: 13.5px; font-weight: 650;">Direct numbers</h3><p style="margin: 3px 0 0; font-size: 12px; color: {INK3};">Optional. Give people their own number, or share one across a location. Everyone can be reached on the main number either way.</p></div>{btn("Add a number", "ghost", "plus")}</div>
  <div style="display: grid; grid-template-columns: 1.2fr 0.8fr 1.4fr 0.9fr; gap: 12px; padding: 8px 16px; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: {INK4}; border-bottom: 1px solid {LINE2};"><span>Number</span><span>Type</span><span>Rings</span><span>Status</span></div>
  {nrow("+1 605 971 3935", "Main line", "Everyone · set in step 5", "Being set up", "acc")}
  {nrow("+1 605 971 4402", "Direct", "Saurabh Powar", "Not bought yet", "plain")}
</div>'''
files["StepNumbers.dc.html"] = shell("numbers", "Your main line and direct numbers", "Step 5 of 8 · A company needs one number to receive calls. This is also the step that builds your workspace behind the scenes.", body, next_label="Buy and continue",
  right_note="The honest step. Today a company that never buys a number is left broken. Here the workspace is created on this step, retried on failure, and the state is shown, never hidden.")

# ---------------- Step 5: Call handling ----------------
day = lambda d, on, hrs: f'<div style="display: grid; grid-template-columns: 90px 1fr 1fr; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid {LINE2};"><span style="font-size: 12.5px; font-weight: 600; color: {INK if on else INK4};">{d}</span>{select("", hrs.split("–")[0] if on else "Closed", width="100%")}{select("", hrs.split("–")[1] if on else "—", width="100%")}</div>'
body = setcard("1. When are you open?", "Calls outside these hours go to the closed-hours choice below. Starts from the company default you set in step 1.",
  f'''<div style="padding: 6px 0 10px;">{day("Monday", True, "9:00–17:00")}{day("Tuesday", True, "9:00–17:00")}{day("Wednesday", True, "9:00–17:00")}{day("Thursday", True, "9:00–17:00")}{day("Friday", True, "9:00–17:00")}{day("Saturday", False, "")}{day("Sunday", False, "")}</div>''', badge("Active", "on"), "clock")
body += setcard("2. Who rings, and how?", "The people who answer the main line, and the order the phone system tries them in.",
  setrow("Who answers", "Choose people or a department. Everyone you invited is listed.", select("", "Saurabh, Umar, Priya"))
  + setrow("In what order", "Longest idle is fair; simultaneous is fastest; fixed order suits a receptionist.", select("", "Longest idle first"))
  + setrow("For how long", "Then the call moves on to the next choice. 20 seconds is about four rings.", select("", "20 seconds each"), last=True), badge("Active", "on"), "users")
body += setcard("3. Then what?", "Two different situations, two different answers. Both must be set: a call with nowhere to go is dropped.",
  setrow("Open, but nobody free", "During business hours, when everyone is busy or does not pick up.", select("", "Company voicemail"))
  + setrow("Closed", "Outside the hours above, and on holidays.", select("", "Play a message, then voicemail"), last=True), badge("Active", "on"), "phone",
  note="A hold queue with music and a wait announcement is available once you set up the contact centre in step 6.")
files["StepCallHandling.dc.html"] = shell("callhandling", "What happens when someone calls", "Step 6 of 8 · The four questions every main line answers, in order. Nothing here is hidden behind another screen.", body,
  right_note="Four questions, two endings. The reference model keeps “open but nobody free” and “closed” as separate branches, because leaving one blank is how out-of-hours calls vanish.")

# ---------------- Step 6: Contact centre (optional) ----------------
qrow = lambda name, members, sup, st, tone: f'''<div style="display: grid; grid-template-columns: 1.3fr 1.2fr 1fr 0.8fr; align-items: center; gap: 12px; padding: 11px 16px; border-bottom: 1px solid {LINE2}; font-size: 12.5px;">
  <div style="font-weight: 650;">{name}</div><div style="color: {INK2};">{members}</div><div style="color: {INK2};">{sup}</div><div>{tag(st, tone)}</div>
</div>'''
body = f'''<div style="display: flex; align-items: flex-start; gap: 12px; padding: 14px 16px; border: 1px solid {LINE}; border-radius: 12px; background: {SURF}; margin-bottom: 12px;">
  {svg("headset", ACCI, 20)}
  <div style="flex: 1 1 auto;"><div style="font-size: 13px; font-weight: 700;">Your plan includes the contact centre</div><p style="margin: 3px 0 0; font-size: 12px; line-height: 1.5; color: {INK3};">A department rings people; a queue holds callers, shows supervisors what is happening and measures the wait. Set this up now or skip it, the main line works either way.</p></div>
</div>'''
body += f'''<div style="background: {SURF}; border: 1px solid {LINE}; border-radius: 12px; margin-bottom: 12px; overflow: hidden;">
  <div style="display: flex; align-items: center; justify-content: space-between; padding: 13px 16px 11px; border-bottom: 1px solid {LINE};"><div><h3 style="margin: 0; font-size: 13.5px; font-weight: 650;">Queues</h3><p style="margin: 3px 0 0; font-size: 12px; color: {INK3};">Start with one. Members go on duty from the app; the supervisor sees the board.</p></div>{btn("Add a queue", "primary", "plus")}</div>
  <div style="display: grid; grid-template-columns: 1.3fr 1.2fr 1fr 0.8fr; gap: 12px; padding: 8px 16px; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: {INK4}; border-bottom: 1px solid {LINE2};"><span>Queue</span><span>Members</span><span>Supervisor</span><span>Status</span></div>
  {qrow("Support", "Priya, Dan", "Umar Ansari", "Ready", "on")}
  {qrow("Sales", "No members yet", "—", "Needs people", "warn")}
</div>'''
body += setcard("Queue defaults", "Inherited by every queue. Change per queue later under Queues.",
  setrow("Wrap-up time", "Seconds after a call before the next one is offered. Agents can end it early.", select("", "30 seconds"))
  + setrow("Longest acceptable wait", "The service-level target the board and reports measure against.", select("", "80% answered within 20 s"))
  + setrow("Offer a callback", "When the wait passes the target, offer to call the customer back and keep their place.", f'<div style="display: flex; justify-content: flex-end;">{toggle(True)}</div>', last=True), badge("Active", "on"), "clock")
files["StepContactCentre.dc.html"] = shell("contactcentre", "Queues and supervisors", "Step 7 of 8, optional · Only shown on plans with the contact centre. Skip it and come back from Admin at any time.", body, next_label="Save and continue",
  right_note="Borrowed from Genesys: the contact centre is its own track, after the phone company is live. A department rings people; a queue tracks agents on duty, and that is what unlocks the board and the reports.")

# ---------------- Step 7: Go live ----------------
check = lambda label, ok, detail: f'<div style="display: flex; align-items: center; gap: 12px; padding: 11px 16px; border-bottom: 1px solid {LINE2};"><span style="display: inline-flex; width: 24px; height: 24px; align-items: center; justify-content: center; border-radius: 12px; background: {LIVEW if ok else WARNW};">{svg("check", LIVE) if ok else svg("warn", WARN)}</span><span style="flex: 1 1 auto; font-size: 13px; font-weight: 600;">{label}</span><span style="font-size: 12px; color: {INK3};">{detail}</span></div>'
body = f'''<div style="display: grid; grid-template-columns: 1.1fr 0.9fr; gap: 14px; margin-bottom: 12px;">
  <div style="background: {SURF}; border: 1px solid {LINE}; border-radius: 12px; overflow: hidden;">
    <div style="padding: 13px 16px 11px; border-bottom: 1px solid {LINE};"><h3 style="margin: 0; font-size: 13.5px; font-weight: 650;">Ready to go live?</h3><p style="margin: 3px 0 0; font-size: 12px; color: {INK3};">Everything a call needs, checked for real, not from what you typed.</p></div>
    {check("Main number is active at the carrier", True, "+1 605 971 3935")}
    {check("Emergency address verified", True, "Sioux Falls office")}
    {check("Someone rings during business hours", True, "3 people, longest idle")}
    {check("Closed-hours choice set", True, "Message, then voicemail")}
    {check("At least one person has signed in", False, "Only you so far · 2 invites open")}
  </div>
  <div style="background: {SURF}; border: 1px solid {LINE}; border-radius: 12px; padding: 18px; display: flex; flex-direction: column; gap: 12px;">
    <div style="display: flex; align-items: center; gap: 10px;"><span style="display: inline-flex; width: 36px; height: 36px; align-items: center; justify-content: center; border-radius: 18px; background: {LIVEW};">{svg("phone", LIVE, 18)}</span><div><div style="font-size: 13.5px; font-weight: 700;">Make a test call</div><div style="font-size: 12px; color: {INK3};">Call your main number from your mobile.</div></div></div>
    <div style="font-family: {MONO}; font-size: 26px; font-weight: 600; letter-spacing: -0.01em; padding: 14px 16px; border: 1px dashed {LINE}; border-radius: 10px; text-align: center;">+1 605 971 3935</div>
    <div style="display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 10px; background: {LIVEW}; color: {LIVE}; font-size: 12.5px; font-weight: 600;"><span style="width: 8px; height: 8px; border-radius: 4px; background: {LIVE};"></span>Listening for your call…</div>
    <p style="margin: 0; font-size: 12px; line-height: 1.55; color: {INK3};">We watch the line for two minutes. When your call arrives you will see who it rang, how long it took, and whether the audio was good.</p>
  </div>
</div>'''
body += setcard("What happens next", "Nothing changes for callers until you press Go live.",
  setrow("Go live", "Turns the main number on for the public and ends setup mode. You can return to any step from Admin.", btn("Go live", "live", "rocket"))
  + setrow("Train the team", "A two-minute video and the printable quick card go out with the invite reminder.", select("", "Send with reminder"), last=True), badge("Active", "on"), "rocket")
files["StepGoLive.dc.html"] = shell("golive", "Make a test call", "Step 8 of 8 · A real check of the real path, not a summary of your answers.", body, next_label="Go live",
  right_note="Dialpad’s network test, in the one form we can honestly offer: we do not test your Wi-Fi, we watch a real call reach a real person.")


ONBOARD_FILES = dict(files)
ONBOARD_ORDER = ["Main.dc.html", "StepCompany.dc.html", "StepLocations.dc.html", "StepPeople.dc.html", "StepDeskPhones.dc.html", "StepNumbers.dc.html", "StepCallHandling.dc.html", "StepContactCentre.dc.html", "StepGoLive.dc.html"]
ONBOARD_TITLES = {"Main.dc.html": "Setup home", "StepCompany.dc.html": "1 · Company", "StepLocations.dc.html": "2 · Locations", "StepPeople.dc.html": "3 · People", "StepDeskPhones.dc.html": "4 · Desk phones (optional)", "StepNumbers.dc.html": "5 · Numbers", "StepCallHandling.dc.html": "6 · Call handling", "StepContactCentre.dc.html": "7 · Contact centre (optional)", "StepGoLive.dc.html": "8 · Go live"}
ONBOARD_NOTES = {
    "Main.dc.html": "Setup home (Dialpad self-start guide shape): a checklist that shows progress, can be left and resumed, and says out loud when the company still cannot take calls.",
    "StepCompany.dc.html": "Genesys idea: organisation defaults FIRST so every person and number inherits them. Dialpad step 9 (emergency location) pulled forward: no number without an address.",
    "StepLocations.dc.html": "Dialpad step 3 (create offices). Our single Location = Genesys Location + Site merged: address, emergency address, hours, main number.",
    "StepPeople.dc.html": "Dialpad step 4 (provision users), checked against licences, plus the Google Workspace / Microsoft 365 import Dialpad offers at sign-up. Roles in plain words; reach follows the role.",
    "StepDeskPhones.dc.html": "Dialpad step 5 (desk phones). Was wrongly marked as no in-app equivalent: we provision Yealink, Poly, Grandstream, Fanvil and Cisco SPA by MAC today, over TLS. Optional.",
    "StepNumbers.dc.html": "Dialpad step 2 (order numbers). The step that creates the tenant workspace today, so it is shown, retried and never silent. Porting deferred to Admin.",
    "StepCallHandling.dc.html": "Dialpad step 6 (main line routing): who rings, how, for how long, then what, with the open-but-busy and closed branches kept separate.",
    "StepContactCentre.dc.html": "Dialpad step 7 + Genesys training order: departments and queues as an optional second track, only on plans that include it.",
    "StepGoLive.dc.html": "Dialpad steps 1 and 11 (network test, go live) as one honest check: watch a real call arrive. Hardware, porting and training left to Admin.",
}

def layout(order, titles, notes, page, W=1440, H=980, per_row=4, y0=0, heights=None):
    boards, anns = [], []
    gap_x, gap_y = 120, 200
    for i, f in enumerate(order):
        col, row = i % per_row, i // per_row
        x, y = col * (W + gap_x), y0 + row * (H + gap_y)
        h = (heights or {}).get(f, H)
        boards.append({"file": f, "x": x, "y": y, "w": W, "h": h, "title": titles[f], "page": page})
        anns.append({"id": f"why-{page}-{i+1}", "x": x, "y": y - 150, "w": 620, "text": notes[f], "page": page})
    return boards, anns

if __name__ == "__main__":
    for name, html in files.items():
        open(name, "w").write(HEAD + html + "\n" + TAIL)
    b, a = layout(ONBOARD_ORDER, ONBOARD_TITLES, ONBOARD_NOTES, "page-2", heights={"Main.dc.html": 900})
    json.dump({"artboards": b, "annotations": a, "launch": {"view": "canvas"}}, open("canvas.json", "w"), indent=2)
    print("written", len(files))
