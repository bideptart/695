#!/usr/bin/env python3
"""Build a feature-reference workbook from per-module data files.

Each _data/modNN.py defines SHEET (str) and ROWS (list of 18-item lists, columns A-R).
Cells reused verbatim across rows live in _data/_shared.py so they are defined once.

    python3 build_workbook.py --data-dir _data --out reference.xlsx

Emits one sheet per module plus a consolidated index, and asserts every row has
exactly 18 cells so a miscount surfaces on the module you are working on rather
than eleven modules later.
"""
import argparse, importlib.util, pathlib, sys
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, PatternFill, Border, Side
from openpyxl.utils import get_column_letter

HERE = pathlib.Path(__file__).parent

COLUMNS = [
    ("A", "Module", 18),
    ("B", "Feature", 26),
    ("C", "Plain description", 46),
    ("D", "How it works", 60),
    ("E", "Structure / placement", 40),
    ("F", "Permissions", 40),
    ("G", "How performance shows up", 40),
    ("H", "How it reports", 46),
    ("I", "Reporting mechanics", 40),
    ("J", "Charges (Dialpad)", 46),
    ("K", "Security", 40),
    ("L", "Coding / API surface", 52),
    ("M", "Connected features", 34),
    ("N", "Genesys behaviour", 46),
    ("O", "Dialpad behaviour", 46),
    ("P", "Industry-standard note", 46),
    ("Q", "Sources", 56),
    ("R", "Confidence", 30),
]

HDR_FILL = PatternFill("solid", fgColor="1F3864")
HDR_FONT = Font(color="FFFFFF", bold=True, size=10)
CELL_FONT = Font(size=9)
KEY_FONT = Font(size=9, bold=True)
THIN = Side(style="thin", color="BFBFBF")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
ND_FILL = PatternFill("solid", fgColor="FFF2CC")   # NOT DOCUMENTED
LOW_FILL = PatternFill("solid", fgColor="FCE4EC")  # Low confidence


def load_modules(data_dir):
    sys.path.insert(0, str(data_dir))
    mods = []
    for path in sorted(data_dir.glob("mod*.py")):
        spec = importlib.util.spec_from_file_location(path.stem, path)
        m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(m)
        mods.append((m.SHEET, m.ROWS))
    return mods


IDX_COLS = [
    ("Module", 22), ("Feature", 44), ("Sheet", 24), ("Row", 6),
    ("Charges documented?", 18), ("Confidence", 14),
    ("Genesys documented?", 18), ("Live view documented?", 18),
    ("Reported on?", 14), ("API surface (Dialpad)", 20),
]


def nd(v):
    return isinstance(v, str) and v.startswith("NOT DOCUMENTED")


def build_index(wb, mods):
    ws = wb.create_sheet("00 Index", 0)
    ws.freeze_panes = "A2"
    for i, (title, width) in enumerate(IDX_COLS, start=1):
        c = ws.cell(row=1, column=i, value=title)
        c.fill, c.font = HDR_FILL, HDR_FONT
        c.alignment = Alignment(vertical="center", wrap_text=True)
        ws.column_dimensions[get_column_letter(i)].width = width
    ws.row_dimensions[1].height = 30
    r = 2
    for sheet, rows in mods:
        for n, row in enumerate(rows, start=1):
            vals = [
                row[0], row[1], sheet, n,
                ("no" if nd(row[9]) else
                 "partial" if isinstance(row[9], str) and "NOT DOCUMENTED" in row[9] else "yes"),
                (row[17] or "").split(".")[0].split(" —")[0].strip(),
                "no" if nd(row[13]) else "yes",
                "no" if nd(row[6]) else "yes",
                "no" if nd(row[7]) else "yes",
                "no" if nd(row[11]) else "yes",
            ]
            for i, v in enumerate(vals, start=1):
                c = ws.cell(row=r, column=i, value=v)
                c.font = CELL_FONT
                c.alignment = Alignment(vertical="top", wrap_text=True)
                c.border = BORDER
                if v in ("no", "partial"):
                    c.fill = ND_FILL
                if i == 6 and isinstance(v, str) and v.startswith("Low"):
                    c.fill = LOW_FILL
            ws.row_dimensions[r].height = 28
            r += 1
    ws.auto_filter.ref = f"A1:J{r-1}"
    return r - 2


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data-dir", default="_data", type=pathlib.Path,
                    help="directory holding modNN.py files (default: _data)")
    ap.add_argument("--out", default="feature-reference.xlsx", type=pathlib.Path,
                    help="workbook to write (default: feature-reference.xlsx)")
    args = ap.parse_args()
    wb = Workbook()
    wb.remove(wb.active)
    mods = load_modules(args.data_dir)
    total = 0
    nd_charges = 0
    for sheet, rows in mods:
        ws = wb.create_sheet(sheet[:31])
        ws.freeze_panes = "C2"
        for i, (_, title, width) in enumerate(COLUMNS, start=1):
            c = ws.cell(row=1, column=i, value=title)
            c.fill, c.font = HDR_FILL, HDR_FONT
            c.alignment = Alignment(vertical="center", wrap_text=True)
            ws.column_dimensions[get_column_letter(i)].width = width
        ws.row_dimensions[1].height = 30
        for r, row in enumerate(rows, start=2):
            assert len(row) == 18, f"{sheet} row {r-1} has {len(row)} cells"
            for i, val in enumerate(row, start=1):
                c = ws.cell(row=r, column=i, value=val)
                c.font = KEY_FONT if i == 2 else CELL_FONT
                c.alignment = Alignment(vertical="top", wrap_text=True)
                c.border = BORDER
                if isinstance(val, str) and val.startswith("NOT DOCUMENTED"):
                    c.fill = ND_FILL
                if i == 18 and isinstance(val, str) and val.startswith("Low"):
                    c.fill = LOW_FILL
            ws.row_dimensions[r].height = 150
            total += 1
            if isinstance(row[9], str) and row[9].startswith("NOT DOCUMENTED"):
                nd_charges += 1
        ws.auto_filter.ref = f"A1:R{len(rows)+1}"
    build_index(wb, mods)
    out = args.out
    wb.save(out)
    print(f"wrote {out}")
    print(f"sheets={len(wb.sheetnames)} rows={total} not-documented-charges={nd_charges}")
    for s in wb.sheetnames:
        print(f"  {s}: {wb[s].max_row-1} rows")


if __name__ == "__main__":
    main()
