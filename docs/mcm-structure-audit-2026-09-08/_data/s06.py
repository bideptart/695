# -*- coding: utf-8 -*-
SHEET = "06 Numbers"
D = "2026-09-08"; SRC = "company-structure-reference.xlsx '06 Numbers'"
P = "OWNED BY Cloud PBX Research sheet 01 'Numbers & identity' (15 rows). Cited, not re-derived."
ROWS = [
["6 Numbers","Number inventory + assignment","PRESENT",
 "Admin > Numbers: all-numbers, number-list, by-line, assign-did, edit-label, set-number-forwarding",
 "see peer sheet 01","see peer sheet 01",
 "One inventory that assigns as well as reports, showing emergency capability, porting status and assignment target on one row",
 "See peer sheet 01 for the scored detail.",
 P,"-","-",f"ls admin-settings/numbers -> 7 screens present ({D})","file listing","P3",SRC],
["6 Numbers","Number label vs carrier CNAM","PARTIAL",
 "admin-settings/numbers/edit-label","see peer sheet 01 (they own the number-label PATCH route, their F1)","n/a",
 "Genesys: caller NAME is a site property. Dialpad: per-number CNAM by company-level CSV",
 "Carrier CNAM request path not established (see Area 1 row).",
 "IMPORTANT NOT TO CONFLATE: edit-label is an internal label shown to agents; it is not the carrier CNAM record. The reference treats them as different fields at different levels.",
 "-","-",f"ls numbers/edit-label ({D})","file listing","P2",SRC],
["6 Numbers","Emergency capability per number","NOT DETERMINED",
 "not traced","see peer sheet 05 Emergency","see peer sheet 05",
 "Genesys exposes and ENFORCES a per-number emergency-capable flag at trunk assignment; Dialpad does not document one",
 "Unknown.",
 "Reference: the flag matters only if enforced — an unenforced flag is discovered during an emergency.",
 "-","-",f"deferred to peer sheet 05 ({D})","not run","P2",SRC],
]
