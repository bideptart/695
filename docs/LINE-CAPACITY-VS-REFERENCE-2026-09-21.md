# How the reference product shares and caps outbound lines — and what that means for our two open decisions

**21 September 2026.** Research note, written to settle two questions the auditor
raised and the owner asked to decide *as the reference product does it*, not by
my judgement.

**Source: the reference platform's live public API specification**, fetched
today — 22,968,777 bytes, 2,186 paths, 4,944 definitions, no authentication
needed. The extract is in
`campaign-feature-reference/_research/genesys-line-capacity-20260921.txt`, so
every quotation below can be re-read. Their help site renders nothing to an
automated fetch, so the specification is the source — it is exact about
structure and silent about guidance.

**Rival names belong in research notes only, never in product text, code
comments, branch names or commit messages.**

---

## Question 1 — when one company runs several campaigns, how are lines shared?

### What they do

Lines are a property of the **telephony tier** (their "Edge Group or Site"), not
of the customer's plan. Four mechanisms sit on top of that pool:

| Mechanism | Field | What it says |
|---|---|---|
| **A ratio, not a number** | `OutboundSettings.maxLineUtilization` | *"The maximum percentage of lines that should be used for Outbound, expressed as a decimal in the range [0.0, 1.0]"* |
| The same, per site | `CampaignOutboundLinesDistribution.maxLineUtilization` | *"Maximum ratio of dialer calls to Campaign's Edge Group or Site capacity"* |
| **Reservation** | `.reservedLines`, `.campaignsWithReservedLines` | A campaign can hold a guaranteed number of lines |
| **Weighted sharing of the rest** | `DynamicLineBalancingSettings` | `enabled` — *"this campaign is subject of dynamic line balancing"*; `relativeWeight` — *"Relative weight of this campaign in dynamic line balancing"* |

And the figure a supervisor reads:
`CampaignLinesUtilization { assignedOutboundLines, totalAvailableOutboundLines }`
— **assigned of total available**, per campaign, exposed at
`GET /api/v2/outbound/campaigns/{campaignId}/linedistribution`.

Note what is **absent**: there is no first-come-first-served. Every line a
campaign holds is either **reserved** to it or **allocated to it by weight**.

### What we built

`patch_company_total_lines.py` takes an **absolute number** typed by an admin,
and whichever campaign ticks first takes what is free. It protects inbound —
which is the important half — but it is not how they share.

### The three differences that matter

1. **Ratio versus absolute.** Theirs is a *percentage of the switch's real
   capacity*. Ours is a number an admin guesses. A percentage cannot be set
   wrong in the dangerous direction; a guessed absolute can.
2. **No fairness rule.** They reserve, then share the remainder by weight. We
   have neither, so a busy campaign crowds out a quiet one — exactly the gap the
   auditor named.
3. **A denominator we do not have.** To express a percentage we need a number
   for *total lines available*. Theirs comes from the trunk. **Ours is
   unmeasured** — it is the DIDWW account-level capacity group I flagged on
   day one and nobody has checked since. Campaign calls bypass the switch's
   licence limit, so nothing in our platform currently knows this number.

---

## Question 2 — how do they stop a stolen password opening unlimited outbound calls?

### What they do: not what we built

Searched every one of the 4,944 definitions for a per-user, per-station or
per-licence outbound concurrency cap. **There is none.** What exists instead:

| Field | What it says |
|---|---|
| `OrganizationCallMetrics.maxCallCapacity` | *"The maximum number of concurrent calls allowed in the organization"* |
| `.concurrentCallCount` | *"The current number of concurrent calls in the organization"* |
| `.usage` | *"The current usage percentage of the organization's call capacity"* |
| `.autoScalingTriggerPercentage`, `.autoScaleInProgress` | the ceiling **scales up automatically** as the organisation approaches it |

So their model is **one organisation-wide ceiling covering all calls, measured
live, and elastic** — not a per-person cap.

The only per-person limit they have is about workload, not fraud:
`UtilizationResponse.maxInboundCalls` and the per-media utilization map — *how
many interactions one agent may hold at once*, which is the thing that stops an
agent getting a call, two chats and an email together.

### What we built

`patch_outbound_channel_limit.py` gives each company **two outbound legs per
licence, plus two**, in its own counter. There is no counterpart to this in the
reference product.

### The honest reading

Copying them here is **not** straightforwardly the right answer, and I want to
say why rather than hide it:

- Their ceiling is elastic because they own the media tier and can scale it.
  **Ours cannot scale** — it is a fixed carrier capacity we have not measured.
- Their ceiling protects *the platform*. It does nothing for *one customer* whose
  password was stolen: that customer can consume the whole organisation's
  capacity before anything trips.
- Our platform is multi-tenant on one switch, so one tenant's runaway is every
  other tenant's outage. Their per-organisation ceiling **is** our per-company
  ceiling, structurally.

So the closest honest translation of their design onto our platform is:
**a per-company ceiling on all concurrent calls, with the live count visible** —
which is what we built, minus the "two per licence" arithmetic, which is ours
and has no source.

---

## What I recommend

**On question 1 — adopt their model, in this order:**

1. **Get the denominator first.** Ask DIDWW what our account-level concurrent-call
   capacity is. Until that number exists, a percentage has nothing to be a
   percentage *of*, and every ceiling we set is a guess. **This is the same
   question left open on day one and it now blocks doing this properly.**
2. **Keep the absolute number as the interim**, because it is built, tested and
   safe — but label it plainly as an interim, and hold a percentage as the
   target once the carrier answers.
3. **Add the fairness model now, because it needs no new number:** a campaign
   may *reserve* lines, and campaigns that do not reserve share what is left by
   *relative weight*. That is exactly their two mechanisms and it closes the
   auditor's finding.
4. **Change the board figure to match theirs** — *assigned of total available*,
   not *in use of ceiling*.

**On question 2 — keep the shape, drop my invented arithmetic:**

- Their per-organisation ceiling maps onto our per-company ceiling. Keep it.
- **"Two per licence, plus two" has no basis in their design and I should not
  have invented it.** Replace it with one number the owner sets per company,
  defaulting to off, plus the live count on screen — which is their
  `concurrentCallCount` against `maxCallCapacity`.
- Add the piece we are missing that they do have: **the live figure and a usage
  percentage**, so somebody can see a runaway before a customer reports it.

**What I am NOT recommending:** copying their elastic auto-scaling. We cannot
scale a fixed carrier account, and pretending otherwise would be a control that
reports success and does nothing.

---

## What this changes about work already done

| Item | Status | What changes |
|---|---|---|
| `patch_company_total_lines.py` | Audited SAFE, not deployed | Keep as the interim absolute. **Add reservation + relative weight.** |
| `patch_outbound_channel_limit.py` | Fixed after audit, not deployed | **Hold.** The two-per-licence arithmetic is mine, not theirs. Replace with an owner-set number and a visible live count |
| The board figure | Built | Reword to *assigned of total available* |
| The abandon denominator | **Already right** | We built a choice of *all calls* or *answered*; their `complianceAbandonRateDenominator` is the same enum, `ALL_CALLS \| CALLS_THAT_REACHED_QUEUE`. Independent agreement, by accident |

**Nothing here is CONFIRMED.** It is a reading of a specification, not of a
running system, and no live system was touched to produce it.
