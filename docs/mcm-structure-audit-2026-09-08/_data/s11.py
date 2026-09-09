# -*- coding: utf-8 -*-
SHEET = "11 Setup order"
D = "2026-09-08"; SRC = "company-structure-reference.xlsx '11 Setup order'"
ROWS = [
["11 Setup","Guided new-site setup","PRESENT",
 "company/new-site-steps/ — index, schema.ts, site-info, summary",
 "default-api location routes","n/a",
 "Reference Step 3: Location then Site in one wizard, with address validation and a mandatory emergency-address step",
 "Whether address validation and a mandatory E911 step are enforced in the wizard is not established.",
 "A stepped wizard with a schema and a summary is the right shape. The question is whether it can be completed WITHOUT an emergency address.",
 "-","-",f"ls company/new-site-steps ({D})","file listing","P2",SRC],
["11 Setup","Signup / company creation order","NOT DETERMINED",
 "src/pages/signup exists (phone-lines.tsx seen in git status)","not traced","n/a",
 "Reference Step 1: company object + security baseline BEFORE anybody is invited; two admins mandatory",
 "Unknown whether a second admin is required or even prompted.",
 "Reference calls a single admin a guaranteed future lockout. Cheap check, high value.",
 "-","-",f"not traced ({D})","not run","P3",SRC],
["11 Setup","Go-live verification checklist","MISSING",
 "Nothing in-product","n/a","n/a",
 "Reference ships a 6-section go-live checklist with STOP items, the hardest being a coordinated emergency-call test",
 "No in-product readiness check.",
 "The runbook now exists as a document (docs/company-structure-reference/03-company-setup-runbook.md). Turning it into an in-product checklist is a product decision, not a defect.",
 "-","-",f"n/a ({D})","reasoning","P4",SRC],
]
