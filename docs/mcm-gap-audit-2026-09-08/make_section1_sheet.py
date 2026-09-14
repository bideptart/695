#!/usr/bin/env python3
"""Section 1 (company, people, roles & locations): what is done and what is still pending.

One row per work-order item, with the audit row it closes, where it landed, and what is
still owed. Sheets: All / Done / Still to do / Read me, plus a CSV for Google Sheets.

The state here is what was VERIFIED on production on 14 Sep 2026 after the owner applied
every staged patch at 14:10 UTC - not what was intended. "Live" means the code is in the
running build and was probed; "proof owed" means its test script has not been run on a real
company with a real phone yet, which is the bar the 10-day plan sets for Done.
"""
import csv
import pathlib
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

HERE = pathlib.Path(__file__).parent

# state -> (label, fill)
STATES = {
    "live": ("Live", "C8E6C9"),
    "proof": ("Live, proof owed", "DCEDC8"),
    "part": ("Live, part still open", "FFF9C4"),
    "none": ("Not needed", "E0E0E0"),
    "owner": ("Owner decision", "FFE0B2"),
    "later": ("After day 10", "FFCDD2"),
}

DIV = {
    "1.1": "1.1 People & roles",
    "1.2": "1.2 Sites & company hours",
    "1.3": "1.3 Numbers & ownership",
    "1.4": "1.4 Security, sign-in & audit",
    "1.5": "1.5 People lifecycle & bulk",
}

# item, audit row(s), division, what it is, state, where it lives, what is left, test id
ITEMS = [
    ("0.1", "10.10", "1.4", "API documentation is gated",
     "live", "nginx on 104 (00-apidocs-allow.conf)",
     "Public probe answers 404. Record it in the test.", "10.10"),
    ("0.2", "9.7", "1.5", "Removing a person keeps numbers' routing",
     "proof", "default-api helpers/removalRouting.js",
     "Was already in the running build; the audit row said otherwise. Run test 9.7 on a TEST company.", "9.7"),
    ("0.3", "9.7", "1.5", "Removed people, restorable for 72 hours",
     "proof", "default-api /api/user/restore + Admin > People > Removed",
     "Run test 9.7 steps 3-4.", "9.7"),
    ("0.4", "6.2", "1.5", "A person cannot add their own handset when the company says no",
     "proof", "default-api SipDeviceController.selfSetupAllowed",
     "Run test 6.2 step 4.", "6.2"),
    ("0.5", "1.14", "1.3", "Number labels survive re-forwarding",
     "proof", "default-api PATCH /api/did/:uuid",
     "Route probes pass (401 / 404). The screen and SQL steps of test 1.14 are owed.", "1.14"),
    ("0.6", "2.5", "1.2", "One holiday list, applied to many lines",
     "proof", "Company > Holidays + Holiday apply",
     "Run test 2.5.", "2.5"),
    ("0.7", "9.3, 9.4", "1.1", "Role guard and resolved-role compare",
     "proof", "default-api helpers/roleGuard.js",
     "Verified in the running build. Run tests 9.3 and 9.4.", "9.3"),

    ("1", "9.6", "1.1", "Template lock on the My Phone screen",
     "none", "-",
     "Stale finding: the rebuilt page carries no company-governed control. Row and test corrected.", "9.6"),
    ("2", "2.4", "1.2", "Several opening times a day (a lunch break)",
     "proof", "Business hours dialog (7 editors) + router",
     "Editor live, router honoured it since 10 Sep. Owed: a real call at 12:30 on a split day.", "2.4"),
    ("3", "9.10", "1.4", "Company Rules > Change log",
     "proof", "company-change-log.tsx + GET /api/audit/log",
     "Reads settings history, IP-allowlist audit and the server audit log. Run test 9.10.", "9.10"),
    ("4", "9.1", "1.2", "Move a person to another location",
     "proof", "People drawer (site_uuid)", "Already saved the site; nothing built. Run test 9.1.", "9.1"),

    ("5", "9.10 note", "1.4", "Authentication on the call manager's open routes",
     "live", "esl-manager :5555 (loopback or token, fails closed)",
     "Verified from outside the box: transfer/hang-up/transcription answer 401.", "-"),
    ("6", "9.9", "1.4", "Retire the shared master OTP code",
     "owner", "default-api .env on 104",
     "YOUR DECISION. One fixed code is a live second factor from 17 addresses; it was used again this morning.", "9.9"),
    ("7", "6.2", "1.5", "Who supplied the handset (BYOD)",
     "proof", "sip_devices.supplied_by + Add/Edit phone",
     "Run test 6.2 step 2: set 'Supplied by us', save, the list says so.", "6.2"),

    ("8", "1.7", "1.3", "DID code folded back into source",
     "live", "mcm-repos/default-api (commit a2d5252)",
     "Far more than the 5 patches the audit named: the whole DIDWW v3 migration, the number inventory and the entitlement lived only as compiled JavaScript. A rebuild can no longer lose them.", "-"),
    ("9", "9.10", "1.4", "Every admin change is recorded",
     "proof", "AuditTrail middleware on 7 routers",
     "People, roles, numbers, locations, desk phones and recording plays. Owed: test 9.10's control (a Job Title edit produces a row).", "9.10"),
    ("10", "9.6", "1.1", "A role starts people on a settings template",
     "proof", "Default permissions + Add person + add-member",
     "Owed: add somebody on that role and check their Preferences.", "9.6"),
    ("11", "2.5", "1.2", "A holiday can open with reduced hours",
     "proof", "Company > Holidays + router",
     "Owed: a real call at 11:00 and 15:00 on a 09:00-13:00 holiday.", "2.5"),
    ("12", "9.2", "1.2", "Opening hours per location",
     "proof", "Locations table Hours column + router",
     "Owed: a call to a number at a closed location diverts.", "9.2"),

    ("13", "1.2, 1.12", "1.3", "Release waits 30 days; swap a number; 30 per person",
     "part", "default-api + Numbers screens",
     "Live. STILL BROKEN underneath: releasing at the carrier (N1) never worked and is untouched - a released number is ours for 30 days, then the nightly job tries the carrier call that fails.", "1.12"),
    ("14", "1.11", "1.3", "Who a number belongs to, as a column",
     "proof", "did_numbers.owner_type / owner_uuid",
     "Backfilled 14 Sep: 47 numbers - 38 person, 6 unassigned, 2 queue, 1 menu. Owed: test 1.11.", "1.11"),
    ("15", "9.4", "1.1", "Permission per operation, shadow mode",
     "part", "Numbers, locations, contacts, call queues",
     "Logging only, nobody is refused yet. After a quiet week, drop the override so it enforces. Campaign, AI, SMS, CRM, fax, calendar, billing and video routers are still sign-in-only.", "9.4"),

    ("A", "9.8", "1.1", "SCIM user lifecycle",
     "later", "-", "Design only, after day 10.", "9.8"),
    ("B", "9.9", "1.4", "SAML with named identity providers",
     "later", "default-api (built, switched off)",
     "Turning it on with real providers is after day 10.", "9.9"),
    ("C", "1.12", "1.3", "Releasing a number at the carrier",
     "later", "DIDWW v3 release call",
     "Needs the wholesale API contact. The cooling-off sits in front of it but does not fix it.", "1.12"),
    ("D", "1.6", "1.3", "Toll-free numbers",
     "later", "-", "Inventory and billing rule never determined; needs a carrier inventory check first.", "1.6"),
    ("E", "9.1", "1.2", "Per-site billing and office maximums",
     "later", "-", "Product decision first.", "9.1"),
]

COLS = ["Item", "Audit row", "Division", "What it is", "State", "Where it lives", "What is left", "Test id", "Owner", "Progress", "Notes"]
WIDTHS = [7, 11, 26, 46, 20, 40, 78, 8, 16, 13, 30]


def rec(it):
    item, rows, div, what, state, where, left, test = it
    return [item, rows, DIV[div], what, STATES[state][0], where, left, test, "", "", ""]


def sheet(ws, items):
    ws.append(COLS)
    for c in range(1, len(COLS) + 1):
        cell = ws.cell(row=1, column=c)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="1F3864")
        cell.alignment = Alignment(vertical="center", wrap_text=True)
        ws.column_dimensions[get_column_letter(c)].width = WIDTHS[c - 1]
    for it in items:
        ws.append(rec(it))
        n = ws.max_row
        for c in range(1, len(COLS) + 1):
            ws.cell(row=n, column=c).alignment = Alignment(vertical="top", wrap_text=True)
        ws.cell(row=n, column=5).fill = PatternFill("solid", fgColor=STATES[it[4]][1])
        if it[4] == "owner":
            ws.cell(row=n, column=5).font = Font(bold=True, color="C62828")
    ws.freeze_panes = "D2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(COLS))}{ws.max_row}"
    dv = DataValidation(type="list", formula1='"Not started,In progress,Blocked,Done"', allow_blank=True)
    ws.add_data_validation(dv)
    dv.add(f"J2:J{max(ws.max_row, 2)}")


DONE = {"live", "none"}
PENDING = {"proof", "part", "owner", "later"}

wb = Workbook()
sheet(wb.active, ITEMS)
wb.active.title = "All"
sheet(wb.create_sheet("Done"), [i for i in ITEMS if i[4] in DONE])
sheet(wb.create_sheet("Still to do"), [i for i in ITEMS if i[4] in PENDING])

legend = wb.create_sheet("Read me")
legend.append(["Section 1 - company, people, roles & locations. State on 14 September 2026."])
legend.append([])
legend.append(["Every item was built and, at 14:10 UTC, applied to production by the owner: the call manager guard, "
               "eight API patches with one restart, and two router patches with one restart. Each was verified afterwards "
               "from the build host by patch marker, restart time and a live probe."])
legend.append([])
legend.append(["State", "Meaning"])
legend.append(["Live", "In the running build and probed. Nothing owed."])
legend.append(["Live, proof owed", "In the running build, but its test script has not been run on a real company with a real phone. "
                                   "The 10-day plan counts a row as done only when that passes."])
legend.append(["Live, part still open", "Working, with a named piece still missing underneath. Read 'What is left'."])
legend.append(["Not needed", "The audit finding was stale; the row and its test were corrected instead."])
legend.append(["Owner decision", "Waiting on you, not on work."])
legend.append(["After day 10", "Deliberately out of the ten days."])
legend.append([])
legend.append(["The three things that need a person", ""])
legend.append(["1. Retire the master OTP", "One fixed six-digit code is a live second factor from 17 addresses, shared across portals. "
                                           "It was used again on the morning of 14 Sep. Removing it is a policy decision, not a code change."])
legend.append(["2. Run the test scripts", "Most rows are 'proof owed'. They need a test company, a phone and about a day."])
legend.append(["3. Enforce the permission guards", "They log what they would refuse and refuse nothing. After a quiet week, "
                                                   "check the log and switch them on: grep -h \"would have refused\" /root/.pm2/logs/default-api-out-*.log"])
legend.column_dimensions["A"].width = 34
legend.column_dimensions["B"].width = 120
for row in legend.iter_rows():
    for c in row:
        c.alignment = Alignment(vertical="top", wrap_text=True)
legend["A1"].font = Font(bold=True, size=13)
legend["A5"].font = Font(bold=True)
legend["B5"].font = Font(bold=True)
legend["A13"].font = Font(bold=True)

out = HERE / "section-1-status.xlsx"
wb.save(out)

csv_path = HERE / "section-1-status.csv"
with open(csv_path, "w", newline="", encoding="utf-8") as fh:
    w = csv.writer(fh)
    w.writerow(COLS)
    for it in ITEMS:
        row = rec(it)
        # Google Sheets turns 9.10 into 9.1 on import; a formula string survives as text.
        row[1] = '="%s"' % row[1]
        row[7] = '="%s"' % row[7]
        w.writerow(row)

counts = {}
for it in ITEMS:
    counts[STATES[it[4]][0]] = counts.get(STATES[it[4]][0], 0) + 1
print("items", len(ITEMS), counts, "->", out.name, "+", csv_path.name)
