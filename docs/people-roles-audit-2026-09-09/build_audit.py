# -*- coding: utf-8 -*-
"""People / Roles / Admin scope audit against three reference products, 9 Sep 2026.

Each _data/pNN.py defines SHEET (str) and ROWS (list of 17-item lists, the COLS below).
Mirrors the shape and status vocabulary of docs/mcm-structure-audit-2026-09-08, plus a
third vendor column (Five9), an "Industry standard" column and "How to fix" / "Who" columns.
Run:  python3 build_audit.py
"""
import collections, importlib.util, pathlib, sys
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, PatternFill, Border, Side
from openpyxl.utils import get_column_letter

HERE = pathlib.Path(__file__).parent
COLS = [("Area", 14), ("Reference item", 30), ("Status", 14),
        ("What exists in MCM today (screen / path)", 46), ("Backend / API", 40),
        ("Switch enforcement", 26), ("Genesys says", 40), ("Dialpad says", 40),
        ("Five9 says", 40), ("Industry standard / what it should be", 44),
        ("Missing or wrong vs reference", 44), ("How to fix", 46), ("Who can do it", 20),
        ("Evidence (check run, result, date)", 52), ("Verified how", 16), ("Priority", 8),
        ("Sources", 40)]

STATUSES = {
    "WORKING": "2E7D32", "PRESENT": "1565C0", "PARTIAL": "B07514",
    "STORED-ONLY": "8E24AA", "BROKEN": "C62828", "MISSING": "757575",
    "NOT DETERMINED": "5D4037", "AHEAD": "00695C", "UNTRUE-COPY": "AD1457",
}
WHO = {"Me, now": "E2F0D9", "Me, after your go-ahead": "FFF2CC", "You (decision)": "F8CBAD",
       "A person with two phones": "DDEBF7", "-": "FFFFFF"}
HDR_FILL = PatternFill("solid", fgColor="1F3864"); HDR_FONT = Font(name="Arial", color="FFFFFF", bold=True, size=10)
CELL = Font(name="Arial", size=9); THIN = Side(style="thin", color="BFBFBF")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
P1 = PatternFill("solid", fgColor="FDE7E7")

def load():
    d = HERE / "_data"; sys.path.insert(0, str(d)); out = []
    for p in sorted(d.glob("p*.py")):
        s = importlib.util.spec_from_file_location(p.stem, p)
        m = importlib.util.module_from_spec(s); s.loader.exec_module(m)
        out.append((m.SHEET, m.ROWS))
    return out

def main():
    wb = Workbook(); wb.remove(wb.active)
    tally = collections.Counter(); prio = collections.Counter(); who = collections.Counter(); total = 0
    index_rows = []
    for sheet, rows in load():
        ws = wb.create_sheet(sheet[:31])
        for i, (t, w) in enumerate(COLS, 1):
            c = ws.cell(1, i, t); c.fill, c.font = HDR_FILL, HDR_FONT
            c.alignment = Alignment(vertical="center", wrap_text=True)
            ws.column_dimensions[get_column_letter(i)].width = w
        ws.row_dimensions[1].height = 30
        for r, row in enumerate(rows, start=2):
            if len(row) != len(COLS):
                raise SystemExit(f"{sheet} row {r-1}: {len(row)} cells, need {len(COLS)}")
            st = str(row[2]).strip()
            if st not in STATUSES:
                raise SystemExit(f"{sheet} row {r-1}: bad status {st!r}")
            w = str(row[12]).strip()
            if w not in WHO:
                raise SystemExit(f"{sheet} row {r-1}: bad owner {w!r}")
            if "PENDING-F9" in " ".join(map(str,row)): raise SystemExit(f"{sheet} row {r-1}: PENDING cell left")
            tally[st] += 1; prio[str(row[15]).strip()] += 1; who[w] += 1; total += 1
            index_rows.append((sheet, row[1], st, w, str(row[15]).strip(), row[11]))
            for i, v in enumerate(row, 1):
                c = ws.cell(r, i, str(v)); c.font = CELL; c.border = BORDER
                c.alignment = Alignment(vertical="top", wrap_text=True)
                if i == 3:
                    c.fill = PatternFill("solid", fgColor=STATUSES[st])
                    c.font = Font(name="Arial", size=9, bold=True, color="FFFFFF")
                elif i == 13:
                    c.fill = PatternFill("solid", fgColor=WHO[w])
                elif str(row[15]).strip() == "P1":
                    c.fill = P1
            ws.row_dimensions[r].height = 150
        ws.freeze_panes = "C2"; ws.auto_filter.ref = f"A1:{get_column_letter(len(COLS))}{len(rows)+1}"
        ws.sheet_view.zoomScale = 80

    # Index sheet first: one line per row, for filtering
    ix = wb.create_sheet("00 Index", 0)
    hdr = ["Sheet", "Reference item", "Status", "Who can do it", "Priority", "How to fix (short)"]
    widths = [26, 34, 14, 22, 8, 80]
    for i, (t, w) in enumerate(zip(hdr, widths), 1):
        c = ix.cell(1, i, t); c.fill, c.font = HDR_FILL, HDR_FONT
        ix.column_dimensions[get_column_letter(i)].width = w
    for r, (sheet, item, st, w, p, fix) in enumerate(index_rows, start=2):
        vals = [sheet, item, st, w, p, str(fix)[:200]]
        for i, v in enumerate(vals, 1):
            c = ix.cell(r, i, v); c.font = CELL; c.border = BORDER
            c.alignment = Alignment(vertical="top", wrap_text=True)
        ix.cell(r, 3).fill = PatternFill("solid", fgColor=STATUSES[st]); ix.cell(r, 3).font = Font(name="Arial", size=9, bold=True, color="FFFFFF")
        ix.cell(r, 4).fill = PatternFill("solid", fgColor=WHO[w])
    ix.freeze_panes = "A2"; ix.auto_filter.ref = f"A1:F{len(index_rows)+1}"
    n = len(index_rows) + 3
    ix.cell(n, 1, "Counts (formulas)").font = Font(name="Arial", bold=True, size=9)
    for k, key in enumerate(list(STATUSES) , 1):
        ix.cell(n + k, 1, key).font = CELL
        ix.cell(n + k, 2, f'=COUNTIF($C$2:$C${len(index_rows)+1},A{n+k})').font = CELL
    m = n + len(STATUSES) + 2
    for k, key in enumerate([w for w in WHO if w != "-"], 1):
        ix.cell(m + k, 1, key).font = CELL
        ix.cell(m + k, 2, f'=COUNTIF($D$2:$D${len(index_rows)+1},A{m+k})').font = CELL
    q = m + len(WHO) + 2
    for k, key in enumerate(["P1", "P2", "P3"], 1):
        ix.cell(q + k, 1, key).font = CELL
        ix.cell(q + k, 2, f'=COUNTIF($E$2:$E${len(index_rows)+1},A{q+k})').font = CELL

    out = HERE / "people-roles-admin-scope-audit.xlsx"; wb.save(out)
    print(f"wrote {out}\n{total} rows")
    print("status:", dict(tally.most_common()))
    print("who:", dict(who.most_common()))
    print("priority:", dict(prio.most_common()))

main()
