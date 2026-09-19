# Switch fixes CC-8 to CC-11 — written, not applied

Written 19 September 2026 by the VoIP engineer. Corrects one row of
`docs/CC-AUDIT-INBOUND-OUTBOUND.md`.

**Nothing in this document has been deployed. Nothing on 181 was edited,
restarted or called.** Everything below is a prepared patch in this repo,
tested against a byte-identical copy of the live file, waiting on the owner's
approval per `docs/BUILD-SCOPE.md` §4a — the standing authority ends at
"ready to deploy".

Evidence host for every measurement: **181 = `104.194.8.181`**. `142.93.121.121`
is retired and was not used. Frontend and patch source: **215**, this repo.

---

## 0. Where the files are, and why they are not in a directory of their own

`backend-patches/` is root-owned; `mkdir` inside it fails as `ucaas`. As
instructed, the work is filed under the existing module each patch targets:

| Item | File |
|---|---|
| CC-8 | `backend-patches/fs-xml-api/patch_ring_strategy_rotation.py` |
| CC-8 | `backend-patches/fs-xml-api/apply-ring-strategy-rotation.sh` |
| CC-9 | `backend-patches/fs-xml-api/patch_campaign_number_release.py` |
| CC-9 | `backend-patches/fs-xml-api/apply-campaign-number-release.sh` |
| CC-10 | `backend-patches/fs-xml-api/patch_hold_when_no_agent.py` (queue_media.py) |
| CC-10 | `backend-patches/queue-agent-service/patch_on_duty_count.py` |
| CC-10 | `backend-patches/freeswitch/patch_lua_hold_when_no_agent.py` |
| CC-10 | `backend-patches/fs-xml-api/apply-hold-when-no-agent.sh` (drives all three) |
| CC-11 | No patch. Specified in §4 with sizes, and the reason it is not a patch. |

**Every patch is idempotent, and here is why rather than the claim.** Each one
writes a marker token into the file it changes (`MCM_RING_ROTATION`,
`MCM_CAMPAIGN_RELEASE`, `MCM_HOLD_NO_AGENT`, `MCM_ON_DUTY_COUNT`,
`hold_when_no_agent`) and looks for that token *first*. A second run prints
`ALREADY APPLIED` / `already applied` and exits 0 having written nothing. Before
writing, each also asserts that every anchor it is about to replace appears
**exactly once** — so a file that has drifted is refused rather than
half-patched. Demonstrated on copies of the live files:

```
patch_ring_strategy_rotation.py  run 1: md5 abd1aba4… -> e2cafc0e…   run 2: ALREADY APPLIED
patch_campaign_number_release.py run 1: md5 abd1aba4… -> b7017ee5…   run 2: ALREADY APPLIED
patch_hold_when_no_agent.py      run 1: md5 beeb4e80… -> 579d2217…   run 2: ALREADY APPLIED
patch_on_duty_count.py           run 1: md5 99e30610… -> dbab5b46…   run 2: ALREADY APPLIED
patch_lua_hold_when_no_agent.py  run 1: applied                       run 2: already applied
```

The two `dialplan_service.py` patches were also applied **in both orders** to the
same copy; they do not touch each other's anchors and the result compiles.

---

## 1. CC-8 — ring group round robin now rotates, and Random is random

### What was wrong, measured

`181:/opt/fs-xml-api-1.2.5/dialplan_service.py`, `department_bridge_target()`,
**line 3094** (definition) and **line 3107** (the whole of the behaviour):

```python
separator = "," if strategy in ("", "ring_all", "simultaneous") else "|"
return separator.join(per_member)
```

The member list is used in saved order every time. Five choices, two
behaviours. The single call site is **line 5335**.

**Blast radius, which the audit left unquantified.** Counted across all 82
tenant databases on 181 (`ring_groups.forward_call_actions -> $.ring_strategy`),
19 Sep 2026:

| strategy | groups | before | after |
|---|---|---|---|
| `ring_all` | 24 | correct | unchanged |
| `linear` | 5 | correct | unchanged |
| `random` | 5 | **wrong** — never random | fixed |
| `round_robin` | 2 | **wrong** — same person first, always | fixed |
| `longest_idle` | 2 | **wrong** — no idle input exists | still wrong, now labelled |

38 groups; 9 were getting a behaviour nobody chose; 7 of those 9 are fixed here.

*Note on the dropdown itself:* the options actually offered are `ring_all`,
`linear`, `round_robin`, `longest_idle`, `random`. The on-screen description map
described `least_occupied`, which has never been offered, and had **no entry at
all** for `random`, which is. Both corrected (§5).

### The change

`department_bridge_target()` gains a `group_key` argument (the group's uuid,
already in scope at the call site as `route_value`) and orders the members
before building the bridge string:

* `round_robin` — start one member further along on each call, from a per-group
  counter held in the service under a lock.
* `random` — shuffled for this call.
* everything else — byte-identical to today, including the separator, which is
  not touched at all.

**Why a counter in the process and not in a database.** This function runs while
a call is ringing. Losing the counter to a restart costs one call's worth of
fairness; a database write on the call-setup path costs every caller. The audit
suggested the `mod_hash` trick used for `cc_max_callers` — that trick lives in
`callcenter-queue.lua`, not in this file, and is not reachable from the dialplan
generator. This is the equivalent that is.

### Proven before deployment

Extracted from the patched copy and exercised directly:

```
ring_all               commas, no pipes            (unchanged)
linear      x3         1001, 1001, 1001            (unchanged)
round_robin x7         1001,1002,1003,1001,1002,1003,1001
round_robin other grp  1001,1002,1003              (counters are per group)
round_robin no key     1001, 1001, 1001            (falls back to today)
random      x20        all three seen first
longest_idle x3        1001, 1001, 1001            (unchanged, honestly labelled)
one member             unchanged;  empty list      ''
roster shrunk 5 -> 2   no index error
```

### Verification at deploy — a real call, with a control

1. A ring group with **three** members, set to **Round Robin**. Ring it four
   times. First, second, third member must ring first in turn, then back round.
2. **CONTROL:** a second group, same three people, set to **Linear**. Ring it
   four times. The **same** member must ring first every time.
   *If both rotate, the strategy is being ignored and this has not worked. If
   neither rotates, the service did not restart.*
3. **SECOND CONTROL:** a **Ring All** group must still ring every phone at once.
4. On 181: `journalctl -u fs-xml-api -f | grep "routing to group"` shows the
   strategy and member count for each call.

### Rollback

```
cp -a /opt/fs-xml-api-1.2.5/dialplan_service.py.bak-ringrotation-<stamp> \
      /opt/fs-xml-api-1.2.5/dialplan_service.py && systemctl restart fs-xml-api
```

No database is written. There is nothing else to undo.

### CC-8b — the follow-up, not half-built here

**Longest idle (and least occupied, which is not offered): size M.** Nothing on
the ring-group path knows who has been idle longest. The agent picker on
`127.0.0.1:9006` does — `queue_agent_service.py:1134–1145` implements
`longest-idle-agent`, `agent-with-least-talk-time`, `agent-with-fewest-calls`,
`round-robin` and `random` properly, and it is live for queues. The work is to
let a ring group ask it for an order: a roster loader that reads
`ring_groups.members` instead of the queue collection, an endpoint that returns
an order without the queue bookkeeping, and the dialplan calling it with a
timeout that fails back to today's order. **M**, and deliberately not started:
a half-built version of this would be a call-path HTTP dependency with no
fallback, which is worse than a mislabelled dropdown.

Until it lands, the option says so on screen (§5).

---

## 2. CC-9 — a campaign takes a number and never gives it back

### This corrects the audit

`docs/CC-AUDIT-INBOUND-OUTBOUND.md` §3.2 says `route_number` has zero readers on
181 and concludes nothing happens. **The first half is true; the conclusion does
not follow, and the feature works.**

`route_number` is absent from campaign-api because campaign-api is not the
writer. The **browser** is. On a successful campaign save,
`src/pages/auto-dialer/campaign/add-edit-campaign/index.tsx:222` calls
`routeNumberToCampaign()` (`src/pages/auto-dialer/campaign/inbound-routing.ts`),
which writes the number's own
`forward_call_actions.call_handling.business_hours` as a `QUEUE` rule pointing at
the campaign's queue and stamps it `campaign_routed: true`. The dialplan
generator has honoured a QUEUE rule on a number since long before any of this
(`dialplan_service.py:5390`).

Measured on 181, `mycountrymobile_db`, 19 Sep 2026:

* `did_numbers`: **69 rows, 7 carrying `campaign_routed: true`**, each a QUEUE
  rule naming a campaign queue, written 16–18 Sep.
* `campaigns`: `settings.inbound` present on **106 of 119**;
  `settings.inbound.route_number` true on **31**; true **and** PROCESSING on 5.
* **Control for the "zero" claims above:** `settings.ring_strategy` present on
  106, `callerId` on 119, `settings` on 119 — the same query shape finds what it
  should. (My own first pass queried top-level `inbound` and got 0 of 119; that
  was a false negative from the wrong key path, and is exactly the trap the
  project keeps falling into. The corrected path is `settings.inbound`.)

**The ring strategy half also works.** `inbound.ring_strategy` is mapped by
`campaign-mappers.ts:188–191` onto `settings.ring_strategy`, campaign-api copies
`settings` verbatim onto the campaign's own queue, and `queue_media.py:413`
reads it into `cc_ring_strategy`. Proven end to end on live data: campaign
"ertyj" stores `round-robin` and its queue `6aaa95b47adc636774411d4e` carries
`{"label":"Round Robin","value":"round-robin"}`.

### What is actually broken — the release, not the route

Nothing ever puts the number back. The screen promises "while it runs"; the only
thing that undoes the capture is a person clicking Restore. Three consequences,
all present in live data today:

1. **Four of the seven captured numbers belong to campaigns that are PAUSE, not
   PROCESSING** (two are PROCESSING and correctly held; the seventh is item 2).
   Their callers reach a campaign team for a campaign that stopped days ago.
2. **`+16313091186` points at queue `6aacf4017adc6367741233f6`, which no longer
   exists.** Every caller to that number is answered, hears hold music for the
   queue timeout and is hung up on. That is a dead number, right now.
3. **`+12244511273`'s saved "previous" rule is itself a `campaign_routed` rule**
   pointing at another campaign's queue ("neel"). Restoring by hand would
   restore a different campaign's capture. Captures nest.

### The change, and why it is not a stop hook

A stop hook has the failure mode that produced this defect: a hook that does not
run leaves the number captured for ever. A crash, a pm2 restart, a campaign
deleted rather than stopped, a browser closed mid-save.

Asking per call cannot be missed. New function `campaign_routing_in_force()` in
`dialplan_service.py`, called on one line in the inbound router immediately after
`biz_hours` is read (**live line 4950**):

```
rule not stamped campaign_routed  -> returned untouched (62 of 69 numbers,
                                     one dictionary lookup, no database read)
stamped, campaign PROCESSING and route_number still true
                                  -> the campaign rule, exactly as today
otherwise                         -> the rule the number had before the
                                     campaign, unwound through nesting
```

No writes. Nothing to undo. A campaign restarted is captured again by the same
test, with no second write. Every failure resolves towards **today's** behaviour:
Mongo unreachable, an unreadable campaign, a stamped rule that is not a QUEUE —
all keep the campaign rule.

### Proven before deployment

Exercised against stubs built from the seven real rows:

```
ordinary number (no stamp)       unchanged
ordinary QUEUE rule (no stamp)   unchanged
campaign PROCESSING              keeps the campaign queue
campaign PAUSE                   falls back to EXTENSION 1000
campaign deleted / queue gone    falls back to {} (number has no rule)
nested capture                   unwinds two levels to the IVR underneath
PROCESSING but switch turned off falls back
paused, nothing saved before     {}
stamped but not a QUEUE          left exactly as it is
Mongo lookup failed              keeps the campaign rule (today's behaviour)
cycle in the data                bounded at 4, keeps the current rule, warns
```

### Verification at deploy — a real call, with a control

1. **TEST:** campaign "ertyj" is PAUSE with the switch on; its number
   `+19146768235` was EXTENSION 1000 (Riya Pandey) before. Ring it. It must ring
   **1000**, not the campaign queue, and 181 must log
   `campaign no longer holds this number` with `campaign_status=PAUSE`.
2. **CONTROL:** campaign "Shazil Inbound" is PROCESSING with the switch on;
   number `+17867056213`. Ring it. It must **still** reach the campaign team and
   must log **no** such line. *If both fall back, the status test is not being
   read and the change is wrong.*
3. **SECOND CONTROL:** any ordinary number with a QUEUE rule never touched by a
   campaign behaves exactly as before and logs nothing.
4. Start the paused campaign again and ring its number: it must reach the
   campaign team again, with no write anywhere. That is the point of deciding it
   per call.

### Rollback

```
cp -a /opt/fs-xml-api-1.2.5/dialplan_service.py.bak-campaignrelease-<stamp> \
      /opt/fs-xml-api-1.2.5/dialplan_service.py && systemctl restart fs-xml-api
```

No database is written, so every number is exactly as it was.

### Separate, and not this patch's doing

`+16313091186` points at a deleted queue. After this it falls back to its own
rule; if it has none, callers get the ordinary "this number has no routing"
outcome and fs-xml-api logs `unhandled route type` naming it. Better than being
answered and abandoned, but that number needs its routing set on the Numbers
screen. **Owner: worth doing before or with this deploy.**

---

## 3. CC-10 — "Hold callers when no one is on duty" becomes a real switch

**Decision: wire it.** It can act without `mod_callcenter`, because the thing
that actually runs a queue is `callcenter-queue.lua`, not `mod_callcenter`, and
the exit path it needs (`take_queue_exit`) already exists and is already used by
the queue timeout. Nothing has to be loaded or configured.

### What was wrong

The setting's only consumers on 181 are `/opt/fs-configuration-manager` and the
**not-running** Go build `/opt/fs-xml-api-1.2.5/fs-xml-api`. Both feed
`mod_callcenter`; `module_exists mod_callcenter` → `false`. The live Lua has
never read it. So every queue holds, in both switch positions.

*(Correcting a note in our own source while I was there: the comment at
`basic-info/index.tsx:211` claimed every queue had been "silently sending
callers away". The truth is the exact opposite — every queue holds. Fixed.)*

### The change — three files, each harmless alone

| # | File | What it adds |
|---|---|---|
| 1 | `181:/opt/fs-xml-api-1.2.5/queue_media.py` | `cc_hold_when_no_agent` = 1 or 0, beside `cc_max_callers` and `cc_wrapup_time` |
| 2 | `181:/opt/queue-agent-service/queue_agent_service.py` | `"on_duty"` on the answer the switch already reads `max_callers` and `exit` from |
| 3 | `181:/etc/freeswitch/scripts/callcenter-queue.lua` | the condition that uses both |

**The distinction that makes this safe.** "Nobody is free" is not "nobody is on
duty". The script already knows the first — an empty `agents` list is what sends
it into the hold loop — and acting on that would be a serious regression: a queue
with three people, all on calls, would start sending callers to voicemail. Only
the picker can tell the difference, which is why part 2 exists. `agents_on_duty()`
counts anybody whose `duty_state` is not `off-duty` and who is not suspended — so
people on calls, on breaks, wrapping up, being offered a call, held by the dialer
or briefly disconnected **all count as on duty**. Only an empty room is empty.

Checked twice: before the wait begins, and on every poll, so a queue whose last
person signs out mid-wait sends that caller on instead of holding them to the
timeout.

Every uncertain answer holds: setting absent or on; picker has not answered yet;
anybody on duty; a campaign customer (they have their own budget and abandon
path); no failover configured. `wait_estimate()`'s own narrower on-duty count is
deliberately left alone — it answers a different question and it works.

### Proven before deployment

`queue_holds_without_agent()` against every shape in the live data:

```
key absent (142 queues)   holds     leave=false (9 queues)  holds
leave=true (35 queues)    leaves    string "true"           leaves
null                      holds     no settings / not a dict holds
behaviour actions:  hold -> cc_hold_when_no_agent=1    leave -> ...=0
```

The patched Lua compiles under `luac`, `luac5.1` and `luac5.3`. Three
correctness points that would have been live bugs and were caught here:

* `room_is_empty_and_told_not_to_hold()` is declared **before**
  `wait_for_agents_with_moh()`, not after — a local declared below a function is
  invisible inside it, which is the exact trap recorded in this file's own
  comment at line 73.
* `handle_queue()` returns on `NO_DUTY_EXIT` explicitly, so the "no agents are
  available" prompt does not play over a caller `take_queue_exit()` has already
  sent to voicemail.
* A queue with no failover falls through to holding rather than dropping anybody.

### ⚠ OWNER DECISION REQUIRED BEFORE THIS IS DEPLOYED

The stored key is the inverse of the screen's wording, and its default is the
opposite of the live behaviour. On 181, `mycountrymobile_db.queues`, 19 Sep 2026:

| `leave_room_if_no_agent` | queues | screen shows | behaves today |
|---|---|---|---|
| `true` | 35 | Hold **OFF** | holds |
| `false` | 9 | Hold **ON** | holds |
| absent | 142 | Hold OFF | holds |
| **total** | **186** | | **all hold** |

An absent key is read as **hold**, so the 142 do not change. But the **35 will**:
they will start sending callers to their failover when nobody is on duty — which
is exactly what their own admin's screen says they do.

Two defensible answers, and this one is not ours to pick:

* **(a) Deploy as is.** The screen stops lying. 35 queues change behaviour on the
  first call after the restart.
* **(b) Backfill first,** so nothing changes for anybody until an admin moves the
  switch. One idempotent Mongo update — **it writes to live customer data**,
  which is why no script here runs it:

  ```js
  db.queues.updateMany(
    {"settings.ring_strategy.leave_room_if_no_agent": true},
    {$set: {"settings.ring_strategy.leave_room_if_no_agent": false}})
  ```

  Re-running matches nothing. It cannot be selectively undone afterwards — the 35
  become indistinguishable from the 9 — so capture their `_id`s first.

### Verification at deploy — real calls, with the control that matters

Two queues on one tenant, the same single member:
**Q-LEAVE** (Hold **off**, failover = a voicemail box) and **Q-HOLD** (Hold
**on**) — Q-HOLD is the control.

1. Sign the member out of both.
2. Ring **Q-LEAVE**: must reach voicemail within a couple of seconds, not at the
   queue timeout. `docker logs mcm-freeswitch | grep "does not hold"` shows one
   line naming it.
3. Ring **Q-HOLD**: must hold for the full timeout and log no such line. *If both
   jump to voicemail, the setting is not being read.*
4. **THE CONTROL THAT MATTERS MOST — the regression this could cause.** Sign the
   member **in** to Q-LEAVE and put them **on a call**. Ring Q-LEAVE from a third
   phone. The caller **must hold**. If this caller goes to voicemail, roll back
   immediately: the patch is reading "nobody free" instead of "nobody on duty".
5. While a caller waits in Q-LEAVE, sign the last member out. That waiting caller
   must be sent to the failover without waiting for the timeout, logging
   `The last person left`.

### Rollback

Each file independently; **rolling back the Lua alone restores today's behaviour**,
because the other two only publish facts nothing else reads.

```
cp -a /opt/fs-xml-api-1.2.5/queue_media.py.bak-holdnoagent-<stamp> … && systemctl restart fs-xml-api
cp -a /opt/queue-agent-service/queue_agent_service.py.bak-onduty-<stamp> … && systemctl restart queue-agent-service
cp -a /etc/freeswitch/scripts/callcenter-queue.lua.bak-holdnoagent-<stamp> /etc/freeswitch/scripts/callcenter-queue.lua
```

The Lua needs no restart — FreeSWITCH reads it fresh for every queue call. That
is also why a syntax error in it is every queue call on the platform, and why
`apply-hold-when-no-agent.sh` compiles it locally **and** through
`fs_cli -x luarun` before it lands.

---

## 4. CC-11 — wrap-up: what the behaviour needs, and why no patch is attached

The labels were made honest this morning (commit `953d195`), so the screen is no
longer lying. This is about the behaviour. Three findings, each with its home and
its size.

### 4.1 `OPTIONAL` — the skip control **exists and is inert**

This is sharper than the audit's "no skip action exists". There **is** one:
`src/pages/phone/console/stage-column.tsx` renders a **"Close wrap-up"** button,
and `DialpadEndedScreen`'s close calls the same handler. Both call `endWrapup` in
`src/pages/phone/console/use-console-call.ts:99`, which is:

```ts
const endWrapup = useCallback(() => {
  if (wrapupId) dialpad.clearSession(wrapupId);
  setWrapupId(null);
}, [dialpad, wrapupId]);
```

It clears the local session and tells nobody. The picker keeps the person in
wrap-up until the timer expires. So the agent presses a button labelled like a
skip, the panel disappears, and they are still not taking calls.

**Where the fix lives:** the frontend, in `endWrapup`. It should call the same
pair the disposition save already calls — `makeCallQueueAvailable`
(`POST /api/call-queue/agent/status`) and campaign-api's existing relay of
`wrapup-end` to `127.0.0.1:9006` — and only when the queue's `wrapup_prompt`
permits skipping (`OPTIONAL`), reading the mode from
`session.queueMetaData.response.settings.after_call.wrapup_prompt`. Under
`MANDATORY` it must keep doing nothing but hide the panel.
**Size S.** No server work: `wrapup-end` exists at :9006 and campaign-api already
relays it (`CallNotesWithDispositionRepository`, deployed bundle).

Interim honesty shipped today: the console now says under the button that closing
the panel hides it and you stay in wrap-up until the timer ends or a disposition
is saved.

### 4.2 `AGENT_REQUESTED` — confirmed it can never fire, and where its caller belongs

`queue_agent_service.py:656` waits on `wrapup_requested_at`. That field is
written only by the `wrapup-request` action (`AGENT_ACTIONS`, line 2584;
handler, line 2929). **Nothing calls it.** Control: `wrapup-end` appears 6 times
in the deployed campaign-api bundle and `wrapup-request` 0 times — the same
search finds one and not the other.

**Where it should live:** campaign-api, as a sibling of the `wrapup-end` relay,
behind the existing authenticated call-queue router. There is already a route on
that router taking an agent's queue state —
`POST /call-queue/queue/agent/status` → `setAgentQueueStatus`, with
`agentStatusValidation` — which is the natural place for it. Then a **"Start
wrap-up"** control in the agent panel, enabled only when the queue's mode is
`AGENT_REQUESTED`.

**Size S for the relay + button.** But see the blocker below.

### 4.3 `MANDATORY_FORCED_TIMEOUT` — an owner decision, not a bug

`wrap_window()` (`queue_agent_service.py:630–667`) ends with one branch that both
`MANDATORY_TIMEOUT` and `MANDATORY_FORCED_TIMEOUT` fall into. There is no
implementation to restore, because no one has ever said what "forced closed"
should *do* differently. The defensible distinction, and my recommendation:

* `MANDATORY_TIMEOUT` — the timer expires and the agent goes back to
  **Available**. (Today's behaviour for both.)
* `MANDATORY_FORCED_TIMEOUT` — the timer expires, the wrap-up is closed against
  the agent's will and they are put into **not-ready** rather than Available, so a
  supervisor can see who is repeatedly failing to label calls and the agent is
  not handed another call mid-thought.

**Size XS** once the meaning is chosen (one branch in `wrap_window`, plus the
state write). **Not built, because choosing what happens to an agent who runs out
of time is a product decision, not an implementation choice** —
`docs/BUILD-SCOPE.md` §4a rule 4. The label already says it behaves the same.

### Why 4.2 is not attached as a patch

It needs a **new HTTP route in campaign-api**. Every campaign-api patch in this
repo edits the deployed webpack bundle `181:/var/www/prod/campaign-api/dist/src/index.js`,
and per `docs/CC-AUDIT-INBOUND-OUTBOUND.md` §7 that bundle is **nine days ahead of
its source mirror** (deployed 15 Sep; `mcm-repos/campaign-api` last commit 6 Sep,
`5ac4734`). Patching a bundle is a reasonable way to change an existing line. It
is **not** a reasonable way to add a route: the route would vanish at the next
real build, and nobody would know why the button stopped working.

**The right order is §7 first.** Reconcile campaign-api's source with what is
deployed, then add the route in source. Writing it as a bundle patch now would
be adding to the problem that audit already named as the worst one on the board.

---

## 5. Frontend honesty changes — made in this repo, linted, not deployed

`npx eslint` clean on all five files; `tsc --noEmit` reports nothing on any of
them.

| File | Change |
|---|---|
| `src/pages/admin-settings/constants.ts` | `MEMBER_RING_STRATEGY_OPTIONS`: **Longest Idle** is labelled *"— not in effect, rings in the saved order"*, in the same style as this morning's wrap-up labels. Round Robin and Random keep clean labels because CC-8 makes them true. |
| `src/pages/admin-settings/.../new-department/consts.ts` | The description map described `least_occupied` (never offered) and had **no entry for `random`** (which is offered). Added Random; rewrote Longest Idle and Least Occupied to say plainly that they ring in the saved order; rewrote the rest to describe what the switch does. |
| `src/pages/.../call-queue/.../basic-info/index.tsx` | "Hold callers when no one is on duty" now opens with *"Not in effect yet — every queue holds today, whichever way this is set."* Also corrected the source comment above it, which claimed the opposite of the measured truth. |
| `src/pages/auto-dialer/campaign/.../inbound/index.tsx` | The number list now warns that the number does **not** go back on its own when the campaign stops. |
| `src/pages/phone/console/stage-column.tsx` | A line under "Close wrap-up" saying it hides the panel and you stay in wrap-up until the timer ends or a disposition is saved. |

**Three of these are true only until their patch deploys, and each is marked in
the source with the file that removes it.** Part of the deploy checklist:

* Deploying **CC-8** → no change needed. The Longest Idle label stays until CC-8b.
* Deploying **CC-9** → remove the "does not go back on its own" warning in
  `inbound/index.tsx`.
* Deploying **CC-10** → remove "Not in effect yet — every queue holds today,
  whichever way this is set." from `basic-info/index.tsx`.
* Building **CC-11 §4.1** → remove the line under "Close wrap-up".

`npm run test:core` is red from uncommitted billing work in another lane
(`src/lib/billing-money.ts`, `import.meta.env` under a CJS harness) and was left
alone.

---

## 6. What the board should say

Nothing here may be marked CONFIRMED by me. Suggested states:

| Row | State | Why |
|---|---|---|
| **CC-8** | still **NOT WORKING**, patch CLAIMED-pending-deploy | Written and unit-proven; not on 181 |
| **CC-8b** | new row, **NOT WORKING**, size **M** | Longest idle / least occupied via the picker |
| **CC-9** | **row text is wrong and should be corrected** | "never read" is false — 7 numbers are routed today. The defect is that nothing releases them. Patch written |
| **CC-10** | still **NOT WORKING**, patch CLAIMED-pending-deploy, **blocked on an owner decision** | The 35 queues |
| **CC-11** | **NOT WORKING**, split: §4.1 size S (frontend only), §4.2 size S but **blocked on §7**, §4.3 **owner decision**, size XS after |
| **§7** | unchanged, and it is now blocking CC-11 | campaign-api source is nine days behind production |
