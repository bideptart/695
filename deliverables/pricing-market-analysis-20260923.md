# Where our pricing page sits against the reference — 23 Sep 2026

Prices below were read from the reference's own page and cross-checked against
two independent trackers on 23 Sep. They are facts about a competitor, not
copied text: every line of our card copy is written in our own words.

## What the reference charges

| | Essentials | Advanced | Premium |
|---|---|---|---|
| **Support** monthly | $95 | $135 | $170 |
| **Support** annual, per month | $80 | $115 | $150 |
| **Sell** monthly | $49 | $110 | $170 |
| **Sell** annual, per month | $39 | $95 | $150 |

**Their own pricing page no longer publishes any of it.** Every product now
routes to "Talk to sales"; the figures above survive only through third-party
trackers. That is the single most useful thing in this analysis, and it is an
opening: a buyer comparing the two of us can read our number in three seconds
and cannot read theirs at all.

## What we will charge

**Support (CX)** — matched to the dollar, deliberately. This ladder competes on
being the same product at the same price from a vendor that publishes the price.

| | Essentials | Advanced | Premium |
|---|---|---|---|
| Monthly | $95 | $135 | $170 |
| Annual, per month | $80 | $115 | $150 |
| Seat minimum | 3 | 3 | 5 |

**Sales dialer (SELL)** — undercuts every rung on both cycles.

| | Essentials | Advanced | Premium |
|---|---|---|---|
| Ours, monthly | **$45** | **$99** | **$155** |
| Theirs, monthly | $49 | $110 | $170 |
| Ours, annual per month | **$35** | **$85** | **$130** |
| Theirs, annual per month | $39 | $95 | $150 |
| Seat minimum | 3 | 3 | 5 |

## Where we exceed them, and it is not the price

**Minutes they meter, we include.** They bill outbound at $0.02/min and inbound
at $0.01/min on top of the seat. We include 2,000 connected minutes a seat,
pooled across the account. At their own rate that is $40 a seat of metered
calling, on a seat that already costs less than theirs.

**A phone system included in the dialer seat.** Every dialer seat carries a
Business phone Pro seat. Their dialer is bought beside Connect, not instead of
it.

**All three pacing modes are built.** Power, progressive and predictive are
live flags on the record (`campaign.access`), gated by rung the same way theirs
are. Nothing on the Sales dialer cards is aspirational — every bullet maps to a
feature our own catalogue marks `live`, not `build`.

## Two things that are honestly worse, and should be said

**We publish no quoted tier.** There is no `QUOTE` plan in the catalogue, so no
Enterprise column appears on any tab. Their ladders end on a negotiated rung and
ours stop dead at Premium. That costs us the largest deals on the page.

**Our cards cannot say "Talk to sales" while showing a price.** They do exactly
that on Advanced and Premium. Ours derive the button from `billing_model`, so a
priced plan always reads "Buy now". Matching it is a small change to `ctasFor`
plus one column on the record — a decision, not a defect.

## A merchandising question the records create

Creating the CX ladder puts **two contact-centre products side by side**:
Support at $95–$170 (matched to the reference) and our own Contact centre at
$65–$125. That is deliberate — they are separate lines because a record moved
between them changes what an existing customer is on — but a visitor sees two
tabs selling the same job at different prices. Worth a decision before these go
visible: keep both, or hide one from the pricing page while keeping its records
alive for the customers already on them.

## Deliberately not copied

Their marketing sentences, their feature-table wording, and their tier
descriptions are theirs. Matching names, prices and structure is matching facts
and is fine. Every `description` and `pricing_bullets` line in these records was
written here, and each one names a capability the record can actually back.
