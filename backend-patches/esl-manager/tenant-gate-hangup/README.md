# esl-manager tenant gate (Step B re-cut) — CA-Q30 — host 104.131.68.96

**Status: TESTED (syntax + standalone logic unit tests, 11/11). NOT behaviourally harnessed
against the live bundle. NOT APPLIED. NOT AUTHORIZED.** Built 28 Sep 2026 against the live
`/opt/esl-manager/lib/index.js` (md5 `49c0973c022b2ca357425d124f185bca`, 194,143 B, read
over ssh, read-only). Nothing on the host was written or restarted. The owner decides.

## The defect

esl-manager is running again on this host (pm2 online since the 25 Sep boot) and is the
sole subscriber of NATS subject `callfsevents`, which every in-call verb reaches
(call-hangup, call-transfer, park-call, add-call-conf, remove-call-conf, call-seperate,
merge-call). The dispatch switch hands the raw payload straight to
`CallController.<verb>(payload)`, which issues `uuid_kill` / `uuid_transfer` / etc.
against FreeSWITCH. **No tenant check exists anywhere on this path** — all six of Step
B's original markers are 0, confirmed with a firing control — and it is handling real
traffic: 3,120 hangup-type log lines today. Same shape as CA-Q29(b)/CA-B9.

## The asymmetry that shapes this patch

socket-api's dispatcher stamps the caller's *verified* identity (`requested_by`,
`domain`, from `socket.user`, never the browser) onto only **two** of the seven event
types: `call-transfer` and `call-hangup` when `rescue` is set. The other five carry no
caller identity at all today. A gate inside esl-manager can check the two that carry
identity; the other five can only be **logged** as ungated — full coverage needs a
second patch to socket-api's dispatcher, out of this patch's scope, named not built.

## The gate — one rule, no database

| rule | condition | decision |
|---|---|---|
| own-call | `requested_by` (verified) == target channel's `user_uuid` (the dialplan stamps this on every user leg) | allow |
| cross-user | both known, different | refuse |
| channel-owner-unknown | target channel has no `user_uuid` | refuse |
| no-caller-identity | payload carries no `requested_by` (5 of 7 event types, today) | refuse |
| esl-lookup-failed | the `uuid_getvar` read itself failed | refuse |

Read via `ESLController.api("uuid_getvar", …)` — the same promise-based, self-swallowing
primitive already used dozens of times elsewhere in this exact bundle for read queries,
never the fire-and-forget `.event()` used for the actual write commands. **No MySQL**:
this esl-manager build imports no database client at all, so a `company`-tier rule
(a colleague's call, not just your own) needs either a new dependency or an HTTP hop —
flagged as the extension, not built here, to avoid adding an unverified runtime
dependency to a service carrying live traffic.

`ESL_TENANT_GATE` unset = report: the switch always runs; one JSON line per decision on
stderr (pm2 error log) naming decision, rule, action, both uuids, the channel's owner —
never a secret. `enforce` refuses (the message loop `continue`s, skipping dispatch) —
nothing on this host is authorized to enforce.

## Where it goes and why it's safe to insert there

Two edits, marker `MCM_HANGUP_TENANT_ESL_V2`:
1. A free function `MCM_TENANT_GATE_V1(payload, eslMod)` inserted **outside every
   webpack module** (top level of the IIFE, between the module-registry object and the
   module cache) — every numbered module in this bundle reuses `e`/`n`/`t` as its own
   parameter names by webpack's design, so only a globally-unique free-function name is
   collision-safe.
2. `await MCM_TENANT_GATE_V1(n,s);` inserted immediately after the NATS payload is
   decoded, before the dispatch switch, inside an existing `for await` loop (so adding
   an `await` here changes nothing about the concurrency model — messages are already
   processed one at a time). `s` is confirmed, from the module's own header, to be its
   import alias for the ESLController module (`s=t(535)`; `s.ESLController.init()` is
   called two lines above) — passed explicitly rather than assumed in scope.

## Proof

Patcher (scratch copy of the live bytes): dry-run WOULD EDIT (2 edits) → apply
`49c0973c` → **`a548697b96249e9dd3c073436335b5f3`** (`node --check` passes) → re-apply
ALREADY APPLIED, same md5 → rollback byte-exact `49c0973c` → foreign hand-edit refused
with the md5 to `--accept-md5` → accepted → byte-exact. mtime is preserved
(`shutil.copystat`), same trap CA-B9's package documented — do not use it to prove the
process loaded the new code; compare the pm2-restarted process's `ps -o lstart=` against
the moment of apply instead.

`tests/gate-logic.test.js` — **11/11**: report mode always lets the switch run and logs
would-refuse for cross-user, no-caller-identity (park-call today), channel-owner-unknown,
and esl-lookup-failed; own-call allows without any risk from an ESL outage; enforce mode
refuses cross-user, no-caller-identity and would stop dispatch for every currently-ungated
event type (park-call, add/remove-call-conf, seperate, merge — **worth naming plainly: if
enforce were ever turned on today, it would refuse ALL FIVE of those event types outright,
because none of them carry a caller identity yet** — this is exactly why enforce stays
unset and unauthorized). Control: the unpatched dispatch always proceeds and writes no
gate line at all.

**What this does NOT prove, stated plainly rather than claimed:** a full behavioural
harness driving the actual patched bundle end to end, the way CA-B9's did. This bundle
executes real side effects the instant it is `require()`'d — it binds port 5555,
connects to NATS, connects to ESL. Safely stubbing `modesl`, `nats`, `express` and `ws`
to drive the real module is further engineering not done in this pass. The unit test
above proves the algorithm; it does not prove the two textual insertions wire into that
algorithm correctly inside the live module beyond `node --check` (syntax) and the
anchor-uniqueness check (each anchor occurs exactly once in the live file).

## Deploy shape (whoever is authorized)

`python3 patch_esl_hangup_tenant_gate.py /opt/esl-manager/lib` (dry-run) → `--apply` →
`pm2 restart esl-manager` → a real hangup/transfer of one's own call must produce
`esl-tenant-gate … "decision":"allow","rule":"own-call"`; the other five event types
will show `would-refuse … no-caller-identity` on every occurrence until socket-api is
extended to stamp them too — **that count, over a full day, is the "first day" reading
the orchestrator asked for**: it will show almost all real traffic as no-caller-identity,
because today almost all of it genuinely has no identity to check. Rollback:
`--rollback --apply`, restart.
