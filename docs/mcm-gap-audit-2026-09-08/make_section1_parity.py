#!/usr/bin/env python3
"""Section 1 parity: what we have, what the industry does, are we matching, what to build.

One row per Section 1 feature. Column E is the analysis - the common pattern across the two
reference products and where they diverge - not a feature list. Every factual claim about the
reference products comes from research already in this repo and is cited in column I:

  CSR   docs/company-structure-reference/  (178 rows, 142 citations, Genesys + Dialpad)
  PBX   docs/pbx-feature-reference/        (cloud PBX features, same two vendors)
  NUM   docs/numbers-reference/
  AUD   docs/mcm-gap-audit-2026-09-08/_data/audNN.py, the `ref_says` column of each row

Where no research covers a cell it says NOT RESEARCHED. That is a finding, not a blank.

Vendor names appear in this file because it is internal research. They must never reach
product copy or UI text.
"""
import csv
import pathlib
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

HERE = pathlib.Path(__file__).parent

VERDICTS = {
    "ahead": ("Ahead of the market", "B3E5FC"),
    "match": ("Matches", "A5D6A7"),
    "own": ("Matches, our own way", "DCEDC8"),
    "part": ("Partly", "FFF9C4"),
    "no": ("No", "FFCDD2"),
}

DIV = {
    "1.1": "1.1 People & roles",
    "1.2": "1.2 Sites & company hours",
    "1.3": "1.3 Numbers & ownership",
    "1.4": "1.4 Security, sign-in & audit",
    "1.5": "1.5 People lifecycle & bulk",
}

# row, feature, division, what we have, industry-standard logic, verdict, what is missing, what to build, source, confidence
ROWS = [
    ("9.3", "Admin types & scope", "1.1",
     "Four roles plus custom ones, and the guard compares the resolved system role rather than a typed-in name. CORRECTED 15 Sep: an admin CAN be limited to a set of locations - the rule, the service, the route and the Admin scope screen are all live on production and the screen is active, not badged coming-soon. The earlier audit note was stale and this sheet repeated it.",
     "Two different answers, and the gap between them is the biggest structural difference in the whole study. The enterprise product has DIVISIONS: up to 50 named boxes any object can be filed into, and any role can be granted against one. The mainstream product has only the OFFICE, and says plainly that a regional admin is just an admin over several offices. Common pattern: delegated administration is scoped to something, and you must choose whether that something is a place or an arbitrary label.",
     "part",
     "Only the division idea - an arbitrary label that is not a place. Location-scoped admin is there. Admin rights inherited from an identity provider are not, and wait on single sign-on.",
     "Nothing on the location side; prove it with a real scoped admin. A division layer only if a customer asks for a scope that is not geographic.",
     "CSR 05 §1.1, §2b/2; live read of 104 15 Sep: helpers/adminScope.js SCOPE_LEVELS=[company,location,group], PermissionGuard calls AdminScopeService.decide, /api/person/scope mounted (401 unauth), screen status=active", "High"),

    ("9.4", "Role-based access control", "1.1",
     "Permission checks now run on people, media, devices, person-state, numbers, locations, contacts and call queues. The last four are in logging mode. About thirteen routers still only check that you are signed in.",
     "Again two philosophies. The enterprise product publishes a catalogue of 1,435 permissions across 74 domains and lets customers compose roles from them. The mainstream product offers five fixed roles plus three admin tiers and states that custom roles are not supported. Common pattern: every operation is gated by SOMETHING named, and the named thing is checked on the server, not the screen.",
     "part",
     "Thirteen routers are ungated. The new checks refuse nobody yet. Our permission keys are a tree copied to the browser rather than a published catalogue.",
     "Finish the sweep in logging mode, switch to refusing once the log is quiet, then publish the key list so roles can be composed against it instead of hand-edited.",
     "CSR 05 §1.4, §2b/8; live grep of the running build 14 Sep", "High"),

    ("9.5", "Per-user feature permissions", "1.1",
     "Per-person toggles exist on the People drawer. Only one of them - international calling - is actually read by the switch. There is no way to filter people by a permission, and no way to sign in as somebody.",
     "The mainstream product carries a short list of per-user privileges and, on its upper plans, an explicit proxy-login privilege that must be granted separately and is logged. The enterprise product does it through the permission catalogue. Common pattern: support needs to see what the user sees, and every vendor that offers it gates it behind its own grant and records every use.",
     "part",
     "Most per-person toggles are stored and never read. No permission filter. No proxy login.",
     "Make the stored toggles real or take them off the screen. Then proxy login as its own permission, time-boxed, with every session recorded - the recorder built on 14 Sep already has the field for it.",
     "CSR 02 role matrix (proxy login row); CSR 04 'proxy access | User privilege | Locked; separately granted and logged'", "High"),

    ("9.6", "Templates, role defaults and locks", "1.1",
     "A settings template can be attached to a role, and a new person on that role starts with it. Eight company rules can be locked so the person cannot change them.",
     "The mainstream product is the leader here and the enterprise one has nothing equivalent: fifteen named personal settings can be made read-only at company, office OR user level, with a stated precedence rule. The enterprise product can only remove a whole permission, not lock one field. Common pattern for regulated customers: the policy names what is LOCKED, not what is allowed.",
     "part",
     "Locks exist at company level only. The reference locks at three levels. We govern eight settings; the reference governs fifteen.",
     "Add office-level and per-person locks with the innermost winning, and widen the governed list. The hard part - a lock the server enforces - already works.",
     "CSR 05 §1.5, §2b/10 (Dialpad 'User Settings Policies'); AUD 9.6", "High"),

    ("9.1", "Company and site hierarchy", "1.2",
     "Company, then locations. A location carries an address, timezone, caller-ID rule and emergency address. People can be moved between locations. No billing or size limit per location.",
     "The enterprise product splits the BUILDING (address, floors) from the TELEPHONY ZONE (dial plan, routes, caller ID, timezone). The mainstream product fuses both into one Office. The fused model is much easier to explain and is adequate until a customer has three floors and two carriers in one building. Common pattern: one object per site is the default, and the split is the upgrade path.",
     "own",
     "Per-site billing and a maximum number of people per office. Both are on the upper plans of the reference.",
     "Nothing structural. Per-site billing and office maximums are product decisions before they are code.",
     "CSR 05 §1.2, §2b/3 (Genesys 'About sites'; Dialpad office model); AUD 9.1", "High"),

    ("9.2", "Central site management", "1.2",
     "One table with every location: opening hours, timezone, open-or-closed right now, readiness, people and number counts, search, filters, export, and bulk timezone. Each location can keep its own hours and the switch honours them.",
     "The enterprise product treats hours as REUSABLE OBJECTS - one schedule referenced by many flows, so a bank holiday is one edit. The mainstream product sets hours per shared line, each with its own timezone, duplicated everywhere. The reusable model is plainly better at scale and the duplicated one is what most customers actually meet.",
     "own",
     "Our hours live on the location and on each line; there is no reusable schedule object, so a holiday is still edited in several places. The Holiday apply screen is the workaround.",
     "A named schedule that lines point at, rather than copy. Worth doing before the number of lines grows, not after.",
     "CSR 05 §2b/3 'Site business hours' (Genesys 'Operating schedules'; Dialpad per-line hours)", "High"),

    ("2.4", "Business hours routing", "1.2",
     "Weekly hours per company, number, menu, queue and person, each on its own timezone, overnight allowed, and since 14 Sep up to four opening periods a day.",
     "Several opening periods in one day - a lunch break - is standard in both reference products. So is a per-line timezone and an explicit closed-hours destination.",
     "match", "Nothing found.",
     "Nothing. One real call at 12:30 on a split day to prove it.",
     "AUD 2.4 ref_says; CSR 05 §2b/3", "High"),

    ("2.5", "Holiday routing", "1.2",
     "A reusable company holiday list, applied to many lines in one action, repeat-yearly dates, and since 14 Sep a holiday can open with reduced hours instead of shutting all day.",
     "Both reference products carry a holiday list, both allow a holiday that opens for part of the day, and both treat the holiday as beating the weekly timetable. Reusable-list-applied-to-many-lines is the enterprise product's schedule-group idea.",
     "match", "Nothing found.",
     "Nothing. Two calls on a reduced-hours holiday to prove it.",
     "AUD 2.5 ref_says; CSR 05 §2b/3", "Medium"),

    ("1.1", "Company main number", "1.3",
     "A number can be marked as the company's main number, and the switch uses it for outgoing caller ID. It has no hours, greeting, operators or fallback of its own.",
     "This is a genuine model split. The mainstream product has a first-class MAIN LINE per office: its own numbers, operators, phones, call handling, business hours and holidays. The enterprise product has no such object - a main number is simply a DID pointed at a call flow, assembled from generic parts. The first-class object is far easier for a small business to reason about, and our own earlier research recommends it.",
     "part",
     "Everything except the caller-ID half. There is no main-line object to hang hours, a greeting, operators or a fallback on.",
     "A main line as a real line, like a department or a queue, so the existing hours and greeting machinery can be reused rather than rebuilt. It was parked on your hold list.",
     "CSR 05 §2b/1 (Dialpad 'Main Line'; Genesys DID-to-flow); AUD 1.1", "High"),

    ("1.2", "A direct number per person", "1.3",
     "Assign, swap and unassign from the admin screens. Since 14 Sep a person can hold at most 30 numbers and a swap gives the new number before taking the old one.",
     "The reference states the ceiling exactly: \"Shared lines and users can have up to 30 numbers (local or toll-free) each.\" Assignment, swap and unassign are all admin actions with a billing confirmation step, and an unassigned number falls back to a reserved pool.",
     "own",
     "The cap is enforced per PERSON only. The reference applies the same 30 to each shared line - a department or queue - and we do not check that. Our swap has no billing confirmation step.",
     "Apply the 30 to shared lines too, and show what a swap will cost before it happens.",
     "PBX mod01 (Dialpad 'Add Local or Toll-Free Numbers'); NUM reference", "High"),

    ("1.3", "Extra numbers on one line", "1.3",
     "Any number of numbers can point at one target. Labels survive re-forwarding. Numbers by line groups them by what they ring.",
     "Up to 30 per shared line, added one at a time through the purchase flow, each carrying its own label so the answering agent knows which line was dialled.",
     "part",
     "The per-line ceiling is not enforced. Labels and grouping match.",
     "The same cap check on a line as on a person - a few lines of the work already done for people.",
     "PBX mod01; AUD 1.3 ref_says", "High"),

    ("1.11", "What a number belongs to", "1.3",
     "Since 14 Sep every number carries what it belongs to as a column - person, group, queue, menu, AI, outside number, voicemail or nothing - kept in step by the system on every write. The 47 existing numbers were filled in.",
     "The mainstream product attaches numbers directly to first-class line objects, each owning its routing, and offers five assignment targets: reserved, users, rooms, office main lines, departments, contact centres. The enterprise product routes everything through a call flow instead. Common pattern: assigning numbers to people, groups, menus and shared devices is universal.",
     "part",
     "The column now knows about rooms and main lines, but the Assign screen still offers only people. Toll-free-cannot-be-personal is a reference policy we have not adopted, which is fine.",
     "Put room and main line into the Assign screen. The data layer is already there.",
     "PBX mod01 'Five assignment targets'; CSR 05 §2b/6", "High"),

    ("1.12", "Spare and released numbers", "1.3",
     "Unused and Released tabs. Releasing a number takes it out of service at once and keeps it with a Bring back button. UPDATED 15 Sep by the numbers lane: the window is now 7 DAYS, matching the market (it was 30 when built on 14 Sep), and the per-owner cap was widened past people to groups, queues, menus and rooms.",
     "The reference has an explicit RESERVED NUMBERS state with its own tab, its own fee, an optional per-office restriction, and - the number that matters - a SEVEN-day cooling pool before a released number goes back to the public. New users draw from the reserved pool first, before buying. The enterprise product has no reserved state and no cooling period at all.",
     "part",
     "The carrier hand-back still fails, which is the one costing money. New people do not draw from the pool before buying. No per-office restriction on the pool. Two loose ends in the 15 Sep change: the nightly purge still uses its own 30-day window instead of the new shared module, and none of it is in the source tree yet.",
     "Carrier hand-back first. Then wire the purge to the shared module and get that module into source, so a rebuild cannot lose it.",
     "PBX mod01 (Dialpad 'Reserved Numbers', 7-day cooling pool); NUM reference", "High"),

    ("1.14", "Number labels", "1.3",
     "A label on the number itself, durable, shown wherever numbers are listed, and it survives removing the forwarding.",
     "Each number carries its own label so the answering agent can tell which line was dialled. Nothing more is documented.",
     "match", "Nothing found.", "Nothing. One screen test to prove it.",
     "PBX mod01 'each with its own label'; AUD 1.14 ref_says", "High"),

    ("1.6", "Toll-free numbers", "1.3",
     "Nothing verified. The buy flow has a group-type list but no toll-free inventory has ever been checked.",
     "Three rules, all well documented. Toll-free is SHARED-LINE ONLY - it cannot sit on an individual person. It is billed per whole MINUTE, not per second, on every plan including the ones with unlimited domestic calling. And it draws down a prepaid credit wallet: an empty wallet takes the number out of service. Per-minute billing on unlimited plans is industry-wide; the hard credit dependency is that vendor's own stricter choice.",
     "no",
     "All of it. We do not know what the carrier offers, we do not bill toll-free by the minute, and we have no credit wallet.",
     "Ask the carrier what toll-free inventory the account has and how it is billed. No code until that is answered.",
     "PBX mod01 (Dialpad 'Toll-Free Numbers', billing and credit rules)", "High"),

    ("1.7", "International numbers", "1.3",
     "Buying abroad works. The price is shown on the buy screen and an unknown price is said out loud rather than shown as zero. All the number-buying code is now in the source, not only in the compiled build.",
     "Requested per country against a published requirements table - address proof, in-country registration, regulatory forms - with availability country by country, and separate requirement articles for geographic versus toll-free. High-cost destination control is a dial-plan rule, not a number rule.",
     "own",
     "We do not publish a per-country requirements table; the identity and address flow covers it case by case.",
     "Nothing urgent. High-cost gating belongs to the dial plan, in another section.",
     "PBX mod01 (per-country requirements); AUD 1.7 ref_says", "Medium"),

    ("9.9", "Sign-in security, SSO and MFA", "1.4",
     "IP allowlist live. Captcha on. Trusted devices for 30 days. Two-factor is opt-in per company. Single sign-on is built and switched off. One fixed six-digit code still works as a second factor from seventeen addresses.",
     "Named identity providers with real single sign-on, a second factor that cannot be phished, and a session policy the SERVER enforces. Proxy access is separately granted and logged.",
     "no",
     "A shared, never-rotated code is a standing bypass. The idle timeout is enforced in the browser only, so a stolen token outlives it. Single sign-on is off.",
     "Retire the shared code - your decision. Then make the session expiry server-side. Then turn on single sign-on with a named provider.",
     "AUD 9.9 ref_says; CSR 04 (session and proxy rows)", "Medium"),

    ("9.10", "Audit log of admin changes", "1.4",
     "Since 14 Sep every change to people, roles, numbers, locations and desk phones is recorded with who, when, what changed and from where, plus every recording somebody plays. A Change log screen reads it, with filters and a CSV export.",
     "This is the largest single capability gap the earlier study found - in the other direction. The enterprise product has an Audit Viewer with filters by date, service, entity and user, a published action catalogue, APIs beyond its 14-day screen window, and an event stream. Across 918 articles of the mainstream product there is NO configuration audit log at all.",
     "ahead",
     "Against the enterprise product: no published action catalogue, no event stream, and retention is whatever the table holds. Against the mainstream product we are simply ahead.",
     "Publish the list of recorded actions, and decide a retention period. Neither is urgent.",
     "CSR 05 §1.6, CSR 01 (Genesys Audit Viewer; Dialpad not documented)", "High"),

    ("10.10", "Data export and reporting API", "1.4",
     "Contacts and leads export to CSV. Zapier triggers and webhooks exist. The API documentation is no longer public - it answers 404 to everyone but a short list of addresses.",
     "A statistics API with a report type, cursor paging, per-key rate limits, and a published specification customers can build against. Both reference products publish an OpenAPI specification.",
     "no",
     "There is no customer-facing statistics API at all. Gating the documentation closed an exposure; it did not add the feature.",
     "Size it before building. This is the largest single piece left in Section 1.",
     "AUD 10.10 ref_says; both vendors' public specs", "Medium"),

    ("9.7", "Bulk actions and people lifecycle", "1.5",
     "Add people in bulk, bulk role change, suspend, sign out everywhere and remove. Removed people restore for 72 hours. Removing somebody leaves other people's routing alone.",
     "Bulk delete and bulk admin rights, a removed-users tab with a restore window, and a reserved-numbers tab. New people are added in bulk by SCIM or a directory rather than by hand.",
     "own",
     "Numbers cannot be deleted in bulk. People can.",
     "Bulk delete of numbers - the smallest item left in this section.",
     "AUD 9.7 ref_says; CSR 05 (SCIM/directory adds)", "High"),

    ("6.2", "Own handsets versus ours", "1.5",
     "Every phone records whether the customer brought it or we supplied it. A person can add their own phone only if the company allows it, and the server enforces that.",
     "Maximum divergence on philosophy. The enterprise product hands the customer a full device-configuration system with explicit inheritance - a base profile, per-device override, a visible chain-link showing which is which. The mainstream product manages devices itself and exposes almost nothing. Neither documents a buy-from-us path inside the product.",
     "own",
     "No per-model base profile with per-device override. No buy-from-us path - and neither reference product has one either.",
     "Nothing to match. Selling handsets is a procurement decision, not a parity gap.",
     "CSR 05 §2b/7 (Genesys base settings; Dialpad platform-managed)", "High"),

    ("9.8", "SCIM user lifecycle", "1.1",
     "Not built.",
     "Both reference products support it: people created, updated and switched off by the identity provider, with the licence type carried in the SCIM payload. It is how large customers add people at all.",
     "no", "All of it.",
     "Agreed as after day 10. It matters at the point a customer with an identity provider signs.",
     "CSR 05 §2b/5 (Dialpad SCIM FAQs); AUD 9.8 ref_says", "High"),
]

COLS = ["Row", "Feature", "Division", "What we have", "Industry-standard logic", "Match?",
        "What is missing", "What to build", "Source", "Confidence"]
WIDTHS = [7, 30, 26, 60, 86, 22, 60, 60, 46, 12]


def sheet(ws, items):
    ws.append(COLS)
    for c in range(1, len(COLS) + 1):
        cell = ws.cell(row=1, column=c)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="1F3864")
        cell.alignment = Alignment(vertical="center", wrap_text=True)
        ws.column_dimensions[get_column_letter(c)].width = WIDTHS[c - 1]
    for row, feature, div, have, std, verdict, missing, build, src, conf in items:
        ws.append([row, feature, DIV[div], have, std, VERDICTS[verdict][0], missing, build, src, conf])
        n = ws.max_row
        for c in range(1, len(COLS) + 1):
            ws.cell(row=n, column=c).alignment = Alignment(vertical="top", wrap_text=True)
        ws.cell(row=n, column=6).fill = PatternFill("solid", fgColor=VERDICTS[verdict][1])
        if verdict == "no":
            ws.cell(row=n, column=6).font = Font(bold=True, color="B71C1C")
        if conf != "High":
            ws.cell(row=n, column=10).font = Font(color="9A5B0B")
    ws.freeze_panes = "C2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(COLS))}{ws.max_row}"


wb = Workbook()
sheet(wb.active, ROWS)
wb.active.title = "Parity"
sheet(wb.create_sheet("Not matching"), [r for r in ROWS if r[5] in ("no", "part")])

legend = wb.create_sheet("Read me")
legend.append(["Section 1 parity - 15 September 2026"])
legend.append([])
legend.append(["One row per Section 1 feature: what we have, what the market does, whether we match, and what to build. "
               "Every claim about the reference products comes from research already in this repository and is cited in the Source column. "
               "Where nothing covers a cell it says so rather than guessing."])
legend.append([])
legend.append(["Answer", "Meaning"])
legend.append(["Ahead of the market", "We do more than the mainstream reference product does."])
legend.append(["Matches", "Equivalent to what the market does. Nothing to build."])
legend.append(["Matches, our own way", "The customer gets the same outcome by a different route. A deliberate difference, not a gap."])
legend.append(["Partly", "The main piece is there, a named piece is not."])
legend.append(["No", "Not built."])
legend.append([])
legend.append(["The five findings worth acting on", ""])
legend.append(["1. Our number hold is 30 days; the market's is 7",
               "Yesterday's cooling-off period was set to 30 days to reuse an existing nightly job. The reference uses seven. "
               "Shorter is better for the customer and for our carrier bill. Worth changing before anyone relies on it."])
legend.append(["2. Nobody can be an admin of just one office",
               "This is the biggest structural gap. One reference product scopes admin to arbitrary labels, the other to offices. "
               "We have neither, so every admin sees everything."])
legend.append(["3. The main line is not a real line",
               "The mainstream product treats it as a first-class object with its own hours, greeting and operators. "
               "Ours is a caller-ID setting. Our own earlier research recommended the first-class version."])
legend.append(["4. We are ahead on the audit log",
               "The mainstream reference documents no configuration audit log at all, across 918 articles. Ours now records "
               "every admin change and every recording played. That is a sales point, not a gap."])
legend.append(["5. Hours are copied, not shared",
               "Each line keeps its own copy of the opening hours. The enterprise product uses one named schedule that many "
               "lines point at, so a bank holiday is one edit instead of twenty."])
legend.append([])
legend.append(["Source keys", ""])
legend.append(["CSR", "docs/company-structure-reference/ - 178 rows, 142 citations, both reference products"])
legend.append(["PBX", "docs/pbx-feature-reference/ - cloud PBX features, same two products"])
legend.append(["NUM", "docs/numbers-reference/"])
legend.append(["AUD", "docs/mcm-gap-audit-2026-09-08/_data/audNN.py - the 'what the reference says' field of each audit row"])
legend.append([])
legend.append(["Note", "Vendor names appear in the source files and in this workbook because it is internal research. "
                       "They must never appear in product copy or on a screen."])
legend.column_dimensions["A"].width = 38
legend.column_dimensions["B"].width = 118
for row in legend.iter_rows():
    for c in row:
        c.alignment = Alignment(vertical="top", wrap_text=True)
legend["A1"].font = Font(bold=True, size=13)
for cell in ("A5", "B5", "A12", "A19"):
    legend[cell].font = Font(bold=True)

out = HERE / "section-1-parity.xlsx"
wb.save(out)

csv_path = HERE / "section-1-parity.csv"
with open(csv_path, "w", newline="", encoding="utf-8") as fh:
    w = csv.writer(fh)
    w.writerow(COLS)
    for row, feature, div, have, std, verdict, missing, build, src, conf in ROWS:
        w.writerow(['="%s"' % row, feature, DIV[div], have, std, VERDICTS[verdict][0], missing, build, src, conf])

counts = {}
for r in ROWS:
    counts[VERDICTS[r[5]][0]] = counts.get(VERDICTS[r[5]][0], 0) + 1
print("features", len(ROWS), counts, "->", out.name, "+", csv_path.name)
