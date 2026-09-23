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
| **W3** | ✅ **CONFIRMED AS WORK by the owner, 21 Sep: the terms and privacy policy need fixing.** This is no longer an investigation. Brief the lawyer on what the product actually does now — see the list below — and have them rewrite both pages | Both pages are republished, dated, and cover every item in the list below. **Also add a "last updated" date to each page**, because you will need to prove when a term changed. |
| **W4** | **Add the pages a buyer looks for before paying:** refund and cancellation policy, acceptable use, contact and support hours, and a status page link | Each page exists and is linked from the footer. |
| **W5** | ⚠️ **Owner decided 21 Sep: not needed for launch.** Recorded as a deliberate decision, not an oversight. **One condition before it closes:** the lawyer already engaged for W3 is asked the question directly — *"we sell phone numbers and calling in these countries; do we carry an emergency-calling obligation or a notice requirement?"* — and their answer is written down. It costs nothing to ask someone already reading the file | Either the lawyer's written "no obligation in your markets", or, if they say otherwise, this item reopens as a blocker. **Part 7 item V8 still runs regardless** — knowing what the switch does when someone dials 911 is worth an hour whatever the legal answer is. |
| **W6** | ✅ **ANSWERED 21 Sep 2026: MyCountryMobile only launches on 1 October.** Acepeak follows in phase two. **No work — but check that Acepeak is not advertised or reachable as a launched product on the day** | The site sells one brand. Control: an Acepeak sign-up path either does not exist or is clearly marked as not yet available. |
| **W7** | **Check the site is not advertising things version one does not do.** Every claim on the site should be something Part 4's twenty journeys actually prove | A list of claims, each marked true / true in phase two / remove. Anything in the middle column is reworded now, not after a customer complains. |

---

## What the lawyer needs to be told the product does (W3)

Give them this list. **Nobody outside the project can guess these**, and a
privacy policy written for a website does not cover a telephone platform.

| What the product does | Why it is likely to need a term |
|---|---|
| **Records phone calls**, both legs | Recording usually needs disclosure, and in some places the consent of everyone on the call. This is the single most likely gap |
| **Stores those recordings with a third party** (Wasabi object storage), outside our own servers | Where customer data physically lives is normally a disclosure, and sometimes a restriction |
| **Transcribes calls and voicemail, and runs AI over conversations** — recaps, reply suggestions, an AI receptionist | Automated processing of conversation content is usually a separate disclosure from recording it |
| **Takes card payments** and stores a card for renewals and auto top-up | Needs a refund and cancellation policy, and a statement of what recurs and when |
| **Sends and receives SMS and MMS**, including marketing campaigns customers run | Needs opt-out language, and the customer's own obligations as the sender |
| **Keeps call records** — who called whom, when, how long | Retention period, and who inside our company can see it |
| **Lets a supervisor listen to and monitor an agent's calls** | Employee monitoring is regulated differently from customer recording in several places |
| **Runs campaigns that dial lists of people** the customer supplies | Our terms should push consent and do-not-call obligations onto the customer, in writing |

**The last three are the ones people forget.** Ask the lawyer about each
explicitly rather than handing over a feature list and hoping.

---

## Must land by Day 5

W1, W2. (W6 is answered.) All three are decisions or checks, not builds, and all three change
what other teams do.

## Must land by Day 8

W3, W4, W7. **Start W3 on Day 1** — a lawyer's turnaround is not under your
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
