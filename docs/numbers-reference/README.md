# Numbers & identity — parity reference

26 rows, 20 columns. Our product benchmarked against Genesys Cloud and Dialpad,
one row per leaf feature. Built 8 September 2026.

Google Sheet: https://docs.google.com/spreadsheets/d/196femWJryoxwM3JmCybI5tnRezD87-H90Ho-pjAbe-A/edit
Companion prose report: `../numbers-and-identity-audit-2026-09-08.md`

| File | What it is |
|---|---|
| `numbers-identity-reference.csv` | The source of truth. Everything else is generated from it. |
| `numbers-identity-reference.xlsx` | Same rows, formatted: frozen header, autofilter, amber shading on NOT DOCUMENTED cells, red/green on the Verdict column. |

## Columns

A Module · B Feature · C Plain description · D **How it works in our product** ·
E Where it lives · F Permissions · G Live view · H How it reports ·
I Reporting mechanics · J Charges · K Security/compliance · L Our API surface ·
M Connected features · N **Genesys behaviour** · O **Dialpad behaviour** ·
P Industry note and where we diverge · Q Sources · R Confidence ·
S **Verdict** · T **Fix**

Two columns beyond the house 18-column schema: **S Verdict** and **T Fix**, so the
sheet can be filtered straight to what is broken and sorted by the fix that closes
it. Fix ids match the prose report (F1–F9).

Columns C–M describe **our** product — this is an audit, not research on someone
else. N and O carry the two references. **Vendor names appear in N, O, P and Q
only.** If you lift text into product copy, take it from column C.

## Counts

- 26 rows · 18 cells reading NOT DOCUMENTED
- Verdicts: 12 GAP · 1 DEFECT · 3 PARTIAL · 1 THIN · 1 MIXED · 4 PARITY · 3 AHEAD ·
  1 NOT DOCUMENTED

## The findings that change a decision

1. **No company main number object.** Root cause of six other rows. `did_numbers`
   has no owner type; a number's link to a line lives only in the routing blob, so
   three shipped features reconstruct ownership backwards and all three lose it
   when forwarding is removed.
2. **A number cannot be renamed.** The controller exists, correct, and was never
   bound to a route. Cheapest fix on the sheet.
3. **The emergency address is recorded and never routed.** `routed: false`, with no
   per-site, per-user or per-device address. The reference products bind an address
   to a number or a place, prompt users to confirm it, and re-apply it per network.
4. **No failover number, no local presence, no porting flow.** Three whole rows that
   are absent rather than weak. Porting is a content gap as much as a product one:
   the reference publishes ~50 country guides and a rejection-code guide.
5. **The missing reporting dimension is the target, not a metric.** Our call record
   has no target kind, target id, entry point or open/closed flag, which is why no
   report can answer "what came in on the Support line".

## Where we are genuinely ahead

Regulatory identity and address verification. Personal and business identities,
proof documents with a type taxonomy, per-country registration requirements and a
verification state on the number row. Both references push this off-product. It is
undercut only by naming — we call two unrelated things "address".

## Sources

- **Dialpad Help Center** — local mirror at `/root/dialpad-kb`, 918 articles.
  Verified live 8 Sep 2026.
- **Genesys Cloud platform API spec** — `https://api.mypurecloud.com/api/v2/docs/swagger`,
  22.9 MB, no auth, follow redirects. 2,179 paths. Retrieved 8 Sep 2026.
- **Our own source** — this repo and `/root/UCAAS/mcm-repos/default-api`.
- Plan pricing carried over from the company-structure sheet, captured 8 Sep 2026.

## What this sheet cannot tell you

- **Genesys is thinner than Dialpad here.** The spec is authoritative on objects and
  endpoints and says nothing about behaviour, and the Resource Center was not
  re-fetched for this area. Several Genesys cells read NOT DOCUMENTED for that
  reason — that is an absence of documentation, not a proven absence of a feature.
  Do not repeat those to a customer.
- **Per-number pricing on the reference side is unpublished.** "Adding local and
  toll-free numbers will incur additional fees" is the whole of it.
- **The numbers-per-line ceiling on our side is unverified.** No limit appears in the
  screens, which is not proof the switch has none.

---

## Added 20 September 2026 — the reference model, written before comparison

| File | What it is |
|---|---|
| `REFERENCE-MODEL.md` | **Start here.** A structural audit of how the reference product models phone numbers — the object, the lifecycle states, the assignment targets, why each of their screens exists, how identity/address/compliance bind, how Numbers touches every other section, porting, and the commercial model. Written deliberately *before* any comparison with our product. Ends with a vocabulary table and ten decisions for the owner. |
| `reference-number-api-schema.json` | The number-related schemas and API paths, extracted from the reference product's public OpenAPI document. This is the authoritative source for the state enum, the target-type enum and the licence ("line") types. |

### Corpus — do not re-fetch

- Help-centre mirror: `/home/ucaas/UCAAS/research/dialpad-kb/articles/` — 918
  markdown articles, retrieved 29 Aug 2026. Full index of 1,361 article titles in
  `index.txt` alongside it.
- API reference pages with the embedded OpenAPI document:
  `/home/ucaas/UCAAS/research/dialpad-api/pages/` — retrieved 20 Sep 2026.

**443 indexed articles were never mirrored, including 46 country porting guides.**
`help.dialpad.com` is behind a Cloudflare challenge as of 20 Sep 2026 — a control
fetch of an article already on disk returned the same 403, so that is host-wide
bot blocking and not evidence the pages are gone. Getting them needs a real
browser session.
