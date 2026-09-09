# -*- coding: utf-8 -*-
"""Build the company-structure reference workbook: one sheet per Area, columns A-S."""
import importlib, os
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, PatternFill, Border, Side
from openpyxl.utils import get_column_letter

COLS = [
 ("A","Area",18),("B","Item",30),("C","Plain description",46),
 ("D","Lowest level it can be set",40),("E","Inheritance & override",52),
 ("F","Admin vs self-service",34),("G","Who does it",42),("H","How it works",56),
 ("I","Setup order",34),("J","Reporting & audit",44),("K","Security & compliance",56),
 ("L","Coding / API surface",52),("M","Connected features",38),
 ("N","Genesys behaviour",56),("O","Dialpad behaviour",56),("P","Divergence",50),
 ("Q","Recommended placement (our platform)",50),("R","Sources",60),("S","Confidence",34),
]

SHEETS = [
 ("01 Company",        "area01"), ("02 Division",   "area02"),
 ("03 Site",           "area03"), ("04 Group",      "area04"),
 ("05 People",         "area05"), ("06 Numbers",    "area06"),
 ("07 Devices",        "area07"), ("08 Roles",      "area08"),
 ("09 Personal",       "area09"), ("10 Inheritance","area10"),
 ("11 Setup order",    "area11"), ("12 Governance", "area12"),
]

HDR_FILL  = PatternFill("solid", fgColor="1F3B4D")
HDR_FONT  = Font(color="FFFFFF", bold=True, size=10)
BODY_FONT = Font(size=9)
ALT_FILL  = PatternFill("solid", fgColor="F4F6F8")
ND_FILL   = PatternFill("solid", fgColor="FFF3CD")   # highlights NOT DOCUMENTED cells
THIN      = Side(style="thin", color="D0D7DE")
BORDER    = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)

wb = Workbook()
wb.remove(wb.active)

total = 0
for title, mod in SHEETS:
    m = importlib.import_module(mod)
    ws = wb.create_sheet(title)
    for i,(key,label,width) in enumerate(COLS, start=1):
        c = ws.cell(row=1, column=i, value=f"{key}. {label}")
        c.fill, c.font = HDR_FILL, HDR_FONT
        c.alignment = Alignment(vertical="center", wrap_text=True)
        c.border = BORDER
        ws.column_dimensions[get_column_letter(i)].width = width
    ws.row_dimensions[1].height = 30

    for r, row in enumerate(m.ROWS, start=2):
        for i,(key,_,_) in enumerate(COLS, start=1):
            val = str(row[key])
            c = ws.cell(row=r, column=i, value=val)
            c.font = BODY_FONT
            c.alignment = Alignment(vertical="top", wrap_text=True)
            c.border = BORDER
            if "NOT DOCUMENTED" in val:
                c.fill = ND_FILL
            elif r % 2 == 0:
                c.fill = ALT_FILL
        ws.row_dimensions[r].height = 150
        total += 1

    ws.freeze_panes = "C2"
    ws.auto_filter.ref = f"A1:S{len(m.ROWS)+1}"
    ws.sheet_view.zoomScale = 80

out = "/root/mycountrymobile-web/docs/company-structure-reference/company-structure-reference.xlsx"
wb.save(out)
print(f"wrote {out}: {len(SHEETS)} sheets, {total} rows")
