#!/usr/bin/env python3
"""Build the MCM structure/administration gap audit workbook.

Deliberately mirrors the column shape and status vocabulary of the sibling PBX
audit (docs/mcm-gap-audit-2026-09-08) so the two merge into one picture.

Each _data/sNN.py defines SHEET (str) and ROWS (list of 15-item lists):
  A Area | B Reference item | C Status | D What exists in MCM (screen/path) |
  E Backend / API | F Switch enforcement | G Reference says | H Missing vs reference |
  I Structural / error notes | J Gap or regression | K Buildable now (where) |
  L Evidence (check run, result, date) | M Verified how | N Priority | O Source row
"""
import importlib.util, pathlib, sys, collections
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, PatternFill, Border, Side
from openpyxl.utils import get_column_letter

HERE = pathlib.Path(__file__).parent
COLS = [("Area", 16), ("Reference item", 32), ("Status", 15),
        ("What exists in MCM (screen / path)", 46), ("Backend / API", 38),
        ("Switch enforcement", 34), ("Reference says", 40), ("Missing vs reference", 46),
        ("Structural / error notes", 46), ("Gap or regression", 15),
        ("Buildable now (where)", 32), ("Evidence (check run, result, date)", 58),
        ("Verified how", 20), ("Priority", 9), ("Source row", 30)]

STATUSES = {
    "WORKING": "2E7D32", "PRESENT": "1565C0", "PARTIAL": "B07514",
    "STORED-ONLY": "8E24AA", "BROKEN": "C62828", "MISSING": "757575",
    "NOT DETERMINED": "5D4037", "AHEAD": "00695C",
}
HDR_FILL = PatternFill("solid", fgColor="1F3864"); HDR_FONT = Font(color="FFFFFF", bold=True, size=10)
CELL = Font(size=9); THIN = Side(style="thin", color="BFBFBF")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
P1 = PatternFill("solid", fgColor="FDE7E7")

def load():
    d = HERE / "_data"; sys.path.insert(0, str(d)); out = []
    for p in sorted(d.glob("s*.py")):
        s = importlib.util.spec_from_file_location(p.stem, p)
        m = importlib.util.module_from_spec(s); s.loader.exec_module(m)
        out.append((m.SHEET, m.ROWS))
    return out

def main():
    wb = Workbook(); wb.remove(wb.active)
    tally = collections.Counter(); prio = collections.Counter(); total = 0
    for sheet, rows in load():
        ws = wb.create_sheet(sheet[:31])
        for i, (t, w) in enumerate(COLS, 1):
            c = ws.cell(1, i, t); c.fill, c.font = HDR_FILL, HDR_FONT
            c.alignment = Alignment(vertical="center", wrap_text=True)
            ws.column_dimensions[get_column_letter(i)].width = w
        ws.row_dimensions[1].height = 30
        for r, row in enumerate(rows, start=2):
            if len(row) != 15:
                raise SystemExit(f"{sheet} row {r-1}: {len(row)} cells, need 15")
            st = str(row[2]).strip()
            if st not in STATUSES:
                raise SystemExit(f"{sheet} row {r-1}: bad status {st!r}")
            tally[st] += 1; prio[str(row[13]).strip()] += 1; total += 1
            for i, v in enumerate(row, 1):
                c = ws.cell(r, i, str(v)); c.font = CELL; c.border = BORDER
                c.alignment = Alignment(vertical="top", wrap_text=True)
                if i == 3:
                    c.fill = PatternFill("solid", fgColor=STATUSES[st])
                    c.font = Font(size=9, bold=True, color="FFFFFF")
                elif str(row[13]).strip() == "P1":
                    c.fill = P1
            ws.row_dimensions[r].height = 118
        ws.freeze_panes = "C2"; ws.auto_filter.ref = f"A1:O{len(rows)+1}"
        ws.sheet_view.zoomScale = 80
    out = HERE / "mcm-structure-gap-audit.xlsx"; wb.save(out)
    print(f"wrote {out}\n{total} rows")
    print("status:", dict(tally.most_common()))
    print("priority:", dict(prio.most_common()))

main()
