# -*- coding: utf-8 -*-
"""Billing & rate card - every chargeable line across the three vendors.

Every price carries its source and its capture date. All web prices captured
2026-09-08 from:
  www.dialpad.com/pricing/  and  www.dialpad.com/rates/
  www.five9.com/pricing
  help.mypurecloud.com/articles/genesys-cloud-fair-use-policy/ (modified
  2026-08-31), .../resource-usage-on-your-invoice/, .../genesys-cloud-data-
  storage-allocation/, .../your-genesys-cloud-invoice-explained/

The brief said "Genesys pricing = NOT PUBLISHED". That is true of SEAT prices
and false of USAGE rates: Genesys publishes overage rates for seven metered
capabilities in nine currencies, which is more usage-rate transparency than
either of the other two vendors offers. A Genesys column is therefore included.
"""

SHEET = "Billing & rate card"

COLUMNS = [
    ("A", "Item", 34),
    ("B", "Pricing model", 26),
    ("C", "Dialpad price + plan (2026-09-08)", 54),
    ("D", "Five9 price (2026-09-08)", 42),
    ("E", "Genesys published rate (2026-09-08)", 54),
    ("F", "How usage is measured & rated", 54),
    ("G", "Taxes / fees", 40),
    ("H", "Overage", 44),
    ("I", "Proration", 34),
    ("J", "Source + date", 46),
]

NP = "NOT PUBLISHED"

ROWS = [
    [
        "UC seat (Connect / Communicate)",
        "per-seat licence",
        "Connect Standard $15 annual / $27 monthly; Pro $25 / $35; Enterprise "
        "\"Talk to sales\". Seat minimums 1 | 3 | 100. Office maximums 1 | 10 | "
        "Unlimited.",
        "n/a - Five9 does not sell a UC tier",
        "Communicate tier exists; price " + NP + ". Carries fair-use "
        "allocations: BYOC 1,000 min, storage 5 GB, IVR 500 min, API 10,000 "
        "requests, transcription 100 min per seat per month (Named).",
        "Per named user per month.",
        "Dialpad: \"Prices shown exclude applicable taxes, regulatory fees, and "
        "surcharges which will be added at checkout.\" \"* Set up fees apply.\"",
        "n/a for the seat itself.",
        "Dialpad: upgrade mid-cycle is pro-rated, both monthly and annual. "
        "Basis " + NP + ".",
        "dialpad.com/pricing 2026-09-08; Genesys fair use policy 2026-08-31",
    ],
    [
        "Contact-centre seat",
        "per-seat licence (named or concurrent)",
        "Support Essentials $80 annual / $95 monthly; Advanced $115 / $135; "
        "Premium $150 / $170. Per NAMED user.",
        "Digital $119; Core $159 per CONCURRENT seat monthly. Plus, Pro, "
        "Enterprise \"Contact Sales\". Minimum 50 seats.",
        "CX 1 / CX 2 / CX 3 / CX 4 tiers; prices " + NP + ". Allocations per "
        "seat per month (Named): storage 17.5/25/32.5/42.5 GB; IVR "
        "1,750/2,500/3,250/4,250 min; API 75k/110k/140k/180k requests; "
        "transcription 100/100/1,500/3,000 min.",
        "Dialpad per named user; Five9 per concurrent user; Genesys per "
        "billable user of each licence type.",
        "As above. Dialpad adds a per-user monthly Compliance and "
        "Administrative Cost Recovery Fee and a $0.99 E911 fee.",
        "n/a for the seat.",
        "Five9 " + NP + ". Genesys: billed for at least the committed amount, "
        "excess at on-demand rate.",
        "dialpad.com/pricing; five9.com/pricing; Genesys fair use policy - all "
        "2026-09-08",
    ],
    [
        "Sales dialer seat",
        "per-seat licence",
        "Sell Essentials $39 annual / $49 monthly; Advanced $95 / $110; Premium "
        "$150 / $170.",
        "Included - VCC seat footnote lists \"dialer\".",
        "Outbound dialing campaigns add-on. Allocation 15,000 call attempts per "
        "named user per month; overage $0.0050 per attempt USD. PROGRAMME "
        "DEFERRED - \"will not take effect on August 17, 2026 as previously "
        "announced.\"",
        "Per seat; Genesys's deferred meter counts ATTEMPTS including busy, no "
        "answer, answering machine and network failure.",
        "As contact-centre seat.",
        "Genesys (deferred): $0.0050/attempt USD; 0.0055 CAD, 0.0065 AUD, "
        "0.0070 NZD, 0.0035 GBP, 0.0040 EUR, 0.0200 BRL, 0.6000 JPY, 0.0710 "
        "ZAR. Invoice code GC-170-NV-OUTCALLOVER.",
        NP,
        "dialpad.com/pricing; five9.com/pricing; Genesys fair use policy - all "
        "2026-09-08",
    ],
    [
        "Domestic voice minutes",
        "metered or included",
        "Connect: unlimited within billing country, US and Canada. Support and "
        "Sell: \"$0.01/min for inbound calls, $0.02/min for outbound calls... "
        "within the United States and Canada.\"",
        NP + " - \"usage-based pricing may apply\"",
        "BYOC Cloud trunk minutes: $0.00120/min USD (0.00132 CAD, 0.00156 AUD, "
        "0.00168 NZD, 0.00084 GBP, 0.00096 EUR, 0.00360 BRL, 0.14400 JPY, "
        "0.01704 ZAR). Allocation 1,000-5,000 min per seat by tier.",
        "Dialpad: \"billed per minute\", whole-minute rounding. Genesys: "
        "\"based on 1/10th of a minute (6 second) intervals, and rounded up to "
        "the nearest 1/10th of a minute\"; the 6-second rate is $0.00012.",
        "USF, TRS, CRF, E911 and state/local taxes on top (Dialpad).",
        "Genesys: billed monthly in arrears above allocation.",
        "n/a - usage.",
        "dialpad.com/rates + call-rate FAQs; Genesys fair use policy - all "
        "2026-09-08",
    ],
    [
        "Toll-free inbound minutes",
        "metered, all plans",
        "Implied $0.02/min US: \"Toll-free numbers are billed by the minute "
        "(not by the second)... hangs up quickly, that might result in a $0.02 "
        "charge... 62 seconds, the charge would be $0.04.\" Billed \"for Users "
        "on all plan types.\"",
        NP + " - reported via Inbound Toll-Free Cost with \"Bill time "
        "(rounded)\"",
        NP + " - \"Toll-Free Calling Service\" is a named invoice line under "
        "Telco usage charges.",
        "Dialpad: whole minutes, rounded up, so a 62-second call bills 2 "
        "minutes.",
        "As domestic.",
        "n/a.",
        "n/a - usage.",
        "help.dialpad.com/docs/call-rate-faqs; Five9 report catalog; Genesys "
        "invoice article - all 2026-09-08",
    ],
    [
        "International minutes",
        "metered per destination",
        "Public per-country rate table with a currency selector (USD, CAD, AUD, "
        "GBP, NZD, EUR). Per-country figures render client-side and were NOT "
        "CAPTURED. A \"Global Unlimited Calling\" add-on publishes a \"Public "
        "Rate ($USD/minute)\" column per country.",
        NP,
        NP + " - \"Inbound and Outbound Calling Service\" and \"Call "
        "Surcharges\" are named invoice lines.",
        "Per minute per destination prefix.",
        "As domestic.",
        "n/a.",
        "n/a - usage.",
        "dialpad.com/rates 2026-09-08",
    ],
    [
        "SMS / MMS",
        "metered per segment",
        "Connect: first 250 outbound US SMS/month free, then $0.008/message. "
        "Support and Sell: $0.008/message inbound AND outbound in US and "
        "Canada. Dialpad-to-Dialpad unlimited. 1500 char limit, 160 per page, "
        "63 per page with emoji or special characters.",
        "Included as a channel; \"SMS usage charges apply\" - rate " + NP,
        "BYO SMS/MMS overage $0.00200/message USD (0.00220 CAD, 0.00260 AUD, "
        "0.00280 NZD, 0.00140 GBP, 0.00160 EUR, 0.00800 BRL, 0.24000 JPY, "
        "0.02840 ZAR). ~300 messages per seat per month on CX 2 Named.",
        "SEGMENTS, not messages. Genesys: \"SMS exceeding the supported "
        "character limit (160 for GSM, 70 for Unicode) are split into segments "
        "for delivery. Each SMS segment counts separately.\" MMS: \"each image "
        "counts separately.\"",
        "Dialpad: SMS brand registration and campaign registration fees, "
        "one-time setup plus monthly recurring, amounts varying by campaign "
        "type.",
        "Genesys invoice code GC-170-NV-BYOSMSOVER.",
        "n/a - usage.",
        "dialpad.com/rates; Genesys fair use policy; five9.com/pricing - all "
        "2026-09-08",
    ],
    [
        "Recording / data storage",
        "metered per GB",
        NP + " - \"additional storage and archival options are available for a "
        "fee\"",
        NP + " - \"Reach out to your Five9 account manager or sales team.\"",
        "$0.25/GB/month USD over allocation (0.275 CAD, 0.325 AUD, 0.35 NZD, "
        "0.175 GBP, 0.20 EUR, 1.00 BRL, 30 JPY, 3.55 ZAR). Allocation 5-42.5 GB "
        "per seat by tier. CONTRADICTION: the invoice article instead quotes "
        "\"Recording storage: $0.0030 per GB per day\" (~$0.09/GB/month).",
        "GB held per month against a pooled per-seat allocation. \"Genesys "
        "excludes archived recordings from this calculation.\"",
        "n/a.",
        "Genesys: billed per GB over allocation monthly in arrears.",
        "n/a - usage.",
        "Genesys fair use policy + data storage allocation + invoice article; "
        "Dialpad retention policy; Five9 retention FAQ - all 2026-09-08",
    ],
    [
        "Extended retention / access window",
        "add-on",
        NP + ". \"Essential and Advanced users have a 45-day access window, "
        "while Premium users can access their data for up to a year. Users on "
        "any of these plans can extend access by purchasing a longer retention "
        "period.\"",
        NP,
        "Not sold as a product; the cost appears as storage volume.",
        "Per term.",
        "n/a.",
        "n/a.",
        NP,
        "help.dialpad.com/docs/data-retention-policy 2026-09-08",
    ],
    [
        "AI / transcription",
        "per minute, per seat, or per session",
        "AI Agent: \"Essential tier: starts at $200/mo for 500 sessions; "
        "Advanced tier: 2k sessions/mo included; Platinum tier: 5k session/mo "
        "included\" ($0.40/session at entry). Billable only when \"the AI "
        "retrieves information or executes a real action\". Transcription "
        "included on all tiers.",
        "\"AI: 3000 minutes per bundled seat + usage\" on every bundle. Usage "
        "rate " + NP + ".",
        "Voice transcription overage $0.01/min USD (0.011 CAD, 0.013 AUD, 0.014 "
        "NZD, 0.007 GBP, 0.008 EUR, 0.04 BRL, 1.20 JPY, 0.14 ZAR). Allocations "
        "100-3,000 min per seat by tier, plus WEM +1,400, Agent Assist +1,500, "
        "Agent Copilot +1,500, STA +1,400. CONTRADICTION: the invoice article "
        "quotes STT $0.0060/min and TTS standard $0.0080/min.",
        "Dialpad meters billable SESSIONS on an outcome test; Five9 and Genesys "
        "meter minutes.",
        "n/a.",
        "Genesys per minute over allocation, monthly in arrears.",
        "n/a - usage.",
        "dialpad.com/pricing; five9.com/pricing; Genesys fair use policy + "
        "invoice article - all 2026-09-08",
    ],
    [
        "API requests",
        "metered per request (Genesys only)",
        "Not metered. API access is a PLAN feature: \"Open APIs & webhooks\" "
        "blank on Connect Standard, present on Pro and Enterprise. Rate limit "
        "20 req/s per company.",
        "Not metered. Rate limit 5 rps per user, max 5 parallel users.",
        "$0.0001/request USD (0.00011 CAD, 0.00013 AUD, 0.00014 NZD, 0.00007 "
        "GBP, 0.00008 EUR, 0.0004 BRL, 0.012 JPY, 0.00142 ZAR). Allocation "
        "10,000-180,000 requests per seat per month.",
        "Per request, monthly, in arrears. Worked example: 505,992 requests "
        "against 182,000 allowance = 323,992 x $0.0001 = $32.40.",
        "n/a.",
        "Genesys only.",
        "n/a - usage.",
        "developers.dialpad.com/docs/rate-limits; Five9 API rate limiting; "
        "Genesys fair use policy + invoice article - all 2026-09-08",
    ],
    [
        "Basic routing / IVR minutes",
        "metered per minute (Genesys only)",
        "Not metered. Multi-level auto attendant included on every Connect "
        "tier.",
        "Not metered. IVR listed inside the VCC seat.",
        "$0.01/min USD over allocation (0.011 CAD, 0.013 AUD, 0.014 NZD, 0.007 "
        "GBP, 0.008 EUR, 0.04 BRL, 1.00 JPY, 0.14 ZAR). Allocation 500-4,250 "
        "min per seat by tier.",
        "\"A session timer... starts at the IVR flow initiation and ends at the "
        "end of IVR flow execution... measures each IVR session to the "
        "millisecond.\" \"In-queue call flows are not part of basic routing / "
        "IVR and do not count.\" \"Unused minutes do not carry over.\"",
        "n/a.",
        "Genesys only.",
        "n/a - usage.",
        "Genesys fair use policy 2026-08-31, captured 2026-09-08",
    ],
    [
        "Additional local numbers",
        "monthly rental",
        NP + ". Entitlement: 1 local number per user on all Connect tiers; "
        "\"Additional numbers (individuals)\" only on Pro and Enterprise.",
        NP,
        NP + ". \"Number Setup Charges\" is a named invoice line.",
        "Per number per month.",
        "E911 fee attaches per line able to dial out (Dialpad $0.99).",
        "n/a.",
        NP,
        "dialpad.com/pricing; Genesys invoice article - 2026-09-08",
    ],
    [
        "Toll-free numbers",
        "monthly rental + per-minute",
        "Rental " + NP + "; toll-free support listed on all Connect tiers. "
        "Per-minute as above.",
        NP,
        NP,
        "Rental per month; minutes per whole minute (Dialpad).",
        "As voice.",
        "n/a.",
        NP,
        "dialpad.com/pricing + call-rate FAQs 2026-09-08",
    ],
    [
        "Porting fees",
        "one-off per request + per number",
        "PUBLISHED per country and number type. Examples: Canada geographic "
        "$0.00/$0.00, toll-free $0.00/$5.00; Puerto Rico $0.00 request, "
        "$2.00/$5.00 per number; Panama toll-free $6.00/number; Austria $33.50 "
        "request + $25.50 geo / $47.00 toll-free per number; Belgium toll-free "
        "$121.50/request; Czech Republic $28.50/$25.00 request + $37.50/number; "
        "Peru $10.88 geo / $58.00 toll-free per number. Lead times 3-45 "
        "business days.",
        NP,
        NP + " - \"Number Setup Charges\" only.",
        "One-off per port request and per number ported.",
        "n/a.",
        "n/a.",
        "n/a.",
        "help.dialpad.com/docs/international-porting-requirements-and-fees "
        "2026-09-08",
    ],
    [
        "E911 regulatory recovery fee",
        "per user per month",
        "$0.99. \"charged for each line of Dialpad.com services that have the "
        "ability to place outbound calls. The E911 charge is per month, per "
        "User. If your account is billed annually you will be charged for 12 "
        "months at the time of purchase.\"",
        NP + " - Five9 Emergency Services is a named product area.",
        NP + " - emergency dialling and ELIN are documented capabilities.",
        "Per line able to place outbound calls, per month.",
        "This IS a fee. Taxable in some jurisdictions.",
        "n/a.",
        "Front-loaded 12 months on annual billing.",
        "help.dialpad.com/docs/view-your-dialpad-billing-summary 2026-09-08",
    ],
    [
        "Regulatory recovery and compliance fees",
        "per user per month / pass-through",
        "Published taxonomy: Federal Universal Service Fund (\"The FCC sets the "
        "applicable USF rate on a quarterly basis\"); Federal Cost Recovery Fee "
        "(TRS Fund); Compliance and Administrative Cost Recovery Fee (\"billed "
        "per month, per User\"); E911 Regulatory Recovery Fee $0.99; State and "
        "Local Taxes; Canadian GST/HST. Amounts other than E911 " + NP + ".",
        NP,
        "\"Taxes and fees include federal, state, and local taxes and fees\" - "
        "named as an invoice section, taxonomy " + NP + ".",
        "Per user per month or as a percentage; USF varies quarterly. Basis: "
        "\"based on your Company's billing address.\"",
        "This row IS the fee stack.",
        "n/a.",
        "Annual accounts pay 12 months up front.",
        "help.dialpad.com/docs/view-your-dialpad-billing-summary; Genesys "
        "invoice article - 2026-09-08",
    ],
    [
        "SMS brand and campaign registration",
        "one-off setup + monthly recurring",
        "\"Brand registration fees apply for every brand application. Costs "
        "will vary depending on your brand, you may see charges for Brand "
        "Registration and/or Brand Vetting.\" \"You will have a one-time setup "
        "fee for your Campaign registration, with monthly recurring fees that "
        "vary depending on your type of messaging campaign.\" Amounts " + NP,
        NP,
        NP,
        "Per brand application and per campaign registration.",
        "Appears under Taxes and fees on the Dialpad invoice.",
        "n/a.",
        "n/a.",
        "help.dialpad.com/docs/view-your-dialpad-billing-summary 2026-09-08",
    ],
    [
        "BI / analytics add-on",
        "add-on licence",
        "Dialpad BI: \"a paid add-on feature\" with a 1-month free trial. Price "
        + NP + ". On cancellation \"all existing saved/scheduled reports will "
        "be removed from the system.\"",
        "Five9 Analytics, Aceyus Vue, Aceyus Vue Dashboards - all \"Advanced "
        "Analytics Add Ons\", prices " + NP,
        "Analytics add-on (A3S): Snowflake warehouse, Kibana real-time, Power "
        "BI/Tableau templates, \"deploy in 1-2 weeks\". Price " + NP,
        "Per term.",
        "n/a.",
        "n/a.",
        NP,
        "dialpad BI articles; five9.com/pricing; Genesys A3S overview - all "
        "2026-09-08",
    ],
    [
        "Quality management / WEM add-on",
        "add-on licence, per seat",
        "AI Scorecards, AI CSAT and Dialpad WFM each \"Optional Add-on\" at "
        "some tier, included at higher tiers. Scorecard dispute management "
        "needs Premium AND the Scorecard add-on. Prices " + NP,
        "\"WEM offered on a named-basis. When named seats required exceeds "
        "concurrent seats sold, additional sold as add-ons. Vendor choice: "
        "Five9 or existing WEM partners Verint (VCS) or Calabrio.\" Price "
        + NP,
        "Requires \"Genesys Cloud CX 1 WEM Add-on II, Genesys Cloud CX 2, "
        "Genesys Cloud CX 3, or Genesys Cloud CX 4 license\". Price " + NP + ". "
        "WEM add-on carries +1,400 transcription minutes per seat.",
        "Per seat per month; Five9 on a NAMED basis against concurrent VCC "
        "seats - the most likely source of an unexpected invoice line.",
        "n/a.",
        "n/a.",
        NP,
        "dialpad pricing matrix; five9.com/pricing; Genesys agent evaluations "
        "article - all 2026-09-08",
    ],
    [
        "CRM / UC connectors",
        "included, bundled-with-choice, or tier-gated",
        "Salesforce, Microsoft Teams, HubSpot, ServiceNow, Zapier, Zendesk and "
        "Slack: blank on Connect Standard, included on Pro and Enterprise. "
        "Google Workspace on all tiers.",
        "\"Choice of Adapters: CRM, UC\" included in every bundle - one of "
        "each, from a named list. Additional " + NP,
        "AppFoundry marketplace with five published part types: Site License, "
        "User License, Metered Sum Usage, Metered High Water Mark, Mimic. "
        "Prices set per ISV partner, " + NP,
        "Per seat or per site; Genesys partners submit usage daily via the "
        "AppFoundry billing API.",
        "n/a.",
        "Genesys: metered part types bill monthly on demand.",
        NP,
        "dialpad pricing matrix; five9.com/pricing; Genesys invoice article - "
        "all 2026-09-08",
    ],
    [
        "Wallboard account",
        "reduced-price licence (Genesys only)",
        "No separate licence; Live Dashboard has a Fullscreen option.",
        "No separate licence documented.",
        "\"you can add wallboard accounts to your subscription to access "
        "wallboard reports at reduced prices compared to the use of a full "
        "Genesys Cloud license.\" Added via AppFoundry. Price " + NP,
        "Per account per month.",
        "n/a.",
        "n/a.",
        NP,
        "Genesys 'Add a wallboard account to your subscription' 2026-09-08",
    ],
    [
        "Meetings PSTN / large meetings",
        "add-on",
        "\"Meeting PSTN = Add-on\"; \"Large Meeting (1500) = Add-on\" on all "
        "Connect tiers. Base meetings 150 participants, 5 hour max, all tiers. "
        "Prices " + NP,
        "Video listed as a Digital Engagement add-on; price " + NP,
        "Video is a media type rather than a separately metered product.",
        "Per seat or per meeting; PSTN dial-in is carrier cost.",
        "Toll-free usage on meetings is separately documented (Dialpad).",
        "n/a.",
        NP,
        "dialpad pricing matrix; five9.com/pricing - 2026-09-08",
    ],
    [
        "Internet fax",
        "add-on licence",
        "\"Internet fax: Add-on | Add-on | Add-on\" on all three Connect tiers. "
        "Price " + NP + ". Draws on Calling credits, which \"cover calling, "
        "toll-free, messaging and fax\".",
        NP,
        "A fax API family exists; fax rating " + NP,
        "Per licence (Dialpad) rather than per page.",
        "n/a.",
        "n/a.",
        NP,
        "dialpad pricing matrix + credits article 2026-09-08",
    ],
    [
        "Prepaid credits and auto-recharge",
        "prepaid wallet",
        "Three wallets: Calling credits, AI agent credits, Dialpad universal "
        "credits. Drawdown order: \"1. Your plan allowance. 2. The matching "
        "commitment. 3. Your Dialpad Credits.\" \"Universal Dialpad Credits "
        "never expire. Monthly and annual commitments reset with your billing "
        "cycle.\" Auto-recharge fires \"when your balance drops below $5\"; "
        "top-up amount and any cap " + NP,
        "Portal balance is \"either your credit amount or the sum of all posted "
        "invoices\"; model " + NP,
        "Prepay is a licence concept (\"User - Prepay\" invoice lines); no "
        "usage credit wallet documented.",
        "Balance drawn down per service.",
        "n/a.",
        "Dialpad: running out of credit stops service rather than generating "
        "overage - unless auto-recharge is on, which removes the ceiling.",
        "n/a.",
        "help.dialpad.com/docs/dialpad-credits-and-usage; Five9 Billing Portal "
        "- 2026-09-08",
    ],
    [
        "Refunds",
        "policy",
        "\"we don't offer refunds for unused licenses... we have a no-refund "
        "policy on annual purchases. If you purchased a license by mistake and "
        "contact us within 3 days, we're happy to issue you a refund.\" "
        "\"Refunds will not be honored if license(s) are not removed after a "
        "deletion.\"",
        NP,
        NP,
        "n/a.",
        "n/a.",
        "n/a.",
        "See policy.",
        "help.dialpad.com/docs/dialpad-billing-faqs 2026-09-08",
    ],
    [
        "Payment processing fee",
        "per transaction",
        "None documented. Card or invoiced contract, self-service switching. "
        "\"Prepaid credit cards are not supported.\"",
        "\"To pay an invoice using a credit card (processing fees apply), "
        "please contact the Collections Team at billing@five9.com\". Amount "
        + NP,
        "Payment terms \"Net 30\".",
        "Per payment.",
        "n/a.",
        "n/a.",
        "n/a.",
        "Five9 Billing Portal; Dialpad billing FAQs; Genesys invoice article - "
        "all 2026-09-08",
    ],
]
