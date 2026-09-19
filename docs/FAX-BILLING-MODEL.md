# Fax billing model

Approved 19 Sep 2026. **Fax is a per-number add-on, sold on every plan.**

This is the specification the billing work should be built against. The rules
below are implemented and tested in `src/lib/fax-billing.ts` /
`tests/fax-billing-test.cjs` — read the tests, they are the contract.

---

## The decision, and why

Fax is **not bundled into a plan tier** and **not gated behind an enterprise or
"contact sales" tier**. Both alternatives were considered and rejected:

- **Bundling** makes the large majority who never send a fax subsidise the few
  who do, and pushes the headline plan price up for everyone.
- **Gating it to enterprise** aims it away from its own market. Fax survives in
  small regulated businesses — medical, legal, insurance, freight — not in large
  ones. Putting it behind a sales call loses exactly the customer who needs it.

An add-on attached to a number is the honest unit: the customer buys one thing
and can see what it costs.

## One charge, not two

The add-on **carries its number**. A customer buying "fax on a number" is making
one decision and must see one line on the bill.

The obvious alternative — a number licence plus a separate fax licence — bills a
single decision twice, and every support conversation that follows is about the
second line.

## Metering: measure on the axis where the cost varies

| Number type | Axis | Why |
|---|---|---|
| **Local** | **Per page**, with an included monthly allowance per line | Local line usage is already bundled, so nothing varies per minute. What varies with the size of a fax is pages. |
| **Toll-free** | **Per minute, at the existing call rate** | Real per-minute carrier cost, identical to a call to the same destination. |
| **International** | **Per minute, at that country's call rate** | As above. |

Two rules fall out of this and are enforced in code:

- **Never invent a fax rate for a destination that already has a call rate.**
  Two numbers for one cost drift apart, and the invoice is where you find out.
- **Minute-metered destinations get no included allowance.** The carrier bills
  from the first second; bundling minutes gives away something with a hard cost.
  An unclassified number type therefore defaults to **minute** metering, not
  page metering — the safer default is the one that does not give away margin.

## The allowance is per line, per period

Not pooled across the account. Pooling sounds generous and behaves badly: one
busy number silently consumes every other number's allowance, and the bill
arrives with no way to see which one did it.

**Warn at 80%, not at the moment of overage.** A meter that only speaks once it
has started charging is not a warning, it is a bill. `allowanceState()` returns
`shouldWarn` for this; surface it on the number and in Billing.

## Unknown is never free

Every function returns `null` — never `0` — when a rate it needs is missing.
`0` renders as "free" on an invoice, and the two failures that produces are
billing nothing for something that cost money, or quoting a price that was never
true. The screens already render `null` as `--` (`step-two.tsx`).

**No price is written in code.** Figures live in the catalogue the product owner
maintains (`lib/product-plans.ts`), for the same reason `lib/addons.ts` refuses
to hold one. `lib/fax-billing.ts` holds the arithmetic; the catalogue holds the
money.

## Billing follows the number, not the payment

`isBillable(state)` is true only for `active`.

This is a rule with a test rather than an implementation detail, because of a
real incident: `POST /api/fax/buy-did-numbers` only **authorizes** a card. The
number is ordered afterwards by the payment webhook and may never arrive. A
customer bought a fax number on 18 Sep, was told the purchase succeeded, and
never received one.

A number that is `provisioning` or `failed` **must not attract a recurring
charge**. Paying a monthly fee for something never received is the worst failure
this product can have, and the hardest to spot, because the charge looks exactly
like a correct one.

## Proration

Mid-period purchase is prorated over the days remaining, plus any one-off setup
fee (`quoteFaxAddOn`). The arithmetic mirrors the server's `calculateDeductCost`
exactly, including its floor on non-zero charges — see `lib/fax-pricing.ts`.

Release should stop the recurring charge **at period end**, not delete capacity
that has already been paid for.

---

## Still open — needs the product owner

1. **The figures.** Monthly add-on price, included page allowance, and per-page
   overage. Nothing is invented here; the module takes them as inputs.
2. **Does it vary by plan tier?** Built as uniform across plans, which is what
   "on every plan" implies. Say so if not.

## To put fax on sale

**Two changes, not one.** An earlier draft of this document said one; that was
wrong, and the second is the one that would have been found late.

1. **Client:** in `lib/product-plans.ts` set the fax entry's `price`,
   `available: true`, and drop `soldElsewhere`.

2. **Server:** add a `fax` row to the add-on catalogue. There is none today —
   `backend-patches/addon-catalogue/addon-catalogue.sql` has no `fax` id. The
   add-ons page reads `sellable?.[addOn.id]` from the server's catalogue, so
   without that row the card renders with no purchase block and fax silently
   cannot be bought, whatever the client says.

   Use the id **`fax`** exactly. The server's ids are kebab-case
   (`toll-free`, `ai-copilot`, `extra-number`, `screen-capture`, `spam-watch`,
   `room-device`, `large-meeting`), and `fax` is identical in both namespaces,
   so it is one of the few that lines up either way.

### A neighbouring bug fax happens to dodge

`fromCatalogue()` in `lib/addons.ts` returns `id: prose.id`, not the catalogue
key, and **7 of 12 differ** (`ai-copilot`→`ai`, `toll-free`→`toll_free`,
`screen-capture`→`screen_capture`, `extra-number`→`extra_number`,
`spam-watch`→`spam_watch`, `room-device`→`room_device`,
`large-meeting`→`large_meeting`). Since `sellable` is keyed by the server's
kebab ids, those seven can never find their sell info and their cards never
offer a purchase — including add-ons the server marks `purchasable: true`.

Fax is unaffected: its catalogue key and prose id are both `fax`. But the
namespace should be reconciled before anyone relies on that coincidence, and it
is not this branch's to fix — `lib/addons.ts` is contested with the plans work.

Everything else downstream — the quote, the meter, the proration — is already
written and tested.
