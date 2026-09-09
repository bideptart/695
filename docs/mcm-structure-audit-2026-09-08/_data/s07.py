# -*- coding: utf-8 -*-
SHEET = "07 Devices"
D = "2026-09-08"; SRC = "company-structure-reference.xlsx '07 Devices'"
P = "OWNED BY Cloud PBX Research sheet 06 'Devices' (10 rows: provisioning, line keys, hot-desking, room phones, softphone, mobile, ATA, device admin). Cited, not re-derived."
ROWS = [
["7 Devices","Desk phone management","PRESENT",
 "Admin > People > desk-phones (add-phone-form, edit-phone-form, bulk-add, credentials-dialog, desk-phones-api); Company > Desk phones for company-wide rules",
 "sipDeviceRoute.ts — 7 permission-guard applications, the most guarded router in the API",
 "see peer sheet 06",
 "Device homed to a site; base settings profile with per-device override; provisioning; line keys",
 "See peer sheet 06 for scored detail.",
 P+" Worth noting from my side: sipDeviceRoute carries 7 of the 19 permission guards in the whole API — devices are the best-guarded surface we have.",
 "-","-",f"ls people/desk-phones; source guard count sipDeviceRoute=7 ({D})","code read","P3",SRC],
["7 Devices","Bulk device add","PRESENT",
 "people/desk-phones/bulk-add.tsx","see peer sheet 06","see peer sheet 06",
 "Genesys supports bulk phone import; Dialpad does not document one",
 "See peer sheet 06.",
 P,"-","-",f"bulk-add.tsx present ({D})","file listing","P4",SRC],
["7 Devices","Device-level emergency address","NOT DETERMINED",
 "not traced","see peer sheet 05 Emergency","see peer sheet 05",
 "Genesys: HELD for phone-reported location (hardware only). Dialpad: Dynamic E911 (apps only). NEITHER covers every endpoint",
 "Unknown.",
 "Reference: the compliance question is not 'did we set an address' but 'is it right today' — which needs a staleness report neither product has.",
 "-","-",f"deferred to peer sheet 05 ({D})","not run","P2",SRC],
]
