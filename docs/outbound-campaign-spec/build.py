#!/usr/bin/env python3
"""Build the outbound-campaign developer specification.

One worksheet per area, from _data/area*.py. Each file exposes SHEET (str) and
ROWS (list of 9-item lists). Also emits a single readable markdown file.

  python3 build.py
"""
import importlib.util, pathlib, sys
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, PatternFill, Border, Side
from openpyxl.utils import get_column_letter

HERE = pathlib.Path(__file__).parent
DATA = HERE / "_data"

COLUMNS = [
    ("Area", 18), ("Feature", 26), ("What it must do", 52),
    ("What we have today (evidence)", 60), ("Status", 12),
    ("What to build", 56), ("How it must behave", 60),
    ("The test that proves it", 56), ("Phase", 10),
]
NCOL = len(COLUMNS)
STATUS_FILL = {
    "HAVE":    PatternFill("solid", fgColor="E2EFDA"),
    "PARTIAL": PatternFill("solid", fgColor="FFF2CC"),
    "GAP":     PatternFill("solid", fgColor="FCE4EC"),
    "OWNER":   PatternFill("solid", fgColor="EDEDED"),
}
HDR_FILL = PatternFill("solid", fgColor="1F3864")
HDR_FONT = Font(color="FFFFFF", bold=True, size=10)
CELL_FONT = Font(size=9)
THIN = Side(style="thin", color="BFBFBF")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)


def load():
    mods = []
    for f in sorted(DATA.glob("area*.py")):
        spec = importlib.util.spec_from_file_location(f.stem, f)
        m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(m)
        for i, r in enumerate(m.ROWS):
            assert len(r) == NCOL, f"{f.name} row {i} has {len(r)} cells, need {NCOL}"
        mods.append(m)
    return mods


def sheet(ws, rows):
    for c, (name, width) in enumerate(COLUMNS, 1):
        cell = ws.cell(row=1, column=c, value=name)
        cell.fill, cell.font = HDR_FILL, HDR_FONT
        cell.alignment = Alignment(vertical="center", wrap_text=True)
        ws.column_dimensions[get_column_letter(c)].width = width
    ws.freeze_panes = "C2"
    for r, row in enumerate(rows, 2):
        for c, val in enumerate(row, 1):
            cell = ws.cell(row=r, column=c, value=val)
            cell.font, cell.border = CELL_FONT, BORDER
            cell.alignment = Alignment(vertical="top", wrap_text=True)
            if c == 5:
                cell.fill = STATUS_FILL.get(str(val).strip(), PatternFill())
                cell.font = Font(size=9, bold=True)
    ws.auto_filter.ref = f"A1:{get_column_letter(NCOL)}{len(rows)+1}"


def main():
    mods = load()
    wb = Workbook(); wb.remove(wb.active)
    allrows = []
    for m in mods:
        sheet(wb.create_sheet(m.SHEET[:31]), m.ROWS)
        allrows += m.ROWS
    idx = wb.create_sheet("0. Index", 0)
    sheet(idx, allrows)
    out = HERE / "outbound-campaign-developer-spec.xlsx"
    wb.save(out)

    md = ["# Outbound campaign — developer specification", "",
          f"Generated from `_data/`. {len(allrows)} features across {len(mods)} areas.", ""]
    tally = {}
    for r in allrows:
        tally[r[4]] = tally.get(r[4], 0) + 1
    md += ["| Status | Features |", "|---|---|"] + [f"| {k} | {v} |" for k, v in sorted(tally.items())] + [""]
    for m in mods:
        md += [f"## {m.SHEET}", ""]
        for r in m.ROWS:
            md += [f"### {r[1]}  —  **{r[4]}**  (Phase {r[8]})", "",
                   f"**What it must do.** {r[2]}", "",
                   f"**What we have today.** {r[3]}", "",
                   f"**What to build.** {r[5]}", "",
                   f"**How it must behave.** {r[6]}", "",
                   f"**The test that proves it.** {r[7]}", ""]
    (HERE / "outbound-campaign-developer-spec.md").write_text("\n".join(md))
    print(f"{len(allrows)} features -> {out.name} and outbound-campaign-developer-spec.md")
    for k, v in sorted(tally.items()):
        print(f"  {k:8} {v}")


if __name__ == "__main__":
    main()
