# Part 5A — The public website and the brand

**Owner: you.** Confirmed 21 September 2026 — the marketing website is yours.
**Give this to whoever already maintains the site**, not to one of the ten
development companies. It is a different skill and a different codebase.

**Starts:** Day 1. **Must be finished:** Day 8.

This is a short brief because it is a short job. But it is the **first step of
the only journey that earns money**, so it cannot be nobody's.

---

## The goal in one sentence

A stranger arrives on the marketing site, believes the price, clicks one button
and lands in a sign-up that works.

---

## What exists today — measured, not assumed

**The site is `www.mycountrymobile.com` and it is separate from the product.**
The product lives at `unified.mycountrymobile.com` and is built from this
repository. The marketing site is not in this repository, which is why none of
the ten briefs covers it.

**Two of its pages are already load-bearing.** The product links directly to
them from the sign-in screen and from Get Started:

- `https://www.mycountrymobile.com/terms-and-conditions/`
- `https://www.mycountrymobile.com/privacy-policy/`

Found at `src/pages/login/index.tsx:787` and `:795`, and at
`src/pages/get-started/index.tsx:148-149`.

**So you already have terms and a privacy policy.** That closes part of the
legal gap I listed in the master plan. What is **not** established is whether
they say the right things for a product that now takes card payments, records
calls, stores recordings and sends SMS. That is a lawyer's read, not a
developer's.

**The product has its own pricing page** at `src/pages/pricing/`, with plan
cards, a compare table and a billing-cycle switch. It does **not** hardcode
prices — it renders whatever the plan data says, through `priceView(plan,
cycle)`. **So the app will always tell the truth about price. The marketing
site is the one that can go stale.**

---

## The thing nobody has raised, and you should decide this week

**The product is white-labelled, and there is more than one brand.**

`src/context/organization-context.tsx` loads a `mainSiteInfo` record and uses it
to change the product at runtime:

| What it carries | What it changes |
|---|---|
| `domain` | which brand name appears in the product |
| `stripe_publish_key` | **which Stripe account takes the money** |
| colours | the product's `--primary` and related CSS variables |

And the code branches on brand in real screens. For example
`src/pages/admin-settings/knowledge-base/ai-agent/create-agent.tsx:424` seeds
**different AI knowledge-base content** depending on whether the domain is
`mycountrymobile.com` or **Acepeak**. Counted across the frontend:
**MyCountryMobile 6 references, Acepeak 5.**

**Three questions — the first two are now ANSWERED (21 Sep): MyCountryMobile only, and its Stripe key is live.** The third stands:

1. **Which brand or brands launch on 1 October?** If it is more than one, every
   test in every brief has to be run more than once.
2. **Is the Stripe key for the launching brand live, or still a test key?**
3. **If a second brand launches, who owns its marketing site?**

**DECIDED 21 September 2026: MyCountryMobile only.** The reasoning, kept because it explains the decision:  A second brand doubles
the testing and doubles the ways a payment can go to the wrong account, for no
extra revenue in the first month. Add the second in phase two, once the first
has taken real money without incident.

---

## Items

| ID | What to check or build | The test that proves it |
|---|---|---|
| **W1** | **Does the site's pricing match the product?** The plans are decided: Starter $30, Growth $40, Scale $50 a month, with the allowances in `docs/billing-plan-spec.md` | Open the site and the product's pricing page side by side. Every number matches. Control: change one plan's allowance in the data and confirm the product page moves and the site does not — that is the drift you are guarding against. |
| **W2** | **Does the sign-up button work, and where does it land?** | Click it from the live site. You arrive in Get Started, not at a 404, not at the old flow. Do this from a phone as well as a computer. |
| **W3** | **Have a lawyer read the terms and the privacy policy** against what the product actually does now: takes card payments, **records calls**, stores those recordings with a third party, sends SMS, and runs AI over conversations | A written sign-off, or a list of changes. **Call recording and AI processing are the two most likely gaps** — both usually need explicit disclosure and in some places consent. |
| **W4** | **Add the pages a buyer looks for before paying:** refund and cancellation policy, acceptable use, contact and support hours, and a status page link | Each page exists and is linked from the footer. |
| **W5** | **Emergency calling notice.** Selling phone service usually carries an obligation to tell customers what happens when they dial 911, **before** they need it. Part 7 item V8 finds out what the switch actually does; this item publishes it | The notice is on the site and shown during sign-up. **Confirm the wording with the lawyer from W3.** |
| **W6** | ✅ **ANSWERED 21 Sep 2026: MyCountryMobile only launches on 1 October.** Acepeak follows in phase two. **No work — but check that Acepeak is not advertised or reachable as a launched product on the day** | The site sells one brand. Control: an Acepeak sign-up path either does not exist or is clearly marked as not yet available. |
| **W7** | **Check the site is not advertising things version one does not do.** Every claim on the site should be something Part 4's twenty journeys actually prove | A list of claims, each marked true / true in phase two / remove. Anything in the middle column is reworded now, not after a customer complains. |

---

## Must land by Day 5

W1, W2. (W6 is answered.) All three are decisions or checks, not builds, and all three change
what other teams do.

## Must land by Day 8

W3, W4, W5, W7. **Start W3 on Day 1** — a lawyer's turnaround is not under your
control, and it is the one item here that cannot be rushed at the end.

---

## What this team must NOT do

- Do not change the product's pricing page. It reads from plan data and is
  correct by construction. If a number looks wrong, the **data** is wrong —
  raise it with Part 9.
- Do not change the terms or privacy URLs without telling Part 5. They are
  hardcoded in two places in the product.
- Do not add a second brand to the launch without answering W6 first.

## What I did not verify

I did not open the marketing website. Everything above about it is inferred from
the product's own links and from the brand-switching code, both read today. **I
do not know what the site currently says about price, or whether its terms have
ever been updated for call recording** — W1 and W3 exist because nobody has
checked. The brand count (6 and 5 references) is a text count in the frontend;
it proves the mechanism exists, not how completely either brand is supported.
