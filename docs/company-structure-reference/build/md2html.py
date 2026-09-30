# -*- coding: utf-8 -*-
"""Markdown -> HTML tuned for Google Docs import (tables, headings, code survive)."""
import markdown, sys, os, re

CSS = """
body{font-family:Arial,Helvetica,sans-serif;font-size:10pt;color:#111;}
h1{font-size:20pt;color:#1F3B4D;}
h2{font-size:14pt;color:#1F3B4D;border-bottom:1px solid #C9D3DA;padding-bottom:3pt;}
h3{font-size:11.5pt;color:#2C4F63;}
table{border-collapse:collapse;width:100%;font-size:8.5pt;}
th{background:#1F3B4D;color:#FFFFFF;border:1px solid #90A4AE;padding:4pt;text-align:left;vertical-align:top;}
td{border:1px solid #C9D3DA;padding:4pt;vertical-align:top;}
tr:nth-child(even) td{background:#F4F6F8;}
code{font-family:'Courier New',monospace;font-size:9pt;background:#F0F2F4;}
pre{font-family:'Courier New',monospace;font-size:8.5pt;background:#F4F6F8;border:1px solid #C9D3DA;padding:6pt;}
hr{border:0;border-top:1px solid #C9D3DA;}
"""

def convert(src, dst, title):
    text = open(src, encoding="utf-8").read()
    html = markdown.markdown(
        text,
        extensions=["tables", "fenced_code", "sane_lists", "attr_list"],
        output_format="html5",
    )
    # Google Docs import ignores <style> for table borders often - inline the key ones.
    html = re.sub(r"</?(thead|tbody)>", "", html).replace("<table>", chr(39*0)+"<table border=\"1\" cellspacing=\"0\" cellpadding=\"4\">")
    doc = (f'<!doctype html><html><head><meta charset="utf-8">'
           f'<title>{title}</title><style>{CSS}</style></head><body>{html}</body></html>')
    open(dst, "w", encoding="utf-8").write(doc)
    return len(doc)

FILES = [
 ("README.md",                              "00 Company structure reference - README"),
 ("01-company-object-model.md",             "01 Company object model"),
 ("02-role-permission-matrix.md",           "02 Role to permission matrix"),
 ("03-company-setup-runbook.md",            "03 Company setup runbook"),
 ("04-setting-placement-master-list.md",    "04 Setting placement master list"),
 ("05-divergence-summary.md",               "05 Divergence summary"),
]

for src, title in FILES:
    dst = os.path.join("gdocs", os.path.splitext(src)[0] + ".html")
    n = convert(src, dst, title)
    print(f"{dst:52} {n:>8} bytes  <- {title}")
