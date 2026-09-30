# -*- coding: utf-8 -*-
SHEET = "05 Emergency calling"
M = "5. Emergency calling"
SRC = "docs/numbers-and-identity-audit-2026-09-08.md §6; docs/desk-phone-audit-8sep2026/ours.py H; docs/company-build-list.md"
GREP = "Live router today: emergency 0, 911 0 (control EXTENSION 18); default-api source: no e911 handler (control assignNumber in 4 files)."

ROWS = [
[M, "E911 registration (office / company address)", 'EXCLUDED',
 "Company Rules > Emergency address: validates (rejects PO boxes, per-country postcodes), warns it does not route, requires a tick to confirm, then writes routed:false.",
 "Stored as JSON on the reserved 'Company Default' user_template row. Location readiness list already names 'Emergency address (E911)' and 'Main line number' as platform gaps.",
 "911 is routed like any other number; nothing registers the address with a carrier.",
 "No — 'ALWAYS false - nothing consumes this yet'.",
 "Per-site address registered with the carrier; validation in US/CA/FR/AU; apply-to-users choice (ref 5.1).",
 "EXCLUDED BY OWNER 10 Sep 2026 — emergency calling parked by owner. Previous status: STORED-ONLY, previous priority: 1. REGULATORY EXPOSURE (Kari's Law, RAY BAUM'S Act). The screen is honest — the right pattern.", "Gap",
 "Router + carrier (DIDWW/46 Labs emergency address API) + per-site model.", GREP, "Grep (today) + prior audit", 3, SRC],

[M, "Personal working locations (nomadic E911)", "STORED-ONLY",
 "Person address recorded in call rules; nothing reads it.", "users.call_forwarding blob.", "Nothing.", "No.",
 "Up to 10 saved locations, user-selectable (ref 5.2).", "—", "Gap", "After 5.1.", GREP, "Prior audit 8 Sep", 2, SRC],

[M, "Dynamic E911 (auto location)", "MISSING", "Not built.", "None.", "None.", "n/a", "Network-keyed address detection for softphones (ref 5.3).", "—", "Gap", "After 5.1/5.2.", GREP, "Prior audit 8 Sep", 3, SRC],

[M, "Emergency address per device (room / desk phones)", "MISSING",
 "No emergency address on a phone; room phones inherit nothing.", "sip_devices has no address column.", "None.", "n/a",
 "Per-device dispatchable address, ELIN-style zone identity (ref 5.4).", "Room phones cannot even be dialled today (see 1.11).", "Gap", "After 5.1.", "Desk-phone audit H 'Address per phone: missing'.", "Prior audit 8 Sep", 2, SRC],

[M, "Emergency call alerts & change-of-address notifications", "MISSING", "Not built.", "None.", "None.", "n/a",
 "Notify on-site contacts by email/SMS/call when 911 is dialled (ref 5.5).", "Kari's Law requires on-site notification.", "Gap", "Router hook + notification-api (small).", GREP, "Grep (today)", 2, SRC],

[M, "E911 testing (933 readback)", "MISSING", "Not built.", "None.", "None.", "n/a", "Dialable test that reads back the provisioned address (ref 5.6).", "—", "Gap", "Carrier feature once addresses are registered.", GREP, "Grep (today)", 3, SRC],
]
