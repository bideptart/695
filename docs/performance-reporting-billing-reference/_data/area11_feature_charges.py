# -*- coding: utf-8 -*-
"""Area 11 - Per-feature charge mechanics.

For every feature that costs extra: HOW it is charged. All prices captured
2026-09-08 from the vendors' live pages and help centres.

Source keys as in Areas 1-10, plus:
  DP-TAXES  help.dialpad.com/docs/view-your-dialpad-billing-summary (Taxes and
            fees section)
  DP-PORT   help.dialpad.com/docs/international-porting-requirements-and-fees
  DP-E911   help.dialpad.com/docs/e911-emergency-services
"""

SHEET = "11 Feature charges"

A = "11 Feature charges"

ROWS = [
    [
        A,
        "Recording storage",
        "Keeping the audio costs money once you pass the included allowance.",
        "billing",
        "Charged by volume held, not by recordings made - so it is retention "
        "length multiplied by coverage, and it compounds.",
        "Genesys: allocation per billable user per month (Named: Communicate 5 "
        "GB, CX 1 17.5, CX 2 25, CX 2 Digital 8, CX 3 32.5, CX 3 Digital 15, CX "
        "4 42.5, EX 17.5), pooled across the org, overage \"$0.25/GB USD\" per "
        "month (0.275 CAD, 0.325 AUD, 0.35 NZD, 0.175 GBP, 0.20 EUR, 1.00 BRL, "
        "30 JPY, 3.55 ZAR). \"Genesys excludes archived recordings from this "
        "calculation.\" NOTE: Genesys's invoice article instead states "
        "\"Recording storage: $0.0030 per GB per day beyond included storage\" "
        "(about $0.09/GB/month) - the two current Genesys articles DISAGREE and "
        "neither is marked superseded. Dialpad and Five9: NOT PUBLISHED.",
        "Measured monthly against a pooled allowance.",
        "Genesys: Admin > Subscription > Resources Report.",
        "organisation.",
        "Billing admin.",
        "See column F. Genesys publishes a typical-use example showing no "
        "charge: \"1,000 calls per day across 25 users/agents, Average Call "
        "Duration: 3 minutes, Call Recordings: 12 months' retention, 100% of "
        "calls recorded, Screen Recordings: 3 months' retention, 25% of calls "
        "screen recorded.\"",
        "Storage volume is the direct financial consequence of the retention "
        "policy in Area 2 - lengthening retention has a price.",
        "Consumes recordings. Feeds the invoice and, indirectly, retention "
        "decisions.",
        "Fully published with allocation, multi-currency overage, an archival "
        "exclusion and worked examples - and one internal contradiction. "
        "[GEN-FAIR; GEN-STORE; GEN-INV]",
        "Retention is chargeable but the rate is NOT PUBLISHED: \"Users on any "
        "of these plans can extend access by purchasing a longer retention "
        "period\" and \"additional storage and archival options are available "
        "for a fee\". [DP-RET; DP-OMNI]",
        "NOT PUBLISHED - \"Reach out to your Five9 account manager or sales "
        "team.\" [F9-RETFAQ]",
        "Genesys is the only vendor that lets a buyer model this cost, and its "
        "archival exclusion is the mechanic worth copying: archived recordings "
        "leave the meter, so a customer can keep data for years without paying "
        "hot-storage rates. The internal rate contradiction ($0.25/GB/month vs "
        "$0.0030/GB/day) should be raised with any vendor before signing - it "
        "is nearly a 3x difference on the same line.",
        "Publish an included GB allowance per seat and a per-GB overage, with "
        "an archive tier outside the meter. Show projected storage cost when a "
        "customer lengthens a retention policy, at the moment they change it.",
        "GEN-FAIR; GEN-STORE; GEN-INV; DP-RET; DP-OMNI; F9-RETFAQ",
        "High for Genesys (with a flagged contradiction). NOT PUBLISHED for the "
        "other two.",
    ],
    [
        A,
        "Extended retention and access window",
        "Paying to keep data longer, or - on one vendor - paying to reach data "
        "you are already keeping.",
        "billing",
        "Two different products sold under one name. The access-window charge "
        "is the more aggressive and is unique to Dialpad.",
        "Not a published rate. Dialpad splits the two explicitly: \"Retention "
        "determines how long your recordings, transcripts, and data are stored "
        "before they're deleted. Access defines how long you can retrieve "
        "recordings, transcripts, and data\", with \"Essential and Advanced "
        "users have a 45-day access window, while Premium users can access "
        "their data for up to a year. Users on any of these plans can extend "
        "access by purchasing a longer retention period.\"",
        "Per term.",
        "This row IS the retention/export commercial.",
        "office / department / contact centre / coaching team / user (Dialpad "
        "targets).",
        "Company Admins only on Dialpad.",
        "Chargeable on Dialpad and Five9, both NOT PUBLISHED. On Genesys it is "
        "expressed as storage volume rather than as a retention product.",
        "Longer retention is a privacy liability as well as a cost - the two "
        "pull in opposite directions and the pricing should not be the only "
        "force in the decision.",
        "Consumes storage. Feeds DSAR reach and dispute evidence.",
        "Not sold as a retention product; the cost surfaces as data storage "
        "volume, and the maximum interaction retention setting is free to "
        "change (in one direction). [GEN-MAXRET; GEN-FAIR]",
        "Sold as both a retention extension and an access extension, with the "
        "access window varying by TIER - the only vendor of the three to gate "
        "reachability of your own stored data behind a plan level. Prices NOT "
        "PUBLISHED. [DP-RET]",
        "Sold through the account team. Five9 Analytics carries \"13-month data "
        "retention\" as a product property. Prices NOT PUBLISHED. [F9-RETFAQ; "
        "F9-ANALYTICS]",
        "Dialpad's separation of retention from access is commercially sharp "
        "and worth understanding precisely: on Essentials, data you are paying "
        "to store becomes unreachable after 45 days unless you buy more. It is "
        "defensible - hot retrieval genuinely costs more than cold storage - "
        "but it reads badly and it complicates a data-subject access request, "
        "because the data exists and the customer cannot reach it. Genesys "
        "avoids the problem by charging for volume rather than for reach.",
        "Charge for VOLUME, not for reach. If data is retained it should be "
        "retrievable; gate the speed of retrieval (hot vs archive) rather than "
        "the right to retrieve.",
        "GEN-MAXRET; GEN-FAIR; DP-RET; F9-RETFAQ; F9-ANALYTICS",
        "High on the mechanism. Prices NOT PUBLISHED everywhere.",
    ],
    [
        A,
        "AI features",
        "Transcription, summaries, assistants and AI agents.",
        "billing",
        "The meter where the three vendors have genuinely different units - "
        "minutes, bundled minutes, and outcome-based sessions.",
        "Genesys: voice transcription per minute, allocation 100-3,000 min per "
        "seat by tier plus add-on allocations (WEM +1,400, Agent Assist +1,500, "
        "Agent Copilot +1,500, STA +1,400), overage $0.01/min USD; the invoice "
        "article separately quotes \"Speech transcription (STT): $0.0060 per "
        "minute\" and \"Text-to-Speech (TTS) standard: $0.0080 per minute\" - "
        "a second internal discrepancy. AI Experience tokens allocated only on "
        "CX 4. Five9: \"AI: 3000 minutes per bundled seat + usage.\" Dialpad AI "
        "Agent: \"Essential tier: starts at $200/mo for 500 sessions; Advanced "
        "tier: 2k sessions/mo included; Platinum tier: 5k session/mo "
        "included\", with the billing rule \"You purchase a pool of AI Agent "
        "Credits / Credits are used only when AI delivers value / If no work is "
        "done, you're not charged. A conversation is billable only when the AI "
        "retrieves information or executes a real action like scheduling, "
        "routing, or order lookup.\"",
        "Per minute, per bundled seat, or per billable session.",
        "Genesys: Billing & Usage page. Dialpad: AI agent credits wallet with "
        "usage history.",
        "organisation / seat / bot.",
        "Billing admin.",
        "See column F. Dialpad's $200/mo for 500 sessions is $0.40 per billable "
        "session at the entry tier - the only published per-session AI price of "
        "the three.",
        "AI processes conversation content; the meter does not, but the "
        "capability brings the transcript governance of Area 2 with it.",
        "Consumes recordings and interactions. Feeds analytics, scoring and "
        "self-service.",
        "Minute-metered with per-tier and per-add-on allocations that stack, "
        "plus a token allocation for generative features. Two published rates "
        "that disagree. [GEN-FAIR; GEN-INV]",
        "Outcome-metered sessions with a published entry price and a published "
        "definition of a billable event; plus per-tier inclusion of AI "
        "Scorecards, AI CSAT, Custom Moments, AI Live Coach and Live Coach "
        "Cards as add-ons or inclusions. Transcription itself is included on "
        "all tiers. [Dialpad pricing page and matrix 2026-09-08]",
        "3,000 minutes per bundled seat plus usage, across AI Summaries, Live "
        "Transcription, AI Insights, AI Agent Assist and AI Knowledge, "
        "identical across all five bundles. IVA and AI Agents are separate "
        "add-ons, prices NOT PUBLISHED. [Five9 pricing page 2026-09-08]",
        "Dialpad's outcome-based billing - you pay when the AI does something, "
        "not when it listens - is the most defensible model and the one most "
        "likely to become the norm, because it aligns the vendor's revenue with "
        "the customer's value. Five9's 3,000 minutes per seat is by far the "
        "most generous inclusion. Genesys's 100 minutes per seat on CX 1 and CX "
        "2 is effectively voicemail-transcription only and will not support a "
        "speech-analytics programme without the add-on. The pattern across all "
        "three: transcription is nearly free, judgement built on it is not.",
        "Include transcription; meter AI ACTIONS, not AI listening, and publish "
        "the definition of a billable action precisely - that definition is the "
        "price. Show a running session count against the pool.",
        "GEN-FAIR; GEN-INV; Dialpad pricing page and matrix 2026-09-08; Five9 "
        "pricing page 2026-09-08",
        "High.",
    ],
    [
        A,
        "Analytics / BI add-on",
        "Paying for the reporting tool on top of the reporting.",
        "billing",
        "Sold everywhere, priced nowhere.",
        "Not a published rate. Dialpad BI: \"This is a paid add-on feature, and "
        "we are pleased to offer a 1-month trial period.\" Cancellation term, "
        "verbatim: \"You will lose access to the Dialpad BI features, and all "
        "existing saved/scheduled reports will be removed from the system.\" "
        "Genesys A3S: a hosted Snowflake warehouse, \"deploy in 1-2 weeks\", "
        "with optional subject-area add-ons for WFM, QM, speech and text "
        "analytics and Work Automation. Five9: Aceyus Vue, Aceyus Vue "
        "Dashboards and Five9 Analytics as \"Advanced Analytics Add Ons\".",
        "Per term.",
        "This row is the commercial for Area 5.",
        "organisation.",
        "Genesys A3S: warehouse credentials with SSO and MFA. Dialpad BI: "
        "\"Company Admin or... Company-Wide Analytics Manager Scope\".",
        "All three NOT PUBLISHED. Dialpad at least publishes a free trial "
        "period and the cancellation consequence.",
        "A3S carries \"Enterprise security (SOC2, ISO27001, HIPAA)\". Data in a "
        "customer warehouse falls outside the platform's retention guarantees.",
        "Consumes the analytics store. Feeds enterprise BI.",
        "A3S is a substantially different product from a report writer - a "
        "warehouse with SQL access, so the price buys data ownership rather "
        "than a tool. NOT PUBLISHED. [GEN-A3S]",
        "A conventional BI tool with a trial and a hard cancellation "
        "consequence: your saved and scheduled report definitions are deleted, "
        "not archived. NOT PUBLISHED. [DP-BI-MAIN; DP-BI-FAQ]",
        "Two third-party options (Aceyus) plus a first-party one (Five9 "
        "Analytics), so the price depends on which you pick. NOT PUBLISHED. "
        "[Five9 pricing page 2026-09-08; F9-ANALYTICS]",
        "The cancellation term is the finding here. Dialpad deleting a "
        "customer's saved report definitions when the add-on lapses converts a "
        "subscription into a lock-in: the work you invested inside the tool "
        "does not survive leaving it. Genesys's warehouse model has the "
        "opposite property - the data is already in your Snowflake instance. "
        "Neither publishes a price, so a buyer cannot weigh these against each "
        "other without a sales conversation.",
        "Keep report DEFINITIONS on the account regardless of add-on state - "
        "disable the tool, do not delete the customer's work. Publish the "
        "price.",
        "GEN-A3S; DP-BI-MAIN; DP-BI-FAQ; Five9 pricing page 2026-09-08; "
        "F9-ANALYTICS",
        "High on the mechanics. NOT PUBLISHED on price for all three.",
    ],
    [
        A,
        "Quality management / WEM add-on",
        "Recording evaluation, scorecards, calibration and workforce "
        "management.",
        "billing",
        "A per-seat licence everywhere, with a licensing subtlety on Five9 that "
        "catches buyers out.",
        "Not a published rate. Genesys: gated on \"Genesys Cloud CX 1 WEM "
        "Add-on II, Genesys Cloud CX 2, Genesys Cloud CX 3, or Genesys Cloud CX "
        "4 license\", and the WEM add-on carries its own fair-use allocation "
        "(+1,400 transcription minutes per seat). Dialpad: AI Scorecards, AI "
        "CSAT and Dialpad WFM each marked \"Optional Add-on\" at some tier "
        "(2026-09-08). Five9, verbatim: \"WEM offered on a named-basis. When "
        "named seats required exceeds concurrent seats sold, additional sold as "
        "add-ons. Vendor choice: Five9 or existing WEM partners Verint (VCS) or "
        "Calabrio.\"",
        "Per seat per month.",
        "n/a.",
        "seat / organisation.",
        "Billing admin.",
        "All three NOT PUBLISHED.",
        "Evaluations are employment records; the licence decides who can create "
        "them.",
        "Consumes recordings. Feeds Area 6 in full.",
        "Licensed at tier level with an allowance attached, so the WEM add-on "
        "brings the transcription minutes QM needs. [GEN-AGEVAL; GEN-FAIR]",
        "Three separately licensable pieces (scorecards, CSAT, WFM) rather than "
        "one WEM bundle, which lets a customer buy only what they use. Scorecard "
        "dispute management additionally needs Premium AND the Scorecard "
        "add-on. [Dialpad pricing matrix 2026-09-08; DP-DISPUTE]",
        "Named-basis WEM against concurrent-basis VCC, with an explicit "
        "overflow rule. Vendor choice between Five9, Verint and Calabrio means "
        "the price and the feature set both vary by choice. [Five9 pricing page "
        "2026-09-08]",
        "Five9's named-vs-concurrent mismatch is the single most likely source "
        "of an unexpected invoice line found in this workbook: buy 100 "
        "concurrent VCC seats for a 250-person three-shift centre and you still "
        "need 250 named WEM seats. Dialpad's unbundling is the most flexible "
        "and the most granular - and its gating of the DISPUTE workflow behind "
        "the top tier plus an add-on is the least defensible line in the whole "
        "exercise. Genesys attaching an allowance to the add-on is the cleanest "
        "design.",
        "One WEM licence per seat, on the same counting basis as the base seat. "
        "Never license quality scoring and the right to contest a score "
        "separately.",
        "GEN-AGEVAL; GEN-FAIR; Dialpad pricing matrix 2026-09-08; DP-DISPUTE; "
        "Five9 pricing page 2026-09-08",
        "High on the mechanics. NOT PUBLISHED on price.",
    ],
    [
        A,
        "Additional local numbers",
        "Phone numbers beyond the one that comes with a seat.",
        "billing",
        "A monthly rental. Entitlement is published; the rate is not.",
        "Not a published rate. Dialpad entitlement: \"Business phone numbers "
        "(per user): 1 local number\" on all three Connect tiers, with "
        "\"Additional numbers (individuals): Local or international\" available "
        "only on Pro and Enterprise (2026-09-08) - so on Standard a user cannot "
        "have a second number at any price.",
        "Per number per month.",
        "n/a.",
        "user / office / site.",
        "Number admin and billing admin.",
        "Chargeable per number per month at all three; rates NOT PUBLISHED "
        "anywhere.",
        "The number-to-person map is PII.",
        "Feeds rental billing and E911 registration (each number that can dial "
        "out attracts an E911 fee on Dialpad).",
        "\"Purchase DID numbers\" documents the flow; number rental pricing NOT "
        "PUBLISHED. Number Setup Charges appear as a named invoice item under "
        "Telco usage charges. [Genesys 'Purchase DID numbers'; GEN-INVEX]",
        "Entitlement published per tier; per-number price NOT PUBLISHED. "
        "[Dialpad pricing matrix 2026-09-08]",
        "Numbers Self-Service is a documented product area; price NOT "
        "PUBLISHED. [Five9 Numbers Self-Service]",
        "None of the three publishes a per-number monthly rate, which given how "
        "simple and how predictable that cost is, is the least excusable "
        "omission in this Area. Genesys at least names \"Number Setup Charges\" "
        "on the invoice so the customer knows a one-off exists. Dialpad's "
        "structural gate - no second number at all on Standard - is a more "
        "honest constraint than an unpublished price.",
        "Publish a per-number monthly rate and any setup charge, and ship the "
        "Number Inventory report from Area 8 so unassigned numbers still "
        "billing are visible.",
        "Genesys purchase DID article; GEN-INVEX; Dialpad pricing matrix "
        "2026-09-08; Five9 Numbers Self-Service",
        "High that no vendor publishes a number rental rate.",
    ],
    [
        A,
        "Toll-free numbers and toll-free inbound minutes",
        "Numbers where you pay for the caller's call - a rental plus a "
        "per-minute charge.",
        "billing",
        "Two charges on one number. The per-minute half is billed on every plan "
        "at every vendor.",
        "Rental: NOT PUBLISHED anywhere. Per-minute: Dialpad implies $0.02/min "
        "US toll-free inbound, rounded UP to the whole minute - \"If someone "
        "dials a Toll-free number and it connects, but hangs up quickly, that "
        "might result in a $0.02 charge. If the call connects and lasts just "
        "over a minute (like 62 seconds), the charge would be $0.04\" - and "
        "\"Inbound calls to toll-free lines will be billed for Users on all "
        "plan types.\" Genesys names \"Toll-Free Calling Service\" as an "
        "invoice line without a rate. Five9: NOT PUBLISHED, but ships Inbound "
        "Toll-Free Cost reports with a \"Bill time (rounded)\" column.",
        "Per minute inbound; per number per month rental.",
        "Five9 reports it as a standard report; the others through usage "
        "exports.",
        "number / DNIS / ANI area code.",
        "Billing admin; Five9 exposes cost to reporting users.",
        "The only usage type nobody bundles. Toll-free is chargeable on Dialpad "
        "\"for Users on all plan types\" including the otherwise-unlimited "
        "Connect tiers.",
        "None.",
        "Consumes the CDR. Feeds campaign cost analysis.",
        "\"Toll-Free Calling Service\" is a named invoice line under Telco "
        "usage charges; rate NOT PUBLISHED. Toll-free number support is listed "
        "in the platform. [GEN-INVEX]",
        "Published rounding and an implied rate, charged on every plan, with "
        "toll-free support listed on all Connect tiers and a separate "
        "toll-free-on-meetings article. [DP-CALLRATE; Dialpad pricing matrix "
        "2026-09-08]",
        "Two dedicated cost reports (Inbound Toll-Free Cost, and by Area Code) "
        "with Bill time (rounded), Calls, Cost, Date and DNIS. Rate NOT "
        "PUBLISHED. [F9-STD campaign-reports]",
        "Five9's toll-free COST reporting is the best of the three and Dialpad's "
        "published rounding is the most honest - and the two together show why "
        "this row matters: at $0.02/min with whole-minute rounding, a toll-free "
        "line taking 20,000 calls a month averaging 90 seconds bills 40,000 "
        "minutes rather than 30,000. The rounding costs a third of the line. "
        "Nobody publishes the rental.",
        "Publish the toll-free rental and the per-minute rate, rate in 6-second "
        "increments, and ship a toll-free cost report per number as Five9 does.",
        "GEN-INVEX; DP-CALLRATE; Dialpad pricing matrix 2026-09-08; F9-STD",
        "High on mechanism. Rental NOT PUBLISHED anywhere.",
    ],
    [
        A,
        "International dialling",
        "Calls outside the home country, rated per destination.",
        "billing",
        "The highest per-minute rates on the platform and the primary fraud "
        "target.",
        "Per-destination per-minute rates. Dialpad publishes a public rate "
        "table with a currency selector (USD, CAD, AUD, GBP, NZD, EUR); "
        "per-country figures render client-side and were NOT CAPTURED here. A "
        "\"Global Unlimited Calling\" add-on is sold with a published \"Public "
        "Rate ($USD/minute)\" column per country. Genesys names \"Inbound and "
        "Outbound Calling Service\" and \"Call Surcharges\" as invoice lines "
        "without rates. Five9: NOT PUBLISHED.",
        "Per minute per destination.",
        "Usage exports.",
        "destination country / prefix / user.",
        "Billing admin; enabling a high-cost destination is a support request "
        "on Dialpad.",
        "Rated per destination everywhere. Only Dialpad publishes a public rate "
        "card.",
        "This is the row where a compromised account produces a five-figure "
        "bill overnight - see Area 12.",
        "Consumes the CDR. Feeds fraud controls.",
        "Named as invoice lines (\"Inbound and Outbound Calling Service, Call "
        "Surcharges\") with a reconciliation article; rates NOT PUBLISHED. "
        "[GEN-INVEX]",
        "Public per-country rate table plus an unlimited add-on, with high-cost "
        "destinations blocked by default and unblocked only on written request. "
        "[DP-RATES; DP-CALLRATE]",
        "NOT PUBLISHED. [Five9 pricing page 2026-09-08]",
        "Dialpad is the only vendor a buyer can price-check without a sales "
        "call, and its default-block on high-cost jurisdictions is the "
        "strongest published fraud control across all three. The \"Call "
        "Surcharges\" line on the Genesys invoice is worth noting as a category "
        "- surcharges on top of the per-minute rate are common in wholesale "
        "telecoms and are exactly the kind of charge that should be a named "
        "line rather than folded into a rate.",
        "Publish our own per-country rate card, name any surcharge as a "
        "separate invoice line, and block high-cost destinations by default.",
        "GEN-INVEX; DP-RATES; DP-CALLRATE; Five9 pricing page 2026-09-08",
        "High for Dialpad. NOT PUBLISHED for the other two.",
    ],
    [
        A,
        "Campaign / dialer seats",
        "The licence to run outbound campaigns.",
        "billing",
        "A whole product line on one vendor, an included capability on another, "
        "and a deferred meter on the third.",
        "Dialpad Sell is a separate product line at $39/$95/$150 per user per "
        "month annual ($49/$110/$170 monthly), 2026-09-08. Five9: the VCC seat "
        "footnote includes \"dialer\" in every bundle. Genesys: an Outbound "
        "dialing campaigns ADD-ON exists with a fair-use allocation of 15,000 "
        "call attempts per named user per month and a published overage of "
        "$0.0050 per attempt USD - but the programme is DEFERRED: \"The launch "
        "of the Genesys Cloud Outbound Dialing Campaigns Fair Usage Pricing "
        "program has been deferred and will not take effect on August 17, 2026 "
        "as previously announced.\"",
        "Per seat per month; the Genesys meter would be per call attempt.",
        "n/a.",
        "seat / campaign.",
        "Billing admin.",
        "See column F. Genesys's definition of a billable attempt is unusually "
        "broad and worth quoting: \"calls that result in a busy, no answer, "
        "answering machine, or network failure, are ALL counted... The only "
        "call attempts not counted would be ones that a campaign would skip due "
        "to an invalid phone number, unable to dial due to time zone, or skipped "
        "due to a rule or policy.\"",
        "Dialer usage is regulated - see Area 12.",
        "Feeds the campaign reporting in Areas 1 and 4.",
        "A deferred consumption meter on call ATTEMPTS, at 15,000 per named "
        "user with a $0.0050 overage and invoice code GC-170-NV-OUTCALLOVER. "
        "Not currently in effect. [GEN-FAIR]",
        "A separate product line with published per-seat prices at three tiers. "
        "[Dialpad pricing page 2026-09-08]",
        "Included in every published bundle. [Five9 pricing page 2026-09-08]",
        "Three completely different commercial answers to the same capability: "
        "Dialpad sells it as a product, Five9 bundles it, Genesys was about to "
        "meter it and stopped. Genesys's deferred attempt-based meter is the "
        "one to watch - metering attempts rather than seats prices the dialer "
        "by how hard it is worked, which is economically right and "
        "operationally alarming, because a predictive dialer at 3:1 pacing "
        "generates three billable attempts per conversation. That the launch "
        "was deferred suggests the market pushed back.",
        "Include the dialer in the contact-centre seat. If it is ever metered, "
        "meter CONNECTS rather than attempts - metering attempts penalises the "
        "customer for bad list data they may not control.",
        "GEN-FAIR; Dialpad pricing page 2026-09-08; Five9 pricing page "
        "2026-09-08",
        "High.",
    ],
    [
        A,
        "CRM and UC connectors",
        "Pre-built integrations to Salesforce, ServiceNow, Teams and the rest.",
        "billing",
        "Included, bundled-with-choice, or tier-gated depending on vendor.",
        "Not a published rate. Five9: \"Choice of Adapters3: CRM, UC\" included "
        "in every bundle, with the footnote \"UC/CRM: Microsoft Teams, Zoom, "
        "RingCentral and ATT Office@hand. CRM: Salesforce, ServiceNow, "
        "Dynamics, Zendesk, or Oracle\" - note \"choice of\", i.e. one of each, "
        "not all. Dialpad: Salesforce, Microsoft Teams, HubSpot, ServiceNow, "
        "Zapier, Zendesk and Slack are blank on Connect Standard and included "
        "on Pro and Enterprise; Google Workspace is included on all three "
        "(2026-09-08). Genesys: AppFoundry third-party applications with four "
        "published licensing models - Site License, User License, Metered Sum "
        "Usage, Metered High Water Mark, and Mimic.",
        "Per seat or per site per month.",
        "n/a.",
        "organisation.",
        "Billing admin.",
        "Five9 includes one CRM and one UC adapter per bundle; additional ones "
        "would be add-ons. Dialpad gates them behind Pro. Genesys prices them "
        "per AppFoundry partner. All NOT PUBLISHED.",
        "A connector moves customer data into a third-party system, which "
        "changes the data-processing picture.",
        "Feeds screen pop, activity logging and CRM-side reporting.",
        "The most sophisticated published model: AppFoundry partners bill "
        "through Genesys under five part types - Site License (\"Quantity "
        "always equals one\"), User License (\"based on a logged in user... and "
        "presence of the Premium Applications unique permission\"), Metered Sum "
        "Usage (\"minutes, API hits, visits, interactions, storage gigs\"), "
        "Metered High Water Mark (\"unit types without much fluctuation such as "
        "Wallboards\") and Mimic (\"based on the base agent license count of "
        "the entire Genesys Cloud organization\"). Partners submit usage daily "
        "via the AppFoundry billing API. [GEN-INVEX]",
        "Tier-gated rather than separately priced: no third-party integrations "
        "on Standard except Google Workspace. [Dialpad pricing matrix "
        "2026-09-08]",
        "One CRM and one UC adapter included per bundle from a named list. "
        "[Five9 pricing page 2026-09-08]",
        "Genesys's five part types are the most complete marketplace billing "
        "model published by anyone here, and \"Metered High Water Mark\" is a "
        "genuinely useful unit for things like wallboards where a peak is the "
        "right measure and a sum is not. Dialpad putting integrations behind "
        "Pro is the sharpest gate - a Standard customer has no CRM integration "
        "at any price. Five9's \"choice of\" wording is the one to read "
        "carefully: one adapter, not the list.",
        "Include the common connectors in the base seat. If a marketplace is "
        "built, publish the part types up front - Genesys's five are a good "
        "starting taxonomy.",
        "GEN-INVEX; Dialpad pricing matrix 2026-09-08; Five9 pricing page "
        "2026-09-08",
        "High on the mechanics. NOT PUBLISHED on price.",
    ],
    [
        A,
        "API usage and overage",
        "Paying for programmatic access by the request.",
        "billing",
        "Metered and billed on one vendor, a plan feature on another, free and "
        "throttled on the third.",
        "Genesys: allocation per billable user per month (Named: Communicate "
        "10,000; CX 1 75,000; CX 2 110,000; CX 2 Digital 110,000; CX 3 140,000; "
        "CX 3 Digital 140,000; CX 4 180,000; EX 75,000), overage $0.0001 per "
        "request USD (0.00011 CAD, 0.00013 AUD, 0.00014 NZD, 0.00007 GBP, "
        "0.00008 EUR, 0.0004 BRL, 0.012 JPY, 0.00142 ZAR). Dialpad: not "
        "metered; API access is a plan feature (\"Open APIs & webhooks\" blank "
        "on Connect Standard, present on Pro and Enterprise, 2026-09-08). "
        "Five9: not metered.",
        "Per request, monthly, in arrears.",
        "Genesys: Billing & Usage page.",
        "organisation / OAuth client.",
        "Billing admin.",
        "Genesys's published worked example: 505,992 requests against a 182,000 "
        "allowance -> 323,992 overage x $0.0001 = $32.40.",
        "None.",
        "Consumes integrations. Feeds the invoice.",
        "Metered with a published allocation and multi-currency rate. "
        "[GEN-FAIR; GEN-INV]",
        "Not metered; gated by plan and throttled at 20 requests/second per "
        "company. NOT METERED. [DP-RATE; Dialpad pricing matrix 2026-09-08]",
        "Not metered; throttled at 5 rps per user, 5 parallel users. NOT "
        "METERED. [F9-RATE]",
        "Genesys is alone in charging for API calls, and the allocations are "
        "generous enough that only a genuinely heavy integration would exceed "
        "them - 110,000 requests per seat per month on CX 2 is about 150 "
        "requests per seat per hour. The risk is not the price, it is that a "
        "looping integration converts a bug into an invoice. Dialpad selling "
        "API ACCESS as a Pro-tier feature is the more restrictive position: no "
        "amount of money buys API access on Standard.",
        "Do not bill for API requests. Rate-limit and return 429; a broken "
        "integration should fail, not invoice.",
        "GEN-FAIR; GEN-INV; DP-RATE; Dialpad pricing matrix 2026-09-08; F9-RATE",
        "High.",
    ],
    [
        A,
        "Compliance add-ons",
        "Capabilities bought specifically to satisfy a regulator.",
        "billing",
        "Scattered across the three vendors' add-on lists rather than grouped, "
        "which makes them easy to miss when scoping.",
        "Not a published rate. Named compliance-adjacent products: Five9 Secure "
        "Pay (PCI), Five9 Emergency Services (E911), Pindrop Integration "
        "(fraud/authentication), Number Reputation; Genesys speech and text "
        "analytics upgrade (used for compliance monitoring) and PCI DSS "
        "compliance features; Dialpad SMS registration (brand and campaign, "
        "mandatory for A2P) and all-party consent exception lists.",
        "Per term or per event.",
        "n/a.",
        "organisation.",
        "Billing admin.",
        "All NOT PUBLISHED except Dialpad's SMS registration fees, which are "
        "documented as existing without an amount: \"Brand registration fees "
        "apply for every brand application. Costs will vary depending on your "
        "brand, you may see charges for Brand Registration and/or Brand "
        "Vetting\" and \"You will have a one-time setup fee for your Campaign "
        "registration, with monthly recurring fees that vary depending on your "
        "type of messaging campaign.\"",
        "These are the controls in Area 13; this row is their price.",
        "Feeds regulatory compliance.",
        "PCI DSS is documented as a compliance posture with secure IVR and "
        "secure pause/resume capabilities; pricing NOT PUBLISHED. [Genesys "
        "'PCI DSS compliance'; GEN-GLOS secure-ivr]",
        "SMS brand and campaign registration are mandatory and fee-bearing, "
        "with both a one-time setup and monthly recurring components, amounts "
        "varying by campaign type. [DP-TAXES; Dialpad SMS registration "
        "articles]",
        "Secure Pay, Five9 Emergency Services, Pindrop Integration and Number "
        "Reputation are named products; prices NOT PUBLISHED. [Five9 "
        "documentation portal product list]",
        "Dialpad is the only one to publish that A2P registration carries both "
        "a setup fee and a monthly recurring fee, which for anyone planning an "
        "SMS programme is a material and frequently-missed cost. Five9 has the "
        "widest named compliance product set. Nobody prices any of it, so "
        "compliance scoping cannot be costed from public information at any of "
        "the three.",
        "Group compliance capabilities as a named set with published prices, "
        "and surface A2P registration fees at the point a customer enables SMS "
        "rather than on the first invoice.",
        "Genesys PCI DSS article; GEN-GLOS; DP-TAXES; Dialpad SMS registration "
        "articles; Five9 product list",
        "High that these exist. NOT PUBLISHED on price.",
    ],
    [
        A,
        "E911 and emergency services",
        "The regulatory obligation to route emergency calls, and the fee that "
        "recovers it.",
        "billing",
        "A per-user per-month recovery fee, published by exactly one vendor.",
        "Dialpad, verbatim: \"The e911 Regulatory Recovery fee of $0.99 is "
        "charged for each line of Dialpad.com services that have the ability to "
        "place outbound calls. The E911 charge is per month, per User. If your "
        "account is billed annually you will be charged for 12 months at the "
        "time of purchase.\" Rationale, verbatim: \"Dialpad is required to "
        "provide Emergency 911 (e911) services by the Federal Communications "
        "Commission (FCC). The FCC allows us to charge a recurring monthly fee "
        "that is used for next generation costs to support computer software "
        "and hardware upgrades that allow public safety answering points "
        "(PSAPs) to send assistance to the registered location of a 911 "
        "caller.\"",
        "Per user per month; front-loaded 12 months on annual accounts.",
        "Appears on the invoice under Taxes and fees.",
        "per line able to dial out.",
        "Billing admin.",
        "$0.99 per user per month (Dialpad, 2026-09-08). Genesys and Five9: NOT "
        "PUBLISHED.",
        "E911 address registration is a safety obligation as well as a "
        "regulatory one; Genesys defines an ELIN (Emergency Location "
        "Identification Number) concept in its glossary.",
        "Feeds the invoice and the emergency-routing configuration.",
        "Emergency dialling and ELIN are documented capabilities; an E911 "
        "recovery fee is NOT PUBLISHED. [GEN-GLOS emergency-dialing/elin]",
        "Published at $0.99 per user per month with the basis (any line able to "
        "place outbound calls) and the annual front-loading both stated. "
        "[DP-E911; DP-TAXES]",
        "Five9 Emergency Services is a named product area with an administrator "
        "role; a fee is NOT PUBLISHED. [Five9 Emergency Services documentation]",
        "Dialpad publishing $0.99 per user per month, the exact basis, and the "
        "annual front-loading is the single clearest fee disclosure in this "
        "workbook and should be the model. The basis matters as much as the "
        "amount: \"each line... that has the ability to place outbound calls\" "
        "means a common-area phone or a room device attracts the fee too, which "
        "buyers do not expect. Neither other vendor publishes anything.",
        "Publish the E911 recovery fee, its per-line basis, and whether annual "
        "billing front-loads it. Charge it only on lines that can actually dial "
        "out, and say so.",
        "GEN-GLOS; DP-E911; DP-TAXES; Five9 Emergency Services documentation",
        "High for Dialpad. NOT PUBLISHED for the other two.",
    ],
    [
        A,
        "Porting fees",
        "The cost of bringing existing numbers across.",
        "billing",
        "A one-off per request and per number, varying wildly by country. One "
        "vendor publishes the whole table.",
        "Dialpad publishes a per-country table with two separate fees - \"Per "
        "Request Porting Fee (USD)\" and \"Per Number Porting Fee (USD)\" - "
        "split by geographic and toll-free, alongside lead time and required "
        "documents. Examples, verbatim from the table: Canada geographic "
        "$0.00/$0.00 and toll-free $0.00/$5.00; Puerto Rico $0.00 per request "
        "and $2.00/$5.00 per number; Panama toll-free $0.00 per request and "
        "$6.00 per number; Austria $33.50 per request and $25.50 geographic / "
        "$47.00 toll-free per number; Belgium toll-free $121.50 per request and "
        "$0.00 per number; Czech Republic $28.50/$25.00 per request and $37.50 "
        "per number; Peru $10.88 geographic / $58.00 toll-free per number. "
        "Genesys and Five9: NOT PUBLISHED.",
        "One-off per port request and per number.",
        "n/a.",
        "per port order.",
        "Number admin / billing admin.",
        "See column F. Dialpad also publishes lead times (Canada geographic "
        "7-10 business days; Bulgaria 35 business days; Panama toll-free 45 "
        "business days) and the documents required per country.",
        "A porting request carries a Letter of Authorisation and often company "
        "registration documents and a director's photo ID - a real personal-"
        "data transfer.",
        "Feeds number inventory.",
        "Number porting is supported; \"Number Setup Charges\" appear as an "
        "invoice line under Telco usage charges. Porting fees NOT PUBLISHED. "
        "[GEN-INVEX]",
        "A full published fee and lead-time table by country and number type, "
        "with required documents. \"Number porting: Local & toll-free (all "
        "tiers)\" on the pricing matrix. [DP-PORT; Dialpad pricing matrix "
        "2026-09-08]",
        "NOT PUBLISHED. [Five9 documentation]",
        "Dialpad's porting table is the most useful single commercial document "
        "found in this exercise and there is no equivalent at either other "
        "vendor. It answers three questions at once - can I port, how long, how "
        "much - for dozens of countries. The spread is the finding: porting a "
        "toll-free number into Belgium costs $121.50 per request while Canada "
        "is free, and a European port can take 35 business days. Anyone "
        "planning a multi-country migration cannot budget it from Genesys's or "
        "Five9's public information.",
        "Publish a porting fee and lead-time table by country and number type, "
        "including the documents required. It reduces pre-sales effort and "
        "prevents the most common migration surprise.",
        "GEN-INVEX; DP-PORT; Dialpad pricing matrix 2026-09-08; Five9 "
        "documentation (absent)",
        "High for Dialpad. NOT PUBLISHED for the other two.",
    ],
    [
        A,
        "Taxes and regulatory recovery fees",
        "The line items after the subtotal that nobody quotes and everybody "
        "pays.",
        "billing",
        "Pass-through taxes plus vendor-defined recovery fees. The second "
        "category is discretionary and is where vendors differ.",
        "Dialpad publishes the full taxonomy: SMS Messaging Registration - "
        "Brand Registration (\"fees apply for every brand application. Costs "
        "will vary depending on your brand, you may see charges for Brand "
        "Registration and/or Brand Vetting\"); SMS Messaging Registration - "
        "Campaign Registration (\"a one-time setup fee... with monthly "
        "recurring fees that vary depending on your type of messaging "
        "campaign\"); Federal Universal Service Fund (\"The Federal "
        "Communications Commission (FCC) sets the applicable USF rate on a "
        "quarterly basis and is subject to change\"); Federal Cost Recovery Fee "
        "(TRS Fund); Compliance and Administrative Cost Recovery Fee (\"a "
        "taxable item by your local jurisdiction and is billed per month, per "
        "User\"); E911 Regulatory Recovery Fee ($0.99/user/month); State and "
        "Local Taxes; Canadian GST/HST. Basis: \"These local, state, and "
        "federal assessments are based on your Company's billing address.\"",
        "Monthly, per user or per account; USF varies quarterly.",
        "Shown on the invoice with a Show control to expand each item.",
        "company billing address.",
        "Billing admin.",
        "This row IS the fee stack. Dialpad's headline caveat: \"Prices shown "
        "exclude applicable taxes, regulatory fees, and surcharges which will "
        "be added at checkout.\" Annual accounts pay 12 months of these fees up "
        "front.",
        "Tax jurisdiction is determined by billing address, which is a "
        "compliance question in its own right for multi-country customers.",
        "Feeds the invoice total.",
        "\"Taxes and fees include federal, state, and local taxes and fees that "
        "apply to your Genesys Cloud charges\" - named as an invoice section "
        "with no taxonomy published. [GEN-INVEX]",
        "The most complete published fee taxonomy of the three, with a "
        "rationale for each fee, the basis (per user per month), the "
        "front-loading rule for annual accounts, and links to the FCC and CRA "
        "for the underlying schemes. [DP-TAXES]",
        "NOT PUBLISHED beyond the pricing page's silence on tax. [Five9 pricing "
        "page 2026-09-08]",
        "Dialpad's fee disclosure is genuinely best-in-class and worth copying "
        "in structure: name every fee, explain why it exists, state the basis, "
        "and say what happens on annual billing. Two of these are vendor "
        "DISCRETIONARY rather than pass-through - the Compliance and "
        "Administrative Cost Recovery Fee and, arguably, the E911 recovery fee "
        "- and Dialpad says so by explaining that the FCC \"allows us to charge\" "
        "rather than requires it. That candour is unusual. The practical "
        "warning for buyers: a $15 seat is not a $15 seat once per-user monthly "
        "recovery fees are added, and neither Genesys nor Five9 publishes "
        "enough to estimate the difference.",
        "Publish the full fee taxonomy with a rationale and a basis for each, "
        "separate pass-through taxes from discretionary recovery fees, and show "
        "an all-in per-seat estimate at the point of quote. Never let the fee "
        "stack be a surprise on invoice one.",
        "GEN-INVEX; DP-TAXES; Dialpad pricing page 2026-09-08; Five9 pricing "
        "page 2026-09-08",
        "High for Dialpad. NOT PUBLISHED for the other two.",
    ],
]
