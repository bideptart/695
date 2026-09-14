#!/usr/bin/env python3
"""The 10-day plan as Word documents: one per section plus a combined one, from the same plan data."""
import importlib.util, pathlib, re
from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Pt, RGBColor, Inches
HERE = pathlib.Path(__file__).parent
spec = importlib.util.spec_from_file_location("plan", HERE / "make_10day_plan.py")
plan = importlib.util.module_from_spec(spec); spec.loader.exec_module(plan)  # regenerates html/md too
PLAN, DAYS, ROWS = plan.PLAN, plan.DAYS, plan.ROWS

ACCENT = RGBColor(0x0E, 0x6F, 0x6A)
MUTED = RGBColor(0x5C, 0x64, 0x70)
WARN = RGBColor(0x8A, 0x5A, 0x00)
STATUS_RGB = {"WORKING": RGBColor(0x2E, 0x7D, 0x32), "PRESENT": RGBColor(0x15, 0x65, 0xC0), "PARTIAL": RGBColor(0xB0, 0x75, 0x14),
              "STORED-ONLY": RGBColor(0x8E, 0x24, 0xAA), "BROKEN": RGBColor(0xC6, 0x28, 0x28), "MISSING": RGBColor(0x75, 0x75, 0x75),
              "NOT DETERMINED": RGBColor(0x5D, 0x40, 0x37), "AHEAD": RGBColor(0x00, 0x69, 0x5C), "EXCLUDED": RGBColor(0x45, 0x58, 0x64)}
RULES = ("One integrator per shared service: the router is division 2.1, the call-manager bundle is 1.4 and 3.3 in agreed order, "
         "campaign-api is 3.1. Hand changes to the integrator as a patch script with anchors and a test. Every change updates its "
         "audit row and its screen badge in the same commit. Nothing is done without its test script passing on production; tests "
         "that need a phone, a fax line or an account are booked on day 1.")
NOT_FITTING = ("Flow builder, SCIM, native desktop apps, executive assistant, screen capture, coaching teams, the full omnichannel "
               "queue model, carrier failover, the API-driven router, the marketplace listing, and anything waiting on vendor accounts "
               "(zero-touch provisioning, a fax line, the texting registry's own timing). Each is listed inside its division as "
               "after-day-10 with the reason.")

def setup(doc):
    st = doc.styles["Normal"]; st.font.name = "Calibri"; st.font.size = Pt(10.5)
    st.paragraph_format.space_after = Pt(6); st.paragraph_format.line_spacing = 1.12
    for name, size, color, bold in (("Heading 1", 20, ACCENT, True), ("Heading 2", 15, ACCENT, True), ("Heading 3", 12, None, True), ("Heading 4", 10, MUTED, True)):
        s = doc.styles[name]; s.font.name = "Calibri"; s.font.size = Pt(size); s.font.bold = bold
        if color: s.font.color.rgb = color
        s.paragraph_format.space_before = Pt(12); s.paragraph_format.space_after = Pt(4)

def small(p, text, color=MUTED, italic=False):
    r = p.add_run(text); r.font.size = Pt(9.5); r.font.color.rgb = color; r.italic = italic; return r

def days_block(doc):
    doc.add_heading("The ten days, for every division", level=2)
    for d, t in DAYS:
        p = doc.add_paragraph(style="List Bullet"); p.add_run(f"{d} — ").bold = True; p.add_run(t)

def division(doc, dnum, dtitle, goal, ids, extras, after, handoffs):
    doc.add_heading(f"Division {dnum} — {dtitle}", level=3)
    p = doc.add_paragraph(); p.add_run("Goal: ").bold = True; p.add_run(goal)
    rows = [ROWS[i] for i in ids if i in ROWS]
    if rows:
        doc.add_heading("Audit rows", level=4)
        t = doc.add_table(rows=1, cols=4); t.style = "Light Grid Accent 1"; t.alignment = WD_TABLE_ALIGNMENT.LEFT
        for c, head in enumerate(("Id", "Feature", "Today", "What to do")):
            cell = t.rows[0].cells[c]; cell.text = ""
            r = cell.paragraphs[0].add_run(head); r.bold = True; r.font.size = Pt(9)
        for row in rows:
            cells = t.add_row().cells
            cells[0].text = ""; r = cells[0].paragraphs[0].add_run(row["id"]); r.font.size = Pt(9); r.bold = True
            cells[1].text = ""; r = cells[1].paragraphs[0].add_run(row["feature"]); r.font.size = Pt(9)
            cells[2].text = ""; r = cells[2].paragraphs[0].add_run(row["status"]); r.font.size = Pt(8.5); r.bold = True
            r.font.color.rgb = STATUS_RGB.get(row["status"], MUTED)
            cells[3].text = ""; r = cells[3].paragraphs[0].add_run(row["task"]); r.font.size = Pt(9)
        for w, col in zip((Inches(0.5), Inches(1.9), Inches(0.9), Inches(3.6)), t.columns):
            for cell in col.cells: cell.width = w
    for title, items, color in (("Also build / prove", extras, None),
                                ("After day 10", [f"{k}: {v}" for k, v in after.items()], WARN),
                                ("Hand-offs", handoffs, None)):
        if not items: continue
        doc.add_heading(title, level=4)
        for it in items:
            p = doc.add_paragraph(style="List Bullet"); r = p.add_run(it); r.font.size = Pt(10)
            if color: r.font.color.rgb = color

def footer_rules(doc, combined):
    doc.add_heading("Working alongside the other sections" if not combined else "Can they all work at the same time?", level=2)
    doc.add_paragraph(RULES)
    if combined:
        doc.add_heading("What will not fit in ten days", level=2)
        doc.add_paragraph(NOT_FITTING)

def section_doc(snum, stitle, sdesc, divs):
    doc = Document(); setup(doc)
    doc.add_heading(f"Section {snum}. {stitle}", level=1)
    p = doc.add_paragraph(); small(p, sdesc + " Five divisions, all running at the same time. Done for every row means its test script passes on production. Part of the Cloud PBX 10-Day Plan, 14 September 2026.")
    days_block(doc)
    for d in divs: division(doc, *d)
    footer_rules(doc, combined=False)
    out = HERE / f"Cloud-PBX-Plan-Section-{snum}.docx"; doc.save(out); return out

def combined_doc():
    doc = Document(); setup(doc)
    doc.add_heading("Cloud PBX — 10-day delivery plan", level=1)
    p = doc.add_paragraph(); small(p, "Six sections, five divisions each, all running at the same time from 15 September 2026. Every division has its rows from the audit, the extra items to build or prove, its hand-offs, and an after-day-10 list. Done means the row's test script passes on production.")
    days_block(doc)
    for snum, stitle, sdesc, divs in PLAN:
        doc.add_page_break()
        doc.add_heading(f"Section {snum}. {stitle}", level=1)
        doc.add_paragraph(sdesc)
        for d in divs: division(doc, *d)
    doc.add_page_break(); footer_rules(doc, combined=True)
    out = HERE / "Cloud-PBX-10-Day-Plan.docx"; doc.save(out); return out

made = [section_doc(*s) for s in PLAN] + [combined_doc()]
for f in made: print(f.name, f.stat().st_size, "bytes")
