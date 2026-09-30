# Campaign feature reference — summary

Internal research. Vendor names are confined to this research set and must never reach product or UI copy.

**Deliverables**
- `campaign-feature-reference.xlsx` — 14 worksheets, columns A–S, 100 rows
- `dialer-modes-explained.md` — dialer modes, pacing logic, vendor naming table
- `blended-inbound-on-outbound.md` — the three blended scenarios, side by side
- `_data/` — per-area source data (`area01`…`area14`), rebuilt with `python3 build_workbook.py`
- `_research/` — retrieved source material

**Sources** (all retrieved 2026-09-08)
- **Dialpad** — 918-article Help Center mirror at `/root/dialpad-kb`, plus live pricing and rates pages. The outbound product is **Dialpad Dialer** (`dialer.dialpad.com`), with **AutoReach** as a separate partner integration. Dialpad is the pricing source per the brief.
- **Five9** — *Campaign Administrator's Guide*, June 2026 edition, 163 pages (`documentation-be.five9.com`), plus the public pricing and blended-contact-centre pages. This guide is the single richest source in the set.
- **Genesys Cloud** — public Platform API swagger (22.9 MB, 2,179 paths; 110 outbound paths). `help.genesys.cloud` and `developer.genesys.cloud` both return empty JS shells to any fetch, so all Genesys cells are sourced from the machine-readable swagger, as the brief directs.
- **Dialpad Platform API** — the published OpenAPI document (152 paths) was inspected in full for dialer resources.

---

## Coverage

| | Count |
|---|---|
| Rows documented | **100** across 14 areas |
| Confidence: High (dominant) | 97 rows |
| Confidence: Medium/Medium-High leading | 3 rows |
| Rows where a **Dialpad** charge is undocumented | **24** |
| Rows where a **Five9** charge is not published | **90** |
| Rows with a concrete Dialpad price or inclusion statement | 59 |

Per-area row counts: Dialer modes 6 · Pacing 7 · AMD 6 · List management 10 · Retry & callback 7 ·
Caller ID 5 · Compliance 11 · Agent experience 7 · Inbound 10 · Blended 5 · Lifecycle 6 · Reporting 7 ·
Integrations 5 · Charges 8.

**On the charge gaps.** The 24 undocumented Dialpad charges are almost all cases where *the feature does not
exist in Dialpad*, so no charge attaches — predictive pacing, abandon caps, list penetration modes, multi-day
retry strategies, campaign sequences, litigator scrubbing. Where a Dialpad feature does exist, its price or
plan inclusion is usually published. Five9 is the reverse: capability is documented in depth, price almost
never — it publishes only two of five bundles (Digital $119, Core $159 monthly per seat) and no usage rates.

---

## The 10 biggest differences

1. **Dialpad has no predictive or power mode; Five9 and Genesys have both.** Dialpad's Dialer is explicitly "a progressive outbound dialer". Preview and power are reachable only through the AutoReach partner, in a separate UI. Genesys exposes all six modes as one enum: `agentless, preview, power, predictive, progressive, external`.

2. **Only the two contact-centre vendors have an abandon-rate cap at all.** Five9 defaults to FCC/FTC compliance (3% or less over 30-day periods; Ofcom 24 hours) and throttles pacing automatically. Genesys requires `abandonRate` on power and predictive campaigns. Dialpad documents no abandon target, cap, throttle *or metric* — coherent for a progressive-only dialer, but it means the number is neither bounded nor measured.

3. **Abandon rate is not comparable between vendors.** Five9 fixes a 30-day (US) / 24-hour (UK) window and excludes custom dispositions; Genesys makes the denominator configurable (`ALL_CALLS` or `CALLS_THAT_REACHED_QUEUE`). Two vendors' "3%" are not the same 3%. Always record window and denominator with the figure.

4. **Automatic inbound-driven throttling — the thing that makes blending safe — exists on two of three.** Five9 sells it as **Active Blending**; Genesys composes it from campaign rules plus an org-wide `maxLineUtilization` cap protecting inbound capacity. On Dialpad, pausing for an inbound spike is a manual action.

5. **Only Five9 models jurisdiction-specific calling rules.** State Dialing Rules with `[Any]`-state holiday and night-time restrictions, most-restrictive-wins arbitration, no bypass via training mode, and stricter treatment of manual calls. Genesys has timezone-anchored callable windows but no state or holiday layer; Dialpad has day-and-hour windows only.

6. **Only Genesys integrates external DNC and litigator scrubbing natively.** `dncSourceType` enumerates `rds, rds_custom, dnc.com, gryphon`, configured with the customer's own credentials and consulted at dial time. National DNC and litigator screening are an integration project on the other two.

7. **Attempt-limit scope differs, and it matters legally.** Genesys attaches attempt limits to the *contact list* with a timezone-anchored reset period, so caps survive across campaigns. Five9 counts per campaign — "each campaign stores its dial history" — so running one list through two campaigns doubles the attempts a person receives without breaching either cap. Dialpad caps per campaign (1–15) *and* documents cross-campaign per-number limits plus company-level penetration.

8. **Consent capture is the shared gap — none of the three models it.** No consent object, field, timestamp or provenance record appears in any of the three. The best available pattern is Genesys's `dataActionCondition`, which lets a precall rule verify consent in the system of record at dial time rather than trusting an imported flag. Five9's answer is architectural: where consent is absent, TCPA manual-touch removes auto-dial capability entirely.

9. **Dialpad's public API has no dialer.** Its help centre references list creation and analytics "and API", but the published Platform API document (152 paths, inspected in full) contains no dialer, campaign, lead, powerdialer or DNC resource — only `/api/v2/contacts`. Genesys exposes 110 outbound paths covering every object in this reference. Dialer automation on Dialpad cannot be designed against published contracts.

10. **The UCaaS vendor leads on three things, which is worth saying plainly.** Dialpad has the best **callback fulfilment reporting** of the three (requested / attempted / unattempted / average callback time, and a split between *agent missed* and *customer missed* — the metric that assigns responsibility, which neither contact-centre vendor publishes); the best **retention governance** (retention separated from access, with an inheriting policy hierarchy); and the only fully documented **local presence** implementation, including LATA fallback and return-call routing to the originating agent.

---

## Cross-cutting findings worth acting on

- **Five9's recording is provisioned, not configured.** Recording ports scale per seat — "an account with five seats has one recording port... if ten agents are taking calls at the same time, 20% of the calls are recorded." "We record all calls" is a purchase on Five9, not a checkbox. Verify coverage explicitly.
- **A Dialpad Dialer seat does not include its own minutes.** The Dialer requires Sell Premium ($150/user/month annual, $170 monthly) *plus* metered outbound at $0.02/min in the US and Canada — the unlimited-calling benefit applies to Connect seats, not Sell. Add the $0.99 per-line e911 fee, which scales with headcount and is invisible in seat-price comparisons.
- **Five9 includes the dialer in its entry published bundle.** Both Digital ($119) and Core ($159) list Dialer and Blended Inbound/Outbound as Essential Functionality. Any cost comparison must be built from a full basket — seat, add-ons, minutes and fees — not headline seat prices.
- **No vendor gives you a compliance report you could hand a regulator.** All three provide deferral and abandon counts, which evidence the system working; none produces proof that no call was placed outside a permitted window.
- **Five9's Current Action vocabulary is the best operational language found.** Six named reasons a campaign is not dialing — Dialing; Waiting for available agents; Waiting for numbers; Waiting for resources; Outbound calls are not allowed; Out of numbers. The distinction it encodes, between a campaign that is *broken* and one that is *correctly refusing to dial*, is one neither of the others makes explicit.

---

## Known limits of this research

- **Genesys narrative documentation was unreachable.** Both `help.genesys.cloud` and `developer.genesys.cloud` render nothing to a fetch. Genesys cells therefore describe what the API schema proves, which is precise about structure and silent about UI, guidance and recommended practice. Where a Genesys row reads NOT DOCUMENTED, it means *not in the outbound API* — several such capabilities (recording consent, voicemail, in-queue announcements, agent-level reporting) certainly exist in adjacent Genesys domains outside this sheet's scope.
- **Five9's API reference could not be retrieved** — its documentation portal serves a client-rendered shell. Five9 API cells cite the Config Web Services API as referenced in the campaign guide, without endpoint-level detail.
- **Five9 inbound detail is thinner than outbound**, because the Campaign Administrator's Guide is an outbound-weighted document. Area 9 is correspondingly Dialpad-led, as the brief intended.
- **Add-on prices are genuinely unpublished** for Dialpad voicemail drop, Local Presence bundles, in-queue callback and extended retention. These are recorded as NOT PUBLISHED rather than estimated.
