# -*- coding: utf-8 -*-
"""Area 10 - Invoicing & billing operations.

Source keys as in Areas 1-9, plus:
  F9-PORTAL  documentation.five9.com/bundle/billing-portal/...
"""

SHEET = "10 Invoicing ops"

A = "10 Invoicing ops"

ROWS = [
    [
        A,
        "Invoice structure and line items",
        "What is actually printed on the bill, and in what sections.",
        "billing",
        "The invoice is the only artefact every customer reads. Its section "
        "structure determines whether a charge is explicable.",
        "Genesys invoice sections, verbatim: Billing details (Payable in, "
        "Payment Terms, Service Period, Description, Qty, Rate, Amount); Core "
        "services and fees (user licences and AppFoundry add-ons); Resource "
        "charges (SMS and messaging, plus fair-use overages); AppFoundry "
        "third-party ISV Partner charges; Device charges (physical edges, "
        "phones); Telco usage charges (\"Toll-Free Calling Service, Inbound and "
        "Outbound Calling Service, Call Surcharges and Number Setup Charges\"); "
        "Taxes and fees. Dialpad Billing Summary sections: Current Plan, "
        "Payment Information, Billing History.",
        "Per billing cycle.",
        "Genesys: PDF invoice with a linked usage report for reconciliation. "
        "Dialpad: \"download a PDF of each bill (click the billing date to "
        "view)\". Five9: Billing Portal > Viewing Your Invoices.",
        "company / organisation; office-level allocation covered below.",
        "Billing admin. Five9 requires an explicit permission - group vcc, "
        "subset domainadmin, \"Access billing tab in portal (legacy)\".",
        "This row is the presentation of every charge in Areas 9 and 11.",
        "An invoice line naming a number or a user is low-sensitivity but is "
        "still an internal record; Five9 and Dialpad both gate the billing view "
        "separately from admin.",
        "Consumes rating. Feeds finance, cost allocation and disputes.",
        "The most structured published invoice of the three, with a documented "
        "section per charge type and per-line Qty/Rate/Amount so any charge is "
        "checkable. Distinguishes \"Genesys Cloud User\" (on-demand rate) from "
        "\"Genesys Cloud User - Prepay\" as separate lines. Payment terms \"Net "
        "30\". [GEN-INVEX]",
        "Three sections with a per-bill PDF and, unusually, a customer-authored "
        "note: \"Add a note to your bill... (visible to both your company, and "
        "Dialpad)... This message will now be visible at the bottom of your "
        "invoice.\" Billing History shows invoice date, amount, status (paid or "
        "owing), description and notes. [Dialpad 'View your Dialpad billing "
        "summary']",
        "Billing Portal with Viewing Your Subscriptions, Viewing Your Invoices "
        "and Viewing Your Recent Payments; \"Depending on your account, the "
        "balance is either your credit amount or the sum of all posted "
        "invoices.\" Region-specific portals: SCL/ATL login.five9.com, UK "
        "login.five9.eu, MTL login.five9.ca, EU login.eu.five9.com. Line-item "
        "structure NOT DOCUMENTED. [F9-PORTAL]",
        "Genesys publishes its invoice anatomy section by section, which is "
        "what makes its usage charges defensible - every overage has a section, "
        "a code and a rate. Dialpad's customer-authored invoice note is a small "
        "feature with real value: it lets finance attach a PO or a cost centre "
        "to the bill without a support ticket. Five9 documents the portal but "
        "not the invoice. Separating prepay from on-demand seats as distinct "
        "lines (Genesys) is the detail that makes a commit-plus-overage model "
        "auditable.",
        "An invoice with a section per charge type - subscription, usage, "
        "one-off, taxes and fees - and Qty/Rate/Amount on every line. Add a "
        "customer note field, as Dialpad does. Separate committed from "
        "on-demand quantities on the face of the invoice.",
        "GEN-INVEX; Dialpad billing summary article; F9-PORTAL",
        "High for Genesys and Dialpad. Five9 invoice structure NOT DOCUMENTED.",
    ],
    [
        A,
        "Billing cycle, cutoff and arrears vs advance",
        "When the meter stops and when the money moves.",
        "billing",
        "Subscription is billed ahead, usage behind. That mismatch is the "
        "reason invoices span two service periods and the single most-asked "
        "billing question.",
        "Genesys, verbatim: \"Genesys always bills overage charges monthly, in "
        "arrears, regardless of whether the contract is monthly or annual\" and "
        "\"Genesys bills prepay subscription items, like add-ons or bundles, "
        "one month in advance for annual month-to-month plans, or one year in "
        "advance for annual prepay plans.\" Consequence, verbatim: \"When usage "
        "and prepay items appear on the same invoice, the Service Dates shows "
        "multiple months... This behavior is expected and reflects that usage "
        "is billed after the fact, while prepay subscriptions are billed "
        "ahead.\" Worked example: \"usage items from March 17 through April 16 "
        "appear on the April 18 invoice\", while prepay covers April 17 to May "
        "16.",
        "Monthly cycle; usage lags by one period.",
        "Genesys links a usage report for the same period so the invoice can be "
        "reconciled line by line.",
        "organisation.",
        "Billing admin.",
        "n/a - a timing rule, not a charge.",
        "n/a.",
        "Consumes rating. Feeds reconciliation and accruals.",
        "Fully documented including the two-month service-date artefact and a "
        "worked date example. [GEN-INV]",
        "\"Your plan's payment terms determine how soon you'll see your first "
        "charge after you upgrade your trial\" and \"Payment terms are detailed "
        "on your signed service order, please refer to your contract\" - i.e. "
        "the cycle is contractual, not published. Billing Summary shows \"an "
        "estimate of your next monthly billing statement, and when your next "
        "billing statement is due.\" [DP-BILLFAQ; Dialpad billing summary "
        "article]",
        "NOT DOCUMENTED. [F9-PORTAL]",
        "Genesys is alone in explaining why a single invoice covers two "
        "different periods, and that explanation is worth copying verbatim in "
        "spirit - it is a confusing but correct behaviour that generates "
        "support tickets at every vendor that does not explain it. Dialpad's "
        "next-bill estimate in-product is the more useful customer-facing "
        "feature. Five9 documents neither.",
        "Bill subscription in advance and usage in arrears, show both service "
        "periods on the invoice, and explain the two-period behaviour on the "
        "invoice itself rather than in a help article.",
        "GEN-INV; DP-BILLFAQ; Dialpad billing summary; F9-PORTAL",
        "High for Genesys. Medium for Dialpad. NOT DOCUMENTED for Five9.",
    ],
    [
        A,
        "Usage report and bill reconciliation",
        "Proving that the invoice matches what was actually used.",
        "billing",
        "The capability that turns an invoice from an assertion into a "
        "checkable claim. Only one vendor documents a reconciliation process.",
        "Not a formula. Genesys: \"Telco Usage Charges and bill reconciliation "
        "processes are described in detail here: Reconcile your Genesys Cloud "
        "Voice invoice against your usage report\", plus \"Go to Admin > "
        "Subscription > Resources Report\" for on-demand resource usage, and a "
        "worked five-step reconciliation for API charges (determine allowance, "
        "review usage, reconcile, apply rate, match to invoice).",
        "Per billing period.",
        "Genesys usage reports: CSV, EU one year / US and AP five years. "
        "Dialpad: \"Export CSV of monthly usage\".",
        "company / office (Dialpad Usage History carries an Office column and "
        "filter for company admins).",
        "Billing admin.",
        "n/a.",
        "Usage exports contain called and calling numbers.",
        "Consumes the CDR and the meters. Feeds dispute resolution.",
        "A documented, step-by-step reconciliation process with a dedicated "
        "article per charge family and an in-product Resources Report. The "
        "invoice footer links to it: \"The bottom of your invoice includes "
        "links to the Genesys Fair Use Policy and Genesys Cloud billing "
        "resources. These articles explain in detail how allowances and "
        "overages are calculated so that you can verify your charges at any "
        "time.\" [GEN-INV; GEN-INVEX]",
        "Credits and Usage shows \"Available Dialpad credits, Plan usage "
        "balance, Usage history, Export CSV of monthly usage\", and a Plan "
        "Usage Balance table with Committed, Spent, Available and Used %. "
        "[DP-CREDITS]",
        "NOT DOCUMENTED as a reconciliation process. [F9-PORTAL]",
        "Genesys putting a link to its own fair-use policy on the bottom of the "
        "invoice, explicitly so customers can verify the charges, is the "
        "strongest single trust signal found in this exercise and costs "
        "nothing. Dialpad's Committed/Spent/Available/Used% table is the better "
        "in-product view - it answers 'how much of what I bought have I used' "
        "at a glance. Five9 has neither.",
        "Ship a usage report that reconciles line by line to the invoice, link "
        "it from the invoice, and show a Committed / Spent / Available / Used % "
        "table in-product. Verifiability is cheaper than dispute handling.",
        "GEN-INV; GEN-INVEX; DP-CREDITS; F9-PORTAL",
        "High.",
    ],
    [
        A,
        "Departmental billing and cost-centre allocation",
        "Splitting one bill across the teams that caused the cost.",
        "billing",
        "Chargeback. Weakly supported across all three, and the gap most often "
        "filled by a spreadsheet.",
        "Not a formula. The published mechanisms are dimensional rather than "
        "financial: Dialpad's Usage History carries \"an Office column and "
        "filter\" for company admins and office admins see only their own "
        "office; Genesys scopes by division; Five9 reports by campaign, skill "
        "and agent group. None of the three issues a per-department invoice.",
        "Per billing period, per office/division/team.",
        "CSV usage exports carrying the office or division dimension.",
        "office (Dialpad), division (Genesys), agent group/campaign (Five9).",
        "Company admin sees all; office admin sees their own (Dialpad's model "
        "is the most explicit).",
        "No separate charge. The absence of true chargeback is the finding.",
        "Cost allocation exposes which teams called whom.",
        "Consumes the usage report. Feeds internal recharge.",
        "Division is a first-class scoping dimension across analytics and "
        "configuration, and divisionIds sit on the conversation record, so "
        "usage can be attributed. A per-division INVOICE or chargeback report "
        "is NOT DOCUMENTED. [GEN-API; GEN-COLS]",
        "The clearest published model of the three, and still only a filter: "
        "\"Company admin: View usage across all offices. Usage History includes "
        "an Office column and filter. Office admin: View usage for your "
        "assigned office only.\" A per-office invoice is NOT DOCUMENTED. "
        "[DP-CREDITS]",
        "Cost reports exist per campaign and per DNIS (Outbound Campaign Costs, "
        "Inbound Toll-Free Cost) which is chargeback-adjacent and better than "
        "nothing, but per-department billing is NOT DOCUMENTED. [F9-STD "
        "campaign-reports]",
        "Nobody does real chargeback. Five9 comes closest by accident - "
        "campaign and DNIS cost reports let a business unit be billed for its "
        "own numbers - and that is the model worth copying: attribute cost to "
        "the NUMBER or the CAMPAIGN, both of which map cleanly to a business "
        "unit, rather than trying to attribute it to a person. Dialpad's "
        "office-scoped admin view is the right access model.",
        "Attach a cost-centre code to every number, queue and campaign, and "
        "produce a cost-by-cost-centre report from the CDR. That is 90% of "
        "chargeback for a fraction of the effort of per-department invoicing.",
        "GEN-API; GEN-COLS; DP-CREDITS; F9-STD campaign-reports",
        "High that none of the three ships chargeback.",
    ],
    [
        A,
        "PO and cost-centre codes",
        "Putting the customer's own reference on the bill so their finance "
        "system can match it.",
        "billing",
        "A small field with disproportionate effect on whether an invoice gets "
        "paid on time.",
        "Not a formula. Dialpad is the only one of the three with a published "
        "mechanism, and it is a free-text note rather than a structured field: "
        "\"Add a note to your bill... This message will now be visible at the "
        "bottom of your invoice.\"",
        "Per invoice.",
        "Appears on the PDF invoice.",
        "company.",
        "Billing admin.",
        "No charge.",
        "None.",
        "Feeds the customer's AP process.",
        "A structured PO or cost-centre field is NOT DOCUMENTED. [GEN-INVEX]",
        "A free-text note per invoice, visible to both parties on the PDF. "
        "[Dialpad billing summary article]",
        "NOT DOCUMENTED. [F9-PORTAL]",
        "Only Dialpad ships anything here, and a free-text note is a "
        "surprisingly effective 80% solution - it lets finance attach whatever "
        "reference their ERP needs without the vendor modelling PO numbers. The "
        "structured version (a PO field that appears in a fixed place on every "
        "invoice) is absent everywhere, which for enterprise sales is a "
        "genuine gap.",
        "A structured PO/reference field on the account and an optional "
        "free-text note per invoice, both printed in a fixed position. Cheap, "
        "and it removes a category of payment delay.",
        "GEN-INVEX; Dialpad billing summary article; F9-PORTAL",
        "High that only Dialpad documents it.",
    ],
    [
        A,
        "Payment methods",
        "How the money actually gets paid, and what each method costs.",
        "billing",
        "Card, invoice or ACH. The interesting part is which methods carry a "
        "surcharge.",
        "Not a formula. Dialpad: credit card or invoiced contract, switchable "
        "in both directions; \"We accept the following credit card payment "
        "methods, from all states and countries as long as postal and CVV are "
        "verified\" and \"Prepaid credit cards are not supported.\" Five9: "
        "\"To pay an invoice using a credit card (processing fees apply), "
        "please contact the Collections Team at billing@five9.com to receive a "
        "registration link\" - card payment is both fee-bearing and "
        "not self-service. Genesys: \"Payment Terms: 'Net 30'\".",
        "Per invoice.",
        "Payment history is visible in all three portals.",
        "company.",
        "Billing admin.",
        "Five9 is the only one of the three to state a payment PROCESSING FEE, "
        "and it applies to card payment. Amount NOT PUBLISHED.",
        "Card details are PCI-scope data; all three keep them in the billing "
        "portal rather than the product.",
        "Feeds collections and dunning.",
        "Net 30 invoicing implied by the published payment terms; self-service "
        "card management is NOT DOCUMENTED in the Resource Center. "
        "[GEN-INVEX]",
        "Card or invoiced contract, self-service card update, documented "
        "switch procedures both ways, published card restrictions. [DP-BILLFAQ; "
        "Dialpad billing summary and credit card verification articles]",
        "Card payment requires contacting the Collections Team for a "
        "registration link and \"processing fees apply\". Recent Payments is "
        "viewable in the portal. [F9-PORTAL]",
        "Five9 charging a processing fee for card payment and requiring an "
        "email to Collections to set it up is the most friction of the three by "
        "a wide margin, and worth naming because it is a real cost and a real "
        "delay. Dialpad's self-service switching in both directions is the "
        "customer-friendly end. The prepaid-card exclusion is standard "
        "anti-fraud practice and worth copying.",
        "Card and ACH self-service with no surcharge, invoiced terms for "
        "larger accounts, and prepaid cards refused. If a payment method must "
        "carry a fee, publish the amount.",
        "GEN-INVEX; DP-BILLFAQ; Dialpad billing articles; F9-PORTAL",
        "High.",
    ],
    [
        A,
        "Auto-recharge and prepaid balance",
        "Topping the balance up automatically so service does not stop "
        "mid-call.",
        "billing",
        "A convenience feature that is also a spend risk - it is the mechanism "
        "by which a fraud incident becomes a large bill.",
        "Dialpad, verbatim: \"Turn on auto-recharge to avoid interruptions. "
        "When auto-recharge is on, Dialpad adds credits to your account when "
        "your balance drops below $5.\" The top-up AMOUNT, any daily cap, and "
        "any limit on recharges per period are NOT PUBLISHED.",
        "Triggered on balance threshold.",
        "Transaction history in Credits and Usage.",
        "company / office.",
        "Company or Office Admins.",
        "The recharge itself is the charge. No fee is documented.",
        "Auto-recharge with no documented cap is the exact mechanism that turns "
        "toll fraud into an unbounded loss - see Area 12.",
        "Consumes the credit balance. Feeds spend controls and fraud exposure.",
        "NOT DOCUMENTED. Genesys's post-paid overage model means there is no "
        "balance to recharge. [GEN-INVEX]",
        "Documented with a published $5 trigger threshold; the recharge amount "
        "and any frequency cap are NOT PUBLISHED. [DP-CREDITS]",
        "Balance exists in the portal; auto-recharge is NOT DOCUMENTED. "
        "[F9-PORTAL]",
        "Only Dialpad documents auto-recharge, and what it does NOT document is "
        "the important half: how much is added, how often it can fire, and "
        "whether there is a daily ceiling. A $5 trigger with no published cap "
        "means a compromised account can recharge repeatedly. This is directly "
        "relevant to us - our own auto-recharge has been observed to loop per "
        "user rather than per company, in parallel, every two minutes, with no "
        "idempotency key, which is the same failure mode with the brakes off.",
        "Auto-recharge with a published top-up amount, a hard daily cap, a "
        "minimum interval between recharges, and an idempotency key per attempt "
        "so a retry cannot double-charge. Notify on every recharge, not just on "
        "failure.",
        "GEN-INVEX; DP-CREDITS; F9-PORTAL",
        "High that only Dialpad documents it; the caps are NOT PUBLISHED "
        "anywhere.",
    ],
    [
        A,
        "Credits, adjustments and refunds",
        "Money going back the other way when something was wrong or unused.",
        "billing",
        "Policy more than mechanism. Only Dialpad states its position plainly.",
        "Not a formula. Dialpad, verbatim: \"Unfortunately, we don't offer "
        "refunds for unused licenses. As stated in our ToS, we have a no-refund "
        "policy on annual purchases. If you purchased a license by mistake (it "
        "happens) and contact us within 3 days, we're happy to issue you a "
        "refund\" and \"Refunds will not be honored if license(s) are not "
        "removed after a deletion.\"",
        "Ad hoc.",
        "Appear on the next invoice.",
        "company.",
        "Billing admin / account team.",
        "n/a.",
        "None.",
        "Feeds the invoice.",
        "Refund and adjustment policy is NOT DOCUMENTED in the Resource "
        "Center. [GEN-INVEX]",
        "A published no-refund policy on annual purchases with a 3-day mistake "
        "window and an explicit condition that the licence must actually be "
        "removed. [DP-BILLFAQ]",
        "NOT DOCUMENTED. [F9-PORTAL]",
        "Dialpad is the only one of the three to publish a refund policy at "
        "all, and it publishes an unfavourable one clearly - which is the "
        "right way round. The 3-day mistake window is a small piece of good "
        "faith that costs little and prevents a class of dispute. The condition "
        "that a deleted licence must also be REMOVED before a refund is honoured "
        "is the trap: deleting a user is not the same as removing the seat.",
        "Publish the refund policy including any grace window, and make "
        "removing a seat a single action rather than two - the Dialpad trap "
        "exists because deletion and de-provisioning are separate steps.",
        "GEN-INVEX; DP-BILLFAQ; F9-PORTAL",
        "High for Dialpad. NOT DOCUMENTED elsewhere.",
    ],
    [
        A,
        "Dunning and failed payment",
        "What happens between a card declining and the service stopping.",
        "billing",
        "The process most likely to lose a customer through silence. Thinly "
        "documented everywhere.",
        "Not a formula. Dialpad, verbatim: \"In most cases, your service is not "
        "canceled right away. Depending on your account status, you may still "
        "have time to update your billing information before service is "
        "interrupted.\" The number of retries, the notice period and the "
        "suspension point are NOT PUBLISHED by any of the three.",
        "On payment failure and at intervals afterwards.",
        "Email notification; Dialpad documents receiving \"a Dialpad billing "
        "email asking me to update my payment method\".",
        "company.",
        "Billing admin receives the notice.",
        "Late fees or reconnection charges are NOT DOCUMENTED anywhere.",
        "Service suspension for a contact centre is an operational incident, "
        "not just a commercial one.",
        "Consumes payment failure. Feeds suspension.",
        "Genesys documents what happens after a subscription ENDS (\"Billing "
        "after your subscription ends\") but the dunning sequence before that "
        "is NOT DOCUMENTED. [Genesys 'Billing after your subscription ends']",
        "Documented in outline - service is not cancelled immediately and there "
        "is time to fix it - but the sequence and timings are NOT PUBLISHED. "
        "[DP-BILLFAQ]",
        "A Collections Team exists (billing@five9.com); the dunning process is "
        "NOT DOCUMENTED. [F9-PORTAL]",
        "All three are vague here, and the vagueness is probably deliberate - "
        "publishing 'we suspend on day 14' invites customers to pay on day 13. "
        "But the customer-facing half should be published: how many notices, to "
        "whom, and how much warning before interruption. Dialpad's reassurance "
        "that service is not cut immediately is the minimum and is better than "
        "the silence of the other two. This is directly relevant to us - a "
        "platform that sends no dunning email at all and then locks everyone "
        "out is the worst possible version of this row.",
        "A published dunning ladder: notice on failure, retry schedule, "
        "reminders at fixed intervals to a named billing contact, and a stated "
        "number of days before any interruption. Never suspend without prior "
        "notice.",
        "Genesys billing-after-subscription-ends article; DP-BILLFAQ; F9-PORTAL",
        "Medium. Only Dialpad publishes anything, and only in outline.",
    ],
    [
        A,
        "Spend alerts and usage notifications",
        "Being told you are burning through an allowance before the invoice "
        "arrives.",
        "billing",
        "The single most requested billing feature and the least well served by "
        "all three.",
        "Not a formula. Published in-product views: Genesys Billing & Usage "
        "page and Resources Report showing committed vs on-demand consumption; "
        "Dialpad Plan Usage Balance table with \"Committed, Spent, Available, "
        "Used %\". Threshold ALERTS on spend or allowance consumption are NOT "
        "DOCUMENTED by any of the three.",
        "Views are current; alerts do not exist.",
        "n/a.",
        "company / office.",
        "Billing admin.",
        "Not charged.",
        "A spend alert is also a fraud alert - see Area 12.",
        "Consumes usage against allowance. Would feed spend control.",
        "Usage tracking is provided per feature (\"Genesys provides you with a "
        "way to track actual basic routing / IVR usage\", \"You can track your "
        "BYO SMS usage on the Billing & Usage page\") but a threshold alert is "
        "NOT DOCUMENTED. [GEN-FAIR]",
        "The Plan Usage Balance table gives Used % per service, which is the "
        "raw material for an alert, but a threshold notification is NOT "
        "DOCUMENTED. Auto-recharge notifies implicitly by charging. "
        "[DP-CREDITS]",
        "NOT DOCUMENTED. [F9-PORTAL]",
        "None of the three alerts on spend, despite all three shipping the "
        "Used % that an alert would fire on. That is a striking collective gap "
        "given that every one of them sells a metered product, and it means the "
        "first signal of runaway usage is the invoice. Dialpad's Used % column "
        "is one small step from an alert and nobody has taken it.",
        "Alert at 50%, 80% and 100% of every allowance and of any configured "
        "spend cap, to the billing contact and in-product. This is the highest "
        "value-to-effort item in the whole billing half of this workbook.",
        "GEN-FAIR; DP-CREDITS; F9-PORTAL",
        "High that none of the three ships spend alerting.",
    ],
    [
        A,
        "Billing-admin role and permissions",
        "Who is allowed to see the money and change the subscription.",
        "governance",
        "Deliberately separated from operational admin at all three, which is "
        "the correct design.",
        "Not a formula. Genesys: Billing > All, or Billing > Subscription > Add "
        "and Billing > Subscription > View - note that ADDING a wallboard "
        "account needs a billing permission because it changes the "
        "subscription. Dialpad: Company or Office Admins for Credits and Usage, "
        "with office admins scoped to their own office; \"only Company Admins "
        "are able to set retention policies\". Five9: group vcc, subset "
        "domainadmin, \"Access billing tab in portal (legacy)\", enabled per "
        "user in Admin Console, and \"You can enable other administrators and "
        "users to access the portal as the domain administrator. In turn, these "
        "administrators can enable other users.\"",
        "n/a.",
        "n/a.",
        "company / office / domain.",
        "This row IS the permission model.",
        "n/a.",
        "Billing access exposes contract terms and spend, which is commercially "
        "sensitive but not personal data. Five9's cascading enablement (admins "
        "can enable other users, who can enable others) is a privilege-"
        "escalation shape worth noting.",
        "Gates every other row in this Area.",
        "Billing is a distinct permission domain from analytics and telephony, "
        "and subscription-changing actions are gated on it even when they look "
        "like feature configuration. [GEN-WALL; GEN-INVEX]",
        "Two-level scoping - company admin sees all offices, office admin sees "
        "one - applied consistently across usage, credits and retention. "
        "[DP-CREDITS; DP-RET]",
        "A single named permission, granted per user, with cascading "
        "delegation. [F9-PORTAL]",
        "Genesys's principle - money and account shape sit above ordinary "
        "admin, and anything that changes the subscription needs a billing "
        "permission - is the cleanest rule of the three and generalises well. "
        "Dialpad's office scoping is the best fit for multi-site organisations. "
        "Five9's cascading delegation is the weakest: a chain of users each "
        "enabling the next means nobody can easily answer 'who can see our "
        "invoices'.",
        "A billing role separate from operational admin, scoped by office, with "
        "any subscription-changing action gated on it. Do not allow delegated "
        "grant chains - a billing grant should come from an owner, not from "
        "another grantee.",
        "GEN-WALL; GEN-INVEX; DP-CREDITS; DP-RET; F9-PORTAL",
        "High.",
    ],
    [
        A,
        "Billing API and invoice export",
        "Getting billing data out programmatically instead of by download.",
        "billing",
        "Weak across all three, with one interesting exception on the partner "
        "side.",
        "Not a formula. Genesys operates an AppFoundry billing API but it is "
        "for PARTNERS to submit usage inward, not for customers to pull data "
        "out: \"License count is managed by a third-party AppFoundry ISV "
        "Partner who submits a customers usage on a daily base through the "
        "AppFoundry billing API.\" Customer-facing invoice APIs are NOT "
        "DOCUMENTED anywhere. Exports: Genesys usage reports CSV; Dialpad "
        "\"Export CSV of monthly usage\" and per-invoice PDF; Five9 portal "
        "views.",
        "Per billing period.",
        "CSV and PDF; no API.",
        "company.",
        "Billing admin.",
        "Not charged.",
        "Billing exports carry called and calling numbers in the usage detail.",
        "Feeds the customer's finance systems.",
        "A partner-facing billing API for usage submission; a customer-facing "
        "invoice or usage API is NOT DOCUMENTED. Usage reports are CSV "
        "downloads. [GEN-INVEX; GEN-RET]",
        "CSV usage export and PDF invoices; no billing API documented. NOT "
        "DOCUMENTED. [DP-CREDITS; Dialpad billing summary article]",
        "Portal views only; no billing API documented. NOT DOCUMENTED. "
        "[F9-PORTAL]",
        "None of the three offers a customer-facing billing API, which for "
        "products that expose deep analytics APIs is a conspicuous asymmetry - "
        "you can pull every interaction programmatically but you must download "
        "your invoice by hand. The AppFoundry billing API shows Genesys has "
        "built the machinery and pointed it at partners rather than customers.",
        "A read-only billing API returning invoices, line items and usage by "
        "period, plus a signed CSV/JSON pull for the usage detail. Finance "
        "systems should not need a human with a browser.",
        "GEN-INVEX; GEN-RET; DP-CREDITS; F9-PORTAL",
        "High that none of the three ships a customer billing API.",
    ],
]
