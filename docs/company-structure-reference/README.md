# Company structure & administration reference

Internal research. How a cloud phone account is structured and administered: the object
hierarchy, which setting lives at which level, how settings inherit and override, the split
between admin control and employee self-service, and the role/permission model —
benchmarked against Genesys Cloud and Dialpad.

Built 8 September 2026.

## What is here

| File | What it is |
|---|---|
| `company-structure-reference.xlsx` | The main deliverable. 12 sheets, one per area, 178 rows, columns A–S. Every factual cell carries a citation in column R. Cells reading NOT DOCUMENTED are highlighted amber. |
| `01-company-object-model.md` | One page: the hierarchy, what attaches at each level, and a side-by-side of Genesys vs Dialpad naming. |
| `02-role-permission-matrix.md` | Three role→capability matrices — Genesys built-in, Dialpad built-in, and a recommended set for our platform. |
| `03-company-setup-runbook.md` | The ordered steps to stand up a new company, each with prerequisite, performing role, objects created and a verification check. Ends with a go-live checklist. |
| `04-setting-placement-master-list.md` | 128 settings from Areas 1–10 in one flat table: level, inherits, override, lock, admin/self-service, owner. The quick-reference version. |
| `05-divergence-summary.md` | Where the two products disagree — the six structural differences, the 9 outright level disagreements, the 25 model differences, and the 12 gaps in both. |
| `build/` | The Python that generates the workbook and the derived write-ups. Re-run `make_xlsx.py` after editing any `areaNN.py`. |
| `raw/` | Source tooling: `gcfetch.sh` (fetch a Genesys article by slug), `gcq.py` (query the API spec by path regex), `model.py` (dump a spec definition), `slugs-gc.txt` (the 60 articles fetched). |

## Sources

Every factual cell resolves to one of these. `build/sources.py` holds all 142 citations.

- **Dialpad Help Center** — local mirror at `/root/dialpad-kb`, 918 articles. Used first.
- **Genesys Cloud Resource Center** — `help.genesys.cloud`, 60 articles fetched and extracted.
  The article slug list comes from `https://help.genesys.cloud/server-sitemap.xml?articles`
  (4,043 URLs). A wrong slug returns a client-rendered 404 shell that looks identical to an
  unfetchable page — get the slug from the sitemap first.
- **Genesys Cloud Platform API spec** — `https://api.mypurecloud.com/api/v2/docs/swagger`,
  22.9 MB, no auth. 2,179 paths, 1,435 distinct permission strings across 74 domains.
  Retrieved 2026-09-08.
- **Industry tie-breaker** — Zoom Phone Bluepaper (admin roles, site model). RingCentral's
  multi-site articles returned 404 to fetch; only their titles are cited.
- **Regulatory** — FCC MLTS 911 requirements (Kari's Law, RAY BAUM'S Act §506). The FCC page
  itself returns HTTP 403 to automated retrieval; the dates and the dispatchable-location
  definition come from the FCC search abstract plus a vendor summary, and are flagged as such
  in every row that uses them. **Confirm in a browser before quoting to a customer.**

## Rules this research followed

- No cell filled from memory. Where the mirror, the API spec and a fetched page all fail to
  support a claim, the cell reads **NOT DOCUMENTED** rather than a guess.
- Absence of documentation is recorded as absence of documentation, not as absence of the
  feature. Column S says which.
- Where the two vendors put a setting at different levels, both are recorded and column P
  flags it.
- **Vendor names are confined to the research columns.** Columns **B (Item)**, **C (Plain
  description)** and **Q (Recommended placement)** are verified free of any competitor name —
  those are the three columns whose text could plausibly be lifted into product or UI copy,
  and they are clean.

  Columns **N, O, P and R** carry vendor names by design. Columns **H (How it works)** and
  **L (API surface)** also name vendors, because a UI path or an API endpoint is meaningless
  without saying whose it is ("Admin > Telephony > Sites" is not a fact about our product);
  the same applies to a handful of cells in D, E, G, J, K, M and S that describe a specific
  vendor's behaviour. **If you reuse text from this sheet, take it from B, C or Q.** Never
  from H or L.

## The short version

Six structural differences drive almost everything else:

1. Genesys has **divisions** — an arbitrary logical access boundary. Dialpad's only scope is
   the **office**. Everything about delegated administration follows from this.
2. Genesys splits the **place** (Location, with floors) from the **calling rules** (Site).
   Dialpad fuses both into the Office.
3. Genesys **exposes the carrier layer** — dial plans, outbound routes, trunks, device base
   settings. Dialpad hides all of it.
4. Genesys publishes a **permission catalogue** (1,435 permissions) and lets customers
   compose roles. Dialpad has five fixed roles and states that custom roles are unsupported.
5. Dialpad can **lock an individual setting** at company, office or user level. Genesys
   cannot lock a setting at all — the reverse of the usual enterprise pattern.
6. Genesys has a full **administrative audit trail** with an event stream. Across 918
   mirrored Dialpad articles there is no configuration audit log at all.

And two gaps in **both** products, which cause most of the problems catalogued here:

- **No effective-value reporting.** Neither can answer "what is this setting for this person,
  and which level decided it?"
- **No emergency-address compliance report.** Neither can list every user and device with
  their current dispatchable address and how it was determined — which is the artefact a
  regulator would actually ask for.
