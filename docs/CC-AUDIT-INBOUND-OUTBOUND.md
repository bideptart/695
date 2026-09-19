# Contact centre audit — inbound and outbound

Written 19 September 2026. Method: `.claude/skills/study-the-reference-product/SKILL.md`.
Labels: `docs/BUILD-SCOPE.md` §1. Rules: `docs/WORKING-AGREEMENT.md`.

**This report corrects several earlier ones.** Read §2 before acting on any
audit dated 1–8 September.

---

## 1. Where the evidence came from

Every claim below names a host and a path. `142.93.121.121` is retired and was
not used.

| Host | What was read |
|---|---|
| **215** `134.119.214.215` | This repo (`/home/ucaas/mycountrymobile-web`); the service source mirror `/home/ucaas/UCAAS/mcm-repos/` |
| **181** `104.194.8.181` | Everything that actually runs — see the table below |

The switch-side chain, as it really runs on 181:

```
queue record (Mongo)
   │
   ├─ /opt/fs-xml-api-1.2.5/dialplan_service.py   ← the dialplan generator
   │     imports queue_media.py                    (Python, pid 514978)
   │
   ├─ /opt/fs-xml-api-1.2.5/queue_media.py        ← turns queue settings into
   │                                                 cc_* channel variables
   ├─ callcenter-queue.lua (in mcm-freeswitch)    ← reads the cc_* variables
   │     /etc/freeswitch/scripts/, 103,405 bytes    and runs the queue
   │
   └─ /opt/queue-agent-service/queue_agent_service.py  ← chooses the agent
         listening on 127.0.0.1:9006                     (pid 1704588)
```

**Three corrections to the project's mental model, each proven:**

1. **The running dialplan generator is Python, not the Go `fs-xml-api` repo.**
   `fs-xml-api.service` runs `/usr/bin/python3 /opt/fs-xml-api-1.2.5/dialplan_service.py`
   (`systemctl cat fs-xml-api.service` on 181). The Go repo at
   `/home/ucaas/UCAAS/mcm-repos/fs-xml-api` is **not what runs**. Auditing
   `internal/freeswitch/xmlcurl/dialplan/queue.go` describes dead code.

2. **`mod_callcenter` is not loaded.** On 181:
   `fs_cli -x "module_exists mod_callcenter"` → `false`;
   `fs_cli -x "callcenter_config queue list"` → `Command not found!`.
   Anything whose only consumer is FreeSWITCH's built-in callcenter config is
   inert. (Control: the command channel answered properly in both cases.)

3. **The repo copy of `callcenter-queue.lua` is badly stale.**
   `/home/ucaas/UCAAS/mcm-repos/_freeswitch-lua-backup/callcenter-queue.lua` is
   44,163 bytes dated 28 Aug; the live file is 103,405 bytes dated 18 Sep.
   Everything below was checked against a byte-identical copy of the live file
   (md5 `8833dd8bb9b60d281e000451352265cc`, matched on both ends).

---

## 2. What the earlier audits got wrong

Every "unbuildable, no source" conclusion is void. So are these:

| Earlier claim | Verdict now | Evidence |
|---|---|---|
| "8 queue settings are dropped before the request is even sent" | **Wrong today.** All eight are built into the payload, and a carry-through loop preserves keys the form does not rebuild | `src/pages/admin-settings/phone-systems/call-queue/add-edit-call-queue/index.tsx` lines 519–530 (waiting / after_call / escalation) and 577–583 (carry-through) |
| "`closed_hour_action` appears ZERO times in the live dialplan" | **Wrong — a naming false negative.** It is read; the struct renames it | `/home/ucaas/UCAAS/mcm-repos/fs-xml-api/internal/datastore/datastore.go:172` maps `closed_hour_action` → `AfterHourAction`; and on the live host `closed_hour_action` appears 7× in `/opt/fs-xml-api-1.2.5/dialplan_service.py` |
| "Callback / place-in-line / expected wait are stored and nothing acts on them" | **Wrong.** All three run end to end | `/opt/fs-xml-api-1.2.5/queue_media.py:440–520` emits `cc_callback_offer`, `cc_announce_position`, `cc_announce_wait`; the live Lua reads them at lines 83–91, 774, 785; the return call is placed by `_callback_scheduler()` / `start_callback()` in `queue_agent_service.py:1983–2009` |
| "Last-agent routing is stored, nothing acts on it" | **Wrong.** It routes | `queue_agent_service.py:2771–2783` |
| "Service level is stored, nothing acts on it" | **Wrong.** It is measured | `181:/var/www/prod/tenant-api/src/helpers/queueSeries.js:97–146`, reached from `ReportController.ts:278`; the queue's own target is sent per-uuid from `src/lib/queue-service-target.ts` |
| "Skills-based routing does not exist" | **Wrong.** Required skills, minimum stars, ANY/ALL, per-row relaxing, weighting and queue priority all run | `queue_agent_service.py:1246–1290` (`queue_routing`), `1374–1396` (order modes), `1661` (`queue_priority`) |

The frontend is also **under-claiming**. The code comment at
`src/pages/admin-settings/phone-systems/call-queue/constant.ts:104–107` says
wrap-up mode, last-agent and service level are "stored and read back but nothing
acts on them yet". Two of those three are live. The on-screen notes are mostly
honest; one is not — see NOT-WORKING #4.

---

## 3. NOT WORKING — the spine

Ranked by what a customer notices first. Every row: the screen exists, the value
saves, and nothing (or the wrong thing) acts on it.

### 3.1 Ring group ring strategy — 3 of the 5 choices do nothing — **size M**

| | |
|---|---|
| **Their capability** | A ring group distributes calls by longest idle, fewest calls, round robin, in order, or all at once |
| **What exists here** | Five options with five distinct explanations: `src/pages/admin-settings/phone-systems/departments/new-department/consts.ts:1–20`, picked at `ring-strategy.tsx:32`, saved as a plain string at `new-department/index.tsx:377` |
| **Does anything act on it?** | **Partly.** `181:/opt/fs-xml-api-1.2.5/dialplan_service.py`, `department_bridge_target()`: `separator = "," if strategy in ("", "ring_all", "simultaneous") else "\|"`. Two behaviours, not five |
| **What is missing** | `round_robin` never rotates the starting point, so the same person is rung first on every call — the exact opposite of what the screen promises. `longest_idle` and `least_occupied` have no idle or occupancy input at all; both fall through to plain sequential |
| **Where enforced** | Switch — the dialplan generator on 181, or by delegating the ordering to the agent picker |

**Gap or regression?** A gap in the ring-group path, but **not a design problem**:
working code already exists as the specification. `queue_agent_service.py:1134–1145`
implements `longest-idle-agent`, `agent-with-least-talk-time`,
`agent-with-fewest-calls`, `round-robin` and `random` properly — for queues.

**Why this is first:** it is silent, it affects every ring group on every call,
and it produces the opposite of the stated intent. An admin who picks "round
robin" to share work fairly gets one person taking everything.

**Build options.** (a) Rotate the start index for `round_robin` in the dialplan,
using the `mod_hash` counter trick the same file already uses for `cc_max_callers`
— **S**, and it fixes the most-chosen broken option. (b) Have ring groups ask the
picker on :9006 for an order, reusing the tested implementation — **M**, and it
fixes all three. Honest interim while either is built: label or hide the two
options nothing can honour — **XS**.

---

### 3.2 Campaign "Inbound" step — route the number, and its ring strategy — **size M**

| | |
|---|---|
| **Their capability** | While an outbound campaign runs, calls back to the campaign's own number reach the campaign team |
| **What exists here** | A switch and a ring-strategy dropdown: `src/pages/auto-dialer/campaign/add-edit-campaign/inbound/index.tsx:121` (`inbound.route_number`) and `:165–166` (`inbound.ring_strategy`) |
| **Does anything act on it?** | **No.** `route_number` has **zero** occurrences in the deployed `181:/var/www/prod/campaign-api/dist/src/index.js`, and zero across `/opt/fs-xml-api-1.2.5/*.py` and `/var/www/prod/default-api/dist`. **Control:** the same searches found `rotateCallerId` in 3 files and `inbound` 8× in the same bundle |
| **What is missing** | Nothing writes the campaign's team onto the outgoing number's routing when the campaign starts, and nothing removes it when it stops. The destination exists — a campaign record carries `queue_uuid`, commented in the deployed model as *"what a number's inbound rule points at when calls to the outgoing number go to the team"* — but only a manual edit of the number's routing ever points at it. The wizard switch is not that edit |
| **Where enforced** | API (campaign-api, on campaign start/stop) writing the number's route, which the dialplan generator already honours |

**Gap or regression?** Gap. But the destination side is built: the dialplan
generator already routes a number to a queue (`dialplan_service.py:5400–5443`),
so this is wiring a start/stop hook, not new routing.

**Why this is second:** a returned call is a real revenue event, and today an
admin turns the switch on and nothing happens — the caller reaches whatever the
number was already pointed at.

*Not separately proven:* `inbound.closed` (where callers go outside hours) was
not traced to a reader. Treat it as unverified, not as absent.

---

### 3.3 "Hold callers when no one is on duty" — **size S**

| | |
|---|---|
| **Their capability** | Choose whether a caller waits for somebody to come on duty, or goes straight to the failover when the last agent leaves |
| **What exists here** | A switch with a two-sided behavioural promise: `src/pages/admin-settings/phone-systems/call-queue/add-edit-call-queue/basic-info/index.tsx:211–237`. Saved as `settings.ring_strategy.leave_room_if_no_agent` and persisted by campaign-api |
| **Does anything act on it?** | **No.** On 181 the only consumers are `/opt/fs-configuration-manager/fs-configuration-manager` (a Go binary that builds `callcenter.conf`) and `/opt/fs-xml-api-1.2.5/fs-xml-api` (the **not-running** Go build). Both feed `mod_callcenter`, **which is not loaded** (§1, correction 2). `callcenter-queue.lua` — which actually runs the queue — never reads it. **Control:** the same search found `cc_max_callers` in `queue_media.py` |
| **What is missing** | One channel variable out of `queue_media.py`, and one condition in the Lua's wait loop |
| **Where enforced** | Switch |

Every queue therefore behaves as "hold" = **on**, in both switch positions.
Because "hold" is the safer of the two answers, nobody has been harmed — but the
control is a placebo, and a support line with published hours cannot get the
behaviour it is being offered.

The exit path already exists (`take_queue_exit` in the live Lua), so this is one
variable plus one condition — roughly half a day plus a test call.

---

### 3.4 Wrap-up rule — 3 of 5 options are one behaviour, and a 4th can never fire — **size S**

| | |
|---|---|
| **Their capability** | Optional, required, required-with-timer, forced-closed, and on-request wrap-up are five different products to a supervisor |
| **What exists here** | Five options: `call-queue/constant.ts:100–110` (`WRAPUP_PROMPT_MODES`), saved as `settings.after_call.wrapup_prompt` |
| **Does anything act on it?** | **Partly.** `queue_agent_service.py:619–668` reads it and implements `MANDATORY` (held until the agent labels the call, with a 20-minute safety ceiling). `OPTIONAL`, `MANDATORY_TIMEOUT` and `MANDATORY_FORCED_TIMEOUT` all fall through to the same final branch — `if wrap > 0 and now < start + wrap` — so all three are the plain timer |
| **What is missing** | (a) "Forced closed when time runs out" has no distinct behaviour from "moves on when time runs out". (b) "Optional — the agent may skip it" has no skip action. (c) **`AGENT_REQUESTED` can never be triggered**: the picker looks for `wrapup_requested_at`, written only by the `wrapup-request` action, and **nothing on 181 calls it** — zero across esl-manager, default-api and campaign-api. **Control:** the same search found `wrapup-start` and `agents/state` in esl-manager, and `wrapup-end` in campaign-api. Effect: choosing "only when the agent asks for it" gives the agent no wrap-up at all |
| **Where enforced** | Frontend (a skip action and a request action in the agent panel) plus the picker on :9006 |

**Gap or regression?** Gap, and a cheap one — the server already distinguishes
the modes; the agent panel has no controls to drive them. Interim honesty: reduce
the dropdown to the options that behave differently — **XS**.

---

### 3.5 An on-screen note now understates a built feature — **size XS**

`src/pages/admin-settings/phone-systems/call-queue/add-edit-call-queue/queue-settings/index.tsx:67`
tells the admin: *"Holding them until they have labelled the call is not built
yet, so the ones that require it behave like the timer."*

That is no longer true. `MANDATORY` is built and live (`queue_agent_service.py:661–665`),
and campaign-api ends it when the disposition is saved (the `wrapup-end` POST to
`127.0.0.1:9006` in the deployed bundle). The note now talks a working feature
out of being used. The stale code comment at `constant.ts:104–107` says the same
of last-agent routing and service level, both of which are live.

A wrong note in the *safe* direction is still wrong: it costs the product a
feature it already paid for.

---

## 4. WORKING — verified, with the read named

Recorded because previous audits said otherwise. All evidence from 181.

**Inbound**

| Capability | Proof of the read |
|---|---|
| Queue callback ("press 1 and we will ring you back") | `queue_media.py:474–520` → `cc_callback_*`; live Lua 83–91, 1277–1281; return call placed by `queue_agent_service.py:1983–2009`, scheduled by `_callback_scheduler()` |
| Place in line announcement | `queue_media.py:533–541` → `cc_announce_position`; live Lua:774 |
| Expected wait announcement | `queue_media.py:522–530` → `cc_announce_wait`; live Lua:785 |
| Repeating delay message + interval | `queue_media.py:674–702` → `cc_repeat_media` / `cc_repeat_interval`; live Lua 156–157 |
| Max waiting callers | `queue_media.py:585–617` → `cc_max_callers`; live Lua 2038–2052, enforced with `mod_hash` and the queue's own failover |
| Ring strategy (7 modes) | `queue_media.py:395–423`; `queue_agent_service.py:1134–1145` |
| Skills routing: required skills, min stars, ANY/ALL, per-row relax, weighting | `queue_agent_service.py:1246–1290`, `1374–1396`, `1522–1539` |
| Queue priority across shared agents | `queue_agent_service.py:1661`, applied at `2743` |
| Escalation / tiered ringing (widen after N seconds, minimum rating) | `queue_agent_service.py:1174–1180`, `2241–2249` |
| Last-agent routing (mode + window) | `queue_agent_service.py:1159–1170`, applied `2771–2783` |
| Service level target + short-abandon floor | `tenant-api/src/helpers/queueSeries.js:97–146` via `ReportController.ts:278` |
| Hours, holidays, closed-hour action, holiday action | `dialplan_service.py` (7× `closed_hour_action`); same logic shape as `fs-xml-api/internal/.../schedule.go:19–39` |
| Overflow after max wait | `queue.go`-equivalent path in `dialplan_service.py`; `after_max_wait_time` drives the failover |
| All six media slots (welcome, hold, waiting, ring tone, no-agent, all-busy) | `queue_media.py:32–43` → `cc_*`; live Lua 115–157 |
| Wrap-up time | `queue_media.py:426–437` → `cc_wrapup_time` |
| Screen capture on queue calls | `src/lib/screen-capture.ts:34` ← `src/components/dialpad/screen-capture-controller.tsx:68` |
| Queue dispositions | `src/hooks/use-disposition-save.ts:67` |

**Outbound** — the dialer is enabled and live on 181:
`DIALER_ENGINE_ENABLED=true`, `DIALER_DRY_RUN=false` in `/var/www/prod/campaign-api/.env`.

| Capability | Proof of the read |
|---|---|
| Preview / progressive / predictive pacing | `campaign-api/src/services/dialer/pacing.ts:1–110`; deployed bundle reads `max_lines`, `max_calls_per_agent`, `target_abandon_rate`, `compliance_abandon_seconds`, `min_agents_for_predictive`, `dial_ahead` |
| Predictive over-dial correction and abandon cap | `pacing.ts:60–75` (`MAX_ABANDON_RATE_PERCENT`, adjustment band) |
| Do-not-call | `DialerEngine.ts:570` (`DNC_SKIP`); lead selection excludes `isDnc` via `stillToCallLeadMatch()` — so preview is covered too |
| Consent | `DialerEngine.ts:577` — no dial without `consent.status = GIVEN` when the campaign requires it |
| Calling hours, per-lead timezone by area code | `DialerEngine.ts:46` → `areaCodeTimezone.ts` (`leadWindow`, `zoneForNumber`, `CALLING_WINDOW_START_HOUR/END_HOUR`) |
| Campaign days, hours, holidays, start/end dates | deployed bundle: `settings.operational_hours.value[dayName]`, `holidays.includes(localDateString)`, start/end date guards |
| Retry ladder, per-outcome retry waits, daily attempt cap | deployed bundle — `retry_ladder` index lookup, `retry_by_outcome` precedence, `max_attempts_per_day` daily key. **Note: these have no source in the mirror — see §7** |
| Answering-machine detection, auto-answer, caller-ID rotation, agent-owned records, skip reasons | deployed bundle |

---

## 5. IN PROGRESS (owner) — recorded, not analysed

- AI call monitoring / sentiment on queues and campaigns — **IN PROGRESS (owner)**.
  (The "Coming soon" chip at `auto-dialer/campaign/add-edit-campaign/settings-and-permission/index.tsx:630` is correct and should stay.)
- AI chatbot, Copilot, Get Started / signup with plan, Billing — **IN PROGRESS (owner)**.

---

## 6. PHASE 2 — one line each, not specced

- Dispositions carry no outcome meaning (name, parent, description only), so a disposition cannot end a lead, schedule its callback, or add it to the do-not-call list.
- No agent-facing callback queue view for the calls a queue has promised to return.
- No per-queue abandoned-call reason capture beyond the hang-up cause.
- No supervisor live "barge on a queue's longest wait" entry point.
- No automatic skill-rating refresh onto queue rows when a person's profile rating changes.

---

## 7. Production and recoverability — our lane, and urgent

Not a feature gap. A backup problem.

**The source mirror is behind production, and in places has no copy at all.**

| What runs | Where its source is | Risk |
|---|---|---|
| `campaign-api` — deployed bundle built **15 Sep** | Mirror `215:/home/ucaas/UCAAS/mcm-repos/campaign-api` last commit **6 Sep** (`5ac4734`) | **Nine days of production behaviour has no source.** `retry_ladder`, `retry_by_outcome`, `agentOwnedRecords`, `declineDispositions`, `preview_timeout_action` and the `max_attempts_per_day` daily-cap logic all run in production and return **zero** hits in the mirror's `src/`. **Control:** `max_lines` was found in 3 mirror files by the same search |
| `dialplan_service.py`, `queue_media.py` (the live dialplan generator) | Only `181:/opt/fs-xml-api-1.2.5/.git` | **No off-box copy confirmed.** If 181 is lost, the file that decides how every call is routed is lost with it |
| `queue_agent_service.py` (the live agent picker) | Only `181:/opt/queue-agent-service/.git` | Same |

This sits directly under `docs/BUILD-SCOPE.md` §4B and the working agreement's
"work that exists on one disk is work that can be lost". **Recommended before any
feature work: push `/opt/fs-xml-api-1.2.5` and `/opt/queue-agent-service` to a
named remote, and reconcile the campaign-api mirror with what is deployed.**

**Also noted, lower severity:** `NODE_ENV=development` in
`181:/var/www/prod/campaign-api/.env`. Worth a decision — it changes error
verbosity and caching in a production process.

**Checked and found benign:** campaign-api shows 260 lifetime restarts in pm2, but
`unstable restarts` is 0, current uptime is 3 days and the error log is empty.
On this evidence it is deploy churn, not a crash loop. Not reported as a defect.

---

## 8. Vocabulary — their word, our word

Written down so nobody imports theirs into our screens.

| Reference term | Ours | Note |
|---|---|---|
| Queue / ACD queue | **Call queue** | Same object |
| Ring group / hunt group | **Department** | Menu says Department; several dropdowns say Group. Same object, two names — worth settling |
| Agent | **Member** (queue) / **Agent** (dialer) | Two words for one person in two places |
| Tier | **Tier** (members), **Escalation** (the widening rule) | We split one of their concepts across two screens |
| Place in line / position announcement | **Announce position** | |
| Estimated wait time | **Announce wait time** | |
| Queue callback / virtual hold | **Callback** | |
| After-call work (ACW) | **Wrap-up** | |
| Disposition / wrap code | **Disposition** | Ours carries no outcome meaning (§6) |
| Service level (80/20) | **Answering target** on screen, `service_level` in storage | |
| Short abandon | **Short hang-up** | |
| Pacing ratio / over-dial | **Dial ahead** + `max_calls_per_agent` | We split one dial into two controls |
| Campaign | **Campaign** | |
| Contact list | **Lead group** | |
| DNC / suppression list | **Do not call** | |

**A trap worth naming:** their *department* is often a full phone line with its
own numbers, hours and hold queue. Ours is a list of people who ring together,
and — per §3.1 — it does not even order them the way the screen says. Do not
promise their department behaviour on our object.

---

## 9. What I could not check, and why

Stated rather than guessed.

- **`inbound.closed`** (campaign, where callers go outside hours) — I proved
  `route_number` and `inbound.ring_strategy` have no reader, but did not trace
  this third field. Unverified, **not** claimed absent.
- **Who writes `user_detail.skill_stars`** onto an agent's queue row. The picker
  reads skills from that copy (`queue_agent_service.py:1278–1290`). If the copy
  is not refreshed when a person's profile rating changes, skills routing quietly
  uses stale ratings. I found the read; I did not find the write.
- **No live call was placed.** Everything here is read from source, from running
  processes and from configuration on 181. Nothing was proven by a real phone
  call, which is the only thing that earns LIVE VERIFIED. Every row above is at
  best CONFIRMED-by-code-reading and should be retested by call before anyone
  says it works to a customer.
- **Databases were not queried.** I did not count how many ring groups use the
  three broken strategies, so the blast radius of §3.1 is unquantified.
- **`fs-configuration-manager`** is running and consumes `leave_room_if_no_agent`.
  I proved `mod_callcenter` is not loaded, so its queue config cannot route calls,
  but I did not audit what else that service does.
- **Earlier audit documents were not diffed line by line.** §2 corrects the claims
  I was asked to re-verify; other claims in those documents remain unchecked and
  should not be trusted by default.

---

## 10. What to build first

| # | Item | Size | Why |
|---|---|---|---|
| 1 | Ring-group round robin actually rotates | **S** | The most-chosen broken option; one counter in the dialplan generator, using a pattern that file already uses |
| 2 | Label or hide the ring-group options nothing honours | **XS** | Stops the product promising what it cannot do, today, while (3) is built |
| 3 | Ring groups ask the picker for their order | **M** | Fixes longest-idle and least-occupied by reusing tested code rather than writing it twice |
| 4 | Campaign inbound: route the number on start, unroute on stop | **M** | Turns a dead switch into returned calls answered |
| 5 | "Hold callers when no one is on duty" reaches the Lua | **S** | One variable, one condition; the exit path exists |
| 6 | Trim the wrap-up dropdown to the behaviours that differ | **XS** | Honest screen in an afternoon |
| 7 | Agent panel: a skip action and a request action for wrap-up | **S** | Makes two of the five modes real; the server side is already built |
| 8 | Correct the stale note and comment (§3.5) | **XS** | Recovers a working feature the screen talks people out of |

**Before any of it** — §7. Getting the live switch services and the campaign-api
source off 181 and into a remote is worth more than every row in this table,
because it is the only one whose failure mode is permanent.
