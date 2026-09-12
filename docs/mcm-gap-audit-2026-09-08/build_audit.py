#!/usr/bin/env python3
"""Build the MCM-vs-reference gap audit workbook from _data/audNN.py files.

Each data file defines SHEET (str) and ROWS (list of 15-item lists):
  A Module | B Feature | C Status | D What exists (screen/path) | E Backend / API |
  F Switch enforcement | G Acted on? | H Missing vs reference | I Structural / error notes |
  J Gap or regression | K Buildable now (where) | L Evidence (check + result + date) |
  M Verified how | N Priority | O Source docs
Status vocabulary is fixed (see STATUSES); the builder refuses anything else.
"""
import argparse, importlib.util, pathlib, sys, collections
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, PatternFill, Border, Side
from openpyxl.utils import get_column_letter

HERE = pathlib.Path(__file__).parent
COLS = [("Module", 16), ("Feature", 30), ("Status", 15), ("What exists in MCM (screen / path)", 44),
        ("Backend / API", 36), ("Switch enforcement", 36), ("Acted on?", 22),
        ("Missing vs reference", 44), ("Structural / error notes", 44), ("Gap or regression", 14),
        ("Buildable now (where)", 30), ("Evidence (check run, result, date)", 56),
        ("Verified how", 18), ("Priority", 8), ("Source docs", 40)]
STATUSES = {
    "WORKING": "2E7D32", "PRESENT": "1565C0", "PARTIAL": "B07514",
    "STORED-ONLY": "8E24AA", "BROKEN": "C62828", "MISSING": "757575",
    "NOT DETERMINED": "5D4037", "AHEAD": "00695C", "EXCLUDED": "455A64",
}
HDR_FILL = PatternFill("solid", fgColor="1F3864"); HDR_FONT = Font(color="FFFFFF", bold=True, size=10)
CELL = Font(size=9); KEY = Font(size=9, bold=True)
THIN = Side(style="thin", color="BFBFBF"); BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
P1 = PatternFill("solid", fgColor="FDE7E7")


def load(data_dir):
    sys.path.insert(0, str(data_dir)); out = []
    for p in sorted(data_dir.glob("aud*.py")):
        s = importlib.util.spec_from_file_location(p.stem, p); m = importlib.util.module_from_spec(s)
        s.loader.exec_module(m); out.append((m.SHEET, m.ROWS))
    return out


def header(ws, cols):
    for i, (t, w) in enumerate(cols, 1):
        c = ws.cell(1, i, t); c.fill, c.font = HDR_FILL, HDR_FONT
        c.alignment = Alignment(vertical="center", wrap_text=True)
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.row_dimensions[1].height = 30


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--data-dir", default="_data", type=pathlib.Path)
    ap.add_argument("--out", default="mcm-gap-audit.xlsx", type=pathlib.Path); a = ap.parse_args()
    mods = load(a.data_dir); wb = Workbook(); wb.remove(wb.active)
    status_count = collections.Counter(); prio_count = collections.Counter(); total = 0; index = []
    for sheet, rows in mods:
        ws = wb.create_sheet(sheet[:31]); ws.freeze_panes = "D2"; header(ws, COLS)
        for r, row in enumerate(rows, 2):
            assert len(row) == 15, f"{sheet} row {r-1} has {len(row)} cells"
            assert row[2] in STATUSES, f"{sheet} row {r-1}: bad status {row[2]!r}"
            for i, v in enumerate(row, 1):
                c = ws.cell(r, i, v); c.font = KEY if i in (2, 3) else CELL
                c.alignment = Alignment(vertical="top", wrap_text=True); c.border = BORDER
                if i == 3: c.font = Font(size=9, bold=True, color=STATUSES[v])
                if i == 14 and v == 1: c.fill = P1
            ws.row_dimensions[r].height = 120
            status_count[row[2]] += 1; prio_count[row[13]] += 1; total += 1
            index.append((row[0], row[1], row[2], row[13], row[12], sheet, r - 1))
        ws.auto_filter.ref = f"A1:O{len(rows)+1}"
    ix = wb.create_sheet("00 Index", 0); ix.freeze_panes = "A2"
    header(ix, [("Module", 18), ("Feature", 44), ("Status", 15), ("Priority", 8), ("Verified how", 18), ("Sheet", 22), ("Row", 6)])
    for r, row in enumerate(index, 2):
        for i, v in enumerate(row, 1):
            c = ix.cell(r, i, v); c.font = CELL; c.border = BORDER; c.alignment = Alignment(vertical="top", wrap_text=True)
            if i == 3: c.font = Font(size=9, bold=True, color=STATUSES[v])
            if i == 4 and v == 1: c.fill = P1
    ix.auto_filter.ref = f"A1:G{len(index)+1}"
    wb.save(a.out)
    print(f"wrote {a.out}: {total} rows")
    print("status:", dict(status_count)); print("priority:", dict(sorted(prio_count.items())))


if __name__ == "__main__":
    main()
