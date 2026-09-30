---
name: build-the-feature-reference-sheet
description: "How to turn research on a reference product into a row-per-feature comparison spreadsheet that someone else can act on - the column schema, the multi-source triangulation, the NOT DOCUMENTED discipline that keeps it honest, and the script that emits the workbook. Use whenever asked for a feature matrix, capability audit, parity sheet, gap analysis or benchmark against another product, and whenever a research answer needs to land as a spreadsheet rather than prose. Not needed for a single lookup, or when a prose summary is genuinely the deliverable."
---

## What this is for

A feature reference sheet is a research artefact with a job: let somebody who was not in the room decide what to build, what to price, and what to worry about — without re-reading the sources.

That job fails in two directions. A sheet that is too thin is just a feature list, and a feature list is worthless because anyone can see the features. A sheet that quietly guesses is worse than worthless, because it looks like evidence.

Everything below is aimed at those two failure modes. The columns exist to force depth; the `NOT DOCUMENTED` rule exists to keep the depth honest.

This skill assumes you have already done the reading. For sourcing the corpus and mining it for design rules, use `study-the-reference-product` first.

---

## 1. Establish the sources before writing a single row

Fill nothing from memory. Not one cell. The value of the sheet is that every claim is traceable, and a single confident invention destroys trust in all of it.

Before starting, get all four tiers of source working and say where they are:

1. **The prose corpus** — the mirrored help centre. Answers *how does it behave*.
2. **The machine-readable spec** — OpenAPI/Swagger. Answers *what is the endpoint, what are the enum values, what permission gates it*. Often better than the prose, because a spec cannot hand-wave.
3. **The pricing surface** — the live pricing and rates pages. The help centre almost never carries dollar figures; the marketing site does.
4. **A third vendor** — so "industry standard" is not one company's opinion.

`references/source-map.md` has the current URLs, the fetch tricks that get past bot checks, and ready-made query recipes for the specs. Read it before you start fetching — it will save an hour.

**Spend the first pass proving each source works, not gathering content.** Discovering on module 9 that the spec you needed was reachable all along means nine modules of weaker citations.

---

## 2. One row per leaf feature, and add the leaves you find

The scope list you are given is a starting point, not a boundary. Working through the sources always turns up capabilities the requester did not know existed — and those are frequently the most interesting rows, because nobody thought to ask about them.

Two judgement calls worth getting right:

- **Split when the answers differ.** If two things share a screen but have different permissions, different pricing and different reporting, they are two rows. Blind transfer and warm transfer look like one feature until you notice one splits the recording in half and the other does not.
- **Keep a row you cannot fill.** A feature that is entirely absent is a finding, and often a more valuable one than a feature that is present. Write the row, mark the cells `NOT DOCUMENTED`, and say in column Q what you searched and did not find. "Searched 918 articles for 'bring your own carrier', 'BYOC', 'SIP trunk' — no feature article" is evidence. Silence is not.

---

## 3. The columns

Eighteen columns, A to R, identical on every sheet. The full per-column guidance — what good looks like, and the failure mode each column is guarding against — is in `references/column-schema.md`. Read it before filling the first module; skim it again if the rows start feeling thin.

| | Column | In one line |
|---|---|---|
| A | Module | The group this belongs to |
| B | Feature | The leaf name |
| C | Plain description | What it does for a person, in everyday words |
| D | How it works | Mechanism, trigger, setup path, verbatim quotes |
| E | Structure / placement | Which level owns it and the path to configure it |
| F | Permissions | Who configures, who uses, what gates it |
| G | How performance shows up | The live view, metric name, unit, refresh |
| H | How it reports | The historical report, exact field names, KPI definitions |
| I | Reporting mechanics | Retention, export format, API, granularity |
| J | Charges | Plan inclusion, add-on price, per-unit rate, exact quote + date |
| K | Security | Encryption, residency, retention, compliance, fraud controls |
| L | Coding / API surface | Endpoints, events, config objects, per operation |
| M | Connected features | What it depends on and what it feeds |
| N | Reference vendor A behaviour | How the enterprise reference does this specific thing |
| O | Reference vendor B behaviour | How the mainstream reference does this specific thing |
| P | Industry-standard note | The common pattern, and where each vendor diverges |
| Q | Sources | Every citation for this row |
| R | Confidence | High/Medium/Low, and what is still unknown |

Two columns carry most of the value and are the two most often phoned in:

**Column P is the analysis.** A and B are description; P is where you say what the difference *means*. "Both support transfers" is a wasted cell. "Genesys can grant warm transfer while forbidding blind transfer, because they are separate permissions; Dialpad's only related control is an office-wide external-transfer switch" is a design decision someone can act on.

**Column J is where research goes to die.** Plan-inclusion markers live in the help centre; dollar figures live on the pricing page. If you only read the help centre, every price cell becomes `NOT DOCUMENTED` and the sheet loses its commercial half. Quote the exact wording, and stamp the capture date — pricing pages change without notice and an undated price is unusable six months later.

---

## 4. NOT DOCUMENTED is a finding, not a gap in your work

When neither the corpus, nor the spec, nor a fetched page supports a cell, write `NOT DOCUMENTED`. Never infer, never reason from what a competent product probably does, never let a plausible sentence stand in for a citation.

This feels like failure the first few times. It is the opposite. A sheet with a hundred and sixty honest blanks is usable, because the reader knows exactly which claims to trust. A sheet with no blanks is a sheet you cannot trust anywhere.

Distinguish three cases, because they mean different things to the reader:

- **Wholly undocumented** — the whole cell. `NOT DOCUMENTED — no porting endpoint in either spec.`
- **Partly undocumented** — the useful half of the answer is missing. "Chargeable: 'Adding local numbers will incur additional fees'. Exact per-number price is NOT DOCUMENTED." That pattern is common and worth surfacing separately in the summary: roughly two dozen named add-ons with zero published prices is itself the headline.
- **Contradicted** — two sources from the same vendor disagree. Quote both, cite both, flag it in column R, and collect it for the summary. Do not pick a winner. You cannot tell which page is stale, and pretending you can is the same sin as guessing.

---

## 5. Cite as you write, never afterwards

Column Q is written in the same breath as the cell it supports. Going back to reconstruct citations at the end does not work — you will not remember which of forty articles carried a particular sentence, and you will be tempted to approximate.

Cite specifically enough to reopen: article title plus URL for prose, `operationId` or definition name for a spec, page URL plus capture date for pricing.

Quote verbatim wherever the exact wording carries weight — limits, prices, rules, warnings. `"Shared lines and users can have up to 30 numbers (local or toll-free) each"` settles a question that a paraphrase reopens.

---

## 6. Work one module at a time, and report as you go

Finish every row of a module before starting the next. Batching research across modules feels efficient and produces shallower rows, because the sources you have open stop matching the questions you are asking.

After each module, say what you did: rows written, leaves you added beyond the brief, cells you had to leave undocumented, and anything ambiguous. On a long run this is what lets the requester redirect before the format is multiplied across twelve sheets — a wrong column convention caught at module one is cheap; caught at module twelve it is a rewrite.

---

## 7. Emit the workbook with the bundled script

`scripts/build_workbook.py` takes one Python file per module and produces the workbook: one sheet per module, a consolidated index sheet, frozen headers, autofilters, wrapped cells, and conditional shading for `NOT DOCUMENTED` and low-confidence rows.

```
_data/mod01.py, mod02.py, ...   each defines SHEET (str) and ROWS (list of 18-item lists)
_data/_shared.py                cells reused verbatim across rows, defined once
```

Run it after every module rather than once at the end. It asserts that every row has exactly eighteen cells, so a miscount surfaces immediately instead of after eleven more modules.

```bash
python3 scripts/build_workbook.py --data-dir _data --out my-reference.xlsx
```

Two things this buys beyond convenience. **`_shared.py` keeps repeated cells honest** — the security baseline and the export mechanics are identical on most rows, so define them once with their citation and reuse; retyping them invites drift. **The index sheet is what makes the workbook usable** — one row per feature with flags for whether charges, a live view, a report, an API and the other vendor are documented, so a reader can filter straight to the gaps instead of reading a hundred and thirty rows.

---

## 8. When the reader cannot open a workbook

`scripts/make_page.py` renders the same `_data/` files as one self-contained HTML page — search, per-module filtering, gap toggles, each row expanding into all eighteen columns. Publish it as an Artifact and the reader gets a link that opens anywhere with nothing to download.

Worth knowing before you promise a Google Sheet instead: a Drive connector takes the file's bytes inline, and base64 tokenises at roughly one token per character, so anything past about 20 KB of workbook will not fit through in one piece. A 200 KB workbook becomes a dozen separate Sheets. The index sheet alone usually does fit, and pairs well with the page — the Sheet for filtering and sorting, the page for reading the long cells.

---

## 9. The summary is the deliverable people actually read

Ship a short markdown summary next to the workbook. Not a description of the spreadsheet — the findings the spreadsheet supports.

What earns its place:

- **Counts**, including the honest ones: rows, cells left undocumented, rows where the price is missing.
- **The biggest divergences, ranked by how much they change a decision** — not by module order. Lead with the ones that would change a buy or a build: no bring-your-own-carrier at all, a single scalar where the other vendor has multi-dimensional skills, a permission model that cannot express least privilege. Say what each one costs the reader.
- **Where the reference vendor is genuinely ahead of you or ahead of its rival.** A comparison that only finds gaps in one direction was not an honest comparison, and readers can tell.
- **The contradictions you found**, listed plainly, so nobody re-discovers them.
- **The source map**, so the next person reproduces the work instead of repeating the discovery.

---

## 10. Report what the sheet cannot tell them

The same honesty rule that governs the cells governs the hand-off. Say plainly which sources rendered and which did not, which vendor's side is thin and why, and which findings are an absence of documentation rather than an absence of a feature — those are not the same claim, and only one of them is safe to repeat to a customer.

And carry over the rule from `study-the-reference-product`: **the competitor's name belongs in columns N, O and Q and nowhere else.** Never in product copy, never in UI text, never in a commit message. This sheet is internal research.
