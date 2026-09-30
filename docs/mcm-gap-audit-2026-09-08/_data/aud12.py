# -*- coding: utf-8 -*-
SHEET = "12 Billing & cost"
M = "12. Billing & cost"
S3 = "docs/status-by-feature-2026-09-03.md §10"
DB = "Production DB today: 111 of 1,756 call rows since 1 Sep carry cost>0 (so the 2 Sep 'every call rated at zero' finding is STALE in part — which path rates them is NOT DETERMINED); router credit 0 / balance 0 (control call_blocked 5) — no balance check on the call path."

ROWS = [
[M, "Plan tiers & per-seat price", 'EXCLUDED',
 "Billing > Plan / comparison / purchase; three plans settled 2 Sep (Starter / Growth / Scale, allowances specified).",
 "plans table prices checkout (correct); src/lib/plan-catalogue.ts is a hardcoded second copy feeding the comparison table, usage overage rates and add-ons.",
 "n/a", "Checkout yes; display disagrees.",
 "Published per-seat list in six currencies, seat minimums, office caps (ref 12.1).",
 'EXCLUDED BY OWNER 10 Sep 2026 — pricing is handled by the super-admin portal (admin-unified.mycountrymobile.com), not this PBX build. Previous status: BROKEN, previous priority: 1. Ultimate $2 in the DB vs $42 shown (14 companies); plan price edits leave no audit trail.', "Defect", "Delete the hardcoded catalogue; read /plan/list.",
 "billing-two-price-sources memory 3 Sep (DB read); not re-read today.", "Prior live (3 Sep)", 3, "memory billing-two-price-sources-and-no-tax; docs/billing-plan-spec.md"],

[M, "Licence management", "WORKING",
 "Seats: buy, remove at cycle end, restore, idle warning; Licenses page; storage sync/purchase; company licence list.",
 "userRoute /licenses /buy-license /revoke-license; planRoute; companyLicenseRoute.", "n/a", "Yes.",
 "Pay-for-unassigned rule wording, transfer licence between people (ref 12.2).", "—", "—", "—", "3 Sep 'closest match to the reference'.", "Prior audit (3 Sep)", 3, S3],

[M, "Domestic calling — bundled vs metered", "BROKEN",
 "Usage screen; plan minute allowance (company.call_duration); usage counters.",
 "cdr-ingest.py had no rating step (2 Sep); call_rates has 288,679 rows; companies.call_duration_used read in 3 places, written in none.",
 "Router has no credit/balance check — an EXPIRED company with $0 can dial internationally.", "Partly rated; never capped.",
 "Per-licence rating, included minutes, balance guard before dial (ref 12.3). The AI product already has the right pattern (allowance → balance guard → locked charge).",
 DB, "Defect", "cdr-ingest (rate lookup) + router (balance guard, copy AIController's).",
 DB, "DB + grep (today)", 1, "memory voice-calls-are-not-billed; ai-billing-is-the-working-meter"],

[M, "International calling & bundles", "PARTIAL",
 "Calling rates > Outbound rates / Destinations; Global-unlimited-style bundle: none.", "call_rates complete; international_refusal in router.",
 "Refusal wired (proof owed, D1).", "Rating partial.", "8,000-minute bundle, published overage table (ref 12.4).", "—", "Gap", "Same as 12.3.", "Tracker D1; DB today.", "Grep (today)", 2, "docs/admin-audit-tracker.md D1"],

[M, "Toll-free inbound charges", "NOT DETERMINED", "No toll-free-specific billing seen.", "—", "n/a", "Unknown.", "Per-whole-minute inbound billing, credit dependency (ref 12.5).", "—", "—", "—", "Not checked.", "Not verified", 3, "—"],

[M, "Messaging charges (SMS/MMS, A2P fees)", "PARTIAL",
 "Usage screen; SMS/MMS allowances on the plan (free_sms, free_outbound_mms).",
 "SMS billing logic checks balance and deducts (LIVE 3 Sep) but writes no ledger row; usage counters never written (sms_used is not a column).",
 "n/a", "Deducts; does not report.", "Segment billing, per-licence rate, A2P fee pass-through on invoice (ref 12.6).",
 "Usage on the invoice/statement: BUILD.", "Defect", "default-api ledger write + counters.", "3 Sep.", "Prior audit", 2, S3],

[M, "Fax charges", "PARTIAL", "Same as messaging: deducts, no ledger.", "faxRoute + billing helper.", "n/a", "Deducts.", "Page allowance and per-page overage (ref 12.7).", "—", "Defect", "Same.", "3 Sep.", "Prior audit", 3, S3],

[M, "Add-on licences", "STORED-ONLY", "Billing > Add-ons page (coming-soon badge): catalogue only.", "src/lib/addons.ts hardcoded.", "n/a", "No.",
 "Purchasable add-ons with prices (ref 12.8).", "—", "Gap", "planRoute customize-plan exists.", "Badge inventory today; 3 Sep.", "Code (today)", 3, S3],

[M, "Credits, wallet & auto-recharge", "BROKEN",
 "Credit top-up (15 on record), saved cards, low-balance email (cron works), auto-recharge setting (per USER).",
 "CronController.autoRechargeLowBalanceHandler every 2 min: iterates ALL users, tops up the COMPANY balance per user, in parallel, with NO Stripe idempotency key. Nightly renewal writes 3–4 duplicate billing rows (cron runs on ≥2 servers).",
 "n/a", "Top-up yes; auto-recharge dangerous.",
 "Company-scoped wallet, draw-down order, $5 default trigger (ref 12.9).",
 "Can charge a customer many times over at launch scale (only 2 auto-recharges ever fired). Third cron writer not yet identified.", "Defect",
 "default-api cron: company scope + idempotency key + NODE_APP_INSTANCE on non-primary boxes.", "auto-recharge + billing-cron memories 4 Sep (code + DB rows).", "Prior audit", 1, "memory auto-recharge-can-multi-charge; billing-cron-runs-on-three-servers"],

[M, "Taxes & regulatory fees", "MISSING",
 "planRoute /calculate-tax exists; 0 of 143 invoices ever carried tax; no e911 fee, USF, CRF lines.", "Stripe Tax has no telecom code (vendor decision memo).", "n/a", "No.",
 "Itemised e911 $0.99/line, USF, TRS, CRF, state/local (ref 12.10).", "Signup's calculatePlanTax masks errors as 'bad request' (signup memo).", "Gap", "Fee-line shape now; tax engine later.",
 "billing-two-price-sources memory 3 Sep.", "Prior audit", 1, "memory billing-two-price-sources-and-no-tax; telecom-tax-vendor-decision"],

[M, "BYOC / bring your own carrier", "MISSING",
 "Not a customer concept. MCM itself terminates via 46 Labs (IP trunk) and buys numbers from DIDWW; customers cannot bring carriage.", "providers table (add_prefix 77701).", "Kamailio → carrier.", "n/a",
 "Customer trunks per site (Genesys) — ref 12.11.", "—", "Gap (strategic)", "Kamailio per-tenant trunk routing.", "number-vendor map 31 Aug; router log 'outbound provider: Ucaas Ca…' today.", "Code + log (today)", 3, "memory number-vendor-integration-map"],

[M, "Billing visibility & change tracking", "PARTIAL",
 "Billing summary, statement, usage, invoice, cost centres (coming-soon), modules, resources pages.",
 "billingRoute /list; no PDF document service; no billing change log; no dunning (78 failed charges, zero emails); 7-day cliff deactivates every user hourly.",
 "n/a", "Partly.", "PDF invoices, billing changelog, dunning + on-hold grace (ref 12.12).",
 "Two states only — works, or everyone locked out (no-dunning memory).", "Gap + defect", "default-api renewPlanCron/planInactive + a doc service.",
 "no-dunning memory 4 Sep (78 rows counted live).", "Prior live (4 Sep)", 2, "memory no-dunning-silent-payment-failures"],
]
