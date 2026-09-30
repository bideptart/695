#!/usr/bin/env python3
"""Cloud PBX work report as a spreadsheet: one 'All' sheet with filters plus one sheet per group,
with Owner / Progress / Notes columns for the team. Also a CSV of the 'All' sheet for Google Sheets."""
import csv, importlib.util, pathlib, sys
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation
HERE = pathlib.Path(__file__).parent
spec = importlib.util.spec_from_file_location("wr", HERE / "make_work_report.py"); wr = importlib.util.module_from_spec(spec); spec.loader.exec_module(wr)

rows = wr.load_rows(); ts = wr.test_status()
rows = [r for r in rows if r["mod"] not in wr.PBX_EXCLUDE_MODS and r["id"] not in wr.PBX_EXCLUDE_IDS]
for r in rows:
    r["bucket"] = wr.bucket(r, ts.get(r["id"], "")); r["task"] = wr.task_for(r, r["bucket"])
rows = [r for r in rows if r["bucket"] != "F"]
titles = {b: t for b, t, _, _ in wr.BUCKETS}
COLS = ["Id", "Feature", "Area", "Group", "Group meaning", "Priority", "Status today", "What to do", "Where to work", "Test id", "Owner", "Progress", "Notes"]
WIDTHS = [7, 34, 20, 7, 30, 8, 14, 70, 32, 8, 16, 12, 30]
FILL = {"A": "C8E6C9", "B": "B2DFDB", "C": "BBDEFB", "D": "FFE0B2", "E": "FFCDD2"}

def rec(r):
    return [r["id"], r["feature"], wr.MODULE_NAMES[r["mod"]], r["bucket"], titles[r["bucket"]], f"P{r['priority']}", r["status"], r["task"],
            "" if wr.is_none(r["where"]) else wr.short(r["where"], 140), r["id"], "", "", ""]

def sheet(ws, items):
    ws.append(COLS)
    for c in range(1, len(COLS) + 1):
        cell = ws.cell(row=1, column=c); cell.font = Font(bold=True, color="FFFFFF"); cell.fill = PatternFill("solid", fgColor="1F3864")
        cell.alignment = Alignment(vertical="center", wrap_text=True); ws.column_dimensions[get_column_letter(c)].width = WIDTHS[c - 1]
    for r in items:
        ws.append(rec(r)); n = ws.max_row
        for c in range(1, len(COLS) + 1):
            ws.cell(row=n, column=c).alignment = Alignment(vertical="top", wrap_text=True)
        ws.cell(row=n, column=4).fill = PatternFill("solid", fgColor=FILL[r["bucket"]])
        if r["priority"] == 1: ws.cell(row=n, column=6).font = Font(bold=True, color="C62828")
    ws.freeze_panes = "C2"; ws.auto_filter.ref = f"A1:{get_column_letter(len(COLS))}{ws.max_row}"
    dv = DataValidation(type="list", formula1='"Not started,In progress,Blocked,Done"', allow_blank=True); ws.add_data_validation(dv)
    dv.add(f"L2:L{max(ws.max_row, 2)}")

order = lambda x: (x["bucket"], x["priority"], x["mod"], int(x["id"].split(".")[1]))
wb = Workbook(); ws = wb.active; ws.title = "All"; sheet(ws, sorted(rows, key=order))
for b, t, _, _ in wr.BUCKETS:
    items = sorted((r for r in rows if r["bucket"] == b), key=order)
    if items: sheet(wb.create_sheet((f"{b} {t}").replace(":", "").replace(",", "")[:31]), items)
legend = wb.create_sheet("Read me")
legend.append(["Cloud PBX work report, 14 Sep 2026"]); legend.append([])
legend.append(["Group", "Meaning"])
for b, t, d, _ in wr.BUCKETS:
    if b != "F": legend.append([f"{b}. {t}", d])
legend.append([]); legend.append(["Scope", "PBX functionality only: numbers, inbound routing, calling, voicemail & recording, devices, messaging, queues, admin, analytics. Carrier/regulatory, billing and integration rows are in the full report."])
legend.append(["Test id", "Matches the Cloud PBX Test Scripts page; run that script to prove the row."])
legend.append(["Progress", "Pick from the list: Not started / In progress / Blocked / Done."])
legend.column_dimensions["A"].width = 34; legend.column_dimensions["B"].width = 110
for row in legend.iter_rows():
    for c in row: c.alignment = Alignment(vertical="top", wrap_text=True)
legend["A1"].font = Font(bold=True, size=13); legend["A3"].font = Font(bold=True); legend["B3"].font = Font(bold=True)
out = HERE / "cloud-pbx-work-report.xlsx"; wb.save(out)
with open(HERE / "cloud-pbx-work-report.csv", "w", newline="", encoding="utf-8") as fh:
    w = csv.writer(fh); w.writerow(COLS)
    # Google Sheets converts 3.10 to 3.1 on CSV import, so the six *.10 ids collided with *.1
    # (found 14 Sep). A formula string survives the import as text; the xlsx keeps plain strings.
    for r in sorted(rows, key=order):
        row = rec(r); row[0] = '="%s"' % row[0]; row[9] = '="%s"' % row[9]; w.writerow(row)
print("rows", len(rows), "sheets", wb.sheetnames, "->", out.name, "+ csv", (HERE / "cloud-pbx-work-report.csv").stat().st_size, "bytes")
