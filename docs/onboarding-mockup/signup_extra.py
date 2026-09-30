# ---- L. Tell us about your team (trial path, after Verify) ----
pick = lambda label, sub, on=False: f'<div style="padding: 14px 16px; border: {"2px solid "+ACC if on else "1px solid "+LINE}; border-radius: 12px; background: {ACCW if on else SURF};"><div style="font-size: 13px; font-weight: 700; color: {ACCI if on else INK};">{label}</div><div style="font-size: 12px; color: {ACCI if on else INK3}; margin-top: 2px;">{sub}</div></div>'
body = f'''<div style="font-size: 12px; font-weight: 700; color: {INK2}; margin-bottom: 8px;">How many people will use it?</div>
<div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 18px;">{pick("Just me", "1 seat")}{pick("2 to 10", "Small team", True)}{pick("11 to 50", "Growing")}{pick("More than 50", "Talk to sales")}</div>
<div style="font-size: 12px; font-weight: 700; color: {INK2}; margin-bottom: 8px;">What will you mostly do?</div>
<div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-bottom: 18px;">{pick("Business calls and texts", "A phone system for the team", True)}{pick("Answer customers", "Queues, supervisors, reports")}{pick("Call lists", "Outbound campaigns")}</div>
<div style="font-size: 12px; font-weight: 700; color: {INK2}; margin-bottom: 8px;">What do you use today?</div>
<div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-bottom: 18px;">{pick("Mobile phones", "Personal numbers", True)}{pick("Another provider", "We can port your number")}{pick("A desk phone system", "We can connect your handsets")}</div>
<div style="padding: 12px 14px; border-radius: 12px; background: {LIVEW}; color: {LIVE}; font-size: 12.5px; line-height: 1.5; font-weight: 600;">We suggest <strong>Pro</strong>: a small team that will route calls. Your trial starts on Pro; change it any time.</div>
<div style="margin-top: 22px; display: flex; gap: 10px;">{btn("Back", "ghost")}{btn("Start my trial", "primary", "arrow", "flex: 1 1 auto;")}</div>'''
files["AboutYourTeam.dc.html"] = public_shell("Tell us about your team", "Three quick answers so the trial starts on the right plan and setup skips what you do not need.", body, width=640, step="Plan")

# ---- M. Complete your profile (after Google / Microsoft) ----
body = f'''<div style="display: flex; align-items: center; gap: 12px; padding: 12px 14px; border: 1px solid {LINE}; border-radius: 12px; margin-bottom: 18px;">{G}<div><div style="font-size: 13px; font-weight: 700;">Signed in with Google</div><div style="font-size: 12px; color: {INK3};">saurabh@mcmbpo.com. We can keep your Google contacts in sync if you want.</div></div><span style="margin-left: auto;">{tag("Verified", "on")}</span></div>
<div style="display: flex; flex-direction: column; gap: 14px;">
  <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px;">{field("First name", "Saurabh")}{field("Last name", "Powar")}</div>
  {field("Company name", "TestersCompany")}
  <div style="display: grid; grid-template-columns: 1fr 1.4fr; gap: 14px;">{select("Country", "United States")}{field("Mobile number", "+1 605 971 3935", mono=True, hint="We text a code to this number next.")}</div>
</div>
<div style="display: flex; align-items: center; gap: 10px; margin-top: 16px; font-size: 12.5px; color: {INK2};"><span style="display: inline-flex; width: 18px; height: 18px; border-radius: 5px; border: 1px solid {ACC}; background: {ACC}; align-items: center; justify-content: center;">{svg("check", "#fff", 12)}</span>Import my Google contacts into the company directory</div>
<div style="margin-top: 22px;">{btn("Continue", "primary", "arrow", "width: 100%;")}</div>'''
files["CompleteProfile.dc.html"] = public_shell("Almost there", "Google told us your name and email. We need the company and a mobile number to reach you.", body, step="Account")

# ---- N. Talk to sales (Enterprise) ----
body = f'''<div style="display: flex; flex-direction: column; gap: 14px;">
  <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px;">{field("First name", "")}{field("Last name", "")}</div>
  <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px;">{field("Work email", "")}{field("Phone", "", mono=True)}</div>
  <div style="display: grid; grid-template-columns: 1.4fr 1fr; gap: 14px;">{field("Company", "")}{select("Number of people", "100 to 250")}</div>
  <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px;">{select("Locations", "2 to 5")}{select("What you use today", "Another provider")}</div>
  {field("Anything we should know?", "", hint="Compliance needs, a go-live date, numbers to port.")}
</div>
<div style="margin-top: 22px;">{btn("Request a call", "primary", "phone", "width: 100%;")}</div>
<p style="margin: 14px 0 0; font-size: 12px; color: {INK3}; text-align: center; line-height: 1.5;">A specialist replies within one business day. Rather try it first? <span style="color: {ACCI}; font-weight: 600;">Start a free trial</span> and bring the account across later.</p>'''
aside = f'<div style="background: {SURF}; border: 1px solid {LINE}; border-radius: 18px; padding: 20px 22px;"><div style="font-size: 13px; font-weight: 700; margin-bottom: 8px;">What you get</div><div style="display: flex; flex-direction: column; gap: 8px; font-size: 12.5px; color: {INK2};"><div style="display: flex; gap: 8px;">{svg("check", LIVE, 14)}Volume pricing and annual invoicing</div><div style="display: flex; gap: 8px;">{svg("check", LIVE, 14)}Number porting handled for you</div><div style="display: flex; gap: 8px;">{svg("check", LIVE, 14)}Single sign-on, retention policies</div><div style="display: flex; gap: 8px;">{svg("check", LIVE, 14)}A named onboarding contact</div></div></div>'
files["TalkToSales.dc.html"] = public_shell("Talk to sales", "Enterprise plans start at 100 seats and come with invoicing, single sign-on and a dedicated onboarding team.", body, width=640, aside=aside)

# ---- O. Company already exists ----
body = f'''<div style="display: flex; align-items: flex-start; gap: 12px; padding: 14px 16px; border-radius: 12px; background: {WARNW}; color: {WARN}; margin-bottom: 18px; font-size: 13px; line-height: 1.5;">{svg("warn", WARN, 18)}<span><strong>TestersCompany already has an MCM account</strong>, run by s&#8226;&#8226;&#8226;&#8226;&#8226;@mcmbpo.com. Creating a second one would split your team across two companies.</span></div>
<div style="display: flex; flex-direction: column; gap: 10px;">
  <div style="padding: 14px 16px; border: 2px solid {ACC}; border-radius: 12px; background: {ACCW};"><div style="font-size: 13px; font-weight: 700; color: {ACCI};">Ask to join it</div><div style="font-size: 12px; color: {ACCI}; margin-top: 2px;">We tell the admin you want in. You get an invite email when they say yes.</div></div>
  <div style="padding: 14px 16px; border: 1px solid {LINE}; border-radius: 12px;"><div style="font-size: 13px; font-weight: 700;">This is a different company with the same name</div><div style="font-size: 12px; color: {INK3}; margin-top: 2px;">Carry on with a new account. We will ask you to add a word to the name so people can tell them apart.</div></div>
  <div style="padding: 14px 16px; border: 1px solid {LINE}; border-radius: 12px;"><div style="font-size: 13px; font-weight: 700;">That account is mine</div><div style="font-size: 12px; color: {INK3}; margin-top: 2px;">Log in instead, or reset the password.</div></div>
</div>
<div style="margin-top: 22px;">{btn("Ask to join TestersCompany", "primary", "arrow", "width: 100%;")}</div>'''
files["CompanyExists.dc.html"] = public_shell("This company already uses MCM", "Same company name, or a mobile number we have seen before. Nothing has been created yet.", body, width=560, step="Account")

# ---- P. Trial ended ----
body = f'''<div style="display: flex; flex-direction: column; align-items: center; text-align: center; gap: 8px; padding: 4px 0 18px;">
  <span style="display: inline-flex; width: 56px; height: 56px; align-items: center; justify-content: center; border-radius: 28px; background: {WARNW};">{svg("clock", WARN, 26)}</span>
  <div style="font-size: 13px; color: {INK3};">Your 14-day trial ended on 25 Sep. Calls to your numbers are paused.</div>
</div>
<div style="border: 1px solid {LINE}; border-radius: 12px; padding: 4px 16px; margin-bottom: 18px;">{line("Your numbers", "Held for you until 25 Oct")}{line("People, call flows, recordings", "Kept for 30 days")}{line("Restart takes", "About a minute")}</div>
<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-bottom: 18px;">
  <div style="padding: 16px; border: 2px solid {ACC}; border-radius: 12px; background: {ACCW};"><div style="font-weight: 800;">Pro</div><div style="font-family: {MONO}; font-size: 20px; font-weight: 600; margin-top: 6px;">$25 <span style="font-family: 'Plus Jakarta Sans', sans-serif; font-size: 12px; font-weight: 500; color: {ACCI};">/ user / mo, annual</span></div><div style="font-size: 12px; color: {ACCI}; margin-top: 4px;">Everything as you left it</div></div>
  <div style="padding: 16px; border: 1px solid {LINE}; border-radius: 12px;"><div style="font-weight: 800;">Standard</div><div style="font-family: {MONO}; font-size: 20px; font-weight: 600; margin-top: 6px;">$15 <span style="font-family: 'Plus Jakarta Sans', sans-serif; font-size: 12px; font-weight: 500; color: {INK3};">/ user / mo, annual</span></div><div style="font-size: 12px; color: {WARN}; margin-top: 4px;">Your hold queue is switched off</div></div>
</div>
<div style="display: flex; gap: 10px;">{btn("Add a card and restart", "primary", "arrow", "flex: 1 1 auto;")}{btn("Export my data", "ghost")}</div>
<p style="margin: 14px 0 0; font-size: 12px; color: {INK4}; text-align: center; line-height: 1.5;">Not for you? Nothing to cancel: the account closes itself on 25 Oct and we email a confirmation.</p>'''
files["TrialEnded.dc.html"] = public_shell("Your trial has ended", "Nothing is lost. Pick a plan and the phones ring again.", body, width=600)

# ---- Q. Billing summary (admin, after purchase) ----
brow = lambda k, v: f'<div style="display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid {LINE2}; font-size: 13px;"><span style="color: {INK2};">{k}</span><span>{v}</span></div>'
stepper = f'<div style="display: flex; align-items: center; justify-content: flex-end; gap: 10px;"><span style="display: inline-flex; width: 34px; height: 34px; align-items: center; justify-content: center; border-radius: 9px; border: 1px solid {LINE}; font-size: 18px; color: {INK2};">–</span><span style="font-family: {MONO}; font-size: 20px; font-weight: 600; width: 44px; text-align: center;">2</span><span style="display: inline-flex; width: 34px; height: 34px; align-items: center; justify-content: center; border-radius: 9px; background: {ACC}; color: #fff; font-size: 18px;">+</span></div>'
charged = f'<div style="text-align: right; font-family: {MONO}; font-size: 18px; font-weight: 600;">$600.00 <span style="font-family: \'Plus Jakarta Sans\', sans-serif; font-size: 11px; color: {INK3}; font-weight: 500;">+ tax</span></div>'
plan_rows = brow("Seats bought", "5") + brow("Seats in use", f'4 · <span style="color: {INK3};">1 free seat, still billed</span>') + brow("Next invoice", "11 Sep 2027 · $1,611.00") + brow("Payment method", "Visa ending 4242")
body = f'''<div style="width: 1440px; min-height: 980px; background: #eef1f8; display: flex; flex-direction: column;">
  <div style="display: flex; align-items: center; justify-content: space-between; height: 56px; padding: 0 24px; background: {SURF}; border-bottom: 1px solid {LINE};"><div style="display: flex; align-items: center; gap: 10px;"><span style="font-weight: 800; letter-spacing: -0.03em; font-size: 18px;">MCM</span><span style="color: {INK4}; font-size: 12px;">Admin › Billing</span></div><span style="font-size: 12.5px; color: {INK2};">Saurabh Powar · TestersCompany</span></div>
  <div style="padding: 28px 32px; display: flex; gap: 28px;">
    <main style="flex: 1 1 auto; max-width: 900px;">
      <div style="display: flex; align-items: flex-end; gap: 14px; margin-bottom: 20px;"><div style="flex: 1 1 320px;"><h1 style="margin: 0; font-size: 23px; font-weight: 800; letter-spacing: -0.035em;">Billing summary</h1><p style="margin: 3px 0 0; font-size: 13px; color: {INK3};">Your plan, the seats you pay for, and what the next invoice will say.</p></div>{btn("Download invoices", "ghost")}</div>
      {setcard("Plan", "Pro, billed annually. Renews 11 Sep 2027.", plan_rows, badge("Active", "on"), "building")}
      {setcard("Add seats", "Pro-rated to the next invoice. Seats can be bought any time; the plan minimum is 3.", setrow("How many more?", "Each new seat costs the days left on this year, not the whole year.", stepper) + setrow("Charged today", "2 seats × $25 × 12 months, minus the days already elapsed.", charged, last=True), badge("Active", "on"), "users", note="Removing seats takes effect at renewal; annual plans are not refunded, as agreed at checkout.")}
      {setcard("Change plan or cycle", "Moving up, or from monthly to annual, is pro-rated and immediate. Moving down applies at renewal.", setrow("Plan", "Pro", select("", "Pro")) + setrow("Billing cycle", "Annual", select("", "Annual"), last=True), badge("Active", "on"), "clock")}
      <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 4px;">{btn("Cancel my plan", "ghost")}{btn("Confirm changes", "primary", "arrow")}</div>
    </main>
    <aside style="width: 300px; flex: 0 0 auto;"><div style="padding: 16px; background: {SURF}; border: 1px solid {LINE}; border-radius: 12px;"><div style="font-size: 13px; font-weight: 700; margin-bottom: 8px;">Recent invoices</div>{brow("11 Sep 2026", "$1,611.00 · Paid")}{brow("Receipt", "Emailed")}</div></aside>
  </div>
</div>'''
files["BillingSummary.dc.html"] = body

# ---- R. Emails ----
def email(subject, preview, body_html):
    return f'''<div style="background: {SURF}; border: 1px solid {LINE}; border-radius: 14px; overflow: hidden; display: flex; flex-direction: column;">
  <div style="padding: 10px 14px; border-bottom: 1px solid {LINE2}; background: {SURF2}; font-size: 11.5px; color: {INK3};"><div><strong style="color: {INK};">From:</strong> MCM &lt;hello@mycountrymobile.com&gt;</div><div><strong style="color: {INK};">Subject:</strong> {subject}</div><div style="color: {INK4};">{preview}</div></div>
  <div style="padding: 18px 20px; font-size: 13px; line-height: 1.6; color: {INK2}; display: flex; flex-direction: column; gap: 10px;">{body_html}</div>
</div>'''
code = f'<div style="font-family: {MONO}; font-size: 28px; font-weight: 600; letter-spacing: 0.2em; text-align: center; padding: 12px; border: 1px dashed {LINE}; border-radius: 10px;">481 926</div>'
p = lambda t: f'<p style="margin: 0;">{t}</p>'
small = lambda t: f'<p style="margin: 0; font-size: 12px; color: {INK4};">{t}</p>'
num = lambda n: f'<strong style="font-family: {MONO};">{n}</strong>'
emails = [
    email("Your MCM code: 481 926", "Expires in 10 minutes.", p("Enter this code to confirm your email.") + code + small("Did not sign up? Ignore this and nothing happens.")),
    email("Welcome to MCM: your numbers are live", "Main line +1 605 971 3935 · direct +1 605 971 7710", p("Hi Saurabh, TestersCompany is on the phone network.") + p(f"Your main line is {num('+1 605 971 3935')} and your direct number is {num('+1 605 971 7710')}. Until you set hours and a team, calls ring you.") + btn("Finish setup (15 min)", "primary", "arrow")),
    email("Receipt: Pro, 5 seats, $1,611.00", "Invoice INV-2026-0911 attached", p("Thanks. Your card ending 4242 was charged <strong>$1,611.00</strong> for Pro, 5 seats, annual. Renews 11 Sep 2027.") + small("The invoice is attached as a PDF and is always available under Admin › Billing.")),
    email("Your trial ends in 3 days", "Add a card to keep everything exactly as it is", p("On 25 Sep your trial of Pro ends. Add a card and nothing changes; your first charge is that day.") + btn("Keep everything", "primary", "arrow") + small("Do nothing and calls pause on 25 Sep. Your data is kept for 30 days.")),
    email("You are invited to TestersCompany on MCM", "Saurabh Powar added you as an Agent", p(f"Saurabh added you to TestersCompany. Your direct number is {num('+1 605 971 8106')}.") + btn("Accept and set a password", "primary", "arrow") + small("The link works for 7 days.")),
    email("Setup is not finished: calls cannot reach your team yet", "3 of 8 steps done", p("You set up the company and a location, but no one rings during business hours yet. Two steps, five minutes.") + btn("Continue setup", "primary", "arrow") + small("Sent once, three days after sign-up. Not again.")),
]
body = f'''<div style="width: 1440px; min-height: 980px; background: #eef1f8; padding: 36px 48px;">
  <div style="margin-bottom: 20px;"><h1 style="margin: 0; font-size: 23px; font-weight: 800; letter-spacing: -0.035em;">The emails the flow sends</h1><p style="margin: 3px 0 0; font-size: 13px; color: {INK3};">Six messages, each one sentence long where it can be. No marketing in the transactional ones.</p></div>
  <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px;">{"".join(emails)}</div>
</div>'''
files["Emails.dc.html"] = body

# ---- S. Mobile: create account at 390 wide ----
body = f'''<div style="width: 390px; min-height: 844px; background: {SURF}; padding: 24px 20px 32px; display: flex; flex-direction: column; gap: 14px;">
  <div style="display: flex; align-items: center; gap: 8px; margin-top: 12px;"><span style="font-weight: 800; letter-spacing: -0.03em; font-size: 18px;">MCM</span></div>
  <div><h1 style="margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.035em;">Start your free trial</h1><p style="margin: 6px 0 0; font-size: 13px; color: {INK3}; line-height: 1.5;">14 days on Pro. No card today.</p></div>
  {sso("Continue with Google", G)}{sso("Continue with Microsoft", MS)}
  <div style="display: flex; align-items: center; gap: 12px; color: {INK4}; font-size: 12px;"><span style="flex: 1 1 auto; height: 1px; background: {LINE};"></span>or<span style="flex: 1 1 auto; height: 1px; background: {LINE};"></span></div>
  {field("Work email", "saurabh@mcmbpo.com")}
  {field("Full name", "Saurabh Powar")}
  {field("Company", "TestersCompany")}
  {field("Mobile", "+1 605 971 3935", mono=True)}
  {field("Password", "••••••••••••")}
  <div style="margin-top: 6px;">{btn("Create my account", "primary", "arrow", "width: 100%; height: 48px;")}</div>
  <p style="margin: 0; font-size: 11.5px; color: {INK4}; line-height: 1.5; text-align: center;">By continuing you agree to the Terms and Privacy Policy.</p>
</div>'''
files["MobileCreateAccount.dc.html"] = body

SIGNUP_ORDER = ["Pricing.dc.html", "AboutYourTeam.dc.html", "CreateAccount.dc.html", "CompleteProfile.dc.html", "Verify.dc.html", "CompanyExists.dc.html", "PlanAndSeats.dc.html", "Payment.dc.html", "ReviewOrder.dc.html", "PaymentFailed.dc.html", "CreatingWorkspace.dc.html", "MainNumber.dc.html", "Ready.dc.html", "TrialEnding.dc.html", "TrialEnded.dc.html", "BillingSummary.dc.html", "TalkToSales.dc.html", "Emails.dc.html", "MobileCreateAccount.dc.html"]
SIGNUP_TITLES.update({"AboutYourTeam.dc.html": "B · About your team (trial)", "CreateAccount.dc.html": "C · Create account", "CompleteProfile.dc.html": "C2 · After Google / Microsoft", "Verify.dc.html": "D · Verify", "CompanyExists.dc.html": "D2 · Company already exists", "PlanAndSeats.dc.html": "E · Plan and seats (Buy now)", "Payment.dc.html": "F · Payment", "ReviewOrder.dc.html": "G · Review order", "PaymentFailed.dc.html": "G2 · Payment failed", "CreatingWorkspace.dc.html": "H · Creating workspace", "MainNumber.dc.html": "I · Main number", "Ready.dc.html": "J · Ready", "TrialEnding.dc.html": "K · Trial ending (in app)", "TrialEnded.dc.html": "K2 · Trial ended", "BillingSummary.dc.html": "L · Billing summary (add seats)", "TalkToSales.dc.html": "M · Talk to sales (Enterprise)", "Emails.dc.html": "N · Emails", "MobileCreateAccount.dc.html": "O · Mobile"})
SIGNUP_NOTES.update({
    "AboutYourTeam.dc.html": "Dialpad: 'we walk you through the different products' at sign-up. Trial path only; three answers pick the product tab and suggest the plan. Buy now already knows the plan and skips this.",
    "CompleteProfile.dc.html": "Google / Microsoft sign-up still needs company and mobile; Dialpad also imports contacts from Google Workspace or Office 365 here.",
    "CompanyExists.dc.html": "Dialpad FAQ: 'my organisation already uses Dialpad'. Ours today answers 422 'Company Already Exists' with no way forward. Join, continue as a different company, or log in.",
    "TrialEnded.dc.html": "Dialpad: on-hold and suspended accounts, data kept, cancel from Billing Summary. The locked state with a way back, and the account closing itself, so no one has to cancel.",
    "BillingSummary.dc.html": "Dialpad: Billing Summary + Purchase licences, pro-rated to the next cycle, charged for unassigned seats, no refund on annual. Where 'add seats later' and 'cancel' live after onboarding.",
    "TalkToSales.dc.html": "The Enterprise button on Pricing. A form, not a checkout: 100-seat minimum and invoicing need a person.",
    "Emails.dc.html": "The six messages the flow sends: code, welcome with both numbers, receipt, trial reminder, invite, one setup nudge. Ours today emails login credentials in plain text instead.",
    "MobileCreateAccount.dc.html": "The public sign-up at 390 wide: single column, 48px controls. Every public screen must work here; only this one is drawn.",
})
