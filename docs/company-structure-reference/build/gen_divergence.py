# -*- coding: utf-8 -*-
"""Pull every row whose Divergence column flags a real disagreement, into one summary."""
import importlib

MODS = ["area01","area02","area03","area04","area05","area06","area07",
        "area08","area09","area10","area11","area12"]

STRONG = ("DIVERGENT","DIVERGENCE","MAXIMUM","MAJOR","FUNDAMENTAL","CLEAR DIVERG",
          "BOTH ABSENT","BOTH SILENT","BOTH THIN","AGREED - and both")

rows = []
for m in MODS:
    mod = importlib.import_module(m)
    for r in mod.ROWS:
        p = r["P"]
        if any(k in p.upper() for k in [s.upper() for s in STRONG]):
            rows.append(r)

# level disagreements specifically
level = [r for r in rows if "DIVERGENT LEVEL" in r["P"].upper()]
model = [r for r in rows if "DIVERGENT LEVEL" not in r["P"].upper()
                        and any(k in r["P"].upper() for k in ("DIVERGENT MODEL","DIVERGENT OBJECT MODEL","MAXIMUM DIVERGENCE","MAJOR DIVERGENCE","FUNDAMENTAL DIVERGENCE","DIVERGENT SEAMS","DIVERGENT WORKFLOW"))]
absent = [r for r in rows if any(k in r["P"].upper() for k in ("BOTH ABSENT","BOTH SILENT","BOTH THIN","BOTH ARE WRONG"))]

OUT = "/root/mycountrymobile-web/docs/company-structure-reference/05-divergence-summary.md"
L = []
L.append("# Where the two reference products disagree\n")
L.append("Pulled from column P of every sheet in `company-structure-reference.xlsx`.")
L.append(f"Of 178 rows, **{len(rows)}** carry a divergence note. Of those, **{len(level)}** are")
L.append(f"outright disagreements about WHICH LEVEL a setting belongs to, **{len(model)}** are")
L.append(f"differences of object model, and **{len(absent)}** are capabilities missing from both.\n")
L.append("Vendor names appear here because this is internal research. They must never reach")
L.append("product or UI copy.\n")
L.append("---\n")

L.append("## 1. The six structural differences that matter most\n")
L.append("""
**1. One product has an arbitrary logical scope; the other has only geography.**
Genesys has *divisions* - up to 50 named boxes that any object can be filed into, and that
any role can be granted against. Dialpad's only scope unit is the *office*. A Dialpad
customer who wants to delegate "the wholesale business" must either make it an office or
grant company-wide access. Everything about delegated administration follows from this.

**2. One separates the building from the calling rules; the other fuses them.**
Genesys models a *Location* (a street address, with floors) separately from a *Site* (dial
plan, outbound routes, caller ID, timezone). Dialpad's *Office* is both. Dialpad's is far
easier to explain and adequate for one-building-per-office companies. Genesys's is the only
one of the two that handles "three floors, two carriers, one building" correctly - which is
also the shape the dispatchable-location rules assume.

**3. One exposes the carrier layer; the other hides it.**
Number plans, call classification, outbound routes and trunks are all customer-editable per
site in Genesys, with a call simulator to test them. Dialpad exposes none of it, substituting
a per-user "enable international service" permission. This is the single clearest expression
of the two products' philosophies, and it repeats in devices (base settings profiles versus
platform-managed firmware) and in emergency dialling (admin-configurable versus platform-managed).

**4. One has a permission catalogue; the other has a tier ladder.**
Genesys publishes 1,435 permissions across 74 domains and lets customers compose roles from
them. Dialpad offers five fixed roles plus three admin tiers, and states plainly that custom
roles are not supported. Every other RBAC difference - custom roles, group-granted roles,
permission conditions, unused-permission reporting - is a consequence of this one.

**5. One can lock an individual setting; the other cannot.**
Dialpad's User Settings Policies name fifteen personal settings that can be made read-only at
company, office or user level, with an explicitly stated precedence rule. Genesys has no
per-setting lock at all - it can only remove a whole permission. For a regulated customer
this difference alone can decide the product, and it is the reverse of the usual pattern
where the enterprise product is the more controlling one.

**6. One has an administrative audit trail; the other documents none.**
Genesys has an Audit Viewer with filters by date, service, entity and user, a published
action catalog, APIs beyond the 14-day UI window, and an event stream carrying every audit
event. Across 918 mirrored Dialpad articles there is no configuration audit log, no change
history and no equivalent. This is the largest single capability gap found in the study.
""")

L.append("---\n")
L.append(f"## 2. Settings the two products put at DIFFERENT LEVELS ({len(level)} found)\n")
L.append("These are the rows where the same setting exists in both products but belongs to a")
L.append("different object in each. They are the ones to decide deliberately rather than copy.\n")
def firstclause(s, n=140):
    s = s.replace("\n"," ").strip()
    return (s[:n].rsplit(" ",1)[0]+"...") if len(s)>n else s

for r in level:
    L.append(f"### {r['A']} - {r['B']}")
    L.append(f"- **Genesys:** {r['N']}")
    L.append(f"- **Dialpad:** {r['O']}")
    L.append(f"- **Divergence:** {r['P']}")
    L.append(f"- **Recommended:** {r['Q']}\n")

L.append("---\n")
L.append(f"## 2b. Settings where the two use a DIFFERENT MODEL entirely ({len(model)} found)\n")
L.append("Here the level is arguable but the shape of the object differs, so the two cannot be")
L.append("compared setting by setting. These are the design decisions, not the configuration ones.\n")
for r in model:
    L.append(f"### {r['A']} - {r['B']}")
    L.append(f"- **Genesys:** {r['N']}")
    L.append(f"- **Dialpad:** {r['O']}")
    L.append(f"- **Divergence:** {r['P']}")
    L.append(f"- **Recommended:** {r['Q']}\n")

L.append("---\n")
L.append(f"## 3. Gaps in BOTH products ({len(absent)} found)\n")
L.append("Neither reference product does these. They are opportunities, and in two cases")
L.append("(effective-value reporting, emergency-address validation) they are the things whose")
L.append("absence causes most of the other problems in this study.\n")
for r in absent:
    L.append(f"### {r['A']} - {r['B']}")
    L.append(f"- **Finding:** {r['P']}")
    L.append(f"- **Recommended:** {r['Q']}\n")

L.append("---\n")
L.append("## 4. Every other flagged divergence\n")
others = [r for r in rows if r not in level and r not in absent and r not in model]
L.append(f"{len(others)} further rows carry a divergence note. Listed by area for reference.\n")
L.append("| Area | Item | Divergence |")
L.append("|---|---|---|")
for r in others:
    L.append(f"| {r['A']} | {r['B']} | {firstclause(r['P'], 300)} |")
L.append("")
L.append("---\n")
L.append("*Full citations for every claim are in column R of the workbook.*")

open(OUT,"w").write("\n".join(L)+"\n")
print("wrote",OUT)
print("strong divergences:",len(rows),"| level:",len(level),"| both-absent:",len(absent),"| other:",len(others))
