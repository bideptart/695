# Performance, Reporting & Billing — findings

Companion to `performance-reporting-billing-reference.xlsx` (18 sheets, 515 rows).
All prices and pages captured **2026-09-08**. Vendor names appear here and in workbook
columns N/O/P/Q/S only — never in product copy, UI text or commit messages.

---

## Counts

| | |
|---|---|
| Area rows (13 sheets, columns A–T) | **178** |
| KPI dictionary | 28 metrics |
| Report catalog (every canned report, all three vendors) | **242** |
| Billing & rate card | 27 chargeable lines |
| Real-time monitoring spec | 16 elements |
| **Total rows** | **515** |
| Cells marked NOT DOCUMENTED / NOT PUBLISHED | ~180 (shaded amber) |
| Named add-ons across the three vendors with **no published price** | **~25** |
| Documents mirrored | Genesys 889 · Dialpad 918 · Five9 1,065 |

---

## The 10+ KPIs where the three vendors use different formulas

Ranked by how much the difference changes a decision.

**1. Service Level — the largest divergence in the workbook.**
Five9 fixes the denominator: `A / (A+B) × 100` where `A+B` = answered + abandons over the
minimum. Genesys makes it **three independent switches** (include flowouts / short
abandons / abandons), so *two Genesys tenants can report different service levels off
identical traffic*. Dialpad alone restricts to **open hours** — a Dialpad SL is not
comparable with the other two at all. Defaults differ too: Five9 20s, Dialpad 60s,
Genesys per-queue. ICMI's canonical formula credits abandons **inside** the target, which
none of the three does.

**2. Occupancy — a category error waiting to happen.**
Five9's Occupancy is a **duration** (`LOGIN TIME − READY TIME`), not a percentage. Putting
it next to a Genesys occupancy % is meaningless. Four sources, four denominators: Genesys
uses on-queue time only; Dialpad adds wrap-up to the numerator *and counts occupancy
earned in other contact centres*; ICMI is workload-based
(`volume × AHT / (agents × 1,800)`); RingCentral uses the whole login session.

**3. AHT.** Genesys alone adds outbound **dialing and contacting time**, inflating campaign
AHT. Five9 folds **park and consult** into talk time, so a warm-transfer consult is inside
Five9's AHT and outside Dialpad's. Dialpad's published formula is arithmetically loose as
written.

**4. Agent attribution — a straight contradiction.** Five9 credits the **last** agent
(*"the final agent handling the interaction gets the credit"*); Genesys credits the
**first** (*"Answered increments when the agent is the first to connect"*). On a
transferred call the two platforms attribute the same interaction to different people.

**5. Average Talk Time.** Five9's default "Talk Time" **includes hold, park and consult** —
it is closer to what the others call handle time. Use `TALK TIME LESS HOLD AND PARK`.
Genesys is internally inconsistent: its glossary divides by talk **segments**, its column
reference by **interactions**.

**6. Abandon Rate.** Genesys ships raw and short-excluded as separate columns. Five9 bakes
the short-abandon exclusion into the per-call boolean, so the raw rate is unavailable.
Dialpad splits abandoned from **missed** on whether any agent was rung — a distinction the
others do not make, and the one most likely to make its abandon rate look lower.

**7. Short-abandon threshold.** Three defaults, three blast radii: Five9 5s (excludes the
call from statistics **entirely**), Dialpad 10s (service level only), Genesys configurable
and optional per calculation.

**8. Average Hold Time.** Genesys divides by interaction **segments**, Five9 by **calls
with talk time** — on a call with three holds they report different averages for the same
call. Dialpad does not report hold time at all. Watch the abbreviation: Genesys's glossary
uses "AHT" to mean Average **Hold** Time.

**9. Transfer Rate.** Five9 counts an ordinary **skill-queue-to-agent delivery** as a
transfer in the ACD Queue report, so a naive rate approaches 100%. Dialpad only reports
transfers that went **unanswered**. Nobody ships a canonical single transfer rate.

**10. Connect Rate.** Genesys ships **two** metrics under near-identical names with
different denominators — the campaign tile divides by *calls dialed*, the performance
column by *campaign attempts*.

**11. Dialer abandon rate.** Five9 publishes the arithmetic, the window (rolling 30 days
US / 24 hours UK), the 3% regulatory ceiling and — unusually candidly — how a misconfigured
IVR script under-reports it. Genesys splits customer-caused (True) from system-caused
(Compliance), so **neither Genesys number alone is the regulatory one**. Dialpad's dialer
reports no abandon rate at all.

**12. MOS.** Genesys **computes** it from RTP and reports the *minimum* per call. Dialpad
**surveys** it — a 1-to-5 star user rating on calls someone bothered to rate, with a
coverage problem Dialpad concedes (*"train your team(s) to rate calls on a regular
basis"*). Five9 does not report MOS. Both vendors say "MOS"; they are not comparable.

**13. List Penetration.** Genesys divides by records with **callable** numbers (excluding
DNC, wrap-up-mapped and attempt-limited); Five9 by list records outright. Five9 also uses
the same phrase for a **dialing mode**, so the term is ambiguous inside one product.

---

## Every feature that costs extra and isn't obvious from the plan name

**The one that changes a buying decision most:** Dialpad **meters domestic minutes on its
contact-centre seats** — `$0.01/min inbound, $0.02/min outbound` — while giving its UC
seats unlimited domestic calling. A 100-agent centre at 6-minute calls, 40 calls/agent/day
is roughly 480,000 inbound minutes a month ≈ **$4,800 on top of the seat price**. Anyone
comparing $80/seat Dialpad Support against an inclusive-minutes competitor is not comparing
like with like.

Others worth naming:

- **Toll-free is chargeable on every plan at every vendor**, and Dialpad rounds to the
  **whole minute**: a 62-second call bills as 2 minutes. On a line taking 20,000 calls
  averaging 90 seconds that is 40,000 billed minutes instead of 30,000 — the rounding
  costs a third of the line. Genesys rates in **6-second increments** by contrast.
- **Five9's WEM is named-basis against concurrent VCC seats.** A 250-person three-shift
  centre buying 100 concurrent seats still needs **250 named WEM seats**. This is the most
  likely source of an unexpected invoice line found anywhere in the exercise.
- **Dialpad charges for inbound SMS** on Support and Sell seats ($0.008 both directions),
  and a single emoji cuts the segment page from 160 characters to **63**, nearly tripling
  the segment count of a message. Genesys is 4× cheaper per message at list ($0.002) and
  is the only vendor to publish the MMS **per-image** counting rule.
- **Genesys meters IVR minutes and API requests** — neither of which most buyers expect.
  IVR at $0.01/min with in-queue flows explicitly excluded; API at $0.0001/request with a
  110,000-request-per-seat allowance.
- **Dialpad's E911 Regulatory Recovery Fee is $0.99 per user per month**, on *every line
  able to place outbound calls* — so common-area phones and room devices attract it too —
  and annual accounts pay **12 months up front**. Plus a per-user monthly Compliance and
  Administrative Cost Recovery Fee, USF, TRS and state/local taxes.
- **Porting fees are real and large.** Dialpad publishes the table: Belgium toll-free
  **$121.50 per request**, Austria $33.50 + $25.50–$47.00 per number, Peru up to **$58.00
  per number**, against $0.00 for Canada. Lead times 3–45 business days. Neither other
  vendor publishes anything.
- **Dialpad's 45-day access window.** On Essentials and Advanced, data you are *paying to
  store* becomes unreachable after 45 days unless you buy more. Premium gets a year.
- **Cancelling Dialpad BI deletes your work**: *"all existing saved/scheduled reports will
  be removed from the system."*
- **Dialpad gates the scorecard dispute workflow** behind Premium **and** the Scorecard
  add-on — the ability to *contest* a quality score is a paid feature.
- **Five9 charges a processing fee for card payment** and requires an email to Collections
  to set it up.
- **Genesys sells wallboard accounts as a separate, cheaper licence class** — the only
  vendor to recognise that a screen on a wall is not a supervisor seat.

### Two contradictions inside Genesys's own current documentation

Both articles are live and neither is marked superseded. Do not reconcile them; quote
whichever applies and raise it before signing.

| Capability | Fair use policy | Resource-usage-on-your-invoice |
|---|---|---|
| Recording / data storage | **$0.25 / GB / month** | **$0.0030 / GB / day** (≈ $0.09/GB/month) |
| Voice transcription / STT | **$0.01 / minute** | **$0.0060 / minute** |
| BYOC minutes | $0.00120 / minute | $0.00120 / minute ✓ agrees |

---

## Where each vendor is genuinely ahead

An honest comparison finds strengths, not only gaps.

**Genesys** — best data model by a wide margin (one conversation record with a nested
participant/session/segment tree); the only vendor with **customer-managed encryption
keys**, **read-access audit on recordings**, **async bulk query jobs**, a **customer SQL
warehouse**, **per-stream packet counters and R-factor**, and **21-day self-service SIP
traces**. And — despite publishing no seat prices — **by far the most transparent usage
pricing of the three**: seven metered capabilities, nine currencies, worked examples,
invoice line codes, and a link to the fair-use policy printed on the invoice *"so that you
can verify your charges at any time"*.

**Dialpad** — the best **published commercial documentation**: a full public rate card, a
per-country porting fee and lead-time table, a complete tax-and-fee taxonomy with a
rationale for each fee, a published credit drawdown order, and a published refund policy
including a 3-day mistake window. Operationally, its **all-party-consent exception list**
(suppress recording by destination area code) is the single best control found in the
whole exercise, and its **outcome-based AI billing** — *"A conversation is billable only
when the AI retrieves information or executes a real action"* — is the model most likely
to become the market norm.

**Five9** — owns three categories outright: **contact-list analytics** (List Penetration,
List Dial Attempts, Unreachable List Record Reasons — nobody else measures the list as an
asset), **cost inside the reporting product** (Outbound Campaign Costs, Inbound Toll-Free
Cost, with `Bill time (rounded)` as a data source), and **conversation-dynamics alerting**
(Dead Air, Over Talk, Sentiment, Total Hold Time — the future of QM, shipped). Also the
only **retained concurrency peaks report**, the deepest **IVR path reporting** (18
reports), and **Voice Insights Number Health** for caller-ID reputation.

---

## Gaps against our current platform

Grouped by what it takes to close them.

### Wrong today — fix in the reporting code

- **AHT is wrong.** `src/pages/performance/reports/builders.ts` averages talk seconds
  only — no hold, no ACW. It is Average Talk Time wearing the AHT label, and it is the
  most misleading number on our performance screen.
- **Service level target (20s) and short-abandon threshold (5s) are hardcoded constants.**
  The values are defensible; the hardcoding is the gap. Both must be per-queue settings,
  stated on the report footer.
- **The Offered identity does not close.** `summarise()` emits offered / counted / handled
  / abandoned but carries no flow-out bucket, so `Offered = Answered + Abandoned +
  Flow-out` cannot be reconciled.
- **The 2026-09-07 CDR direction backfill is an unannounced restatement.** 169 rows across
  8 tenant databases were rewritten and 99 reclassified away from "Missed". Nobody
  restates silently — date the change, keep the old definition documented, and mark the
  affected periods on the report **before this week's numbers are read**. (Tracked as O-6
  in `/root/AGENT-SYNC/CAMPAIGN-SYNC.md`.)

### Prerequisite builds — nothing downstream works without them

- **No agent state timeline.** Occupancy, utilisation, adherence, not-responding % and
  every agent-state report depend on it, and none of it can be backfilled. This is the
  single highest-leverage build in the workbook.
- **No ACW state.** We have dispositions but no timed wrap-up state, so AHT cannot be
  correct even after the code fix above.
- **No interaction layer above the leg-shaped CDR.**
- **No disposition read-back endpoint.** Our catalog already says so honestly
  (*"Queue dispositions can be saved but the platform exposes no endpoint to read them
  back in aggregate"*). That endpoint unlocks RPC, conversion rate and outcome reporting.

### Cheap wins, high value

- **Spend alerts at 50/80/100% of any allowance or cap.** *None of the three vendors ships
  this*, despite all three shipping the "Used %" an alert would fire on. Highest
  value-to-effort item in the billing half.
- **Destination blocking, default-deny on high-cost and satellite prefixes.** A routing
  table change, not a product build. Only Dialpad publishes anything comparable.
- **Per-call codec, packet counters and one-way-audio detection.** Every serious voice
  incident on our own platform — one-way audio, MEDIA_TIMEOUT at 120s, carrier codec-less
  answers, RTP bound to loopback — was diagnosed by hand from exactly this data. *Nobody
  ships one-way-audio detection*; the counters make it derivable.
- **Number Inventory report** (count by type, country, assignment state, last used).
  Unassigned numbers still billing is the most common avoidable line on a telecom invoice.
- **Per-outbound-number answer rate and 30-day trend**, with an alert on a sharp drop —
  the usual first sign of a number being flagged as spam. Buildable off the CDR we have.
- **Concurrent-call peak at 1-minute resolution**, with the 95th percentile beside the
  maximum. Trunk-sizing evidence as well as a billing counter.

### Live risks this research sharpens

- **Auto-recharge has no cap.** Ours loops per user rather than per company, in parallel,
  every two minutes, with no idempotency key. Dialpad's published version fires below $5
  with no published ceiling either — the difference is that ours has more ways to fire.
  Needs a hard daily cap, a minimum interval and an idempotency key per attempt.
- **No dunning.** A platform that sends no notice and then locks everyone out is the worst
  version of Area 10, row 9.
- **The 3% dialer clamp exists but the counters must survive a restart** — if the window
  resets, the clamp is fiction — and the campaign console that makes the rate and the
  ceiling visible together does not exist yet.

---

## What this workbook cannot tell you

- **Genesys API rate limits are NOT VERIFIED.** The pages exist at
  `developer.genesys.cloud/platform/api/rate-limits` and `.../organization/limits` but
  render entirely client-side and returned a 958-byte empty shell to every fetch. Confirm
  from a logged-in developer-centre session before relying on them.
- **Dialpad per-country call rates were not captured** — the table renders client-side.
  The structural rates (domestic, SMS, toll-free) were.
- **~25 named add-ons have no published price** anywhere. Every comparison in the workbook
  therefore stops at the base seat.
- **Absence of documentation is not absence of a feature.** Where a cell says NOT
  DOCUMENTED, it means the vendor's public material is silent — safe to say internally,
  not safe to repeat to a customer as "they can't do this". This matters most in
  Area 12: Genesys and Five9 may well operate carrier-side fraud controls they simply do
  not describe.

---

## Reproducing the research

| Source | How | Where |
|---|---|---|
| Genesys Resource Center | `help.mypurecloud.com/wp-json/wp/v2/glossary` and `/articles` — the SPA renders nothing, the WordPress REST API behind it is **open** | `/root/research/perf-reporting-billing/genesys/rc/` (889 docs) |
| Genesys API | `api.mypurecloud.com/api/v2/docs/swagger` (22.9 MB, 2,179 paths) | `.../genesys/swagger.json` |
| Genesys rates | Fair use policy article, modified 2026-08-31 | `.../genesys-published-rates-2026-09-08.md` |
| Dialpad KB | Existing mirror | `/root/dialpad-kb` (918 articles) |
| Dialpad prices | `dialpad.com/pricing/` + `dialpad.com/rates/` | `.../dialpad/rates-capture-2026-09-08.md` |
| Five9 docs | `documentation.five9.com` is a Zoomin shell; **`documentation-be.five9.com` serves rendered HTML** and has an open `/api/search` | `/root/research/perf-reporting-billing/five9/docs/` (1,065 docs) |
| Five9 prices | `five9.com/pricing` | `.../five9/pricing-capture-2026-09-08.md` |
| Industry tie-breaker | ICMI Guide To Contact Center Metrics, 1st ed. (COPC's glossary pages are empty — *"Coming Soon"*) | `.../industry/icmi-metrics-guide.txt` |
