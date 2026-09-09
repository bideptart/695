# -*- coding: utf-8 -*-
"""Index and source map - the first sheet a reader opens."""

SHEET = "Index & sources"

COLUMNS = [
    ("A", "Sheet", 30),
    ("B", "What is in it", 66),
    ("C", "Rows", 10),
    ("D", "Read it when you want to know", 62),
]

ROWS = [
    ["1 KPI definitions",
     "26 rows. Every voice/queue and outbound KPI with each vendor's exact "
     "formula, inclusions, exclusions and time basis. Everything else "
     "references this.", 26,
     "What a metric actually means, and whether two vendors' versions of it "
     "are comparable."],
    ["2 Data model",
     "16 rows. The pipeline: events -> interaction record (participants > "
     "sessions > segments) -> {CDR, interval aggregate} -> {report, dashboard, "
     "export, API}, with retention and latency at every stage.", 16,
     "How long data lives, how fresh a number is, and why an interval report "
     "does not tie."],
    ["3 Real-time monitoring",
     "15 rows. Live dashboards, wallboards, the agent state model, supervisor "
     "intervention, threshold rules and alert delivery.", 15,
     "What a supervisor sees during a shift and what the system tells them "
     "about it."],
    ["4 Report catalog",
     "17 rows. One row per report FAMILY with dimensions, measures, filters, "
     "drill-down, export formats and scheduling. Individual report names are "
     "in the flat Report catalog sheet.", 17,
     "Which reports exist, how they are delivered, and what they are built "
     "from."],
    ["5 Custom reporting",
     "10 rows. Report builders, custom metrics, saved views, export APIs, bulk "
     "jobs, BI connectors, warehouses and API rate limits.", 10,
     "Whether a customer can answer a question the vendor did not anticipate."],
    ["6 Quality management",
     "11 rows. Recording coverage and consent, screen recording, evaluation "
     "forms, calibration, disputes, speech analytics, sentiment, QM alerting "
     "and coaching - and what each costs.", 11,
     "How call quality is measured by people and by machines."],
    ["7 Voice quality",
     "11 rows. MOS, R-factor, jitter/loss/latency, codecs, one-way audio, "
     "network path, device health, number reputation, trends, alerting and SIP "
     "traces.", 11,
     "Why a call sounded bad and how you would prove it."],
    ["8 Usage counters",
     "14 rows. The raw meters billing is rated from: minutes by type, numbers, "
     "SMS segments, fax, meetings, seats, concurrency, API requests, storage, "
     "IVR minutes and AI minutes.", 14,
     "What gets counted before anything gets charged."],
    ["9 Billing model",
     "12 rows. Tiers, licence types, minimums, rating and rounding, "
     "allowances, overages, add-ons, credits, terms, currency, proration and "
     "commit/true-up.", 12,
     "How the price is constructed."],
    ["10 Invoicing ops",
     "12 rows. Invoice anatomy, billing cycle, reconciliation, cost "
     "allocation, PO codes, payment, auto-recharge, refunds, dunning, spend "
     "alerts, billing roles and billing APIs.", 12,
     "What happens between the meter and the money."],
    ["11 Feature charges",
     "15 rows. For every chargeable feature: HOW it is charged. Storage, "
     "retention, AI, BI, WEM, numbers, toll-free, international, dialer, "
     "connectors, API, compliance, E911, porting, taxes and fees.", 15,
     "Why the invoice is bigger than the seat price."],
    ["12 Fraud & spend",
     "8 rows. Toll-fraud detection, destination blocking, spend caps, velocity "
     "limits, auto-suspend, notification and where a limit is configured. The "
     "thinnest area in the workbook, and that is the finding.", 8,
     "What stops a compromised account producing a five-figure bill."],
    ["13 Governance",
     "11 rows. Reporting permissions, data scoping, PII in reports and "
     "recordings, redaction, consent, access audit, retention, DSAR, "
     "encryption, export controls and the warehouse boundary.", 11,
     "Who can see what, and what happens when a regulator asks."],
    ["KPI dictionary",
     "28 rows. The crown deliverable: every metric side by side - plain "
     "meaning, recommended formula, unit, time basis, and each vendor's "
     "formula quoted verbatim.", 28,
     "A single-page answer to 'what is the formula and does everyone agree'."],
    ["Report catalog",
     "242 rows. Every out-of-the-box report across the three vendors: 80 "
     "Genesys performance views, 16 Dialpad standard exports and views, 16 "
     "Dialpad BI templates, 130 Five9 standard reports.", 242,
     "Whether a report you need already exists somewhere, and what it is "
     "called."],
    ["Billing & rate card",
     "27 rows. Every chargeable line with the published price, the rating "
     "mechanic, the rounding, the overage and the source with a capture date.", 27,
     "What anything actually costs, and where the number came from."],
    ["Real-time spec",
     "16 rows. Views, tiles, refresh rates, the agent state model, supervisor "
     "intervention and the alerting model, per vendor plus recommended.", 16,
     "What to build for the live supervisor screen."],
    ["--- SOURCES ---", "", "", ""],
    ["Genesys Cloud",
     "Resource Center mirrored via the open WordPress REST API at "
     "help.mypurecloud.com/wp-json/wp/v2/ - 311 glossary entries and 578 "
     "articles, saved to /root/research/perf-reporting-billing/genesys/rc/. "
     "Platform API swagger (22.9 MB, 2,179 paths, 4,922 definitions) from "
     "api.mypurecloud.com/api/v2/docs/swagger. Prices from the fair use policy "
     "(modified 2026-08-31).", 889,
     "The SPA at help.genesys.cloud renders nothing to a fetch; the WordPress "
     "REST API behind it is open and complete. Use it."],
    ["Dialpad",
     "Existing local mirror of the Help Center at /root/dialpad-kb (918 "
     "articles). Pricing from www.dialpad.com/pricing/ and rates from "
     "www.dialpad.com/rates/, both captured 2026-09-08. API rate limits from "
     "developers.dialpad.com/docs/rate-limits.", 918,
     "Per-country call rates render client-side and were NOT captured; "
     "everything else is in the mirror."],
    ["Five9",
     "documentation.five9.com is a Zoomin SPA. Its backend, "
     "documentation-be.five9.com, serves fully rendered HTML and has an open "
     "/api/search endpoint. 1,133 URLs indexed, 1,065 pages mirrored to "
     "/root/research/perf-reporting-billing/five9/docs/. Pricing from "
     "www.five9.com/pricing captured 2026-09-08. Plus the Campaign "
     "Administrator's Guide, June 2026.", 1065,
     "documentation.five9.com returns a shell; documentation-be.five9.com "
     "returns the content. That is the whole trick."],
    ["Industry tie-breaker",
     "ICMI's Guide To Contact Center Metrics, 1st Edition (73-page PDF, text "
     "extracted) for canonical formulas. RingCentral support material for AHT "
     "and occupancy. COPC's public glossary pages return \"Coming Soon\" and "
     "carry no content.", 1,
     "Where the three vendors disagree, ICMI is the tie-breaker cited in "
     "column Q."],
    ["Shading key",
     "Amber cells contain NOT DOCUMENTED or NOT PUBLISHED - the vendor is "
     "silent, and that is a finding rather than a gap in the research. Pink "
     "cells in the Confidence column mark low-confidence rows.", "", ""],
    ["Naming rule",
     "Vendor names appear only in columns N, O, P, Q, S and the write-ups. "
     "They must never reach product copy, UI text, code comments or commit "
     "messages. This is internal research.", "", ""],
]
