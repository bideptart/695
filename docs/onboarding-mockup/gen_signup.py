import json
from gen import *   # helpers + tokens + onboarding artboards (not written on import)
SHADOW = "0 4px 14px rgba(13,21,38,0.07), 0 1px 3px rgba(13,21,38,0.05)"

def public_shell(title, subtitle, body, width=560, step=None, aside=None):
    """The public sign-up frame: white header with wordmark and help line, grey ground, a centred card."""
    steps = ["Account", "Verify", "Plan", "Payment", "Number"]
    rail = ""
    if step:
        idx = steps.index(step)
        for i, s in enumerate(steps):
            done, cur = i < idx, i == idx
            col = LIVE if done else (ACCI if cur else INK4)
            dot = f'<span style="display: inline-flex; width: 22px; height: 22px; align-items: center; justify-content: center; border-radius: 11px; border: 1px solid {LIVE if done else (ACC if cur else LINE)}; background: {LIVEW if done else (ACCW if cur else SURF)}; font-size: 11px; font-weight: 700; color: {col};">{svg("check", LIVE, 12) if done else i+1}</span>'
            rail += f'<div style="display: flex; align-items: center; gap: 8px; font-size: 12.5px; font-weight: {700 if cur else 500}; color: {col};">{dot}<span>{s}</span></div>'
            if i < len(steps) - 1:
                rail += f'<span style="width: 28px; height: 1px; background: {LIVE if done else LINE};"></span>'
        rail = f'<div style="display: flex; align-items: center; gap: 10px; justify-content: center; margin-bottom: 22px;">{rail}</div>'
    side = f'<aside style="width: 320px; flex: 0 0 auto;">{aside}</aside>' if aside else ""
    return f'''<div style="width: 1440px; min-height: 980px; background: #eef1f8; display: flex; flex-direction: column;">
  <div style="display: flex; align-items: center; justify-content: space-between; height: 64px; padding: 0 48px; background: {SURF}; box-shadow: {SHADOW_SM};">
    <div style="display: flex; align-items: center; gap: 10px;"><span style="display: inline-flex; gap: 2px; align-items: flex-end;"><span style="width: 4px; height: 8px; background: {ACC}; border-radius: 1px;"></span><span style="width: 4px; height: 12px; background: {ACC}; border-radius: 1px;"></span><span style="width: 4px; height: 16px; background: {ACC}; border-radius: 1px;"></span></span><span style="font-weight: 800; letter-spacing: -0.03em; font-size: 18px;">MCM</span></div>
    <div style="font-size: 13px; color: {INK2};">Need help? <span style="color: {ACCI}; font-weight: 600;">Chat with us</span> · <span style="color: {ACCI}; font-weight: 600;">+1 (111) 111-1111</span></div>
  </div>
  <div style="flex: 1 1 auto; display: flex; justify-content: center; align-items: flex-start; gap: 28px; padding: 40px 48px 48px;">
    <main style="width: {width}px; flex: 0 0 auto;">
      {rail}
      <div style="background: {SURF}; border: 1px solid {LINE}; border-radius: 18px; padding: 28px 32px 32px; box-shadow: {SHADOW_SM};">
        <h1 style="margin: 0; font-size: 23px; font-weight: 800; letter-spacing: -0.035em;">{title}</h1>
        <p style="margin: 6px 0 22px; font-size: 13px; color: {INK3}; line-height: 1.55;">{subtitle}</p>
        {body}
      </div>
    </main>
    {side}
  </div>
</div>'''

def sso(label, mark):
    return f'<div style="display: flex; align-items: center; justify-content: center; gap: 10px; height: 44px; border: 1px solid {LINE}; border-radius: 11px; background: {SURF}; font-size: 13.5px; font-weight: 600; color: {INK};">{mark}<span>{label}</span></div>'
G = f'<span style="display: inline-flex; width: 18px; height: 18px; border-radius: 9px; background: conic-gradient(#ea4335 0 25%, #fbbc05 0 50%, #34a853 0 75%, #4285f4 0); position: relative;"><span style="position: absolute; inset: 4px; border-radius: 5px; background: {SURF};"></span></span>'
MS = '<span style="display: inline-grid; grid-template-columns: repeat(2, 8px); gap: 2px;"><span style="width: 8px; height: 8px; background: #f25022;"></span><span style="width: 8px; height: 8px; background: #7fba00;"></span><span style="width: 8px; height: 8px; background: #00a4ef;"></span><span style="width: 8px; height: 8px; background: #ffb900;"></span></span>'

def summary_card(plan, seats, cycle, unit, lines, total_label, total, trial_note=None):
    rows = "".join(f'<div style="display: flex; justify-content: space-between; font-size: 12.5px; color: {INK2}; padding: 6px 0; border-bottom: 1px solid {LINE2};"><span>{k}</span><span style="font-family: {MONO};">{v}</span></div>' for k, v in lines)
    tn = f'<div style="margin-top: 12px; padding: 10px 12px; border-radius: 10px; background: {LIVEW}; color: {LIVE}; font-size: 12px; line-height: 1.5; font-weight: 600;">{trial_note}</div>' if trial_note else ""
    return f'''<div style="background: {SURF}; border: 1px solid {LINE}; border-radius: 18px; padding: 20px 22px; box-shadow: {SHADOW_SM};">
  <div style="font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: {INK4};">Your order</div>
  <div style="display: flex; justify-content: space-between; align-items: baseline; margin-top: 8px;"><span style="font-size: 15px; font-weight: 800; letter-spacing: -0.02em;">{plan}</span>{tag(cycle, "acc")}</div>
  <div style="font-size: 12.5px; color: {INK3}; margin: 2px 0 12px;">{seats} · {unit}</div>
  {rows}
  <div style="display: flex; justify-content: space-between; align-items: baseline; padding-top: 12px;"><span style="font-size: 13px; font-weight: 700;">{total_label}</span><span style="font-family: {MONO}; font-size: 20px; font-weight: 600;">{total}</span></div>
  <p style="margin: 8px 0 0; font-size: 11.5px; color: {INK4}; line-height: 1.5;">Prices exclude taxes and regulatory fees, which are worked out from your billing address at checkout.</p>
  {tn}
</div>'''

files = {}

# ---- 1. Pricing ----
def plan_card(name, price_a, price_m, blurb, feats, cta_primary, cta_secondary, featured=False, minimum="1 seat minimum"):
    border = f"2px solid {ACC}" if featured else f"1px solid {LINE}"
    ribbon = f'<div style="position: absolute; top: -11px; left: 20px;">{tag("Most popular", "acc")}</div>' if featured else ""
    fl = "".join(f'<div style="display: flex; align-items: flex-start; gap: 8px; font-size: 12.5px; color: {INK2}; line-height: 1.45;">{svg("check", LIVE, 14)}<span>{f}</span></div>' for f in feats)
    price = f'<div style="display: flex; align-items: baseline; gap: 4px;"><span style="font-family: {MONO}; font-size: 34px; font-weight: 600; letter-spacing: -0.02em;">{price_a}</span><span style="font-size: 12px; color: {INK3};">per user / month, billed annually</span></div><div style="font-size: 12px; color: {INK4}; margin-top: 2px;">{price_m} billed monthly</div>' if price_a else f'<div style="font-size: 20px; font-weight: 800; letter-spacing: -0.02em; padding: 6px 0;">Let\'s talk</div><div style="font-size: 12px; color: {INK4};">Volume pricing, invoicing, a dedicated onboarding team</div>'
    return f'''<div style="position: relative; flex: 1 1 0; background: {SURF}; border: {border}; border-radius: 18px; padding: 24px 22px; display: flex; flex-direction: column; gap: 14px;">
  {ribbon}
  <div><div style="font-size: 16px; font-weight: 800; letter-spacing: -0.02em;">{name}</div><p style="margin: 4px 0 0; font-size: 12.5px; color: {INK3}; line-height: 1.5;">{blurb}</p></div>
  {price}
  <div style="display: flex; flex-direction: column; gap: 8px;">{btn(cta_primary, "primary" if featured else "ghost")}{btn(cta_secondary, "ghost") if cta_secondary else ""}<div style="font-size: 11.5px; color: {INK4}; text-align: center;">{minimum}</div></div>
  <div style="height: 1px; background: {LINE2};"></div>
  <div style="display: flex; flex-direction: column; gap: 8px;">{fl}</div>
</div>'''
pricing = f'''<div style="width: 1440px; min-height: 980px; background: #eef1f8; display: flex; flex-direction: column;">
  <div style="display: flex; align-items: center; justify-content: space-between; height: 64px; padding: 0 48px; background: {SURF}; box-shadow: {SHADOW_SM};">
    <div style="display: flex; align-items: center; gap: 10px;"><span style="display: inline-flex; gap: 2px; align-items: flex-end;"><span style="width: 4px; height: 8px; background: {ACC}; border-radius: 1px;"></span><span style="width: 4px; height: 12px; background: {ACC}; border-radius: 1px;"></span><span style="width: 4px; height: 16px; background: {ACC}; border-radius: 1px;"></span></span><span style="font-weight: 800; letter-spacing: -0.03em; font-size: 18px;">MCM</span></div>
    <div style="display: flex; align-items: center; gap: 18px; font-size: 13px; color: {INK2};"><span>Products</span><span style="color: {ACCI}; font-weight: 700;">Pricing</span><span>Resources</span>{btn("Log in", "ghost")}{btn("Try free for 14 days", "primary")}</div>
  </div>
  <div style="padding: 36px 48px 48px; display: flex; flex-direction: column; align-items: center; gap: 22px;">
    <div style="text-align: center;"><h1 style="margin: 0; font-size: 30px; font-weight: 800; letter-spacing: -0.035em;">Plans for every size of team</h1><p style="margin: 6px 0 0; font-size: 14px; color: {INK3};">Start free, no card needed for 14 days. Pay only for the people you add.</p></div>
    <div style="display: flex; gap: 6px; padding: 4px; background: {SURF}; border: 1px solid {LINE}; border-radius: 12px;"><span style="padding: 8px 16px; border-radius: 9px; background: {ACCW}; color: {ACCI}; font-size: 13px; font-weight: 700;">Business phone</span><span style="padding: 8px 16px; border-radius: 9px; color: {INK2}; font-size: 13px; font-weight: 600;">Contact centre</span><span style="padding: 8px 16px; border-radius: 9px; color: {INK2}; font-size: 13px; font-weight: 600;">Sales dialler</span></div>
    <div style="display: flex; align-items: center; gap: 10px; font-size: 13px; font-weight: 600; color: {INK2};"><span>Monthly</span>{toggle(True)}<span>Annual</span>{tag("Save up to 30%", "on")}</div>
    <div style="display: flex; gap: 18px; width: 1180px; align-items: stretch; margin-top: 8px;">
      {plan_card("Standard", "$15", "$27", "A phone system for a small team: one number each, a main line, voicemail and texting.", ["Unlimited calling in your country, the US and Canada", "1 local number per person, a company main line", "Auto attendant, call routing, voicemail", "Up to 3 departments, 1 location", "Call recording and spam call blocking"], "Try free for 14 days", "Buy now")}
      {plan_card("Pro", "$25", "$35", "For teams that route calls: hold queues, more departments, more locations, integrations.", ["Everything in Standard", "Hold queues with music and wait announcements", "Up to 25 departments, 10 locations", "Open API, webhooks, CRM integrations", "Quality-of-service reports"], "Try free for 14 days", "Buy now", featured=True, minimum="3 seat minimum")}
      {plan_card("Enterprise", None, None, "For large or multi-site companies with security and compliance needs.", ["Everything in Pro", "Unlimited departments and locations", "Single sign-on and retention policies", "Extensions with site codes", "Dedicated onboarding and support"], "Talk to sales", None, minimum="100 seat minimum")}
    </div>
    <div style="display: flex; gap: 14px; font-size: 12.5px; color: {INK3};"><span>Prices exclude taxes and regulatory fees, added at checkout.</span><span>·</span><span style="color: {ACCI}; font-weight: 600;">Compare every feature</span><span>·</span><span style="color: {ACCI}; font-weight: 600;">International rates</span></div>
  </div>
</div>'''
files["Pricing.dc.html"] = pricing

# ---- 2. Create account ----
body = f'''<div style="display: flex; flex-direction: column; gap: 10px;">{sso("Continue with Google", G)}{sso("Continue with Microsoft", MS)}</div>
<div style="display: flex; align-items: center; gap: 12px; margin: 18px 0; color: {INK4}; font-size: 12px;"><span style="flex: 1 1 auto; height: 1px; background: {LINE};"></span>or with your work email<span style="flex: 1 1 auto; height: 1px; background: {LINE};"></span></div>
<div style="display: flex; flex-direction: column; gap: 14px;">
  {field("Work email", "saurabh@mcmbpo.com", hint="We send a code here to confirm it is yours.")}
  <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px;">{field("First name", "Saurabh")}{field("Last name", "Powar")}</div>
  {field("Company name", "TestersCompany", hint="Shown to the people you invite and on your invoices.")}
  <div style="display: grid; grid-template-columns: 1fr 1.4fr; gap: 14px;">{select("Country", "United States")}{field("Mobile number", "+1 605 971 3935", mono=True)}</div>
  {field("Password", "••••••••••••", hint="At least 12 characters. You will use this to sign in on every device.")}
</div>
<div style="margin-top: 22px;">{btn("Create my account", "primary", "arrow", "width: 100%;")}</div>
<p style="margin: 14px 0 0; font-size: 11.5px; color: {INK4}; line-height: 1.55; text-align: center;">By continuing you agree to the Terms of Service and Privacy Policy. Already have an account? <span style="color: {ACCI}; font-weight: 600;">Log in</span></p>'''
files["CreateAccount.dc.html"] = public_shell("Start your 14-day free trial", "Pro plan · no card needed today · cancel any time. You chose this on the pricing page; you can change it in a moment.", body, step="Account",
    aside=summary_card("Pro · free trial", "3 seats included", "14 days", "$0 today", [("Trial ends", "25 Sep 2026"), ("Then, billed annually", "$25 / user / mo")], "Due today", "$0.00", trial_note="Nothing is charged until you add a card and confirm. We remind you 3 days before the trial ends."))

# ---- 3. Verify ----
boxes = "".join(f'<div style="width: 52px; height: 56px; border: 1px solid {ACC if i<4 else LINE}; border-radius: 10px; display: flex; align-items: center; justify-content: center; font-family: {MONO}; font-size: 22px; font-weight: 600; background: {SURF};">{c}</div>' for i, c in enumerate(["4","8","1","9","",""]))
body = f'''<div style="display: flex; gap: 10px; justify-content: center; margin: 8px 0 18px;">{boxes}</div>
<p style="margin: 0; text-align: center; font-size: 12.5px; color: {INK3};">Sent by text to <span style="font-family: {MONO}; color: {INK};">+1 605 971 3935</span> and by email to <span style="color: {INK};">saurabh@mcmbpo.com</span>. Either code works.</p>
<div style="margin-top: 22px;">{btn("Verify", "primary", "arrow", "width: 100%;")}</div>
<div style="display: flex; justify-content: center; gap: 18px; margin-top: 14px; font-size: 12.5px;"><span style="color: {INK4};">Resend in 0:42</span><span style="color: {ACCI}; font-weight: 600;">Change number</span></div>'''
files["Verify.dc.html"] = public_shell("Enter the 6-digit code", "One code proves the phone and the email are really yours. Both are used to reach you about your account.", body, width=480, step="Verify")

# ---- 4. Plan and seats ----
body = f'''<div style="display: flex; gap: 12px; margin-bottom: 18px;">
  <div style="flex: 1 1 0; padding: 14px 16px; border: 1px solid {LINE}; border-radius: 12px;"><div style="font-size: 12px; color: {INK3};">Standard</div><div style="font-family: {MONO}; font-size: 18px; font-weight: 600;">$15</div><div style="font-size: 11.5px; color: {INK4};">per user / month</div></div>
  <div style="flex: 1 1 0; padding: 14px 16px; border: 2px solid {ACC}; border-radius: 12px; background: {ACCW};"><div style="display: flex; justify-content: space-between;"><span style="font-size: 12px; color: {ACCI}; font-weight: 700;">Pro</span>{tag("Selected", "acc")}</div><div style="font-family: {MONO}; font-size: 18px; font-weight: 600;">$25</div><div style="font-size: 11.5px; color: {ACCI};">per user / month</div></div>
  <div style="flex: 1 1 0; padding: 14px 16px; border: 1px solid {LINE}; border-radius: 12px;"><div style="font-size: 12px; color: {INK3};">Enterprise</div><div style="font-size: 14px; font-weight: 700; padding: 4px 0;">Talk to sales</div><div style="font-size: 11.5px; color: {INK4};">100+ seats</div></div>
</div>
{setrow("Billing cycle", "Annual saves 30%. You can move from monthly to annual later; the difference is pro-rated.", f'<div style="display: flex; align-items: center; justify-content: flex-end; gap: 10px; font-size: 12.5px; font-weight: 600; color: {INK2};"><span>Monthly</span>{toggle(True)}<span>Annual</span></div>')}
{setrow("How many people?", "One seat per person who makes or takes calls. Pro starts at 3. Add more any time; we only charge for seats you have bought.", f'<div style="display: flex; align-items: center; justify-content: flex-end; gap: 10px;"><span style="display: inline-flex; width: 34px; height: 34px; align-items: center; justify-content: center; border-radius: 9px; border: 1px solid {LINE}; font-size: 18px; color: {INK2};">–</span><span style="font-family: {MONO}; font-size: 20px; font-weight: 600; width: 44px; text-align: center;">5</span><span style="display: inline-flex; width: 34px; height: 34px; align-items: center; justify-content: center; border-radius: 9px; background: {ACC}; color: #fff; font-size: 18px;">+</span></div>')}
{setrow("Add-ons", "Optional. Each can be switched on later from Billing.", f'<div style="display: flex; flex-direction: column; gap: 8px; align-items: flex-end; font-size: 12.5px; color: {INK2};"><span style="display: flex; align-items: center; gap: 8px;">Internet fax · $10/mo {toggle(False)}</span><span style="display: flex; align-items: center; gap: 8px;">Toll-free number · $5/mo {toggle(False)}</span></div>', last=True)}
<div style="margin-top: 22px; display: flex; gap: 10px;">{btn("Back", "ghost")}{btn("Continue to payment", "primary", "arrow", "flex: 1 1 auto;")}</div>'''
files["PlanAndSeats.dc.html"] = public_shell("Choose your plan and seats", "You picked Buy now on Pro. Change anything here before you pay; nothing is charged yet.", body, width=640, step="Plan",
    aside=summary_card("Pro", "5 seats", "Annual", "$25 / user / mo", [("5 seats × $25 × 12 months", "$1,500.00"), ("Taxes and fees", "at checkout")], "Subtotal", "$1,500.00"))

# ---- 5. Payment ----
body = f'''<div style="display: flex; gap: 8px; margin-bottom: 16px;"><span style="padding: 8px 14px; border-radius: 9px; background: {ACCW}; color: {ACCI}; font-size: 12.5px; font-weight: 700;">Card</span><span style="padding: 8px 14px; border-radius: 9px; border: 1px solid {LINE}; color: {INK2}; font-size: 12.5px; font-weight: 600;">Bank transfer (annual only)</span><span style="padding: 8px 14px; border-radius: 9px; border: 1px solid {LINE}; color: {INK2}; font-size: 12.5px; font-weight: 600;">Invoice · talk to sales</span></div>
<div style="display: flex; flex-direction: column; gap: 14px;">
  {field("Card number", "4242 4242 4242 4242", mono=True)}
  <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px;">{field("Expiry", "09 / 29", mono=True)}{field("CVC", "•••", mono=True)}{field("Name on card", "Saurabh Powar")}</div>
</div>
<div style="height: 1px; background: {LINE2}; margin: 20px 0;"></div>
<div style="font-size: 13px; font-weight: 700; margin-bottom: 10px;">Billing address</div>
<p style="margin: 0 0 12px; font-size: 12px; color: {INK3}; line-height: 1.5;">Taxes and regulatory fees depend on it. We check the address before the order goes through, and tell you exactly what was wrong if it does not match.</p>
<div style="display: flex; flex-direction: column; gap: 14px;">
  {field("Street address", "2400 S Minnesota Ave, Suite 120")}
  <div style="display: grid; grid-template-columns: 1.4fr 1fr 0.8fr; gap: 14px;">{field("City", "Sioux Falls")}{select("State", "South Dakota")}{field("ZIP", "57105", mono=True)}</div>
  {field("Tax ID (optional)", "", hint="VAT, GST or EIN. Outside the US this takes tax off the invoice where the law allows; inside the US it is printed on the invoice.")}
</div>
<div style="display: flex; align-items: center; gap: 10px; margin-top: 18px; font-size: 12.5px; color: {INK2};"><span style="display: inline-flex; width: 18px; height: 18px; border-radius: 5px; border: 1px solid {ACC}; background: {ACC}; align-items: center; justify-content: center;">{svg("check", "#fff", 12)}</span>Use this as the company's emergency address too. You can change it in setup.</div>
<div style="margin-top: 22px; display: flex; gap: 10px;">{btn("Back", "ghost")}{btn("Review order", "primary", "arrow", "flex: 1 1 auto;")}</div>
<p style="margin: 12px 0 0; font-size: 11.5px; color: {INK4}; text-align: center;">Card details go straight to our payment provider. We never see or store the number.</p>'''
files["Payment.dc.html"] = public_shell("Payment", "Nothing is charged until you confirm on the next screen.", body, width=640, step="Payment",
    aside=summary_card("Pro", "5 seats", "Annual", "$25 / user / mo", [("5 seats × $25 × 12 months", "$1,500.00"), ("Sales tax (SD, 6.2%)", "$93.00"), ("Regulatory recovery fee", "$18.00")], "Total today", "$1,611.00"))

# ---- 6. Review order ----
line = lambda k, v, strong=False: f'<div style="display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid {LINE2}; font-size: 13px; {"font-weight: 700;" if strong else ""}"><span style="color: {INK2 if not strong else INK};">{k}</span><span style="font-family: {MONO};">{v}</span></div>'
body = f'''<div style="border: 1px solid {LINE}; border-radius: 12px; padding: 4px 16px; margin-bottom: 16px;">
  {line("Pro · 5 seats · annual", "$1,500.00")}{line("Sales tax (South Dakota, 6.2%)", "$93.00")}{line("Regulatory recovery fee", "$18.00")}{line("Total charged today", "$1,611.00", True)}
  <div style="display: flex; justify-content: space-between; padding: 10px 0; font-size: 12.5px; color: {INK3};"><span>Renews 11 Sep 2027 at the same price unless you change the plan</span><span></span></div>
</div>
<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-bottom: 18px;">
  <div style="padding: 12px 14px; border: 1px solid {LINE}; border-radius: 12px;"><div style="font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: {INK4};">Paying with</div><div style="margin-top: 4px; font-size: 13px;">Visa ending 4242 · <span style="color: {ACCI}; font-weight: 600;">Change</span></div></div>
  <div style="padding: 12px 14px; border: 1px solid {LINE}; border-radius: 12px;"><div style="font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: {INK4};">Billed to</div><div style="margin-top: 4px; font-size: 13px;">TestersCompany, Sioux Falls SD 57105 · <span style="color: {ACCI}; font-weight: 600;">Change</span></div></div>
</div>
<div style="display: flex; align-items: flex-start; gap: 10px; font-size: 12.5px; color: {INK2}; line-height: 1.5;"><span style="display: inline-flex; width: 18px; height: 18px; border-radius: 5px; border: 1px solid {ACC}; background: {ACC}; align-items: center; justify-content: center; flex: 0 0 auto; margin-top: 1px;">{svg("check", "#fff", 12)}</span><span>I agree to the Terms of Service and the no-refund rule on annual plans. Seats can be added at any time and are pro-rated.</span></div>
<div style="margin-top: 22px; display: flex; gap: 10px;">{btn("Back", "ghost")}{btn("Place order · $1,611.00", "primary", "arrow", "flex: 1 1 auto;")}</div>'''
files["ReviewOrder.dc.html"] = public_shell("Review and confirm", "Read it once. This is the one click that charges the card.", body, width=640, step="Payment")

# ---- 7. Creating your workspace ----
prog = lambda label, state: f'<div style="display: flex; align-items: center; gap: 12px; padding: 12px 0; border-bottom: 1px solid {LINE2};"><span style="display: inline-flex; width: 26px; height: 26px; align-items: center; justify-content: center; border-radius: 13px; background: {LIVEW if state=="done" else (ACCW if state=="busy" else LINE2)};">{svg("check", LIVE, 14) if state=="done" else (svg("clock", ACCI, 14) if state=="busy" else svg("circle", INK4, 14))}</span><span style="flex: 1 1 auto; font-size: 13px; font-weight: {600 if state!="todo" else 500}; color: {INK if state!="todo" else INK3};">{label}</span><span style="font-size: 12px; color: {INK4};">{ {"done": "Done", "busy": "In progress…", "todo": ""}[state] }</span></div>'
body = f'''<div style="display: flex; align-items: center; gap: 14px; padding: 14px 16px; border-radius: 12px; background: {ACCW}; color: {ACCI}; margin-bottom: 16px; font-size: 13px; font-weight: 600;"><span style="width: 10px; height: 10px; border-radius: 5px; background: {ACC};"></span>Payment received. Building your workspace, about 40 seconds.</div>
<div style="padding: 0 4px;">{prog("Account and sign-in created", "done")}{prog("Company workspace created", "busy")}{prog("Main line number reserved", "todo")}{prog("Your direct number reserved", "todo")}{prog("Emergency address registered", "todo")}</div>
<p style="margin: 18px 0 0; font-size: 12.5px; color: {INK3}; line-height: 1.55;">If any step fails we retry it three times and then email you with the exact step that stopped, so you are never left with a half-made account. Your card is only charged once.</p>
<div style="margin-top: 22px;">{btn("Continue when ready", "ghost", None, "width: 100%; opacity: 0.6;")}</div>'''
files["CreatingWorkspace.dc.html"] = public_shell("Setting things up", "This is the step that makes your company real on the phone network.", body, width=560, step="Number")

# ---- 8. Main number ----
body = f'''<div style="display: flex; gap: 12px; align-items: flex-end; margin-bottom: 14px;">{select("Country", "United States", width="180px")}{field("City or area code", "Sioux Falls · 605", width="100%")}{btn("Search", "ghost", "search")}</div>
<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px;">
  <div style="padding: 14px; border: 2px solid {ACC}; border-radius: 12px; background: {ACCW}; font-family: {MONO}; font-weight: 600; font-size: 15px;">+1 605 971 3935<div style="margin-top: 4px; font-family: 'Plus Jakarta Sans', sans-serif; font-weight: 500; font-size: 11.5px; color: {ACCI};">Selected · included in your plan</div></div>
  <div style="padding: 14px; border: 1px solid {LINE}; border-radius: 12px; font-family: {MONO}; font-weight: 600; font-size: 15px;">+1 605 971 4402<div style="margin-top: 4px; font-family: 'Plus Jakarta Sans', sans-serif; font-weight: 500; font-size: 11.5px; color: {INK3};">Included</div></div>
  <div style="padding: 14px; border: 1px solid {LINE}; border-radius: 12px; font-family: {MONO}; font-weight: 600; font-size: 15px;">+1 605 971 5518<div style="margin-top: 4px; font-family: 'Plus Jakarta Sans', sans-serif; font-weight: 500; font-size: 11.5px; color: {INK3};">Included</div></div>
  <div style="padding: 14px; border: 1px solid {LINE}; border-radius: 12px; font-family: {MONO}; font-weight: 600; font-size: 15px;">+1 605 971 6077<div style="margin-top: 4px; font-family: 'Plus Jakarta Sans', sans-serif; font-weight: 500; font-size: 11.5px; color: {INK3};">Included</div></div>
</div>
<div style="display: flex; gap: 12px; margin-top: 16px; padding: 12px 14px; border: 1px dashed {LINE}; border-radius: 12px; font-size: 12.5px; color: {INK2}; line-height: 1.5;">{svg("hash", INK3)}<span>We also reserved <span style="font-family: {MONO}; font-weight: 600;">+1 605 971 7710</span> as your own direct number. Everyone you invite gets one too, from the same area.</span></div>
<p style="margin: 14px 0 0; font-size: 12px; color: {INK3};">Already have a business number? Keep it: you can port it in from Admin › Numbers, and this one carries you until the port completes.</p>
<div style="margin-top: 22px;">{btn("Use this number and finish", "primary", "arrow", "width: 100%;")}</div>'''
files["MainNumber.dc.html"] = public_shell("Choose your main number", "The number your customers will call. Pick a local one now; the rest of setup takes it from here.", body, width=600, step="Number")

# ---- 9. Ready ----
body = f'''<div style="display: flex; flex-direction: column; align-items: center; text-align: center; gap: 10px; padding: 8px 0 18px;">
  <span style="display: inline-flex; width: 56px; height: 56px; align-items: center; justify-content: center; border-radius: 28px; background: {LIVEW};">{svg("check", LIVE, 28)}</span>
  <div style="font-size: 13px; color: {INK3};">Your main line</div>
  <div style="font-family: {MONO}; font-size: 30px; font-weight: 600; letter-spacing: -0.01em;">+1 605 971 3935</div>
  <div style="font-size: 12.5px; color: {INK3};">Your direct number is <span style="font-family: {MONO}; color: {INK};">+1 605 971 7710</span>. Both are live now.</div>
</div>
<div style="border: 1px solid {LINE}; border-radius: 12px; padding: 4px 16px;">
  {line("Pro · 5 seats · annual", "Paid")}{line("Receipt and invoice", "Emailed")}{line("Sign-in", "saurabh@mcmbpo.com")}
</div>
<div style="margin-top: 22px; display: flex; flex-direction: column; gap: 10px;">{btn("Set up my company (about 15 minutes)", "primary", "arrow", "width: 100%;")}{btn("Skip setup, take me to the app", "ghost", None, "width: 100%;")}</div>
<p style="margin: 14px 0 0; font-size: 12px; color: {INK4}; text-align: center; line-height: 1.5;">Skipping is fine: calls to your main line ring you until you set up hours and a team.</p>'''
files["Ready.dc.html"] = public_shell("You are on the phone network", "Everything a call needs exists. Setup adds your team, your hours and what happens when nobody answers.", body, width=560)

# ---- 10. Trial: in-app banner + upgrade sheet ----
body = f'''<div style="width: 1440px; min-height: 980px; background: #eef1f8; display: flex; flex-direction: column;">
  <div style="display: flex; align-items: center; justify-content: space-between; height: 44px; padding: 0 24px; background: {WARNW}; color: {WARN}; font-size: 13px; font-weight: 600;"><span style="display: flex; align-items: center; gap: 8px;">{svg("clock", WARN)}Your free trial ends in 3 days · 2 of 3 trial seats in use · no card on file</span><span style="display: flex; gap: 8px;">{btn("Add payment and keep everything", "primary", None, "height: 32px; padding: 0 14px; font-size: 12.5px;")}{btn("Compare plans", "ghost", None, "height: 32px; padding: 0 14px; font-size: 12.5px;")}</span></div>
  <div style="display: flex; align-items: center; justify-content: space-between; height: 56px; padding: 0 24px; background: {SURF}; border-bottom: 1px solid {LINE};"><div style="display: flex; align-items: center; gap: 10px;"><span style="font-weight: 800; letter-spacing: -0.03em; font-size: 18px;">MCM</span><span style="color: {INK4}; font-size: 12px;">Dashboard</span></div><span style="font-size: 12.5px; color: {INK2};">Saurabh Powar · TestersCompany</span></div>
  <div style="flex: 1 1 auto; display: flex; justify-content: center; align-items: flex-start; padding: 40px;">
    <div style="width: 640px; background: {SURF}; border: 1px solid {LINE}; border-radius: 18px; padding: 28px 32px 32px; box-shadow: {SHADOW};">
      <h1 style="margin: 0; font-size: 23px; font-weight: 800; letter-spacing: -0.035em;">Keep TestersCompany on the phone network</h1>
      <p style="margin: 6px 0 22px; font-size: 13px; color: {INK3}; line-height: 1.55;">On 25 Sep your trial ends. Add a card now and nothing changes: same numbers, same people, same settings. Your first charge is on that date, not today.</p>
      <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-bottom: 18px;">
        <div style="padding: 16px; border: 2px solid {ACC}; border-radius: 12px; background: {ACCW};"><div style="display: flex; justify-content: space-between;"><span style="font-weight: 800;">Pro</span>{tag("Your trial plan", "acc")}</div><div style="font-family: {MONO}; font-size: 20px; font-weight: 600; margin-top: 6px;">$25 <span style="font-family: 'Plus Jakarta Sans', sans-serif; font-size: 12px; font-weight: 500; color: {ACCI};">/ user / mo, annual</span></div><div style="font-size: 12px; color: {ACCI}; margin-top: 4px;">3 seats · $75 / month</div></div>
        <div style="padding: 16px; border: 1px solid {LINE}; border-radius: 12px;"><div style="font-weight: 800;">Standard</div><div style="font-family: {MONO}; font-size: 20px; font-weight: 600; margin-top: 6px;">$15 <span style="font-family: 'Plus Jakarta Sans', sans-serif; font-size: 12px; font-weight: 500; color: {INK3};">/ user / mo, annual</span></div><div style="font-size: 12px; color: {WARN}; margin-top: 4px;">Loses your hold queue and 2 of your 4 departments</div></div>
      </div>
      <div style="border: 1px solid {LINE}; border-radius: 12px; padding: 4px 16px; margin-bottom: 18px;">{line("What you keep", "Numbers, people, call flows, recordings")}{line("What happens if you do nothing", "Calls stop on 25 Sep; data kept 30 days")}</div>
      <div style="display: flex; gap: 10px;">{btn("Add a card", "primary", "arrow", "flex: 1 1 auto;")}{btn("Remind me later", "ghost")}</div>
    </div>
  </div>
</div>'''
files["TrialEnding.dc.html"] = body

# ---- 11. Payment failed ----
body = f'''<div style="display: flex; align-items: flex-start; gap: 12px; padding: 14px 16px; border-radius: 12px; background: {CRITW}; color: {CRIT}; margin-bottom: 18px; font-size: 13px; line-height: 1.5;">{svg("warn", CRIT, 18)}<span><strong>Your bank declined the card</strong> (code: insufficient funds). Nothing was charged and nothing was created. Your details below are kept.</span></div>
<div style="display: flex; flex-direction: column; gap: 14px;">{field("Card number", "4242 4242 4242 4242", mono=True)}<div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px;">{field("Expiry", "09 / 29", mono=True)}{field("CVC", "•••", mono=True)}{field("Name on card", "Saurabh Powar")}</div></div>
<div style="margin-top: 22px; display: flex; gap: 10px;">{btn("Try another card", "primary", "arrow", "flex: 1 1 auto;")}{btn("Start a free trial instead", "ghost")}</div>
<p style="margin: 14px 0 0; font-size: 12px; color: {INK3}; text-align: center; line-height: 1.5;">The reason shown is the one the bank gave us, word for word. An address problem says "address", a card problem says "card".</p>'''
files["PaymentFailed.dc.html"] = public_shell("That payment did not go through", "Every failure says what actually happened, so you can fix the right thing.", body, width=600, step="Payment",
    aside=summary_card("Pro", "5 seats", "Annual", "$25 / user / mo", [("Subtotal", "$1,500.00"), ("Taxes and fees", "$111.00")], "Total", "$1,611.00"))

SIGNUP_ORDER = ["Pricing.dc.html", "CreateAccount.dc.html", "Verify.dc.html", "PlanAndSeats.dc.html", "Payment.dc.html", "ReviewOrder.dc.html", "CreatingWorkspace.dc.html", "MainNumber.dc.html", "Ready.dc.html", "TrialEnding.dc.html", "PaymentFailed.dc.html"]
SIGNUP_TITLES = {"Pricing.dc.html": "A · Pricing", "CreateAccount.dc.html": "B · Create account", "Verify.dc.html": "C · Verify", "PlanAndSeats.dc.html": "D · Plan and seats (Buy now)", "Payment.dc.html": "E · Payment", "ReviewOrder.dc.html": "F · Review order", "CreatingWorkspace.dc.html": "G · Creating workspace", "MainNumber.dc.html": "H · Main number", "Ready.dc.html": "I · Ready", "TrialEnding.dc.html": "J · Trial ending (in app)", "PaymentFailed.dc.html": "K · Payment failed"}
SIGNUP_NOTES = {
    "Pricing.dc.html": "Dialpad pricing shape: product tabs, monthly/annual toggle, per-user price, seat minimums (Standard 1, Pro 3, Enterprise 100), two buttons per plan: Try free (14 days) and Buy now. Ours today: Monthly/Annually and Buy now/Try free per plan, already the same shape.",
    "CreateAccount.dc.html": "Dialpad: sign up with Google, Office 365 or email; 14-day trial. Difference we keep on purpose: NO card for a trial (Dialpad asks for one). Password set here, not emailed afterwards as ours does today.",
    "Verify.dc.html": "Ours today: OTP dialog after the contact form. Kept, made a step of its own, and the code is accepted from SMS or email so a wrong mobile does not block the whole signup.",
    "PlanAndSeats.dc.html": "Buy now path only (a trial skips D, E, F). Ours today asks 'How many phone lines you require?' on the checkout page. Here the seat count, cycle and add-ons sit before payment, with the plan's minimum enforced in the stepper.",
    "Payment.dc.html": "Card via the payment provider, billing address for tax. Ours today: the tax step rewrites every error as 'Invalid address details'. Here the address is checked separately and the real reason is shown (see K).",
    "ReviewOrder.dc.html": "Dialpad/industry: one explicit confirm with tax, fees, renewal date and the no-refund rule for annual plans stated before the click.",
    "CreatingWorkspace.dc.html": "Ours today: the tenant database is only created as a side effect of buying a number, silently. Here it is a visible step with three retries and an honest failure email; the card is charged once.",
    "MainNumber.dc.html": "Dialpad creates a main line AND a direct number at signup. Ours today: 'Choose a main number for your account' after payment. Kept, plus the automatic direct number for the signer-up.",
    "Ready.dc.html": "Hands over to the setup checklist (page 2). Skipping is allowed and honest: the main line rings the owner until routing is set.",
    "TrialEnding.dc.html": "Dialpad: upgrade from Billing Summary; reminders before trial end; pro-rated changes later. Shown here as the in-app banner plus the keep-everything sheet, with the downgrade consequences spelled out.",
    "PaymentFailed.dc.html": "The bank's real decline reason, verbatim, and a way out (trial instead). Fixes the masked-422 signup bug we found on 4 Sep.",
}

exec(open("signup_extra.py").read())

if __name__ == "__main__":
    for name, html in ONBOARD_FILES.items():
        open(name, "w").write(HEAD + html + "\n" + TAIL)
    for name, html in files.items():
        open(name, "w").write(HEAD + html + "\n" + TAIL)
    b1, a1 = layout(SIGNUP_ORDER, SIGNUP_TITLES, SIGNUP_NOTES, "page-1")
    for b in b1:
        if b["file"] == "MobileCreateAccount.dc.html": b["w"], b["h"] = 390, 844
    b2, a2 = layout(ONBOARD_ORDER, ONBOARD_TITLES, ONBOARD_NOTES, "page-2", heights={"Main.dc.html": 900})
    canvas = {"pages": [{"id": "page-1", "name": "Sign-up and purchase"}, {"id": "page-2", "name": "Company onboarding"}],
              "artboards": b1 + b2, "annotations": a1 + a2, "launch": {"view": "canvas", "page": "page-1"}}
    json.dump(canvas, open("canvas.json", "w"), indent=2)
    print("written", len(files) + len(ONBOARD_FILES), "artboards")
