# Who may end, move, merge, park or transfer whose call — the evidence,
# what was built, and what is left

Everything below was read from the **live bytes on 104.194.8.181**
(`ssh mcm-api-new`, `hostname` = `reliablesite`, `hostname -I` =
`104.194.8.181`), read-only: `cat`, `grep`, `md5sum`, `stat`, `journalctl`,
`ss`, `iptables -S` and `SELECT` only. **No socket event was emitted, no call
was touched, no channel was killed, nothing was written on that host.**

Status: **TESTED**. Not deployed, not live-verified, and nobody here writes
CONFIRMED.

---

## ⚠ FOR THE OWNER, FIRST — a button on the live product looks broken today

This is **not** about anything this lane built, and this lane has **not** fixed
it, because it is another session's patch and two people must never edit the
same file.

On 21 September at 14:03 UTC another session installed a conference-control
patch on the live call manager. Reading the bytes that are running right now,
that patch puts its helper (`__mcmConfCtl`) in one part of the program and then
uses it from a **different** part that cannot see it. On that reading, two
buttons stop working the moment anybody presses them:

* **muting or holding one person in a conference**, and
* **adding someone to a conference that already exists**.

Both would fail silently, in the call manager, with a `ReferenceError`.

How sure is this? It is a **reading of the code, not a pressed button**. The
control that makes it more than a guess: the *same bundle* contains a helper
that is done correctly (`__mcmMonitor`), exported once and imported once, and
the conference one has **zero** exports against that one. The call manager's log
since 14:03 shows **no** such error — but it also shows no conference-member
event at all in that window, so that silence is consistent with "nobody has
pressed the button yet", not with "it works".

**What to do:** ask the session that installed the conference patch to check it,
with a real two-person conference on real handsets. Nothing in this lane depends
on that helper.

---

## 0 · The bytes moved under this lane, and that is recorded

The guard package pinned two replicas. Neither is what is running any more.
Another lane applied a conference-control patch to both bundles at
**2026-09-21 14:03 UTC** and left its own backups behind:

| file | pinned replica | backup that lane took | running now |
|---|---|---|---|
| `/var/www/prod/socket-api/dist/src/index.js` | `89a61bd6…5df0`, 99,729 B | `index.js.bak-confctl-20260921-140335`, **99,729 B** | `93518945669af4363c6c261adae54400`, 100,560 B, mtime 14:03:35 |
| `/opt/esl-manager/lib/index.js` | `b32471af…7cc8`, 215,054 B | `index.js.bak-confctl-20260921-140332`, **215,054 B** | `1d1c58dc0c1da978fae1f559970d5753`, 217,738 B, mtime 14:03:32 |

The backup sizes are exactly the pinned sizes, so the pinned bytes are what
that lane started from and nothing was lost. Byte copies of what is running are
now in `live-bytes/20260921-1403/`, and **every anchor this work uses occurs
the same number of times in both copies**:

```
socket-api        old  new        esl-manager             old  new
call-hangup         2    2        hangupUuid                5    5
rescue              2    2        uuid_kill                 2    2
call-monitor        3    3        sip_h_X-Domain           16   16   <- control
ensureVerifiedUser  4    4        cc_queue_id               3    3   <- control
allowed_queue_uuids 0    0        callcenter.monitor        3    3   <- control
zzqqnothing         0    0        zzqq_not_in_this_bundle   0    0   <- control
```

The patchers pin **both** chain bases by md5 and refuse anything else, exit 3.

---

## 1 · The chain, as it really is

```
browser  --socket.io "call-hangup" {data:{call_uuid | uuid, …}}-->  socket-api
socket-api  --NATS "callfsevents" {type:"call-hangup", …}-->  esl-manager
esl-manager  NatsController: case "call-hangup" -> CallController.hangupUuid(n)
hangupUuid  --ESL "uuid_kill <uuid> NORMAL_CLEARING"-->  FreeSWITCH
```

`call-hangup` is one of **nine** events in a shared loop in
`socket-api/dist/src/index.js`: `add-call-conf`, `remove-call-conf`,
`conf-member-control`, `call-seperate`, `merge-call`, `presence`,
**`call-hangup`**, `park-call`, `call-transfer`.

---

## 2 · The finding, re-derived, and the attempts to disprove it

### 2.1 socket-api forces the tenant only when the browser asks it to

There is a rescue block, and it does force the tenant — but it is gated on a
field the browser sets:

```js
if (event === "call-hangup" && data.rescue) {
    const u = (socket && socket.user) || {};
    data.domain = String(u.domain || "").trim();
    data.requested_by = u.uuid || u.user_uuid || u.userUuid || "";
    data.supervisor_extension = String(u.extension || "").trim();
    console.log(JSON.stringify({ kind: "rescue-action", … }));
}
```

And, unlike `call-monitor` in the same file, the loop never calls
`await SocketController.ensureVerifiedUser(socket)` and never refuses a blank
tenant. `call-monitor`, for comparison, re-verifies, returns 401 on a blank
tenant, and deletes `data.endpoint_override` — a field the browser must not
choose.

**What makes this more than a reading.** Counted in this repository on the same
day, the product has **six** hang-up buttons and **five send no `rescue`**:

| file:line | payload | rescue |
|---|---|---|
| `src/pages/monitoring/all-calls/index.tsx:322` | `{data:{call_uuid}}` | no |
| `src/pages/monitoring/all-users/index.tsx:249` | `{data:{call_uuid}}` | no |
| `src/pages/monitoring/department/index.tsx:158` | `{data:{call_uuid}}` | no |
| `src/pages/monitoring/call-queue/index.tsx:258` | `{data:{call_uuid}}` | no |
| `src/pages/dashboard/live-dashboard/index.tsx:412` | `{data:{call_uuid}}` | no |
| `src/pages/auto-dialer/campaign/campagin-summary/index.tsx:1295` | `{data:{uuid, sipCallId, rescue:true}}` | **yes** |

So the tenant stamp is not merely opt-in by an attacker; it is **absent from
five of the six places the product itself ends somebody's call**.

### 2.2 esl-manager proves nothing before `uuid_kill`

`CallController.hangupUuid`, in the running bytes:

```js
static async hangupUuid(e){
  const n = e.fsServer||e.server||o.fsServer,
        t = e.uuid||e.call_uuid||e.callUuid||e.uniqueId;
  if(!t) return void console.warn("CallController.hangupUuid missing uuid in payload:", e);
  const a = ye(t)||t, r = O.get(a), i = e.b_leg_uuid||e.bLegUuid||ge(a,r),
        l = … { …, domain: e.domain||"", … },          // <- domain is DATA only
        s = Array.from(new Set([t,a,i].filter(Boolean)));
  Ne(l, ...s);                                          // tells the board it ended
  console.log("CallController.hangupUuid request:", …);
  for(const e of s){ o.ESLController.event({command:"uuid_kill", arg:`${e} NORMAL_CLEARING`, …}); }
}
```

`e.domain` is copied into the payload it publishes and is **never compared to
anything**. Measured mechanically: between `static async hangupUuid(e){` and
`command:"uuid_kill"` there are **zero** occurrences of `uuid_getvar` or
`show channels`. The positive control is in the same file, sixteen times.

### 2.3 Every other gate I looked for, and whether it holds

| Could something else be stopping this? | Answer, measured on 181 |
|---|---|
| Is the call uuid guessable? | No — a random v4-shaped FreeSWITCH uuid. It has to be **known**, not guessed. That is a real cost to an attacker and it is the reason this is a strong reading and not a demonstrated exploit |
| Is the uuid handed only to the tenant's own clients? | The live-calls board is tenant-scoped (`emitSwitchLiveCalls` refuses a blank domain and asks `callcenter.live.snapshot` for one domain). But uuids also appear in CDR exports, recordings metadata, support tickets and URLs. "Hard to obtain" is not "scoped" |
| Does the ESL command itself scope by domain? | **No.** `uuid_kill <uuid> NORMAL_CLEARING` takes a uuid and nothing else. FreeSWITCH has no tenant concept here |
| Is there a NATS subject ACL? | **No.** The running process is `/usr/local/bin/nats-server --addr 127.0.0.1 --port 4222 --http_port 8222` — **no `-c` config file at all**, so there is no `authorization` block and no per-subject permissions. It is bound to loopback, which is a network barrier, not an authorization one: anything already on the host may publish any subject |
| Who else publishes `call-hangup`? | **Nobody.** `call-hangup` appears in exactly two files on the box: socket-api's bundle and esl-manager's. The `callfsevents` control search also finds socket-presence-api, which has the publish helper but names `call-hangup` **zero** times (its own `presence` string, 2, is the positive control). No campaign dialer, no default-api, nothing under `/opt` |
| Does anything call `hangupUuid` directly? | **No.** Five occurrences in the bundle: the definition, three log strings, and the one `case "call-hangup"` arm |
| Is socket-api reachable from outside? | Bound to `127.0.0.1:3003`, dropped at the firewall for new connections from anywhere but the host and the docker ranges, and not proxied by any enabled nginx site. Four barriers — but anything **on** the host, or in a container on `172.16.0.0/12`, is inside all four, and so is any signed-in browser going through the normal socket |
| How busy is this path? | 7 days of `journalctl -u esl-manager`: **5** `hangupUuid` requests, all `fsServer:"127.0.0.1"`. Positive control `NatsController callfsevents: call-hangup` also 5; negative control 0. Two extra `uuid_getvar` calls cost nothing here |

**I could not disprove it.** Nothing in the chain compares the target channel's
tenant to the caller's.

### 2.4 The two answers, plainly

* **Can a signed-in person of company A end a call in company B by uuid?** On
  the evidence of these bytes, **yes**, if they know the uuid. **I did not emit
  an event to demonstrate it** — that would have ended a real customer's call.
  This is a static finding, not a live reproduction, and must not be marked
  CONFIRMED.
* **Can an ordinary agent end a colleague's call in their own company?**
  **Yes**, and it needs no cross-tenant step. `hangupUuid` reads no role, no
  extension and no queue.

### 2.5 The one thing that makes this smaller than it looks

**The agent's own hang-up does not use this path.** The web phone ends a call
with JsSIP `session.terminate()` (`src/context/dialpad-context.tsx`) — a SIP
BYE straight to the switch. `call-hangup` is the **supervisor/board** path.
Even a guard that refused every request would leave the ordinary agent's own
red button working. That is also the control the deploy procedure runs first.

---

## 2.6 · THE SWEEP, DONE AGAIN AND COMPLETELY (superseded by §2.7)

The independent audit of 21 Sep confirmed the finding and bounced the first fix
as OPEN, with a diagnosis I accept in full: **it was written against the bytes
the finding quoted, not against every input that reaches `uuid_kill`.** This is
the table that should have existed first. Read from
`live-bytes/20260921-1403/esl-manager/lib/index.js` and from the decoded
socket-api bundle, 21 Sep 2026.

| event in the nine-event loop | esl handler | channel command(s) | uuid input | tenant proved? |
|---|---|---|---|---|
| `call-hangup` | `hangupUuid` | `uuid_kill` × 3 | `t = uuid\|call_uuid\|callUuid\|uniqueId` **(browser)**; `a = ye(t)\|\|t` (derived); `i = b_leg_uuid\|bLegUuid` **(BROWSER)** `\|\| ge(a,r)` (derived) | **V2: each target independently** |
| `remove-call-conf` | `removeCallToConf` | `uuid_kill` | `uniqueId` **(browser)** | **V2: conference member + tenant** |
| `call-transfer` | `transferUuid` | `uuid_transfer` | `uuid\|call_uuid\|callUuid\|uniqueId` **(browser)** | **NO** — socket-api stamps `domain` and forces `value` to the caller's own extension and refuses a blank one (`MCM_TAKE_CALL`), but esl-manager never compares the stamp with the channel. Separate lane |
| `call-seperate` | `seperateCall` | `uuid_setvar`, `uuid_transfer` | `uniqueId` **(browser)** | **NO** — not touched here |
| `merge-call` | `mergeCall` | `uuid_transfer`, `conference` | leg resolved from the redux `bridgeCalls` store, keyed on a browser `sipCallId` | partly — the uuid is server state, the key is not |
| `park-call` | `parkCall` | `valet_info`, `valet_park` | resolved via `y()` + `bridgeCalls`; refuses when the leg or domain will not resolve | partly |
| `add-call-conf` | `addCallToConf` | `conference … dial` | `confId`, `sipCallId`s **(browser)** | **NO** — not touched here |
| `conf-member-control` | `confMemberControl` | `conference mute/deaf` | `confId` + `uniqueId` **(browser)** | **YES** — the conference-control lane proves member, tenant and requester off switch state. **But see the WARNING** |
| `presence` | — (no `case` in the dispatch) | none | — | n/a |

Controls for this table: `uuid_kill` **2**, `uuid_transfer` **4**,
`sip_h_X-Domain` **16**, `cc_queue_id` **4** (after the reach edit),
`zzqq_not_in_this_bundle` **0**. `hangupUuid` has exactly **one** caller, the
`case "call-hangup"` arm.

### WARNING — a live defect this sweep found, in another lane's deployed patch

`confMemberControl` and `addCallToConf` are in webpack **module 551** and
reference `__mcmConfCtl` **bare**, three times. The bundle contains exactly
**one** `const __mcmConfCtl`, at byte 157479, inside **module 737**, and module
737 does **not** export it: `grep -c "n.__mcmConfCtl"` = **0**, against the
control `n.__mcmMonitor=__mcmMonitor` = **1**, which is how module 551
legitimately reaches the monitor helpers as `c.__mcmMonitor`. The name is not
declared or imported anywhere inside module 551's body.

**On a static reading those two handlers throw `ReferenceError` when their
event arrives.** I did not run the bundle. `journalctl -u esl-manager --since
"2026-09-21 14:03"` shows **0** matches for `__mcmConfCtl is not defined`
against **6,000** lines of control traffic — which is consistent with "no
conference-member event has arrived since that patch landed at 14:03", not with
"it works". This is **not this lane's patch and not fixed here**; it is
reported so the conference-control lane can settle it. It is also why the
hang-up guard depends on `__mcmConfCtl` for nothing and carries its own copy of
the three member tests.


---

## 2.7 · THE SWEEP, DONE AGAIN AND COMPLETELY — every browser input that reaches a channel

Read on **104.194.8.181** (`mcm-api-new`, hostname `reliablesite`), read-only,
21 September 2026, from `live-bytes/20260921-1403/` and from the live trees
under `/var/www/prod` and `/opt`. **No socket event was emitted, no call was
touched, nothing was written and nothing was left on that host.** The two
bundles were re-hashed at the start and at the end of this work and had not
moved: socket-api `93518945669af4363c6c261adae54400` (100,560 B, mtime
14:03:35) and esl-manager `1d1c58dc0c1da978fae1f559970d5753` (217,738 B, mtime
14:03:32). No new `live-bytes/` folder was needed.

### 2.7.1 · What socket-api accepts from a browser at all

`socket.on(...)` occurs 51 times in the bundle. Nine loops and forty-two named
handlers. Grouped by whether the handler can reach a channel-affecting command:

| socket loop / handler | reaches a channel? | evidence |
|---|---|---|
| the **nine-event loop** (`add-call-conf`, `remove-call-conf`, `conf-member-control`, `call-seperate`, `merge-call`, `presence`, `call-hangup`, `park-call`, `call-transfer`) | **YES, eight of the nine** | publishes NATS `callfsevents`; esl-manager's `NatsController` has a `case` for eight of them. `presence` has none |
| `call-monitor` | YES | `callcenter.monitor` → `eavesdrop` / `intercept` **originate**. Guarded by e09 + e10 |
| the **transcript loop** (`transcript`, `transcript-stop`, `transcript-restart`, `transcript-prerecorded`) | **YES** | `transcript.request` → `TranscriptController` → `uuid_audio_stream` ×2, `uuid_setvar` ×3. **OPEN — see 2.7.4** |
| `park-lots`, `held-calls` | no — read-only queries | `callcenter.park.lots`, `callcenter.held.calls`; no ESL command |
| the cache loop (`update-group`, `update-ivr`, `update-profile`, `update-number`, `update-queue`) | indirectly | `callcenter_config queue load/reload/unload <value>@<domain>` — a queue, not a channel. Named here, not closed here |
| `on-call-user`, the chat loops (2 × 25 events), the meet loop, `change-language`/`change-password`/`logout`, and the 30 campaign / contact / notification handlers | no | none of them names an ESL command or a `callfsevents` subject |

Controls for that zero: `callfsevents` finds **3** files on the box
(socket-api, socket-presence-api, esl-manager); `callcenter.monitor` finds
**2**; `zzqq_not_a_subject` finds **0**.

**socket-presence-api publishes `callfsevents` but names none of the eight
acting events**: `call-transfer` 0, `call-seperate` 0, `add-call-conf` 0,
`merge-call` 0, `park-call` 0, `call-hangup` 0, `remove-call-conf` 0 — against
its own `presence`, **10**, as the positive control, and `zzqqnotanevent`, 0,
as the negative. There is still no second publisher of these events.

### 2.7.2 · THE TABLE — event/endpoint → handler → command → every input → proven?

`B` = supplied by the BROWSER. `T` = from the verified token, written by
socket-api. `S` = server state (the tracked-call map, the `bridgeCalls` store,
the `conferenceMembers` store, the live channel).

| # | event / endpoint | handler | ESL command(s) | inputs, and where each comes from | tenant proved BEFORE this lane? | closed by |
|---|---|---|---|---|---|---|
| 1 | socket `call-hangup` | `hangupUuid` | `uuid_kill` ×3 | `uuid\|call_uuid\|callUuid\|uniqueId` **B**; `ye(t)` **S**; `b_leg_uuid\|bLegUuid` **B** else `ge(a,r)` **S** | **no** | e14 + e15 (each target independently) |
| 2 | socket `remove-call-conf` | `removeCallToConf` | `uuid_kill` | `uniqueId` **B**; `confId` **B** | **no** | e14 + e15 (`decideConfRemoval`, off the member list) |
| 3 | socket `call-transfer` | `transferUuid` | `uuid_setvar` ×7, `uuid_transfer` | `uuid\|call_uuid\|callUuid\|uniqueId` **B**; `value` **T** (socket-api forces the caller's own extension and refuses a blank one) but `forward_value\|forwardValue\|extension` **B**; `name\|forward_name\|forwardName` **B**, percent-decoded by `V()`; `transfer_type\|transferType\|target_type\|targetType\|forward_type\|forwardType` **B**, but closed to ten words by `N()`; context `A(type)`, eight fixed strings | **no** — and see the reading in 2.7.3 | **e16 + e17** |
| 4 | socket `call-seperate` | `seperateCall` | `uuid_setvar`, `uuid_transfer` | `uniqueId` **B**; `confId` **B** (the variable VALUE); `newcall` **B** (the transfer DESTINATION); `fsServer` **B** | **no** — nothing stamped it at all | **e16 + e17** |
| 5 | socket `add-call-conf`, `confId` present | `addCallToConf` → `S()` | `uuid_transfer` or `conference … dial` | `confId` **B**; `sipUser` **B**; `domain` **B**; `newcall` **B**; `childUniqueId`/`callerUniqueId` **B**; member count **S** | **no** | **e16 + e17** |
| 6 | socket `add-call-conf`, no `confId` | `addCallToConf` → `I()` | `uuid_transfer` ×2 | `callerUniqueId`/`childUniqueId` **B**, else `y(sipCallId, owner)` **S**; `conferenceOwner` **B**; `confId` derived `${a}_${b}` **S** | **no** | **e16 + e17** |
| 7 | socket `merge-call` | `mergeCall` | `uuid_transfer` ×2, `conference … dial` | legs **S** (`bridgeCalls`) but keyed on `sipCallId` **B**; `sipUser` **B** must equal the row's user; `newcall` **B** (the dial string); `domain` **S** (the row's) | partly — the row is server state, the key is not | **e16 + e17** |
| 8 | socket `park-call` | `parkCall` | `valet_info`, `valet_park` | leg `y(sipCallId, owner)` **S**, keyed on `sipCallId` **B** and `conferenceOwner` **B**; lot `e.domain` **B** **wins over** the row's | partly — and the LOT was browser-named | **e16 + e17** |
| 9 | socket `conf-member-control` | `confMemberControl` | `conference mute/deaf` | `confId` **B**, `uniqueId` **B**, `domain`/`requested_extension` **T** | yes — another lane's guard, **but see the WARNING at the top** | **closed by e19** — our proof runs FIRST, in front of their `__mcmConfCtl.decide`, which is not touched. See 2.7.5 |
| 10 | socket `presence` | — | none | — | n/a | n/a |
| 11 | socket `call-monitor` | `MonitorController.monitorCall` | `originate … &eavesdrop()/&intercept()` | `uuid` **B**; `domain`/`supervisor_extension` **T**; `endpoint_override` **B, deleted** | yes — e09 + e10 | already closed |
| 12 | socket `transcript` / `-stop` / `-restart` | `TranscriptController` | `uuid_audio_stream` ×2, `uuid_setvar` ×3 | `sipCallId`/`callerUniqueId`/`calledUniqueId`/`confId` **B**, resolved against the platform-wide live-call store; `domain` **B** wins over the row's | **NO** | **closed by e18 + e19** — and it was worse than 2.7.4 said. See 2.7.5 |
| 13 | HTTP `POST /api/v1/monitor-call` (socket-api) | relayed to `monitorCall` | as row 11 | body-built, no domain, no extension, no reach | no — behind `InternalServerCall`, whose rule is **UNREAD** | fail-closed under enforce; §6. **`InternalServerCall` is now READ — closed by e20 + e21.** See 2.7.6 |
| 14 | HTTP `POST /api/v1/transfer-call` (socket-api) | relayed to `transferUuid` | as row 3 | **the whole body**, `type` forced to `call-transfer` and nothing else. `value` is **NOT** forced here | **NO — and this is the sharpest thing in the sweep. See 2.7.3** | fail-closed under enforce by e17, with a precondition; **the middleware in front of it closed by e20 + e21** |
| 15 | HTTP `POST /api/v1/publish-event` (socket-api) | `user.publish.general.event` | none | body | n/a — no ESL command | n/a |
| 16 | socket cache loop | `addQueue`/`updateQueue`/`removeQueue` | `callcenter_config queue load\|reload\|unload <value>@<domain>` | `value` **B**, `domain` **B** | **no** — but it acts on a QUEUE, not a channel or a registration | **closed by e18 + e19** — the domain is the stamped tenant, the name passes the command-line allowlist |
| 17 | `sofia profile … flush_inbound_reg` | `__mcmPlanFlush` | `sofia` | profile/domain/users, all server-side; `i()` and `a()` validate | yes | already closed |
| 18 | campaign `originate` | `CampaignController` | `originate` | the dial string is built from the campaign row and the carrier row, **S**; no browser field is interpolated | yes | already closed |
| 19 | `originateCallInternal` | — | `originate` | `domain`, `extension`, `number`, `from`, all interpolated into `{sip_h_X-Domain=…}group/user_…` with the context FIXED at `XML internal` | **re-measured: it has NO CALLER.** `.originateCallInternal(` **0** in the whole bundle, against the controls `.confMemberControl(` 1 and `.startTrans(` 3 and the negative `.zzqqNotAMethod(` 0. The campaign path calls `CampaignController.originateCall` (row 18) instead | **OPEN — unreachable, not guarded.** Nothing can reach it today, so nothing is built; if a caller is ever added, its four inputs are unguarded. See 2.7.7 |

### 2.7.3 · `POST /api/v1/transfer-call` — the sharpest row, and what it really is

Rows 3 and 14 are the same handler reached two ways, and they are **not** the
same risk.

**Over the socket, it is denial of service, not redirection.** Verified, not
assumed: socket-api's `call-transfer` branch executes
`data.value = String(u.extension || "").trim();` and refuses when that or the
domain is blank (`[take-call] refused: no extension/domain on the token`). So
the destination is always the *caller's own extension in their own tenant*, and
`transferUuid` reads `e.value` first. A signed-in person of company A who knows
a uuid in company B can therefore **rip that call away from whoever is on it**
— the call is transferred into company B's dialplan looking for an extension
numbered the same as the attacker's, which either rings the wrong colleague or
fails. It is not a redirection *to the attacker*. It is still somebody's
customer call ending mid-sentence.

**Over HTTP, it IS redirection.** `/api/v1/transfer-call` takes
`req.body.data || req.body`, sets `type` and publishes. It forces **nothing**.
A body of `{uuid: <a call in company B>, value: <any phone number>,
transfer_type: "PHONE"}` becomes `uuid_transfer <victim uuid> <any number> XML
number`. That is another company's live call sent to a number of the caller's
choosing.

**Who can reach it.** The same four barriers as `/api/v1/monitor-call` (§6) —
bound to `127.0.0.1:3003`, dropped at the firewall for anything but the host
and the docker ranges, not proxied by any enabled nginx site, and behind
`InternalServerCall`. **The middleware's rule is still UNREAD** (only the `.d.ts`
exists; §6). So this is recorded, exactly as §6 is, as *an accepted risk with a
named gap*, not as "unreachable".

**Who legitimately uses it — measured, with controls.** In the current
socket-api pm2 log (`/root/.pm2/logs/socket-api-out-9.log`, 25,117,323 bytes,
last written 21 Sep 18:56):

| line | count | what it means |
|---|---|---|
| `[take-call]` | **18** | every transfer in this window came over the SOCKET, which stamps |
| `transfer-call ~ req.body` | **0** | the HTTP route was **never hit** in this window |
| `rescue-action` | 5 | CONTROL — matches the 5 `hangupUuid request` lines in the call manager |
| `call-monitor` | 17 | CONTROL |
| `zzqqnothing` | 0 | NEGATIVE CONTROL |

The route has one caller on the box: `default-api`'s
`AIController.aiTransferCall`, which forwards `req.body` verbatim through
`SocketApiService.callSocketApi("transfer-call", "POST", requestData)` — the AI
receptionist handing a call to a human. **It carries no stamp**, so under
`HANGUP_TENANT_ENFORCE=enforce` e17 refuses it as `no-tenant-on-request`. That
is fail-closed and correct, and it is a **behaviour change that must be agreed
before the flip**, not discovered after it. It is step 24's hard precondition.
It is measured at **zero uses** in this window, which is a reason to check
again before flipping, not a reason to skip the check.

Live traffic for the rest, `journalctl -u esl-manager`, seven days to 21 Sep:
`transferUuid request` **18**, `Park:` **224**, `Creating conference from
bridged calls` **55**, `hangupUuid request` **5**, `__addCallToConf request`
**0**, against the control `CHANNEL_BRIDGE` **20,086**. Park and conference
creation are the busy ones, and both are gated by e17, so both are named in the
live pairs in `../README.md` §5. Two extra `uuid_getvar` calls per action cost
nothing at these volumes.

### 2.7.4 · The row that lane did NOT close, named with its evidence

> **SUPERSEDED, 21 Sep 2026.** Rows 12, 16 and 19 below were left open by the
> call-control lane. Rows 12 and 16 are now **closed by e18 + e19**; row 19 was
> re-measured and is **unreachable**. What follows is that lane's reading, kept
> for the record; the re-derivation from today's live bytes, including one
> thing this reading understated and one thing it overstated, is in **2.7.5**,
> and the sweep run again backwards from the command string is in **2.7.7**.

**Row 12 — the transcript loop — is OPEN.** `transcript`, `transcript-stop` and
`transcript-restart` are accepted from any signed-in browser in a *different*
loop of socket-api, published on a *different* NATS subject
(`transcript.request`) and handled by a *different* module of esl-manager
(`TranscriptController`, the module loaded as `u=t(926)`, not the call module).

`startTrans` calls `_findCallByIdentifier(store, payload)` with the browser's
`sipCallId`, `callerUniqueId`, `calledUniqueId` or `confId`, against a
**platform-wide** live-call store, and then issues
`uuid_audio_stream <uuid> start ws://localhost:5555 …` and
`uuid_setvar <uuid> transcript <name>.json`. It also takes
`v = String(e.domain || u.domain || "")` — the **browser's** domain wins — so a
transcript can be filed under a tenant the caller chose. `stopTrans` issues
`uuid_audio_stream <uuid> pause` on every id `_resolveTranscriptionTargets`
returns.

So a signed-in person of company A who knows an identifier from company B can,
on this reading, **start recording and transcribing that call**, or **stop the
transcription of it**. That is a confidentiality problem, not only an
availability one, and it is arguably worse than the row this lane started from.

**It is not closed here, and it must not be described as closed.** It needs the
same treatment — a stamp in that loop and a per-target proof in that module —
and it is a separate lane because it is a separate carrier, a separate subject
and a separate module, and because one builder per feature is the rule.

**Row 16 — the cache loop — is OPEN and smaller.** `callcenter_config queue
load|reload|unload <value>@<domain>` takes a browser `value` and a browser
`domain`. It reloads another tenant's queue configuration from the database; it
does not read, move or end a call. Named so it is not lost.

**Row 19 is named, not re-measured.** `originateCallInternal` builds its dial
string from a click-to-call lookup rather than from a socket payload. This lane
did not re-derive that route's own authorization.

---

## 2.7.5 · ROW 12 RE-DERIVED FROM TODAY'S LIVE BYTES, and the question that decides how bad it is

Read on **104.194.8.181** (`mcm-api-new`), read-only, 21 September 2026, from
`live-bytes/20260921-1403/`. Both bundles were re-hashed at the start and at
the end of this work and had **not moved**: socket-api
`93518945669af4363c6c261adae54400` (100,560 B, mtime 14:03:35) and esl-manager
`1d1c58dc0c1da978fae1f559970d5753` (217,738 B, mtime 14:03:32). No new
`live-bytes/` folder was needed. **No socket event was emitted, no call was
touched, nothing was written and nothing was left on that host.**

### WHERE THE AUDIO GOES — asked first, answered first

**The stream target is server-fixed and a browser CANNOT move it.** It is the
string literal `ws://localhost:5555 mono 16k`, two occurrences in the whole
bundle, built by a closure that takes no URL from anywhere:

```js
(e,n) => e + " start ws://localhost:5555 mono 16k " + JSON.stringify({...})
```

No env var names it either — the only `AUDIO_STREAM` names in the bundle are
three timing numbers (`TRANSCRIPT_AUDIO_STREAM_START_DELAY_MS`,
`…_RETRY_NO_AUDIO_MS`, `…_RETRY_STOP_START_DELAY_MS`). **So this is NOT
call-audio exfiltration to an attacker-named endpoint.** It is a privacy
exposure and a disruption, which is bad enough.

### WHAT IT IS

A signed-in person of company A who knows an identifier from company B could:

- **start** company B's call streaming to the platform transcriber, and read
  the text afterwards, because
- the transcript is **filed under a tenant the caller chose**:
  `v = String(e.domain || u.domain || "").trim()` puts the BROWSER's domain
  first and the resolved call's second, and that `v` becomes `domain:j` in the
  metadata beside the audio and on every transcript and sentiment event
  published afterwards; and
- **stop** a transcription that was running, destroying somebody's record of
  their own call.

### AND ONE THING §2.7.4 UNDERSTATED

`_resolveTranscriptionTargets(state, payload)` seeds its id set **from the
payload**, before it looks at the resolved call at all:

```js
i(n?.callerUniqueId), i(n?.calledUniqueId),   // n is the BROWSER payload
i(t?.callerUniqueId), i(t?.calledUniqueId),   // t is the resolved call
```

`stopTrans` acts on every id in that set and returns early only when the set is
EMPTY. So `transcript-stop` carrying `{callerUniqueId: <any uuid>}` reached
`uuid_audio_stream <that uuid> pause` with **no store lookup and no match
required** — a raw pass-through from a browser to an ESL command line.
`restartTrans` needs a call to be found first, but then uses the same set, so
finding your OWN call unlocked acting on anybody's uuid.

### WHY socket-api LET IT THROUGH

The transcript loop is a **different loop, subject and webpack module** from
the nine-event loop, exactly as the sweep said. Measured: `ensureVerifiedUser`
is called **zero** times in it — the control is the `call-monitor` handler
directly above, which does call it. The loop adds `type` and publishes the
payload to NATS `transcript.request` byte for byte.

### HOW BUSY THE PATH IS — this is not a dormant row

`journalctl -u esl-manager`, seven days to 21 Sep, on 104.194.8.181:
`transcript.request received` **439**, against the control `CHANNEL_BRIDGE`
**20,086**. Report mode must be watched for a full working day before anything
is flipped.

### WHAT THE LEGITIMATE CALLER SENDS — measured, so the fix can be proved safe

In this repository, in the three web phone files that emit these events:

| file:line | what it emits |
|---|---|
| `src/components/dialpad/utils/transcription-request.ts:98-103` | `transcriptEventForStatus` → `transcript` / `transcript-stop` / `transcript-restart` |
| `src/components/dialpad/components/dialpad-transcript-manager.tsx:287` | auto-start on an answered call |
| `src/components/dialpad/components/dialpad-maxi-tab-transcript.tsx:425,508,539` | the manual start / resume / stop buttons |
| `src/context/socket-events-context.tsx:3891` | `transcript-prerecorded` |

Across those files: `domain` **0**, `callerUniqueId` **0**, `calledUniqueId`
**0**, `confId` **0** — against the positive control `sipCallId` **4 / 7 / 5**
in the same three files. The web phone sends `sipCallId` and descriptive
fields, and nothing else. Deleting the domain and the uuid aliases therefore
changes no legitimate caller. That is measured, not assumed, and the harness
replays all three shapes in both modes.

### WHAT WAS BUILT

**e18** (socket-api, `MCM_TRANSCRIPT_IDENTITY_V1`, chained on e16) stamps the
transcript loop AND the queue cache loop: every browser alias that could stand
in for a tenant, a requester or a reach is deleted, then the tenant, the
requester, their extension and e09's minted reach are written from the verified
token. `sipCallId` is deliberately NOT deleted — it is the legitimate caller's
only identifier.

**e19** (esl-manager, `MCM_TRANSCRIPT_TENANT_ESL_V1`, chained on e17) proves
every leg off the LIVE channel with `uuid_getvar <uuid> sip_h_X-Domain` before
any `uuid_audio_stream` or `uuid_setvar`; files the transcript under the
stamped tenant instead of `e.domain`; makes the action atomic; proves the
queue domain before `callcenter_config`; and puts our proof in front of the
conference-member decision.

**THE GUARD IS SELF-CONTAINED INSIDE WEBPACK MODULE 926, AND THAT IS THE
POINT.** `TranscriptController` is module 926, whose import line is
`const a=t(280),r=t(737),i=t(535),l=t(313),o=t(923),s=t(925),c=t(970)`.
`__mcmHangup` and `__mcmCallCtl` are `const`s in module **693** and neither is
exported, so module 926 cannot see either name. Referencing one would have been
a static ReferenceError — **the exact defect the WARNING at the top of this
document records in another lane's patch**. The harness asserts, by stripping
strings and regex literals out of the guard's own source, that it names no
identifier outside module 926's vocabulary, and asserts PARITY: on six
identical inputs `__mcmTrans.decide` and `__mcmHangup.decide` return the same
verdict and the same reason.

### TWO THINGS TRIED AND THEN UNDONE, recorded rather than hidden

1. Making `_resolveTranscriptionTargets` stop seeding from the payload is the
   cleanest reading of the defect and is **wrong here**. `cleanupTrans` is
   called from the `CHANNEL_HANGUP` handler with ids taken off the tracked
   call, and by then the call may already have left the `bridgeCalls` store, so
   the ids would come back empty and automatic cleanup would silently stop. The
   input is kept and PROVED instead of deleted.

2. Gating `cleanupTrans` itself. It has exactly ONE caller in the bundle, at
   byte 93197 in `__onChannelHangup`, and **no browser can reach it**: the NATS
   `transcript.request` dispatcher has cases for `transcript`,
   `transcript-stop` and `transcript-restart` only and warns on anything else.
   That caller carries no stamp, so under enforce the gate would have refused
   every automatic cleanup on every hangup. It is not gated.

### WHO CAN READ THE TEXT AFTERWARDS — named, NOT closed

The transcript is published on `transcript.events`,
`transcript.transcript-event` and `transcript.transcript-sentiment` carrying
`domain`, `company_uuid` and `accountcode`. **What consumes those subjects is
another service's access control and this lane did not audit it.** e19 makes
the domain on those events true; it does not decide who may read them.

### THE COMPANY / OFFICE / PERSON TRANSCRIPTION RULE — NOT improvised

The brief said to honour it *if the server can read it cheaply*. It cannot,
here: `TranscriptController` is in esl-manager, which has no settings-engine
client in its bundle and reaches the database only through the NATS services.
Adding one is a new dependency in a switch-side process on the busiest path in
the module. **Recorded as a follow-up, not improvised.** The right place is
socket-api's carrier half, which already calls `socket-verify` and could carry
the person's transcription setting in the same minted claim e09 established.

---

## 2.7.6 · `InternalServerCall` IS NOT UNREAD ANY MORE

Three lanes recorded it as "only the `.d.ts` exists". Webpack inlined the
TypeScript into the bundle under `./src/middleware/InternalServerCall.ts`. The
whole rule:

```js
const InternalServerCall = (req, res, next) => {
    const allowedHost = "localhost";
    const allowedHostPrefixes = ["10.0.20.", "10.0.10."];
    const host = req?.hostname;
    if (host == allowedHost || allowedHostPrefixes.some((p) => host.startsWith(p))) next();
    else return res.status(403).json({ error: { message:
        "Access forbidden: requests only allowed from internal server #3" } });
};
```

`req.hostname` in Express comes from the **Host header, which the caller
writes**. It is not the peer address and it is not a secret. **The rule is:
anything that can open a TCP connection to this port and send `Host: localhost`
passes.** It tests what a request claims, not where it came from.

Measured in the bundle, with controls: `req.socket.remoteAddress` **0**,
`req.ip` **0**, `authorization` **0**, `trust proxy` **0**, against the
positive control `req.hostname` **1** in the same middleware and the negative
control `zzqq_not_in_this_bundle` **0**.

**Nineteen routes name it. TWO name nothing at all**: `POST /api/update-asr`
and `POST /api/v1/callcenter-update-webhook`, which publish NATS `asr.update`
and `user.call.activity`. Those two subjects are subscribed only by socket-api
itself and socket-presence-api (measured across every dist tree under
`/var/www/prod` and `/opt/esl-manager`; control `callcenter.monitor`, found in
socket-api and esl-manager), so **neither reaches an ESL command** and neither
is in this package's channel-affecting scope.

**WHAT WAS NOT RUN.** Whether the edge can route such a request to port 3003
was NOT tested and must not be. Nobody sent a request to that host. The
barriers named in §6 — bound to 127.0.0.1:3003, dropped at the firewall,
proxied by no enabled nginx site — are network facts and are what is actually
holding today.

### THE CREDENTIAL IS PUBLISHED IN socket-api's OWN BUNDLE, AND IS WHAT IS RUNNING

Found while writing the fix, and it is the sharpest thing in this lane.
socket-api's compiled settings object contains

```js
PRIVATE_CALL_SECRET: process.env.PRIVATE_CALL_SECRET || "<a JWT literal>"
```

Compared **by md5 only** — the value was never printed, copied or written down:

| | md5 | bytes |
|---|---|---|
| default-api `.env` `PRIVATE_CALL_SECRET` | `4ba642f1fd8a9066e8650db4b23436e9` | 259 |
| socket-api bundle's compiled fallback | `4ba642f1fd8a9066e8650db4b23436e9` | 259 |

**The same string.** And socket-api is running on the fallback, not on an env
var: `PRIVATE_CALL_SECRET` is **0** in `/var/www/prod/socket-api/.env` (control
`PORT` 1) **and 0 in the running process's own `/proc/<pid>/environ`**. Its JWT
payload decodes to an `iss` of "Online JWT Builder" with `username` and `pass`
fields.

**Two consequences, both named rather than quietly fixed.**

**a · A credential that is a literal in a JavaScript file is not a credential.**
So e21 reads `process.env.PRIVATE_CALL_SECRET` ONLY — never the bundle's
fallback — and fails OPEN while the variable is unset. The peer-address test is
the half that is worth something on day one. **Rotating this secret on both
services is a hard precondition in `../README.md`, not something this package
does.**

**b · The same string is a socket login.** Two places in the bundle:

```js
if (!raw || raw === secret_1.default.PRIVATE_CALL_SECRET) return socket.user;   // inside ensureVerifiedUser
if (authToken === secret_1.default.PRIVATE_CALL_SECRET) { socket.user = { type: "transcribe" }; }
```

Presenting the published string as a socket handshake token returns **early**
from `ensureVerifiedUser` — the one function every edit in this chain relies on
— with `socket.user = {type:"transcribe"}`. This lane's guards degrade
correctly against it (that user has no `domain` and no `extension`, so e18's
stamp returns false and e19 sees `no-tenant-on-request`), but it is a bypass of
the verification itself. **OPEN — it belongs to whoever owns socket-api's
authentication, not to this edit.**

### WHAT WAS BUILT

**e20** (default-api, `MCM_SOCKET_INTERNAL_SENDER_V1`) makes `callSocketApi`
send `Authorization: Bearer <PRIVATE_CALL_SECRET>` — the same header
`middlewares/PrivateCallAuth.js` already enforces. It sends a header nothing
checks yet, so on its own it changes no behaviour. **Sender before requirer.**
`AIController.aiTransferCall` is the one legitimate caller of
`POST /api/v1/transfer-call` and it goes through this service, so it is covered.

**e21** (socket-api, `MCM_INTERNAL_CALL_AUTH_V1`, chained on e18) replaces the
rule with the socket's real peer address AND that credential, report-first
under `INTERNAL_CALL_ENFORCE`, and gives the two bare routes a check at all
under a SEPARATE switch, `INTERNAL_WEBHOOK_ENFORCE`.

**WHY A SEPARATE SWITCH, AND A ZERO THAT PROVES NOTHING.** Grepping socket-api's
pm2 log for `update-asr` and `callcenter-update-webhook` returns 0 — and **that
zero is worthless**: neither handler contains a `console.log`, so the log could
not show them if they ran every second. The only meaningful zero in that window
is `transfer-call ~ req.body` **0**, whose handler does log (controls:
`[take-call]` **18**, `zzqqnothing` **0**). Because the legitimate machine
caller of those two routes is **not established**, they get their own switch so
it can be discovered in report mode. **Do not flip it until the report lines
name a caller.**

The comparison in e21 is hand-written and that is deliberate: `crypto` is not
in this bundle at all (measured `crypto` 0, `createHash` 0), every node builtin
here arrives through `__webpack_require__("fs")`-style calls that resolve only
for modules webpack was told to include, and requiring one that is not there
would be a crash at first request. `mcmSameSecret` folds the length difference
in and then runs a fixed 256 iterations whatever the inputs are.

---

## 2.7.7 · THE SWEEP RUN ONCE MORE, BACKWARDS FROM THE COMMAND STRING

The table has grown in every lane, so this time the sweep did not start from
known events. It enumerated **every command site in esl-manager** — 42 of them,
found by matching `command:`/`.api(` against the bundle — and walked each one
BACKWARDS to its entry point. Commands present: `uuid_transfer` 7,
`uuid_getvar` 6, `uuid_setvar` 5, `uuid_kill` 2, `uuid_audio_stream` 8,
`uuid_dump` 1, `valet_park` 1, `valet_info` 4, `conference` 105, `originate` 36,
`sofia` 6, `callcenter_config` 3, `sched_hangup` 1, `bgapi` 1.

Four sites were **not** in the 19-row table. All four are resolved here.

| new row | site | what it is | verdict |
|---|---|---|---|
| **20** | `T = async(e,n) => { const t = async(t,a) => api("uuid_setvar", \`${e} ${t} ${a}\`) }` | the generic three-argument setvar helper behind `transferUuid`. Its variable NAMES are the seven literals `forward_type`, `forward_value`, `forward_name`, `sip_h_X-ForwardType`, `sip_h_X-ForwardValue`, `sip_h_X-ForwardName`, `ai_agent_status` — exactly e17's `SETVAR_ALLOW` | **already closed by e17** (row 3). No browser names a variable |
| **21** | `conference \`${e} kick all\`` in `Ke(confId, fsServer)` | the conference teardown when the owner's leg hangs up. Both call sites are in `__onChannelHangup` and the member-left handler; `confId` comes from `Ge(e)`, the conference store, driven by a FreeSWITCH channel event | **closed — no browser input reaches it.** Server-derived, recorded so it is not re-found |
| **22** | `startConferenceTranscription` / `stopConferenceTranscription` → `uuid_audio_stream … start ws://localhost:5555`, `uuid_setvar <uuid> transcript <confId>_conference_transcript.json` | a SECOND transcript path, in module 926. It takes `e.confId`, filters `conferenceMembers`, and falls back to `e.domain` exactly as `startTrans` did | **OPEN — unreachable today, and named.** Each name occurs **once** in the whole bundle: the definition, and **no caller** (control: `.startTrans(` 3, `.confMemberControl(` 1; negative `.zzqqNotAMethod(` 0). Zero in socket-api. It is dead code one line away from being live, and it carries the same `e.domain` fallback |
| **23** | `InternalServerCall`, and the two routes with no middleware | see 2.7.6 | **closed by e20 + e21** for the rule; the published credential and the `type:"transcribe"` socket login are **OPEN** and named |

**Row 19 re-measured.** `originateCallInternal(e)` builds
`originate {sip_h_X-Domain=${e.domain},…,sip_from_user=${e.extension},origination_caller_id_number=${e.number},caller_id_number=${e.from}}group/user_${e.extension}@${e.domain} ${e.number} XML internal`.
Four browser-shaped inputs, and the context is FIXED at `XML internal`. **It
has no caller**: `.originateCallInternal(` **0** in the whole bundle, against
the controls above. The campaign path calls `CampaignController.originateCall`
(row 18) instead. So nothing can steer it today because nothing can reach it.
It is left **OPEN — unreachable, not guarded**, with the design note that if a
caller is ever added, the four inputs need the same treatment rows 3-8 got.

### ROW 9, and what this lane could and could not do about it

e16 stamps `conf-member-control`. The decision lives in another lane's live
patch whose helper `__mcmConfCtl` is declared in module **263** and exported
**zero** times (`n.__mcmConfCtl` 0, against the control
`n.__mcmMonitor=__mcmMonitor` 1), while module **693** references it bare three
times. On a static reading their handler throws `ReferenceError`. **Their patch
is not touched and not repaired here.**

What this lane did instead: e19 puts OUR proof in FRONT of their call, in the
same handler, using the decision e17 already built. So a foreign-tenant member
id is refused by our layer **before their code runs**, whether or not their
code is ever repaired. The harness asserts the ordering, asserts we do not
redeclare their helper, and asserts that the two stamped fields their `decide`
reads — **`domain` and `requested_extension`, both written by e16** — are the
ones present. Those two field names are also written down in `../README.md` so
that a later repair of their patch has them.


---

## 3 · What was built

Two md5-chained dist edits, both **report-first**, neither deployed.

### 3.0 What the audit bounced, and where each answer lives

| defect | grade | answer | where |
|---|---|---|---|
| **D-A1** `b_leg_uuid` escapes the tenant proof entirely | CRITICAL | every uuid the handler can kill is decided independently; browser-supplied uuids get the full check, server-derived ones inherit from the uuid they came from. `b_leg_uuid`/`bLegUuid` also deleted at the carrier | `e15` `decideTargets`, `e14` |
| **D-A5** `remove-call-conf` is a second, wholly unguarded kill path | HIGH | stamped at the carrier; proved at the switch off the conference member list | `e14`, `e15` `decideConfRemoval` |
| **D-A4** the guard never checks that socket-api stamped the tenant | HIGH | only `tenant_proof === "socket-api"` counts, and that field is deleted on all nine events before being written back from a verified token | `e14`, `e15` `identity()` |
| **D-A3** a browser-chosen `data.extension` wins "own leg" | MEDIUM | `extension` is stamped too; own-leg identity comes only from the stamped `requested_extension` | `e14`, `e15` |
| **D-A7** `ownByTracked` skips the domain test when the tracked row has none | LOW/MED | a tracked row with no domain, or another company's, now refuses | `e15` step 2 |
| **D-A2** a browser-sent `allowed_queue_uuids` is not deleted first | LOW | deleted before the minted one is written | `e14` |
| **D-A6** a refused button is silent in enforce | MEDIUM | `mcmRefuseHangup` answers the ack, else emits `call-hangup-refused`. **Flipping `HANGUP_IDENTITY_ENFORCE` stays BLOCKED** until the website listens | `e14`, `../README.md` §4 |
| **D-A8** flipping e13 would refuse most non-owner users | HIGH (rollout) | recorded as a hard precondition with the numbers, plus the migration step request | `../README.md` §4 |

### 3.1 socket-api — `MCM_HANGUP_TENANT_V2`, chained after the monitor-scope edit

`apply-socket-hangup-identity.sh` / `edits/e14_socket_hangup_identity.py`.

* Every `call-hangup` **and every `remove-call-conf`**, rescue or not, calls
  `ensureVerifiedUser` and stamps `domain`, `requested_by`,
  `requested_extension`, `supervisor_extension`, `extension` and `tenant_proof`
  **from the verified token, overwriting whatever the browser sent**, plus
  `allowed_queue_uuids` from the minted reach.
* `tenant_proof` is **deleted on all nine events** and written back only on
  those two, and only when the token really produced a domain and an extension.
  A browser therefore cannot forge it on any path through this loop.
* A browser-sent `allowed_queue_uuids`, `b_leg_uuid` and `bLegUuid` are
  **deleted** before the stamp. The partner leg can then only be the one the
  server derives itself.
* If the minter is not deployed, the reach key is left **off** the payload
  rather than written as `[]` — `[]` means "none" and would refuse every
  cross-user hang-up. Absent is the honest encoding, and it reads downstream as
  `no-reach-on-request`.
* The loop's handler gains `_ack`, socket.io's acknowledgement callback.
  `SocketController.mcmRefuseHangup` answers through it when the client supplied
  one, and otherwise **emits `call-hangup-refused`** to the requesting socket:
  `{status, ok:false, event, error, target_uuid}`. No emitter listens for it
  yet, which is why flipping `HANGUP_IDENTITY_ENFORCE` is blocked.
* `data.rescue` is kept, and the rescue branch is untouched, so the existing
  `rescue-action` log line keeps being written.
* **The stamp is unconditional. The refusal is not.** `HANGUP_IDENTITY_ENFORCE`,
  default report, ships unset, and even in enforce it refuses only a socket
  with no verified tenant at all.

### 3.2 esl-manager — `MCM_HANGUP_TENANT_ESL_V2`, chained after the reach edit

`apply-esl-hangup-tenant.sh` / `edits/e15_esl_hangup_tenant.py`.

A self-contained `__mcmHangup` IIFE in webpack module 551, beside
`CallController`. **The decision is taken per TARGET, not per request**, and
sits **before `Ne(l, ...mcmKill)`** — the line that tells the live board and the
CDR side the call ended — so a refused leg is neither killed nor reported as
ended. `Ne` and the kill loop both run over the filtered list.

`decideTargets` is handed `[{uuid: t, source:"browser"}, {uuid: a,
source:"derived", from: t}, {uuid: i, source: <browser if it equals the raw
b_leg_uuid, else derived>, from: t}]`. A **browser** target gets the whole
decision below on its own merits. A **derived** target is allowed only if the
uuid it was derived from was allowed. Decision order, per target:

| # | Situation | report | enforce |
|---|---|---|---|
| 1 | no **server-stamped** tenant (`tenant_proof !== "socket-api"`) | allow + `no-tenant-on-request` | **refuse** |
| 2 | channel unreadable | allow + `channel-unreadable` | refuse, **unless** the tracked record carries a domain **equal to the stamped tenant** and the stamped extension (`own-leg-unreadable-channel`) |
| 3 | channel's tenant ≠ stamped tenant | allow + `tenant-mismatch` | **refuse** |
| 4 | your own leg, by the **stamped** extension | **allow, always, in every mode** | allow |
| 5 | somebody else's call | the reach rule, `MONITOR_QUEUE_ENFORCE` | the reach rule |

`remove-call-conf` takes step 1 and then three tests off **switch state**: the
target must BE a member of that conference (`conferenceMembers`, keyed by
`confId`); that member's domain must equal the stamped tenant; and the
requester's own extension must appear among the members. Removing yourself is
always allowed. An empty member list is `conference-unreadable` — report
allows, enforce refuses.

The tenant is `sip_h_X-Domain` read off the target channel, falling back to the
channel-name domain — the same `xDomain || target.domain` the live monitor
guard uses. "Your own leg" is the **extension**, because the dialplan service
sets 23 `X-Domain` headers and **no** `sip_h_X-User*` of any kind, so
`sofia/internal/<ext>@<domain>` and `cid_num` are the only per-person
identifiers on the channel. The real shapes, from the live journal:
`supervisor=9717 target=702226f0-… (3640) domain=1789455782231.mycountrymobile.com`
and `"supervisor_extension":"4251"`.

**There is no internal-publisher exemption, because there is no internal
publisher.** §2.3 measured that socket-api is the only one. If a service is
ever added that publishes `call-hangup` directly, it must carry the stamp
before `HANGUP_TENANT_ENFORCE=enforce`, and this file must be updated to say so.

### 3.3 Why a mistake cannot take the button down

1. The agent's own red button does not use this path at all (§2.5).
2. socket-api only **adds** fields. It cannot drop a request in report mode.
3. Own-leg is decided before the reach is consulted and is allowed in every
   mode, including when the channel cannot be read — provided the tracked
   record proves the tenant. **D-A7 narrowed this**: a tracked row with no
   domain now refuses. Nobody is stranded by that, because of point 1.
4. Both halves ship in report. Three separate environment variables, on two
   processes, have to be set to the exact word `enforce` before anything is
   refused, and each is undone by removing a drop-in.
5. Both halves alone are safe, and both directions are tested.

---

### 3.4 socket-api — `MCM_CALLCTL_IDENTITY_V1`, chained after e14

`apply-socket-callctl-identity.sh` / `edits/e16_socket_callctl_identity.py`.

* e14's stamp block is **widened from two events to eight**. Everything inside
  it is e14's and unchanged: `ensureVerifiedUser`, the overwrite of `domain`,
  `requested_by`, `requested_extension`, `supervisor_extension` and `extension`
  from the verified token, the minted reach, `tenant_proof`, and the
  report-default refusal. `presence` is left alone — it reaches nothing.
* `conf-member-control` and `call-transfer` keep their own later blocks
  (`MCM_CONF_MEMBER_CTL`, `MCM_TAKE_CALL`), which re-stamp the same fields from
  the same token and refuse a blank one. Running after this stamp is idempotent
  and neither one's behaviour changes.
* Five more browser-named aliases are deleted beside e14's two:
  `forward_value`, `forwardValue`, `forward_name`, `forwardName` and `name`.
  In `transferUuid` these feed the destination and the name that SEVEN
  `uuid_setvar` calls write to the channel, one of them `sip_h_X-ForwardName`,
  and `V()` percent-decodes the name first. Measured in this repository: no
  emitter sends any of the five, with `call_uuid` (6 senders) and `confId` (4)
  as the positive controls.
* **The refusal contract is extended additively.** `call-hangup-refused` is
  still emitted, unchanged, for `call-hangup` and `remove-call-conf`.
  `call-control-refused` is emitted for all eight, with the same body. An ack,
  when the client supplies one, still takes precedence over both. Documented in
  `../README.md` §4.

### 3.5 esl-manager — `MCM_CALLCTL_TENANT_ESL_V1`, chained after e15

`apply-esl-callctl-tenant.sh` / `edits/e17_esl_callctl_tenant.py`.

A `__mcmCallCtl` IIFE in the same module as `__mcmHangup`, and it **reuses
`__mcmHangup.decideTargets` and `__mcmHangup.identity` rather than writing a
second guard** — there is one tenant decision on the box and one place to audit
it. Five handlers gain a gate, each before its first command:

| handler | what is proved |
|---|---|
| `transferUuid` | the requested uuid and the tracked uuid it resolves to, independently; the destination, the name, the type and the context validated |
| `seperateCall` | the target uuid; the conference; `confId` as a variable value and `newcall` as a destination validated |
| `addCallToConf` | every uuid in the payload; the conference; `confId`, `newcall`, `sipUser` and `domain` validated |
| `I()` (creating a conference from two bridged legs) | both RESOLVED legs, after the store lookup, so a browser `sipCallId` cannot stand in for a proof |
| `mergeCall` | the bridged row's own domain against the stamped tenant, then both legs of it; `newcall` validated |
| `parkCall` | the resolved leg, and **the lot is taken from the stamped tenant**, never from the payload's domain |

Three rules this needed that the hang-up guard did not:

1. **A conference is yours only by switch state.** `confOk` reads the live
   member list and refuses if ANY member's domain is not the caller's stamped
   tenant. **Are conference names guessable or shared?** No, and this was
   measured: esl-manager names a conference it creates itself
   `${callerUniqueId}_${childUniqueId}`, so a name is as unguessable as two
   FreeSWITCH uuids and is never shared between tenants. That is a cost to an
   attacker and it is **not** authorization — a name can be read off a CDR or a
   recording exactly like a uuid. So when the member list is empty the name is
   not trusted either: its uuid parts are extracted and proved as ordinary
   targets against the live channel. A name with no members and no uuid in it is
   `conference-unreadable` — report allows, enforce refuses.
2. **`uuid_setvar` may only name a variable from a fixed allowlist of nine.**
   No browser names a variable anywhere in this bundle today — every
   `uuid_setvar` argument is a template with a literal name — and
   `exercise/verify-callctl-tenant.cjs` asserts that statically, with a control.
   The runtime allowlist makes it permanent.
3. **No browser string reaches an ESL command line unvalidated.**
   `ESLController.api` sends `[cmd, arg].join(" ")` and `.event` sends
   `bgapi(command, arg)`; both are ONE LINE on the ESL wire, and the dial
   strings are `{a=b,c=d}endpoint`. `SAFE_RE` admits letters, digits and
   `. _ @ : + * # | / -` and nothing else — no space, no brace, no comma, no
   equals sign, no newline. It admits every legitimate value measured: an
   extension, an E.164 number, a `<uuid>_<uuid>` conference id, a
   `<digits>.mycountrymobile.com` domain and the eight fixed transfer contexts.

**An action is atomic.** A hang-up may kill a subset of its targets; a
transfer, a merge, a separation, a park and a conference add may not. If any
one target is refused, nothing is issued.

**No hidden module dependency.** `__mcmCallCtl` reaches `o` (the ESL module)
and `c` (the monitor module) only through lazy accessors evaluated at call time
inside its own closure — never from a handler's scope, where `c`, `i` and `e`
are each shadowed by a local in at least one of the five handlers — and wraps
its one module-scope reference, `Le`, in try/catch. It names `__mcmConfCtl`
**zero** times, against the control that the bundle does still contain it.

## 4 · What proves it

`exercise/verify-hangup-tenant.cjs`, 172 checks, inside
`exercise/run-lifecycle.sh` (243 checks), inside `npm run test:core`.

**It asserts on the KILL LIST, not on a verdict.** That is the whole lesson of
D-A1. The harness lifts the **real patched** `hangupUuid` prologue out of the
**real patched** bundle — the lines that derive `t`, `a` and `i` from the
payload and then call the guard — and checks the list of uuids the switch would
really be handed. `ye`, `ge`, `Te`, the tracked map and the ESL are stubbed;
none of them is the guard. The payload it is handed is built by running the
**real patched** socket-api bytes through JSON.

All three of the auditor's attacks are permanent cases, each with its control,
plus a **generative sweep**: every key of a real payload is given company B's
live call uuid in turn, and no arrangement may put that uuid in the kill list
under enforce — with an own-tenant uuid in each of the four target aliases as
the control that proves the sweep is not passing on a guard that refuses
everything.

Five mutants are each detected: tenant comparison removed, reach refusal
removed, stamp requirement removed, own-leg removed, and **V1's exact defect** —
treating `b_leg_uuid` as server-derived — which puts company B's call straight
back in the kill list.

### 4.1 The call-control harness

`exercise/verify-callctl-tenant.cjs`, 135 checks, inside `run-lifecycle.sh`
(286 checks), inside `npm run test:core`.

**It asserts on the COMMANDS ACTUALLY ISSUED.** Each of the four runnable
handlers is lifted whole out of the REAL patched bundle — bounded by the next
handler, not by brace counting, and each boundary asserted unique — and run
against a **recording** ESL stub. What is checked is the list of
`{command, arg}` objects FreeSWITCH would really have been handed. Both guards
and the monitor helpers are built in ONE sandbox holding the module's own `o`,
`c` and `Le`, so a guard reaching for a name its module does not have would
throw here — which is exactly the defect in the WARNING at the top of this file.

Per row of the table, and per mode:

* company A acting on company B — **no command issued** in enforce, a
  `would-refuse` line in report, and the command DOES go out in report, which is
  what proves enforce is the thing refusing;
* the caller's own call — issued in every mode;
* an in-reach supervisor — issued; an out-of-reach supervisor — refused;
* every legitimate emitter — `dialpad-work-list.tsx:249`,
  `stage-column.tsx:1145`, `dialpad-merge-list.tsx:158`,
  `dialpad-add-user-list.tsx:225` and `socket-events-context.tsx:3830` — passes
  in BOTH modes;
* a **generative sweep**: a foreign uuid, a foreign conference name and a
  foreign domain are fed into EVERY key of EVERY payload of all four events, one
  at a time, and none may reach a command. The detector distinguishes a command
  **acting on** a foreign id (the first token of its argument) from one merely
  naming it as a destination, because calling those the same thing would make
  the test lie in both directions. The unpoisoned control of each shape must
  still issue, or the sweep would pass on a guard that refuses everything;
* **either half alone**, tested with the VICTIM's domain AND uuid supplied —
  the case the first hang-up fix forgot. Old socket-api + new esl-manager:
  report allows everything and writes it down, enforce issues nothing and says
  `no-tenant-on-request`, and a browser-invented `tenant_proof` is not the
  stamp. New socket-api + old esl-manager: every field the new carrier adds is
  one the old bundle never reads, and `call-hangup-refused` is still emitted;
* **six mutants**, each a guard removed in turn — the target proof, the
  argument allowlist, the conference tenant test, the park decision, the park
  lot, the merge row's tenant test and the stamp requirement — every one of
  which must let its attack through, so every green check above can go red.

Not proved, and stated so: **nothing here is a live call.** No SIP trace, no
`fs_cli` output, no CDR row. That is §5.

---

## 5 · What is left

1. **Not deployed, not live-verified.** The live pairs are in `../README.md`
   §5, including the two-company, two-handset hang-up procedure. They need the
   owner's approval and two disposable companies.
2. **D-A6: the refusal has a server half and no client half yet.** The server
   now answers the ack, or emits `call-hangup-refused`
   `{status, ok:false, event, error, target_uuid}`. Nothing listens for it. The
   six call sites that must pass an ack and render the message are
   `src/pages/monitoring/all-calls/index.tsx:322`,
   `src/pages/monitoring/all-users/index.tsx:249`,
   `src/pages/monitoring/department/index.tsx:158`,
   `src/pages/monitoring/call-queue/index.tsx:258`,
   `src/pages/dashboard/live-dashboard/index.tsx:412` and
   `src/pages/auto-dialer/campaign/campagin-summary/index.tsx:1295`, plus
   `src/components/dialpad/components/dialpad-conference-members-list.tsx:118`
   for the conference path. Until they do,
   **`HANGUP_IDENTITY_ENFORCE=enforce` is BLOCKED.** It is a UI follow-up this
   lane did not do.
3. **The three events §2.6 named are now closed** — `call-transfer`,
   `call-seperate` and `add-call-conf` — and so are `merge-call` and
   `park-call`, which §2.6 had called "partly". Eight of the nine events in
   that loop now pass every target identifier through the one decision. See
   §2.7 for the table and §3.4/§3.5 for what was built.
3a. **Row 12, the transcript loop, is OPEN and is not this lane's**
   (§2.7.4). `transcript`, `transcript-stop` and `transcript-restart` reach
   `uuid_audio_stream` and `uuid_setvar` on a call resolved from a
   platform-wide store by a browser-supplied identifier, and the browser's
   `domain` wins over the row's. On this reading a signed-in person of company
   A can start or stop the recording and transcription of a call in company B.
   Different carrier loop, different NATS subject, different esl module.
3b. **Row 16, the queue cache loop, is OPEN and smaller**: `callcenter_config
   queue load|reload|unload <value>@<domain>` takes a browser value and a
   browser domain. It acts on a queue's configuration, not on a channel.
3c. **`POST /api/v1/transfer-call` is fail-closed under enforce, and that
   stops the AI receptionist's hand-off** (§2.7.3). Measured at **zero** uses
   in the current socket-api log, with `[take-call]` 18 as the control. It is
   step 24's hard precondition in `../README.md`, not a surprise for afterwards.
4. **The conference-control lane's `__mcmConfCtl` scope bug** (§2.6 WARNING) is
   reported, not fixed.
5. **Multi-FreeSWITCH.** `ESLController.api` resolves `""` for a call on a
   different `fsServer`, which reads as `channel-unreadable`. All measured
   traffic is `127.0.0.1`, so this is not a problem today; step 16 of the ORDER
   exists to catch it if it becomes one.
6. **Direct extension-to-extension calls have no `cc_queue_id`**, so once reach
   enforcement is on, a supervisor cannot end one unless their reach is `null`.
   That is the same behaviour the monitor guard already has, and it is a policy
   question for the owner, not a bug.
7. **`InternalServerCall`'s rule is still unread.** §6 below. Unchanged.

### The question the auditor asked, answered plainly

**After this change, does any path remain by which a browser-supplied
identifier reaches a channel- or conference-affecting command unproven?**

**Yes — one that matters, and two smaller ones, and all three are named.**

For the **nine-event call-control loop**, the answer is **no**. Every
identifier that can reach `uuid_kill`, `uuid_transfer`, `uuid_setvar`,
`valet_park` or `conference … dial` from that loop is now decided per target
against the live channel or the live conference member list under enforce; a
conference is proved off switch state and never off its name; no browser string
reaches an ESL command line outside a narrow allowlist; and no browser can name
a channel variable. `call-monitor` was already closed by e09 + e10.

**The one that matters: the transcript loop (row 12).** A signed-in person of
company A who knows an identifier from company B can, on a static reading,
start `uuid_audio_stream` on that call or stop it. This lane did not close it,
and nobody should read this file as saying it is closed.

**The two smaller ones:** the queue cache loop (row 16) reloads another
tenant's queue configuration but touches no channel; and `originateCallInternal`
(row 19) was named but its own authorization was not re-derived here.

**And one thing that is closed by refusing, not by fixing:**
`POST /api/v1/transfer-call` carries no stamp, so under enforce e17 refuses it.
That closes the redirection hole and stops the AI receptionist's hand-off at
the same time. It is a precondition, not a defect (§2.7.3).

---

## 6 · `POST /api/v1/monitor-call` — who can reach it

Measured on 181, read-only. Unchanged by this lane and repeated here so it is
not lost.

```js
/* MCM_MONITOR_RELAY: server-side listen / whisper / barge / takeover (internal hosts only). */
router.post("/api/v1/monitor-call", InternalServerCall_1.default, async (req, res) => {
    const data = Object.assign({}, (req.body && req.body.data) || req.body || {}, { type: "call-monitor" });
    const resp = await NatsController_1.NatsController.publishEvent("callcenter.monitor", data, 10000);
    …
});
```

It publishes a **body-built** payload with no domain forced, no extension
forced and no reach attached — so under enforce it is refused as
`no-reach-on-request`, which is fail-closed and correct, and which will also
stop that route working.

| Question | Answer | Evidence, on 181 |
|---|---|---|
| What port does socket-api listen on? | **3003, on 127.0.0.1 only** | `.env` `PORT=3003`; `ss -lntp` shows the node processes on `127.0.0.1:30xx` and **no** `0.0.0.0:300x` row |
| Is 3003 firewalled anyway? | Yes | `iptables -S MCM-APP-PORTS` ends with a DROP for `3000…3022` after `RETURN`s for `127.0.0.0/8`, `104.194.8.181/32`, `172.16.0.0/12` and `-i lo` |
| Does nginx proxy it? | **Not found** | the only enabled site matching `socket` is `meet2.mycountrymobile.com.conf`, the meeting host |
| Does anything else on the box call it? | No | `grep -rl "monitor-call" /var/www/prod` returns only socket-api's own bundle; positive control `callcenter.monitor` finds the same one file |
| What does `InternalServerCall` check? | **UNKNOWN — the honesty label** | only `dist/middleware/InternalServerCall.d.ts` exists; **the compiled `.js` was not found**, so its rule was not read |

**Conclusion, with its limit.** Four independent barriers, so it is **not
reachable from the internet** on this evidence. That rests on a search of
`/var/www/prod` and `/etc/nginx/sites-enabled`, not on a proof that nothing
outside those trees reaches it, and the middleware's own rule was not read.
Recorded as **an accepted risk with a named gap**, not as closed.
