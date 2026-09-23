# Section 8 — Concurrent calls, and the dialler, end to end

**21 September 2026. Research and audit note. Nothing here was built or changed.**
Every live fact was read from **181 (`104.194.8.181`)**, the box that runs the API,
the switch and the databases. Where a fact could not be read, it says so.

Rival names appear because this is an internal study note. They must never reach
product UI text, code comments or customer-facing documents.

Status of this whole document: **CLAIMED by Claude, not CONFIRMED.** A second
party has to retest it before any row here is treated as settled.

---

# PART 1 — Concurrent calls

## 1.1 The question in plain English

"Concurrent calls" means: **how many phone calls can this one customer have
happening at the same moment.** Not how many calls a day. How many at once.

If a customer's limit is six, then the seventh caller at that instant hears the
engaged tone. Nothing crashes. Nobody is charged. They just get a busy signal.

## 1.2 The rule that is actually running today

**A customer gets one channel for each licence they have bought, plus one spare.**

So: **5 licences → 6 calls at once.** Exactly as you said.

| Licences bought | Calls at once |
|---|---|
| 0 | 1 |
| 1 | 2 |
| 3 | 4 |
| 5 | **6** |
| 10 | 11 |
| 2,001 | **500** (a hard ceiling stops it going higher) |

**How this was proven, on 181, today.** I ran the live module itself, not a copy:

```
/opt/fs-xml-api-1.2.5 $ python3 -c "import channel_limit; print(channel_limit.channel_allowance(5))"
6
```

and the actual instruction it hands the switch for a customer with 5 licences:

```
limit hash company_channels <company-uuid> 6 !USER_BUSY
```

`!USER_BUSY` is the engaged tone. That is the honest telephony answer and the one
a carrier expects.

**The running process is newer than the file**, which is what proves the running
system is using this code and not an older copy:

| | |
|---|---|
| `channel_limit.py` last changed | 3 Sep 2026 12:23 |
| `dialplan_service.py` last changed | 20 Sep 2026 06:08 |
| The service `fs-xml-api` last started | **20 Sep 2026 06:10:37** |

## 1.3 Why "plus one"

A customer who buys a single licence would otherwise be engaged to the *second*
caller of the day. The spare channel is there so a one-person business does not
sound permanently busy. It is a deliberate commercial decision, not an accident.

## 1.4 Every parameter that decides the number

| # | Parameter | Where it lives (on 181) | Value today | Who can change it | What it does |
|---|---|---|---|---|---|
| C1 | `companies.licenses` | MySQL `mycountrymobile_db.companies` | 1 to 2,001 across the 83 tenants | Changes when a licence is bought — same figure the customer is billed for | The base number |
| C2 | `SPARE_CHANNELS` | `channel_limit.py:27` | **1** | Code only. No screen, no setting | The "+1" |
| C3 | `MAX_ALLOWANCE` | `channel_limit.py:32` | **500** | Code only | Hard ceiling. Stops one bad database row becoming an unlimited customer |
| C4 | `LIMIT_REALM` | `channel_limit.py` | `company_channels` | Code only | The counter's name inside the switch. One counter per company uuid |
| C5 | Busy cause | `limit_actions(..., busy="!USER_BUSY")` | `!USER_BUSY` | Code only | What caller number seven hears |
| C6 | Transfer exemption | `dialplan_service.py:5361` — `[] if transfer else ...` | On | Code only | A transferred call does not eat a second channel. Without this, every transfer would cost the customer two |
| C7 | Fail-open | `channel_allowance()` returns `None` on any unreadable value | On | Code only | If the licence count cannot be read, **no limit is applied at all**. A limit nobody can calculate must never become a limit of zero — that would silently kill every call to that customer |
| C8 | `CALLING_RULES_CACHE_SECONDS` | `dialplan_service.py:1656` | **60 seconds** | Code only | How long the old licence count is remembered. **A customer who buys a licence waits up to a minute for the extra channel** |

## 1.5 Where the limit applies — and the three places it does not

This is the part that matters most, and it is not obvious from any screen.

There is **exactly one** place in the live call brain that applies the channel
limit. I searched the live file and found one call site, and ran a control
search to prove the search works:

```
grep -n "limit_actions(company_uuid"  → one hit, line 5361
line 5361 sits inside:  def build_inbound_dialplan(...)   (starts line 5269)
CONTROL: "def build_campaign_dialplan"  → 1   (a string that is really there)
CONTROL: "def build_unicorn_dialplan"   → 0   (an invented string)
```

| Path | Counted against the licence limit? | Evidence |
|---|---|---|
| **Calls coming IN** to a customer's numbers | **Yes** | The one call site, inside `build_inbound_dialplan` |
| **Calls OUT from a registered handset** (a person dialling) | **No.** Only international calls are counted, and against a separate anti-fraud ceiling, not this one | `toll_fraud.py:119 international_limit_actions`; the code comment states plainly that "the channel limit guards calls coming IN" |
| **Campaign / dialler calls** | **No — deliberately excluded** | Live comment: *"Campaign traffic goes through `build_campaign_dialplan` and is deliberately not counted: a dialler is started by the server and cannot be reached with a stolen handset password."* No `limit` application found in `build_campaign_dialplan` |

**What this means in plain English.** A customer with 5 licences can be receiving
6 calls **and** running a 200-line campaign **and** have 20 staff dialling out,
all at the same time. The "6" only ever describes people ringing in.

That may be exactly what you want commercially. But nobody can currently tell a
customer what their outbound ceiling is, because there isn't one.

## 1.6 The carrier layer, which we do not control

DIDWW caps concurrency **per number** (`capacity_limit`) and **per account** (a
shared capacity group). Every number we buy sits under one account, and DIDWW has
no idea our customers exist. So "these ten numbers belonging to this one customer
share eleven channels" cannot be expressed there at all. That is precisely why
the rule is enforced on our switch instead.

**Not measured:** what our DIDWW account-level capacity group is actually set to.
If that number is lower than the sum of what we have sold, every customer's limit
is a fiction. **This is worth checking before launch and I have not checked it.**

## 1.7 The gaps in concurrency — honest list

| # | Gap | Why it matters | Size |
|---|---|---|---|
| G1 | **Nothing on any screen shows a customer their concurrency number.** I searched the whole frontend: no page states it | Support cannot explain a busy tone. Sales cannot quote the number. A customer hitting the cap has no way to know why | Small — one read-only figure on the plan/billing page |
| G2 | **Outbound from handsets has no ceiling** | One stolen SIP password opens as many carrier legs as the machine will carry, for any domestic destination. Only international is guarded | Medium |
| G3 | **Campaign traffic has no company-level ceiling** | A campaign's `max_lines` defaults to **0, which means no ceiling**. Two campaigns running at once can take the whole box | Medium |
| G4 | **Campaign lines do not protect inbound capacity** | A busy campaign can starve the same company's inbound queue. The reference product solves this with an org-wide line-utilisation cap | Medium |
| G5 | **The 60-second cache is invisible** | A customer who buys a licence and immediately tests it may see the old limit and report a bug | Tiny — say so on screen |
| G6 | **No alert when a customer hits the cap** | Nobody finds out they have outgrown their plan. That is a sales signal being thrown away | Small |

---

# PART 2 — How the dialler works today

## 2.1 The one idea behind every dialler mode

Every mode is a different answer to one question: **who does the waiting?**

A call takes time to dial, ring and be answered, and only some are answered by a
human. Someone absorbs that dead time — either the agent waits between calls, or
the customer waits after saying hello. Moving the waiting from the agent to the
customer is what raises productivity, and it is exactly what the regulator caps.

| Mode | Who absorbs the dead time | Lines per agent | Abandon risk | Throughput |
|---|---|---|---|---|
| Preview | Agent (reading the record) | 1:1 | None | Lowest |
| Progressive | Agent (through ringing) | about 1:1 | Very low | Moderate |
| Power | Customer | Fixed, set by hand | Moderate to high | High |
| Predictive | Customer | Calculated, above 1:1 | Highest | Highest |
| Agentless / IVR | Nobody — a recording answers | Not applicable, line-bound | Not applicable | Very high |

## 2.2 What we have — the four modes on our platform

| Our mode | Stored as | Who places the call | Live? |
|---|---|---|---|
| **Preview** | `PREVIEW` | The agent, after reading the record | Yes |
| **Progressive** | `NORMAL` | **The server**, one call per free agent | Yes — `SERVER_DIALS_PROGRESSIVE = true` since 6 Sep |
| **Predictive** | `PREDICTIVE` | The server, dialling ahead of agents becoming free | Yes |
| **Inbound** | `INBOUND` | Nobody dials out; the team answers a number | Yes |

There is **no power mode** and **no agentless mode**. `/campaign/power-dialer`
is a legacy second screen, not a fourth engine.

**The engine is on.** Read from `181:/var/www/prod/campaign-api/.env`:

```
DIALER_ENGINE_ENABLED=true
DIALER_DRY_RUN=false
NODE_ENV=development        <- worth a decision before launch
```

## 2.3 Proof the pacing controls are really in the running code

Counted in the **deployed bundle** `181:/var/www/prod/campaign-api/dist/src/index.js`
(built 20 Sep 06:40), each with an invented-string control returning 0:

| Marker | Hits | Meaning |
|---|---|---|
| `max_lines` | 4 | Line ceiling is read |
| `max_calls_per_agent` | 5 | Ratio is read |
| `target_abandon_rate` | 4 | Abandon cap is read |
| `compliance_abandon_seconds` | 5 | The abandon definition is read |
| `min_agents_for_predictive` | 4 | Predictive floor is read |
| `dial_ahead` | 5 | Over-dial switch is read |
| `MAX_ABANDON_RATE_PERCENT` | 4 | The cap is enforced, not just stored |
| `DNC_SKIP` | 1 | Do-not-call is checked at dial time |
| `CALLING_WINDOW_START_HOUR` / `zoneForNumber` / `leadWindow` | 4 / 6 / 4 | Calling hours per lead, by the lead's own timezone |
| `consent` | 45 | Consent is read |
| `retry_ladder` / `retry_by_outcome` / `max_attempts_per_day` | 5 / 6 / 3 | Retry rules are live |
| `wrapup-end` | 6 | Wrap-up is ended by the disposition save |
| `answering_detection_machine` | 15 | Machine detection is read |
| `rotateCallerId` | 11 | Caller-ID rotation is live |
| `DNC_URL` / `DNC_API_KEY` | 3 / 3 | An external do-not-call service is wired in |
| **CONTROL** `max_unicorns_per_agent` | **0** | The search works |

**The external do-not-call service is the US national registry** — `DNC_URL`
points at `https://api.ftc.gov`. That is a real, chargeable government service
and it is referenced by the running dialler.

**Answering-machine detection is enforced on the switch, not just saved.** The
live dialplan calls `campaign-amd.lua`, and that script exists in the running
FreeSWITCH container (11,175 bytes, dated 10 Sep), with a control on a file I
know is there. `mod_avmd` reports `true`. Older notes in this repository say AMD
is "saved, not enforced" — **those notes are out of date.**

## 2.4 Every dialler parameter, grouped

Defaults taken from `src/pages/auto-dialer/campaign/add-edit-campaign/consts.ts`.
Ranges from the wizard.

### Pacing — how fast it dials

| Parameter | Default | Range | Modes it affects | Plain English |
|---|---|---|---|---|
| `max_lines` | **0** | 0–500 | Progressive, Predictive | The most calls this campaign may have open at once. **0 means no ceiling** |
| `max_calls_per_agent` | 3 | 1–15 | Predictive | How many calls to place for each free agent |
| `dial_ahead` | true | on/off | Predictive | Allowed to dial for agents who are *about* to be free, not only those free now |
| `min_agents_for_predictive` | 5 | number | Predictive | Below this many agents, it drops back to one call per free agent. Prediction needs numbers to work |
| `priority` | 5 | 1–10 | All | Which campaign gets a free agent first when several want one |

### Compliance — what stops it dialling

| Parameter | Default | Plain English |
|---|---|---|
| `target_abandon_rate` | 3 % | The most calls it may drop. Over it, the dialler slows to one call per free agent until it is back under — it **never stops**, it paces |
| `compliance_abandon_seconds` | 2 s | How long a person may wait after answering before it counts as abandoned |
| `require_consent` | false | Refuse to dial a lead without recorded consent |
| `country` | company's own | Picks which abandon rule applies, and tells the number parser what a local-format number means |
| Calling hours | per lead | Worked out from the lead's own area code and timezone, not the campaign's |
| Campaign days / holidays / start / end | set per campaign | Whole-campaign windows |
| Do-not-call | on | Checked at dial time; excluded from lead selection so preview is covered too |

### Timers — the agent's rhythm

| Parameter | Default | Plain English |
|---|---|---|
| `preview_time` | company default | How long an agent may read the record before it acts |
| `preview_timeout_action` | `RETURN_TO_POOL` | What happens when that runs out |
| `ringing_agent_time` | 30 s | How long the agent's phone rings |
| `max_ring_time` | 30 s | How long the customer's phone rings |
| `wrapup_time` | company default | After-call work time |
| `wrapup_mode` | company default | The same five rules a queue has (mandatory, optional, timed, forced, on request) |
| `wait_after_call` | company default | Pause between wrap-up ending and the next lead |
| `auto_answering` | on, 2 s | The agent is connected the moment a person answers — a short tone, then talking |

### Retry — when to call back

| Parameter | Default | Plain English |
|---|---|---|
| `max_attempt_per_record` | 3 | Total tries on one lead |
| `max_attempts_per_day` | 0 (no cap) | Most tries on one lead in one day |
| `default_retry_period` | 3 minutes | The standard wait between tries |
| `retry_ladder` | empty | A different wait after each attempt |
| `retry_by_outcome` | empty | A different wait per outcome (busy, no answer, machine, abandoned) |

### Identity and media

| Parameter | Default | Plain English |
|---|---|---|
| `callerId` | one number | The number the customer sees |
| `rotateCallerId` | **false** | Rotate through a pool. A deliberate choice for local presence, never accidental |
| `answering_detection_machine` | off | Screen out answering machines: hang up, or leave a message |
| Greetings: welcome / hold / **no agent available** | off | The last one is the abandoned-call message the rules require — who called, and a number to ring back |
| `agentScripting` + `script` | off | On-screen script for the agent |

### Team and inbound blending

| Parameter | Plain English |
|---|---|
| `members`, team skill requirements | Who is on the campaign, and what they must be good at |
| `agentOwnedRecords` | Preview only: a lead with an owner goes only to that agent |
| `allowSkipping` + `declineDispositions` | May an agent skip, and must they say why |
| `inbound.route_number` | While the campaign runs, send that number's incoming calls to the campaign team |
| `inbound.ring_strategy`, `inbound.closed` | How those inbound calls ring, and where they go out of hours |

## 2.5 The six things a campaign can say about itself

The campaign board reports why it is not dialling. This is better than most
products manage, and it is worth protecting:

`Dialling normally` · `Waiting for agents` · `Waiting for contacts` ·
`Outside calling hours` · `At the line limit` · `Too few agents to dial ahead` ·
`Over the abandon cap` · `Agents dial` · `Paused` · `Stopping` · `Completed`

The distinction it encodes — between a campaign that is **broken** and one that
is **correctly refusing to dial** — is one that two of the three products we
benchmarked do not make explicit.

---

# PART 3 — Against the reference product

Sourced from `docs/genesys-cloud-reference.md` and
`docs/campaign-feature-reference/` (their public API spec, 110 outbound paths,
read 8 September). **Their help site renders nothing to a plain fetch**, so
every reference fact below comes from the machine-readable spec, which is exact
about structure and silent about guidance.

## 3.1 How they handle concurrency

| Their control | What it does | Do we have it? |
|---|---|---|
| `outboundLineCount` | Lines for an agentless campaign — the only thing bounding an agent-free campaign | **No** — we have no agentless mode |
| `maxLineUtilization` (org-wide) | Caps how much of the org's total line capacity outbound may take, **so inbound is protected** | **No** |
| Campaign `abandonRate`, required on power and predictive | The cap that bounds over-dialling | **Yes** — `target_abandon_rate` |
| Abandon denominator, configurable: `ALL_CALLS` or `CALLS_THAT_REACHED_QUEUE` | Two vendors' "3%" are not the same 3% | **No** — ours is one fixed definition |
| **Utilization** — per-agent cap on concurrent interactions per channel | Stops one agent getting a call, two chats and an email at once | **No** |
| Per-customer channel cap by licence | — | **Yes, and theirs is not this shape.** Ours is simpler and it works |

## 3.2 Dialler modes

| Mode | Them | Us |
|---|---|---|
| `preview` | Yes | **Yes** |
| `progressive` | Yes | **Yes** |
| `power` (fixed ratio) | Yes | **Partly** — `max_calls_per_agent` is a fixed ratio, but it is only available inside predictive, not as its own mode |
| `predictive` | Yes | **Yes** |
| `agentless` | Yes | **No** |
| `external` | Yes (undocumented semantics) | No |
| Manual / TCPA touch | Not a mode for them | No |

## 3.3 The rest of the outbound surface

| Capability | Them | Us | Gap size |
|---|---|---|---|
| Attempt limits attached to the **contact list**, with a timezone-anchored reset | Yes | **No — ours are per campaign.** Run one list through two campaigns and a person gets double the calls without either campaign breaching its own cap | **Real legal exposure** |
| External DNC sources (`rds`, `rds_custom`, `dnc.com`, `gryphon`) with customer credentials, consulted at dial time | Yes | **Partly** — the US national registry is wired, one source only | Medium |
| Callable time sets, timezone-anchored | Yes | **Yes** — per lead, from the area code | None |
| US state-level dialling rules, holidays, most-restrictive-wins | **No** (that is a different vendor's strength) | No | Neither has it |
| Rule sets that can check consent in the system of record at dial time (`dataActionCondition`) | Yes | **No** — we read a stored consent flag | Medium |
| Campaign sequences (run campaigns in order) | Yes | **No** | Small |
| Contact-list filters and penetration modes | Yes | **No** | Medium |
| Wrap-up / disposition codes that carry meaning | Yes | **No** — ours are name, parent, description only. A disposition cannot end a lead, schedule its callback, or add it to the do-not-call list | **Biggest functional gap** |
| Rich disconnect reasons (about 20 typed) | Yes | **No** — we collapse to success/fail, so reporting cannot answer "why did we lose that call" | Medium |
| Answering-machine detection | Yes | **Yes, live on the switch** | None |
| Caller-ID rotation / local presence | Yes | **Yes** | None |
| Campaign "why am I not dialling" vocabulary | No | **Yes — we are ahead here** | — |

## 3.4 The honest summary of parity

**We are closer than the Section 8 brief suggests.** The brief lists M3
(do-not-call), M4 (calling windows), M5 (abandonment), M7 (dispositions) and M8
(wrap-up) as unknown or open. Read against the running system today, the
mechanisms for all five are in the deployed bundle with controls. What the brief
is right about is that **nobody has proven them with a real phone call.**

Present in the code is not the same as working on a call. That is the auditor's
job, not mine, and I have not done it.

---

# PART 4 — What is built and needs finishing

Ordered by what I would do first.

| # | Item | What is wrong | What the work is |
|---|---|---|---|
| U1 | **SMS STOP / START / HELP** | The live SMS bundle handles none of them. The code exists on a rescue branch, untested and undeployed. Four files that must ship together. **This is the launch blocker and it is unchanged** | Review, test and deploy the rescue branch, all four files together |
| U2 | **`max_lines` defaults to 0** | Every new campaign is created with no line ceiling. One campaign can take the whole box and starve the same company's inbound queue | Change the default and add a company-level cap |
| U3 | **Attempt caps are per campaign** | The same person can be called three times by each of four campaigns. Legally this is the sharpest edge on the page | Move the attempt counter off the campaign and onto the contact |
| U4 | **Dispositions carry no outcome meaning** | An agent marks "do not call again" and nothing happens. The word is recorded; the consequence is not | Add outcome fields and make the engine act on them |
| U5 | **Outbound handset calls have no ceiling** | One stolen password, unlimited domestic legs | A second counter realm on the outbound path, reusing channel_limit.py |
| U6 | **`NODE_ENV=development` on the live campaign service** | Changes error verbosity and caching in a production process | One environment change and a restart - but read B1 in the build brief first |
| U7 | **Concurrency is invisible everywhere** | Customer, support and sales all lack the number | One read-only figure on two screens |
| U8 | **The dead agent console at `/running-campaign`** | 1,253 lines of a second agent console that nothing routes to. It will be mistaken for the real one | Delete it |
| U9 | **The source mirror is behind production** | Nine days of live dialler behaviour had no source copy on 215. This is a backup problem, not a feature | Commit, push, and extract the missing source from the running bundle |
| U10 | **Nobody has placed a real test call through each mode** | Everything above is code-read, not call-proven | Real calls by the auditor, on numbers the owner has named |

---

# PART 5 — Phase two

Not needed for launch. Listed so it is not re-derived later.

1. **Agentless / IVR campaigns** with their own line count — the highest-volume,
   lowest-cost mode, and the most heavily regulated. Needs a compliance decision
   before a line of code.
2. **A named power mode** — lift the fixed ratio out of predictive.
3. **Org-wide line utilisation cap**, so outbound can never starve inbound.
4. **Per-agent concurrency cap per channel**, once chat and email exist.
5. **Rich disconnect reasons** — about twenty typed reasons instead of success/fail.
   Everything reporting will ever be asked to answer depends on this.
6. **Contact-list filters and penetration modes.**
7. **Campaign sequences.**
8. **Consent checked live in the system of record**, not from a stored flag.
9. **More than one external do-not-call source**, with customer credentials.
10. **A compliance report a regulator could read.** None of the three products we
    benchmarked produces one. It is a genuine differentiator and it is not hard.

---

# PART 6 — What I would do, and the question

**My recommendation, in order:**

1. **U1 first, alone.** It is the only legal blocker and it has not moved.
2. **U2 and U3 next.** Both are small, both are the difference between a dialler
   that is safe by design and one that is safe by luck.
3. **U7 with them** — it is a few hours and it removes a whole class of support
   ticket.
4. **Then U10** — real calls through all four modes, with an independent auditor,
   before anybody says any of this works.
5. **Phase two after launch**, starting with agentless, because it is the biggest
   revenue mode and the longest compliance lead time.

**Can we build it?** Yes. Most of it already exists and runs. The dialler is
further along than the brief says. What is missing is not a dialler — it is the
three guard rails around it (line ceilings, cross-campaign attempt caps,
dispositions that mean something) and a day of real phone calls to prove the
whole thing.

