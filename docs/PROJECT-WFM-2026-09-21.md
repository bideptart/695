# Project — Workforce Management, phase 1 and phase 2

Written 21 September 2026. Reference products studied: **Dialpad WFM** and **Genesys Cloud WFM**.
**Nothing here is built. Nothing is CLAIMED, TESTED or CONFIRMED.**

Never write a rival's name into the product — not in UI text, not in a code comment, not in a
migration name. This document is an internal study note; the product says "Workforce".

Companion documents:
- `docs/CONTACT-CENTRE-FEATURE-RESEARCH-2026-09-21.md` — where WFM sits among everything else.
- `docs/CC-AUDIT-AGENT-REPORTING.md` — the existing workforce evidence, second-hand.
- `docs/BUILD-CC-AI-2026-09-21.md` — item **W0** there gates this whole project.

---

## 1. What I actually read

| Source | What it gave |
|---|---|
| **Genesys public API spec**, `api.mypurecloud.com/api/v2/docs/swagger` — 22 MB, no auth, downloaded 21 Sep | **269 WFM paths, 343 operations.** The exhaustive object model. This is the spine of the whole document |
| **Dialpad WFM** marketing page, `dialpad.com/features/workforce-management-software` | Nine named capabilities. Their help centre returns 403 to a plain fetch, so this is the thinner source |
| **This repository** | `src/pages/reports/workforce/*`, `src/lib/workforce.ts`, `src/lib/break-reasons.ts`, `src/hooks/use-workforce.ts` — read directly |

An API spec beats prose: it is exhaustive, precise and cannot hand-wave. Almost every structural
claim below is from the spec, not from a blog.

---

## 2. The two rules that decide everything

Reading 343 operations side by side, two principles decide where every WFM capability sits.

### Rule 1 — Demand and supply are separate objects, planned at different levels

Their WFM splits into **Business Unit** (the planning side) and **Management Unit** (the people side):

| Business Unit owns | Management Unit owns |
|---|---|
| Forecasts, planning groups, service goals, activity codes, capacity plans, published schedule weeks, schedule bids, time-off plans and limits, shift trading | Agents, work plans, work plan rotations, time-off requests, adherence |

**Why this matters:** a forecast is about *work arriving*. A work plan is about *a person's contract*.
Mixing them is why home-grown rota tools stop scaling — the moment one team works a different
week to another, a single flat schedule table cannot express it.

> **Decision for the owner (section 9, question 1).** My recommendation is **do not copy the two
> level hierarchy in phase 1.** Use company = business unit, team = management unit, implicitly.
> Their hierarchy exists for 5,000-seat enterprises. Adding it before a customer needs it costs
> real money and buys nothing.

### Rule 2 — The activity code carries the accounting, so nothing else has to

Every scheduled minute has an **activity code**, and the code carries two booleans:
`countsAsPaidTime` and `countsAsWorkTime`. Their eight categories are
`OnQueueWork, Break, Meal, Meeting, OffQueueWork, TimeOff, Training, Unavailable`.

That is the whole shrinkage and occupancy model. Occupancy, utilisation, shrinkage and paid-hours
reporting all fall out of those two flags. No separate configuration anywhere.

**We already have this.** `src/lib/break-reasons.ts` defines:

```
break           paid ✓  work ✗  shrinkage planned
meal            paid ✗  work ✗  shrinkage planned
meeting         paid ✓  work ✓  shrinkage planned
training        paid ✓  work ✓  shrinkage planned
off_queue_work  paid ✓  work ✓  shrinkage —
time_off        paid ✗  work ✗  shrinkage planned
unavailable     paid ✗  work ✗  shrinkage unplanned
```

That is their model, one category short (`on_queue` is a block code, not a category), **plus a
`shrinkage` field they do not expose that way.** This is the single biggest head start in the
project and it must not be rebuilt.

---

## 3. Honest audit — where we stand against the reference

| Their capability | What exists here | Does anything act on it | Verdict |
|---|---|---|---|
| **Activity codes** with paid/work flags | `ACTIVITY_CATEGORIES` in `break-reasons.ts`, with shrinkage | Break screens and reports read it | **Already correct. Leave alone** |
| **Schedules** — blocks per person per day, publish | `reports/workforce/schedules.tsx`, `useSaveSchedules`, `usePublishSchedules` | Live endpoints claimed on 181 | **Built, unverified** |
| **Work plans** — the contract constraints | 3 fixed templates: Day, Early, Late | Templates only paint blocks | **Gap. Phase 2** |
| **Forecast** — saved, versioned, per interval | Computed live in `coverage.tsx`, never stored | Coverage screen only | **Gap. Phase 1** |
| **Forecast method** | Average of last 4 same weekdays | — | **Equal to their `HistoricalWeightedAverage`.** Their basic tier is the same maths |
| **Service goals** — SL%, ASA, abandon target | None. A single "occupancy %" box | — | **Gap. Phase 1 — this is the missing spine** |
| **Planning groups** — queues → goal | None | — | **Gap. Phase 1** |
| **Staffing maths** | `need = calls × handle ÷ 1800 ÷ occupancy` | Coverage screen | **Divergence. Not Erlang. Phase 1** |
| **Adherence** — % and conformance | `reports/workforce/adherence.tsx` | Reads agent-day rows | **Built, unverified. Missing the state machine** |
| **Adherence states** — `InAdherence, OutOfAdherence, Unscheduled, Unknown, Ignored, Explained` + impact | None. Just a number | — | **Gap. Phase 1** |
| **Real-time adherence** — live, now | None. Historical only | — | **Gap. Phase 1** |
| **Exceptions and explanations** — agent explains, supervisor accepts | None | — | **Gap. Phase 1** |
| **Time off** — request, approve, deny | `reports/workforce/time-off.tsx` | Live endpoint claimed on 181 | **Built, unverified** |
| **Time-off policy** — balances, daily limits, waitlist, auto-approve | None | — | **Gap. Phase 1** |
| **Agent's own schedule view** | Not found | — | **Gap. Phase 1** |
| **Next activity reminder** | None | — | **Gap. Phase 1** |
| **Shrinkage / occupancy report** | Flags exist, no report | — | **Gap. Phase 1 — cheap, flags already there** |
| **Automatic schedule generation** | None. Rotas are typed | — | **Gap. Phase 2** |
| **Intraday re-forecast** | None | — | **Gap. Phase 2** |
| **Shift trading** between agents | None | — | **Gap. Phase 2** |
| **Schedule / work-plan bidding** | None | — | **Gap. Phase 2** |
| **Capacity planning** — hiring, attrition, FTE | None | — | **Gap. Phase 2** |
| **Multi-channel forecast** (chat, email) | Voice only | — | **Gap. Phase 2** |

---

## 4. The vocabulary map

Translate deliberately. Never import their word.

| Their word | Our word | Note |
|---|---|---|
| Business Unit | **Company** | Not a new object in phase 1 |
| Management Unit | **Team** | Not a new object in phase 1 |
| Activity Code | **Break reason / activity** | Already ours, already right |
| Work Plan | **Shift pattern** | Phase 2 |
| Planning Group | **Planning group** | Same word is fine; nothing else uses it |
| Service Goal Template | **Service target** | "Goal template" is jargon |
| Shift Trade | **Shift swap** | Plainer |
| Schedule Bid | **Rota bidding** | |
| Shrinkage | **Time not on customers** in the UI; *shrinkage* in the data | The word means nothing to a twelve-year-old |
| Adherence | **Keeping to the rota** in the UI; *adherence* in reports | |
| Conformance | **Hours worked vs hours planned** | Genuinely different from adherence; see §6 |

**Watch for:** adherence and conformance are not synonyms and both are already in our code.
Adherence asks *"were you doing the right thing at the right time?"*. Conformance asks
*"did you work the right number of hours, regardless of when?"* An agent who works their full
eight hours but shifted by two hours has 100% conformance and poor adherence. Say so on screen.

---

## 5. Phase 1 — "A rota you can trust"

**The goal in one sentence:** a supervisor can plan a week against a real service target, agents
can see their own rota on their phone, and adherence is live, explainable and honest.

**No solver, no AI, no automatic generation.** Phase 1 makes what exists correct and fills the
spine that is missing. Everything here is ordinary engineering.

### Order matters. This is the dependency chain.

```
W0  Audit what exists            <- gates everything
 │
P1.1 Service targets  ─┐
P1.2 Planning groups  ─┴─> P1.3 Saved forecast ──> P1.4 Erlang staffing ──> P1.5 Coverage rebuilt
 │
P1.6 Adherence state machine ──> P1.7 Real-time adherence ──> P1.8 Exceptions
 │
P1.9 Agent's own rota ──> P1.10 Next activity reminder
 │
P1.11 Time-off policy
P1.12 Shrinkage & occupancy report   (independent, cheap, do it any time)
```

### The items

| ID | Item | Why it is here | Rough size |
|---|---|---|---|
| **W0** | **Audit the four existing workforce screens on 181** | Everything below assumes they work. Second-hand evidence only. See `docs/BUILD-CC-AI-2026-09-21.md` | 1 day, auditor |
| **P1.1** | **Service targets** — per group: service level % in X seconds, target answer speed, max abandon % | Today the coverage screen asks for an "occupancy %". That is not a service target, it is a staffing knob. Without a real target there is no correct answer to "how many people" | S |
| **P1.2** | **Planning groups** — a named group of queues that shares one service target | Their `PlanningGroup` maps route paths to a service goal. Ours maps queues to a target. Without it, one company with a sales queue and a support queue gets one blended, wrong number | M |
| **P1.3** | **Saved forecast** — a stored, versioned, per-15-minute forecast for a week, per planning group, that a human can adjust and then publish | Today the forecast is recomputed on the fly and vanishes. You cannot compare forecast to actual, cannot see who changed what, cannot schedule against a number nobody agreed | L |
| **P1.4** | **Erlang staffing** — replace `÷ occupancy` with Erlang C, and Erlang A where abandonment matters | `pyworkforce` does this. Our current arithmetic systematically under-staffs at peak and over-staffs off-peak, because the relationship between load and agents is not linear | M |
| **P1.5** | **Coverage screen rebuilt** on P1.3 + P1.4 | Same screen, real numbers underneath, showing forecast / required / scheduled / gap per half hour | M |
| **P1.6** | **Adherence state machine** — `InAdherence, OutOfAdherence, Unscheduled, Unknown, Ignored, Explained`, plus impact positive/negative/neutral | A bare percentage cannot distinguish "no rota published" from "ignored this deliberately" from "0% adherent". All three currently look the same or fall back to "Needs schedules" | M |
| **P1.7** | **Real-time adherence** — a live board showing, right now, each agent's scheduled activity vs actual, and for how long | This is the one WFM feature supervisors use every day. We already emit agent status over a socket (`src/context/socket-events-context.tsx`, `speech-text-tab.tsx` proves the pattern). This is joining two things we have | M |
| **P1.8** | **Exceptions and explanations** — an agent explains an out-of-adherence stretch; a supervisor accepts or rejects; accepted ones stop counting against them | Without this, adherence becomes a stick and agents stop trusting it. Their spec has a whole `adherence/explanations` sub-resource for exactly this reason | M |
| **P1.9** | **The agent's own rota** — my shifts this week, on mobile | Dialpad's agent-facing self-service is half their WFM pitch. A rota a supervisor can see and an agent cannot is not a rota | M |
| **P1.10** | **Next activity reminder** — "Break in 5 minutes" | Their `UserNextActivityReminder` with a `suppressOnTimeReminder` flag. Cheap, and it is what actually moves adherence upward | S |
| **P1.11** | **Time-off policy** — annual balance per person, a daily cap on how many can be off, auto-approve within the cap, waitlist beyond it, and refusal reasons the agent can read | Today it is request/approve/decline with no rules. Their `substatus` list names the real cases: `InsufficientBalance`, `BlockedDate`, `AutoApproved`, `Waitlisted`, `AdvanceTimeElapsed` | L |
| **P1.12** | **Shrinkage and occupancy report** | The `paid` / `work` / `shrinkage` flags already exist on every activity. This is a report over data we already have. Cheapest item in the project | S |

### What phase 1 deliberately does not do

- **No automatic rota generation.** Rotas are still typed or templated. That is phase 2.
- **No business unit / management unit hierarchy.** Company and team, implicitly.
- **No multi-channel forecasting.** Voice only. Chat and email volumes are not yet reliable.
- **No shift trading or bidding.** Both need work plans to exist first.
- **No AI anywhere in phase 1.** WFM must be trusted before it is clever.

---

## 6. Phase 2 — "A rota that builds itself"

**The goal in one sentence:** the supervisor states the rules once, and the system produces the
rota, keeps it valid through the day, and lets agents trade shifts without a manager in the middle.

Phase 2 cannot start until phase 1's forecast and service targets exist, because a solver with
nothing to aim at produces a confident, wrong answer.

| ID | Item | Why it is here | Rough size |
|---|---|---|---|
| **P2.1** | **Shift patterns (work plans)** — the constraint object | This is the heart of phase 2, and their `WorkPlan` is a ready-made specification. See the field list below | L |
| **P2.2** | **Automatic schedule generation** — Timefold Solver or OR-Tools CP-SAT, against shift patterns + the published forecast | The solver is free and Apache-2.0. The work is modelling, not algorithms | XL |
| **P2.3** | **Intraday management** — re-forecast the rest of the day every 15 minutes against what actually arrived, and show the new gap | Their `businessunits/intraday`. Dialpad calls it "adjust schedules in real time" | L |
| **P2.4** | **Shift swaps between agents** — agent offers, agent accepts, rules check it, supervisor approves only if the rules say so | Their spec has **20 operations** across `shifttrading` and `alternativeshifts`. That size is a warning: the matching and rule-checking is the work, not the UI | L |
| **P2.5** | **Rota bidding** — agents rank the shift patterns they want for next quarter; the system allocates by seniority or performance | `schedulebids` 14 ops, `workplanbids` 13 ops, `users/workplanbidranks` 3 ops | L |
| **P2.6** | **Capacity planning** — long range: given this forecast and this attrition rate, how many people must we hire and when | Their `capacityplans` 13 ops. This is what a contact-centre director buys WFM for | L |
| **P2.7** | **Multi-channel forecasting** — chat, email, messaging, each with its own concurrency | An agent handles three chats at once and one call. The staffing maths is genuinely different | M |
| **P2.8** | **AI agents in the rota** | Dialpad's 2026 direction: the WFM layer allocating work across humans and bots by skill and demand. Only possible once both layers exist and are trusted | M |

### The shift pattern object — copy this, do not invent it

Their `WorkPlan` is not a feature list, it is a **constraint model**, and it maps almost field for
field onto what a solver consumes. This is the most valuable single artefact in the 343 operations:

| Constraint | Field |
|---|---|
| Weekly paid time | `constrainWeeklyPaidTime`, `weeklyExactPaidMinutes`, `weeklyMinimum/MaximumPaidMinutes`, `flexibleWeeklyPaidTime` |
| Rest between shifts | `constrainMinimumTimeBetweenShifts`, `minimumTimeBetweenShiftsMinutes` |
| Consecutive working days | `constrainMaximumConsecutiveWorkingDays`, `maximumConsecutiveWorkingDays` |
| Weekends | `constrainMaximumConsecutiveWorkingWeekends`, `maximumConsecutiveWorkingWeekends`, `maximumWorkingWeekendsPerPlanningPeriod` |
| Days off | `minimumWorkingDaysPerWeek`, `minimum/maximumDaysOffPerPlanningPeriod`, `optionalDays` |
| Start-time consistency | `shiftStartVarianceType` (`ShiftStart` \| `ShiftStartAndPaidDuration`), `shiftStartVariancePeriod`, `shiftStartVariances` |
| Per shift | `flexibleStartTime`, `earliest/latestStartTimeMinutesFromMidnight`, `startIncrementMinutes`, `minimum/maximumPaidTimeMinutes`, `minimum/maximumContiguousWorkTimeMinutes`, `dayOffRule` (`NextDayOff` \| `PreviousDayOff`) |
| Breaks inside the shift | `activities[]` on each shift |

**Every one of those is a hard or soft constraint in a solver.** Model the object first, then the
solver almost writes itself. Build the solver first and you will discover these one bug at a time.

> Note `flexibleWeeklyPaidTime`, `flexibleStartTime`, `flexiblePaidTime` and the `constrainX`
> booleans beside every limit. The pattern is: **every constraint can be switched off.** A rigid
> model that assumes all constraints always apply cannot express a part-time contract. Copy the
> pattern, not just the fields.

---

## 7. What we should deliberately not copy

Studying a reference is also deciding what to leave.

1. **The business unit / management unit split** — enterprise scale we do not have. Revisit when a
   single customer has more than a few hundred agents.
2. **`historicaldata/bulk` import** — they need it because customers migrate in from older WFM
   tools. Nobody is migrating into us yet.
3. **`integrations/hris`** — payroll integration. Real money, real value, but not before the rota
   is trusted.
4. **Their forecasting sophistication.** Their basic method is a historical weighted average,
   which we already match. Their `Advanced` method is worth copying *after* P1.3, not instead of it.
5. **Calendar URL feeds** (`calendar/url`, 3 ops) — nice, small, and a phase 3 nicety.

---

## 8. The honesty rules for this project

These have already cost this project real money elsewhere. They apply to every item above.

1. **Never ship a WFM control without its consumer.** A "Generate rota" button that generates
   nothing looks finished and is worse than an empty screen. Ship the behaviour, or ship the
   control wearing the honest "not active yet" label this codebase already uses.
2. **A forecast that returns a confident zero is worse than one that refuses.** The adherence
   screen already gets this right — it says *"Needs schedules"*. Hold every new screen to that bar.
3. **The builder never marks their own work CONFIRMED.** Report CLAIMED; an auditor retests from
   the live system with a control.
4. **Name the host on every piece of evidence.** Five tracker rows were once evidenced against a
   retired machine and had to be thrown away.
5. **Erlang is easy to get subtly wrong.** P1.4 needs a test with a worked example from published
   tables, not just "it returned a number".

---

## 9. Decisions I need from the owner

I have made a recommendation on each. You decide.

1. **Do we need the two-level company/team planning hierarchy in phase 1?**
   *My recommendation: no.* Company and team, implicitly. Add it only when a customer's size
   forces it. Copying it early costs months and buys nothing at our size.
2. **Is phase 1 aimed at our own contact centre first, or at customers?**
   *My recommendation: our own, on 181, for one full week before any customer sees it.* A rota
   tool that is wrong is worse than no rota tool, and we are the cheapest place to find that out.
3. **Erlang C only, or Erlang A as well?**
   *My recommendation: both, from the start.* `pyworkforce` gives both. Erlang C assumes nobody
   ever hangs up while waiting, which is false in every real queue, and the error is always in the
   direction of under-staffing.
4. **Does phase 2 use a solver, or a much simpler rule-based generator?**
   *My recommendation: the solver.* Timefold and OR-Tools are both Apache-2.0 and free. A
   rule-based generator looks cheaper for two months and then cannot express the fourth constraint
   somebody asks for.

---

## 10. Change Cards

### Phase 1 — A rota you can trust

> **What:** Make the staff-rota part of the system correct and complete. Set real service targets,
> save the forecast properly, work out staffing with the standard queueing maths, make "did people
> keep to the rota" live and explainable, show agents their own shifts, and add real time-off rules.
> **Why:** Four rota screens already exist, but there is no service target to aim at, the forecast
> is thrown away every time, the staffing maths is a rough guess, and agents cannot see their rota.
> **Where:** Staging 181 first. Website plus the campaign service. One branch per item.
> **Customer effect:** None until we choose to turn it on. We use it ourselves first.
> **Risk:** Medium. Nobody is harmed by a wrong rota number, but people stop trusting the tool,
> and trust is very hard to win back. That is why phase 1 has no automation in it at all.
> **Testing:** Every item retested by an auditor against 181, with a control, before it counts.
> The staffing maths is checked against published worked examples, not just "it gave a number".
> **Saving:** Pushed to GitHub on a named branch before any testing.
> **Release:** Saved only, until an auditor confirms each item.

### Phase 2 — A rota that builds itself

> **What:** Write down each person's working rules once, then let the system build the rota,
> keep it right during the day, and let agents swap shifts between themselves.
> **Why:** Typing rotas by hand does not scale past a few dozen people, and it is the main reason
> contact centres buy this kind of software.
> **Where:** Staging 181. New branch. Needs phase 1 finished and confirmed first.
> **Customer effect:** None until turned on.
> **Risk:** High — this is the biggest single piece of work on the whole platform roadmap.
> **Testing:** The generated rota must satisfy every stated rule, proved on real people and real
> contracts, and must be beatable by a human planner on at least one measure before we trust it.
> **Saving:** Pushed to GitHub before testing.
> **Release:** Saved only.

---

## 11. What I did not verify

**Read directly, in this tree, branch `chore/repo-cleanup-20260920`:** the four workforce screens,
`src/lib/workforce.ts`, `src/lib/break-reasons.ts`, `src/hooks/use-workforce.ts`.

**Downloaded and parsed myself:** the Genesys API spec, 21 Sep, 22 MB, 269 WFM paths, 343
operations. Every structural claim about their model comes from that file.

**Second-hand, not retested by me:** that the workforce endpoints are live on 181 and the
arithmetic sits on 215. That is `docs/CC-AUDIT-AGENT-REPORTING.md`, written by someone else.
**Item W0 exists precisely because of this.**

**Weak source:** Dialpad. Their help centre returns 403 to a plain fetch, so everything attributed
to them here comes from one marketing page. Their nine named capabilities all appear above, but I
could not read their field-level detail the way I could read the other product's.

**Not looked at at all:** the running `campaign-api` source on 181; the shape of the schedule and
time-off tables in the database; whether any queue currently carries a service-level target
anywhere else in the product; how agent status events are stored, which P1.7 depends on entirely.

Expect at least one claim above about the live system to be wrong. Most of them are second-hand.
