# Fax licences: how fax is sold, and where every figure lives

Written 1 Oct 2026; amended 2 Oct 2026 for round 3 (what changed is marked
"Round 3" below). The reference is Dialpad's model, read from its own help
centre that day (sources at the end). Where Dialpad publishes no figure - it
publishes neither its licence price nor its per-page rate - the figure is a
setting the provider chooses, never a number in code.

## The model, in one paragraph

Fax is never part of a seat plan. It is sold as a **fax-line licence**, a
recurring add-on available on every plan the provider allows it on. A company
admin buys licences; a licence is **used** when a dedicated, fax-only number is
given to one person, and is **spare** again when that number is released. Only a
licence that **continues** can be spare: one that has been stopped and is only
running out its period cannot carry a new line (round 3).
Licences are billed whether or not they are in use, renew with the plan, and are
removed at the end of the period. Adding a line when no licence is spare sells
one in the same step. Each line includes a number of pages a month; pages beyond
that are charged per page from the company's balance at the plan's fax rate.

| | Dialpad | Here |
|---|---|---|
| Unit of sale | fax line | fax line (`addon_catalogue` row `fax`, `per = number`) |
| Bought | licences into a pool, assigned afterwards; assignment sells one if none is free | the same |
| Price | not published | `addon_catalogue.price`, per plan through `addon_plan_overrides` |
| Included | 1,000 local pages per line per month | `grants.fax_included_pages` |
| Beyond that | per page from prepaid credits | per page from credits or wallet, at the plan's FAX rate card |
| Mid-period purchase | prorated to the day, charged at once | the same (the add-on quote) |
| Unassigned licence | still billed | still billed |
| Removing a licence | end of the billing cycle, no refund | the same (add-on cancel) |
| Lines per company | 10 self-serve, more by request | `addon_catalogue.max_qty` (0 = no limit) |
| Pages per fax | 100 (10 on trial) | `grants.fax_max_pages_per_fax` |
| Who holds a line | user, main line, department, contact centre | one person (shared lines are not built) |
| Released number | reserve pool, 7 days to recover | 30 days to recover, then returned to the carrier |

## Where every figure lives (nothing below is typed into code)

All of it is edited in the provider's back office, Add-ons screen, row `fax`
(`POST /api/admin/addon/upsert`), or the Rate Cards screen.

| Setting | Stored in | Meaning |
|---|---|---|
| price per line per month | `addon_catalogue.price` | the licence's recurring price |
| one-off fee per licence | `addon_catalogue.setup_fee` | charged once when a licence is bought |
| on sale | `addon_catalogue.purchasable`, `status` | not purchasable, or status D: no new licences or lines; lines that exist keep working |
| why not | `addon_catalogue.reason` | the sentence shown instead of a Buy button |
| most licences a company may hold | `addon_catalogue.max_qty` | 0 means no limit |
| pages included per line per month | `addon_catalogue.grants.fax_included_pages` | whole number; absent or 0 means no allowance - every page is charged |
| most pages in one fax | `addon_catalogue.grants.fax_max_pages_per_fax` | whole number; absent means the service's own ceiling (1,000) |
| per plan: not sold | `addon_plan_overrides.state = NOT_AVAILABLE` | companies on that plan cannot buy a licence or add a line |
| per plan: own price | `state = ADD_ON`, `override_price` | that price instead of the catalogue's; null means the catalogue's |
| per plan: free | `state = INCLUDED` | licences cost nothing on that plan; `max_qty` still applies |
| price per page beyond the allowance | the plan's FAX rate card (`plans.fax_rate_card_uuid` -> `sms_rates`) | by destination prefix, as today |
| per plan: no fax rate card | `plans.fax_rate_card_uuid` is empty | round 3: the plan is not sold fax (see below) |

If the `fax` row is missing, a server answers "fax licences are not on sale" -
it does not fall back to a figure of its own.

**A plan with no fax rate card is not sold fax (round 3).** With no rate card
there is nothing to price a page by, so a send from that plan is refused before
a page is priced; selling it a licence would sell something that cannot be used.
So the licence answer treats it exactly like a plan the licence is
`NOT_AVAILABLE` on: `on_sale` is false, `reason` is "Fax is not available on your
plan yet.", the Add-ons card shows the same sentence and offers neither **Buy
licences** nor **Add a fax line**, and a send is refused 422 with "Faxes cannot
be sent on your plan yet: it has no fax rates. Faxes you receive are not
affected." Lines that exist keep receiving. Only an explicit "this plan has no
rate card" does this: a caller that says nothing about the plan is answered as
before.

The number package's `local.cost` / `setupFee` (table
`did_countries_package_cost`) stops being the price of a fax number. It has no
screen, and two prices for one thing drift.

## The rules

**A line needs a licence that is staying.** `held` is the quantity on the
company's `fax` add-on rows that are ACTIVE or CANCELLED-but-not-yet-ended.
`continuing` is the ACTIVE part of `held`: what is left once the stopped
licences have run out. `consumed` is its fax numbers that are not released.
`spare = continuing - consumed`, never below 0 (round 3; it was `held -
consumed`, so a licence that had been stopped and was only running out its period
still counted as spare, a line was added on it, and that line outlived its
licence). `held` is unchanged: a stopped licence is still held, and still counts
towards the most a company may hold (`max_qty`), until its period ends.

**One charge, not two.** The licence carries its number. A fax number's own
`monthly_cost` is 0 and the number-renewal job charges nothing for it; the
licence renews with the plan like every other add-on.

**Adding a line** always uses a spare licence, and is never itself a payment.
* a licence is spare (one that continues) -> the number is ordered at the
  carrier and recorded
* none is spare -> the same dialog sells one first, through the add-on's own
  purchase (prorated to the end of the period, one-off fee, tax - one way of
  buying a licence, not two), and adds the line once the licence has arrived
* `held` may not pass `max_qty`
* the existing rules still apply: US local numbers only, no trial, no expired
  plan, buy and assign permissions, the person is in the company

There is therefore one place money is taken for fax lines (the add-on purchase)
and one place a number is ordered (adding a line). The old combined purchase,
which authorised a card and ordered the number from the payment webhook, is
retired: a payment that succeeds and a number that fails can no longer leave
somebody charged for nothing they can see - the licence they paid for is there,
spare, and they pick another number.

**Releasing a line** frees its licence. It does not stop the charge.

**Removing a licence** is the add-on's cancel: it ends with the period. It is
refused while it would leave fewer licences than lines - release a line first.

**The allowance** is per line, per calendar month (UTC), outbound pages. It is
not pooled: one busy line must not use up the others'. A page is counted when
the fax is accepted for sending and given back if the fax fails; when the
carrier reports fewer pages than were asked for, charged pages are refunded
first and the rest go back to the allowance. Received faxes cost nothing and are
not counted.

**A fax partly inside the allowance** is charged only for the pages beyond it.
A fax wholly inside it is charged nothing and needs no balance.

## What each service does

### SMS service (owns the count and the history)

    POST /api/v1/fax/allowance/claim    { line, pages, included, period? }
      -> { free, charged, used, remaining, period }
    POST /api/v1/fax/allowance/release  { line, pages, period }
      -> { used, period }
    POST /api/v1/fax/usage              { lines: [numbers], period? }
      -> { period, lines: [{ line, used, faxes, pages, charged_pages, cost }] }

* `period` is `YYYY-MM`; absent means the current month in UTC.
* `claim` is atomic: two sends at once can never both take the last free page.
  `free + charged = pages`; `used` is the line's free pages taken this period
  after the claim; `remaining = max(included - used, 0)`.
* `fax/send` accepts `allowance_pages` and `allowance_period` and stores them on
  the fax. Settlement gives pages back itself: all of them when the fax fails;
  on fewer carrier pages, the reduction comes off the charged pages first
  (refund) and then off the allowance pages (given back). The `billing` answer
  to default-api is unchanged in shape and concerns money only.
* A fax with allowance pages and no charge is settled too (so its pages can be
  given back), although no money moves.
* `usage` per line: `used` = allowance pages standing this period; `faxes` and
  `pages` = outbound faxes not failed, by settled pages when known; `charged_pages`
  and `cost` = what was paid for beyond the allowance.

### default-api (owns the money and the licences)

    POST /api/fax/licence      (signed in)
      -> { on_sale, reason, price, setup_fee, included_pages, max_pages_per_fax,
           max_lines, held, consumed, spare, can_buy,
           plan_days, remaining_days, due_today_for_one }
      (`spare = continuing - consumed`, see "The rules"; `on_sale` is false with
      "Fax is not available on your plan yet." for a plan with no fax rate card)

    POST /api/fax/assign-line  { did_number, reservation_id?, assign_to_user_uuid? }
      (buy + assign permissions; uses a spare licence; no payment)
      orders the number at the carrier, then records it (monthly_cost 0) for the
      named person, or for the caller when nobody is named. If recording fails
      the number is given straight back to the carrier.
      -> 200 { did_number, uuid }
         409 "No fax licence is spare."   422 for a rule that is not met

    POST /api/fax/buy-did-numbers        (existing; retired)
      -> 409 "Fax lines are added with a fax licence. Buy a licence, then add
         the line." - nothing is authorised or charged

    POST /api/fax/usage        { period? }
      -> { period, included_pages, lines: [{ did_number, user_uuid, user_name,
           used, remaining, faxes, pages, charged_pages, cost }] }
      a person sees their own lines; somebody who may buy numbers sees them all

    POST /api/fax/send         (existing)
      refuses more than max_pages_per_fax; claims the allowance, charges only
      the pages beyond it, and gives the claim back if the charge or the send
      fails. fax_details gains included_pages_used, charged_pages,
      allowance_remaining. Round 3: a plan with no fax rate card is refused 422
      "Faxes cannot be sent on your plan yet: it has no fax rates. Faxes you
      receive are not affected."

    POST /api/company-addon/quote | buy | cancel   (existing, all add-ons)
      honour addon_plan_overrides; `fax` may not pass max_lines; cancelling a
      `fax` row is refused while it would leave fewer licences than lines

`price`, `setup_fee`, `included_pages`, `max_pages_per_fax` and `max_lines` in
these answers are the catalogue's, after the company's plan override. `null`
means "not set" and is shown as such - never as 0.

### Portal

* Add-ons page: every card's name, price, unit, one-off fee and reason come
  from `GET /api/company-addon/catalogue`. The portal keeps only wording that
  is not a figure. Fax can be bought there, with a quantity.
* Add a fax line (People and Numbers): reads `POST /api/fax/licence`. Spare
  licence -> "1 fax licence spare. This uses it - nothing extra to buy.", pick
  a number, done (`assign-line`). None spare -> the price and what is due
  today, the add-on purchase (`company-addon/quote` and `buy`, quantity 1),
  then - once `licence` shows the new one - `assign-line` for the chosen number.
  A licence that was paid for and a number that could not be had leaves a spare
  licence and a message saying so; it never leaves a charge with nothing to show.
* Billing: fax lines with pages used of pages included this month, a warning at
  four fifths, pages beyond the allowance and what they cost.
* Composer: how many included pages the line has left, and whether this fax
  will cost anything.

## Bringing existing lines under the model

A line bought before this model has no licence row. A one-off script
(`server/services-104/backfill-fax-licences.sh`, report-only unless `--apply`)
gives each company one licence per fax number it already has, priced at what
that number was paying, and sets the number's own monthly cost to 0.

## Sources

Dialpad help centre, read 1 Oct 2026: Purchase and Assign Fax Licenses; Send &
Receive a Fax; Fax Management; Manage Dialpad Licenses; Manage License Pool;
Dialpad Credits and Usage; Dialpad Billing FAQs; Remove Local, Toll-Free or
Secondary Numbers. Dialpad pricing page (plans, "Internet fax" as an add-on on
every plan). Carrier cost: Telnyx fax pricing, $0.007 a page each way plus line
usage - roughly a cent a page all in, so a fully used 1,000-page line costs
about what a $10 licence brings in.
