# Part 5 — Superadmin, reseller and tenant provisioning

**Team profile:** Full-stack (React + Node/TypeScript), 2 people
**Starts:** Day 1. **Feature freeze:** Day 5.

The nine ground rules in section 6 of `docs/LAUNCH-PLAN-2026-10-01.md` apply to
every item and are not repeated here.

---

## The goal in one sentence

On 1 October, the business can sign up a customer, put them on a plan, give them
numbers, watch their usage, suspend them for non-payment and answer their
support call — all from one place, without anyone opening a database.

---

## What exists today — measured, not assumed

**Important: superadmin is a separate application from the customer app.** It is
not in this repository. It lives on server 215 at
`/home/ucaas/UCAAS/mcm-repos/admin-portal`, a React + Vite + Tailwind app with
its own `tests/` directory. Its most recent commit is **18 September 2026**:
*"Add-ons: super-admin catalogue screen"*. Its remote is on **Bitbucket, not
GitHub** — which is why earlier searches for it found nothing.

**It already has roughly thirty screens.** Read from its router:

- **Customers** — `/companies`, `/company-info/:id` with sub-pages for profile,
  members, virtual numbers, plan details, calls, SMS, meetings, site, settings
- **Money** — `/billing`, `/plans`, `/add-ons`, `/rates`, `/custom-plan-request`,
  `/company-plan-details/:id`, and per-company `top-up-billing`, `did-billing`,
  `plan-billing`
- **Numbers** — `/did-numbers`, `/did-inventory`, `/did-package-list`,
  `/did-country`, `/carrier`
- **Operations** — `/dashboard`, `/call-history`, `/sms-history`,
  `/call-details/:uuid`, `/company-meetings`
- **Support and control** — `/master-otp`, `/alerts`, `/alert-recipients`,
  `/rules`, `/notifications`, `/dnc`, `/ai-management`, `/organisations`

**So this is not a "build superadmin" job. It is a "finish and secure
superadmin" job**, and it is much smaller than it sounds.

**Behind it sits a real control plane**, deployed to production in September and
documented in `backend-patches/`:

| Service | What it owns | Status per its own README |
|---|---|---|
| `central-identity` | The user profile is owned in one place, with version, immutable history and a transactional outbox | Deployed 16 Sep. Campaign, PBX and billing consumers plus reconciliation activated 17 Sep. **All 146 users synchronised across all three consumers** |
| `central-company-profile` | The `companies` row is the single owner of company name and address, with version, history and a `company.profile.updated.v1` event. Clients can send the version back and get a **409** instead of silently overwriting a newer save | Deployed 17 Sep |
| `central-office-policy` | Office-level policy, with a policy registry and bulk rollout | Deployed |
| `ai-central-consumer` | Verifies HMAC signatures and version contracts before accepting an event; stores a receipt only | Running on :3035 |
| `propagation-dashboard` | Watches the above propagate | Built |
| `plans-billing` | Plan and add-on schema, rating evidence | Applied 15 Sep |

**The risk in this area is not missing features. It is that the source of these
six services was, as of 18 September, not in version control** — roughly 50
untracked files plus 23 modified, for services certified as deployed. That is
board row **P0-1**, and it is **CLAIMED, not confirmed** — the first fix attempt
was bounced by the auditor because it saved the *superseded* version of six
production files. Part 1, item R3 finishes this. **Confirm R3 is done before you
change any central service.**

**A reseller surface also exists**, but only as two screens in the customer app:
`src/pages/admin-settings/compliance/reseller/` — a list and a create form. It
is thin and has not been audited.

---

## Items to build

| ID | What is wrong today | What to build | Where | The test that proves it |
|---|---|---|---|---|
| **A1** | Unknown: nobody has audited `admin-portal` against what launch needs | **Day 1 job, before anything else.** Open every one of the ~30 screens against 181 and record, per screen: works / partly / inert / errors. Publish the table | `admin-portal` on 215 | A table with one row per route, each state carrying the thing you clicked and what happened. This table becomes the rest of this brief. |
| **A2** | Sign-up is the revenue path and has a **known failure at the final step from a stale one-use captcha token** | Fix it. Then confirm the end-to-end sign-up test from Part 4 (T4) passes | `src/pages/signup/`, `src/lib/get-started-flow.ts`, `backend-patches/signup-v2/` | Part 4's T4 test goes from red to green. Control: it was red for the captcha reason specifically, and the failure message said so. |
| **A3** | 13 commits including a **rewritten sign-up flow** are merged but not live | Do **not** deploy this yourself. Review the rewritten flow, write the owner a one-page summary of what changes for a new customer, and let the owner decide the date | — | The owner has the summary before Day 5. |
| **A4** | Superadmin's access control has never been audited | Confirm the superadmin app cannot be reached by a customer account, and that every one of its API routes checks for a global role — not just the screen | `admin-portal`, `default-api` | A signed-in customer calling a superadmin API route directly gets **403**. Control: the same route from a superadmin account returns 200, and an invented route returns 404. |
| **A5** | Suspending a non-paying customer may not stop their calls | Find out whether a suspended or zero-credit company can still place calls, and make the answer be "no". This was an open question on the board and was **never resolved** — it needed `call-manager-api`, whose source is now found | `call-manager-api`, `campaign-api` | Suspend a **disposable test company named in advance with the owner**, attempt a call, and record the result from the switch's own logs on 181. Control: the same call succeeds before suspension. |
| **A6** | Provisioning a new customer may still need manual steps | Write down every step from "signed up" to "can make a call", and automate or remove each manual one. Numbers, SIP credentials, default IVR, default queue, default user | `admin-portal`, `default-api`, `tenant-api` | A brand-new company created through the public sign-up makes a successful call **with no operator touching anything**. This is the single most important test in this brief. |
| **A7** | Reseller is two unaudited screens | Decide with the owner whether reseller is in version one. **My recommendation: it is not.** If it stays, it needs its own brief; if it goes, label the screens honestly as not active yet | `src/pages/admin-settings/compliance/reseller/` | Either a written owner decision to defer, with the screens labelled, or a separate brief. |
| **A8** | Support has no way to help a customer | Confirm `/master-otp` and the per-company views give support enough to answer a call without database access. Add what is missing | `admin-portal` | A support person resolves three scripted scenarios (cannot sign in, call did not connect, invoice query) using only the portal. |

---

## Must land by Day 5

A1, A2, A4, A6. **A6 is the launch blocker** — if a new customer cannot get to
a working phone without someone doing manual work, we cannot launch a self-serve
product.

## Must land by Day 9

A3, A5, A8. A7 is an owner decision, not work.

---

## What this team must NOT do

- **Do not change any `central-*` service until Part 1's R3 is confirmed.**
  Their source was not fully in version control as of 18 September and a change
  made now could be lost or could overwrite production code.
- Do not rebuild the profile or company-profile ownership model. It is deployed,
  versioned, has immutable history and an outbox, and all 146 users are
  synchronised. Extend it; do not replace it.
- Do not deploy the sign-up rewrite. That is the owner's decision (A3).
- Do not touch roles and permissions — that is Part 6.
- Do not touch billing screens in the customer app — that is Part 9.

## What I did not verify

**This is the least-researched of the ten briefs and you should treat it that
way.** I read `admin-portal`'s router and its last commit message, and the
`README.md` of each central service. I did not open a single screen, did not
sign in, and did not test any superadmin route. A1 exists precisely because
nobody has. Expect A1 to change the rest of this brief, and say so when it does.
