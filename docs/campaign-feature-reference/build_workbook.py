#!/usr/bin/env python3
"""Build the inbound/outbound Campaign feature reference workbook.

One worksheet per Area group, columns A-S, from the per-area data files in _data/.
Each data file exposes SHEET (str) and ROWS (list of 19-item lists).
"""
import importlib.util
import pathlib
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, PatternFill, Border, Side
from openpyxl.utils import get_column_letter

HERE = pathlib.Path(__file__).parent
DATA = HERE / "_data"

COLUMNS = [
    ("A", "Area", 20),
    ("B", "Feature", 26),
    ("C", "Plain description", 46),
    ("D", "How it works", 62),
    ("E", "Structure / placement", 40),
    ("F", "Permissions", 38),
    ("G", "How performance shows up", 40),
    ("H", "How it reports", 46),
    ("I", "Reporting mechanics", 38),
    ("J", "Charges", 46),
    ("K", "Security & compliance", 44),
    ("L", "Coding / API surface", 52),
    ("M", "Connected features", 34),
    ("N", "Genesys Cloud behaviour", 46),
    ("O", "Five9 behaviour", 46),
    ("P", "Dialpad behaviour", 46),
    ("Q", "Industry-standard note", 46),
    ("R", "Sources", 56),
    ("S", "Confidence", 30),
]
NCOL = len(COLUMNS)

HDR_FILL = PatternFill("solid", fgColor="1F3864")
HDR_FONT = Font(color="FFFFFF", bold=True, size=10)
CELL_FONT = Font(size=9)
KEY_FONT = Font(size=9, bold=True)
THIN = Side(style="thin", color="BFBFBF")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
ND_FILL = PatternFill("solid", fgColor="FFF2CC")    # NOT DOCUMENTED / NOT PUBLISHED
LOW_FILL = PatternFill("solid", fgColor="FCE4EC")   # Low confidence

# Column indexes (1-based) used for conditional formatting / counting
COL_FEATURE, COL_CHARGES, COL_CONF = 2, 10, 19


def load_areas():
    areas = []
    for path in sorted(DATA.glob("area*.py")):
        spec = importlib.util.spec_from_file_location(path.stem, path)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        areas.append((mod.SHEET, mod.ROWS, path.name))
    return areas


def undocumented(val):
    """Cell is wholly undocumented (used for shading)."""
    return isinstance(val, str) and (
        val.startswith("NOT DOCUMENTED") or val.startswith("NOT PUBLISHED")
    )


def has_gap(val):
    """Cell contains an undocumented/unpublished note anywhere (used for counting)."""
    return isinstance(val, str) and ("NOT DOCUMENTED" in val or "NOT PUBLISHED" in val)


def main():
    wb = Workbook()
    wb.remove(wb.active)
    total = 0
    nd_charges = 0
    per_sheet = []

    for sheet, rows, fname in load_areas():
        ws = wb.create_sheet(sheet[:31])
        ws.freeze_panes = "C2"
        for i, (_, title, width) in enumerate(COLUMNS, start=1):
            c = ws.cell(row=1, column=i, value=title)
            c.fill, c.font = HDR_FILL, HDR_FONT
            c.alignment = Alignment(vertical="center", wrap_text=True)
            ws.column_dimensions[get_column_letter(i)].width = width
        ws.row_dimensions[1].height = 30

        for r, row in enumerate(rows, start=2):
            assert len(row) == NCOL, f"{fname}: row {r-1} has {len(row)} cells, expected {NCOL}"
            for i, val in enumerate(row, start=1):
                c = ws.cell(row=r, column=i, value=val)
                c.font = KEY_FONT if i == COL_FEATURE else CELL_FONT
                c.alignment = Alignment(vertical="top", wrap_text=True)
                c.border = BORDER
                if undocumented(val) or (i == COL_CHARGES and has_gap(val)):
                    c.fill = ND_FILL
                if i == COL_CONF and isinstance(val, str) and val.startswith("Low"):
                    c.fill = LOW_FILL
            ws.row_dimensions[r].height = 165
            total += 1
            if has_gap(row[COL_CHARGES - 1]):
                nd_charges += 1

        ws.auto_filter.ref = f"A1:{get_column_letter(NCOL)}{len(rows)+1}"
        per_sheet.append((sheet, len(rows)))

    out = HERE / "campaign-feature-reference.xlsx"
    wb.save(out)
    print(f"wrote {out}")
    print(f"sheets={len(wb.sheetnames)} rows={total} rows-with-charge-gaps={nd_charges}")
    for name, n in per_sheet:
        print(f"  {name}: {n} rows")


if __name__ == "__main__":
    main()
