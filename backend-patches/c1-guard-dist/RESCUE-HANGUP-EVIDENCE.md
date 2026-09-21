# Who may end whose call — the evidence, what was built, and what is left

Everything below was read from the **live bytes on 104.194.8.181**
(`ssh mcm-api-new`, `hostname` = `reliablesite`, `hostname -I` =
`104.194.8.181`), read-only: `cat`, `grep`, `md5sum`, `stat`, `journalctl`,
`ss`, `iptables -S` and `SELECT` only. **No socket event was emitted, no call
was touched, no channel was killed, nothing was written on that host.**

Status: **TESTED**. Not deployed, not live-verified, and nobody here writes
CONFIRMED.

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

## 3 · What was built

Two md5-chained dist edits, both **report-first**, neither deployed.

### 3.1 socket-api — `MCM_HANGUP_TENANT_V1`, chained after the monitor-scope edit

`apply-socket-hangup-identity.sh` / `edits/e14_socket_hangup_identity.py`.

* Every `call-hangup`, rescue or not, calls `ensureVerifiedUser` and stamps
  `domain`, `requested_by`, `requested_extension`, `supervisor_extension` and
  `tenant_proof` **from the verified token, overwriting whatever the browser
  sent**, plus `allowed_queue_uuids` from the minted reach.
* If the minter is not deployed, the reach key is left **off** the payload
  rather than written as `[]` — `[]` means "none" and would refuse every
  cross-user hang-up. Absent is the honest encoding, and it reads downstream as
  `no-reach-on-request`.
* The loop's handler gains `_ack`, socket.io's acknowledgement callback, so a
  refusal can say why instead of the button appearing to do nothing.
* `data.rescue` is kept, and the rescue branch is untouched, so the existing
  `rescue-action` log line keeps being written.
* **The stamp is unconditional. The refusal is not.** `HANGUP_IDENTITY_ENFORCE`,
  default report, ships unset, and even in enforce it refuses only a socket
  with no verified tenant at all.

### 3.2 esl-manager — `MCM_HANGUP_TENANT_ESL_V1`, chained after the reach edit

`apply-esl-hangup-tenant.sh` / `edits/e15_esl_hangup_tenant.py`.

A self-contained `__mcmHangup` IIFE in webpack module 551, beside
`CallController`, and one call inserted **before `Ne(l, ...s)`** — the line
that tells the live board and the CDR side the call ended — so a refusal never
leaves a call marked ended that is still up. Decision order:

| # | Situation | report | enforce |
|---|---|---|---|
| 1 | no tenant stamped | allow + `no-tenant-on-request` | **refuse** |
| 2 | channel unreadable | allow + `channel-unreadable` | refuse, **unless** esl-manager's own tracked record says it is your own leg (`own-leg-unreadable-channel`) |
| 3 | channel's tenant ≠ stamped tenant | allow + `tenant-mismatch` | **refuse** |
| 4 | your own leg | **allow, always, in every mode** | allow |
| 5 | somebody else's call | the reach rule, `MONITOR_QUEUE_ENFORCE` | the reach rule |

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
   mode, including when the channel cannot be read.
4. Both halves ship in report. Three separate environment variables, on two
   processes, have to be set to the exact word `enforce` before anything is
   refused, and each is undone by removing a drop-in.
5. Both halves alone are safe, and both directions are tested.

---

## 4 · What proves it

`exercise/verify-hangup-tenant.cjs`, 136 checks, inside
`exercise/run-lifecycle.sh` (243 checks), inside `npm run test:core`.

It lifts the **real patched** `__mcmHangup` out of the **real patched** bundle
and runs it in a vm with a stubbed ESL, and builds the payload it is handed by
running the **real patched** socket-api bytes through JSON. Every refusal has an
ALLOWED control of the same shape. Three mutants — tenant comparison removed,
reach refusal removed, own-leg removed — are each detected, so a green run
means something.

Not proved, and stated so: **nothing here is a live call.** No SIP trace, no
`fs_cli` output, no CDR row. That is §5.

---

## 5 · What is left

1. **Not deployed, not live-verified.** The live pairs are in `../README.md`
   §5, including the two-company, two-handset hang-up procedure. They need the
   owner's approval and two disposable companies.
2. **The `_ack` path has no browser on the other end yet.** All six emitters
   send no acknowledgement callback, so in enforce mode today the button would
   simply do nothing rather than explain. Wiring the six call sites to pass a
   callback and show the message is frontend work this lane did not do.
3. **Multi-FreeSWITCH.** `ESLController.api` resolves `""` for a call on a
   different `fsServer`, which reads as `channel-unreadable`. All measured
   traffic is `127.0.0.1`, so this is not a problem today; step 16 of the ORDER
   exists to catch it if it becomes one.
4. **Direct extension-to-extension calls have no `cc_queue_id`**, so once reach
   enforcement is on, a supervisor cannot end one unless their reach is `null`.
   That is the same behaviour the monitor guard already has, and it is a policy
   question for the owner, not a bug.
5. **`InternalServerCall`'s rule is still unread.** §6 below. Unchanged.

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
