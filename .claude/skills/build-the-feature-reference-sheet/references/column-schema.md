# The eighteen columns

Per-column guidance: what a good cell contains, and the failure mode the column exists to prevent.

Contents: [A Module](#a-module) · [B Feature](#b-feature) · [C Plain description](#c-plain-description) · [D How it works](#d-how-it-works) · [E Structure](#e-structure--placement) · [F Permissions](#f-permissions) · [G Live view](#g-how-performance-shows-up) · [H Reports](#h-how-it-reports) · [I Reporting mechanics](#i-reporting-mechanics) · [J Charges](#j-charges) · [K Security](#k-security) · [L API surface](#l-coding--api-surface) · [M Connected features](#m-connected-features) · [N/O Vendors](#n-and-o-reference-vendor-behaviour) · [P Industry note](#p-industry-standard-note) · [Q Sources](#q-sources) · [R Confidence](#r-confidence)

---

## A. Module
The group from the scope list, written identically on every row of the sheet so the index can group by it. Nothing more.

## B. Feature
The leaf name, as a reader would search for it. Prefer the plain term over the vendor's term, and put the vendor's term in D if it differs — "Call park" rather than "Parked calls inbox".

**Failure mode:** names so broad that two rows overlap. If you cannot say in one sentence what belongs in this row and not the next one, they are the same row.

## C. Plain description
One or two sentences, everyday language, from the point of view of somebody using it. No product vocabulary, no vendor nouns.

Good: *"Putting a call in a shared holding spot that any colleague can pick up from their own phone."*
Bad: *"Call park allows parking a call to an orbit for retrieval."*

**Why it matters:** this is the column a non-specialist reads. If C needs D to make sense, C is not doing its job.

## D. How it works
The mechanism. What triggers it, what happens in the call flow, the admin path to set it up, and the limits.

This is where verbatim quotes belong. Anything that settles a question — a cap, a timeout, a default, a warning — is worth quoting exactly rather than paraphrasing.

**Failure mode:** describing the screen instead of the behaviour. "Go to Settings > Park" is navigation; "an unretrieved parked call falls to the main-line fallback after the maximum hold time, so callers cannot be stranded" is mechanism. Include both, but never only the first.

## E. Structure / placement
Which level owns the setting — org, site, group, user, number, device — and the hierarchy path to reach it. Note where ownership is split across levels, because that is usually where the design decision lives.

**What to look for:** a master switch at one level unlocking an editor at another; a setting that exists at three levels with a precedence order; a limit that applies per-object rather than globally.

## F. Permissions
Two distinct questions, answered separately: **who can configure it**, and **who can use it**. Add any per-feature toggle, plan gate or prerequisite.

**Failure mode:** answering only the first. "Admins configure it" leaves out that using it requires being an operator of that line, which is the constraint that actually bites.

## G. How performance shows up
The live/real-time view: which screen, the exact metric name, its unit, and the refresh rate.

Most features have no live view. Say `NOT DOCUMENTED` — that is a real and repeated finding, not a gap in your research. If a refresh interval is never published, say so; specifying a wallboard against an unpublished refresh rate is how projects get hurt.

## H. How it reports
The historical report that contains it, the **exact field or column names**, and the KPI definitions.

Field names are what makes this column useful: someone building a query needs `date_queued`, `queued_duration`, `time_to_answer` — not "queue metrics are available". Where the vendor publishes a formula, quote it.

**Failure mode:** naming the report without naming the fields.

## I. Reporting mechanics
Retention window, export formats, whether a reporting API exists, and granularity (per call / per agent / per interval).

Include latency and expiry, which are the things that surprise people: data available only after four hours, exports excluding the last twenty-four hours, download links expiring after seventy-two.

## J. Charges
Plan inclusion, add-on price, per-unit rate, overage rate. **Exact quote, plus source, plus capture date.**

Three sources, and you need all three:
- The help centre's plan-comparison article → inclusion markers, rarely money
- The live pricing page → per-seat prices and plan matrices
- The rates page → per-minute and per-message metering

Distinguish *wholly* undocumented from *partly* undocumented (a price exists but one figure is unpublished). The partial case is extremely common and is worth counting separately in the summary — it is usually the real story.

**Never carry a competitor's price into your own product.** It is evidence about the market, not a number to copy.

## K. Security
Transport and media encryption, data residency, retention controls, compliance certifications, and the fraud or abuse controls tied to *this* feature.

The last part is what makes the column worth having. A platform-wide baseline can be shared across rows via `_shared.py`; what differs per row is the feature-specific control — a capability that ships disabled because it is a toll-fraud surface, a consent greeting, a published default password, a spend cap.

## L. Coding / API surface
Endpoints as method + path with the operation id, event and webhook names, config object names, SDK modules. Per vendor.

Specs make this cheap and precise, so there is no excuse for vagueness here. Where an operation declares its required permission, include it — that is often the most informative fact in the row.

**Say when there is no API.** "No porting endpoint in either spec" is a finding about how both vendors treat porting.

## M. Connected features
What this depends on and what it feeds. Keep it short — this column exists so a reader can trace a change through the system, not to restate the row.

## N and O. Reference vendor behaviour
How each reference vendor does **this specific thing**, in one to three lines, with a source.

Resist the urge to summarise the vendor's whole product. The value is the narrow comparison: same feature, their model, one difference the reader can act on.

Where a vendor genuinely has no equivalent, say `NOT DOCUMENTED` and say what you searched. An absent feature at the enterprise reference is as informative as a present one.

## P. Industry-standard note
The common pattern across vendors, and **where each diverges**.

This is the analysis column and the one that justifies the whole exercise. A useful P cell does three things: states the norm, names the divergence, and says what the divergence costs.

Good: *"Named multi-dimensional skills with proficiency are the enterprise standard. A single scalar rating cannot express 'Spanish AND billing', cannot degrade requirements as a call ages, and produces no skill-level reporting."*
Bad: *"Both vendors support skills-based routing."*

Be even-handed. If the product you are benchmarking is ahead, say so with the same specificity.

## Q. Sources
Every citation supporting the row, separated by ` | `. Article title + URL, or `operationId` / definition name, or page URL + capture date.

Write it as you fill each cell, never afterwards.

## R. Confidence
High / Medium / Low, **plus what is still unknown**. The second half is the point.

The honest shape is usually mixed: *"High for Dialpad behaviour. Low for Genesys — nothing found in the machine-readable sources."* A bare "Medium" tells the reader nothing about which half to distrust.

Use this column to carry contradictions forward: *"Ambiguity flagged: two sources disagree on the plan gate; both quoted."*
