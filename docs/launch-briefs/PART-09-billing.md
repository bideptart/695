# Part 9 — Billing, plans, metering and payments

**Team profile:** Full-stack with real payments experience, 2–3 people
**Starts:** Day 1. **Feature freeze:** Day 5.
**This is the part that decides whether the product earns money.**

The nine ground rules in section 6 of `docs/LAUNCH-PLAN-2026-10-01.md` apply to
every item. **Read `docs/billing-plan-spec.md` in full before you start** — it is
the settled specification and this brief does not repeat it.

---

## The goal in one sentence

A customer picks a plan, pays for it, uses it, is charged correctly for what they
use beyond it, gets an invoice they can read, and stops being able to run up a
bill when their plan expires.

---

## What is already decided — do not reopen these

Settled with the owner on 2 September 2026:

| | Starter | Growth | Scale |
|---|---|---|---|
| Price / month | **$30** | **$40** | **$50** |
| USA calling minutes | 5,000 | 5,000 | 5,000 |
| SMS | 20 | 40 | 80 |
| MMS | 20 | 40 | 80 |
| AI voice minutes | 20 | 40 | 80 |
| AI replies | 20 | 40 | 80 |
| Recording storage | 5 GB | 10 GB | 20 GB |

- **Billing is anniversary-based.** Each customer renews on the date they joined.
  `plan_start_date + plan_duration` already does this. A fixed 29th-of-the-month
  cycle was considered and **dropped** — no cron change, no February problem, no
  pro-rating.
- **No rollover.** Unused allowance vanishes at period end.
- **"Unlimited" already exists.** `UNLIMITED_STORED_THRESHOLD` in
  `src/lib/plan-catalogue.ts` is `999,999,999`; anything at or above it prints as
  Unlimited. `src/lib/allowance-meter.ts` distinguishes four cases — unknown,
  unlimited, none, metered — and **"unknown" is deliberately not "none"**. Do not
  reinvent either.
- Overage rates are written in **dollars, not cents**. Read literally as cents,
  every rate sits below cost.

**The four rules of the meter:**

1. Usage inside the plan's country list draws on the allowance.
2. When an allowance is exhausted, further usage is charged **per unit from the
   wallet** and writes a `Balance Deduct` row.
3. **Anything outside the country list always comes from the wallet, from the
   first unit.** International is never covered by an allowance.
4. When the plan expires, **everything stops** — calls in and out, SMS, MMS, AI.

**Rule 3 is the one that protects the business.** "5,000 US minutes" becomes
"5,000 minutes to anywhere" the moment `call_countries` is wrong, and that is how
a telecom product loses money overnight. **Check it twice when the plans are
seeded, and test a non-US destination before launch.**

---

## What exists today — measured, not assumed

**The plans are data. The meter is the work.**

| Piece | State |
|---|---|
| **Storage** | ✅ **Complete.** Allowance, per-GB overage, counter, purchasable extra, renewal, limit warning. **This is the working example — copy its shape** |
| Call minutes | Counted in `company.call_duration_used`, but **never compared** to the allowance. The value is only read and displayed |
| SMS / MMS | ❌ **Not counted at all.** No column, nothing writes one |
| AI voice / replies | ❌ **Not counted.** There is a wallet check returning 402, but it reads the **wallet**, not the allowance |
| Allowance → wallet switch | ❌ **Does not exist.** `free_sms` appears only in the model and in commented-out code |
| `Balance Deduct` | The charge type exists in the schema. **Nothing writes one** |
| Expiry stops calls | ❓ **Unknown.** The voice rating lives in `call-manager-api`. Its source is now **found** on 215 |

**Far more API exists than the screens use**, which is why several billing pages
can be finished without waiting for the meter:

| Endpoint | Exists | Used by a screen? |
|---|---|---|
| `card/list`, `add`, `set-default`, `delete` | yes | **no** — Credit & payment has no data at all |
| `payment/charge` | yes | **no** |
| `billing/list` | yes | partly — Invoices is a scaffold |
| `plan/get-rate`, `get-sms-rate` | yes | **no** — rate lookup exists and nothing shows it |
| `plan/calculate-tax` | yes | **no** |
| `plan/get-prorated-cost` | yes | **no** |
| `plan/buy-extra-storage`, `get-bucket-size` | yes | **no** |
| `plan/change/request`, `cancel/request` | yes | ✅ yes — Plan |
| `plan/customize-plan` | yes | **no** |

**Tax is calculated server-side** — `calculate-tax` is a real endpoint, so tax
fields are filled by us calling it, not only by Stripe metadata.

**Two things from elsewhere on the board that land on this team:**

- **Billing has no server-side permission check at all** (Q-1). Part 3 owns the
  fix as item S7; you own making sure the screens still work after it.
- **The card model has a trap that has already caused bugs:** `card_id` means two
  different things. Delete and set-default resolve the **column**; every other
  card endpoint resolves the **uuid**. And **auto top-up and every renewal
  require `is_primary = 1` and give up silently without it.**

---

## Items to build

| ID | What to build | Where | The test that proves it |
|---|---|---|---|
| **P0** | **🔴 Protect the live Stripe account, then prove one real charge.** Confirmed 21 Sep: the launching brand's key is **live**. (a) Every local and staging environment uses **test-mode keys only** — audit that nobody is pointed at the live account. (b) The live key does not leave 181: not in a laptop `.env`, not in chat, not committed. (c) Then make **one** real charge, small amount, refunded immediately, with the owner present | `mycountrymobile_db.website_settings` on 181; every team's environment | (a) `stripe_publish_key` in every non-production environment starts `pk_test_`. Control: the production one starts `pk_live_`. (b) `git log -p --all -- .env` finds no Stripe key in any repo being pushed. (c) The real charge appears in the Stripe dashboard **and** its refund does, both named in the handover. |
| **P1** | **Usage counters** — SMS, MMS, AI voice minutes, AI replies, per company per period. Copy the storage meter's shape | `default-api` | Send one SMS: the counter goes from *n* to *n+1*. Control: a failed send does **not** increment it. |
| **P2** | **The allowance-to-wallet switch.** One rating function: is this covered by the allowance? If not, charge the wallet at the rate-card rate and write a `Balance Deduct` row | `default-api` | Exhaust a 20-SMS allowance on a disposable test company, send one more: a `Balance Deduct` row appears with the right amount. Control: the 20th send writes none. |
| **P3** | **Prove rule 3.** International usage draws from the wallet from the **first** unit, never from the allowance | `default-api` | Send one SMS to a non-US number with the full allowance untouched: a `Balance Deduct` row appears and the allowance is **unchanged**. This is the single most valuable test in this brief. |
| **P4** | **Confirm expiry blocks everything.** The source for `call-manager-api` is on 215 and was thought missing — it is not | `call-manager-api` | Expire a **disposable test company named in advance with the owner** and attempt a call, an SMS and an AI reply. All three refuse, and the switch log on 181 shows why. Control: the same three succeed before expiry. |
| **P5** | **Credit & payment screen.** The largest gap and the most complete API. This is the screen a customer needs when their balance is low — the moment they care most | `src/pages/admin-settings/billing/` | List, add, set-default and delete a card; top up. **Watch the `card_id` trap:** delete and set-default take the column, everything else takes the uuid. Control: a card added through the screen is chargeable by the renewal job. |
| **P6** | **Auto top-up.** It requires `is_primary = 1` and gives up silently without it. Make the failure visible | `default-api`, billing screens | With no primary card, the customer is **told** rather than silently not topped up. Control: with a primary card, top-up runs. |
| **P7** | **Invoices.** `billing/list` returns the charges; the work is presenting them **with tax broken out** using `plan/calculate-tax` | `src/pages/admin-settings/billing/invoice/` | An invoice renders with line items and a separate tax line that matches what `calculate-tax` returns. |
| **P8** | **Licences & resources.** Seats, numbers and storage already sit on the company and plan records | `src/pages/admin-settings/billing/resources/` | The numbers on screen match the database. Control: buy one more number and the screen changes. |
| **P9** | **Rate lookup on screen.** `get-rate` and `get-sms-rate` exist and nothing shows them. This is most of what a Usage screen needs | `src/pages/admin-settings/billing/usage/` | A customer can see what a named destination costs before calling it. |
| **P10** | **Dunning.** What happens when a renewal charge fails? Retry schedule, customer notification, and what stops working when | `default-api` | A deliberately failing card on a disposable company produces a retry, an email and a recorded state. Control: a working card produces none of those. |

---

## Must land by Day 5

**P0 on Day 1** — it protects a live payment account from twenty-five new
people, and (a) and (b) are hours of work, not days. Then P1, P2, P3, P5. **Without P1–P3 the plans are decoration** — a customer on a
20-SMS plan can send 20,000 and nothing notices.

## Must land by Day 9

P4, P6, P7, P10.

## Nice to have

P8, P9. Both are display over data that already exists, so they are cheap if
there is time and harmless to defer.

---

## What this team must NOT do

- **Do not change the billing cycle.** Anniversary billing is decided and is what
  the code already does.
- **Do not reinvent the unlimited threshold or the allowance meter.** Both exist
  in `src/lib/`.
- **Do not rebuild the storage meter.** It is complete and it is your template.
- **Do not seed plans against the wrong country list.** See rule 3.
- **Do not charge a real card to test.** The launching brand's Stripe key is
  **live** (confirmed 21 Sep). Use Stripe test mode. The only real charge before
  1 October is the single deliberate one in P0(c), with the owner present.
- Part 3 owns the billing permission check (S7). Coordinate; do not duplicate.

## One more thing, from the owner's decisions of 21 September

**MyCountryMobile only launches on 1 October.** `website_settings` on 181 holds
one row per brand, each with its own `stripe_account_name`, `stripe_publish_key`
and `stripe_secret_key`. **Confirm every charge in your testing is attributed to
the MyCountryMobile row and not another brand's**, and say in your handover which
row you tested against. A payment landing in the wrong brand's account is the
kind of error that is easy to make and slow to unpick.

## What I did not verify

Nothing here was re-tested by me today. **One caveat matters more than the
rest:** `docs/billing-plan-spec.md` says its column names were "verified against
the live `Plan` and `Company` models **on mcm-new**" — and `mcm-new`
(`142.93.121.121`) is the **retired host**. Five findings evidenced there have
already had to be thrown away on this project. **Re-verify every column name in
that spec against 181 before you write a single migration**, with a control.
That is item zero and it is an hour's work.
