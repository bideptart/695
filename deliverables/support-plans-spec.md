# The Support ladder — the three records to create

Settled 19 September 2026. Field names verified against a live record from
`GET https://api2.mycountrymobile.com/api/plan/list`, not written from memory.

The tab itself is already in the code (`product_line` **`CX`**, shown as
**Support**, ordered before Contact centre). It does not appear on the pricing
page until these three records exist: `visibleProducts()` only lists a product
that has at least one visible plan. Nothing here is live yet.

---

## The prices

Matched to the reference product, to the dollar. `original_price` is the list
price for that cycle; `discount_price` is what is actually charged when
`discount_enabled` is true. The pricing page prints the discounted figure and
works the saving out from it.

| | Essentials | Advanced | Premium |
|---|---|---|---|
| Monthly, per seat | **$95** | **$135** | **$170** |
| Annual, per seat per month | **$80** | **$115** | **$150** |
| `cost` MONTHLY `original_price` | 95 | 135 | 170 |
| `cost` YEARLY `original_price` | 1140 | 1620 | 2040 |
| `cost` YEARLY `discount_price` | **960** | **1380** | **1800** |
| `cost` YEARLY `discount_enabled` | true | true | true |
| `cost` QUARTERLY `original_price` | 285 | 405 | 510 |
| `cost` SIX_MONTH `original_price` | 570 | 810 | 1020 |

The reference sells only monthly and annual. Quarterly and six-month are listed
at the undiscounted multiple so the two cycles our checkout offers are not
cheaper than the year — a record whose year costs more than four quarters makes
the card print "Let's talk" instead of a number.

## The identity fields

| Field | Essentials | Advanced | Premium |
|---|---|---|---|
| `plan_name` | Support Essentials | Support Advanced | Support Premium |
| `product_line` | `CX` | `CX` | `CX` |
| `tier` | Essentials | Advanced | Premium |
| `tier_rank` | 1 | 2 | 3 |
| `billing_model` | PER_SEAT | PER_SEAT | PER_SEAT |
| `min_seats` | 1 | 1 | 1 |
| `show_on_pricing` | 1 | 1 | 1 |
| `is_popular` | 0 | **1** | 0 |
| `sort_order` | 0 | 0 | 0 |
| `status` | A | A | A |
| `is_trial` / `trial_period` | 1 / 14 | 0 / 0 | 0 / 0 |
| `trial_requires_card` | Y | N | N |

**`min_seats` is a judgement call.** The reference publishes no seat minimum for
this product, unlike its phone plans, so 1 is the honest reading of "identical".
Our own Contact centre uses 3/3/5. Say the word and I will change it.

## Allowances

Copy them from the matching Contact centre record, so the meter behaves the same
on both ladders. The reference publishes none of this except its 250 messages a
user, so there is nothing to match here.

| Field | Essentials | Advanced | Premium |
|---|---|---|---|
| `free_calls` | 999999999 | 999999999 | 999999999 |
| `free_sms` | 500 | 1000 | 2000 |
| `free_outbound_mms` | 100 | 200 | 400 |
| `free_storage` | 10.00 | 20.00 | 50.00 |
| `ai_call_free_minutes` / `ai_message_free_reply` | 0 | 0 | 0 |
| `ai_call_rate` / `ai_message_rate` | 0.250 / 0.020 | same | same |
| `per_gb_price` | 0.50 | 0.50 | 0.50 |
| `licenses` | 500 | 500 | 500 |
| `did_count` / `did_number_type` | 1 / ["Local"] | same | same |

Carry `call_countries`, `sms_countries`, `did_countries` and the four rate-card
uuids across unchanged from the Contact centre records. **Check the country list
twice**: "unlimited calling" becomes "unlimited to anywhere" the moment
`call_countries` is wrong, and that is how a telecom product loses money
overnight.

## `features.plan_features`

Copy the blob from the Contact centre record of the same tier. Those already
encode the exact ladder the reference uses, and the compare table reads them:

- **Essentials** — the base blob.
- **Advanced** — the base blob plus `ai.IS_SHOW: true` and `ai.access.CHAT: true`.
- **Premium** — Advanced plus `omni_channel.IS_SHOW: true` and its four channel
  flags (`WHATSAPP`, `FACEBOOK`, `INSTAGRAM`, `TELEGRAM`).

That produces core at Essentials, AI at Advanced, omni-channel at Premium —
which is where the reference puts the same three things.

## Still to come

`description` and `pricing_bullets` are **not in this spec yet**. They are being
written from the two feature screenshots, so that every card line is a feature
the record can actually back. Nothing should be entered for those two fields
until that is settled.

One note on the copy when it is written: matching a competitor's plan names,
prices and structure is matching facts, and is fine. Reproducing their marketing
sentences word for word on our own pricing page is not — those are theirs. The
bullets will say the same things in our own words.

## One thing the records cannot do

The reference shows **Try free** and **Buy now** on Essentials, and **Talk to
sales** on Advanced and Premium, while still printing a price on all three. Our
card decides its buttons from `billing_model`: a priced plan gets "Buy now", and
only a `QUOTE` plan gets "Talk to sales" — and a `QUOTE` plan prints no price.
So with these records alone all three will read "Buy now", with "Try free"
alongside it on Essentials.

Matching the reference exactly needs one small addition in code: a per-plan
"sales only" flag that keeps the price and swaps the buttons. It is a short
change to `ctasFor` in `src/lib/pricing-cards.ts` and one column on the record.
Not done, because it is a decision rather than a defect.
