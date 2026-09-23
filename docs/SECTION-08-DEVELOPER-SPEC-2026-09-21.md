# Developer handover pack — outbound campaigns

**Make what we have work properly.** Every screen, every control, proven on a
live campaign call — and the small number of things that are genuinely unsafe
today, fixed.

**21 September 2026** · For the development team · Twelve sections, one document
· **Nothing here is CONFIRMED**

> **This replaces the earlier version of this document, same day.** Two things
> changed on the owner's instruction. **Agentless campaigns are out of Section 8
> entirely** — they are their own project, with their own compliance question,
> and they must not sit inside a phase-one list. And the aspirational items have
> been cut: local presence, branded caller name, litigant and mobile screening,
> state-by-state rules, campaign sequences, multi-day retry strategy, list
> recycling and cost estimates are **not in this document**. They were features
> we do not have, and this section is now about the product we do.
>
> **Item numbers have been reassigned.** Do not carry a D-number over from the
> earlier version.

---

## Scope, in one paragraph

This is about **a campaign that is running right now**, and everything that has
to work while it does: the dialler placing the call, the ACD finding the right
agent for it, the agent's screen and their call controls, the supervisor watching
it, the recording, the disposition, the wrap-up, and the report afterwards.
**Forty-three of the hundred-odd functions in §8 already work.** The job is to
prove them on a real call, fix what fails, and close the small number of gaps
that are actually unsafe.

**What is not in here.** Agentless campaigns, and everything on the list in the
note above. **The structure this sits inside** — companies, offices, roles,
permissions — is Section 6.

**One vocabulary rule, because three words already mean two things each:**

| Say | For | Never call it |
|---|---|---|
| **Lead group** | A list of people to call | "contact list", which is the personal address book |
| **Member** | A person on a queue | "agent", which here means a person on a campaign |
| **Line** | One concurrent call the dialler holds open | "channel", which is the licence-based inbound limit |

---

# 1 · The story — one campaign call, from dial to report

Eight moments. Each shows a mechanism doing its job — and says plainly where ours
does not. **Six of the eight already work.**

### 1. The dialler decides to place a call

**How it should work.** Before every call the system asks five questions, in
order, and any one stops it: is this number on a do-not-call list; do we have
consent; is it inside the legal window **for this person**; have we called them
too many times already; and is there a line free. A lead stopped by any of them is
**parked with the reason named**, not silently skipped.

**Today.** Four of the five work at dial time with the reason recorded. The fifth
counts **per campaign** rather than per person — see moment 8. And "is there a
line free" has no ceiling to compare against, because **`max_lines` defaults to
zero and zero means unlimited**. That is **D10**.

### 2. A person answers — or a machine does

**How it should work.** An agent must never be handed a voicemail greeting.

**Today.** **This works, and it is enforced on the switch**, not merely stored.
The live dialplan calls `campaign-amd.lua` and the script is in the running
container. Older notes in this repository say "saved, not enforced" — **they are
out of date, do not act on them.**

### 3. The call lands in the ACD and looks for the right agent

**How it should work.** An answered campaign call is not simply thrown at whoever
is free. It goes into the campaign's queue and the ACD picks a person: someone
with the required skill, at the required rating, respecting tiers, priority and
last-agent routing — widening the search if nobody suitable answers.

**Today — and this was missing from every previous version of this document.**
**It already works.** The answered campaign leg is routed into the campaign's own
queue, carrying its skill requirement, its hold music, its audio and a wait
budget. The agent picker that serves it is the same one that serves ordinary
queues, and it is **campaign-aware**: 35 references to campaigns, alongside 125
for skills, 31 for ratings, 39 for tiers, 8 for escalation, 15 for last-agent
routing and 43 for priority — against an invented-name control of 0.

**So the ACD, skills, ratings, tiers, escalation and priority are not a gap.
They are a working feature nobody had written down.** §7 explains how it works.
**Do not rebuild any of it.** What is owed is **proof on a live call** — **D4**.

### 4. The agent's screen fills

**How it should work.** The person's details, the script, and the controls to
handle the call.

**Today.** The dialpad carries the campaign and contact identity on its own SIP
headers, and the script builder is complete. **NOT CHECKED:** exactly what the
agent sees, and whether imported fields reach the screen. **D7** proves it.

### 5. The agent handles the call

**How it should work.** Hold, mute, transfer, conference, take a note — all the
ordinary things, on a campaign call exactly as on any other.

**Today.** Every one of those controls exists in the dialpad. **NOT CHECKED:**
whether they all behave on a **campaign** leg, which takes a different path
through the switch from an ordinary call. That is the single most likely place
for a control that looks fine and does nothing. **D7.**

### 6. A supervisor listens in

**How it should work.** Listen silently, whisper to the agent, or join the call.

**Today — and I got this wrong first time.** My first pass reported monitoring as
absent, because the signing check I ran was for a module name that does not exist:
**listening in is provided by `mod_dptools`, not by a module called
`mod_eavesdrop`.** Asked properly, the switch answers
`eavesdrop — eavesdrop on a uuid — mod_dptools`, against a control where an
invented application name returns *0 total*. The service that drives it carries
listen 22, whisper 15, eavesdrop 10, barge 9 and intercept 9, and is heavily
campaign-aware. **Four real calls in the recording archive were eavesdropped.**

**So monitoring exists and has been used.** What is owed is proof that it works
on a **campaign** call, from the supervisor's screen — **D5**.

### 7. The call is recorded

**Today.** The campaign has its own recording rule and the switch logs it per
campaign call. **NOT CHECKED:** that the recording actually lands and is playable
against the right campaign. **D8**.

### 8. The agent says what happened

**How it should work.** They pick an outcome, it takes effect, wrap-up runs, and
it appears in a report.

**Today.** Three of those four. **The outcome does not take effect** — a
disposition carries a name, a description and a parent, and **no meaning at all**,
so "do not call again" is a word we store and nothing more. That is **D19**. And
the disposition and script-answer reports return nothing, while wrap-up time is
measured on every call and shown nowhere — **D16** and **D17**.

---

# 2 · The path of one campaign call

```
dialler tick
   └── five gates: do-not-call · consent · calling window · attempts · a free line
         └── the switch places the call
               └── machine detection  ──machine──▶  hang up, or leave a message
                     └──person──▶ the campaign's QUEUE
                           └── the ACD picks an agent
                                 skill · rating · tier · escalation · priority · last agent
                                 └── the agent's phone rings, auto-answer connects them
                                       └── screen pop · script · hold/transfer/mute/note
                                             └── supervisor may listen · whisper · join
                                                   └── recording
                                                         └── wrap-up · disposition
                                                               └── report
```

**Two rules that govern the whole chain.**

**Capacity fails open. Permission fails closed.** If a line limit cannot be
calculated, do not limit — a limit nobody can work out must never become zero, or
a customer's phones go silent. But if consent or a do-not-call list cannot be
confirmed, **do not dial**.

**No limit is ever enforced by hanging up a connected call.** Every ceiling here
works by not placing the **next** call. A limit applied at the switch would cut
off a live customer — the exact thing the abandoned-call rules exist to prevent.

## How many calls a customer may have at once

**One line per licence bought, plus one spare.** Five licences, six calls at once.
A hard ceiling of 500 stops one bad database row becoming an unlimited customer,
and the whole thing fails open.

Proven by running the live module, not by reading it:

```
python3 -c "import channel_limit; print(channel_limit.channel_allowance(5))"   →  6
```

**But that only counts calls coming IN.** One place in the live call brain applies
it, inside the inbound path — found with a control. Calls out from a handset are
counted only if international. **Campaign calls are deliberately excluded**, and
the live comment says so. **D11** puts the figure on screen; **D20** and **D21**
close the outbound side in phase two.

---

# 3 · The shape of a campaign

```
Campaign
  ├── identity      name, description, country, site, start and end dates
  ├── mode          preview | progressive | predictive | inbound
  ├── lead groups   which lists it calls
  ├── people        members, and the skills they must hold
  ├── numbers       caller-ID pool, and whether to rotate
  ├── dialerSetting ~30 keys: pacing, timers, retry, compliance
  ├── media         welcome · hold · no-agent-available
  ├── queue         the ACD queue the answered call lands in
  ├── script        and the dispositions the agent may choose
  └── inbound       what happens when somebody rings the number back
```

## The one rule about `dialerSetting`

**It is a single shared object written by five different screens.** Every save
must **merge** into it. A screen that reads it, changes one key and writes the
whole object back **deletes what its neighbours own**.

## Two storage facts before anybody writes code

- **The dialler service is Mongoose. There is no migration step** — but existing
  campaigns will not carry a new key. Every read needs a default, never an
  assumption that the key is there.
- **The call brain is Python against MySQL and does need explicit schema
  changes**, through a patch script that backs up, compiles, compares checksums
  and ships a named rollback. Copy
  `backend-patches/fs-xml-api/apply-licence-channels.sh`; do not invent a second.

---

# 4 · Who may do what, while a campaign is running

| Who | May | Must not |
|---|---|---|
| **Agent** | Take leads, dial in preview, hold, transfer, note, disposition, skip with a reason, ask for a callback, go on break with a reason | Change any pacing or compliance setting |
| **Supervisor** | Start, pause and stop; watch the board; listen, whisper and join a call; change pacing **downward**; reassign agents | Raise the abandon cap above the legal ceiling. **Already enforced — do not rebuild it** |
| **Contact-centre admin** | All of the above, plus create campaigns, lead groups, scripts, dispositions and queues | Reach another contact centre's campaigns. Scope is **UNPROVEN** — Section 6, C3 |
| **Account owner** | All of it, plus the company-level ceilings this document adds | — |

**The one thing to get right.** The company-level ceilings introduced here are
**account-owner settings, not supervisor settings**. A supervisor who can raise
their own ceiling has no ceiling. Build them at company level, read-only below it.

---

# 5 · How fast it dials — the numbers that decide

| | What it decides | Today | State |
|---|---|---|---|
| **Line ceiling** | Most calls this campaign may hold open | `max_lines`, **defaults to 0 = unlimited** | **BROKEN** — D10 |
| **Calls per agent** | How many calls per free agent | 1–15, default 3, clamped | WORKS |
| **Abandon cap** | Most answered calls we may drop | Hard ceiling 3%, may be set lower, **never higher** | WORKS |
| **Abandon line** | How long a person may wait before it counts | Default 2 seconds | WORKS |
| **Predictive floor** | Below this many agents, stop dialling ahead | Default 5 | WORKS |
| **Burst cap** | Most new calls in one tick | 5 | WORKS |

Five of the six work. The pacing engine is pure and unit-tested — **do not
refactor it.** The one that is broken is the one with no ceiling at all.

---

# 6 · Compliance is five gates, not one switch

Each can stop a call on its own, and each must name itself when it does.
"Blocked by compliance" is useless to a supervisor.

| Gate | Today |
|---|---|
| **Do not call** | **WORKS.** Checked at dial time, and lead selection excludes it so preview is covered too. The US national register is wired in — whether it is consulted at every dial or only at import is **NOT CHECKED** |
| **Consent** | **PARTIAL.** The engine refuses to dial without it and parks the lead without counting an attempt. Whether the **source and timestamp** can be produced for one named person is **NOT CHECKED** — **D22** |
| **The window** | **WORKS**, per lead, from the number's own area code and timezone |
| **Frequency** | **BROKEN** — counts per campaign, not per person. **D18** |
| **Capacity** | **PARTIAL** — see §2 |

**One thing we do not do at all, worth knowing today.** We sign no outbound call.
Attestation is absent from the switch — every related term returns zero against a
working control. If our traffic is signed, **the carrier signs it.** That is a
letter to DIDWW, not a build.

---

# 7 · The ACD — how a campaign call finds the right agent

**This section exists because every earlier version of this document left it out,
and it is the single largest piece of working machinery in the section.**

An answered campaign call does **not** go to whoever happens to be free. It is
routed into the campaign's own ACD queue, and the same agent picker that serves
ordinary call queues chooses the person.

## What it already does

| Capability | What it means on a campaign call |
|---|---|
| **Required skill** | The campaign leg carries a skill id. An invalid one is logged and ignored rather than silently dropping the call |
| **Minimum rating** | A skill is held at a proficiency, and the queue can demand a level, not just the skill |
| **ANY / ALL matching** | Several skills, and whether the agent needs all of them or any |
| **Per-row relaxation** | One member can be allowed to take calls the strict rule would refuse |
| **Tiers** | Best people first |
| **Escalation** | After N seconds the search widens, and can drop a rating requirement to do it |
| **Priority** | When one agent serves several queues and campaigns, which wins |
| **Last-agent routing** | "Get me the person I spoke to last", with a window |
| **Wait budget** | The campaign's own no-agent timeout, floored by the queue's ring time so a queue that already allows longer keeps it |
| **Queue audio** | Welcome, hold music and the campaign's own media, falling back to the company's hold music |

**The evidence.** Read from the live call brain and the live agent picker on
21 September: campaign awareness 35, skills 125, ratings 31, tiers 39, escalation
8, last-agent 15, priority 43 — against an invented-name control of 0 and a
positive control that found what it should.

## What is owed

**Not a build. A proof.** None of this has been watched working on a real
campaign call by anyone independent. That is **D4**, and it is the most valuable
item in phase one, because if it passes, a large part of what a buyer asks for is
already true and nobody knew.

**Do not rebuild skills routing, tiers, escalation, priority or last-agent
routing.** They are live. If D4 finds a fault, fix the fault.

---

# 8 · The functionality register

Every function a running campaign needs, the state it is in today, and the work
that closes it. **Where a state was measured it names its evidence; where it was
not, it says NOT CHECKED** — an unproven claim presented as a finding is the
failure this project keeps repeating.

**WORKS** built and behaving · **PARTIAL** built, not finished or not wired ·
**BROKEN** built, and it does the wrong thing · **MISSING** no screen, no field ·
**NOT CHECKED** nobody has looked

The full row-by-row register, with the read behind every state, is in
`docs/outbound-campaign-spec/`. Rows there covering agentless and the cut
features are no longer part of Section 8.

## A · Before the campaign runs

| Function | State | What to build |
|---|---|---|
| Import a spreadsheet, with per-row errors | WORKS | — |
| Field mapping — the customer's column names, not ours | **MISSING** | **D23** — phase two |
| Duplicate handling | PARTIAL | **D23** — the rule a customer sees is NOT CHECKED |
| Lead groups | WORKS | Order within a group is NOT CHECKED |
| List filters | PARTIAL | **READ FIRST** — `filterCriteria` exists and nobody has said what it does |
| Timezone from the number | WORKS | — |
| Campaign templates | WORKS | NOT CHECKED whether a template carries the compliance settings too |
| Create, schedule, start, pause, stop | WORKS | — |

## B · The dialler, while it runs

| Function | State | What to build |
|---|---|---|
| Preview · Progressive · Predictive | WORKS | — |
| Pacing maths, burst cap, connect-rate correction | WORKS | **Do not refactor** |
| Line ceiling per campaign | **BROKEN** | **D10** — defaults to unlimited |
| Company ceiling | **MISSING** | **D10** |
| Abandon cap and its enforcement | WORKS | Say what the percentage is *of* — **D13** |
| The eleven health states | **WORKS — and we are ahead** | Protect them |
| Protect inbound from outbound | **MISSING** | **D20** — phase two |
| Outbound ceiling for handsets | **MISSING** | **D21** — phase two |

## C · The call itself

| Function | State | What to build |
|---|---|---|
| Machine detection | **WORKS — on the switch** | Nothing. **Older notes saying otherwise are wrong** |
| Leave a message on a machine | WORKS | — |
| Beep and fax tones | NOT CHECKED | **READ `campaign-amd.lua` first** |
| Safe-harbour message on abandon | PARTIAL | **D12** — exists, not mandatory where it must be |
| Caller ID, and rotation across a pool | WORKS | **D14** — selection is random; make it least-recently-used |
| Recording on a campaign call | PARTIAL | **D8** — the rule exists and is logged; that it lands and plays back is NOT CHECKED |

## D · The ACD — finding the agent

| Function | State | What to build |
|---|---|---|
| Campaign call lands in the campaign's queue | WORKS | — |
| Required skill, minimum rating, ANY/ALL, relaxation | WORKS | — |
| Tiers, escalation, priority, last-agent routing | WORKS | — |
| Wait budget and queue audio on a campaign call | WORKS | — |
| **Proof that any of it works on a live campaign call** | **NOT CHECKED** | **D4 — the most valuable item in phase one** |

## E · The agent

| Function | State | What to build |
|---|---|---|
| Screen pop / contact panel | PARTIAL | **D7** — NOT CHECKED what the agent actually sees |
| Scripts | WORKS | The *answers* report is dead — **D16** |
| Hold, mute, transfer, conference, notes | PARTIAL | **D7** — all exist; none proven on a **campaign** leg |
| Wrap-up, with the same five rules a queue has | WORKS | Measured and never reported — **D17** |
| Dispositions | **BROKEN** | **D19** — they carry no meaning |
| Callback / reschedule | WORKS | NOT CHECKED whether a callback survives the campaign ending |
| Break reasons and duty | WORKS | Its own piece of work — do not redesign it here |
| Skills with ratings on the person | WORKS | **Do not rebuild** |
| The second agent console | **DEAD CODE** | **D15** — delete it |

## F · The supervisor

| Function | State | What to build |
|---|---|---|
| Live board: what is dialling, and why it is not | WORKS | — |
| Listen · whisper · join a live call | **WORKS — and has been used on real calls** | **D5** — prove it on a **campaign** call |
| Monitoring screens (all calls, users, queues, campaigns) | WORKS | **D5** |
| Pause, resume, reassign agents mid-campaign | WORKS | — |
| One agent, campaign and queue at once | NOT CHECKED | **D9** — test the collision before designing anything |

## G · Afterwards

| Function | State | What to build |
|---|---|---|
| Disposition report | **BROKEN** | **D16** |
| Script answers | **BROKEN** | **D16** — data exists, route unexposed |
| Wrap-up report | **MISSING** | **D17** |
| Attempt history for one number | PARTIAL | NOT CHECKED against a real campaign |
| Attempts per person, across campaigns | **BROKEN** | **D18** |
| Consent you can produce for one person | NOT CHECKED | **D22** |
| **Are campaign calls billed?** | **NOT CHECKED** | **D6** — they take a different switch path. If they carry no billing headers, every campaign minute is a loss |

---

# 9 · What to build, in order

**Phase one is mostly a proving pass, not a build.** That is deliberate. Six of
the eight moments in §1 already work, the whole ACD already works, and monitoring
already works — but **nothing has been watched working on a real campaign call by
anyone independent.** Until that is done, every plan built on top of it is a
guess, and the fastest way to waste the phase is to add features to a product
nobody has checked.

Only **two items in phase one are new behaviour**, and both are cut to their
smallest useful form.

## PHASE ONE

### Nothing starts before these

| | |
|---|---|
| **D1** | Recover the dialler source that exists only in the running bundle |
| **D2** | Messaging STOP / START / HELP — the only legal blocker |
| **D3** | The registry declaration, after D2 is live and never before |

### The proving pass — six checks, on one real campaign call

Book one campaign, on numbers the owner has named, and walk the whole chain in
§2. Each check is a read and a written answer. **None may turn into a build
without coming back first.**

| | Check |
|---|---|
| **D4** | **Does the ACD route campaign calls by skill, rating, tier, escalation and priority?** The most valuable item in the phase |
| **D5** | **Can a supervisor listen, whisper and join a live campaign call?** |
| **D6** | **Are campaign calls billed at all?** |
| **D7** | **Do the agent's controls work on a campaign leg** — screen pop, hold, mute, transfer, conference, notes? |
| **D8** | **Is the call recorded to the campaign's rule, and does it play back?** |
| **D9** | **Does one agent get offered a campaign call and a queue call at once?** |

Plus three reads with no call attached: `campaign-amd.lua` (beep and fax tones),
`ContactGroupModel.filterCriteria` (what list filtering already supports), and
what a consent record stores today.

**Whatever D4 to D9 find becomes the rest of the phase.** A control that is
broken is fixed here, in phase one, before anything new is added.

### Six small fixes to things that already work

| | |
|---|---|
| **D10** | A line ceiling that exists. Today every campaign is created with none |
| **D11** | Show the customer how many calls they may have at once |
| **D12** | The safe-harbour message becomes mandatory where a campaign can abandon |
| **D13** | Say what the abandon percentage is a percentage *of* |
| **D14** | Rotation spreads evenly instead of at random |
| **D15** | Delete the second agent console |

### Turn on what is already measured

| | |
|---|---|
| **D16** | The dead reports — script answers first, because only the route is missing |
| **D17** | Wrap-up time, measured on every call and shown nowhere |

### The two gates, trimmed — and the first to drop

| | |
|---|---|
| **D18** | A cap on calls to a **person**, not to a row. Counter and check only, defaulting to off |
| **D19** | Two of the four disposition outcomes — end the lead, and add to do-not-call |

**If the phase runs tight, drop in this order:** D19 → D18 → D17 → the
disposition half of D16. **Never drop D1, D2, D10, or the proving pass.**
**Dropping means moving to phase two, not disappearing.**

## PHASE TWO — finish what exists

**D20** protect inbound from outbound · **D21** an outbound ceiling for handsets ·
**D22** consent you can produce · **D23** field mapping and duplicate handling ·
**D24** automatic throttling when inbound gets busy · **D25** whatever the proving
pass found and did not fix · the full versions of **D18** and **D19**.

## A SEPARATE PROJECT — not Section 8

**Agentless campaigns.** A recording calls people and no agent is held. It is the
biggest missing mode and the most heavily regulated thing in outbound — under the
US Telemarketing Sales Rule an autodialer may be used only where an existing
business relationship exists. **It needs its own brief, its own compliance
answer, and the line-ceiling work underneath it.** It is not a Section 8 item and
must not be scheduled as one.

## A LETTER, NOT A BUILD — and it can happen during phase one

**Call attestation.** Ask DIDWW in writing what attestation level they sign our
traffic with, and what they need from us to raise it. It costs the development
team nothing, and a falling attestation rate is the earliest warning that our
numbers are being marked as spam.

---

# 10 · Every item, with the test that proves it

## PHASE ONE — nothing starts before these

### D1 · Recover the dialler source that exists only in the running bundle — *gates everything*

**Problem.** The source mirror is nine days behind what is deployed. Five features
run in production with **zero source anywhere** — `retry_ladder`,
`retry_by_outcome`, `agentOwnedRecords`, `declineDispositions`,
`preview_timeout_action` — against a positive control of `max_attempts_per_day`
found in 6 files. There are also 21 uncommitted modified files in that working
tree with no copy anywhere.

**Build.** **One:** commit and push the 21 uncommitted files exactly as they are.
Do not review, do not tidy — just stop them being lost. **Two:** extract the five
missing features from the running bundle. It was built in development mode with
the eval devtool, so **the original source is embedded, comments and all**, across
124 modules — verified by reading the `retry_ladder` schema block back off the
live box with its comment intact. **Three:** only then switch to a production
build.

**Note the irony and do not lose it.** `NODE_ENV=development` on a live service is
itself a defect and somebody will want to fix it. **Recover first, harden
second** — fixing it destroys the only copy.

**Test.** Each of the five names returns non-zero in the mirror's source, against
the same positive and invented-string controls. *Control: the invented string
still returns 0.*

### D2 · Messaging opt-out — STOP, START and HELP — *the legal blocker*

**Problem.** The live messaging bundle, dated 13 August, handles none of them:
`isOptedOut` 0, `handleInboundKeyword` 0, `STOP` 0, `optOut` 0, against controls
of `SmsRepository` 6 and an invented string 0. Required in the United States
since April 2026.

**Build.** The code exists, rescued on 20 September, **untested, unreviewed and
undeployed by its own commit message**. Review, test, and ship **all four files
together**: the keyword matcher (which fails *closed* — on doubt, treat as opted
out), the opt-out list, the repository that blocks a send on **both** send paths
before anything is composed or billed, and the registry declaration.

**Never split them.** The fourth file tells the registry we support opt-out, and
that is only true once the other three are running.

**Test.** Send `STOP` from a real handset to an **owner-approved** number: the
reply is correct, the number is recorded, a later send is **refused before
billing**. Then `START` re-subscribes and `HELP` replies. *Control: `isOptedOut`
in the new bundle is non-zero against today's 0, and `SmsRepository` is still 6.*

### D3 · The registry declaration — *after D2 is live, never before*

**Problem.** The registration declares opt-out as **false**. That is the one good
thing here: **the registry was not misled.** This closes a gap; it does not
correct a false statement.

**Test.** The registry shows the updated declaration, **dated after D2's deploy**.

## PHASE ONE — the proving pass

Run these on **one** campaign, on owner-approved numbers, in one sitting. Each
produces a written answer with a control.

### D4 · Prove the ACD routes campaign calls properly — *the most valuable item in the phase*

**Why this matters more than anything else here.** Skills, ratings, tiers,
escalation, priority and last-agent routing are **already built and already wired
to campaign calls** — 35 campaign references in the agent picker alongside 125 for
skills, 39 for tiers and 43 for priority, against an invented-name control of 0.
If it works, a large part of what a buyer asks for is already true and nobody
knew. If it does not, that is the most important defect in the section.

**Build.** Nothing, unless a check fails. **Do not rebuild skills routing, tiers,
escalation, priority or last-agent routing.** If D4 finds a fault, fix the fault.

**Test.** One campaign, two agents, one skill. Six checks, each with its control:

| | Check | Control |
|---|---|---|
| 1 | A lead requiring the skill reaches only the agent who holds it | The agent without it is never rung |
| 2 | A minimum rating is respected | Lower the requirement and the second agent is reached |
| 3 | Tier one is tried before tier two | Both in one tier, and both are tried together |
| 4 | Escalation widens after the configured wait | Answer inside the wait and it never widens |
| 5 | Campaign priority beats a lower-priority queue for a shared agent | Swap the priorities and the other wins |
| 6 | Last-agent routing returns the lead to the person who handled it | Turn it off and any agent may take it |

### D5 · Prove a supervisor can listen, whisper and join a campaign call

**What is already true, and a correction worth reading.** The first version of
this document reported monitoring as absent. **That was wrong, and the reason is
instructive:** the check was run against a module name that does not exist.
Listening in is provided by `mod_dptools`, not by `mod_eavesdrop`. Asked properly,
the switch returns `eavesdrop — eavesdrop on a uuid — mod_dptools`, against a
control where an invented application name returns *0 total*. The driving service
carries listen 22, whisper 15, eavesdrop 10, barge 9, intercept 9, and is heavily
campaign-aware. **Four real calls in the recording archive were eavesdropped.**

**This is exactly the trap the project's own rules name: a zero proves nothing
until the same search finds a control of the same shape.**

**Build.** Nothing, unless a check fails.

**Test.** A live campaign call. The supervisor listens and **the agent and
customer cannot hear them**; whispers and **only the agent hears**; joins and
**both hear**. *Control: a supervisor without the permission cannot reach any of
the three.*

### D6 · Find out whether campaign calls are billed at all

**Problem.** Ordinary outbound calls carry billing headers. **Campaign calls take
a different code path in the call brain** and whether they carry the same headers
is NOT CHECKED. If they do not, every campaign minute is a loss until the carrier
invoice arrives.

**Test.** Place one campaign call and find it on that company's usage. *Control:
an ordinary outbound call from the same company appears alongside it.*

### D7 · Prove the agent's screen and controls work on a campaign leg

**Problem.** Screen pop, hold, mute, transfer, conference and notes all exist in
the dialpad. **None has been proven on a campaign leg**, which takes a different
path through the switch. This is the single most likely place for a control that
looks fine and does nothing.

**Test.** On one live campaign call, in order: the contact's details are on screen
**before the agent speaks**; hold plays music to the customer and returns cleanly;
mute silences the agent only; a transfer completes and the recording follows it; a
conference adds a third party; a note saves against the right contact. *Control:
the same six on an ordinary non-campaign call, so a failure can be attributed to
the campaign path rather than to the control.*

### D8 · Prove the recording lands and plays back

**Test.** A campaign whose recording rule is on: after the call, the recording is
attached to that campaign's call log and plays. *Control: a campaign with
recording off produces none — and no orphan file appears on the recorder.*

### D9 · One agent, campaign and queue at once

**Problem.** Whether anything stops both offering a call at the same moment is
NOT CHECKED. **Do not build a cap for a problem that may already be prevented.**

**Build.** If the collision happens: one stated rule — an agent offered a call by
one system is not offered one by the other until free, and whichever arrives
second waits or goes elsewhere, never silently dropped. A company setting for
which side wins, defaulting to **inbound**, because a waiting customer is already
engaged.

**Test.** One agent on a running campaign and a queue, both driven at once: they
receive one call at a time. *Control: with the agent free, either system can
reach them.*

## PHASE ONE — small fixes to things that already work

### D10 · A line ceiling that actually exists

**Problem.** `max_lines` **defaults to 0, and 0 means unlimited** — in the pacing
engine and in the creation wizard alike. **Every campaign ever created has no
ceiling.** Two campaigns can take the whole platform.

**Build.** A company-level ceiling, falling back to the company's licence count ×
3 when unset. Each campaign's own value is clamped to it **at read time**, not at
save time, so lowering the company ceiling takes effect on campaigns already
running. The wizard's minimum becomes 1. Existing campaigns stored on 0 keep
working and inherit the company ceiling.

**Test.** Company ceiling 2, campaign ceiling 50, ten free agents: at most **2**
calls open, and the board reads *At the line limit*. *Control: raise the company
ceiling to 20 and the same campaign opens more than 2.*

### D11 · Show the customer how many calls they may have at once

**Problem.** The figure appears on **no screen anywhere**. Support cannot explain
a busy tone; sales cannot quote it.

**Build.** A read-only line on the billing summary — *"Your plan allows N calls at
the same time (M licences, plus one)"* — and lines-used-against-available on the
campaign board. State the delay: a licence bought a moment ago takes up to a
minute to count.

**Test.** A company with 5 licences reads **6**. Buy a sixth and within a minute
it reads 7. *Control: a company with 1 licence reads 2, not 1.*

### D12 · The safe-harbour message, where the law needs one

**Problem.** The greeting exists and is described correctly. Nothing stops a
predictive campaign being saved without one.

**Build.** A campaign in a mode that can abandon cannot be saved without it.

**Test.** Saving a predictive campaign with no such greeting is refused, with a
plain reason. *Control: the same campaign in preview mode saves.*

### D13 · Say what the abandon rate is a percentage *of*

**Problem.** One fixed definition, stated nowhere. Two products' "3%" are not the
same 3%, and a rate without its denominator and window cannot be defended.

**Build.** A denominator setting — all calls, or answered calls — defaulting to
today's behaviour. Print the denominator and window beside **every** abandon
figure, on screen and in every export.

**Test.** The same campaign shows two different percentages under the two
denominators, both labelled. *Control: the default reproduces today's number
exactly.*

### D14 · Rotation that spreads evenly

**Problem.** The caller-ID pool is selected from **at random**, which burns
numbers unevenly by chance, and nobody can see per-number usage.

**Build.** Least-recently-used selection, and per-number call counts on the
campaign summary.

**Test.** A pool of three over nine calls uses each three times. *Control: a pool
of one uses it nine times and does not error.*

### D15 · Delete the second agent console

**Problem.** A complete second agent console — around 1,253 lines — that **nothing
routes to**. Somebody will eventually maintain the wrong one.

**Build.** Confirm no route reaches it, then delete it.

**Test.** The application builds and every campaign journey still works. *Control:
searching for the dead component's name returns 0, against the live console's
name, which is still found.*

## PHASE ONE — turn on what is already measured

### D16 · The dead reports

**Problem.** Dispositions and call-script answers return nothing. The script
report has its data and **no exposed route** — and it is the report a sales
manager buys the product for.

**Build.** Expose the route, then make both return rows. Each gets an export in
the same piece of work.

**Test.** Run a campaign, record three dispositions and answer the scripted
questions: both reports return correct rows. *Control: an invented report name
still returns not-found.*

### D17 · Wrap-up time, which is measured and never shown

**Problem.** Wrap-up ends when the disposition is saved, so the timing exists on
every call. It appears in no report, and it is half of occupancy.

**Build.** Wrap-up time per agent, per campaign, per date range — total, average
and distribution, beside talk time. A wrap-up that never ended, because the agent
walked away, is shown **separately** rather than inflating the average.

**Test.** Wrap-up time appears for a real agent on a real call. *Control: an agent
who took no calls shows zero, not a blank.*

## PHASE ONE — the two gates, trimmed

### D18 · A cap on calls to a person, not to a row

**Problem.** The attempt counters live on the **per-campaign copy** of a lead, so
`max_attempt_per_record: 3` means three attempts *per campaign*. One lead group
through four campaigns is **twelve calls to one person**, and no campaign has
breached its own cap.

**Phase one scope — build only this much.** One small collection keyed on the
phone number — `{ company_uuid, phone, attempts, window_key, last_attempt_at }`,
unique on the three — with the window computed in **the contact's own timezone**,
not the server's. One check beside the do-not-call and consent checks that already
run. Two company settings: the cap and the window. **The cap defaults to off**, so
the day it ships nothing changes until a supervisor chooses a number. A lead over
the cap is **skipped with its own named reason** and is not counted as an attempt.

**Nothing else.** No recycling, no sequences, no multi-day strategy. **If the
phase runs tight this is the second thing to drop.**

**Test.** One lead group, two campaigns, cap 2. Campaign A calls the number twice.
Campaign B **does not dial it**, and the skip reason names the cross-campaign cap.
*Control: a different number in the same group, with no attempts, **is** dialled by
campaign B.*

### D19 · Dispositions that do something

**Problem.** A disposition carries a name, a description and a parent, and **no
meaning at all**. An agent marks "do not call again" and nothing happens.

**Phase one scope — two of the four outcomes.** `endsLead` and `addsToDnc` only.
`endsLead` finishes the lead in **every** campaign, not just this one. Leave
scheduled callbacks and per-outcome retry for phase two — both touch the retry
ladder and the scheduler, and neither is what a customer means when they say the
disposition does nothing.

**Do not remove `parent`** — it is live and the summary screens read it. Existing
dispositions carry no outcome key at all, so every read needs a default.

**If the phase runs tight this is the first thing to drop.**

**Test.** A disposition with `addsToDnc` true, chosen by an agent on a live call:
the number is on the do-not-call list within seconds and the campaign does not
dial it again. *Control: a disposition with both flags false leaves the lead in
the normal retry ladder.*

## PHASE TWO — finish what exists

### D20 · Stop outbound starving inbound

**Problem.** Campaign calls are **deliberately excluded** from the licence channel
limit — one call site, inside the inbound path, found with a control. A busy
campaign and an inbound rush compete for the same trunk with nothing arbitrating.
This is the first control a contact centre asks about.

**Build.** A company-wide outbound line-utilisation cap — 1–100, default 70 —
enforced **in the dialler engine, never on the switch**. When the cap is reached
the campaign paces down exactly as it does for the abandon cap. **It must never
hang up a connected call.**

**Test.** A company with 5 licences and a 60% cap: the campaign opens at most 3
lines, and an inbound call to the same company still connects. *Control: set the
cap to 100 and the campaign opens more.*

### D21 · An outbound ceiling for handsets

**Problem.** A registered handset dialling out is counted only if the destination
is international. One stolen password opens as many domestic carrier legs as the
box will carry.

**Build.** The same counting shape as inbound, under **its own realm** so the two
do not share a counter. **Reuse the existing module.** Fail open.

**Test.** A company with 1 licence: two handsets connect, the third is refused
with an engaged tone. *Control: an inbound call to the same company still
connects, proving the counters are separate.*

### D22 · Consent you can actually produce

**Problem.** The engine refuses to dial without consent, which is right. Whether
the **source and timestamp** can be retrieved for one named person **through the
product** is NOT CHECKED.

**Build.** Report what is stored first. Then: every contact carries a consent
record — status, source, timestamp and what they agreed to — visible on the
contact and exportable. **It is never overwritten; a change appends.**

**Test.** For one contact, produce the record, its source and its timestamp
through the product, with no database access. *Control: a contact with no consent
shows an empty record, not a blank field that reads like consent.*

### D23 · Import the customer's spreadsheet, not ours

**Problem.** Columns are fixed by name and the screen tells the customer to rename
their file. Unrecognised columns are lost.

**Build.** A mapping step between choosing the file and importing, with a best
guess pre-selected and the mapping saved for next time. Only the phone is
required. **Unmapped columns are kept as custom fields, not discarded.** Plus a
stated per-import duplicate choice — skip, update, or import anyway.

**Test.** Import a file whose columns are *Mobile, Surname, Given name*: the
preview maps Mobile to phone, the customer fixes the names, and a custom column
survives onto the contact. *Control: import with no mapping and it is refused,
naming the missing phone field.*

### D24 · Give way to inbound automatically

**Problem.** A supervisor must pause the campaign by hand when the queue fills up.

**Build.** On top of D20: watch the company's inbound queues and, when waiting
callers or the longest wait cross a threshold, **reduce the line allowance in
steps** and name inbound pressure on the board. Return in steps. Never hang up a
connected call.

**Test.** Fill an inbound queue past the threshold while a campaign runs: open
lines fall and the board names the reason. *Control: drain the queue and the lines
return.*

### D25 · Whatever the proving pass found and did not fix

**This item has no content yet, and that is correct.** D4 to D9 will produce a
written answer each. Anything they find that was not fixed inside phase one lands
here, with its own test, before anything new is built on top of it.

---

# 11 · How this gets done, and what "done" means

## The single most important fact before anybody writes code

**Most of this is already built, and none of it has been watched working.**
Forty-three of the functions in §8 work today, the whole ACD works, monitoring
works and has been used on real calls — and **not one of those claims comes from
somebody watching a real campaign call.** Five more features run in production
with no source anywhere.

**A team that starts by writing features will add to a product nobody has
checked, from a copy that is incomplete.** Recover the source, then prove what
exists, then fix what failed. Build last.

## Six gates. A feature is finished when all six are true.

| # | Gate | Who proves it | What counts |
|---|---|---|---|
| 1 | Built | Builder | On a named branch, pushed |
| 2 | Tested | Builder | Suite green, and a *forced* typecheck — the incremental one can lie when builds share a cache |
| 3 | Reviewed | Reviewer | A second person read the diff, commit by commit |
| 4 | Confirmed | Auditor | Retested independently against the real system, **with a control** |
| 5 | Deployed | Release | Installed, with the running process proven **newer** than the file |
| 6 | Live verified | Auditor | **Proven with a real phone call** |

**Gate 6 is not optional in this section**, and the whole proving pass exists to
get the things we already have to it.

## Six words that are not the same thing

**Commit** (saved on your disk) · **Push** (backed up) · **Pull request** (asked
for review) · **Merge** (accepted into the main code) · **Deploy** (installed on a
live machine) · **Live verified** (proven through a real call). **Only deploy
reaches customers.** Five tracker rows on this project had to be thrown away over
exactly this.

## The rule about zeros — and a worked example from this very document

**A zero proves nothing until the same search finds a control of the same shape.**

The first version of this pack reported supervisor monitoring as missing, because
the check asked whether a module called `mod_eavesdrop` was loaded. It is not —
**because listening in lives in `mod_dptools`, and always has.** Asked with the
right name, the switch answers `eavesdrop — eavesdrop on a uuid — mod_dptools`,
against a control where an invented application returns *0 total*. Four real calls
in the archive had been eavesdropped the whole time.

**One wrong name turned a working feature into a gap in a document the developers
were going to build from.** Every zero carries its control. **A blank is never a
zero.**

## Three traps that have each bitten this project

- **The quick typecheck can lie.** Parallel builds share a cache. Use the forced form.
- **Never read an exit code through a pipe.** `build | tail` reports *tail's*
  success, not the build's.
- **A backup file named `.js.bak-…` fails a syntax check on its extension** and
  looks corrupt. Copy to a `.js` name first.

## Two traps specific to this section

- **Capacity fails open. Permission fails closed.** A line limit that cannot be
  calculated must not become zero, or a customer's phones go silent. A consent or
  do-not-call check that cannot be confirmed must stop the call.
- **Never hang up a connected call to enforce a limit.** Every ceiling here works
  by not placing the **next** call.

## Real calls cost real money

Calls connect through real carriers to real numbers and messages reach real
handsets. **Place test calls and send messages only to numbers the owner has
agreed in advance, in writing.** The proving pass is six checks on one campaign —
scope it to the agreed numbers and run it in one sitting.

## Deploying

- Every deploy goes through the lock. No exceptions.
- Every patch dry-runs by default, writes its backup in the same step, and ships a
  reverse that checks what it restored.
- **Prove the running process is newer than the file.**
- **A deploy can succeed completely and change nothing** if it reached the wrong
  machine. Confirm by behaviour, not by exit code.
- **The team does not deploy.** The owner's developer performs every deploy, with
  the owner's explicit approval, never while another deploy is running.

## What not to do

- **Do not rebuild the ACD.** Skills, ratings, tiers, escalation, priority and
  last-agent routing are live and already wired to campaign calls. If D4 finds a
  fault, fix the fault.
- **Do not rebuild monitoring.** Listen, whisper and join exist and have been used
  on real calls.
- **Do not rebuild the pacing engine.** It is pure, unit-tested and correct.
- **Do not rebuild machine detection.** It is enforced on the switch.
  **Older notes in this repository say otherwise and they are wrong.**
- **Do not rebuild agent states, break reasons, duty or the dialler timers.**
- **Do not weaken the abandon clamp.** Lower is allowed, higher is not.
- **Do not reuse a vague health state.** Every new limit gets its own named state
  and its own plain-English label. A campaign must never sit silent with no reason.
- **Do not read-modify-write `dialerSetting`.** Merge, always.
- **Do not remove an honesty label** before an auditor confirms the behaviour, and
  never in the same change as the fix.
- **Do not schedule agentless work inside this section.** It is its own project.
- **Do not write a competitor's name** into the product, a comment, a branch or a
  commit message.

---

# 12 · Decisions and approvals — sign once

Each carries my recommendation. Anything *not* on this list comes back as a fresh
question.

| # | Decision | My recommendation |
|---|---|---|
| 1 | **Which numbers may be called and messaged in testing** | **Name them in writing, now.** The whole proving pass and every gate-6 test depends on it, and each call costs real money on a real carrier |
| 2 | **Recover the lost source before any feature work** | **Approve, and treat it as the first thing done.** Five live features have no copy on the build machine. It is recoverable today and may not be after the next deploy |
| 3 | **The messaging opt-out goes first, alone** | **Approve.** The only legal blocker. Its four files must never ship split |
| 4 | **Phase one is mostly a proving pass** | **Approve.** Six of the eight moments in §1 already work and none has been watched working. Proving them is cheaper than rebuilding them, and it may hand the phase back days |
| 5 | **Agentless leaves Section 8** | **Settled 21 September: its own project.** It needs its own compliance answer and the line-ceiling work underneath it. Do not let it back into a phase-one list |
| 6 | **The default line ceiling** | **Approve licences × 3.** Today every campaign is created with none. Name a different number if you prefer — but "unlimited" must not stand |
| 7 | **How much of a company's capacity outbound may take** | **Approve 70%**, set at company level and read-only below it. A supervisor who can raise their own ceiling has no ceiling |
| 8 | **Cross-campaign attempt caps** | **Approve, defaulting to OFF.** Nothing changes for existing tenants until they choose a number — but the mechanism must exist, because today one person can be called twelve times |
| 9 | **Ask the carrier about call attestation** | **Approve — it is a letter, not a build.** We sign nothing today, and if our numbers start being marked as spam we cannot see it coming |
| 10 | **Delete the second agent console** | **Approve.** Around 1,253 lines nothing routes to |
| 11 | **Which competitor's behaviour settles a dispute** | **Name one, once.** Three were benchmarked and they disagree on abandon denominators, on what "progressive" means, and on where attempt caps live. Without a tie-breaker every argument reopens |

---

# What this is built on

**Our side** was read from the live API and switch box on **21 September 2026**.
Every count carries a positive control and an invented-string control; the
concurrency arithmetic was proven by **running the live module**, not by reading
it; and the running service was checked to be **newer** than the file it loaded.

**One finding in the first version of this pack was wrong and has been corrected
here** — supervisor monitoring was reported as absent on the strength of a search
for the wrong name. It exists, and §11 keeps the mistake on the page because the
lesson is worth more than the tidiness.

**The reference behaviour**, where this document compares us to anything, comes
from the public API schema of the enterprise platform read on 8 September — a
machine-readable contract, not a help page. Their narrative documentation renders
nothing to an automated fetch. The full research is in
`docs/genesys-cloud-reference.md` and `docs/campaign-feature-reference/`; the
row-by-row register is in `docs/outbound-campaign-spec/`.

**What is not here.** No live system was changed to produce this document.
**Nothing in it has been proven with a real phone call** — which is precisely why
phase one begins with six that are. Where a state says NOT CHECKED it means nobody
looked, **not** that the feature is absent. Those are different claims and only
one of them is safe to repeat to a customer.

**Nothing here is CONFIRMED.** That word belongs to an independent auditor, and it
is earned by retesting against the real thing.
