# The supervisor rescue HANG-UP path, and the internal monitor-call route

Two questions the esl-monitor-reconcile lane handed me. Both answered from the
**live bytes on 104.194.8.181** (`ssh mcm-api-new`, `hostname` = `reliablesite`,
`hostname -I` = `104.194.8.181`), read-only: `cat`, `grep`, `md5sum`, `ss`,
`iptables -S` and `SELECT` only. **No socket event was emitted, no call was
touched, nothing was written on that host.** Local replicas are
`live-bytes/socket-api/dist/src/index.js` (md5 `89a61bd6334946c2bb7cf56c67535df0`)
and `live-bytes/esl-manager/lib/index.js` (md5 `b32471afe45c1d8a20d3d6c269627cc8`),
both md5-identical to the live files.

**I BUILT NO FIX FOR EITHER.** §4 says why, and what the fix would have to be.

---

## 1 · The chain, as it really is

```
browser  --socket.io "call-hangup" {data:{uuid, rescue:true, …}}-->  socket-api
socket-api  --NATS callfsevents {type:"call-hangup", …}-->  esl-manager
esl-manager  NatsController: case "call-hangup" -> CallController.hangupUuid(n)
hangupUuid  --ESL "uuid_kill <uuid> NORMAL_CLEARING"-->  FreeSWITCH
```

`call-hangup` is one of eight events in a shared loop
(`socket-api/dist/src/index.js`, the `for (let event of [...])` block):
`add-call-conf`, `remove-call-conf`, `call-seperate`, `merge-call`, `presence`,
**`call-hangup`**, `park-call`, `call-transfer`.

## 2 · What socket-api forces onto the payload — and when it does not

There IS a rescue block, and it does force the tenant:

```js
if (event === "call-hangup" && data.rescue) {
    const u = (socket && socket.user) || {};
    data.domain = String(u.domain || "").trim();
    data.requested_by = u.uuid || u.user_uuid || u.userUuid || "";
    data.supervisor_extension = String(u.extension || "").trim();
    console.log(JSON.stringify({ kind: "rescue-action", … }));
}
```

**Three things are true about it, and the third is the finding:**

1. It forces `domain` from the verified token, exactly as `call-monitor` does.
2. It writes one typed line per rescue, with the target uuid and the requester.
3. **It only runs when `data.rescue` is truthy.** A `call-hangup` WITHOUT
   `rescue` is forwarded with whatever the browser sent, `domain` included, and
   `rescue` is a field the browser controls. The tenant "proof" is therefore
   opt-in by the attacker.

And, unlike `call-monitor`, the shared loop does **not** call
`await SocketController.ensureVerifiedUser(socket)` before reading
`socket.user`. Compare (`call-monitor`, same file):

```js
socket.on("call-monitor", async (_event, callback) => {
    await SocketController.ensureVerifiedUser(socket);
    const user = (socket && socket.user) || {};
    const trustedDomain = String(user.domain || "").trim();
    if (!trustedDomain || !trustedExtension) { callback({status:401,…}); return; }
    …
    delete data.endpoint_override;
```

`call-monitor` re-verifies, refuses 401 on a blank tenant, and strips a field
the browser must not choose. The hang-up path does none of those three.

Counted in the live bundle, with controls:
`call-hangup` **2**, `rescue` **2**, positive control `call-monitor` **3**,
negative control `zzqqnothing` **0**.

## 3 · What esl-manager proves before `uuid_kill` — nothing

`CallController.hangupUuid` in full, in substance (minified; symbol names are
the bundle's):

```js
static async hangupUuid(e){
  const n = e.fsServer||e.server||o.fsServer,
        t = e.uuid||e.call_uuid||e.callUuid||e.uniqueId;
  if(!t) return void console.warn("CallController.hangupUuid missing uuid in payload:", e);
  const a = ye(t)||t, r = O.get(a), i = e.b_leg_uuid||e.bLegUuid||ge(a,r),
        l = … { …, domain: e.domain||"", … },          // <- domain is DATA only
        s = Array.from(new Set([t,a,i].filter(Boolean)));
  Ne(l, ...s);
  console.log("CallController.hangupUuid request:", JSON.stringify({requestedUuid:t, …}));
  for(const e of s){
    const t = {command:"uuid_kill", arg:`${e} NORMAL_CLEARING`, fsServer:n};
    o.ESLController.event(t, …);
  }
}
```

`e.domain` is copied into the event payload it publishes and **is never
compared to anything**. There is no `show channels`, no
`uuid_getvar … sip_h_X-Domain`, no membership read, no role read. Counted in
the live bundle: `hangupUuid` **5**, `uuid_kill` **2**, positive control
`sip_h_X-Domain` **16** (the monitor path's tenant proof, in the same file),
positive control `cc_queue_id` **3**, negative control
`zzqq_not_in_this_bundle` **0**. So the absence at `hangupUuid` is real and not
a bad search: the very proof it lacks exists sixteen times elsewhere in the
same file.

Contrast `MonitorController.monitorCall`, which is what a guarded path looks
like here:

```js
const channels = parseShowChannels(await sw.api("show channels as json","",targetFs));
const target = findAgentChannel(channels,{uuid:requestedUuid, domain:domain});
if(!target) return {ok:false,error:"target call not found in your company"};
const xDomain = normalizeDomain(varValue(await sw.api("uuid_getvar", target.uuid+" sip_h_X-Domain", targetFs)));
const provenDomain = xDomain || target.domain;
if(!provenDomain || provenDomain !== domain){ … return {ok:false,error:"target call not found in your company"}; }
if(targetExtension && targetExtension === supervisor) return {ok:false,error:"you cannot monitor your own call"};
```

### The two answers, plainly

* **Can a signed-in person of company A end a call in company B by uuid?**
  **On the evidence of these bytes, yes** — nothing in the chain compares the
  target channel's tenant to the caller's. Two caveats, stated because they are
  the difference between a proof and a strong reading: the uuid is a random
  v4-shaped FreeSWITCH uuid, so this needs one to be *known* or *guessed*, and
  **I did not emit an event to demonstrate it** (that would have ended a real
  customer's call). This is a static finding from the live bytes, not a live
  reproduction. It is not marked CONFIRMED and must not be.
* **Can an ordinary agent end a colleague's call in their own company?**
  **Yes, and this one needs no cross-tenant step at all.** `hangupUuid` reads no
  role, no extension and no queue. Any socket client that can emit `call-hangup`
  with a uuid reaches `uuid_kill`. `rescue` is not a permission — it is a field
  the browser sets, and setting it only causes socket-api to stamp the caller's
  own domain onto the payload, which esl-manager then ignores.

## 4 · Why I did not build it, and what the fix has to be

The coordinator's condition was "IF it is a small, well-anchored change in the
same two minified bundles". It is not, and forcing it would have been worse
than leaving it:

1. **The socket-api half changes behaviour for every ordinary hangup, not just
   rescues.** Today a normal `call-hangup` carries no `domain`,
   `requested_by` or `supervisor_extension`. Making esl-manager require a proven
   tenant means socket-api must stamp those on EVERY `call-hangup`, including
   the eight-event shared loop used by `park-call`, `call-transfer` and the
   conference events. Get that wrong and every agent loses the ability to hang
   up their own call — a total outage of the hangup button, which is exactly the
   failure shape the S-3 correction found for monitoring (a pair deployed in
   halves that refused every request).
2. **"Your own leg" is not a field either bundle currently has.** The monitor
   guard can say "you cannot monitor your own call" because it resolves the
   target channel and compares extensions. `hangupUuid` resolves nothing, and
   the legs it kills are `[requested, trackedALeg, companion]` — three uuids,
   of which the companion comes from esl-manager's own in-memory map. A correct
   rule has to decide per-leg, not per-request.
3. **`hangupUuid` is not on the same call path as the reach guard.** e10's guard
   sits inside `monitorCall`, after its tenant proof. There is no equivalent
   point in `hangupUuid`; the whole resolution step would have to be built.

### The design note, precise enough to build from

**socket-api** (`src/index.js`, the shared event loop):

* Move the tenant stamp OUT of the `data.rescue` branch so it runs for every
  `call-hangup`: `data.domain`, `data.requested_by`, `data.supervisor_extension`
  from `socket.user` after `await SocketController.ensureVerifiedUser(socket)`,
  the same three lines `call-monitor` uses.
* Refuse (callback 401, `return`) when `domain` or `extension` is blank, as
  `call-monitor` does — that is the branch that makes the proof non-optional.
* Attach reach the same way e09 does: `data.allowed_queue_uuids =
  (await SocketController.mcmMonitorScopeNow(socket)).queue_uuids`. That helper
  already exists once e09 is applied, so no new minting is needed.
* Keep `data.rescue` as a *label for the log line only*, never as a gate.

**esl-manager** (`lib/index.js`, `CallController.hangupUuid`), chained AFTER
e10 (`MCM_C2_ESL_MONITOR_REACH_V1`, post-md5 `9c308f79…`):

* Resolve the target off the live channel list, reusing the monitor half's own
  exported helpers — `__mcmMonitor.parseShowChannels(await o.ESLController.api(
  "show channels as json","",n))` and `__mcmMonitor.findAgentChannel(channels,
  {uuid: t, domain: __mcmMonitor.normalizeDomain(e.domain)})`. Both are on the
  IIFE's export object already (`parseShowChannels`, `findAgentChannel`,
  `normalizeDomain`, `normalizeExtension` are all returned).
* **Tenant proof is ALWAYS enforced and is not a policy choice**: no resolved
  channel in the caller's domain, or `uuid_getvar <uuid> sip_h_X-Domain` not
  matching, means return without killing anything. This half has no switch.
* **Reach** is the policy half and sits behind `MONITOR_QUEUE_ENFORCE`, the same
  switch and the same `allowed_queue_uuids` contract e10 uses (absent = refuse,
  `null` = every queue, `[]` = none, list = those). Own leg — the resolved
  channel's extension equals `data.supervisor_extension` — is **always allowed**
  and never consults the reach.
* Apply the decision **per target uuid**, filtering `[t, a, i]` rather than
  refusing the whole request, so ending your own leg of a call you share with
  someone out of reach still works.
* One typed `console.warn` line per refusal:
  `{kind:"hangup-reach", decision:"refused"|"would-refuse", reason, requested_by,
  target_uuid, domain, at}` — the shape e10 already writes.

**The harness this needs**: a pair harness lifting the real `hangupUuid` out of
the patched bundle (the same `liftSource` + `new Function` rig as
`tests/recordings-scope-test.cjs`), with an ESL stub recording every
`uuid_kill`, and the pairs — cross-tenant refused / same-tenant allowed; agent
killing a colleague's leg refused / killing their own leg allowed; supervisor of
SALES killing a SUPPORT call refused / a SALES call allowed — plus a mutant that
removes the guard and must fail. Plus its row in
`exercise/run-lifecycle.sh` and the stacking check after e10.

**Recorded state: OPEN.** Not started, not claimed, not safe.

---

## 5 · `POST /api/v1/monitor-call` — who can reach it

Measured on 181, read-only.

```js
/* MCM_MONITOR_RELAY: server-side listen / whisper / barge / takeover (internal hosts only). */
router.post("/api/v1/monitor-call", InternalServerCall_1.default, async (req, res) => {
    const data = Object.assign({}, (req.body && req.body.data) || req.body || {}, { type: "call-monitor" });
    const resp = await NatsController_1.NatsController.publishEvent("callcenter.monitor", data, 10000);
    …
});
```

It publishes a **body-built** payload to `callcenter.monitor` with no domain
forced, no extension forced and no reach attached — so under e10's enforce mode
it is refused as `no-reach-on-request`, which is fail-closed and correct, and
which will also stop that route working. e10's header already says this.

**Reachability, measured:**

| Question | Answer | Evidence, on 181 |
|---|---|---|
| What port does socket-api listen on? | **3003, on 127.0.0.1 only** | `.env` `PORT=3003`; `ss -lntp` shows the node processes bound to `127.0.0.1:30xx` and **no** `0.0.0.0:300x` row. The only `0.0.0.0` web ports are nginx's 80 and 443. |
| Is 3003 firewalled anyway? | Yes, belt and braces | `iptables -S MCM-APP-PORTS` ends with `-A MCM-APP-PORTS -p tcp -m multiport --dports 3000,3001,3002,3003,…,3022 -m conntrack --ctstate NEW -j DROP`, after `RETURN`s for `127.0.0.0/8`, `104.194.8.181/32`, `172.16.0.0/12` and `-i lo`. |
| Does nginx proxy `/api/v1/monitor-call`? | **Not found** | `grep -rln "socket" /etc/nginx/sites-enabled/` returns exactly one file, `meet2.mycountrymobile.com.conf`, and that is the meeting host. No enabled site maps this path. |
| Does anything else on the box call it? | No | `grep -rl "monitor-call" /var/www/prod` returns **only socket-api's own bundle** and its `.bak-*` copies. Positive control: the same search for `callcenter.monitor` finds the same one file. |
| What does `InternalServerCall` actually check? | **UNKNOWN — and this is the honesty label** | `find /var/www/prod/socket-api -name "InternalServerCall*"` returns only `dist/middleware/InternalServerCall.d.ts`. **The compiled `.js` was not found by that search**, so I could not read the rule. Its behaviour is therefore NOT established here. |

**Conclusion, with its limit.** The route is bound to loopback, dropped at the
firewall for new connections from anywhere but the host itself and the docker
ranges, not proxied by any enabled nginx site, and called by nothing else under
`/var/www/prod`. On that evidence it is **not reachable from the internet**.
That is four independent barriers and it is a reasonable reading — but it rests
on a search of `/var/www/prod` and `/etc/nginx/sites-enabled`, not on a proof
that nothing outside those trees reaches it, and **the middleware's own rule was
not read**. Anything on the host itself, or in a container on `172.16.0.0/12`,
is inside all four barriers. Recorded as **an accepted risk with a named gap**,
not as closed.
