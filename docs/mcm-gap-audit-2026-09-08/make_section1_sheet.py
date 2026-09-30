#!/usr/bin/env python3
"""Section 1 (company, people, roles & locations): what is done and what is not.

Two views of the same day's work:
  * "Section 1 features" - one row per feature in the Section 1 plan, with a plain
    Done / Needs testing / Partly done / Not done answer and what is still missing.
    This is the view that answers "where are we".
  * "Work done 14 Sep" - one row per item of the work order, i.e. what was actually
    built and shipped on the day.

State is what was VERIFIED on production on 14 Sep 2026 after the owner applied every
staged patch at 14:10 UTC - not what was intended.
"""
import csv
import pathlib
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

HERE = pathlib.Path(__file__).parent

ANSWERS = {
    "done": ("Done", "A5D6A7"),
    "test": ("Done, needs testing", "DCEDC8"),
    "part": ("Partly done", "FFF9C4"),
    "no": ("Not done", "FFCDD2"),
}

DIV = {
    "1.1": "1.1 People & roles",
    "1.2": "1.2 Sites & company hours",
    "1.3": "1.3 Numbers & ownership",
    "1.4": "1.4 Security, sign-in & audit",
    "1.5": "1.5 People lifecycle & bulk",
}

# row, feature, division, what the plan asked for, answer, where it stands, what is still missing, test id
FEATURES = [
    ("9.3", "Admin types & scope", "1.1",
     "Regional admin over several sites; supervisor as a promoted agent; admin rights inherited from the identity provider",
     "part",
     "The role guard is live and was re-verified in the running build: nobody changes their own role, the owner cannot be removed, an unresolvable caller is refused.",
     "An admin whose reach is limited to certain locations does not exist. Nor does inheriting admin rights from an identity provider.", "9.3"),
    ("9.4", "Role-based access control", "1.1",
     "A permission check on every operation, not just a few",
     "part", "Checks now sit on every numbers, locations, contacts and call-queue write, in shadow mode: they log what they would refuse and refuse nothing.",
     "Switch them from logging to refusing after a quiet week. Campaign, AI, SMS, CRM, fax, calendar, billing and video are still sign-in-only.", "9.4"),
    ("9.5", "Per-user feature permissions", "1.1",
     "Filter people by what they are allowed to do; sign in as somebody to help them",
     "no", "Untouched today. International calling is the one per-person rule the switch reads.",
     "Filtering people by permission, and signing in as somebody, are not built.", "9.5"),
    ("9.6", "Templates & role defaults", "1.1",
     "Picking a role gives the person that role's settings",
     "test", "Built and live: a template is chosen per role on Default permissions, the Add person form says which one applies and sends it, and the server now honours all of it.",
     "Add somebody on that role and check their Preferences match the template.", "9.6"),

    ("9.1", "Company / site hierarchy", "1.2",
     "Per-site billing, office maximums, moving a person between sites",
     "part", "Moving a person between locations already worked; the audit row was wrong and is corrected.",
     "Per-site billing and a maximum number of people per office are not built. Both need a product decision first.", "9.1"),
    ("9.2", "Central site management", "1.2",
     "Opening hours per location",
     "test", "Built and live: each location can keep its own opening hours, on its own clock, with breaks; the switch honours them.",
     "Call a number at a location that is closed and confirm it diverts.", "9.2"),
    ("2.4", "Business hours routing", "1.2",
     "Several opening periods in a day, e.g. a lunch break",
     "test", "Built and live: the hours editor takes up to four opening times a day and the switch has honoured them since 10 Sep.",
     "One real call at 12:30 on a day that shuts for lunch.", "2.4"),
    ("2.5", "Holiday hours routing", "1.2",
     "A holiday that opens with reduced hours; one holiday list applied to many lines",
     "test", "Both built and live: the shared list already existed, and a holiday can now open 09:00-13:00 instead of shutting all day.",
     "Two real calls on a reduced-hours holiday, inside and outside its times.", "2.5"),

    ("1.1", "Company main number", "1.3",
     "A main line that is a real thing: its own operators, hours, greeting, hold queue and fallback",
     "part", "A number can be marked as the company's main number and the switch uses it for outgoing caller ID.",
     "The main line is not yet a routing object with its own hours, greeting and fallback. That was on your hold list.", "1.1"),
    ("1.2", "A direct number per person", "1.3",
     "Swap somebody's number; reassign from the spare pool; a limit of 30 per person",
     "test", "All three built and live. Swap gives the new number first and takes the old one afterwards, so nobody is ever left without one.",
     "Swap a number on a test person and check both numbers land where they should.", "1.2"),
    ("1.3", "Extra numbers on one line", "1.3",
     "A cap per line, labels that survive re-forwarding, list by owner",
     "test", "The cap is enforced per person, labels survive, and Numbers by line lists them by what they ring.",
     "Set a label, remove forwarding, confirm the label is still there.", "1.3"),
    ("1.11", "What a number belongs to", "1.3",
     "Owner type on the number as a column, not guessed from the routing",
     "test", "Built and live: every number now carries what it belongs to. The existing 47 were filled in - 38 people, 6 spare, 2 queues, 1 menu.",
     "Point a spare number at a queue and confirm the column follows. Assigning to a room or to the main line is still not a screen action.", "1.11"),
    ("1.12", "Spare and released numbers", "1.3",
     "Reassign from the pool, a cooling-off period, forwarding for a departed person's number",
     "part", "Releasing a number now keeps it for 30 days with a Bring back button, instead of losing it at once.",
     "Handing a number back to the carrier has never worked and is untouched. It needs the wholesale API contact.", "1.12"),
    ("1.14", "Number labels", "1.3",
     "A label that survives re-forwarding",
     "test", "Live. The unauthenticated probes pass.",
     "Set a label on a test number, remove its forwarding, confirm the label stays.", "1.14"),
    ("1.6", "Toll-free numbers", "1.3",
     "Per-minute billing, credit dependency, shared-line-only rule",
     "no", "Untouched. Nobody has checked what the carrier offers.",
     "Everything. It starts with a carrier inventory check, not with code.", "1.6"),
    ("1.7", "International numbers", "1.3",
     "Buying abroad works and the price is honest",
     "done", "Working. The price on the buy screen was fixed earlier, and today every piece of the number-buying code that existed only as compiled files was put back into the source, so a rebuild can no longer lose it.",
     "Nothing. High-cost destination gating belongs to another section.", "1.7"),

    ("9.9", "Sign-in security, SSO and MFA", "1.4",
     "Named identity providers, strong second factor, session policy",
     "no", "The IP allowlist works. Single sign-on is built but switched off.",
     "One fixed six-digit code is still a working second factor from 17 addresses, shared across portals, and was used again on the morning of the 14th. Retiring it is YOUR decision.", "9.9"),
    ("9.10", "Audit log of admin changes", "1.4",
     "A readable log of configuration changes and recording access",
     "test", "Built and live, both halves: every change to people, roles, numbers, locations and desk phones is recorded, as is every recording somebody plays, and Company Rules now has a Change log screen with an export.",
     "Change a job title and confirm a line appears in the log.", "9.10"),
    ("10.10", "Data export & reporting API", "1.4",
     "A documented statistics API with paging and rate limits",
     "part", "The API documentation is no longer public: it answers 404 to everyone but a short list of addresses.",
     "There is still no customer-facing statistics API with paging, rate limits or a published specification.", "10.10"),

    ("9.7", "Bulk actions and people lifecycle", "1.5",
     "Bulk delete and bulk admin rights, a removed-people tab with a 72-hour restore",
     "test", "Already working, and the audit row was wrong: removing somebody has not wiped numbers' routing for some time, the Removed tab restores within 72 hours, and bulk role, suspend, sign-out and remove all exist.",
     "Run the removal and restore on a test company once. Bulk deleting numbers is still not built.", "9.7"),
    ("6.2", "Own handsets versus ours", "1.5",
     "A per-device flag and a buy-from-us path",
     "part", "The flag is built and live: each phone records whether the customer brought it or we supplied it.",
     "There is no path to buy a handset from us. That is procurement, not code.", "6.2"),

    ("9.8", "SCIM user lifecycle", "1.1",
     "People created, updated and switched off by the identity provider",
     "no", "Not started, by agreement: design only, after day 10.",
     "Everything.", "9.8"),
]

# item, audit row(s), division, what was built, where it lives
WORK = [
    ("0.1-0.7", "10.10, 9.7, 6.2, 1.14, 2.5, 9.3, 9.4", "Seven findings checked and corrected: they were already working",
     "The audit said these were broken or missing. Reading the running build showed otherwise, so the rows and their tests were corrected instead of rebuilding anything."),
    ("1", "9.6", "The My Phone lock leak: stale finding, nothing to fix",
     "The rebuilt page carries no company-governed control, so there was nothing to lock."),
    ("2", "2.4", "Hours editor takes several opening times a day", "Shared business-hours dialog, used by seven editors."),
    ("3", "9.10", "Company Rules > Change log screen", "Reads the settings history, the sign-in audit and the new server log."),
    ("4", "9.1", "Moving a person between locations: proved, not built", "Already saved the location."),
    ("5", "-", "Authentication on the call manager's open routes",
     "Anyone on the internet could hang up or transfer any call. Now refused: verified from outside the box."),
    ("6", "9.9", "Retire the master OTP: YOUR DECISION", "Nothing staged; it is a policy call, not a code change."),
    ("7", "6.2", "Who supplied each handset", "Column on the phone record, plus the Add and Edit forms."),
    ("8", "1.7", "Number-buying code put back into the source",
     "Far more than the audit said: the whole carrier migration, the number inventory and the included-number entitlement existed only as compiled files."),
    ("9", "9.10", "Every admin change is recorded", "A recorder on seven parts of the API."),
    ("10", "9.6", "A role starts people on a settings template", "Default permissions, the Add person form, and the server side."),
    ("11", "2.5", "A holiday can open with reduced hours", "Company > Holidays and the switch."),
    ("12", "9.2", "Opening hours per location", "Locations table and the switch."),
    ("13", "1.2, 1.12", "Release waits 30 days, swap a number, 30 per person", "The API and the Numbers screens."),
    ("14", "1.11", "Every number records what it belongs to", "Two columns kept in step by the system itself; 47 existing numbers filled in."),
    ("15", "9.4", "Permission checks on four more parts of the API", "Logging only for now, by design."),
]

FCOLS = ["Row", "Feature", "Division", "What the plan asked for", "Done?", "Where it stands", "What is still missing", "Test id", "Owner", "Progress", "Notes"]
FWIDTHS = [7, 30, 26, 52, 20, 74, 74, 8, 16, 13, 28]
WCOLS = ["Item", "Audit row", "What was built", "Where it lives"]
WWIDTHS = [10, 26, 52, 96]


def head(ws, cols, widths):
    ws.append(cols)
    for c in range(1, len(cols) + 1):
        cell = ws.cell(row=1, column=c)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="1F3864")
        cell.alignment = Alignment(vertical="center", wrap_text=True)
        ws.column_dimensions[get_column_letter(c)].width = widths[c - 1]


def wrap_row(ws, n, cols):
    for c in range(1, cols + 1):
        ws.cell(row=n, column=c).alignment = Alignment(vertical="top", wrap_text=True)


def feature_sheet(ws, items):
    head(ws, FCOLS, FWIDTHS)
    for row, feature, div, asked, answer, stands, missing, test in items:
        ws.append([row, feature, DIV[div], asked, ANSWERS[answer][0], stands, missing, test, "", "", ""])
        n = ws.max_row
        wrap_row(ws, n, len(FCOLS))
        ws.cell(row=n, column=5).fill = PatternFill("solid", fgColor=ANSWERS[answer][1])
        if answer == "no":
            ws.cell(row=n, column=5).font = Font(bold=True, color="B71C1C")
    ws.freeze_panes = "C2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(FCOLS))}{ws.max_row}"
    dv = DataValidation(type="list", formula1='"Not started,In progress,Blocked,Done"', allow_blank=True)
    ws.add_data_validation(dv)
    dv.add(f"J2:J{max(ws.max_row, 2)}")


wb = Workbook()
feature_sheet(wb.active, FEATURES)
wb.active.title = "Section 1 features"
feature_sheet(wb.create_sheet("Done"), [f for f in FEATURES if f[4] in ("done", "test")])
feature_sheet(wb.create_sheet("Not done yet"), [f for f in FEATURES if f[4] in ("part", "no")])

ws = wb.create_sheet("Work done 14 Sep")
head(ws, WCOLS, WWIDTHS)
for item in WORK:
    ws.append(list(item))
    wrap_row(ws, ws.max_row, len(WCOLS))
ws.freeze_panes = "A2"

legend = wb.create_sheet("Read me")
legend.append(["Section 1 - company, people, roles & locations. Where it stands on 14 September 2026."])
legend.append([])
legend.append(["Everything built on 14 September is running on production. The owner applied it at 14:10 that day: "
               "the call manager guard, eight changes to the API with one restart, and two changes to the switch with one restart. "
               "Each was checked afterwards from the build machine."])
legend.append([])
legend.append(["Answer", "Meaning"])
legend.append(["Done", "Working, and nothing is owed."])
legend.append(["Done, needs testing", "Working on production, but nobody has yet run its test with a real company and a real phone. "
                                      "The ten-day plan only counts a row as finished once that passes."])
legend.append(["Partly done", "The main piece works; a named piece is still missing. Read 'What is still missing'."])
legend.append(["Not done", "Not built."])
legend.append([])
legend.append(["The short version", ""])
legend.append(["Finished", "1 feature needs nothing."])
legend.append(["Working, needs a test", "10 features. This is about a day of testing, not more building."])
legend.append(["Partly done", "7 features, each with one named gap."])
legend.append(["Not done", "4 features: toll-free numbers, per-person permission filtering, SCIM, and sign-in security."])
legend.append([])
legend.append(["The three things that need a person, not a patch", ""])
legend.append(["1. Retire the master OTP", "One fixed six-digit code still works as a second factor from 17 addresses and is shared across portals. "
                                           "It was used again on the morning of 14 September. This is your decision."])
legend.append(["2. Run the test scripts", "Ten features are working but unproven. They need a test company, a phone and about a day."])
legend.append(["3. Turn the permission checks on", "They currently write down what they would have refused and refuse nothing. After a quiet week, read the log and switch them on."])
legend.column_dimensions["A"].width = 34
legend.column_dimensions["B"].width = 118
for row in legend.iter_rows():
    for c in row:
        c.alignment = Alignment(vertical="top", wrap_text=True)
legend["A1"].font = Font(bold=True, size=13)
for cell in ("A5", "B5", "A11", "A17"):
    legend[cell].font = Font(bold=True)

out = HERE / "section-1-status.xlsx"
wb.save(out)

csv_path = HERE / "section-1-status.csv"
with open(csv_path, "w", newline="", encoding="utf-8") as fh:
    w = csv.writer(fh)
    w.writerow(FCOLS)
    for row, feature, div, asked, answer, stands, missing, test in FEATURES:
        # Google Sheets turns 9.10 into 9.1 on import; a formula string survives as text.
        w.writerow(['="%s"' % row, feature, DIV[div], asked, ANSWERS[answer][0], stands, missing, '="%s"' % test, "", "", ""])

counts = {}
for f in FEATURES:
    counts[ANSWERS[f[4]][0]] = counts.get(ANSWERS[f[4]][0], 0) + 1
print("features", len(FEATURES), counts)
print("work items", len(WORK), "->", out.name, "+", csv_path.name)
