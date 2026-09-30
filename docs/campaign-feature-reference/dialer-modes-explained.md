# Dialer modes explained

Internal research note. Vendor names appear here for benchmarking only and must never reach product or UI copy.

All facts below are sourced in the workbook (`campaign-feature-reference.xlsx`, sheet "1. Dialer modes"), against
the Five9 Campaign Administrator's Guide (June 2026), the Genesys Cloud Platform API swagger, and the Dialpad
Help Center — all retrieved 2026-09-08.

---

## The one idea behind every mode

Every dialer mode is a different answer to a single question: **who waits?**

A call takes time to place, ring and be answered, and only a fraction are answered by a human. Someone has to
absorb that dead time — either the agent waits between calls, or the customer waits after saying hello.
Moving that waiting from the agent to the customer is what raises productivity, and it is exactly what
regulators cap. Every mode below sits somewhere on that line.

---

## The five modes

### Preview — the agent decides
The agent is handed the record *before* anything is dialed, reads it, and chooses to call or skip.
No line is seized until they act.

- **Pacing logic:** none. A human triggers each call. Optional timers can force the dial, auto-place the call, or push the agent to Not Ready on expiry.
- **Agent-to-line ratio:** 1:1.
- **Who waits:** the agent (reading), and nobody else. The customer never experiences dead air.
- **Abandon exposure:** none — there is no dialer-placed call to abandon.
- **Best for:** high-value, low-volume, consent-sensitive calling; complex accounts; collections and B2B where context matters.
- **Pros:** safest legally, best conversation quality, no abandons. **Cons:** lowest throughput; agent time spent reading rather than talking.

### Progressive — the system dials, one at a time, only when someone is free
An agent becomes available, and only then does the system dial. The agent is committed before the call is placed.

- **Pacing logic:** reserve an agent, then dial. Ratio adjusts from the answered-call percentage and the current abandon level, but stays near 1:1.
- **Agent-to-line ratio:** about 1:1.
- **Who waits:** the agent (briefly, through ring and no-answers). The customer gets an agent almost immediately.
- **Abandon exposure:** very low by construction.
- **Best for:** the default choice for most teams; service, retention, warm follow-up.
- **Pros:** safe, simple, predictable. **Cons:** agents absorb all the ring and no-answer time.

### Power — a fixed number of calls per free agent
The administrator sets a ratio — say 3 calls per available agent — and the system holds it.

- **Pacing logic:** fixed ratio, set by hand, not calculated. An abandon monitor throttles it when the cap is breached (Five9 drops immediately to 1:1).
- **Agent-to-line ratio:** fixed, administrator-set. Five9 permits 1–10.
- **Who waits:** the customer, whenever more calls are answered than there are agents.
- **Abandon exposure:** real and directly proportional to the ratio.
- **Best for:** small teams with big lists and low answer rates, where predictive has too few agents to model.
- **Pros:** simple to reason about; throughput gain without a forecasting engine. **Cons:** the ratio is a guess; it does not adapt to conditions, only to breaches.

### Predictive — the system forecasts and dials ahead
The dialer does not wait for an agent. It predicts when agents *will* be free and dials in anticipation.

- **Pacing logic:** a statistical model over handle time, ring time, answered-call percentage and recent abandon rate, continuously adjusting the ratio to maximise agent use while staying under the abandon cap.
- **Agent-to-line ratio:** variable, computed, typically well above 1:1.
- **Who waits:** the customer, when the forecast overshoots. Agents rarely wait — that is the point.
- **Abandon exposure:** highest of all modes; the abandon cap exists to bound it.
- **Best for:** large, dedicated outbound teams on big lists. Five9 states it **should never be used with fewer than 15 consistently active agents**, and that those agents should not be shared with inbound.
- **Pros:** highest throughput and agent occupancy. **Cons:** needs scale to work; degrades badly with thin or shared staffing; most regulatory exposure.

### Agentless / IVR — no agent at all
The system calls and plays a recorded message or runs an automated menu. Throughput is bounded by lines, not agents.

- **Pacing logic:** none related to agents; a configured concurrent-line count governs the rate.
- **Agent-to-line ratio:** not applicable — no agent is reserved.
- **Who waits:** nobody; the call is answered by automation immediately.
- **Abandon exposure:** not applicable in the agent sense, but calling-window and message rules still apply.
- **Best for:** reminders, notifications, collections messages, surveys — where an existing relationship exists.
- **Pros:** enormous scale at low cost. **Cons:** heavily regulated. Five9 states plainly that under the FTC Telemarketing Sales Rule "You may not use an autodialer for telemarketing purposes. You may use an autodialer only if you have an existing business relationship with the people you are calling."

### Manual / TCPA manual-touch (bonus, because it is a real mode)
A deliberately degraded preview: contacts are displayed but the agent must **type each number by hand**;
paste and drag-drop are blocked, and auto-dial capability is removed from the platform entirely. It exists for
a legal argument — calling US mobiles without prior express consent — not for efficiency.

---

## Where the waiting goes (summary)

| Mode | Who absorbs dead time | Ratio | Abandon risk | Throughput |
|---|---|---|---|---|
| Preview | Agent (reading) | 1:1 | None | Lowest |
| Progressive | Agent (ringing) | ~1:1 | Very low | Moderate |
| Power | Customer | Fixed, 1–10 | Moderate–high | High |
| Predictive | Customer | Computed, >1:1 | Highest | Highest |
| Agentless | Nobody | n/a (line-bound) | n/a | Very high |

---

## Vendor naming table

| Industry term | Genesys Cloud | Five9 | Dialpad |
|---|---|---|---|
| Preview | `preview` (dialingMode enum) | Preview Dialing Mode | **No native equivalent** — only via the AutoReach partner ("Preview Dialer", 1:1) |
| Progressive | `progressive` | Progressive Dialing Mode | **Dialpad Dialer** — "a progressive outbound dialer built into Dialpad" |
| Power (ratio) | `power` | Power Dialing Mode (1–10 calls/agent) | No named mode; the campaign's **"Lines per agent"** ("N:1 lines per agent") behaves as a ratio dialer. AutoReach "Power Dialer" is documented at 1:1 |
| Predictive | `predictive` | Predictive Dialing Mode (min. 15 agents) | **No equivalent** |
| Agentless / IVR | `agentless` | **Autodial Campaigns** (a campaign *type*, not a mode) — 5 documented shapes | **No equivalent** |
| Manual / TCPA | *no enum value* | TCPA Manual Touch Dialing Mode (separate domain) | Not documented |
| — | `external` (enum value present, semantics not described in swagger) | — | — |

---

## Two naming traps worth remembering

1. **"Progressive" does not mean the same thing everywhere.** Genesys and Five9 reserve an agent and dial
   roughly one line each. Dialpad calls its dialer progressive but exposes a configurable N:1 lines-per-agent
   control — behaviour the other two would classify as *power* dialing. **Read the ratio setting, not the mode name.**

2. **"Power Dialer" can mean progressive.** The AutoReach integration's "Power Dialer" is documented at a
   one-to-one call ratio, which is progressive by both contact-centre vendors' definitions. The only difference
   it claims over its own preview mode is that the *system* initiates the call rather than the agent.

## One structural difference

Genesys models all six modes as a single `dialingMode` enum on one Campaign object, with fields conditionally
required per mode (`abandonRate` for power and predictive; `outboundLineCount` for agentless; queue and script
for everything except agentless). Five9 splits the same ground across campaign **types** (outbound, inbound,
autodial) *and* dialing **modes** within outbound — so its agentless equivalent has a different disposition model
(IVR dispositions) and reports differently, not just configures differently.
