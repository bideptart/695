# Do we build these first, or all together?

Answer to the owner's question, 21 September 2026.
Companion to `docs/LAUNCH-PLAN-2026-10-01.md`. Read that first.

---

## The short answer

**All together — except for one thing that must go first, and four hand-offs
you have to schedule.**

You named six areas that are not finished: billing, superadmin, Get Started
connected to the website, company structure, WebRTC, campaign.

**Those six barely touch each other.** That is the whole reason ten teams in
parallel is possible at all:

| Area | Lives in | Overlaps with |
|---|---|---|
| Billing | `default-api` + the billing screens | nothing else, except one security fix |
| Superadmin | **a separate application** (`admin-portal` on 215) | nothing else |
| Get Started | the sign-up flow + the public website | payment, and number provisioning |
| Company structure | the roles and permissions model | superadmin's access check |
| WebRTC / PBX | FreeSWITCH and Kamailio on 181 | nothing else |
| Campaign | `campaign-api` and `sms-api` | one shared number-release fix |

Six teams, six different parts of the system. **If you build them one after
another you need ten weeks. If you build them together you need ten days.** The
only reason to build in sequence is when one thing genuinely cannot start until
another finishes — and there are only five of those on this whole project.

---

## The one thing that must be finished before anything else

**Part 1, items R2 and R3. Days 1 and 2. Nothing else matters until these land.**

**R2 — the root ownership problem.** 153 of 1,447 files in the repository are
owned by `root`, including parts of `.git/objects`. The `ucaas` account has no
`sudo`, so roughly 1 in 128 git operations lands in a root-owned directory and
**`git commit` and `git merge` die partway through.**

Think about what that means with ten teams: **none of them can reliably save
their work.** It is one command, run once, by someone with root:

```bash
sudo chown -R ucaas:ucaas /home/ucaas/mycountrymobile-web
```

**R3 — get everything onto GitHub.** 154 commits exist on one disk only, across
39 unpushed branches. One whole service (`unified3-ai-service`) has never been
pushed anywhere at all. And the six `central-*` services that superadmin depends
on were, as of 18 September, not fully in version control either.

Until R3 is done, **two teams cannot safely start**: Part 5 (superadmin) and
Part 10 (AI) would be editing code that exists in one place and could be lost or
overwritten. This project has already lost the source of five running services
once.

**Everything else in Part 1 — branch protection, clean-tree builds, rollback —
should land by Day 2 as well**, because without them nothing any team builds can
be deployed safely.

---

## The four hand-offs to schedule

These are the only other places where one team genuinely waits on another. Put
each one in a calendar with a named person on both sides.

| # | What | Who produces it | Who is waiting | When |
|---|---|---|---|---|
| **1** | **The role model** — per-company role trees (Part 6, item C1) | Part 6 | Part 5 (superadmin's access check, A4) and Part 10 (report scoping) | **Day 2.** Publish it even if unfinished |
| **2** | **The usage meter** — counters and the allowance-to-wallet switch (Part 9, items P1 and P2) | Part 9 | Part 10, so AI minutes and AI replies are counted against the plan (X5) | **Day 4** |
| **3** | **Provisioning end to end** (Part 5, item A6) — a brand-new company gets a number and makes a call with **nobody touching anything** | Part 5 | Get Started, and Part 10's AI receptionist test (X6) | **Day 4** |
| **4** | **Campaign number release** (CC-9) — Part 7 owns the fix, Part 8 owns the test | Part 7 | Part 8 | **Day 5** |

**That is it. Four hand-offs.** Everything else runs from Day 1 to Day 5 without
waiting for anyone.

---

## Get Started connected to the website — you are right, and I was wrong to rank it low

You flagged this and it deserves its own section, because **I under-weighted it in
the plan and I am correcting that here.**

`docs/PROGRAM-BOARD.md` row **Q-3** records Get Started / onboarding polish as
**"secondary"**. That decision was correct **at the time** — it was made on
18 September, when the owner's stated goal was *"expand existing customers: the
companies already on the platform get more working features."*

**Launching inverts that goal.** A self-serve product's entire business is the
path from a stranger on the marketing site to a paying customer with a working
phone. **That decision on the board is now out of date and should be reversed.**

### Why it is the hardest item in the plan

It is the only thing that **crosses every single lane**:

| Step of the journey | Owned by |
|---|---|
| Visitor reads the pricing page on the public website | *nobody — see below* |
| Clicks sign up, lands in Get Started | Part 5 |
| Completes sign-up | Part 5 — **and it has a known failure at the final step from a stale one-use captcha token** |
| Picks a plan and pays | Part 9 |
| Gets a phone number | Part 5 (provisioning) |
| Registers a softphone and makes a call | Part 7 |
| Is charged correctly next month | Part 9 |

**Something that crosses six teams is the thing that falls between them.** It is
nobody's job by default, which is exactly how it ends up unfinished on
30 September.

### What I recommend

**Do not create an eleventh team for it.** Instead:

1. **Make it Part 5's number-one job**, ahead of everything else in that brief.
   It is already items A2 and A6; treat them as the whole point of that team.
2. **Run a daily fifteen-minute checkpoint on this one journey**, with one person
   from Parts 5, 7 and 9. Every day, somebody tries to sign up as a new customer
   and reports how far they got. That number — "I got to step 4 of 7" — is the
   single best measure of whether you launch on 1 October.
3. **Decide who owns the public marketing website.** Three plans are decided at
   $30 / $40 / $50. Is the public site saying so? **This is not in any of the ten
   briefs**, because it is not in this repository. If nobody owns it, the sign-up
   button leads from a page that advertises the wrong thing.

Part 4's test T4 already covers sign-up end to end, and **it will fail on Day 1
for the captcha reason** — that is intended. When it turns green, that step is
genuinely done.

---

## What "all together" actually costs you

I would not be doing my job if I only gave you the upside.

**The risk of parallel work is not the building. It is the joining.** Six teams
each produce something that works on its own branch, and on Day 6 they meet for
the first time. That is when the real problems appear: two teams changed the same
shared record, a role change broke a report, the billing fix assumed a permission
that the security team removed.

**This is why Day 5 and Day 6 exist in the calendar and why they are not
negotiable:**

- **Day 5 — feature freeze.** Anything not in a pushed branch by Friday evening
  does not ship on 1 October. No exceptions, or 1 October becomes 8 October.
- **Day 6 — integration day.** All branches merge into one release branch. Nobody
  builds anything new. The whole day is for making six sets of work agree.
- **Day 7 — bug fixing only**, plus the backup restore rehearsal.

If you take one thing from this document, take that: **you can build in parallel
as long as you stop building in time to join it together.** Teams that build
until Day 9 produce ten working branches and zero working products.

---

## The picture, in one table

| Part | Starts | Waits for | Must land by |
|---|---|---|---|
| **1 — Release safety** | Day 1 | **nothing — go first** | **Day 2** |
| **2 — Backup & recovery** | Day 1 | nothing | Day 7 (restore rehearsal) |
| **3 — Security** | Day 1 | nothing. Coordinate S7 with Part 9 | Day 5 (so the pen test hits fixed code) |
| **4 — Testing** | Day 1 | nothing | Day 4 (so integration is possible) |
| **5 — Superadmin & Get Started** | Day 1 for the audit; **R3 before touching central services** | Part 1 R3; Part 6's role model for A4 | Day 5 |
| **6 — Structure & roles** | Day 1 | nothing. **Publish C1 by Day 2 — two teams need it** | Day 5 |
| **7 — WebRTC & PBX** | Day 1 | nothing | Day 5 |
| **8 — Campaign & compliance** | Day 1. **Start with M1, the SMS legal fix** | Part 7 for CC-9 only | Day 5 |
| **9 — Billing** | Day 1. **Re-verify the column names against 181 first** | nothing | Day 5 |
| **10 — AI, reporting, CRM** | Day 1 for the report audit; **R3 before touching `unified3-ai-service`** | Part 9's meter for X5; Part 5's A6 for X6 | Day 5 |

---

## One last thing about "we are still not 100%"

You are right, and you should stop measuring it that way.

**You will never be at 100%.** No platform is, including the ones you are
measuring yourself against. The question that matters on 1 October is not *is
everything finished* — it is:

> **Can a stranger pay us money, get a working phone, and would we be able to
> fix it or give them their money back if something went wrong?**

Today the answer to the last part is **no** — there is no backup and no rollback.
That is why Parts 1 and 2 outrank every feature in this plan.

Get those two right and you can launch with half the features and grow. Get them
wrong and a complete feature list will not save you.
