#!/usr/bin/env python3
"""Build the Numbers & identity side-by-side workbook (features 1-10)."""
import pathlib, sys
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, PatternFill, Border, Side
from openpyxl.utils import get_column_letter

HERE = pathlib.Path(__file__).parent
sys.path.insert(0, str(HERE))
import data  # noqa: E402

HDR_FILL = PatternFill("solid", fgColor="1F3864")
HDR_FONT = Font(color="FFFFFF", bold=True, size=10)
CELL = Font(size=9)
BOLD = Font(size=9, bold=True)
THIN = Side(style="thin", color="BFBFBF")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
ND_FILL = PatternFill("solid", fgColor="FFF2CC")     # NOT DOCUMENTED
BAND = PatternFill("solid", fgColor="EEF3FA")        # alternating feature band
DIFF_FILL = PatternFill("solid", fgColor="F3F7F0")   # the analysis column
TOP = Alignment(vertical="top", wrap_text=True)


def header(ws, cols):
    for i, (title, width) in enumerate(cols, start=1):
        c = ws.cell(row=1, column=i, value=title)
        c.fill, c.font, c.alignment, c.border = HDR_FILL, HDR_FONT, TOP, BORDER
        ws.column_dimensions[get_column_letter(i)].width = width
    ws.row_dimensions[1].height = 30
    ws.freeze_panes = "D2"


def sheet_side_by_side(wb):
    ws = wb.create_sheet("Side by side")
    header(ws, [("#", 4), ("Feature", 24), ("Dimension", 22),
                ("Dialpad", 62), ("Genesys", 62),
                ("What the difference means", 58), ("Sources", 40)])
    ws.freeze_panes = "D2"
    r = 2
    for n, name, cells in data.FEATURES:
        band = (n % 2 == 0)
        for dim, (dp, gs, diff, src) in zip(data.DIMENSIONS, cells):
            vals = [n, name if dim == data.DIMENSIONS[0] else "", dim, dp, gs, diff, src]
            for i, v in enumerate(vals, start=1):
                c = ws.cell(row=r, column=i, value=v)
                c.font = BOLD if i == 2 and v else CELL
                c.alignment = TOP
                c.border = BORDER
                if band:
                    c.fill = BAND
                if i == 6:
                    c.fill = DIFF_FILL
                if i in (4, 5) and isinstance(v, str) and v.startswith("NOT DOCUMENTED"):
                    c.fill = ND_FILL
            ws.row_dimensions[r].height = 92
            r += 1
    ws.auto_filter.ref = f"A1:G{r-1}"
    return r - 2


HEADLINES = [
    (1, "Company main number (Main Line)",
     "Dialpad has a first-class Main Line object per office, free at sign-up and un-deletable. Genesys has no such object at all — a company number is a DID whose owner type is IVR_CONFIG, pointing at an Architect flow.",
     "Dialpad, clearly",
     "We have neither. did_numbers has no owner type, so a number's link to a queue or menu lives inside the forward_call_actions JSON blob. Fix the owner column before building a main-line screen on top of it."),
    (2, "DID assignment (direct number per user)",
     "Genesys types and scopes the owner (ownerType enum + division on every DID); Dialpad implies the owner from the screen you used, but automates the whole lifecycle over the API. Genesys exposes no write operation on a DID at all.",
     "Split — Genesys on the model, Dialpad on automation",
     "Copy the Genesys owner model (owner_type + owner_uuid) and the Dialpad API surface. Both, not either."),
    (3, "Additional / secondary numbers on a line",
     "Dialpad caps at 30 numbers per line and publishes it. Genesys gives a person six labelled slots (Work Phone 1-4, Home, Mobile) and publishes no cap.",
     "Dialpad on headroom, Genesys on clarity of intent",
     "Pick a published cap and show it in the UI. An unpublished limit is the one users hit at the worst moment."),
    (4, "Number porting — in",
     "Genesys documents eight port paths with in-product status, edit and cancel, and forces a verified in-country emergency address before a number activates. Dialpad self-serves US local and emails everything else.",
     "Genesys",
     "The address-before-activation rule is the one to copy. Our E911 address is stored with routed:false and nothing on the switch reads it."),
    (5, "Number porting — out",
     "Dialpad gives a self-service PIN portal with a bulk mode. Genesys makes you open a support case for the PIN, and its documented proof of ownership is a screenshot of the number list.",
     "Dialpad",
     "Port-out PIN self-service is cheap to build and is the kind of thing procurement asks about. Neither vendor produces a real ownership document — we could."),
    (6, "Toll-free numbers",
     "Genesys can restrict toll-free inbound by region (US / US+Canada / US+Caribbean / all) and says openly that carriers may ignore it. Dialpad has no inbound filter; its only brake is the prepaid wallet emptying, which puts the number out of service.",
     "Genesys",
     "Copy both the control and the honesty. A screen promising a filter without stating that enforcement is up to other carriers will generate tickets."),
    (7, "International numbers",
     "Genesys blocks high-cost countries and premium-rate/abbreviated codes for every customer with no opt-out, and exposes per-site dialling policy (NumberPlan classifications, OutboundRoute) as readable config. Dialpad's equivalent is a support-ticket allowlist.",
     "Genesys, decisively",
     "This is our largest fraud-control gap: we have no spend cap, no destination blocking and no screening. Genesys's two-layer model is the template."),
    (8, "Caller ID number (outbound CID)",
     "Genesys resolves caller ID as a per-field fall-through chain across four locations on the trunk — name and number can come from different objects. Dialpad stacks three simple overrides tied to membership. Neither reports which source won.",
     "Dialpad on predictability, Genesys on expressiveness",
     "Build the simple model, but add the field neither has: record on the call which source supplied the presented identity."),
    (9, "Caller ID name (CNAM)",
     "Dialpad ships the regulated North American product with a profanity and impersonation blocklist, 15 characters, US/CA local only. Genesys ships only the SIP display name, with no published limits and no LIDB registration.",
     "Dialpad",
     "The impersonation blocklist is the single most copyable idea in the first ten features. Any tenant-typed display name needs one."),
    (10, "Branded calling (verified name/logo)",
     "Both refer out to the same three vendors (TNS, Hiya, First Orion). Only Genesys publishes its STIR/SHAKEN attestation levels — A for its own numbers, B for BYOC — and states when signing silently stops working.",
     "Genesys, on transparency only",
     "Neither builds this. Publishing our attestation posture is a sales asset that costs nothing but a page."),
]

CORRECTIONS = [
    ("mod01 row 5, column N (Genesys behaviour)",
     "\"NOT DOCUMENTED in the machine-readable sources; Genesys publishes no port-out API and the help pages reachable for this research did not cover port-out.\"",
     "Genesys documents port-out fully in 'Port numbers out of Genesys Cloud Voice': LOA-driven, account number = last eight characters of the Org ID, BTN = any of the numbers, PIN via support, proof of ownership = a screenshot of Number Management, signatory must be a Genesys Cloud Voice Admin, prorated MRC for the current cycle.",
     "The article was unreachable at the time because the slug was not known. help.genesys.cloud serves its 404 as a client-rendered shell, so a wrong slug and an unfetchable page look identical."),
    ("mod01 row 10, column N (Genesys behaviour)",
     "\"NOT DOCUMENTED in the Genesys machine-readable sources.\"",
     "Genesys's STIR/SHAKEN article names Free Caller Registry and 'First Orion, Hiya, and TNS' as the vendors to register with, and publishes its own attestation levels: A for Genesys Cloud Voice numbers, B for BYOC numbers.",
     "Same cause. The swagger genuinely has nothing; the help centre does."),
    ("mod01 row 8, column N (Genesys behaviour)",
     "Describes caller ID as a Site property only (Site.callerId / Site.callerName).",
     "Incomplete rather than wrong. The Site is one of four locations in the trunk's Prioritized Caller Selection list (This Trunk, Call Source, Site, User Extension), evaluated in order and per field, with a four-option Suppress User Name control.",
     "The swagger shows the Site fields but not the resolution order, which lives only in the help centre."),
    ("mod01 rows 1-10, column G (live view) — Genesys side",
     "Not stated; column G is Dialpad-only in the source sheet.",
     "Genesys publishes live telephony metrics at the trunk and edge layer (GET /api/v2/telephony/calls/metrics, telephony:callMetrics:view) but nothing per number, so the Genesys answer is also NOT DOCUMENTED for a number as an object.",
     "Confirms the gap is industry-wide rather than a Dialpad weakness."),
    ("mod01 rows 1-10, column H (reporting) — Genesys side",
     "Not stated.",
     "Genesys has a number-inventory export Dialpad has no equivalent of: Export All Active Numbers → Phone Number, Status, Emergency Capable, Country, Location, Effective Start Date, Effective End Date, Porting, Purchased By, Disconnected By.",
     "This is the most useful single finding in the pass and did not exist anywhere in the sheet."),
]


def sheet_headlines(wb):
    ws = wb.create_sheet("Headline differences", 0)
    header(ws, [("#", 4), ("Feature", 30), ("The sharpest difference", 86),
                ("Ahead on this", 24), ("What it means for us", 62)])
    ws.freeze_panes = "A2"
    for r, row in enumerate(HEADLINES, start=2):
        for i, v in enumerate(row, start=1):
            c = ws.cell(row=r, column=i, value=v)
            c.font, c.alignment, c.border = CELL, TOP, BORDER
            if i == 5:
                c.fill = DIFF_FILL
        ws.row_dimensions[r].height = 78


def sheet_corrections(wb):
    ws = wb.create_sheet("Corrections to mod01")
    header(ws, [("Cell", 34), ("What it says now", 60),
                ("What this research found", 78), ("Why it was missed", 44)])
    ws.freeze_panes = "A2"
    for r, row in enumerate(CORRECTIONS, start=2):
        for i, v in enumerate(row, start=1):
            c = ws.cell(row=r, column=i, value=v)
            c.font, c.alignment, c.border = CELL, TOP, BORDER
        ws.row_dimensions[r].height = 96


def main():
    wb = Workbook()
    wb.remove(wb.active)
    n = sheet_side_by_side(wb)
    sheet_headlines(wb)
    sheet_corrections(wb)
    out = HERE / "numbers-identity-side-by-side.xlsx"
    wb.save(out)
    print(f"{out}  —  {n} comparison rows, {len(HEADLINES)} headlines, {len(CORRECTIONS)} corrections")


main()
