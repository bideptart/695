# Final independent security audit — customer-account programme, 21 September 2026

Auditor: independent (builds nothing, changes no product code).
Branch: `audit/final-security-20260921`, cut from `origin/security/hangup-tenant-proof-20260921` @f11cd0be.

## Freshness

Cutoff: **2026-09-21T17:47Z**. Nothing in this document was rechecked after that
time. Rows marked NOT RUN were not reached; they are not "passing".

## Hosts

| Short | Meaning |
|---|---|
| 215 | `134.119.214.215`, this machine, the source checkout |
| 181 | `104.194.8.181` via `ssh mcm-api-new`, live API + switch + DBs. **Read-only.** |

Another session patched 181 today (dialplan_service.py, socket-api, esl-manager
at ~14:02–14:03 UTC; default-api restarted 11:16:53). Every hash below was taken
fresh in this session; pids are never used as evidence.

## Scope

- A. `security/hangup-tenant-proof-20260921` @f11cd0be (contains
  `security/reaudit-fixes-20260921` @f9cb6304 and
  `security/esl-monitor-reconcile-20260921` @74be35c9).
- B. `security/voicemail-access-20260921` @6c6567c4.

## Verdict table

| # | Claim | Verdict | Evidence | Host |
|---|---|---|---|---|
| 1 | Cross-company hang-up finding (unpatched bytes) | **CONFIRMED** | re-derived from the bytes running on 181 at 17:48Z (md5 93518945…, 1d1c58dc…), with four controls | 181 |
| 2 | e14/e15 fix withstands attack | **OPEN** | three attacks land against the real patched bytes; see D-A1/D-A3/D-A4 | 215 |
| 3 | Monitoring reach (e09/e10) | pending | | |
| 4 | N-1 scope provenance (e11/e12) | pending | | |
| 5 | AI recap guard (N-4) | pending | | |
| 6 | Call-report routes (e13) | pending | | |
| 7 | `db_name` on `req.auth` | pending | | |
| 8 | Voicemail access (B) | pending | | |
| 9 | Two unauthenticated write routes | pending | | |
| 10 | Patcher lifecycles | pending | | |
| 11 | Heavy gates (`test:core`, `tsc -b --force`) | pending | | |

## Findings

### 1 · Cross-company hang-up — the finding itself: CONFIRMED

Re-derived from the bytes that were running on 181 at 2026-09-21T17:48:21Z, not
from the builder's write-up. Fresh `md5sum` on 181 against the package's copies:

| File on 181 | live md5 (17:48Z) | package copy |
|---|---|---|
| `/var/www/prod/socket-api/dist/src/index.js` | `93518945669af4363c6c261adae54400` | matches `live-bytes/20260921-1403/` |
| `/opt/esl-manager/lib/index.js` | `1d1c58dc0c1da978fae1f559970d5753` | matches `live-bytes/20260921-1403/` |
| 18 × `default-api/dist/...` | all 18 | match `live-bytes/MD5SUMS` exactly |

The older `live-bytes/socket-api` (`89a61bd6…`) and `live-bytes/esl-manager`
(`b32471af…`) are **stale** — superseded on 181 at 14:03 today. The package
carries both and its hang-up lifecycle correctly targets the 1403 set.

Every sub-claim, checked myself:

| Sub-claim | Result | Where |
|---|---|---|
| tenant stamped only when the browser sets `data.rescue` | **true** | socket-api decoded line 756: `if (event === "call-hangup" && data.rescue) {` |
| `ensureVerifiedUser` never called on this path | **true** | 4 hits in the file; none in the 9-event loop. **Control:** `call-monitor` at line 779 does call it |
| no 401 on a blank tenant | **true** | **Control:** `call-monitor` (785-788) returns `{status:401}`; `conf-member-control` (748) and `call-transfer` (767) both `return` on a blank domain/extension. `call-hangup` does neither |
| `hangupUuid` has zero `uuid_getvar`/`show channels` before `uuid_kill` | **true** | esl 2282-2356. **Controls in the same file:** `uuid_getvar` 6×, `show channels as json` 3×, `sip_h_X-Domain` 16× (raw byte count; 15 prettified lines), `zzqq_not_in_this_bundle` 0× |
| socket-api is the only publisher of `call-hangup` | **true** | `hangupUuid` has one caller, the `case "call-hangup"` arm at esl 7894 |
| five of six hang-up buttons send no `rescue` | **true** | `grep -c rescue` over the five files listed in e14 = 0; **control:** the sixth, `campagin-summary/index.tsx`, = 1 |
| the agent's own red button is a SIP BYE | **true** | `src/context/dialpad-context.tsx` uses JsSIP `session.terminate()`; never reaches `call-hangup` |

I could not disprove the finding. **It is worse than reported in one respect:**
without `rescue`, `data.domain` is not merely *blank* — it is whatever the
browser sent, because socket-api passes the browser's `data` object through to
NATS untouched apart from `data.type`. See D-A4.

**Additional gate the builder missed — D-A5 below.** `remove-call-conf` is in the
*same nine-event loop*, gets **no** identity stamp at all (not even a rescue
branch), and lands on `CallController.removeCallToConf` (esl pretty line 2060)
which issues `uuid_kill` on a browser-supplied `e.uniqueId` with no tenant check
whatsoever. That is a second, entirely unguarded cross-company hang-up path that
neither e14 nor e15 touches.

### 2 · The fix under attack: OPEN

The package's own gates all pass, on my run, on this host:

```
bash exercise/run-lifecycle.sh <scratch>     exit 0   243 checks passed, 0 failed
  ... verify-hangup-tenant.cjs               exit 0   136 checks passed, 0 failed
```

Placement is right: the decision is taken before `Ne(l,...s)` and before the
kill loop, so a refusal does not mark a live call ended. Own-leg-by-extension is
checked **inside** the tenant proof (step 5 is after step 4's
`provenDomain !== askedDomain` refusal), which was the right call. The seven
legitimate callers in the harness's §10 are all ALLOWED in enforce.

But I wrote one more attack and it landed three times. Scratch harness (not part
of the package): `<scratchpad>/auditor-attack.cjs`, `exit 0`, 23 checks passed,
each with a control of the same shape that behaves oppositely.

- **D-A1 (critical)** — `b_leg_uuid` escapes the tenant proof entirely.
- **D-A3 (medium)** — a browser-chosen `data.extension` survives the stamp.
- **D-A4 (high)** — the guard never checks that socket-api stamped the tenant.

`_ack`: **confirmed and graded POOR-but-acceptable-for-now.** None of the six
emitters passes an acknowledgement callback today (`grep` over the six files:
zero third arguments), so in `HANGUP_IDENTITY_ENFORCE=enforce` a refused button
genuinely does nothing and says nothing. That is a real usability defect, but it
is *not* on the critical path: enforce is not the shipped default, and the
refusal that matters (tenant) lives in esl-manager, which has no ack channel at
all in any case. Graded: acceptable to ship in report, **must not flip
`HANGUP_IDENTITY_ENFORCE=enforce` until the six emitters send an ack**. Filed as
D-A6.

getvar failure matrix, driven through the real patched guard:

| switch says | report | tenant enforce |
|---|---|---|
| `show channels` empty **and** `X-Domain` empty | allow, `channel-unreadable` | allow if `ownByTracked`, else refuse |
| `X-Domain` throws | same as empty (`api()` resolves `""`; the catch sets `""`) | same |
| `cc_queue_id` `-ERR` | allow, `queue-unreadable` | allow (that gate is `MONITOR_QUEUE_ENFORCE`) |

Own-leg is never stranded and report never refuses — both hold. One caveat:
the `ownByTracked` escape at step 3 accepts **any** caller whose extension
matches the tracked `agent_extension` when the tracked record carries no
`domain` (`(!trackedDomain || trackedDomain===askedDomain)`). Extensions are not
unique across companies. Filed as D-A7 (low-to-medium, depends on whether
tracked records always carry a domain — I could not settle that read-only).

## New defects

### D-A1 · `b_leg_uuid` escapes the tenant proof — CRITICAL

`live-bytes/20260921-1403/esl-manager/lib/index.js` (pretty line 2292), unchanged
by e15:

```js
i = e.b_leg_uuid || e.bLegUuid || ge(a, r),
...
s = Array.from(new Set([t, a, i].filter(Boolean)));
```

e15 inserts `__mcmHangup.decide({data:e, requestedUuid:t, ...})` — **`t` only**.
The kill loop then runs `uuid_kill` over all three of `[t, a, i]`. `e.b_leg_uuid`
is a browser field; e14 does not stamp, validate or delete it, and the string
`b_leg_uuid` does not occur anywhere in the e15 guard snippet (**control:**
`data.domain` does occur there).

**Reproduction** (`auditor-attack.cjs` §A1, run against the real patched bundle
with `HANGUP_TENANT_ENFORCE=enforce MONITOR_QUEUE_ENFORCE=enforce`): send
`{uuid: <your own call in company A>, b_leg_uuid: <a live call in company B>}`.
`decide()` returns `{allow:true, reason:"own-leg"}` and never asks the switch
about the second uuid; the real patched kill loop then issues `uuid_kill` on
both. **Control:** the identical payload with the victim uuid in the `uuid`
field is refused, `reason:"tenant-mismatch"`.

Net effect: **the fix does not close the finding it was written for.** Any
signed-in user can still end any call on the platform, in full enforce, by
naming it in `b_leg_uuid` instead of `uuid`.

### D-A2 · (withdrawn) browser `allowed_queue_uuids` — LOW, hardening only

I set out to show a forged `allowed_queue_uuids: null` buys unlimited in-tenant
reach. The *guard* does accept it (`auditor-attack.cjs` §A2; **control:** `[]` in
the same position is refused). But `mcmMonitorScopeNow` (socket-api patched line
1313) has its own `try/catch` returning `{may_monitor:false, queue_uuids:[]}`, so
it cannot throw, so e14's assignment always fires and always overwrites. With
e14's `require_md5` pinning the base to an e09-applied file, the exploit is not
reachable. **Reporting it anyway as hardening:** e14 should `delete
data.allowed_queue_uuids` before writing, the way the monitor handler four lines
away does `delete data.endpoint_override`. Severity LOW. I am naming my own
failed hypothesis rather than dropping it.

### D-A3 · a browser-chosen `data.extension` wins "own leg" — MEDIUM

e14 stamps `requested_extension` and `supervisor_extension` but **not**
`extension` (**control:** it does stamp `data.domain`). e15 reads:

```js
const askedExt = ne(data.requested_extension||data.supervisor_extension||data.extension);
```

A token with a domain but **no extension** (an admin, say) stamps both of the
first two as `""`, and the browser's own `extension` is the third fallback. In
`HANGUP_IDENTITY_ENFORCE` report — the shipped default — e14 logs `would-refuse`
and lets the request through rather than returning.

**Reproduction** (§A3): `{domain: <yours, stamped>, requested_extension:"",
supervisor_extension:"", extension:"3640", allowed_queue_uuids:[]}` →
`{allow:true, reason:"own-leg"}` with zero reach. **Control:** the same payload
with `extension:""` is refused. Stays inside the tenant, but defeats the whole
`MONITOR_QUEUE_ENFORCE` reach rule. Closed only by
`HANGUP_IDENTITY_ENFORCE=enforce`, which D-A6 says cannot be flipped yet.

### D-A4 · e15 never checks that socket-api stamped the tenant — HIGH

e14 writes `data.tenant_proof = 'socket-api'`. `grep -rn tenant_proof` over the
whole package: **three hits, none of them a read** — the e14 write, a sentence in
`RESCUE-HANGUP-EVIDENCE.md`, and a key-name list in the harness. The e15 guard
compares the channel's real domain against `data.domain` and simply trusts that
`data.domain` came from a token.

It does today, *because e14 is applied*. But e15 and e14 live on different
services with independent rollbacks (README §4 rollback table undoes 15 then 14;
nothing prevents undoing 14 alone), and step 17 flips `HANGUP_TENANT_ENFORCE`
independently. In that configuration the browser sends its own `domain`, it
matches the victim's channel, and the guard allows — while writing a log line
that reads exactly like a legitimate allow.

The builder's own §11 "either half alone" check tested `domain: undefined`. It
never tested the browser **setting** `domain`, which is the case that matters.
Cheap fix (not mine to make): refuse unless
`String(data.tenant_proof) === "socket-api"`, gated on `HANGUP_TENANT_ENFORCE`
like everything else.

### D-A5 · `remove-call-conf` is a second, wholly unguarded kill path — HIGH

socket-api decoded line 726-734 loops over nine events. `remove-call-conf` gets
no stamp of any kind. esl `removeCallToConf` (pretty 2060):

```js
static async removeCallToConf(e) {
  const n = e?.fsServer,
    t = { command: "uuid_kill", arg: `${e?.uniqueId} NORMAL_CLEARING `, fsServer: n };
  o.ESLController.event(t);
}
```

No tenant read, no channel read, no guard. `uniqueId` is browser-supplied.
**Control:** the same file's `confMemberControl` *is* stamped in socket-api
(line 745-752) and refuses a blank domain/extension — so the absence here is a
real gap, not a bad grep. Neither e14 nor e15 covers it. Reproduction is the
same socket emit with `event = "remove-call-conf"`, `data = {uniqueId: <victim>}`.

### D-A6 · in enforce, a refused hang-up button does nothing and says nothing — MEDIUM (usability/safety)

Confirmed as the builder reported. None of the six emitters passes socket.io's
ack callback, so `_ack` is `undefined` and the `401` is dropped on the floor.
Graded: fine in report, **blocking for `HANGUP_IDENTITY_ENFORCE=enforce`**.

### D-A7 · `ownByTracked` can be spoofed across companies when the tracked row has no domain — LOW/MEDIUM

e15 step 3: `ownByTracked = mine && trackedExt===askedExt && (!trackedDomain ||
trackedDomain===askedDomain)`. When the tracked record has no `domain`, the
domain test is skipped entirely and a bare extension match allows the kill — on
the branch where the tenant could **not** be proven. Extensions are 3-6 digits
and are reused across companies. Reachable only when `show channels` and
`X-Domain` both come back empty. I could not establish read-only whether tracked
records always carry a domain, so this is reported as a risk, not a proven
exploit.

## Post-deploy live procedure

_(written at the end)_
