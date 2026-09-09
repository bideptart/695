# -*- coding: utf-8 -*-
SHEET = "02 Divisions"
D = "2026-09-08"
SRC = "company-structure-reference.xlsx '02 Division'"
NOD = "No division concept exists in MCM. Our only scope unit is the location."

ROWS = [
["2 Divisions","Division object exists","MISSING",
 "Nothing. One incidental 'division' match in the entire frontend (src/pages/performance/index.tsx), unrelated",
 "No division table, model or route found","n/a",
 "Genesys: up to 50 divisions, any object filed into exactly one, any role grantable against one. Dialpad: none — office is the only scope",
 "The entire concept.",
 "This is the single biggest structural difference between the two reference products, and we are on the side that does not have it — same as Dialpad.",
 "gap","default-api + DB + admin-settings",
 f"grep -rlEi '\\bdivision\\b' src/ --include=*.tsx --include=*.ts -> 1 file, unrelated ({D})",
 "code read","P2",SRC],

["2 Divisions","Objects filed into a division","MISSING","Nothing",NOD,"n/a",
 "22 divisionable object types in Genesys (users, queues, flows, numbers, extensions, schedules, scripts...)",
 "All of it.",
 "Cheap to leave room for now (one nullable column per object), expensive to retrofit later — the reference makes this point explicitly.",
 "gap","DB schema",f"No division table found ({D})","code read","P2",SRC],

["2 Divisions","Home / default division","MISSING","Nothing",NOD,"n/a",
 "One undeletable Home division so small customers never see the feature",
 "All of it.",
 "The right shape if we build: default everything to a single Home division and hide the UI until a second one exists.",
 "gap","DB schema",f"No division table found ({D})","code read","P3",SRC],

["2 Divisions","Role granted per division (scoped admin)","PARTIAL",
 "Admin scope exists but is keyed on LOCATION and GROUP, not division — roles/admin-scope + helpers/adminScope.ts",
 "RequireInScope() in PermissionGuard; AdminScopeService",
 "n/a",
 "Grant = subject x division x role; 'all divisions incl. future' is an explicit choice",
 "Division as a scope unit. We have location-scope and group-scope instead.",
 "IMPORTANT: we are NOT empty here. PermissionGuard's header documents 'a location admin reaches the people at their locations; a group admin the members of their groups; everybody else, and the owner, the whole company.' That is a real scoped-admin model — it is just scoped by place and team rather than by an arbitrary business unit.",
 "gap","default-api adminScope",
 f"read middlewares/PermissionGuard.ts header + ls roles/admin-scope ({D})",
 "code read","P3",SRC],

["2 Divisions","Division-aware role management switch","MISSING",
 "n/a — no divisions to be aware of",NOD,"n/a",
 "Genesys org setting; without it, scoping constrains what admins SEE but not what they GRANT",
 "n/a until divisions exist.",
 "Reference lesson that DOES apply to us today: a scoping model needs a matching constraint on the GRANT path. See 08 — role self-escalation is exactly that hole in our location/group scoping.",
 "-","-",f"n/a ({D})","reasoning","P3",SRC],

["2 Divisions","What a division does NOT isolate","MISSING",
 "n/a",NOD,"n/a",
 "Neither product divisions billing, security policy or the audit log — customers assume otherwise",
 "n/a.",
 "Worth writing on the screen if we ever build divisions: the reference calls this the most expensive misunderstanding in multi-brand deployments.",
 "-","-",f"n/a ({D})","reasoning","P4",SRC],
]
