# Blended: inbound on outbound

Internal research note. Vendor names appear here for benchmarking only and must never reach product or UI copy.

Sourced in the workbook (`campaign-feature-reference.xlsx`, sheet "10. Blended") against the Five9 Campaign
Administrator's Guide (June 2026) and Five9 product pages, the Genesys Cloud Platform API swagger, and the
Dialpad Help Center — all retrieved 2026-09-08.

---

## Why blending is the hard part

Outbound pacing works by predicting agent availability. Inbound traffic is unpredictable and takes agents away
without warning. Put them on the same people and the outbound forecast breaks — which shows up as abandoned
calls, the one outbound metric regulators cap.

Five9 states the causal link outright: agents on a predictive campaign "should be committed to that campaign,
and not be skilled for other campaigns, particularly inbound campaigns," because sharing them "may result in a
high number of abandoned outbound calls." Blending is therefore not just an efficiency feature — it is a
compliance decision.

---

## Scenario 1 — A contact calls the campaign number back

The customer sees a missed call and rings back. They should reach the person who called them, not a cold queue.

| | Approach |
|---|---|
| **Genesys Cloud** | Queue-level routing configuration: `lastAgentRoutingMode`, `agentOwnedRouting`, and `routingRules` "used for Preferred Agent Routing". On the outbound side, `agentOwnedColumn` binds a record to a named agent (preview campaigns only), with a pre-run mapping-preview endpoint to validate coverage. |
| **Five9** | Automatic record association rather than agent affinity: "the system tries to find all records containing the caller's number. The first one found is associated with the call by default." Agents can re-associate manually. Last-agent return routing is not documented in the campaign guide. |
| **Dialpad** | The most explicit of the three, at two levels. Local Presence: a return call "will be routed to the Contact Center using the same Local Presence number. Dialpad first attempts to reach the agent who made the outbound call, then routes it to another agent." Separately, a checkbox prioritises "call routing to the last agent who handled that contact" for inbound *and* outbound — with **no expiry**: "the last agent prioritization will be in effect indefinitely for the contact." |

**Shared gap:** none of the three attributes a return call back to the campaign that generated it. Outbound ROI
is therefore systematically understated on all three platforms — returned calls are counted as ordinary inbound.

---

## Scenario 2 — Inbound queue overflows onto campaign agents

Inbound is busy; the same agents are running a campaign. Who gets the agent?

| | Approach |
|---|---|
| **Genesys Cloud** | Structural: every non-agentless campaign has a `queue` ("Required for all dialing modes except agentless"), so outbound is delivered through the same routing engine as inbound, to the same agents. `Campaign.priority` (1–5, 5 highest) arbitrates **between campaigns on the same queue** — not between outbound and inbound. `queueUtilizationDiagnostic` reports how the campaign's queue is bearing up. |
| **Five9** | Priority (1–99, default 3) plus ratio (1–99, default 50) across running campaigns, with unusually honest documentation of the limits: the dialer always evaluates higher-priority campaigns first, but "If a higher-priority campaign has no available agents or no records ready for dialing at the moment of evaluation, the dialer assigns calls from other active campaigns," and "Priority is ignored if the campaign has only one agent." Minimum 10 active agents recommended for priority to behave consistently. |
| **Dialpad** | Queue Priority orders **contact centres** against each other (by wait time, or by a set order), configured by Company Admins — but arbitration between a Dialer campaign and an inbound queue competing for the same agent is **not documented**. |

**The honest read:** priority is a *tendency*, not a guarantee, on all three. If inbound must win, reserve
agents by skill rather than relying on a priority number.

---

## Scenario 3 — Campaign paused for an inbound spike

Inbound volume surges. Does outbound back off on its own?

| | Approach |
|---|---|
| **Genesys Cloud** | Not a named feature, but the most controllable. Campaign rules evaluate conditions including `campaignAgents`, `campaignProgress`, `campaignWaitTime` and `campaignRunTime`, and act with `turnOnCampaign`, `turnOffCampaign`, `setCampaignNumberOfLines`, `setCampaignMaxCallsPerAgent`, `setCampaignAbandonRate`, `setCampaignDialingMode` or `changeCampaignQueue`. Separately, org-wide `maxLineUtilization` caps the share of lines outbound may consume (decimal 0.0–1.0), protecting inbound capacity structurally. |
| **Five9** | Productised as **Active Blending**: "Increase the number of productive contacts per hour by automatically adjusting your outbound calling operations based on inbound call volume." Workflow rules can additionally "automate the changes in modes, priorities, and ratios" on time or events. The algorithm itself is not published. |
| **Dialpad** | **Not documented.** Campaigns carry statuses (Active, Paused, Scheduled, Draft, Ended, Archived) and are launched, paused or ended manually. Pausing for an inbound spike is a human action. |

---

## How agents move between the two

| | Approach |
|---|---|
| **Genesys Cloud** | Structural — one queue, both directions. `idleAgents` vs `effectiveIdleAgents` distinguishes agents who are free from agents actually available to this campaign. |
| **Five9** | Explicit product capability: "your agents don't have to log in and out of dedicated inbound and outbound call queues." At interaction level, preview sessions can be interrupted by an incoming call or a skill voicemail, and "Agents interrupted with either a call or a voicemail are returned to the preview session after a disposition is set" — suspend and resume, not abandon. Configurable domain-wide with per-campaign override. |
| **Dialpad** | The Dialer "works alongside your existing inbound queues and routing", but how the Available state arbitrates between a Dialer call and an inbound queue call is **not documented**. Agents hold a pinned, muted audio leg for Dialer calls. |

---

## Measuring a blended operation

Single-direction metrics mislead the moment agents are shared. Two published measures are worth adopting:

- **Dialpad's agent-status split** — hours available, hours on a call *in this Contact Center*, hours on a call
  *in another Contact Center*, hours busy, off duty, in wrap-up. Without the "other contact centre" line, an
  agent pulled to another queue simply looks unproductive.
- **Genesys's `effectiveIdleAgents`** — the same problem solved from the campaign side: a raw idle count
  overstates the agents a given campaign can actually reach.

Neither contact-centre vendor publishes a combined blended-performance report showing outbound contacts per
hour against inbound service level on the same interval. That report has to be built.

---

## Bottom line

For an operation running outbound and inbound on the same agents, **Scenario 3 should drive vendor selection.**
Automatic inbound-driven throttling is what makes blending safe rather than merely possible: Five9 sells it as
a named capability, Genesys gives you the most control through explicit and auditable rules plus a structural
line-capacity cap, and Dialpad requires a human to notice and act.
