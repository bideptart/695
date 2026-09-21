# Launch plan — first version, 1 October 2026

Written 21 September 2026. Ten days of work, ten parts, ten teams.

This document is the master. Each part has its own brief in
`docs/launch-briefs/`. Give a team its brief and nothing else; the brief is
written to be complete on its own.

---

## 1. The honest summary, in plain English

**You already have a large, working product.** That is the most important fact
and it is easy to lose sight of. Measured, not guessed:

| | |
|---|---|
| Front end | ~292,000 lines, 516 page files, 208 routes, 111 admin screens |
| Backend services | 15 running, all with source found (19 Sep) |
| Phone system | FreeSWITCH + Kamailio, live, carrying real calls |
| Tenants on the platform | 82 test companies, 4,164 test users |
| Calls placed in 7 days | 12,008 |
| Recordings uploaded in 14 days | 666 |

Calls connect. Numbers route. Voicemail records. Menus answer. People sign in,
get roles, get numbers. Cards are charged through Stripe. Campaigns dial.
Chatbots answer. A customer could be shown this today.

**And in the last three weeks, most of the things we thought were broken turned
out to be working.** Of the 42 parity rows examined on 20 September, **20 were
already working**. Queue ring strategies, caller ID, away dates, extension
assignment, country blocking, MFA and SSO were all written down as broken and
are all live. Four separate "this feature is missing" findings turned out to be
someone searching for the wrong *name*.

So the gap between here and a first launch is **smaller than the feature list
suggests** — but it is in a different place than you think.

### What is actually missing is not features. It is release safety.

These are the facts that would stop me signing off a launch, and none of them
are on your list:

| # | The problem | Where it is recorded |
|---|---|---|
| 1 | **The live website matches no commit in git.** It was built from a working tree with 86 uncommitted changes. There is no version to roll back to. It also silently went *backwards* six times in one day. | Board P0-10, `docs/FOR-THE-DEVELOPERS.md` |
| 2 | **There is no database backup.** No cron job, no backup timer, 87 databases on one machine. | Board P0-12 |
| 3 | **Everything runs on one machine.** 181 holds the switch, every API, MySQL, MongoDB, Redis and the recordings. If it dies, the product is gone, not degraded. | `docs/PLATFORM-MAP.md` |
| 4 | **154 commits exist on one disk only**, on 39 unpushed branches, plus one service (`unified3-ai-service`) that has never been pushed anywhere. | Board P0-17, P0-18 |
| 5 | **SMS has no STOP / START / HELP handling.** In the United States that has been a legal requirement since April. The code exists but has never been deployed. | Board PS-2 |
| 6 | **None of the 83 tenant databases track their own migrations.** They have already drifted — `company_settings` exists in 82, `coaching_teams` in 50, `report_schedules` in 25. | Board PS-4 |
| 7 | **An unauthenticated endpoint returns a tenant's database name, plan and payment status** from just an email address. Closing it breaks nothing — it has zero callers. | Board PS-1 |
| 8 | **A retired machine has held a root SSH tunnel into production for five days.** It may be your developer's own tooling. Nobody has said so. | Board Q-5 |

**Launching with items 1, 2 and 3 unfixed means that the first time anything
goes wrong, you cannot go back and you cannot restore.** That is the real risk
on 1 October — not a missing feature.

---

## 2. My recommendation before you hire anyone

**Hire the ten teams. But do not give all ten of them application features.**

Split them like this:

| Teams | What they do | Why |
|---|---|---|
| **3 teams** (Parts 1, 2, 3) | Release safety, backups/redundancy, security | These are the actual launch blockers. They touch servers and scripts, almost never the same application files, so ten strangers cannot collide here. |
| **1 team** (Part 4) | Testing and QA | They write the tests everyone else is judged by. They must start on day 1, not day 8. |
| **6 teams** (Parts 5–10) | Product features, one area each | Each owns a separate lane of the codebase. |

**The risk I want you to hear once, then I will stop:** ten outside companies
joining a 292,000-line codebase they have never seen, in ten days, will spend
days 1–3 learning rather than building. That is normal and it is not their
fault. Expect roughly **6 useful days per team, not 10.** The briefs are written
to absorb that — every part has a "must land" section and a "nice to have"
section, and the must-land sections are sized for six days.

**One builder per feature.** If two teams edit the same files, you lose more
than you gain. The briefs assign files explicitly.

---

## 3. What "first version launch" means on 1 October

Agreeing this now prevents ten different definitions later.

**Launching means:** a new company can sign up on the public website, pay by
card, get a phone number, make and receive calls in the browser and on a desk
phone, run an inbound queue and an outbound campaign, see their reports, and
get their money's worth — and if any of it breaks, we can restore it within an
hour.

**Launching does not mean:** feature parity with any established platform. That
is phase two, three and four. Nothing in this plan tries to reach it.

**Hold this line.** The single biggest threat to 1 October is someone deciding
mid-sprint that one more feature belongs in version one.

---

## 3a. Owner decisions on record — 21 September 2026

| Decision | Answer | What it changes |
|---|---|---|
| **Which brand launches on 1 October** | **MyCountryMobile only.** Acepeak follows in phase two | Every test in every brief runs **once**, not twice. Anything Acepeak-specific is out of scope. Part 5A item W6 is closed |
| **Is the launching brand's Stripe key live** | **Yes — live. Real cards can be charged** | Payments are not a launch blocker. **But it makes accidental real charges possible during ten days of testing** — see the warning below and Part 9 item P0 |
| **Who owns the public marketing website** | **The owner** | It has its own brief, `PART-05A-public-website.md`, for whoever maintains the site — not an eleventh dev company |
| **Get Started connected to the website** | **Promoted to Part 5's number-one job** | Reverses board row Q-3, which called onboarding "secondary". That was right while the goal was expanding existing customers; launching reverses the goal |
| **Terms and privacy policy** | **They need fixing.** Confirmed as work, not investigation | Part 5A item W3, and it starts **Day 1**. The brief now lists the eight things the lawyer must be told the product does |
| **Emergency-calling notice** | **Not needed for launch** (owner, 21 Sep) | Recorded as a deliberate decision. Part 7 item V8 still investigates what the switch does, because it is an hour's work — but it is no longer a blocker. See the note below |
| **Who receives alerts** | **Developer primary, owner as escalation.** Five alerts, checked from **outside** 181 | Part 2 item B8 now specifies which five, who is woken and who is emailed |
| **Fallback launch date** | **Agreed in principle.** Proposed: **Wednesday 15 October 2026** | Needs one word from the owner to fix the date. See section 5a |

### On the emergency-calling decision

The owner has decided a 911 notice is not needed for launch and that decision
stands. **One fact is recorded here so it is a decision and not an oversight:**
in the United States, providers of interconnected voice service have generally
carried emergency-calling and notice obligations for years, and they attach to
the provider rather than to the customer. Whether they apply here depends on
which countries are sold into and how the service is classified — which is a
question for a lawyer, not for this document or for any of the ten teams.

**Cost of settling it: one sentence in an email.** A lawyer is already being
engaged for the terms and privacy rewrite. Part 5A item W5 adds the question to
their list. If the answer is "no obligation", the item closes permanently. If it
is anything else, it reopens before launch rather than after a customer needs it.

---

### ⚠️ The live Stripe key is a hazard for the next ten days

You are about to give roughly twenty-five people from ten outside companies a
system wired to a **live** payment account. The danger is not malice, it is a
tester clicking "buy plan" on the wrong environment.

**Three rules, and they belong in every team's induction on Day 1:**

1. **Nobody tests payments against the live key.** Stripe test-mode keys only,
   in every local and staging environment.
2. **The live key does not leave 181.** It is not copied into a `.env` on a
   developer laptop, not pasted into a chat, not committed. Four of six
   service repositories have already committed `.env` files once — Part 1 item
   R3 is cleaning that up, and Part 3 item S10 rotates what leaked.
3. **One real charge, once, deliberately.** Part 9 item P0 proves a real card
   works end to end, on a small amount, refunded immediately, with the owner
   present. That is the only live charge before 1 October.

---

## 4. The ten parts

| # | Part | Team profile | Blocks others? |
|---|---|---|---|
| **1** | Release safety, environments and rollback | DevOps / release engineering | **Yes — everything** |
| **2** | Backup, redundancy and disaster recovery | Infrastructure / SRE | Yes — launch sign-off |
| **3** | Security hardening and external penetration test | Application security | Yes — launch sign-off |
| **4** | Testing and quality assurance | QA automation | Yes — every other part's proof |
| **5** | Superadmin, reseller, tenant provisioning **and Get Started** | Full-stack | No |
| **6** | Company structure, roles, permissions, contact centre model | Full-stack + security | Partly — Part 5 and 9 |
| **7** | Cloud PBX and WebRTC calling | VoIP / FreeSWITCH | No |
| **8** | Outbound campaigns, dialler and telecom compliance | VoIP + compliance | No |
| **9** | Billing, plans, metering and payments | Full-stack + payments | No |
| **10** | AI, reporting and CRM integrations | Full-stack + data | No |

**Sequencing — do these run one after another, or together?**
They run **together**. Only Part 1 must finish first, and there are four
hand-offs to schedule. The full answer, with the reasoning, is in
`docs/LAUNCH-SEQUENCING.md`.

**The public marketing website is owned by the owner** (confirmed 21 September).
It is not in this repository, so it has its own short brief —
`docs/launch-briefs/PART-05A-public-website.md` — for whoever already maintains
the site, not for one of the ten development companies. **It also raises a
decision nobody had surfaced: the product is white-labelled across at least two
brands, and which brand launches changes what every team tests.**

**Correction to this plan, 21 September:** I ranked **Get Started connected to
the website** too low. Board row Q-3 calls onboarding "secondary", which was
right when the goal was expanding existing customers — **launching reverses
that**. It is now Part 5's number-one job and needs a daily cross-team
checkpoint, because it is the only journey that crosses six teams and so belongs
to none of them by default. See `docs/LAUNCH-SEQUENCING.md`.

Briefs, one file each, in `docs/launch-briefs/`:

```
PART-01-release-safety.md        PART-06-structure-roles.md
PART-02-backup-redundancy.md     PART-07-pbx-webrtc.md
PART-03-security.md              PART-08-campaigns-compliance.md
PART-04-testing-qa.md            PART-09-billing.md
PART-05-superadmin.md            PART-10-ai-reporting-crm.md
PART-05A-public-website.md       (owner's own site — not a dev team)
```

---

## 5. The ten-day calendar

| Day | Date | What happens |
|---|---|---|
| 0 | Sun 21 Sep | Briefs handed out. Access requested. Teams read. |
| 1 | Mon 22 Sep | Every team has repo access and a running local build. Parts 1–4 start immediately. |
| 2 | Tue 23 Sep | **Part 1 must deliver a tagged, reproducible build and a working rollback.** Nothing else deploys until it does. |
| 3 | Wed 24 Sep | Feature teams' first branches pushed. Backups running nightly (Part 2). |
| 4 | Thu 25 Sep | First full deploy to staging through the new pipeline. Part 4's smoke suite runs green. |
| 5 | Fri 26 Sep | **Feature freeze for anything not already in a pushed branch.** |
| 6 | Sat 27 Sep | Integration day. All branches merged to a release branch. Part 3 pen test starts against it. |
| 7 | Sun 28 Sep | Bug fixing only. Restore rehearsal (Part 2) — a database is deleted and brought back, timed. |
| 8 | Mon 29 Sep | Release-candidate deploy. Full manual pass on the 20 journeys in Part 4. |
| 9 | Tue 30 Sep | Go / no-go meeting. Pen-test findings triaged: criticals fixed or launch slips. |
| 10 | Wed 1 Oct | **Launch.** Deploy, then live-verify by making a real call and taking a real payment. |

**Day 5 is the one that matters.** A feature not pushed to a branch by Friday
evening does not ship on 1 October. No exceptions, or 1 October becomes
8 October.

---

## 5a. If Day 9 says no — the fallback date

**Agreed in principle by the owner, 21 September.** Proposed date:
**Wednesday 15 October 2026**, two weeks after the target.

**Why agreeing this now matters more than the date itself.** On Day 9 somebody
will know something is not ready. If the only options are "launch anyway" or
"admit we failed", people choose the first, quietly. If there is already a second
date on the calendar, saying "this needs the extra two weeks" costs nothing and
gets said out loud. **You are not planning to fail — you are removing the
incentive to hide.**

### What decides go or no-go on Day 9

Not a feeling, and not a percentage. Four questions with yes/no answers:

| # | Question | Owned by |
|---|---|---|
| 1 | Can we **restore a database** from last night's backup? Proven, timed, on Day 7 | Part 2 |
| 2 | Can we **roll back** the live site to the previous version in under ten minutes? Proven | Part 1 |
| 3 | Does a **brand-new company sign up, pay, get a number and make a call** with nobody touching anything? | Part 5 |
| 4 | Are there any **critical findings** left from the penetration test? | Part 3 |

**Any "no" among the first three is a no-go.** They are not features — they are
whether you can sell, and whether you can recover. Question 4 is a judgement
call the owner makes in writing.

Everything else — a missing report, a half-finished screen, a CRM that only does
one of two systems — **is not a reason to delay.** Launch and add it.

---

## 6. Rules every team follows

These are not negotiable and every brief repeats the pointer to them.

1. **Commit, push, pull request, merge, deploy and live-verified are six
   different things.** Say which one you mean. See `docs/WORKING-AGREEMENT.md`.
2. **Push to a named branch on day one.** Backup comes before testing. This
   project has already lost the source of five running services once.
3. **No team marks its own work done.** Your state is CLAIMED. Someone else
   confirms it. See `docs/PROGRAM-BOARD.md` for the seven status words.
4. **Nobody deploys without the owner's written approval**, and never while
   another team is deploying. The owner's own developer performs deploys.
5. **One team per feature area.** Do not edit files assigned to another part.
6. **Do not ship a control that does nothing.** A setting that saves and is
   never read is worse than no setting — it looks finished. Either ship the
   behaviour with it, or label it honestly as not active yet, reusing the
   label pattern already in the codebase.
7. **Never write a competitor's name into the product** — not in screen text,
   not in a code comment, not in a branch name.
8. **A zero result proves nothing until the same search finds something you
   know is there.** Four "missing feature" findings on this project were
   someone searching the wrong name. Always run a control.
9. **Name the machine every piece of evidence came from.** Five findings were
   once evidenced against a retired server and had to be thrown away.

---

## 7. What you did not ask about, and should

You asked me to say if you missed anything. These are not in the ten briefs
because they are not engineering — but every one of them can stop a launch.

### Legal and regulatory

| Item | Why it matters |
|---|---|
| **SMS STOP / START / HELP** | A US legal requirement since April. Part 8, item M1. **This is the hardest blocker on the list.** |
| **10DLC registration** | Must be updated after M1, and not before. |
| **Emergency calling (911 / E911)** | Selling phone service usually carries an emergency-calling obligation and a customer notice. Part 7, item V8 — but the *legal* side is yours, not a developer's. |
| **STIR/SHAKEN attestation** | Outbound calling without it gets labelled spam and blocked. Part 8, item M10 investigates. |
| **Terms of service, privacy policy, acceptable use, DPA** | You cannot take a payment without them. Nobody on the ten teams will write these. |
| **Telecom taxes and USF** | `plan/calculate-tax` exists server-side, which is a good start. Whether it is *right* for the states you sell into is an accountant's question. |
| **Number porting (LNP)** | Customers will ask on day one. Decide now whether the answer is "yes", "soon" or "no". |
| **TCPA / campaign consent** | Part 8 items M3–M6. The rules are yours to confirm for your markets; I am not qualified to. |

**Recommendation: get a telecom lawyer to review the first four this week.**
They are cheaper than the fine and far cheaper than a carrier suspending you.

### Running a business, not just a platform

| Item | Why it matters |
|---|---|
| **Support** | Who answers at 2am on 2 October? Part 5, item A8 gives them the tools; you need the people and the hours. |
| **On-call rota** | Part 2, item B8 will start sending alerts. Someone has to receive them. |
| **Status page** | When something breaks, customers checking a page beats customers phoning you. |
| **Refund and cancellation policy** | Needed before the first card is charged, not after the first complaint. |
| **Pricing page and public website** | Three plans are decided at $30 / $40 / $50. Is the public site saying so? |
| **A real trial** | What does a prospect get before paying, and what stops them abusing it? |
| **Onboarding for the customer** | Board row Q-3. The owner deferred it as secondary. **At launch it stops being secondary** — a self-serve product lives or dies here. |

### Things I would change about your plan

1. **Do not launch with one server.** 181 holds the switch, every API, all 87
   databases and the recordings. Part 2 documents the rebuild, but ten days is
   not enough to build real redundancy. **Launch small and deliberately** —
   a handful of paying customers you can phone personally — rather than
   marketing hard on 1 October.

2. **Ten days of ten teams is expensive.** Roughly 25 people for two weeks. If
   money is a constraint, the ranking is: **Parts 1, 2, 3 and 4 are worth more
   than Parts 5 to 10 combined.** A launch with fewer features and a working
   backup is a business. A launch with every feature and no rollback is a
   liability.

3. **Give each team a named person on your side.** Ten companies asking you
   questions directly will consume your entire fortnight.

4. **Decide now what happens if the go/no-go on Day 9 says no.** The answer
   "we launch anyway" is how platforms get their first outage in week one. My
   recommendation is a two-week fallback date, agreed in advance, so nobody
   feels they have to hide bad news on Day 9.

---

## 8. What I could not verify, and where this plan may be wrong

Stated plainly so nobody treats this document as more certain than it is.

- **Team capacity is a guess.** "Six useful days out of ten" is judgement, not
  measurement.
- **The board's states are mixed.** 35 rows are OPEN, 17 CLAIMED (builder says
  done, nobody retested), 14 CONFIRMED. Any CLAIMED row a brief relies on may
  turn out to be incomplete.
- **I have not run the application.** Everything here is read from the
  repository, the board and the audit documents on server 215. Nothing in this
  plan was proven by clicking a screen.
- **Effort sizes in the briefs are ranges, not commitments.** They exist to
  catch a brief that is obviously too big for ten days, not to hold a team to a
  number.
- **Parts 5 and 10 are the least researched.** Superadmin and the AI/reporting
  surface have had less audit attention than calling, queues and billing, so
  their briefs carry more "investigate first" and fewer measured facts.
