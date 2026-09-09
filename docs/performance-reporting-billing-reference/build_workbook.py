#!/usr/bin/env python3
"""Build the Performance, Reporting & Billing reference workbook.

One worksheet per Area group, columns A-T, from the per-area data files in
_data/. Each data file exposes SHEET (str) and ROWS (list of 20-item lists).
The extra sheets (KPI dictionary, Report catalog, Billing & rate card,
Real-time monitoring spec) come from _data/extra_*.py, each exposing
SHEET, COLUMNS and ROWS.
"""
import importlib.util
import pathlib

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

HERE = pathlib.Path(__file__).parent
DATA = HERE / "_data"

COLUMNS = [
    ("A", "Area", 20),
    ("B", "Item", 30),
    ("C", "Plain description", 46),
    ("D", "Type", 16),
    ("E", "How it works", 60),
    ("F", "Exact formula / rate mechanic", 62),
    ("G", "Granularity & latency", 40),
    ("H", "Retention & export", 46),
    ("I", "Level / scoping", 36),
    ("J", "Permissions", 38),
    ("K", "Charges", 48),
    ("L", "Security & compliance", 44),
    ("M", "Connected features", 38),
    ("N", "Genesys behaviour", 54),
    ("O", "Dialpad behaviour", 54),
    ("P", "Five9 behaviour", 54),
    ("Q", "Divergence & industry standard", 56),
    ("R", "Recommended for our platform", 56),
    ("S", "Sources", 58),
    ("T", "Confidence", 34),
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

COL_ITEM, COL_CHARGES, COL_CONF = 2, 11, 20


def load(prefix):
    out = []
    for path in sorted(DATA.glob(prefix + "*.py")):
        spec = importlib.util.spec_from_file_location(path.stem, path)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        out.append((mod, path.name))
    return out


def write_sheet(ws, columns, rows, freeze="C2"):
    for idx, (_, title, width) in enumerate(columns, start=1):
        cell = ws.cell(row=1, column=idx, value=title)
        cell.fill = HDR_FILL
        cell.font = HDR_FONT
        cell.alignment = Alignment(vertical="center", wrap_text=True)
        cell.border = BORDER
        ws.column_dimensions[get_column_letter(idx)].width = width
    ws.row_dimensions[1].height = 30
    ws.freeze_panes = freeze

    for r, row in enumerate(rows, start=2):
        if len(row) != len(columns):
            raise SystemExit("row %d has %d cells, expected %d: %r"
                             % (r, len(row), len(columns), row[:2]))
        for c, value in enumerate(row, start=1):
            cell = ws.cell(row=r, column=c, value=value)
            cell.font = KEY_FONT if c == 2 else CELL_FONT
            cell.alignment = Alignment(vertical="top", wrap_text=True)
            cell.border = BORDER
            text = str(value)
            if "NOT DOCUMENTED" in text or "NOT PUBLISHED" in text:
                cell.fill = ND_FILL
            if c == len(columns) and text.startswith("Low"):
                cell.fill = LOW_FILL
    ws.auto_filter.ref = "A1:%s%d" % (get_column_letter(len(columns)),
                                      len(rows) + 1)


def main():
    wb = Workbook()
    wb.remove(wb.active)

    counts = []
    for mod, name in load("index"):
        ws = wb.create_sheet(mod.SHEET[:31])
        write_sheet(ws, mod.COLUMNS, mod.ROWS, freeze="B2")
        counts.append((mod.SHEET, len(mod.ROWS), name))

    for mod, name in load("area"):
        ws = wb.create_sheet(mod.SHEET[:31])
        write_sheet(ws, COLUMNS, mod.ROWS)
        counts.append((mod.SHEET, len(mod.ROWS), name))

    for mod, name in load("extra"):
        ws = wb.create_sheet(mod.SHEET[:31])
        write_sheet(ws, mod.COLUMNS, mod.ROWS, freeze="B2")
        counts.append((mod.SHEET, len(mod.ROWS), name))

    out = HERE / "performance-reporting-billing-reference.xlsx"
    wb.save(out)
    total = sum(n for _, n, _ in counts)
    for sheet, n, name in counts:
        print("  %-34s %4d rows   (%s)" % (sheet, n, name))
    print("  %-34s %4d rows total -> %s" % ("", total, out.name))


if __name__ == "__main__":
    main()
