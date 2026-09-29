# Agent double-ring / offered-while-busy — reconciled — 104.131.68.96

Three independent investigations ran on this question: a live-log trace of the
actual dispatch path (the primary agent), a CDR overlap hunt (a corroborating
sub-agent, working from `call_history` alone, no log access), and a deep
FreeSWITCH log sweep (still running at merge time, not included below). The
primary agent's own report noted the corroborating results "did not
contribute" to it, and **the two disagree on one point that matters — I re-
derived the disagreement myself, from raw data, before writing this up.**

## PART ONE — is it real

**Yes, confirmed three independent ways, and it is worse and more specific
than first reported.**

### The primary mechanism: wrap-up never engages

Inbound queue calls reach `queue-agent-service` (:9006) via a Lua script
called from the dialplan, not via `mod_callcenter` — so the dead
`fs-configuration-manager`/native-callcenter defect (CA-Q36) does **not**
disable this exclusion logic; that concern doesn't apply here. `mod_callcenter`
being dead is irrelevant to whether this bug fires.

A real, dated instance, traced end to end: agent `1000@1789463146830…`,
2026-09-28. Answers a call at 11:37:57. esl-manager logs
`"Agent wrap-up required… Duration: 15"` immediately followed by
`"Invalid agent name format: Sanjana Jambhale"` — **the agent's display name
was passed where `extension@domain` was required**, so the wrap-up start
message never reaches :9006 at all. For the next ~26 seconds the on-a-call
check correctly blocks 7 consecutive offers (`offered=0 … 1 on a call`) — so
far, correct. The call ends between 11:38:23 and 11:38:31. **At 11:38:34.7 —
3 to 11 seconds after the call ended — the agent is offered a new caller**,
inside the 15-second wrap-up the system had itself just declared and then
never enforced, because the message announcing it never arrived in a shape
:9006 could parse.

Proven dead three ways, not just inferred from one event: `call-end` /
`call-complete` / `wrapup-start` actions are **all zero** in the live Mongo
since 2026-09-25 (working controls in the same collection: `state` 686,
`call-start` 33); `last_bridge_end` on real agent documents is **4.7 days
stale** while its sibling field `last_bridge_start`, written by the *same*
service into the *same* documents, is current to this morning; and the
`explain()` function's own wrap-up phrase never appears in any decision log
(0, against controls of 250/194/18 for the other three states).

### A second, distinct mechanism, confirmed just now from raw CDR data

The corroborating sub-agent found four call pairs where a second queue call
was genuinely **connected** (not just offered) while a first was still live,
with real simultaneous talk time — up to 92 seconds. **I re-pulled the raw
`call_history` rows for the clearest of these myself, rather than trust the
sub-agent's join logic on its own:**

```
id 979: Outbound, QUEUE, agent-token t9p1bzyry8, answered 07:41:15, ended 07:42:55, NORMAL_CLEARING
id 980: Outbound, QUEUE, agent-token t9p1bzyry8, answered 07:41:23, ended 07:43:07, NORMAL_CLEARING
```

Two independent, separately-answered queue calls to the same agent, from the
same queue, both running to a normal hangup, 92 seconds of overlap. No
`context_path` or `call_flow` value on either row — this is not a warm
transfer or a supervisor consult (those would carry a marker); it is two
ordinary queue rings that both connected to one agent at once. **This is a
different failure from the wrap-up case above** — that one is about being
re-offered a call *after* hanging up but during the declared wrap window; this
one is a second call actually landing *during* the first, which the primary
report's Part Two table called cleanly blocked.

**A plausible, evidence-supported link between the two, stated as a
hypothesis, not a proven fact:** the primary report separately found
`"Agent matched by contact"` is **zero across all five FreeSWITCH logs** — the
system frequently cannot identify who actually answered a call. I checked this
specific agent token (`t9p1bzyry8`) against esl-manager's own log: it appears
**zero times, ever**, in the retained window. If the system never correctly
attributes "this agent answered this call" in the first place, the on-a-call
check has nothing to find when it asks "is this agent busy" — so a queue call
that connects without ever being correctly attributed to its agent can leave
that agent looking free to receive another. This would make the wrap-up bug
and the mid-call bug two symptoms of the same underlying identification
failure rather than two unrelated defects — plausible, not confirmed; nobody
has traced the exact code path from a mis-attributed answer to a false
"available" read.

### The tempting false positive, correctly rejected

The corroborating sub-agent flagged and discarded a morning pattern (one
agent "rung" six times in seven minutes) once it checked `bridge_succeeded`
and found every one of those six calls never actually connected
(`bridge_succeeded=[false]`) — a busy signal or abandoned ring, not a real
double-offer. Right call; noted so the number isn't misread later.

## PART TWO — is it wrong, against the Genesys-style baseline

**Corrected from the primary report's table** on the one point above; the
rest stands as reported.

| Agent state | Real traffic | Matches baseline? |
|---|---|---|
| On a call (voice) | **Mostly blocked** (250 real blocks logged) **but confirmed to fail** in at least 4 real call pairs, 3 tenants, 92s of measured overlap in the worst case — see Part One | **PARTIAL, NOT clean "yes"** — corrected here |
| In wrap-up | **Never engages, proven three independent ways** | **NO** |
| Ringing (already offered one call) | Blocked — `"being offered a call"` logged 18 times | YES |
| On break / signed out | Blocked — `"on a break"` logged 194 times | YES |
| Non-queue personal call | Code path is global-scoped rather than queue-scoped; not observed either way in real traffic | Correct in code, **unverified** in traffic |
| Held for an outbound dialer (`RESERVED`) | Not enough traffic in the sampled window to say anything | **Cannot say — insufficient data**, named rather than omitted |

Two more things worth carrying forward, both already flagged as such, not
proposed as fixes: the on-a-call check **fails open** — `if not busy: return
False` cannot distinguish "the switch is unreachable" from "genuinely nobody
is busy" (not observed firing today, but a single point of failure); and the
service's own `.env` names a dead DigitalOcean Mongo cluster while the
*running* process uses the correct local one — the same config-drift shape
already found and fixed once today in the queue lookup, not yet triggered
here because nobody has restarted this particular service since the move.

## What this changes for the owner's question

Four of six states hold to the enterprise baseline. Wrap-up is completely
absent, provably, with a real traced instance and three independent
corroborating measurements. The on-a-call protection — which the first pass
of this investigation would have reported as clean — is **real but not
airtight**: it blocks the overwhelming majority of attempts (250 real
blocks) and still measurably fails at least four confirmed times across
three tenants, most plausibly through the same agent-identification gap that
breaks wrap-up. Both are CLAIMED from logs, code and raw CDR data — neither
is LIVE VERIFIED; no call was placed by any of the three investigations, and
a real test call (one agent, one deliberately-offered second call, watched on
both the phone and the log) is the retest an auditor should run before either
finding is treated as settled beyond today's evidence.

## Addendum — deep FreeSWITCH log sweep, arrived after the above was written

A third investigation (the "deep FreeSWITCH log sweep" the primary report noted was
still running) has landed, working directly from raw FreeSWITCH `NOTICE` logs across
five rotated files (2026-09-25 11:32 → 2026-09-29 07:49, one ~2h50m rotation gap
2026-09-26 20:34→23:24, not covered). Its method is independent of both earlier
investigations (neither Mongo agent-state documents nor `call_history` — raw switch
log lines, channel-by-channel) and it caught its own false-negative trap before
trusting a result: agent legs are named after their WebRTC registration contact
(`sofia/internal/<contact>@<contact>.invalid`), not `<extension>@<domain>` — matching
on the wrong name gave a clean-looking but wrong zero; the real contact↔agent mapping
was recovered from the lua's own dial-string logging (47 mappings, 36 joinable),
proven correct with a positive control (51 cases where a named agent's leg answered
within 60s of being offered).

**Result: 20 confirmed cases of the picker offering an agent who was already on an
answered call** (a floor, not a total — only 47 of many more contacts could be
mapped). **3 of the 20 are confirmed actual double-answers** — the agent's phone was
rung and they answered a second time while the first call was still connected,
traced second-by-second from raw log lines (e.g. one agent, `samir Shaikh`, held
three concurrently-answered legs on one registration across a 51-minute window on
26 Sep). This revises the earlier CDR-based count of 4 pairs — not a contradiction,
a different, stricter method (raw log trace vs CDR join) landing close to the same
place; 3 confirmed here, at least one of the CDR-based 4 likely overlaps with these.

**Two new facts, not established by either earlier pass:**

1. **The lua has NO static-agent fallback of any kind.** Every exit path in
   `get_available_agents()` (empty response, unparseable JSON, empty list) returns
   `nil`/`{}` and every call site treats that as "nobody" — holds the caller on
   hold music and retries, or times out to voicemail/queue-timeout. The picker is
   never bypassed *from inside the queue lane*. So the 20 offered-while-busy events
   are not the lua inventing a target; the picker itself is answering "available"
   for someone who is not.
2. **Other, non-queue call paths ring the same extensions without ever consulting
   the picker at all** — direct extension dial and ring-group delivery
   (`department_bridge_target()`, `person_bridge_legs()`/`person_endpoints.py`) are
   outside the queue lane entirely. An agent on one of THOSE calls is invisible to
   the picker by design, not by bug — which is a second, independent route to the
   same symptom, distinct from the misattribution hypothesis above.

`mod_callcenter` is now confirmed fully inert with a strong control, not just
"not on this path": 0 `callcenter_config`/`Application callcenter` executions across
all five logs, against 65,806–70,755 `mod_sofia` matches in the same files.
