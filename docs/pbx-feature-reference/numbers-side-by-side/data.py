# -*- coding: utf-8 -*-
"""Side-by-side comparison data: Numbers & identity, features 1-10.

Dialpad cells are lifted from docs/pbx-feature-reference/_data/mod01.py (columns C-M),
which is Dialpad-primary. Genesys cells are researched fresh on 2026-09-08 from the
public Platform API swagger (/tmp/gc-swagger.json) and help.genesys.cloud articles.
NOT DOCUMENTED means neither the corpus nor the spec supports the cell.
"""

DIMENSIONS = [
    "1 What it is (object model)",
    "2 Setup path & owner",
    "3 Permissions",
    "4 Limits & rules",
    "5 Live view (real time)",
    "6 Reporting & export",
    "7 Charges",
    "8 Security & compliance",
    "9 API surface",
]

# (feature no, feature name) -> list of 9 (dialpad, genesys, difference, sources)
FEATURES = []

def F(n, name, cells):
    assert len(cells) == 9, (name, len(cells))
    FEATURES.append((n, name, cells))


F(1, "Company main number (Main Line)", [
 ("A dedicated, un-deletable Main Line object per office, with its own name, abbreviation, operators, room phones, business hours, routing, ring duration, hold queue, welcome greeting, voicemail greeting, hold music and integrations — all on one screen.",
  "No main-line object exists. A company number is a DID whose ownerType is IVR_CONFIG, pointing at an Architect inbound call flow. DID.ownerType enum is USER, PHONE, IVR_CONFIG, GROUP. Help: \"administrators can assign phone numbers to users, IVRs, managed phones, or campaigns\".",
  "Dialpad ships the concept; Genesys makes you assemble it from a DID + a flow. The Dialpad model gives you one place to answer \"what happens when someone rings the company?\"; the Genesys model gives you unlimited routing logic but no object to point at.",
  "Manage a Main Line (Dialpad) | Genesys swagger DID/DIDPool definitions; About Genesys Cloud Voice"),

 ("Created automatically at sign-up — \"we automatically give you a free local Main Line number which cannot be removed\". Configured at Admin Settings > Office Settings > Main Line. Owner: Office (site).",
  "Three surfaces, not one: buy the number at Admin > Genesys Cloud Voice > Number Management; attach it at Admin > Telephony > DID Numbers > DID Assignments (Assignee Type = Call Flow); build the behaviour in Architect. Owner: the DID's division, plus the flow.",
  "One screen versus three products. Genesys separates inventory, assignment and behaviour by design (each is separately permissioned and separately versioned); Dialpad collapses them, which is faster to set up and harder to delegate.",
  "Manage a Main Line | Manage DID and toll-free number assignments; About Genesys Cloud Voice"),

 ("Configure: Company and Office Admins. Use: any user assigned as an Operator (room phones may also be added). One extra office toggle governs whether staff may present the office number as caller ID.",
  "Buying the number needs the Genesys Cloud Voice Admin role. Assigning a DID needs Telephony > Plug-in > All — a single coarse permission that also covers edges, trunks, sites, phones and outbound routes. Editing the flow is a separate Architect permission.",
  "Dialpad permissions follow the object (admin of this office). Genesys permissions follow the subsystem, and the DID half of it is one all-or-nothing switch: you cannot let somebody assign numbers without also handing them the trunks and edges.",
  "Manage a Main Line | Genesys swagger x-inin-requires-permissions on /telephony/providers/edges/*; Manage DID and toll-free number ranges"),

 ("One main line per office. At least one local number must stay on it: \"You need to have at least 1 local number assigned to your Mainline\". Changing the main line number itself requires Customer Care.",
  "No main-line rules because there is no main line. Number-inventory rules instead: a DID range cannot exceed 100,000 numbers, ranges cannot overlap, and previously assigned numbers cannot be re-added. Every number must carry a valid country and area code.",
  "Dialpad's rules protect a company-level object; Genesys's rules protect the inventory. Genesys has no equivalent of \"the business must always be reachable\", so nothing stops an org from leaving no number pointed at a flow.",
  "Number Assignment FAQs | Manage DID and toll-free number ranges"),

 ("NOT DOCUMENTED as a main-line-specific real-time view. Main-line traffic shows in the Analytics real-time dashboard only as an Office/target filter, and that dashboard is not on Connect Standard.",
  "NOT DOCUMENTED for a number as an object. Live telephony health is trunk- and edge-shaped: GET /api/v2/telephony/calls/metrics (telephony:callMetrics:view), /edges/trunks/metrics, /edges/{id}/metrics. Traffic through the flow shows in queue and flow performance views.",
  "Neither vendor gives you a live view of a number. Genesys at least publishes live metrics at the trunk layer with their own permission; Dialpad's only live surface is the target filter, and it is gated behind the plan tier.",
  "Dialpad plan matrix; Analytics real-time dashboard | Genesys swagger getTelephonyCallsMetrics, getTelephonyProvidersEdgesTrunksMetrics"),

 ("Call logs export: target_kind = Office (Main Line), target_id, name, internal_number (\"If a group line has no number, then this field will default to showing the office's mainline number\"), entry_point_target_id, availability (open/closed). Daily and Group statistics aggregate the same target.",
  "Two separate reports. Traffic: analytics session fields ani, dnis, sessionDnis (\"Dialed number for the current session; this can be different from dnis, e.g. if the call was transferred\"), direction, provider, protocolCallId. Inventory: Export All Active Numbers → Phone Number, Status, Emergency Capable, Country, Location, Effective Start Date, Effective End Date, Porting, Purchased By, Disconnected By.",
  "Genesys reports the number's lifecycle; Dialpad reports only its traffic. There is no Dialpad export that answers \"which numbers do we own, since when, who bought them, which are emergency-capable\" — that is a real reporting gap, and Genesys's answer is one button.",
  "Call Logs field reference (Dialpad) | Export active numbers; Genesys swagger AnalyticsSession"),

 ("The first main-line local number is free and included on every plan; additional numbers on the main line are chargeable (\"Adding local and toll-free numbers will incur additional fees\"). Connect per seat, annual/monthly: Standard $15/$27, Pro $25/$35, Enterprise quote-only [dialpad.com/pricing, captured 2026-09-08].",
  "No free number, because there is no main line. Every number carries a one-time setup fee (NRC), a monthly fee (MRC) and per-minute inbound/outbound charges, published per country in eight currencies. Communicate seat: $12.00 USD/user/month, month-to-month [Genesys Cloud pricing hub, captured 2026-09-08]. The per-country NRC/MRC tables sit behind expanders and their figures are NOT DOCUMENTED in the fetched page text.",
  "Dialpad bundles the company's front door into the seat price; Genesys meters it. On seat price alone Genesys Communicate ($12) undercuts Dialpad Standard month-to-month ($27), but Genesys then charges NRC + MRC + per-minute on every number, so the comparison only closes once number volume is known.",
  "dialpad.com/pricing 2026-09-08 | Genesys Cloud pricing hub 2026-09-08; Genesys Cloud Voice pricing"),

 ("Not stated per feature. Platform baseline: \"we use encryption to safeguard customer data both in transit and at rest\". Residency: \"All permanent customer data ... is stored in the United States via Google Cloud Platform\"; transient data held no more than 72 hours. ISO 27001:2022, 27017:2015, 27018:2019; HIPAA-ready with one-click BAA; GDPR via retention policies and a DSAR portal.",
  "PCI DSS, SOC 1 Type 2, SOC 2 Type 2, ISO 27001:2022, ISO 27017:2015, ISO 27018:2019, ISO 42001:2023 (AI management), CSA CAIQ; HIPAA, HITRUST, CCPA, LGPD; GDPR, C5, Cyber Essentials Plus, ACN, HDS; IRAP; FedRAMP Moderate, TX-RAMP Level 2, DoD IL2. Data lives in the org's chosen AWS region, and media path is orderable per site (Site.mediaRegions).",
  "The gap is region choice, not certification count. Dialpad stores everything in the United States, full stop; Genesys lets the org pick its AWS region and even order the AWS regions media may stream through. For a non-US buyer that is the difference between possible and not.",
  "Dialpad Account Security; Security FAQs | Supported security, privacy, and AI standards; Genesys swagger Site.mediaRegions"),

 ("GET /api/v2/offices, POST /api/v2/offices/{id}/assign_number, POST /api/v2/offices/{id}/unassign_number, GET /api/v2/offices/{id}/operators.",
  "GET /api/v2/telephony/providers/edges/dids and /dids/{didId} — read-only; there is no POST, PUT or DELETE on /dids anywhere in the spec. Writes go through DID pools (POST/PUT/DELETE /edges/didpools) or number routing (GET/POST /api/v2/telephony/numbers/routing, telephony:numberRouting:view / :edit).",
  "Dialpad can assign a number to the company's front door in one call; Genesys cannot create or assign a DID by API at all. Any Genesys number automation has to work at the pool or routing layer, or through the UI.",
  "Dialpad OpenAPI platform-v1.0 (offices) | Genesys public swagger, /api/v2/telephony/* paths"),
])


F(2, "DID assignment (direct number per user)", [
 ("A user gets exactly one primary direct number: \"The second number you receive is your direct Dialpad number\". Unassigned numbers fall back into a Reserved pool.",
  "A DID row carries owner + ownerType (USER, PHONE, IVR_CONFIG, GROUP) and a division. Assignment is a three-way choice on the DID Assignments tab — Person, Call Flow, or Phone — and a Person assignment writes the number into a named slot on the user profile.",
  "Genesys types the owner and scopes it to a division; Dialpad's owner is implied by which screen you assigned it from. The division on a Genesys DID is the delegated-administration boundary Dialpad has no equivalent of.",
  "Dialpad Number Assignment FAQs | Manage DID and toll-free number assignments; swagger DID definition"),

 ("Admin Settings > Office > Users > [user] > Options > Calling > Manage Phone Numbers > Add a Number (search by area code or major city, or take from the unassigned pool), then confirm the payment summary. Swap replaces the primary: Options > Calling > Swap Phone Number, and the old number moves to Reserved.",
  "Admin > Telephony > DID Numbers > DID Assignments > tick the number > Assign > choose Assignee Type. Genesys Cloud Voice customers are told to use Number Management instead: \"If you are using Genesys Cloud Voice, you should use Number Management to administer your numbers\".",
  "Genesys runs two number-admin surfaces side by side — DID Numbers for bring-your-own-carrier ranges, Number Management for numbers bought from Genesys — and the help centre has to tell you which one you are in. Dialpad has one.",
  "Dialpad Manage Phone Numbers | Manage DID and toll-free number ranges"),

 ("Configure: Company and Office Admins (\"Company and office admins can add local and toll-free numbers\"); swap/reassign is admin-only and \"not supported while on a free trial\". Use: the assigned user.",
  "Configure: Telephony > Plugin > All for DID Numbers; the Genesys Cloud Voice Admin role for Number Management. Extension pools, by contrast, are granular (telephony:extensionPool:view / :add / :edit / :delete / :search) — so Genesys granularity exists, just not for DIDs.",
  "Genesys proves it can do fine-grained telephony permissions (extension pools have five) and then does not do it for phone numbers. Neither vendor lets you grant \"assign a number\" without granting much more.",
  "Dialpad Manage Phone Numbers | Genesys swagger x-inin-requires-permissions"),

 ("\"Shared lines and users can have up to 30 numbers (local or toll-free) each\" — but toll-free cannot go on a user. A user's own direct number cannot be changed by the user.",
  "A Person assignment writes into one of six named slots: Work Phone, Work Phone 2, Work Phone 3, Work Phone 4, Home Phone, Mobile Phone. A Phone assignment additionally asks for a line key name.",
  "30 versus 6, and the 6 are labelled roles rather than a list. Genesys's model is closer to a directory record; Dialpad's is closer to an inventory. If you need a tenth number on a person, Genesys has nowhere to put it.",
  "Dialpad Number Assignment FAQs | Manage DID and toll-free number assignments"),

 ("NOT DOCUMENTED as a real-time per-number view.",
  "NOT DOCUMENTED as a real-time per-number view. The Numbers tab shows lifecycle status (Pending, In Service, and the rest of the status-indicator list), which is state, not live traffic.",
  "Neither vendor watches a number in real time. Genesys at least shows provisioning state in the number list; Dialpad shows nothing about a number outside billing.",
  "Dialpad help centre (searched) | Genesys Cloud Voice number status indicators"),

 ("Call logs export: internal_number = \"The phone number of the Dialpad user or group who owns this call\", with the warning that \"Users without an assigned number will be given a fake number starting with 803 for routing purposes\". User statistics aggregate per user per date.",
  "DID Assignments table with a View filter of All / Assigned / Unassigned, search across DID Number, Service Provider and Comments, and selectable columns (ID, DID Number, Assignee, Type, Service Provider, Comments). Traffic side: analytics ani / dnis / remote.",
  "Genesys can answer \"which of our numbers are unassigned\" from the screen. Dialpad has a Reserved Numbers list but no export of assignment state, and its call logs substitute a fake 803 number when a user has none — which quietly corrupts any per-number analysis.",
  "Dialpad Call Logs field reference | Manage DID and toll-free number assignments"),

 ("Chargeable: \"Adding local and toll-free numbers will incur additional fees\" and \"Dialpad will use an available license if possible, or you'll be asked to purchase an additional license\". Plan matrix: 1 local number per user on all three Connect tiers; \"Additional numbers (individuals)\" on Pro and Enterprise only. Exact per-number monthly price is NOT DOCUMENTED.",
  "NRC on purchase plus MRC per month per number, published per country and currency on the pricing hub. Ported numbers incur the same NRC, MRC and usage — except in Mexico, where \"NRC is only applicable for new number purchases. There is no NRC for ported numbers.\" Exact figures sit behind expanders and are NOT DOCUMENTED in the fetched text.",
  "Both are partly undocumented, in opposite ways. Dialpad publishes the rule and hides the number; Genesys publishes the rate-table structure and hides the table. Neither lets a buyer price 200 DIDs from public pages.",
  "dialpad.com/pricing; Dialpad plan matrix | Genesys Cloud pricing hub, Voice options 2026-09-08"),

 ("Platform baseline as above: encryption in transit and at rest, US-only permanent storage, ISO 27001/27017/27018, HIPAA BAA, GDPR.",
  "Platform baseline as above, plus a division on every DID: the number itself is inside an access boundary, so a delegated admin can be scoped to their own numbers. Multitenant isolation is described down to the API hop: every internal request carries an encrypted org/user hash and \"the event cannot come in contact with events that have a different Organization ID\".",
  "Only Genesys can scope a number to a subset of admins, because only Genesys puts numbers inside divisions. In a multi-brand or multi-country tenant that is the difference between delegating number admin and not.",
  "Dialpad Security FAQs | Genesys swagger DID.division; Multitenant security"),

 ("POST /api/v2/users/{id}/assign_number, POST /api/v2/users/{id}/unassign_number, POST /api/v2/numbers/{number}/assign, POST /api/v2/numbers/assign (auto-assign), POST /api/v2/numbers/swap, DELETE /api/v2/numbers/{number}, GET /api/v2/numbers.",
  "GET /api/v2/telephony/providers/edges/didpools/dids (\"a listing of unassigned and/or assigned numbers in a set of DID pools\") and GET /edges/dids. No write operation on a DID exists in the public spec.",
  "Dialpad automates the whole assignment lifecycle over the API; Genesys automates none of it. Anyone scripting onboarding on Genesys has to drive number assignment through the UI or leave it manual.",
  "Dialpad OpenAPI platform-v1.0 | Genesys public swagger"),
])


F(3, "Additional / secondary numbers on a line", [
 ("A person or shared line can carry more than one number — a second local number for another city, each with its own label.",
  "Several addresses can sit on one entity; for a person those addresses are the six named phone slots on the profile. There is no separate \"secondary number\" concept.",
  "Dialpad treats extra numbers as a list you extend; Genesys treats them as fixed slots you fill. Neither exposes a per-number label the way Dialpad does — Genesys's nearest equivalent is the Comments field on the DID range.",
  "Dialpad Number Assignment FAQs | Manage DID and toll-free number assignments"),

 ("Same Add a Number flow, run again. Removing a secondary: Users > [user] > Options > Calling > Manage Phone Numbers > Remove; the number returns to Reserved Numbers.",
  "Assign another DID to the same person on the DID Assignments tab, into a different slot. Unassign is a bulk action on the same tab.",
  "Same shape either side. Genesys's unassign is multi-select; Dialpad's is one at a time.",
  "Dialpad Remove Local, Toll-Free or Secondary Numbers | Manage DID and toll-free number assignments"),

 ("Configure: Company and Office Admins (\"Company and office admins can remove local, toll-free, and user's secondary numbers\"). Use: the owning user or the line's operators/agents.",
  "Telephony > Plugin > All, or the Genesys Cloud Voice Admin role, exactly as for the primary. No separate permission for secondary numbers.",
  "Neither vendor distinguishes a secondary number from a primary one in permissions.",
  "Dialpad Remove Local, Toll-Free or Secondary Numbers | Genesys swagger permissions"),

 ("Hard cap: 30 numbers per user or shared line, local or toll-free.",
  "Six labelled slots per person. NOT DOCUMENTED for a per-entity ceiling beyond that; the published limits sit on the range (100,000 numbers per DID range, no overlaps).",
  "Dialpad publishes a hard cap; Genesys publishes none but ships a practical one of six for people. The published cap is easier to design against — but 6 will bite far sooner than 30.",
  "Dialpad Add Local or Toll-Free Numbers | Manage DID and toll-free number ranges"),

 ("NOT DOCUMENTED.",
  "NOT DOCUMENTED.",
  "Neither.",
  "—"),

 ("Call logs distinguish which of the line's numbers carried the call (internal_number) and which was presented outbound (proxy_target_id: \"Caller ID used for outbound calls. If a value appears, the call was placed with an outbound ID other than the User's direct line\").",
  "The DID Assignments table shows Assignee and Type per number; Export All Active Numbers lists every number with status and dates. Traffic attribution comes from analytics dnis and sessionDnis.",
  "Dialpad answers \"which identity went out on this call\" better; Genesys answers \"what do we own and who has it\" better. Neither answers both.",
  "Dialpad Call Logs field reference | Export active numbers"),

 ("Each extra number is billed: \"Adding local and toll-free numbers will incur additional fees\". The plan matrix restricts \"Additional numbers (individuals)\" to Connect Pro and Enterprise — blank on Standard. Exact price NOT DOCUMENTED.",
  "Every number carries the same NRC + MRC regardless of licence tier; there is no tier that forbids a second number.",
  "Dialpad gates the capability behind a plan tier as well as charging for it. Genesys charges but never blocks — a Communicate user can hold as many numbers as they will pay for.",
  "Dialpad plan matrix | Genesys Cloud pricing hub, Voice options"),

 ("Platform baseline.",
  "Platform baseline, plus each DID's division.",
  "Same as feature 2: only Genesys can scope numbers to a subset of admins.",
  "Dialpad Security FAQs | swagger DID.division"),

 ("POST /api/v2/numbers/{number}/assign, GET /api/v2/numbers?status=..., DELETE /api/v2/numbers/{number}.",
  "NOT DOCUMENTED as a write path — read-only DID endpoints only.",
  "Same divergence as feature 2, and it compounds: bulk-adding second numbers to 500 users is a script on Dialpad and a clicking exercise on Genesys.",
  "Dialpad OpenAPI platform-v1.0 | Genesys public swagger"),
])


F(4, "Number porting — in", [
 ("Dialpad is always the winning carrier: \"All port requests originate from the 'winning' carrier (in this case, Dialpad). You cannot initiate a port request from the 'losing' carrier.\"",
  "Porting sits inside Genesys Cloud Voice alongside purchase: you can \"purchase new phone numbers ... from a Genesys Cloud CX-provided inventory\" and \"also port existing phone numbers to the service\". Eight documented port paths: DID, DID bulk, DID by email, large DID batch, toll-free, toll-free bulk, toll-free by email, and a separate EMEA/LATAM route.",
  "Genesys documents porting as a product with eight entry points and a status model; Dialpad documents it as two channels (form or email). For a migration of thousands of numbers, Genesys's bulk and by-email paths are the more complete offering.",
  "Dialpad Porting FAQ | About Genesys Cloud Voice; Port numbers overview"),

 ("US local ports go through an online form in the account. Everything else is manual: \"All international, toll-free, Canadian, and Hawaiian numbers must be submitted manually\" by emailing a signed LOA to porting@dialpad.com. A Customer Service Record from the losing carrier supplies the data.",
  "Admin > Genesys Cloud Voice > Number Management, then the port workflow for the number type. Port requests can be sorted, edited and cancelled in-product, and Genesys publishes a port-holidays calendar.",
  "Genesys keeps the port request as an editable in-product object; Dialpad's is an email thread for everything except US local. Edit and cancel without contacting support is the concrete difference.",
  "Dialpad Toll-Free Porting | Port numbers overview; Edit a port request; Cancel a port request"),

 ("Configure: \"Dialpad Administrators can initiate a toll-free port request\"; local ports likewise admin-initiated. Prerequisite: \"We require that you have a paid subscription to Dialpad before offering the ability to port in any existing numbers.\"",
  "Genesys Cloud Voice Admin role.",
  "Same shape: an admin role either side.",
  "Dialpad Porting FAQ | Purchase DID numbers (prerequisites)"),

 ("Timing published per type; toll-free needs an Ironclad e-sign LOA (separate links for up to 10 numbers and for 10+).",
  "Every purchased or ported number must be tied to a valid emergency-services and billing location in the same country as the number, and Genesys verifies the address. International activation runs 5-10 business days; EMEA toll-free up to 2 business days.",
  "Genesys refuses to hold a number without a verified in-country emergency address; Dialpad's emergency address is a separate step you can defer. Genesys's rule is the safer default and the harder migration.",
  "Dialpad Toll-Free Porting | Purchase DID numbers; Purchase toll-free numbers"),

 ("Port status is an order state with an optional email notification (\"Send email notification when porting status is changed\", Early Adopter Program) — NOT DOCUMENTED as a metric or dashboard.",
  "Documented number-porting status indicators shown on the Numbers tab of Number Management, filterable by status.",
  "Genesys shows port state in the number list you already use; Dialpad emails you. Neither is a metric, but only one is visible without asking.",
  "Dialpad Porting FAQ | Number porting status indicators; Filter numbers"),

 ("NOT DOCUMENTED — porting does not appear as a field in any documented analytics export.",
  "Export All Active Numbers carries a Porting field alongside Status, Effective Start Date, Effective End Date, Purchased By and Disconnected By.",
  "Genesys can produce an auditable spreadsheet of what is ported and when it went live. Dialpad cannot, from any documented export. In a regulated migration this is the difference between evidence and a screenshot.",
  "Dialpad Analytics exports (searched) | Export active numbers"),

 ("\"There is no charge for US and Canadian local and toll-free number port requests; however, there is a fee for porting international numbers\" — published per country, e.g. Germany $0.00, Austria $33.50, Belgium geographic $0.00 / toll-free $121.50, France geographic $7.50 / toll-free $51.00, Ireland $41.50 / $37.00.",
  "No separate port-in fee is published; a ported number simply incurs \"any NRC, MRC, and usage fee associated with having those numbers in Genesys Cloud Voice\". Mexico exempts ported numbers from NRC.",
  "Dialpad prices the act of porting; Genesys prices only the number afterwards. Dialpad's per-country table is the more transparent of the two — and the reason a 400-number European port can cost five figures before a single call is made.",
  "Dialpad International Porting Requirements and Fees | Genesys Cloud pricing hub, Voice options"),

 ("Platform baseline.",
  "Platform baseline, plus the in-country address verification described above.",
  "Genesys ties regulatory compliance to the number at the point of purchase; Dialpad handles it as a per-country document request.",
  "Dialpad Security FAQs | Purchase DID numbers"),

 ("NOT DOCUMENTED — no porting endpoint in the Dialpad OpenAPI spec.",
  "NOT DOCUMENTED — no porting endpoint in the Genesys public swagger.",
  "Identical gap. Porting is a carrier workflow at both vendors and neither exposes it to automation; do not plan a migration around an API.",
  "Dialpad OpenAPI platform-v1.0 | Genesys public swagger"),
])


F(5, "Number porting — out", [
 ("A self-service port-out PIN portal at dialpad.com/portout: enter the number, select Get Pin Number, and Dialpad generates the PIN. Bulk mode sets one PIN across many numbers — \"Each Dialpad number you port out will share the same PIN number.\"",
  "An LOA-driven process with no self-service PIN. The losing-carrier data comes from named sources: Name = the account name on the Genesys invoice under Ship To; Service Address = the address assigned to the numbers; Account Number = the last eight characters of the Organization ID; BTN = any of the numbers being ported. \"If your new carrier requires a PIN ... contact Genesys Cloud Voice support.\"",
  "This corrects the current sheet, which records Genesys port-out as NOT DOCUMENTED. It is documented — it is just manual. Dialpad's self-service bulk PIN screen is genuinely ahead; Genesys makes you open a support case for the one field a carrier always asks for.",
  "Dialpad Port Out FAQ | Port numbers out of Genesys Cloud Voice"),

 ("dialpad.com/portout, outside Admin Settings. Scope: \"Only Dialpad numbers within your Company are eligible to be ported out.\"",
  "No Genesys screen at all — the new carrier supplies the LOA and you fill it from data found in the invoice, the org ID and the Number Management list. Proof of ownership is \"a screenshot of the Number Management screen\".",
  "Genesys's documented proof of ownership is a screenshot. That is worth pausing on: the vendor's own answer to a carrier audit question is an image, not a document the system produces.",
  "Dialpad Port Out FAQ | Port numbers out of Genesys Cloud Voice"),

 ("Configure: \"Company and Office Admins can start the number porting process right from the Dialpad Admin portal.\"",
  "\"The signatory of the LOA must be someone who is a Genesys Cloud Voice Admin.\"",
  "Both bind port-out authority to an admin role. Genesys binds it to a named human signing a document; Dialpad binds it to whoever can reach the portal.",
  "Dialpad Port Out FAQ | Port numbers out of Genesys Cloud Voice"),

 ("The new provider also needs the company name as on the invoice, account number = Company ID from the invoice, service address = the Registered Location for Emergency Calls, and an authorised admin username.",
  "Numbers with different service addresses need separate port requests. After the port completes you must remove the numbers from Genesys Cloud Voice or charges continue; you are still billed \"a prorated amount of the monthly recurring charge for the current billing cycle\".",
  "Genesys keeps billing until you tidy up, and says so. Dialpad does not document a post-port cleanup step — which is a documentation gap, not necessarily a billing difference.",
  "Dialpad Port Out FAQ | Port numbers out of Genesys Cloud Voice"),

 ("NOT DOCUMENTED.",
  "NOT DOCUMENTED.",
  "Neither.",
  "—"),

 ("NOT DOCUMENTED.",
  "NOT DOCUMENTED as a port-out report. Export All Active Numbers records Disconnected By, which is the nearest audit trail.",
  "Genesys leaves a trace of who removed a number; Dialpad's exports carry nothing about port-out at all.",
  "Dialpad Analytics exports (searched) | Export active numbers"),

 ("Port-out fees published per country in the same table as port-in, e.g. Canada toll-free $5.00, Panama geographic $10.00, Peru toll-free $58.00, Finland toll-free $780.00, Germany $0.00. US port-out cost is NOT DOCUMENTED separately.",
  "No port-out fee documented; the only charge described is the prorated MRC for the cycle in which you leave.",
  "Leaving Dialpad has a published price list; leaving Genesys does not appear to have one. For an exit-cost model, Finland toll-free at $780.00 per number is the figure that matters.",
  "Dialpad International Porting Requirements and Fees | Port numbers out of Genesys Cloud Voice"),

 ("Platform baseline. The service address handed to the gaining carrier is the Registered Location for Emergency Calls.",
  "Platform baseline. Authority is anchored to the Genesys Cloud Voice Admin role by signature.",
  "Genesys's control is a signed document by a named role holder; Dialpad's is portal access. Genesys's is stronger against an insider taking numbers.",
  "Dialpad Port Out FAQ | Port numbers out of Genesys Cloud Voice"),

 ("NOT DOCUMENTED — no port-out endpoint in the spec.",
  "NOT DOCUMENTED — no port-out endpoint in the spec.",
  "Identical gap.",
  "Dialpad OpenAPI platform-v1.0 | Genesys public swagger"),
])


F(6, "Toll-free numbers", [
 ("Shared lines only: \"Dialpad lets you add local numbers to any shared line or user — toll-free numbers can only be added to a shared line.\"",
  "Toll-free comes from the same inventory and the same object as geographic numbers: DID pools carry both (DIDPool.provider enum PURE_CLOUD, PURE_CLOUD_VOICE), and a toll-free number is assigned like any other DID.",
  "Dialpad restricts where a toll-free number may live; Genesys does not distinguish it from a DID at the object level. Genesys's model is simpler; Dialpad's restriction is arguably the safer default, since a toll-free number on a personal line bills the company for every inbound minute.",
  "Dialpad Add Local or Toll-Free Numbers | swagger DIDPool.provider"),

 ("Admin Settings > Departments or Contact Center > Info > Add a Number > Toll-Free > Change to pick a number > review the payment summary > Add Number.",
  "Number Management > Purchase Numbers: search by 3-digit prefix and country, with a four-hour window to complete or the numbers return to the pool. An emergency-services and billing location in the same country is mandatory.",
  "Genesys reserves your selection for four hours and forces an address; Dialpad completes in one screen with no hold and no address step. Genesys's flow is slower and produces a compliant number; Dialpad's is faster and defers compliance.",
  "Dialpad Add Local or Toll-Free Numbers | Purchase toll-free numbers"),

 ("Configure: Company and Office Admins. Use: operators of the main line/department, agents of the contact center.",
  "Genesys Cloud Voice Admin role, for both purchase and inbound-restriction changes.",
  "Same shape.",
  "Dialpad Add Local or Toll-Free Numbers | Purchase toll-free numbers; Edit toll-free inbound restrictions"),

 ("Cap 30 numbers per shared line. Toll-free inbound needs a positive credit balance: \"If you run out of credits, callers will hear an out-of-service message stating 'Sorry, this number is currently not in service.'\"",
  "Inbound restrictions can be set per number to US Only, US & Canada, US & Caribbean, or US, Canada & Caribbean — with the caveat published plainly: restrictions are filed in the NANP registry, \"only NANP carriers can see your restriction\", \"it is up to the originating carrier to enforce the restriction\", and \"not all carriers will enforce\" it. The number must be In Service or Port Pending to change it.",
  "Genesys gives you a geographic inbound filter and tells you honestly that it is advisory. Dialpad has no equivalent control at all — its only toll-free spend brake is the prepaid wallet running dry, which takes the number out of service rather than filtering the traffic.",
  "Dialpad Toll-Free FAQ | Edit toll-free inbound restrictions"),

 ("NOT DOCUMENTED as a toll-free-specific live view. Credit depletion surfaces as a spending alert: \"A spending alert may appear at the top of the page when there's a noticeable change in spending.\"",
  "NOT DOCUMENTED as a live view. Provisioning state shows on the Numbers tab (Pending → In Service).",
  "Neither watches toll-free spend in real time. Dialpad's spending alert is the closer thing to a live control, and it is described as appearing on a \"noticeable change\", not on a threshold you set.",
  "Dialpad Billing help | Purchase toll-free numbers; Filter numbers"),

 ("Usage History under Billing > Credits and Usage: service = Calling, with per-transaction Call ID, From/To, Direction, Duration, Location, Rate per minute, Billing increment and Call quality. Exports as usage-history-YYYY-MM-DD.csv and \"includes all transactions that match your filters, not just the rows currently displayed\".",
  "Export All Active Numbers for inventory; analytics dnis and sessionDnis for traffic; the Genesys Cloud Voice usage report for cost accounting, with a documented invoice-reconciliation article.",
  "Dialpad's per-call rate and billing-increment fields are more granular than anything Genesys publishes for toll-free. Genesys wins on inventory reporting, Dialpad on per-minute cost attribution.",
  "Dialpad Usage History | Export active numbers; Use your Genesys Cloud Voice usage report for internal cost accounting"),

 ("Metered on every plan: \"Inbound calls to toll-free lines will be billed for Users on all plan types.\" Billed by the whole minute: \"If someone dials a Toll-free number and it connects, but hangs up quickly, that might result in a $0.02 charge. If the call connects and lasts just over a minute (like 62 seconds), the charge would be $0.04.\"",
  "Inbound toll-free carries NRC + MRC + per-minute, published per country in eight currencies. A rate decrease took effect 2026-01-26 across 27 countries; the DID rate fell in eight European countries. Exact figures are behind expanders and NOT DOCUMENTED in the fetched text.",
  "Both meter toll-free on every tier — that is industry-wide. The divergence is Dialpad's prepaid-credit dependency: an empty wallet takes the number out of service. Genesys bills in arrears against a rate card and does not disconnect you for it.",
  "Dialpad Toll-Free FAQ; dialpad.com/rates | Genesys Cloud Voice pricing; Genesys Cloud pricing hub"),

 ("Platform baseline.",
  "Platform baseline. The toll-free inbound restriction is a documented partial control — published to a registry, enforced at the discretion of other carriers.",
  "Genesys documents the limits of its own control. That honesty is worth copying: a screen that promises geographic filtering without saying carriers may ignore it is a screen that will generate support tickets.",
  "Dialpad Security FAQs | Edit toll-free inbound restrictions"),

 ("POST /api/v2/numbers/{number}/assign with a department, call-centre or office target; GET /api/v2/numbers returns each number's type.",
  "No toll-free-specific endpoint; toll-free is a DID in a pool (DIDPool.provider). Inbound restrictions are NOT DOCUMENTED as an API operation.",
  "Dialpad can attach a toll-free number to a queue by API; Genesys cannot, and cannot script the inbound restriction either.",
  "Dialpad OpenAPI platform-v1.0 | Genesys public swagger"),
])


F(7, "International numbers", [
 ("Numbers are requested per country against a published requirements table — address proof, in-country registration and regulatory forms vary by country, with separate articles for geographic/mobile and toll-free.",
  "Purchasable country list is a function of the org's AWS home region. From US East (N. Virginia), US West (Oregon), Canada (Central) or São Paulo you can buy in 40+ countries across the Americas, APAC, EMEA and LATAM; the FedRAMP region (US East 2 Ohio) is \"limited to United States and Canada only\".",
  "Genesys's footprint is tied to where your org is hosted, which Dialpad has no equivalent of. A FedRAMP customer simply cannot buy a UK number; a Dialpad customer's constraint is paperwork, not architecture.",
  "Dialpad International Numbers Requirements | Purchase DID numbers; Purchase toll-free numbers"),

 ("Owner: Office — each office has a country. Moving a user between offices re-provisions their numbers: \"For international offices only, all of the user's numbers will be unassigned and a new number will be assigned\".",
  "Number Management > Purchase Numbers, filtered by country, city, state, area code, prefix and emergency capability. International activation takes 5-10 business days.",
  "Dialpad ties country to an org object (the office), so a person moving country loses their numbers. Genesys ties country to the number only, so a person can hold numbers in several countries at once.",
  "Dialpad users.move_office | Purchase DID numbers"),

 ("Configure: Company and Office Admins; high-cost jurisdictions and satellite destinations require a written request to Dialpad Customer Support.",
  "Genesys Cloud Voice Admin role to purchase. The high-cost country block is not customer-configurable at all: customers \"cannot individually modify the high-cost country list, disable restrictions for specific country codes, or deactivate calls to individual countries\" — any change is a Customer Care case.",
  "Both make you ask a human to open a high-cost destination. Genesys applies its block \"universally across all Genesys Cloud Voice customers in all supported regions without exception\" and reserves the right to change the list without notice; Dialpad's default-off list is at least described as per-customer.",
  "Dialpad International Calling | Genesys Cloud Voice high-cost country outbound call blocking"),

 ("Calls outside your billing country, the US and Canada are metered, and \"Dialpad helps protect its customers from potential toll fraud by disabling calls to certain high-cost jurisdictions by default\".",
  "Two published block lists. High-cost countries: South Sudan, Tunisia, Libya, Gambia, Senegal, Mauritania, Mali, Guinea, Ivory Coast, Burkina Faso and more, listed by country code and area code. Premium-rate numbers and 3-5 digit abbreviated codes (voting lines, competitions, directory services, donations) are also blocked — \"Toll-free numbers and emergency services will not be affected\". Per-site NumberPlan objects (match, normalizedFormat, classification, digitLength, priority) then decide what each site may dial, and the Site's OutboundRoute maps classifications to trunks.",
  "Genesys blocks at two layers and lets you inspect the second one: number plans and classifications are readable config, so you can answer \"may this site dial Cuba?\" from the API. Dialpad's answer lives in a support ticket. This is the single biggest fraud-control divergence in the first ten features.",
  "Dialpad International Calling | High-cost premium-rate numbers; Genesys Cloud Voice high-cost country outbound call blocking; swagger NumberPlan, OutboundRoute"),

 ("NOT DOCUMENTED as a live view; spend movement surfaces through the Billing spending alert.",
  "NOT DOCUMENTED.",
  "Neither vendor shows international spend as it happens. For a fraud event measured in minutes, both are blind.",
  "Dialpad Billing help | Genesys help centre (searched)"),

 ("Usage History > service Calling > International, with Rate per minute, Billing increment and Location per transaction. Call logs carry external_number and direction.",
  "The Genesys Cloud Voice usage report supports internal cost accounting and invoice reconciliation; number plans and classifications are inspectable configuration rather than a report.",
  "Dialpad reports the money per call; Genesys reports the money per invoice and the policy per site. If the question is \"who spent this\", Dialpad answers faster.",
  "Dialpad Usage History | Use your Genesys Cloud Voice usage report; Reconcile your Genesys Cloud Voice invoice"),

 ("Metered: \"Unlimited calls within your billing country, the U.S. and Canada are included\"; \"Calling rates are billed per minute\". Support/Sell seats: $0.01/min inbound, $0.02/min outbound, $0.008/message SMS within the US and Canada [dialpad.com/rates, captured 2026-09-08]. Per-destination international rates are a country table on the rates page.",
  "Per-country NRC, MRC and per-minute rates in USD, CAD, BRL, EUR, GBP, AUD, JPY and NZD (MXN reference only). Outbound also carries a per-call charge from $0.0025 USD / €0.002 EUR / £0.0018 GBP with a minimum charge on short calls. Rates vary by the org's AWS region: Americas, EMEA, APAC and Mexico rate sets.",
  "Genesys charges per call as well as per minute, and charges a different rate depending on which AWS region hosts you — neither of which Dialpad does. Dialpad's inclusive domestic bundle is simpler; Genesys's is more precisely costed and harder to forecast.",
  "dialpad.com/rates 2026-09-08 | Genesys Cloud pricing hub, Voice options 2026-09-08"),

 ("Platform baseline; permanent data US-only.",
  "Platform baseline; data in the org's AWS region; media path orderable per site through Site.mediaRegions and GET /api/v2/telephony/mediaregions.",
  "For an international deployment this is decisive: Genesys can keep EU media in the EU, Dialpad stores permanent customer data in the United States regardless of where the number is.",
  "Dialpad Security FAQs | Supported security standards; swagger Site.mediaRegions"),

 ("POST /api/v2/numbers/assign with an area code (auto-assign); PATCH /api/v2/users/{id}/move_office.",
  "GET/PUT /api/v2/telephony/providers/edges/sites/{siteId}/numberplans, GET .../numberplans/classifications, and the site's outbound routes (GET/POST/PUT/DELETE .../outboundroutes) — all gated by telephony:plugin:all.",
  "Genesys exposes the dialling policy to automation but not the number purchase; Dialpad exposes the number purchase but not the policy. Exactly inverted.",
  "Dialpad OpenAPI platform-v1.0 | Genesys public swagger"),
])


F(8, "Caller ID number (outbound CID)", [
 ("Three stacked overrides. Default is the user's primary direct number; a global override at Your Settings > Caller ID; a per-call override from the dialer or conversation thread; plus *67/*82 blocking and a separate incoming-caller-ID display setting.",
  "One ordered fall-through list per external trunk — Prioritized Caller Selection — with four possible locations: This Trunk, Call Source (Queue/Campaign/User DID), Site, and User Extension. Genesys walks the list in order and takes each missing value from the next location down, \"so then the caller information will consist of the Caller Name value from This Trunk and the Caller ID value from the Site\".",
  "Dialpad's model is last-writer-wins across three levels; Genesys's is a per-field fall-through chain evaluated at call time. Genesys's is far more expressive and far harder to predict — the number and the name on a single call can come from two different objects.",
  "Dialpad Caller ID help | Use the Prioritized Caller Selection feature"),

 ("Office-wide toggles at Admin Settings > Office > Office Settings > Office-wide Settings > Caller ID; shared-line default at Departments/Contact Centers > Advanced Settings; per-user global at Your Settings > Caller ID; per-call at the dialer.",
  "Admin > Telephony > Trunks > External Trunks > Calling > Prioritized Caller Selection. Caller ID and Caller Name boxes can be filled on the Trunks, Sites, Queues and Campaigns pages, or come from the user profile's main Work Phone and user name. New External SIP and BYOC Cloud trunks default to This Trunk + Call Source.",
  "Genesys configures identity on the trunk — a network object — and scatters the source values across four other screens. Dialpad configures it where the user is. Genesys's placement is the reason caller ID is a common Genesys support topic.",
  "Dialpad Caller ID help | Configure caller ID; Use the Prioritized Caller Selection feature"),

 ("Two office checkboxes: \"Allow team members to use the office number or group numbers for which they are a member as caller ID\" and \"Allow team members to hide their caller ID. Calls from them will appear as 'unknown'.\" To present a shared line's number: \"You'll need to be an Operator of a Department or Main Line, an Agent of a Call Center, or an Executive Assistant.\"",
  "Trunk configuration needs Telephony > Plugin > All. Agents can type a caller ID per call in the CRM integrations, but \"Global configuration overrides any caller ID name or address that agents input in the client\".",
  "Dialpad grants the right to use an identity through membership — you may present the department's number because you are its operator. Genesys has no such link; whoever can edit the trunk sets it for everyone, and the agent's own choice can be silently overridden.",
  "Dialpad Caller ID help | Configure caller ID; swagger permissions"),

 ("\"You can't hide your caller ID when making a cold external transfer\"; \"Currently, caller ID cannot be updated via desk phones.\"",
  "This Trunk is mandatory in the priority list and cannot be removed. Suppress User Name has four settings: Always, If no user DID is available, If user DID is available, Never — and if User Extension sits at the top, Genesys \"always sends the user name\" regardless of that setting. Carrier policy can override the whole configuration.",
  "Genesys publishes the exceptions to its own rules, including the one where the priority order defeats the suppression setting. That is the kind of edge case a UI must surface, and neither product surfaces it on screen.",
  "Dialpad Caller ID help | Use the Prioritized Caller Selection feature"),

 ("NOT DOCUMENTED as a real-time metric.",
  "NOT DOCUMENTED as a real-time metric.",
  "Neither.",
  "—"),

 ("Call logs proxy_target_id = \"Caller ID used for outbound calls. If a value appears, the call was placed with an outbound ID other than the User's direct line.\" Presence or absence of the field is how you audit shared-line identity use.",
  "Analytics carries ani, remote (\"Name, phone number, or email address of the remote party\") and remoteNameDisplayable, but NOT DOCUMENTED is any field recording which of the four selection locations supplied the caller ID on a given call.",
  "Dialpad can audit \"this call went out under a team identity\"; Genesys cannot tell you which rung of its own priority ladder won. Given Genesys's model is the more complex one, that missing field matters more there than it would at Dialpad.",
  "Dialpad Call Logs field reference | swagger AnalyticsSession; Use the Prioritized Caller Selection feature"),

 ("No separate charge. \"Changeable caller ID\" is included on every Connect, Support and Sell tier. Local Presence (dialling from an area-code-matched number) is a paid add-on — \"*Requires additional purchase of numbers\" — on Sell Advanced/Premium and Support Premium only.",
  "No separate charge documented for caller ID configuration.",
  "Neither charges for the feature. Dialpad charges for the number inventory that makes local presence work, which is the honest place to charge for it.",
  "Dialpad plan matrix | Genesys Cloud pricing hub (no caller-ID line item)"),

 ("Office toggle to allow or forbid hiding caller ID; *67 per call.",
  "Genesys Cloud Voice signs and attests every outbound SIP call under STIR/SHAKEN: Full Attestation (A) for Genesys Cloud Voice numbers, Partial Attestation (B) for BYOC numbers, because \"GCV can authenticate the customer but cannot verify ownership of third-party numbers\".",
  "Genesys documents its attestation posture; the Dialpad corpus reviewed does not state an attestation level anywhere. If answer rates matter, A-versus-B is a question a buyer should be able to answer and can only answer for one of them.",
  "Dialpad Caller ID help | Genesys Cloud Voice support of the STIR/SHAKEN mandate"),

 ("GET /api/v2/users/{id}/caller_id (\"List all available Caller IDs and the active Caller ID for a given user ID\"), POST /api/v2/users/{id}/caller_id.",
  "Site.callerId and Site.callerName via PUT /api/v2/telephony/providers/edges/sites/{siteId}; queue and campaign caller ID on their own objects; the trunk's prioritized selection through trunk base settings. All telephony:plugin:all.",
  "Dialpad can read and set a person's caller ID in two calls. Genesys can set the sources but exposes no endpoint that answers \"what will this user present when they dial out\" — the effective value is only computed at call time.",
  "Dialpad OpenAPI platform-v1.0 | Genesys public swagger"),
])


F(9, "Caller ID name (CNAM)", [
 ("A registered display name attached to a number, pushed to the North American LIDB. Bulk CSV of number-to-name pairs at company level.",
  "No CNAM registration product. Caller *name* is a string configured on the Trunk, Site, Queue or Campaign, or taken from the user profile name, and sent with the call. Registering a name in the LIDB is NOT DOCUMENTED in the swagger or in the reachable help pages.",
  "Dialpad ships the regulated North American product; Genesys ships only the SIP display name. On a US mobile, a Genesys call shows whatever the terminating carrier's own lookup returns, which the customer cannot control from Genesys.",
  "Dialpad CNAM Updates | Use the Prioritized Caller Selection feature; Genesys swagger (searched for CNAM)"),

 ("Admin Settings > My Company > Company Settings > CNAM Updates > download the CSV template > fill in number + display text > upload.",
  "Caller Name boxes on the Trunks, Sites, Queues and Campaigns pages; Site.callerName in the API.",
  "One company-level screen against four scattered fields. Dialpad's is a registration workflow; Genesys's is per-object configuration.",
  "Dialpad CNAM Updates | Use the Prioritized Caller Selection feature"),

 ("Configure: \"Company admins on Dialpad Connect, Dialpad Sell, and Dialpad Support plans can change their team's caller ID displays.\" Failures escalate to the Porting Team.",
  "Telephony > Plugin > All for trunks and sites; queue editing for a queue's caller name.",
  "Dialpad restricts CNAM to company admins on named plans. Genesys's caller name rides on whichever coarse permission owns the object it sits on.",
  "Dialpad CNAM Updates | Genesys swagger permissions"),

 ("\"The display text can't be more than 15 characters (including spaces)\"; no special characters; not solely numbers; toll-free unsupported; \"it will be displayed in all capitals\". Scope: \"Only local Canadian (CA) and American (USA) numbers are currently supported\" — \"Is international Caller ID supported? No.\"",
  "NOT DOCUMENTED — no published character limit, format rule or country restriction for the caller name string.",
  "Dialpad publishes the carrier-imposed rules; Genesys publishes none, which means a Genesys admin discovers the 15-character truncation from a customer complaint rather than from the field's help text.",
  "Dialpad CNAM Updates | Genesys help centre (searched)"),

 ("NOT DOCUMENTED.",
  "NOT DOCUMENTED.",
  "Neither.",
  "—"),

 ("NOT DOCUMENTED — CNAM does not appear as a field in any documented analytics export, and there is no CNAM status report.",
  "NOT DOCUMENTED.",
  "Neither vendor can tell you whether a name change actually propagated. Dialpad at least describes propagation as outside its control; Genesys does not discuss it.",
  "Dialpad Analytics exports (searched) | Genesys help centre (searched)"),

 ("No charge documented for CNAM updates.",
  "No charge documented.",
  "Neither charges.",
  "Dialpad CNAM Updates | Genesys Cloud pricing hub"),

 ("CSV uploads \"are validated against the restricted words and swearwords lists — preventing updates using profanities or even other companies' names.\"",
  "NOT DOCUMENTED as a name-validation control. The related control is STIR/SHAKEN attestation on the call itself.",
  "Dialpad's impersonation blocklist is a genuine anti-abuse control that Genesys does not document — and it is the single most copyable idea in this feature. Any product letting a tenant type a display name needs it.",
  "Dialpad CNAM Updates | Genesys Cloud Voice support of the STIR/SHAKEN mandate"),

 ("NOT DOCUMENTED — CNAM is a CSV upload in the admin portal with no endpoint in platform-v1.0.",
  "Site.callerName is settable via PUT on the site; no LIDB-registration endpoint exists.",
  "Neither can register a name by API. Genesys can at least set the string it sends; Dialpad cannot even do that without a CSV.",
  "Dialpad OpenAPI platform-v1.0 | Genesys public swagger"),
])


F(10, "Branded calling (verified name/logo)", [
 ("Not built in. \"For US numbers, Dialpad partners with TNS\" (Verizon, T-Mobile, AT&T); \"For non-US numbers, Dialpad partners with Hiya\" (Canada: Rogers, Bell; UK: BT/EE, Virgin Media O2; global on Samsung).",
  "Also not built in, and now documented: Genesys names the same market — customers should \"register their numbers with Free Caller Registry\" and \"the key vendors that work with the major wireless carriers are First Orion, Hiya, and TNS\". Genesys does ship STIR/SHAKEN signing itself.",
  "This corrects the current sheet, which records Genesys branded calling as NOT DOCUMENTED. Both vendors refer out to the same three vendors; the difference is that Genesys additionally documents what it does do (attestation) and Dialpad does not.",
  "Dialpad Branded Calling | Genesys Cloud Voice support of the STIR/SHAKEN mandate"),

 ("A Google Form per partner; \"representatives from TNS/Hiya will reach out to you directly to get set up.\" Configured in the partner's system, not in Dialpad.",
  "Nothing in the Genesys admin UI — the customer registers with the analytics vendors directly.",
  "Dialpad at least owns the handoff with a form; Genesys states the vendor names in an FAQ and stops there.",
  "Dialpad Branded Calling | Genesys Cloud Voice support of the STIR/SHAKEN mandate"),

 ("No Dialpad role or permission is documented — the customer works directly with TNS or Hiya.",
  "No Genesys role or permission is documented.",
  "Neither.",
  "Dialpad Branded Calling | Genesys STIR/SHAKEN FAQ"),

 ("Hiya covers 18 listed countries including Australia, Canada, the UK, New Zealand, Germany, France, Brazil and Singapore.",
  "Only SIP-originated calls can be signed: \"Traditional TDM infrastructure does not currently have a technical mechanism to implement STIR/SHAKEN\", and a SIP call crossing TDM \"will lose the signature\". Genesys also states plainly that it cannot see how a call is labelled downstream.",
  "Genesys documents the failure modes of the thing it does ship. Dialpad documents the coverage of the thing it refers you to. Both are useful; only Genesys's tells you when the protection silently stops working.",
  "Dialpad Branded Calling | Genesys Cloud Voice support of the STIR/SHAKEN mandate"),

 ("NOT DOCUMENTED.",
  "NOT DOCUMENTED.",
  "Neither.",
  "—"),

 ("NOT DOCUMENTED.",
  "NOT DOCUMENTED. Genesys states it directly: \"Originating carriers do not know the routing on a call-by-call basis\", so it cannot report how a call appeared.",
  "Neither vendor reports attestation level or spam labelling per call. This is an industry-wide blind spot, not a divergence — and worth knowing before promising a customer any answer-rate reporting.",
  "Dialpad Analytics exports (searched) | Genesys STIR/SHAKEN FAQ"),

 ("NOT DOCUMENTED — priced by TNS/Hiya, not by Dialpad, and no figure appears in the help centre.",
  "NOT DOCUMENTED — priced by the registry vendors.",
  "Identical: a named add-on with no published price at either vendor.",
  "Dialpad Branded Calling | Genesys STIR/SHAKEN FAQ"),

 ("NOT DOCUMENTED for attestation. The corpus reviewed does not state a STIR/SHAKEN attestation level for Dialpad-originated calls.",
  "Documented: Full Attestation (A) for Genesys Cloud Voice numbers, Partial Attestation (B) for BYOC numbers. \"Calls will not be blocked solely for not receiving an A level attestation\", but attestation \"may impact algorithms at some point\".",
  "Genesys publishes its attestation levels and Dialpad does not. For a US outbound-heavy customer this is the one hard fact in the whole feature, and only one vendor supplies it.",
  "Dialpad help centre (searched) | Genesys Cloud Voice support of the STIR/SHAKEN mandate"),

 ("NOT DOCUMENTED — no endpoint in the Dialpad OpenAPI spec.",
  "NOT DOCUMENTED — not present in the Genesys public swagger.",
  "Identical gap.",
  "Dialpad OpenAPI platform-v1.0 | Genesys public swagger"),
])
