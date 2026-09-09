# -*- coding: utf-8 -*-
"""Area 9 - Billing model.

All prices captured 2026-09-08 from the vendors' own live pages:
  Dialpad  www.dialpad.com/pricing/ and www.dialpad.com/rates/
  Five9    www.five9.com/pricing
  Genesys  seat prices NOT PUBLISHED; usage overage rates ARE published in the
           fair use policy (help.mypurecloud.com/articles/genesys-cloud-fair-
           use-policy/, modified 2026-08-31) - see the "Billing & rate card"
           sheet for the full table.

Source keys as in Areas 1-8, plus:
  GEN-INVEX  help.mypurecloud.com/articles/your-genesys-cloud-invoice-explained/
  DP-BILLFAQ help.dialpad.com/docs/dialpad-billing-faqs
"""

SHEET = "9 Billing model"

A = "9 Billing model"

ROWS = [
    [
        A,
        "Plan / edition tiers",
        "The named packages you choose between, and what each one includes.",
        "billing",
        "Every vendor sells a ladder of editions. Two of the three publish the "
        "ladder and its prices; one publishes only the names.",
        "Unit: per seat per month. Dialpad, annual billing (monthly in "
        "brackets): Connect Standard $15 ($27), Pro $25 ($35), Enterprise "
        "\"Talk to sales\"; Support Essentials $80 ($95), Advanced $115 ($135), "
        "Premium $150 ($170); Sell Essentials $39 ($49), Advanced $95 ($110), "
        "Premium $150 ($170). Five9: Digital $119, Core $159 monthly per seat; "
        "Plus, Pro and Enterprise \"Contact Sales for flexible pricing\". "
        "Genesys tiers are named (Communicate, Genesys Cloud CX 1, CX 2, CX 2 "
        "Digital, CX 3, CX 3 Digital, CX 4, Genesys Cloud EX) with prices NOT "
        "PUBLISHED.",
        "Per seat per month, charged monthly or annually.",
        "n/a - a commercial construct.",
        "company / office (Dialpad allows different tiers per office within "
        "limits); domain (Five9); organisation (Genesys).",
        "Billing admin.",
        "This row IS the base charge. Dialpad footnote: \"Prices shown exclude "
        "applicable taxes, regulatory fees, and surcharges which will be added "
        "at checkout\" and \"* Set up fees apply.\" Five9: \"Prices above are "
        "per concurrent user and usage-based pricing may apply, with a minimum "
        "of 50 seats.\"",
        "n/a.",
        "Determines fair-use allowances (Genesys), feature availability "
        "(everywhere) and metered rates (Dialpad).",
        "Eight named tiers plus add-ons (Digital, WEM, Agent Assist, Work "
        "Automation, Agent Copilot, Speech and Text Analytics, Outbound dialing "
        "campaigns). The tier is not just a feature gate - it sets the monthly "
        "fair-use allowance on seven separate meters, so moving up a tier buys "
        "capacity as well as capability. Prices NOT PUBLISHED. [GEN-FAIR; "
        "Genesys 'About licenses']",
        "Three product LINES, not one ladder: Connect (UC), Support (contact "
        "centre) and Sell (sales dialer), each with three tiers. A customer can "
        "need seats from more than one line. Annual pricing is roughly 40-45% "
        "below monthly on Connect and 12-16% below on Support and Sell. "
        "[Dialpad pricing page 2026-09-08]",
        "Five bundles - Digital, Core, Plus, Pro, Enterprise - all listing the "
        "same feature blocks, differentiated by AI depth and whether WEM is "
        "included. Only the two cheapest publish a price. [Five9 pricing page "
        "2026-09-08]",
        "Dialpad is the only one of the three whose full ladder is priced in "
        "public, and the only one whose annual-vs-monthly discount is visible "
        "(a Connect Standard seat is $15 annual against $27 monthly - 44% "
        "cheaper for the commitment). Five9 publishes two of five. Genesys "
        "publishes none. The structural difference that matters more than the "
        "prices: Dialpad splits UC from contact centre from sales dialer, so a "
        "blended organisation buys three products; Five9 and Genesys sell one "
        "ladder. A 30-agent centre with 100 office staff pays very differently "
        "under each model.",
        "One ladder with published prices, plus a clearly separate UC tier. "
        "Publish the annual-vs-monthly delta - hiding it makes the annual "
        "commitment look like a trap rather than a discount.",
        "GEN-FAIR; Genesys about licenses; Dialpad pricing page 2026-09-08; "
        "Five9 pricing page 2026-09-08",
        "High for Dialpad and Five9's published tiers. Genesys seat prices NOT "
        "PUBLISHED.",
    ],
    [
        A,
        "Licence types - named, concurrent, hourly",
        "Whether you pay per person, per simultaneous user, or per hour used.",
        "billing",
        "The counting rule underneath the seat price. It changes the bill more "
        "than the headline rate does.",
        "Named: one licence per person, regardless of shift. Concurrent: one "
        "licence per simultaneous logged-in user, so a 24/7 centre on three "
        "shifts can buy roughly a third as many. Hourly: metered by time "
        "logged in or interacting. Genesys publishes fair-use allocation tables "
        "for all four (Named, Concurrent, Hourly Interacting, Hourly Logged "
        "In). Five9: \"pricing based on concurrent users, named agents or pay "
        "per use\".",
        "Named: per month. Concurrent: a peak measurement. Hourly: metered.",
        "Concurrent licensing REQUIRES a peak-concurrency report (Area 8) to be "
        "auditable; Five9 ships one, the others do not.",
        "organisation / domain.",
        "Billing admin.",
        "Five9's published prices are explicitly per CONCURRENT user; Dialpad's "
        "are per named user. The two are not comparable without knowing the "
        "shift pattern - Five9's $159 Core seat against Dialpad's $115 Support "
        "Advanced seat could favour either depending on how many shifts run.",
        "n/a.",
        "Determines the seat count that multiplies every fair-use allowance on "
        "Genesys.",
        "Four licence types with separate published fair-use tables for each, "
        "so allowances differ by counting model as well as by tier. [GEN-FAIR]",
        "Named-user licensing. Seat minimums per tier are published: \"Seat "
        "minimums: 1 | 3 | 100\" for Connect Standard, Pro and Enterprise. "
        "[Dialpad pricing matrix 2026-09-08]",
        "Concurrent by default with alternatives offered: \"we provide a "
        "variety of pricing and ordering options including preconfigured "
        "solution bundles, custom quotes, and pricing based on concurrent "
        "users, named agents or pay per use.\" WEM is the exception and is "
        "named-basis: \"When named seats required exceeds concurrent seats "
        "sold, additional sold as add-ons.\" [Five9 pricing page 2026-09-08]",
        "Five9's default concurrent model is genuinely cheaper for multi-shift "
        "operations and is the reason its headline seat price can look higher "
        "while the bill is lower. The trap is the WEM named-basis overflow: a "
        "centre with 100 concurrent seats but 250 named agents buys 100 "
        "concurrent VCC seats and 250 named WEM seats, and the second number is "
        "the one nobody models. Genesys supporting all four models is the most "
        "flexible position; Dialpad's named-only is the simplest to reason "
        "about.",
        "Named licensing as the default because it is auditable without a "
        "concurrency meter, with concurrent offered only once a peak-"
        "concurrency report exists to justify the invoice. Never sell "
        "concurrent licences you cannot evidence.",
        "GEN-FAIR; Dialpad pricing matrix 2026-09-08; Five9 pricing page "
        "2026-09-08",
        "High.",
    ],
    [
        A,
        "Seat minimums, maximums and commitments",
        "The floor you must buy and the ceiling a tier will carry.",
        "billing",
        "Structural gates that decide which customers a tier is for. Rarely "
        "modelled by buyers until the quote arrives.",
        "Dialpad: \"Seat minimums: 1 | 3 | 100\" and \"Office maximums*: 1 | 10 "
        "| Unlimited\" across Connect Standard, Pro and Enterprise, with "
        "\"Departments / ring groups: 3 max | 25 max | Unlimited\" - i.e. the "
        "cheapest tier is capped at three departments. Five9: \"a minimum of 50 "
        "seats\". Genesys: committed user quantities, with \"You will be billed "
        "for at least your committed user amount, regardless of actual usage. "
        "Any users over the committed amount are billed at an on-demand rate.\"",
        "Per contract term.",
        "n/a.",
        "organisation / office.",
        "Billing admin / account team.",
        "The floor is the charge for a small customer. Five9's 50-seat minimum "
        "at $159 is a $7,950/month entry point before usage.",
        "n/a.",
        "Interacts with commitment and true-up.",
        "Committed vs on-demand is a first-class invoice concept: \"Your "
        "invoice may contain both 'User' and 'User - Prepay' line items for "
        "products that have pre-paid and on-demand rates. Genesys Cloud User: "
        "Number of Genesys Cloud users to be paid in the billing cycle at the "
        "on-demand (non-prepay) rate. Genesys Cloud User - Prepay: Number of "
        "Genesys Cloud users to be paid in the billing cycle at the pre-pay "
        "rate.\" Fair-use allowances follow \"the greater of your commit or "
        "your actual usage within a month.\" [GEN-INVEX; GEN-FAIR]",
        "Published minimums and maximums per tier, including a departments cap "
        "on the cheapest tier. [Dialpad pricing matrix 2026-09-08]",
        "\"with a minimum of 50 seats\". No published maximum. [Five9 pricing "
        "page 2026-09-08]",
        "Five9's 50-seat floor excludes the entire SMB market by design and is "
        "the clearest single statement of who each vendor is for. Dialpad's "
        "3-department cap on Standard is the more subtle gate - it is not a "
        "seat count, it is an org-shape constraint that forces an upgrade as "
        "soon as a business has more than three teams. Genesys's commit-plus-"
        "on-demand model is the most flexible and the only one where "
        "over-committing is explicitly the customer's loss (\"billed for at "
        "least your committed user amount, regardless of actual usage\").",
        "No seat minimum. If a commitment discount is offered, bill the greater "
        "of commit and actual and say so on the invoice, as Genesys does - the "
        "customer should never discover the floor from a bill.",
        "GEN-INVEX; GEN-FAIR; Dialpad pricing matrix 2026-09-08; Five9 pricing "
        "page 2026-09-08",
        "High.",
    ],
    [
        A,
        "Metered usage rating - rate, increment, rounding",
        "How a duration becomes money: the rate, and the block of time it is "
        "rounded to.",
        "billing",
        "The increment is worth as much as the rate. Whole-minute rounding on "
        "short calls can double an effective rate.",
        "Genesys BYOC Cloud: \"$0.00120 per minute per call traversing a BYOC "
        "Cloud trunk, based on 1/10th of a minute (6 second) intervals, and "
        "rounded up to the nearest 1/10th of a minute\" - \"The rate of a "
        "6-second interval is $0.00012.\" Dialpad: \"Calls are billed per "
        "minute\" and, for toll-free, \"billed by the minute (not by the "
        "second)... If the call connects and lasts just over a minute (like 62 "
        "seconds), the charge would be $0.04\" at an implied $0.02/min - i.e. "
        "62 seconds bills as 2 minutes. Five9: \"Bill time (rounded)\" is a "
        "named report data source; the increment is NOT PUBLISHED.",
        "Per call leg, aggregated to the billing period.",
        "The rounded quantity should be on the report, as Five9 does with "
        "\"Bill time (rounded)\".",
        "call / number / destination.",
        "Billing admin.",
        "This row IS the rate mechanic. See the \"Billing & rate card\" sheet.",
        "n/a.",
        "Consumes the CDR's bill-seconds. Feeds the invoice.",
        "6-second increments rounded up, with the sub-minute rate published "
        "explicitly so the arithmetic is checkable. Multi-currency rate tables "
        "for every metered capability. [GEN-FAIR]",
        "Whole-minute rounding, published with a worked example that makes the "
        "cost of the rounding obvious. [DP-CALLRATE; DP-RATES]",
        "Rounding is acknowledged as a concept (\"Bill time (rounded)\") but "
        "the increment itself is NOT PUBLISHED. [F9-STD campaign-reports]",
        "Genesys's 6-second increment is materially fairer than Dialpad's "
        "whole-minute rounding and Genesys is the only one to publish the "
        "sub-minute rate so a customer can verify the bill. On a contact centre "
        "with many short calls the difference is large: 10,000 calls averaging "
        "70 seconds is 11,667 billable minutes at 6-second rounding and 20,000 "
        "at whole-minute rounding - a 71% difference on the same traffic. Five9 "
        "publishing the concept but not the increment is the worst of the three "
        "positions, because it tells you rounding happens without telling you "
        "how much.",
        "Rate in 6-second increments, rounded up, with the first increment "
        "billed on connect. Publish the increment and the sub-minute rate. Show "
        "raw seconds and rounded bill-seconds side by side on every usage "
        "report.",
        "GEN-FAIR; DP-CALLRATE; DP-RATES; F9-STD",
        "High for Genesys and Dialpad. Five9 increment NOT PUBLISHED.",
    ],
    [
        A,
        "Bundled allowances and fair use",
        "The amount of each metered thing you get before anything is charged.",
        "billing",
        "An allowance model rather than a pure meter. It converts a scary "
        "open-ended bill into a bounded one, which is why all three use it.",
        "Genesys, per billable user per month, Named licence type: BYOC minutes "
        "1,000-5,000; data storage 5-42.5 GB; basic routing/IVR 500-4,250 min; "
        "API 10,000-180,000 requests; voice transcription 100-3,000 min; BYO "
        "SMS 300/seat (from the worked example). Pooled across the "
        "organisation. \"Fair use allocations are based upon the greater of "
        "your commit or your actual usage within a month.\" \"Unused minutes do "
        "not carry over to the next month.\" Dialpad: 250 outbound US SMS/month "
        "on Connect; unlimited domestic calling on Connect. Five9: \"AI: 3000 "
        "minutes per bundled seat + usage.\"",
        "Monthly; no carry-over on Genesys.",
        "Genesys exposes usage against allowance on the Billing & Usage page "
        "and a Resources Report.",
        "organisation-wide pool, computed from per-seat allowances.",
        "Billing admin to view.",
        "This row is what makes the seat price include usage.",
        "n/a.",
        "Consumes seat count. Feeds overage calculation.",
        "The most complete published allowance model found: seven metered "
        "features, four licence types, eight tiers and six add-ons, all "
        "tabulated, with worked within-allocation and over-allocation examples "
        "for each. [GEN-FAIR]",
        "Allowances are stated in the plan matrix rather than a table - "
        "unlimited domestic calling on Connect, 250 outbound US SMS, 1 local "
        "number per user. Beyond that, a wallet model rather than an allowance "
        "model. [Dialpad pricing matrix and rates page 2026-09-08]",
        "\"AI: 3000 minutes per bundled seat + usage\" is the only published "
        "allowance. Voice minutes: NOT PUBLISHED. [Five9 pricing page "
        "2026-09-08]",
        "Genesys's fair-use model is best-in-class among the three and worth "
        "copying almost wholesale: per-seat allowances pooled across the "
        "organisation, published tables per tier, worked examples both under "
        "and over, and published overage rates in nine currencies. It makes the "
        "bill predictable without making it unlimited. The one harsh term is "
        "\"Unused minutes do not carry over\", which is standard but worth "
        "stating. Five9's 3,000 AI minutes per seat is far more generous than "
        "Genesys's 100-3,000 transcription minutes and is the better deal for "
        "an AI-heavy centre.",
        "Per-seat allowances pooled across the account, published per tier, with "
        "an in-product usage-against-allowance view. Publish worked examples "
        "showing a typical customer paying nothing in overage - it is the most "
        "reassuring thing on a rate card.",
        "GEN-FAIR; Dialpad pricing matrix and rates 2026-09-08; Five9 pricing "
        "page 2026-09-08",
        "High.",
    ],
    [
        A,
        "Overage rates",
        "What you pay per unit once the allowance runs out.",
        "billing",
        "Billed in arrears, after the fact, at a published rate on one of the "
        "three.",
        "Genesys, per unit, USD (full nine-currency tables in the \"Billing & "
        "rate card\" sheet): BYOC Cloud $0.00120/min; data storage $0.25/GB/"
        "month; basic routing/IVR $0.01/min; API on-demand $0.0001/request; "
        "voice transcription $0.01/min; BYO SMS/MMS $0.00200/message; outbound "
        "dialing campaign attempts $0.0050 (programme DEFERRED, not in effect). "
        "\"Billable Usage = Actual Usage - Fair Use Allowance.\" \"Genesys "
        "always bills overage charges monthly, in arrears, regardless of "
        "whether the contract is monthly or annual.\" Dialpad: usage beyond "
        "allowance draws on credits rather than generating an overage rate. "
        "Five9: NOT PUBLISHED.",
        "Monthly, in arrears.",
        "Appear on the invoice under Resource Usage (Genesys), with dedicated "
        "line codes.",
        "organisation.",
        "Billing admin.",
        "This row IS the overage. Genesys adds: \"Committed overage tiers may "
        "be negotiated with your account team to lower the overage charges "
        "based on defined committed usage.\"",
        "n/a.",
        "Consumes the allowance calculation. Feeds the invoice.",
        "Published per capability in nine currencies with invoice line codes "
        "(GC-170-NV-BYOSMSOVER, GC-170-NV-WORKITEMOVER, "
        "GC-170-NV-OUTCALLOVER). A worked example runs the full arithmetic: "
        "505,992 API requests against a 182,000 allowance -> 323,992 overage x "
        "$0.0001 = $32.40. [GEN-FAIR; GEN-INV]",
        "No published overage rates; the model is prepaid credits drawn down in "
        "a defined order, so 'overage' becomes 'ran out of credit'. NOT "
        "DOCUMENTED as overage rates. [DP-CREDITS]",
        "Not published. NOT PUBLISHED. [Five9 pricing page 2026-09-08]",
        "Genesys is the only vendor of the three that publishes what happens "
        "when you exceed an allowance, and does it in nine currencies with "
        "worked arithmetic and invoice line codes. That is the gold standard "
        "for this row and it should be said plainly: on this specific "
        "dimension, the vendor that publishes no seat prices is by far the most "
        "transparent. Dialpad's credit model avoids overage entirely by "
        "requiring pre-payment, which is arguably better for the customer "
        "(no bill shock) and worse for the vendor's cash-flow story.",
        "Publish an overage rate per meter, bill monthly in arrears, and give "
        "each overage its own invoice line code so it can be reconciled. Offer "
        "a prepaid-credit alternative for customers who prefer a hard ceiling.",
        "GEN-FAIR; GEN-INV; DP-CREDITS; Five9 pricing page 2026-09-08",
        "High.",
    ],
    [
        A,
        "Add-on licences",
        "Extra capabilities sold per seat on top of the base plan.",
        "billing",
        "The difference between a feature toggle and an add-on is that an "
        "add-on is a per-seat licence with its own quantity, and often its own "
        "fair-use allowance.",
        "Genesys add-ons with their own fair-use allocations: Digital, WEM, "
        "Agent Assist, Work Automation, Agent Copilot, Speech and Text "
        "Analytics, Outbound dialing campaigns - \"In the case of add-ons, the "
        "base license tier and applicable add-ons are summed together.\" "
        "Dialpad's published add-on list on Support: AI Live Coach Cards, AI "
        "Live Coach, Custom Moments, Digital Virtual agent, Single Digital "
        "Channel, All Digital Channels, AI Scorecards, AI CSAT, Dialpad WFM - "
        "all marked \"Optional Add-on\" at some tier and included at higher "
        "ones. Five9: CRM/UC adapters, WEM vendor choice, Aceyus Vue, Five9 "
        "Analytics, IVA, AI Agents, Agent Assist, Social, Video, Digital "
        "Outreach. Add-on PRICES are NOT PUBLISHED by any of the three.",
        "Per seat per month.",
        "n/a.",
        "per seat, per organisation.",
        "Billing admin / account team.",
        "Roughly 25 named add-ons across the three vendors and not one "
        "published price. That absence is itself the headline finding of this "
        "Area.",
        "n/a.",
        "Add-ons raise fair-use allowances on Genesys (WEM +1,400 transcription "
        "minutes, Agent Assist +1,500, Agent Copilot +1,500, Speech and Text "
        "Analytics +1,400).",
        "Add-ons are licence objects that stack their allowances onto the base "
        "tier, which is unusually coherent - buying Agent Assist buys the "
        "transcription minutes it needs. Prices NOT PUBLISHED. [GEN-FAIR]",
        "The plan matrix marks each capability per tier as included (+), "
        "\"Optional Add-on\", or blank, which lets a buyer see exactly which "
        "upgrade path is cheaper - buy the add-on or buy the tier. Prices NOT "
        "PUBLISHED; \"Contact us to get started!\" [Dialpad pricing matrix "
        "2026-09-08; DP-BI-MAIN]",
        "Add-ons are grouped on the pricing page by category (AI, Adapters, "
        "WEM vendor, Advanced Analytics, Support Services, Professional "
        "Services, Digital Engagement) with a description each and no price. "
        "[Five9 pricing page 2026-09-08]",
        "Dialpad's tier-by-tier add-on matrix is the most useful published "
        "artefact of the three because it exposes the upgrade arithmetic: AI "
        "Scorecards is an add-on on Essentials and Advanced and included on "
        "Premium, so at some volume the tier upgrade is cheaper than the "
        "add-on - and Dialpad lets you see the shape of that decision even "
        "without the numbers. Genesys stacking allowances onto add-ons is the "
        "better underlying design. Nobody publishing add-on prices means every "
        "comparison in this workbook stops at the base seat.",
        "Publish add-on prices. If an add-on is a licence, give it a quantity "
        "and its own allowance, and show on the plan matrix where the tier "
        "upgrade becomes cheaper than the add-on.",
        "GEN-FAIR; Dialpad pricing matrix 2026-09-08; DP-BI-MAIN; Five9 pricing "
        "page 2026-09-08",
        "High on the mechanics. Prices NOT PUBLISHED across all three.",
    ],
    [
        A,
        "Prepaid credits and commitments",
        "Money paid up front and drawn down as you use services.",
        "billing",
        "An alternative to post-paid overage. Dialpad's is the most fully "
        "documented credit model of the three.",
        "Dialpad commitment types: \"Telephony Commitment, AI Commitment and "
        "Universal Dialpad Credits\". Wallets: Calling credits (\"cover "
        "calling, toll-free, messaging and fax\"), AI agent credits (\"covers "
        "conversations and AI routing\"), Dialpad universal credits (\"Overflow "
        "credits are used when other balances run out\"). Drawdown ORDER, "
        "verbatim: \"1. Your plan allowance. 2. The matching commitment. 3. "
        "Your Dialpad Credits.\" Expiry: \"Universal Dialpad Credits never "
        "expire. Monthly and annual commitments reset with your billing "
        "cycle.\"",
        "Balance is live; usage history is per transaction.",
        "\"Export CSV of monthly usage\" from Billing > Credits and Usage.",
        "company / office - \"Company admin: View usage across all offices... "
        "Office admin: View usage for your assigned office only.\"",
        "Company or Office Admins; \"available on all Dialpad plans\".",
        "Credits are the payment mechanism, not a charge. The drawdown order is "
        "the commercially significant part: plan allowance is consumed first, "
        "so unused allowance is never wasted while credits sit idle.",
        "n/a.",
        "Consumes usage. Feeds auto-recharge (Area 10) and spend controls "
        "(Area 12).",
        "Prepay is a licence-level concept (\"User - Prepay\" line items, "
        "\"Prepay\" noted on the invoice) rather than a usage wallet. Usage "
        "overage is post-paid in arrears. NOT DOCUMENTED as a usage credit "
        "wallet. [GEN-INVEX; GEN-INV]",
        "Three wallets with a published drawdown order and published expiry "
        "rules. [DP-CREDITS]",
        "The Billing Portal shows a balance that \"is either your credit amount "
        "or the sum of all posted invoices\", so credits exist commercially; "
        "the model is NOT DOCUMENTED in detail. [Five9 Billing Portal articles]",
        "Dialpad's published drawdown order is the single most useful piece of "
        "billing documentation found for any vendor, because it answers the "
        "question every finance team asks: which pot does this call come out "
        "of. Consuming the plan allowance first is the customer-favourable "
        "order and should be copied. The 'monthly commitments reset with your "
        "billing cycle' rule is the harsh one - unused monthly commitment is "
        "forfeited, while universal credits never expire, so the cheaper "
        "commitment is the riskier one.",
        "A single credit balance with a published drawdown order (allowance -> "
        "commitment -> credits), non-expiring top-up credits, and a per-service "
        "usage history. Publish the order; it is the question finance always "
        "asks.",
        "DP-CREDITS; GEN-INVEX; GEN-INV; Five9 Billing Portal articles",
        "High for Dialpad. Medium for the others.",
    ],
    [
        A,
        "Contract term, prepay vs on-demand",
        "Monthly or annual, paid ahead or in arrears - and what that changes.",
        "billing",
        "Two independent axes that vendors conflate: the term length, and "
        "whether you pay before or after use.",
        "Genesys: \"Genesys bills prepay subscription items, like add-ons or "
        "bundles, one month in advance for annual month-to-month plans, or one "
        "year in advance for annual prepay plans and noted as 'Prepay' on your "
        "invoice\", while \"Genesys always bills overage charges monthly, in "
        "arrears, regardless of whether the contract is monthly or annual.\" "
        "Payment terms \"Net 30\". Dialpad: annual and monthly published side "
        "by side, with annual 12-44% cheaper depending on line and tier; "
        "\"Payment terms are detailed on your signed service order.\"",
        "Per term.",
        "n/a.",
        "organisation.",
        "Billing admin / account team.",
        "The annual discount is the charge difference. Dialpad Connect Standard "
        "$15 annual vs $27 monthly is the largest published gap.",
        "n/a.",
        "Determines proration and refund behaviour.",
        "Prepay and on-demand coexist on one invoice, which is why \"When usage "
        "and prepay items appear on the same invoice, the Service Dates shows "
        "multiple months\" - a documented source of confusion rather than an "
        "error. Ramp billing exists: \"On your last invoice during the ramp "
        "period, you will start being invoiced for your prepay users.\" "
        "[GEN-INVEX; GEN-INV]",
        "Annual and monthly both published. Mid-cycle changes are supported: "
        "\"When you upgrade to an annual plan mid-cycle, the cost will be "
        "pro-rated and you'll see it on your next bill\", with the warning "
        "\"When our team switches your account to yearly billing, you will be "
        "charged for 12 months of service (this means you will see your total "
        "annual taxes and fees listed on your next bill).\" [DP-BILLFAQ]",
        "Term is not published on the pricing page beyond \"Monthly/Seat\". NOT "
        "PUBLISHED. [Five9 pricing page 2026-09-08]",
        "Genesys is the only one that separates the two axes cleanly and "
        "explains the resulting two-month invoice, which is a genuinely "
        "confusing artefact of doing it correctly. Dialpad's warning that "
        "switching to annual bills 12 months of tax at once is the kind of "
        "practical detail that prevents a support ticket and should be copied. "
        "Five9 publishes nothing about term.",
        "Publish monthly and annual prices side by side with the discount "
        "stated, bill subscription in advance and usage in arrears, and warn "
        "explicitly when a term change front-loads a year of tax.",
        "GEN-INVEX; GEN-INV; DP-BILLFAQ; Dialpad pricing page 2026-09-08; Five9 "
        "pricing page 2026-09-08",
        "High for Genesys and Dialpad. NOT PUBLISHED for Five9.",
    ],
    [
        A,
        "Currency and multi-currency",
        "Which currencies you can be billed in, and whether rates differ by "
        "currency.",
        "billing",
        "Not just a conversion - vendors publish DIFFERENT rate tables per "
        "currency, so the effective price differs by region.",
        "Genesys publishes every overage rate in nine currencies: USD, CAD, "
        "AUD, NZD, GBP, EUR, BRL, JPY, ZAR. The rates are not FX conversions of "
        "each other - BYOC is $0.00120 USD and £0.00084 GBP, a 30% discount at "
        "any plausible rate. Invoice states \"Payable in: Customer's currency "
        "for payment\". Dialpad's rates page offers USD, CAD, AUD, GBP, NZD, "
        "EUR. Five9: NOT PUBLISHED.",
        "Per invoice.",
        "n/a.",
        "organisation.",
        "Billing admin.",
        "The currency IS part of the rate. A UK Genesys customer pays a "
        "materially lower BYOC rate than a US one at list.",
        "n/a.",
        "Feeds invoicing and tax.",
        "Nine currencies with independently published rate tables per "
        "capability. [GEN-FAIR; GEN-INVEX]",
        "Six currencies on the public rates page with a selector. [DP-RATES]",
        "Prices shown in USD only. NOT PUBLISHED for other currencies. [Five9 "
        "pricing page 2026-09-08]",
        "Genesys's nine-currency tables are the most complete published pricing "
        "artefact found anywhere in this exercise, and the fact that they are "
        "not straight FX conversions is the finding: the same capability has a "
        "different real price in each market. Anyone benchmarking must compare "
        "within a currency. Five9 publishing USD only makes it unquotable "
        "outside the US without a conversation.",
        "Publish a rate table per currency rather than converting at invoice "
        "time, so the customer's rate is stable regardless of FX movement.",
        "GEN-FAIR; GEN-INVEX; DP-RATES; Five9 pricing page 2026-09-08",
        "High.",
    ],
    [
        A,
        "Proration",
        "What happens to the money when you change plan or seat count "
        "mid-month.",
        "billing",
        "Poorly documented by all three, and the most common source of billing "
        "disputes.",
        "Dialpad: \"Admins can upgrade from a Standard plan to a Pro plan "
        "mid-cycle and the charge will be pro-rated. This applies to both "
        "monthly and annual plans\", and \"When you upgrade to an annual plan "
        "mid-cycle, the cost will be pro-rated.\" The proration BASIS (daily? "
        "per-second? rounded to the month?) is NOT PUBLISHED by any of the "
        "three. Downgrade and seat-removal proration is NOT DOCUMENTED "
        "anywhere.",
        "At the change event.",
        "n/a.",
        "organisation / seat.",
        "Billing admin.",
        "Dialpad states the no-refund position plainly: \"we don't offer "
        "refunds for unused licenses. As stated in our ToS, we have a no-refund "
        "policy on annual purchases. If you purchased a license by mistake (it "
        "happens) and contact us within 3 days, we're happy to issue you a "
        "refund\", and \"Refunds will not be honored if license(s) are not "
        "removed after a deletion.\"",
        "n/a.",
        "Feeds invoicing and credits.",
        "Proration rules are NOT DOCUMENTED in the Resource Center; the "
        "committed-vs-on-demand model means seat changes above commit are "
        "billed on demand rather than prorated. [GEN-INVEX]",
        "Upgrade proration is documented for both monthly and annual; the "
        "calculation basis and downgrade behaviour are NOT DOCUMENTED. "
        "[DP-BILLFAQ]",
        "NOT DOCUMENTED. [Five9 documentation]",
        "All three are weakest here, and it is the row a customer is most "
        "likely to argue about. Dialpad at least states its upgrade behaviour "
        "and its refund policy in plain words, including the 3-day mistake "
        "window, which is fair and useful. Nobody publishes the arithmetic, and "
        "nobody documents what happens when you REMOVE seats mid-term - which "
        "is the direction customers actually care about.",
        "Publish the proration basis (daily, on the seat, from the change date) "
        "and the downgrade rule, including whether removed seats are credited "
        "or run to term. Say it before the customer asks.",
        "GEN-INVEX; DP-BILLFAQ; Five9 documentation (absent)",
        "Medium. Upgrade behaviour is documented on Dialpad; the arithmetic and "
        "downgrade behaviour are undocumented everywhere.",
    ],
    [
        A,
        "Minimum commit and true-up",
        "Committing to a volume for a discount, and what happens if you use "
        "more or less.",
        "billing",
        "The mechanism that makes enterprise pricing work. Genesys documents it "
        "most clearly.",
        "Genesys: \"You will be billed for at least your committed user amount, "
        "regardless of actual usage. Any users over the committed amount are "
        "billed at an on-demand rate.\" And for usage: \"Fair use allocations "
        "are based upon the greater of your commit or your actual usage within "
        "a month\" - so committing raises your allowance even in a light month. "
        "\"Committed overage tiers may be negotiated with your account team to "
        "lower the overage charges based on defined committed usage.\"",
        "Per billing cycle; the commit is per term.",
        "Genesys: \"The subscription area will show you the users, devices and "
        "resources that you are consuming including contracted (committed) and "
        "on-demand amounts.\"",
        "organisation.",
        "Billing admin / account team.",
        "The commit sets the floor; on-demand covers the excess at a higher "
        "rate.",
        "n/a.",
        "Interacts with fair-use allowances, seat minimums and overage rates.",
        "The clearest published treatment: commit is a floor, excess is "
        "on-demand, and the commit also drives the fair-use allowance. Ramp "
        "billing is documented for the transition period. [GEN-INVEX; GEN-FAIR]",
        "Commitment types exist as credit wallets (Telephony Commitment, AI "
        "Commitment) that \"reset with your billing cycle\" - i.e. use-it-or-"
        "lose-it - but a seat-level commit-and-true-up model is NOT DOCUMENTED. "
        "[DP-CREDITS]",
        "The 50-seat minimum is a de facto commit; a true-up mechanism is NOT "
        "DOCUMENTED. [Five9 pricing page 2026-09-08]",
        "Genesys's design has a property the others lack and worth naming: the "
        "commit raises the fair-use ALLOWANCE as well as the floor, so a "
        "customer who commits high and uses low still gets the larger usage "
        "allowance. That converts a commitment from a pure risk into a partial "
        "benefit. Dialpad's resetting monthly commitments are the opposite - "
        "pure use-it-or-lose-it. Five9 documents neither.",
        "If a commit is offered, make it raise the usage allowance as well as "
        "the price floor, and show committed vs on-demand consumption in the "
        "product every month rather than only on the invoice.",
        "GEN-INVEX; GEN-FAIR; DP-CREDITS; Five9 pricing page 2026-09-08",
        "High for Genesys. Medium-low for the other two.",
    ],
]
