# -*- coding: utf-8 -*-
"""Area 8 - Telephony & communications usage reporting.

The raw counters that billing is rated from. Every row here is a meter, not a
KPI: it exists to be multiplied by a rate in Areas 9-11.

Source keys as in Areas 1-7, plus:
  GEN-FAIR    help.mypurecloud.com/articles/genesys-cloud-fair-use-policy/
              (modified 2026-08-31, captured 2026-09-08)
  GEN-INV     help.mypurecloud.com/articles/resource-usage-on-your-invoice/
  GEN-STORE   help.mypurecloud.com/articles/genesys-cloud-data-storage-
              allocation/
  DP-RATES    www.dialpad.com/rates/ (captured 2026-09-08)
  DP-CREDITS  help.dialpad.com/docs/dialpad-credits-and-usage
  DP-CALLRATE help.dialpad.com/docs/call-rate-faqs
  F9-OPS      Five9 Operational Summary Reports chapter
"""

SHEET = "8 Usage counters"

A = "8 Usage counters"

ROWS = [
    [
        A,
        "Domestic voice minutes (in / out)",
        "Minutes of calls to and from numbers in your own country.",
        "usage-counter",
        "Counted from the CDR's billable duration per leg. The commercially "
        "interesting part is that 'domestic' is free on a UC seat and metered "
        "on a contact-centre seat at two of the three vendors.",
        "Unit: minutes. Dialpad: \"Calls are billed per minute\"; Connect seats "
        "get \"Unlimited calls within your billing country, the U.S. and "
        "Canada\", while \"Dialpad Support and Dialpad Sell seats are charged "
        "at $0.01/min for inbound calls, $0.02/min for outbound calls... within "
        "the United States and Canada\" (2026-09-08). Genesys meters BYOC Cloud "
        "trunk minutes at $0.00120/min \"based on 1/10th of a minute (6 second) "
        "intervals, and rounded up to the nearest 1/10th of a minute\". Five9: "
        "the VCC seat footnote implies inclusive voice; per-minute rates NOT "
        "PUBLISHED.",
        "Per call leg, per number, per direction, per day. Available on a "
        "billing cycle rather than in near real time.",
        "Genesys usage reports incl. CDRs: EU one year, US and AP five years, "
        "CSV. Dialpad: \"Export CSV of monthly usage\" from Billing > Credits "
        "and Usage. Five9: standard reports with a Cost column.",
        "company / office / number / trunk / country / direction.",
        "Billing admin. Dialpad splits it: \"Company admin - View usage across "
        "all offices. Usage History includes an Office column and filter. "
        "Office admin - View usage for your assigned office only.\"",
        "This counter IS the charge. See Area 9 for the rate mechanics.",
        "Contains called and calling numbers.",
        "Consumes the CDR. Feeds rating, invoicing and spend controls.",
        "Metered as BYOC Cloud trunk minutes with a per-tier allocation (1,000 "
        "min on Communicate, 5,000 on CX 1/CX 2/CX 3/CX 4, Named) and a "
        "published overage in nine currencies. Genesys Cloud Voice minutes are "
        "priced separately and NOT PUBLISHED. [GEN-FAIR]",
        "Two different products in one platform: unlimited domestic on Connect, "
        "metered domestic on Support and Sell at $0.01/min inbound and "
        "$0.02/min outbound. Billed per minute, not per second. [DP-RATES; "
        "DP-CALLRATE]",
        "The pricing footnote states the VCC seat \"includes Agent Desktop "
        "Plus, Geo Redundancy, SRTP, Call Recording, ACD, IVR, dialer, "
        "reporting queue management\" without naming a minute allowance, and "
        "\"usage-based pricing may apply\". Reported through Inbound Toll-Free "
        "Cost and Outbound Campaign Costs with a \"Bill time (rounded)\" data "
        "source. Per-minute rate NOT PUBLISHED. [Five9 pricing page 2026-09-08; "
        "F9-STD campaign-reports]",
        "The single most commercially significant divergence in the workbook: "
        "Dialpad charges its CONTACT-CENTRE seats per domestic minute while "
        "giving its UC seats unlimited domestic calling. A 100-agent centre "
        "handling 6-minute calls at 40 calls a day per agent is roughly 480,000 "
        "inbound minutes a month, or about $4,800 on top of the seat price. "
        "Buyers comparing $80/seat Dialpad Support against an inclusive-minutes "
        "competitor are not comparing like with like. Genesys meters only the "
        "BYOC trunk, at a fifth of a US cent per minute. Five9 publishes "
        "nothing and says usage may apply. Rounding also differs: Genesys to "
        "6-second increments rounded up, Dialpad to the whole minute rounded "
        "up.",
        "Meter bill-seconds per leg from the CDR, rate in 6-second increments "
        "rounded up (the Genesys mechanic - it is the fairest published one and "
        "materially cheaper for customers than whole-minute rounding), and "
        "state on the invoice which increment was applied. Do not meter "
        "domestic inbound on a contact-centre seat.",
        "GEN-FAIR; DP-RATES; DP-CALLRATE; Five9 pricing page 2026-09-08; F9-STD",
        "High.",
    ],
    [
        A,
        "International minutes",
        "Minutes to and from numbers outside your own country.",
        "usage-counter",
        "Rated from a per-country rate table. Also the primary fraud surface, "
        "which is why two of the three gate high-cost destinations by default.",
        "Unit: minutes, per destination country/prefix. Dialpad: "
        "\"International calling rates apply for calls placed outside of your "
        "country, the US, and Canada\", with a per-country rate table offered "
        "in USD, CAD, AUD, GBP, NZD and EUR. Per-country figures are rendered "
        "client-side and were NOT CAPTURED here. Genesys and Five9: per-country "
        "rates NOT PUBLISHED.",
        "Per call leg, per destination; billing cycle.",
        "As domestic minutes.",
        "company / office / user / destination country.",
        "Billing admin; enabling a destination is a support request on Dialpad.",
        "Rated per destination. Dialpad sells a \"Global Unlimited Calling\" "
        "add-on with a published \"Public Rate ($USD/minute)\" column per "
        "country in its help centre. Genesys and Five9 quote-only.",
        "The highest-risk usage type. Dialpad's control - see Area 12 - is the "
        "clearest published example of structural fraud prevention.",
        "Consumes the CDR. Feeds rating and, critically, fraud detection.",
        "International rates are not published in the Resource Center; only "
        "BYOC trunk minutes carry a published rate. NOT PUBLISHED. [GEN-FAIR]",
        "A public per-country rate table with a currency selector, plus a "
        "Global Unlimited Calling add-on with per-country public rates listed in "
        "the help centre. High-cost destinations are blocked by default: "
        "\"Dialpad helps protect its customers from potential toll fraud by "
        "disabling calls to certain high-cost jurisdictions by default... we "
        "ask customers to submit a request in writing to customer service to "
        "enable calls to a given high-cost jurisdiction.\" Satellite calling "
        "also requires a support request. [DP-RATES; DP-CALLRATE; Dialpad "
        "'Global Unlimited Calling add-on']",
        "Not published. NOT PUBLISHED. [Five9 pricing page 2026-09-08]",
        "Only Dialpad publishes a public international rate card at all, which "
        "for a buyer is a real differentiator - the other two require a quote "
        "to know what a call to Nigeria costs. Dialpad's default-block on "
        "high-cost jurisdictions with a written-request unblock is the strongest "
        "published toll-fraud control of the three and is the one design here "
        "worth copying without modification.",
        "Publish our own per-country rate table (never a competitor's), meter "
        "per destination prefix, and block high-cost destinations by default "
        "with an explicit written unblock. Our own rates, our own screen.",
        "DP-RATES; DP-CALLRATE; Dialpad Global Unlimited Calling article; "
        "GEN-FAIR; Five9 pricing page 2026-09-08",
        "High for Dialpad's mechanism. High that Genesys and Five9 publish no "
        "international rates.",
    ],
    [
        A,
        "Toll-free inbound minutes",
        "Minutes on numbers where you pay for the caller's call.",
        "usage-counter",
        "Always chargeable, on every plan, at every vendor - the one usage type "
        "nobody bundles. Rounding is the thing to watch.",
        "Unit: minutes, rounded UP to the whole minute on Dialpad: \"Toll-free "
        "numbers are billed by the minute (not by the second). If someone dials "
        "a Toll-free number and it connects, but hangs up quickly, that might "
        "result in a $0.02 charge. If the call connects and lasts just over a "
        "minute (like 62 seconds), the charge would be $0.04.\" That implies a "
        "$0.02/min US toll-free inbound rate and 100% rounding overhead on a "
        "62-second call. \"Inbound calls to toll-free lines will be billed for "
        "Users on all plan types.\"",
        "Per call, per toll-free number, per day.",
        "Five9 reports it directly as a standard report; the others through "
        "usage exports.",
        "company / office / DNIS / ANI area code.",
        "Billing admin; Five9 exposes it to reporting users as a report.",
        "Chargeable everywhere. Dialpad's implied $0.02/min is the only "
        "published toll-free rate found across the three.",
        "Called and calling numbers.",
        "Consumes the CDR. Feeds rating and campaign cost analysis.",
        "Not separately published; toll-free is part of number and voice "
        "pricing which is NOT PUBLISHED. [GEN-FAIR]",
        "Billed on all plan types, per whole minute rounded up, with the worked "
        "example above. Meetings toll-free usage is documented separately "
        "(\"Toll-Free Usage on Meetings\"). [DP-CALLRATE; Dialpad 'Toll-free "
        "usage on meetings']",
        "The only vendor of the three that ships toll-free COST as a standard "
        "report: \"Inbound Toll-Free Cost - Displays a cost summary for each "
        "DNIS and date\", with data sources \"Bill time (rounded), Calls, Cost, "
        "Date, DNIS\", plus \"Inbound Toll-Free Cost by Area Code - Displays a "
        "cost summary by date for each DNIS and ANI area code.\" [F9-STD "
        "campaign-reports]",
        "Five9's toll-free cost reports are the best treatment of this counter "
        "anywhere in the three, and \"Bill time (rounded)\" as an explicit data "
        "source is exactly right - it shows the customer the rounded quantity "
        "they are being charged for, not the raw duration. Dialpad publishes "
        "the rate and the rounding but reports the cost only in the billing "
        "area. Whole-minute rounding is expensive and worth naming: on short "
        "calls it can double the bill.",
        "Meter toll-free inbound separately from ordinary inbound, expose BOTH "
        "raw seconds and rounded bill-seconds on the report as Five9 does, and "
        "rate in 6-second increments rather than whole minutes.",
        "GEN-FAIR; DP-CALLRATE; Dialpad toll-free meetings article; F9-STD "
        "campaign-reports",
        "High.",
    ],
    [
        A,
        "On-net vs off-net",
        "Calls that never leave the platform versus calls that reach a carrier.",
        "usage-counter",
        "The distinction that decides whether a call costs anything at all. All "
        "three define it; only Dialpad ties it explicitly to charging.",
        "Not a rate. Dialpad: \"Internal calls are calls between two Dialpad "
        "users in the same office\"; \"External calls are calls between a "
        "Dialpad user and a separate entity... either a non-Dialpad user, or a "
        "Dialpad user in a different office\"; and \"An internal call will be "
        "treated as two separate calls: 1) Leaving the FROM user, and 2) coming "
        "to the TO user\" - which matters for counting, not just costing. "
        "Dialpad-to-Dialpad messages are explicitly unlimited.",
        "Per call, at setup.",
        "With the CDR.",
        "company / office / user.",
        "Billing admin.",
        "On-net is free everywhere it is identified as such. Dialpad states it "
        "for messaging: \"Dialpad-to-Dialpad messages are unlimited.\"",
        "None beyond the CDR.",
        "Consumes call setup. Feeds rating and internal-usage reporting.",
        "Distinguished on the record (internal vs external participants, "
        "remote/peerId), and BYOC trunk minutes are metered only for calls "
        "\"traversing a BYOC Cloud trunk\" - i.e. off-net by construction. "
        "[GEN-FAIR; GEN-API]",
        "Explicitly defined and explicitly free for messaging; the internal "
        "call double-counting rule is published. [DP-KEY; DP-RATES]",
        "Not published as a billing distinction. NOT DOCUMENTED. [Five9 "
        "documentation]",
        "Genesys's construction is the cleanest: the meter is on the TRUNK, so "
        "on-net is free as a consequence of the architecture rather than as a "
        "rule someone has to remember. Dialpad's warning that an internal call "
        "is recorded as two calls is the kind of counting detail that silently "
        "doubles an internal-usage report if you miss it.",
        "Meter on the trunk, not on the call, so on-net is structurally free. "
        "Count an internal call once for reporting even if it produces two "
        "legs.",
        "GEN-FAIR; GEN-API; DP-KEY; DP-RATES; Five9 documentation (absent)",
        "High.",
    ],
    [
        A,
        "Number inventory and assignment",
        "How many phone numbers we hold, of what type, and which are actually "
        "in use.",
        "usage-counter",
        "A rental meter rather than a usage meter - charged per number per "
        "month whether or not it rings.",
        "Unit: numbers held per month, by type (local, toll-free, "
        "international). Rental prices are NOT PUBLISHED by any of the three. "
        "Dialpad's plan matrix states entitlement rather than price: "
        "\"Business phone numbers (per user): 1 local number\" on every Connect "
        "tier, with \"Additional numbers (individuals): Local or international\" "
        "on Pro and Enterprise only (2026-09-08).",
        "Per number, per month.",
        "Number inventory is configuration; the charge appears on the invoice.",
        "company / office / site / number type / country.",
        "Number admin and billing admin.",
        "Chargeable per number per month everywhere; rates NOT PUBLISHED. "
        "Genesys documents the purchase flow (\"Purchase DID numbers\") without "
        "a rate.",
        "A number inventory is not PII, but the assignment map (number -> "
        "person) is.",
        "Consumes provisioning. Feeds rental billing, E911 registration and "
        "number-reputation monitoring (Area 7).",
        "\"Purchase DID numbers\" documents acquisition; number rental pricing "
        "is NOT PUBLISHED. Number inventory is manageable through the telephony "
        "admin surface. [Genesys 'Purchase DID numbers'; GEN-FAIR]",
        "Entitlement is published per tier, price per extra number is NOT "
        "PUBLISHED. \"Number porting: Local & toll-free (all tiers)\"; \"Number "
        "forwarding\" included on all tiers. [Dialpad pricing matrix "
        "2026-09-08]",
        "The Domain Counts Report is the published inventory surface. Numbers "
        "Self-Service is a documented product area. Prices NOT PUBLISHED. "
        "[F9-OPS; Five9 Numbers Self-Service documentation]",
        "None of the three publishes a per-number rental price, which given how "
        "predictable a cost it is, is a straightforwardly buyer-hostile "
        "omission. Five9's Domain Counts Report is the only shipped inventory "
        "REPORT of the three. Dialpad is the only one to publish the "
        "entitlement (one local number per user, additional numbers only on Pro "
        "and above), which at least lets a buyer work out when they will start "
        "paying more.",
        "A Number Inventory report - count by type, country, assignment state "
        "and last-used date - and a published per-number monthly rate. "
        "Unassigned numbers still billing is the most common avoidable line on "
        "a telecom invoice and a report makes it visible.",
        "Genesys 'Purchase DID numbers'; GEN-FAIR; Dialpad pricing matrix "
        "2026-09-08; F9-OPS; Five9 Numbers Self-Service",
        "High that no vendor publishes a number rental rate.",
    ],
    [
        A,
        "SMS / MMS counts and segmentation",
        "How many text messages went out - counted in segments, not in "
        "messages.",
        "usage-counter",
        "The counter most often misunderstood, because one message the user "
        "sent can be several billable segments.",
        "Unit: SEGMENTS, not messages. Genesys: \"SMS exceeding the supported "
        "character limit (160 for GSM, 70 for Unicode) are split into segments "
        "for delivery. Each SMS segment counts separately against your "
        "allocation. For example, a 180-character GSM message is split into two "
        "segments for delivery, each with its own message.\" And for MMS: "
        "\"each image counts separately against your allocation. For example, "
        "an MMS message with three images will have each image counted as a "
        "message.\" Dialpad: \"Messages sent to non-Dialpad numbers have a "
        "character count limit of 1500 characters (160 characters per page). If "
        "your message contains emojis or special characters, the character "
        "count reduces to 63 characters/page.\"",
        "Per segment, per direction.",
        "Genesys tracks it on the Billing & Usage page; Dialpad in Credits and "
        "Usage; Five9 through digital reporting.",
        "company / office / number / direction / message type.",
        "Billing admin.",
        "Genesys BYO SMS overage $0.00200 per message USD (0.00220 CAD, 0.00260 "
        "AUD, 0.00280 NZD, 0.00140 GBP, 0.00160 EUR, 0.00800 BRL, 0.24000 JPY, "
        "0.02840 ZAR), with 300 messages per seat per month on CX 2 Named "
        "(worked example: 20 agents -> 6,000). Dialpad: \"Outbound US SMS "
        "beyond the first 250 monthly messages are charged at $0.008/message "
        "for Dialpad Connect seats\", and Support/Sell seats at \"$0.008/message "
        "for inbound & outbound SMS within the United States and Canada\". "
        "Five9: \"SMS usage charges apply\", rate NOT PUBLISHED.",
        "Message bodies are customer content; Dialpad's Text logs export "
        "\"includes the actual message content\".",
        "Consumes messaging. Feeds rating and A2P compliance reporting.",
        "Segment-level metering with a published multi-currency rate and a "
        "published segmentation rule, including the MMS-per-image rule which is "
        "unusual and expensive. Invoice code GC-170-NV-BYOSMSOVER. [GEN-FAIR]",
        "250 free outbound US SMS per month on Connect, then $0.008/message; "
        "Support and Sell seats pay $0.008 in BOTH directions from message one. "
        "Character limits published: 1500 total, 160 per page, 63 per page with "
        "emoji or special characters. \"Dialpad-to-Dialpad messages are "
        "unlimited.\" \"Only available in the United States and Canada. Charge "
        "per SMS.\" [DP-RATES; Dialpad pricing matrix 2026-09-08]",
        "SMS/MMS is included in every bundle as a CHANNEL, with the footnote "
        "\"SMS usage charges apply\". Rate NOT PUBLISHED. [Five9 pricing page "
        "2026-09-08]",
        "Genesys is four times cheaper per message than Dialpad at list "
        "($0.002 vs $0.008) and is the only one to publish the segmentation and "
        "MMS-per-image rules, which are the rules that decide the actual bill. "
        "Dialpad charging Support/Sell seats for INBOUND SMS is unusual - "
        "inbound messaging is normally free - and its emoji rule (63 characters "
        "per page instead of 160) means a single emoji can nearly triple the "
        "segment count of a message. Five9 publishes nothing.",
        "Meter SEGMENTS and show both message count and segment count on the "
        "usage report, with the segmentation rule (160 GSM / 70 Unicode) "
        "printed on it. Charging for inbound SMS is defensible only if it is "
        "stated as plainly as Dialpad states it.",
        "GEN-FAIR; DP-RATES; Dialpad pricing matrix 2026-09-08; Five9 pricing "
        "page 2026-09-08",
        "High.",
    ],
    [
        A,
        "Fax pages",
        "Pages sent and received by fax.",
        "usage-counter",
        "A small meter that survives because regulated industries still need "
        "it. Sold as a licence rather than metered on Dialpad.",
        "Unit: pages (industry norm) or a per-user licence. Dialpad sells fax "
        "licences (\"Purchase and Assign Fax Licenses\") and lists \"Internet "
        "fax\" as an \"Add-on\" on all three Connect tiers (2026-09-08); page "
        "rates NOT PUBLISHED. Genesys exposes a fax API family (6 paths) but no "
        "published fax rate. Five9: NOT DOCUMENTED.",
        "Per page or per fax.",
        "With the CDR/usage store.",
        "company / office / user / number.",
        "Billing admin.",
        "Dialpad: an add-on licence on every Connect tier; price NOT PUBLISHED. "
        "Calling credits explicitly \"cover calling, toll-free, messaging and "
        "fax\", so fax draws on the same wallet. Genesys and Five9: NOT "
        "PUBLISHED.",
        "Fax content is customer document data and often the most sensitive "
        "content on the platform (medical, legal).",
        "Consumes the fax service. Feeds rating.",
        "A fax API family exists in the platform; fax usage rating is NOT "
        "DOCUMENTED. [GEN-API]",
        "Licence-based rather than metered: \"Internet fax: Add-on | Add-on | "
        "Add-on\" across Standard, Pro and Enterprise. Fax draws on Calling "
        "credits. [Dialpad pricing matrix 2026-09-08; DP-CREDITS; Dialpad "
        "'Purchase and assign fax licenses']",
        "Not documented as a metered service. NOT DOCUMENTED. [Five9 "
        "documentation]",
        "Fax is the least-documented meter across all three, and Dialpad's "
        "licence model is the only clearly published approach. The interesting "
        "detail is that Dialpad pools fax into the same Calling credits wallet "
        "as voice and SMS, which simplifies the customer's mental model at the "
        "cost of making fax cost invisible.",
        "Meter fax pages and report them separately even if they draw on a "
        "shared wallet - a cost you cannot see is a cost you cannot control.",
        "GEN-API; Dialpad pricing matrix 2026-09-08; DP-CREDITS; Dialpad fax "
        "licences article; Five9 documentation (absent)",
        "Medium-high. Fax is thinly documented by all three.",
    ],
    [
        A,
        "Meeting and video minutes",
        "Time spent in video meetings, and the dial-in minutes attached to "
        "them.",
        "usage-counter",
        "Two separate meters: the video session itself (usually included) and "
        "PSTN dial-in to it (usually not).",
        "Unit: participant-minutes for video; PSTN minutes for dial-in. "
        "Dialpad: \"Meetings: 150 participants, 5 hour max, all tiers; Meeting "
        "PSTN = Add-on; Large Meeting (1500) = Add-on\" (2026-09-08), with a "
        "separate \"Toll-Free Usage on Meetings\" article. Rates NOT PUBLISHED.",
        "Per meeting, per participant.",
        "Dialpad has Meetings Team Analytics and User Analytics, and AI "
        "Meetings Analytics.",
        "company / office / user / meeting.",
        "Billing admin; meeting analytics have their own access.",
        "Dialpad: Meeting PSTN and Large Meeting are both add-ons on every tier; "
        "prices NOT PUBLISHED. Genesys and Five9: video is a channel rather "
        "than a separately metered meeting product.",
        "Meeting recordings follow the same retention policy as calls on "
        "Dialpad (\"your chosen Dialpad retention policy is automatically "
        "applied to Dialpad Meetings\").",
        "Consumes the meeting service. Feeds rating.",
        "Video is a media type on the interaction record (videoPresent, "
        "videoRoomId, tAgentVideoConnected) rather than a separately metered "
        "meeting product. Meeting-minute rating is NOT DOCUMENTED. [GEN-API]",
        "A full meetings product with its own analytics and its own billing "
        "article (\"Dialpad AI Meetings billing\"); PSTN dial-in and large "
        "meetings are add-ons. [Dialpad pricing matrix 2026-09-08; Dialpad "
        "meetings analytics and billing articles]",
        "Video is listed as a Digital Engagement add-on on the pricing page; "
        "meeting minutes are NOT DOCUMENTED as a meter. [Five9 pricing page "
        "2026-09-08]",
        "Only Dialpad treats meetings as a product with its own meter and its "
        "own billing article, which follows from it being a UC vendor as well "
        "as a CCaaS one. The reusable point is that PSTN dial-in to a video "
        "meeting is real carrier cost and should be metered separately from the "
        "video session - Dialpad is the only one that makes this visible.",
        "Meter video participant-minutes and PSTN dial-in minutes separately. "
        "Dial-in is carrier cost; video is compute.",
        "GEN-API; Dialpad pricing matrix 2026-09-08; Dialpad meetings articles; "
        "Five9 pricing page 2026-09-08",
        "Medium-high.",
    ],
    [
        A,
        "Licence / seat usage",
        "How many seats we are actually paying for, and whether they are being "
        "used.",
        "usage-counter",
        "The largest line on most invoices and the easiest to over-buy. Named "
        "vs concurrent licensing changes the counter completely.",
        "Unit: billable users per month (Named), or peak concurrent users "
        "(Concurrent). Genesys defines four licence types - Named, Concurrent, "
        "Hourly Interacting and Hourly Logged In - and its fair-use allocations "
        "are published separately for each. Five9: \"Prices above are per "
        "concurrent user... with a minimum of 50 seats\", and WEM is \"offered "
        "on a named-basis. When named seats required exceeds concurrent seats "
        "sold, additional sold as add-ons.\"",
        "Per month; concurrent counters need a peak measurement.",
        "Genesys: licence usage is a distinct admin surface ('About licenses', "
        "'Genesys Cloud licenses and billing'). Dialpad: 'Manage Dialpad "
        "license billing'.",
        "company / office / division / licence type.",
        "Billing admin.",
        "This counter is the seat charge. Published seat prices: Dialpad "
        "Connect $15/$25 (annual) and Support $80/$115/$150, Sell $39/$95/$150 "
        "(2026-09-08); Five9 Digital $119 and Core $159 per concurrent seat "
        "monthly with three tiers quote-only (2026-09-08); Genesys NOT "
        "PUBLISHED.",
        "Seat counts are not PII; the assignment list is.",
        "Consumes provisioning. Feeds subscription billing and fair-use "
        "allocation - on Genesys the seat count literally multiplies every "
        "usage allowance.",
        "Four licence types with per-type fair-use tables. Crucially, "
        "allocations are per BILLABLE USER: \"The fair use allocations are "
        "provided for your organization by counting the number of billable "
        "users of each license type during the period and applying the "
        "allowance shown in the table below for each user\", and \"Fair use "
        "allocations are based upon the greater of your commit or your actual "
        "usage within a month.\" So buying a seat buys allowance across seven "
        "different meters simultaneously. [GEN-FAIR; Genesys 'About licenses']",
        "Per-user licensing with published seat minimums and office maximums: "
        "\"Seat minimums: 1 | 3 | 100\" and \"Office maximums: 1 | 10 | "
        "Unlimited\" across Connect Standard, Pro and Enterprise (2026-09-08). "
        "Licence billing has its own admin article. [Dialpad pricing matrix "
        "2026-09-08; Dialpad 'Manage Dialpad license billing']",
        "Concurrent-user licensing with a hard floor: \"with a minimum of 50 "
        "seats\", and mixed models offered - \"pricing based on concurrent "
        "users, named agents or pay per use\". WEM is named-basis and overflows "
        "into add-ons when named exceeds concurrent. [Five9 pricing page "
        "2026-09-08]",
        "Three different licensing philosophies. Genesys makes the seat the "
        "unit that buys allowance on every other meter - elegant, and it means "
        "seat count and usage cost move together. Five9's 50-seat minimum "
        "excludes small centres entirely and its concurrent model means the "
        "counter is a peak, not a headcount. Dialpad's Enterprise 100-seat "
        "minimum does the same at the top tier. The WEM named-vs-concurrent "
        "overflow on Five9 is the most likely source of an unexpected invoice "
        "line in this whole workbook.",
        "Report billable seats, assigned seats and peak concurrent seats "
        "separately every month, and show unassigned-but-billed seats as a "
        "distinct number. If allowances are attached to seats, print the "
        "resulting allowance on the invoice as Genesys does.",
        "GEN-FAIR; Genesys about licenses; Dialpad pricing matrix 2026-09-08; "
        "Five9 pricing page 2026-09-08",
        "High.",
    ],
    [
        A,
        "Concurrent-call peak",
        "The most calls we had running at once - the number that sizes trunks "
        "and, on concurrent licensing, the bill.",
        "usage-counter",
        "A maximum rather than a sum. Requires sampling or event-driven "
        "tracking; cannot be derived from monthly totals.",
        "Unit: simultaneous calls or sessions, as a peak over a period. Genesys "
        "Cloud Media \"Resource usage section shows you the number of sessions "
        "and the number of calls your organization is handling at any one point "
        "in time. Each call is made up of multiple sessions and each session "
        "can be any one of the following participants: Agents, IVRs, External "
        "participants, Monitors, Barge-in participants\" - note monitors and "
        "barge-in participants consume sessions.",
        "Instantaneous, with a peak per period.",
        "Genesys: live gauges, not a retained series. Five9: a Peaks Report.",
        "company / site / trunk / edge.",
        "Genesys: Telephony UI > Cloud Media > View and Telephony > Callmetrics "
        "> View. Five9: reporting user.",
        "Drives concurrent-licence charges on Five9 and trunk sizing "
        "everywhere.",
        "None.",
        "Consumes live session state. Feeds capacity planning and concurrent "
        "licensing.",
        "Live gauges only: \"Usage toward autoscaling threshold\", \"Usage of "
        "on-demand capacity\" (\"usage based on the number of sessions and "
        "their intensity at any one point in time\") and Resource usage. A "
        "retained peak SERIES is NOT DOCUMENTED. [GEN-MEDIA]",
        "Not documented as a metric or report. NOT DOCUMENTED. [Dialpad KB]",
        "Shipped as a standard report: the Peaks Report, alongside Inbound Line "
        "Utilization and the Domain Counts Report in the Operational Summary "
        "Reports chapter. [F9-OPS]",
        "Five9 is the only one of the three with a retained peaks report, which "
        "follows directly from it selling concurrent licences - it has to be "
        "able to show the customer the peak it billed. Genesys shows live "
        "capacity but not history, and Dialpad shows nothing, which is "
        "consistent with per-named-user pricing. The lesson: your licensing "
        "model determines which counters you are obliged to report.",
        "Record concurrent calls at 1-minute resolution and report the peak per "
        "day, per week and per month, with the 95th percentile alongside the "
        "maximum. This is trunk-sizing evidence as well as a billing counter, "
        "and we currently have neither view.",
        "GEN-MEDIA; Dialpad KB (absent); F9-OPS",
        "High.",
    ],
    [
        A,
        "API request counts",
        "How many programmatic calls our integrations made.",
        "usage-counter",
        "A meter most buyers never think about until it appears on an invoice. "
        "Genesys meters and bills it; the others rate-limit instead.",
        "Unit: requests per month. Genesys fair-use allocation per billable "
        "user per month, Named: Communicate 10,000; CX 1 75,000; CX 2 110,000; "
        "CX 2 Digital 110,000; CX 3 140,000; CX 3 Digital 140,000; CX 4 "
        "180,000; EX 75,000. Overage $0.0001 USD per request (0.00011 CAD, "
        "0.00013 AUD, 0.00014 NZD, 0.00007 GBP, 0.00008 EUR, 0.0004 BRL, 0.012 "
        "JPY, 0.00142 ZAR).",
        "Per request; aggregated monthly and billed in arrears.",
        "Genesys: trackable on the Billing & Usage page.",
        "company / OAuth client.",
        "Billing admin to see; integration credentials to consume.",
        "The only vendor of the three that BILLS for API usage. Worked example, "
        "verbatim: 10 agents on CX 2 Named -> 1,100,000 request allocation; "
        "1,300,000 used -> 200,000 overage -> \"$20 USD for that month "
        "(200,000 requests * $0.0001)\".",
        "None.",
        "Consumes integrations. Feeds invoicing.",
        "Metered and billed, with a published allocation table and a published "
        "multi-currency rate. [GEN-FAIR; GEN-INV]",
        "Not metered for billing; controlled by rate limits instead (20 "
        "requests/second per company plus per-API limits). API access itself is "
        "a plan feature - \"Open APIs & webhooks\" blank on Connect Standard, "
        "present on Pro and Enterprise (2026-09-08). NOT METERED. [DP-RATE; "
        "Dialpad pricing matrix 2026-09-08]",
        "Not metered for billing; controlled by rate limits (5 rps per user, 5 "
        "parallel users). NOT METERED. [F9-RATE]",
        "A genuine three-way split in philosophy: Genesys sells API capacity, "
        "Dialpad sells API ACCESS as a plan feature, Five9 gives it away and "
        "throttles it hard. Genesys's approach is the only one where a badly "
        "written integration costs money rather than just failing - which is "
        "arguably the right incentive, but it does mean an integration bug can "
        "produce an invoice surprise. All three make the same underlying point: "
        "API capacity is a real cost.",
        "Count API requests per client and show them on the usage report even "
        "if they are not billed. Rate-limit rather than bill - a customer whose "
        "integration loops should get a 429, not an invoice.",
        "GEN-FAIR; GEN-INV; DP-RATE; Dialpad pricing matrix 2026-09-08; F9-RATE",
        "High.",
    ],
    [
        A,
        "Storage consumed",
        "How many gigabytes of recordings, transcripts and files we are "
        "holding.",
        "usage-counter",
        "Grows with retention length multiplied by recording coverage. The "
        "meter that makes a long retention policy expensive.",
        "Unit: GB stored per month. Genesys allocation per billable user per "
        "month, Named: Communicate 5 GB; CX 1 17.5; CX 2 25; CX 2 Digital 8; CX "
        "3 32.5; CX 3 Digital 15; CX 4 42.5; EX 17.5. Overage \"$0.25/GB "
        "USD\" per month (0.275 CAD, 0.325 AUD, 0.35 NZD, 0.175 GBP, 0.20 EUR, "
        "1.00 BRL, 30 JPY, 3.55 ZAR). \"Genesys excludes archived recordings "
        "from this calculation.\"",
        "Per month, measured against the pooled allocation.",
        "This row IS the retention cost. Archival moves data out of the meter.",
        "company / organisation.",
        "Billing admin.",
        "Genesys worked example: \"If Company B purchases a Genesys Cloud CX 2 "
        "Named user plan for 10 agents, they would have a combined data "
        "allowance of 250GB... If the customer's actual storage for the month "
        "was 300GB, then the Data Storage Charge would be $12.5 USD for that "
        "month (50GB * $0.25).\" NOTE the discrepancy flagged in Area 11: the "
        "invoice article instead quotes \"Recording storage: $0.0030 per GB per "
        "day beyond included storage\" (about $0.09/GB/month).",
        "Storage volume is the physical expression of the retention policy in "
        "Area 2 - the two must be designed together.",
        "Consumes recordings, transcripts and attachments. Feeds invoicing and "
        "retention decisions.",
        "Fully published: per-tier allocation, multi-currency overage, worked "
        "examples both within and over allocation, an archival exclusion, and a "
        "typical-use scenario (\"1,000 calls per day across 25 users/agents, "
        "Average Call Duration: 3 minutes, Call Recordings: 12 months' "
        "retention, 100% of calls recorded, Screen Recordings: 3 months' "
        "retention, 25% of calls screen recorded\") showing no additional "
        "charge. [GEN-FAIR; GEN-STORE]",
        "Not published as a meter. Extended retention and archival are sold "
        "(\"additional storage and archival options are available for a fee\", "
        "\"Users on any of these plans can extend access by purchasing a longer "
        "retention period\") without a published GB rate. NOT PUBLISHED. "
        "[DP-OMNI; DP-RET]",
        "Not published. \"How can I increase our retention of call logs and "
        "recordings - Reach out to your Five9 account manager or sales team.\" "
        "NOT PUBLISHED. [F9-RETFAQ]",
        "Genesys is alone in publishing a storage rate, an allocation and a "
        "worked typical-use example that shows a normal customer paying "
        "nothing - which is good practice, because it converts a scary "
        "open-ended meter into a bounded one. The other two sell retention as a "
        "negotiation. The archival exclusion is the important mechanic: it "
        "gives customers a lever to keep data without paying storage rates on "
        "it.",
        "Meter GB stored, publish an included allowance per seat and a per-GB "
        "overage, and provide an archive tier that leaves the meter. Publish a "
        "typical-use example showing what a normal customer pays - it is the "
        "single most reassuring thing on a rate card.",
        "GEN-FAIR; GEN-STORE; GEN-INV; DP-OMNI; DP-RET; F9-RETFAQ",
        "High.",
    ],
    [
        A,
        "IVR / routing minutes",
        "Time callers spend in the menu and the flow, before and between "
        "agents.",
        "usage-counter",
        "A meter most buyers do not expect. Genesys bills it; nobody else "
        "publishes it.",
        "Unit: minutes of IVR session. Genesys: \"A session timer measures IVR "
        "usage. The session timer records a session duration that starts at the "
        "IVR flow initiation and ends at the end of IVR flow execution. This "
        "includes time spent in the inbound call flow and, if present, time "
        "spent by a bot flow or a Virtual Agent... The timer measures each IVR "
        "session to the millisecond. IVR flows ending events include transfer "
        "to ACD, disconnect, and exit.\" Critically: \"In-queue call flows are "
        "not part of basic routing / IVR and do not count against the IVR "
        "usage.\" Allocation per billable user per month, Named: Communicate "
        "500; CX 1 1,750; CX 2 2,500; CX 3 3,250; CX 4 4,250. Overage $0.01 USD "
        "per minute (0.011 CAD, 0.013 AUD, 0.014 NZD, 0.007 GBP, 0.008 EUR, "
        "0.04 BRL, 1.00 JPY, 0.14 ZAR). \"Unused minutes do not carry over to "
        "the next month.\"",
        "Per IVR session, measured to the millisecond, aggregated monthly.",
        "Trackable on the Billing & Usage page.",
        "company / flow.",
        "Billing admin.",
        "Billed on Genesys only. Worked example: 20 agents on CX 2 Named -> "
        "50,000 IVR minutes; 60,000 used -> 10,000 overage -> \"$100 USD for "
        "that month (10,000 minutes * $0.01)\".",
        "None.",
        "Consumes flow execution. Feeds invoicing - and creates a direct "
        "commercial incentive to shorten menus.",
        "Metered, allocated per seat, billed in arrears, with a published "
        "definition of exactly which time counts. [GEN-FAIR]",
        "Not metered. Multi-level auto attendant is included on every Connect "
        "tier. NOT DOCUMENTED as a meter. [Dialpad pricing matrix 2026-09-08]",
        "Not metered. IVR is listed inside the VCC seat. NOT DOCUMENTED as a "
        "meter. [Five9 pricing page 2026-09-08]",
        "Only Genesys bills for IVR time, and the design detail worth noting is "
        "that in-queue flows are explicitly EXCLUDED - so the customer is not "
        "billed for the platform's own queueing, only for self-service. That "
        "exclusion is what makes the meter defensible. It also creates an "
        "incentive alignment nobody else has: a shorter menu costs less. The "
        "risk is a customer discovering that a long hold announcement flow was "
        "billable when they thought it was queue time.",
        "Do not meter IVR time. If it is ever metered, exclude in-queue flows "
        "explicitly and in writing, as Genesys does - the distinction between "
        "self-service time and platform queueing time is the whole argument.",
        "GEN-FAIR; Dialpad pricing matrix 2026-09-08; Five9 pricing page "
        "2026-09-08",
        "High.",
    ],
    [
        A,
        "Transcription and AI minutes",
        "Minutes of speech turned into text, and AI work done on top.",
        "usage-counter",
        "The fastest-growing meter and the one where all three vendors have "
        "landed on different units - minutes, sessions and tokens.",
        "Genesys: minutes, allocation per billable user per month Named "
        "(Communicate/CX 1/CX 2 100; CX 3 1,500; CX 4 3,000; EX 1,500; WEM "
        "Add-on 1,400; Agent Assist Add-on 1,500; Agent Copilot Add-on 1,500; "
        "Speech and Text Analytics Add-on 1,400), overage $0.01 USD per minute "
        "(0.011 CAD, 0.013 AUD, 0.014 NZD, 0.007 GBP, 0.008 EUR, 0.04 BRL, 1.20 "
        "JPY, 0.14 ZAR); AI Experience tokens allocated only on CX 4. Five9: "
        "\"AI: 3000 minutes per bundled seat + usage.\" Dialpad AI Agent: "
        "\"Essential tier: starts at $200/mo for 500 sessions; Advanced tier: "
        "2k sessions/mo included; Platinum tier: 5k session/mo included\", on a "
        "credit model where \"A conversation is billable only when the AI "
        "retrieves information or executes a real action like scheduling, "
        "routing, or order lookup.\"",
        "Per minute, per session or per token depending on vendor; monthly.",
        "Genesys: Billing & Usage page. Dialpad: AI agent credits wallet.",
        "company / seat / bot.",
        "Billing admin.",
        "See column F - this row is unusually well published by all three. Note "
        "the Genesys internal discrepancy: the invoice article quotes "
        "\"Speech transcription (STT): $0.0060 per minute\" and \"Text-to-Speech "
        "(TTS) standard: $0.0080 per minute\" against the fair-use policy's "
        "$0.01 per minute for voice transcription.",
        "Transcripts are full-text PII; the meter is not.",
        "Consumes recordings. Feeds speech analytics, agent assist and "
        "invoicing.",
        "Minute-metered with per-tier and per-add-on allocations pooled across "
        "users, plus a separate AI Experience token allocation. TTS has a "
        "published rate in the invoice article but no fair-use table entry. "
        "[GEN-FAIR; GEN-INV]",
        "Session- and credit-metered rather than minute-metered, with an "
        "explicit value-based billing rule (\"If no work is done, you're not "
        "charged\") and a separate AI Commitment wallet. [Dialpad pricing page "
        "2026-09-08; DP-CREDITS]",
        "Minute-metered with a generous per-seat inclusion: \"AI: 3000 minutes "
        "per bundled seat + usage\" (2026-09-08). [Five9 pricing page]",
        "Three units for the same capability: Genesys minutes, Five9 minutes "
        "(far more generous - 3,000 per seat against Genesys's 100 to 3,000 "
        "depending on tier), Dialpad billable SESSIONS with an outcome test. "
        "Dialpad's model is the most customer-friendly and the most defensible "
        "on paper - you pay when the AI actually does something - and it is the "
        "one most likely to become the market norm. Genesys's own two articles "
        "disagreeing on the transcription rate ($0.01 vs $0.0060) is worth "
        "raising with any vendor before signing.",
        "Meter AI on outcomes, not minutes, as Dialpad does: charge when the "
        "assistant retrieves information or performs an action, not for having "
        "listened. Publish the definition of a billable event precisely, "
        "because that definition is the price.",
        "GEN-FAIR; GEN-INV; Dialpad pricing page 2026-09-08; DP-CREDITS; Five9 "
        "pricing page 2026-09-08",
        "High.",
    ],
]
