# Revenue metrics — the formulas, written down

**Lane PA-7, pack item E7.** Every figure the platform reports about money is
defined here in words and in arithmetic, and the same words are returned in the
`formulas` object of `GET /api/platform/v1/revenue/metrics`. Nothing on a screen
should show a money figure this file does not explain.

## Why this file exists

The executive dashboard showed **US$4,201 for the year**, and no obvious query
reproduced it. A separate tile read **"0 — Payment not settled"** while 69 per
cent of billed value was failing to collect. Both of those are what happens when
a number has no written definition: nobody can tell whether it is wrong.

## The unit

All money is **integer micros**: millionths of one unit of `currency`. One US
dollar is `1_000_000`. Nothing here is a floating-point number. Every response
carries `micros_per_unit` so a reader never has to assume.

Rounding: each line is rounded half-up to the nearest micro, then the lines are
added. Tax is rounded half-up **per line**, not on the total. That sentence is
printed on every invoice in its `rounding_note` column.

## What counts as a period

A period is two dates, inclusive of both ends, in UTC. A metric for a month
covers invoices **issued** inside that month, not invoices whose service period
falls in it. That distinction matters: an invoice for August service, issued on
1 September, is September revenue.

## The primary figures, from invoices and the ledger

| Figure | Formula |
|---|---|
| `billed_net_micros` | Sum of `subtotal_micros` over invoices issued inside the period whose status is not `void`. **Tax is excluded: tax is not revenue**, it is money held for a tax authority |
| `billed_total_micros` | The same set, summing `total_micros`. This is what customers were asked to pay |
| `tax_micros` | The same set, summing `tax_micros` |
| `credits_net_micros` | Sum of `subtotal_micros` over credit notes issued inside the period |
| `net_revenue_micros` | `billed_net_micros − credits_net_micros` |
| `ledger_revenue_micros` | Credits to ledger account `4000` minus debits to `4000`, posted inside the period. **Must equal `net_revenue_micros`** |
| `collected_micros` | Sum of `amount_micros` over payment attempts with status `succeeded`, completed inside the period |
| `collected_vs_billed_rate` | `collected_micros ÷ billed_total_micros` |
| `mrr_micros` | Over subscription lines on invoices issued inside the period: sum of `amount_micros ÷ plan duration in months`. A yearly plan contributes one twelfth of its invoice |
| `arr_micros` | `mrr_micros × 12` |
| `arpu_micros` | `mrr_micros ÷ the number of distinct companies carrying a subscription line in the period`. Zero companies gives zero, not an error and not a division by zero |
| `paying_companies` | Distinct companies with a subscription line in the period |
| `logo_churn_rate` | Companies invoiced in the previous period and not in this one, divided by companies invoiced in the previous period |
| `revenue_churn_rate` | Net revenue in the previous period **from the companies that were not invoiced in this period**, divided by net revenue in the previous period |
| `failed_payment_count` | Payment attempts with status `failed`, completed inside the period |
| `failed_payment_micros` | The value of those attempts |
| `failed_payment_rate_by_count` | Failed attempts ÷ all completed attempts |
| `failed_payment_rate_by_value` | `failed_payment_micros ÷ (collected_micros + failed_payment_micros)` |

### MRR is not what is on the invoice

A customer on a yearly plan is invoiced the whole year at once. Their invoice
says 600.00; their MRR contribution is 50.00. Both numbers are correct and they
answer different questions. The test
`tests/integration/pa7-revenue.test.ts` asserts both, side by side, so nobody
later "fixes" one into the other.

## Ageing

`GET /revenue/ageing` groups outstanding `amount_due_micros` on `issued` and
`partially_paid` invoices by whole days past `due_at`, as of the moment asked:

`current` · `1-30` · `31-60` · `61-90` · `90+`

All five buckets are always returned, including the empty ones, so a missing
bucket can never be read as a zero that was never computed.

## Three paths, one number

Pack item **W4.2**. For a closed month these three must be the same number:

1. **Path A** — the sum of invoice net totals, less credit notes
2. **Path B** — `net_revenue_micros` from the metrics above
3. **Path C** — the ledger's revenue account `4000`, credits less debits

`GET /revenue/three-paths?month=YYYY-MM` returns all three and whether they
agree. The **control** the pack asks for is that issuing a credit note moves all
three by the same amount, which is why a credit note **debits account 4000
directly** instead of sitting in a separate contra account. There is a second
control in the test file that deliberately posts a lopsided ledger entry and
requires the comparison to fail, so the assertion is known to be able to fail.

## The chart of accounts

| Code | Account | Type | Moved by |
|---|---|---|---|
| `1000` | Cash and card settlement | asset | a payment arriving |
| `1100` | Accounts receivable | asset | an invoice issued, then settled, credited or written off |
| `2100` | Customer wallet liability | liability | a credit into a wallet |
| `2200` | Tax payable | liability | the tax on an invoice, reversed by a credit note |
| `4000` | Revenue | revenue | an invoice issued, reduced by a credit note |
| `6000` | Bad debt written off | expense | an invoice written off as uncollectible |

Postings, all balanced, all append-only:

```
invoice issued    DR 1100 total      CR 4000 subtotal   CR 2200 tax
payment received  DR 1000 amount     CR 1100 amount
credit note       DR 4000 subtotal   DR 2200 tax        CR 1100 or 2100 total
invoice voided    DR 4000 subtotal   DR 2200 tax        CR 1100 total
written off       DR 6000 amount     CR 1100 amount
```

## The legacy view, and why it is labelled

Before this lane there was no invoice object anywhere. For any period before
invoicing was switched on, the invoice figures are **legitimately zero**, and
that is not the same thing as no revenue.

`GET /revenue/legacy` therefore computes billed, collected and failed from the
`billings` table — the individual charge rows the platform has always had —
and every response carries:

> LEGACY: computed from individual charges, not from invoices. Invoices did not
> exist in this period.

It reads aggregates only: counts and sums, grouped by status. No customer detail.

## The honest reading of the old dashboard tile

`GET /revenue/dashboard-explained` returns billed, collected and failed side by
side from the charge rows, the invoice figures for the same period, and a plain
explanation of why they differ. The measured shape of the problem, from `billings`
on 21 September 2026:

| Status | Bills | Value |
|---|---|---|
| Completed | 232 | $2,238.24 |
| **Failed** | **180** | **$4,929.28** |

The tile read "0 — Payment not settled" because it reported **settled** charges
only, and most charges were failing. Billed, collected and failed are three
different numbers, and the tile showed one of them without saying which.

## What is deliberately not in these figures

- **Metered voice.** `usage_meter` runs in report mode, and an invoice only
  carries usage rows the meter itself marked `charged`. Seven weeks of shadow
  billing produced $27.16, and whether metered voice is part of the revenue
  model is the owner's decision (pack section 14, decision 2), not this lane's.
- **Cost and margin.** There is no buy-side rate card anywhere on the platform —
  defect D-3, confirmed from the database. No margin figure is available and
  none is invented here.
- **One-off charges already in `billings`.** The invoice covers the recurring
  subscription, add-ons, number rentals and charged usage. Re-billing a one-off
  charge that was already raised would double count it.
