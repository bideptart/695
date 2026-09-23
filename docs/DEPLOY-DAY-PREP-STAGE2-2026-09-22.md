# Deploy-day preparation — Stage 2 (socket-api + esl-manager) · 22 September 2026

**Nothing was applied.** Every command in this document either ran on host 215,
the build machine, or read 104.194.8.181 read-only. No file on 181 was written,
no process restarted, no environment changed, nothing left behind. The write
control that proves it is in §6.

Branch `release/customer-account-rc2-20260921`, prepared from tip **4c20a6d9** and
rebased onto **3a02c85c** as the other lane pushed; this work is **025ff17c**.
Stage 1 (`default-api` / `tenant-api`) is a **different deployer's** work and is
still in progress; nothing here touches those services' files or processes.

**Stage 2, as this document draws the line:** RC2 §3 **Step 4** — the socket-api
ladder `e09 → e14 V2 → e16 → e18 → e21 → e22 → e23 → e26 → e27 → e30` and the
esl-manager ladder `e10 → e15 V2 → e17 → e19`. Three packages that RC2 files
under the same Step 4 are **not** Stage 2's to run, because they are not Stage 2's
services: **e20** (`default-api`, the internal sender), **e24** (`default-api`)
and **e25** (`tenant-api`). They matter here anyway, and §5 says why.

---

## 0. THE HEADLINE — both files moved again, and one ladder no longer applies

Both Stage 2 files were rewritten on 181 **at 11:40 today**, after the 07:58
base read Stage 1 works from. This is the third generation of these two files in
two days.

| file | 21 Sep 14:03 | 22 Sep 07:58 read | **181 now** | when |
|---|---|---|---|---|
| `/var/www/prod/socket-api/dist/src/index.js` | `93518945` 100,560 B | `93518945` | **`f5d4d2f1` 100,600 B** | 22 Sep **11:40:55** UTC |
| `/opt/esl-manager/lib/index.js` | `1d1c58dc` 217,738 B | `1d1c58dc` | **`5e8f15b4` 218,225 B** | 22 Sep **11:40:52** UTC |

Host for every row: **104.194.8.181** (`ssh mcm-api-new`, `hostname` prints
`reliablesite`). The writer left its own backups beside each file —
`index.js.bak-confctl-20260922-114055` and `…-114052` — next to the
`…-confctl-20260921-1403…` pair from yesterday. It is the same lane, run again.

**Is it running?** `socket-api` was started by pm2 at **11:40:55.817**, 0.28 s
after the file at 11:40:55.535 — so yes. `esl-manager`'s
`ExecMainStartTimestamp` is **11:40:52**, reported only to the second against a
file at 11:40:52.444, so for esl-manager this **cannot be settled**, exactly as
on 21 September. Do not claim it either way.

### What the 11:40 change is

`remove-call-conf` was rerouted through the conference-member path, on both
halves:

- **socket-api** — the guard block now reads
  `if (event === "conf-member-control" || event === "remove-call-conf")`, and
  its comment changed from "muting or holding" to "muting, holding or dropping".
  Two logical lines, and nothing else: a logical-line diff of the redacted
  21 Sep replica against the redacted 22 Sep copy shows 2,219 lines either side
  and those two hunks.
- **esl-manager** — `removeCallToConf` is now a one-line forward:
  `static async removeCallToConf(e){return this.confMemberControl(Object.assign({},e,{action:"drop"}))}`
  and the old body is kept, unreachable, as
  `__removeCallToConf_UNGATED_DO_NOT_CALL`. `uuid_kill` goes from **2** to **3**
  occurrences and `confMemberControl` from **2** to **3**.

### The consequence, stated plainly

| ladder | verdict on today's bytes |
|---|---|
| **socket-api, all ten rungs** | **a pin re-cut, nothing more.** Every one of e09's seven anchors still occurs exactly the number of times it wants, and the whole ladder applies clean |
| **esl-manager e10** | the same — all ten anchors match, it applies clean |
| **esl-manager e15, and e17 and e19 behind it** | **BLOCKED on an anchor, not a hash.** The esl half of the hang-up, call-control and transcript pairs cannot be installed today |

`scripts/recut-pins-for-deploy-day.md` is explicit about which of those two
things has happened: *"If an anchor no longer matches, the file has changed in a
way a hash cannot describe and the package needs its author, not a new pin."*
For socket-api it is a pin. For `e15` it is the author.

**`e15`'s anchor report on the 22 Sep bytes with `e10` applied — 17 anchors, 2 fail:**

| want | got | anchor |
|---|---|---|
| 1 | **0** | `static async removeCallToConf(e){const n=null==e?void 0:e.fsServer,t={command:"uuid_kill…` |
| 2 | **3** | `uuid_kill` |

Both are the 11:40 change and nothing else. The other fifteen — the class head,
`hangupUuid`, the `b_leg_uuid` derivation the D-A1 attack turned on, e10's own
marker, `sip_h_X-Domain` ×16, `cc_queue_id` ×4 — all still match exactly.

`e17` and `e19` refuse **downstream**: `e17` reports `expected 3 x
'MCM_HANGUP_TENANT_ESL_V2', found 0`, which is e15 not being there. Whether
either has an anchor break of its own **cannot be settled until e15 is
re-anchored**, because their anchors are written against e15's output. Do not
record them as independently broken, and do not record them as fine.

> **This is a handover, not a fix.** Re-anchoring `e15` means deciding whether
> the tenant proof belongs in front of the new one-line `removeCallToConf`, in
> front of `confMemberControl`, or in both — and `confMemberControl` is the
> other lane's code, which §6.1 of the package README already says this package
> puts its proof *in front of* without touching. That is a design decision for
> the package's author. Nothing in this document guesses at it.

---

## 1. The dated read — `backend-patches/live-bytes-181/20260922T1412Z/`

Taken read-only from 181 at **14:10–14:12 UTC, 22 September 2026**. Two files —
the only two live files any Stage 2 patcher writes.

That file list is **derived, not quoted**: `docs/deploy-order.json` gives each of
the fourteen Stage 2 packages exactly one `ladder` entry and no `also_written`
and no `reads_only`, and each patcher's own source names one `TARGET` under one
`DEFAULT_ROOT` (`src/index.js` under `/var/www/prod/socket-api/dist`;
`index.js` under `/opt/esl-manager/lib`). No Stage 2 package installs a new file.

- One `tar -cz` to stdout per service, unpacked on 215. Each copy's md5 was
  checked against **181's own `md5sum`** — they agree on both files, so the copy
  is the file.
- `READ-FROM-181.txt` carries the md5, mtime and size as read on 181 itself.
- **This is a PARTIAL read**, and it carries a `PARTIAL-READ` marker saying so.
  See §3 for why that matters and what the marker does.

### socket-api's copy is REDACTED, and both md5s are recorded

| | md5 | bytes |
|---|---|---|
| **live on 181** | `f5d4d2f16ec7c518ad6079fb29da4174` | 100,600 |
| **committed here** | `fc272eaf055d3ccf4a034d7050950585` | 100,600 |

The established 259-byte, same-length placeholder replaces the compiled-in
credential at offset **1654** — the same offset as the 21 Sep replica, so every
content anchor and every offset is untouched.

**How the right span was found, without reading the credential.** The earlier
tooling reads the value from `/var/www/prod/default-api/.env` over ssh to verify
a redaction. This session did not do that, and did not need to: the span was
located **structurally**, by the assignment either side of it, and then proved to
be the credential by its **recorded md5** — `4ba642f1fd8a9066e8650db4b23436e9`,
259 bytes — computed from the copied file itself. The value was never printed,
never written anywhere and never put on a command line. Round trip: putting the
span back reproduces `f5d4d2f1` exactly; the control, the same operation on a
copy with one extra byte, does **not** — so the check can say no.

> One trap worth writing down. socket-api's bundle is a webpack build using the
> **`eval` devtool**: the whole service sits inside `eval("…")` strings, so the
> assignment is `…PRIVATE_CALL_SECRET ||\n        \"` with **literal backslash-n
> and backslash-quote**, not a newline and a quote. A redactor written against
> the printed form finds zero sites and reports a clean file. Ours did, first
> time, and was caught because it refuses on `assignment sites: 0` rather than
> carrying on.

`backend-patches/c1-guard-dist/exercise/verify-redaction.py` now names this
replica in its `REPLICAS` map beside its live md5, so the established verifier
covers it for whoever can read the `.env`.

esl-manager's bundle carries no credential and is committed as the live bytes.

### The secret scan ran BEFORE anything was added to git

`bash scripts/scan-for-secrets.sh` on host 215 — **exit 0**, its ten planted
controls all found, **no new hit in any tree**. Every line it reports is one of
the already-adjudicated allowlist entries in `AuthController.js`,
`CRMController.js` and the two `fs-xml-api` python files. The new dated read
contributes nothing.

---

## 2. Pins re-cut — documented SETS, never a blanket override

Eleven edits gained today's measured bases. **Nothing was removed**: every hash
that was there is still there, each with a note saying which exact file it is,
so an auditor can tell a re-cut from a rewrite. There is no `--force` and no
blanket override anywhere in this package.

The bases were measured by running the real ladder twice — once on the live
bytes, once on the redacted replica — with the chain gate relaxed **in a copy of
the package in a scratch directory**, never in the repository. The pins below
were then written in, and the proof re-run with the gate enforcing them.

| edit | added — live 181 | added — redacted replica |
|---|---|---|
| e09 socket monitor scope | `f5d4d2f1` (the 22 Sep 11:40 file) | `fc272eaf` |
| e14 socket hangup identity V2 | `9c51d65f` | `0d8e62c4` |
| e16 socket callctl identity | `1800581f` | `197ea66c` |
| e18 socket transcript identity | `8036a955` | `93cbaeb3` |
| e21 socket internal call auth | `176612e0` | `48e83eff` |
| e22 socket internal secret source | `43d6ea0e` | `0466e8c8` |
| e23 socket transcribe login | `6af0f669` — **one hash, both trees** | — |
| e26 socket relay field allowlist | `e7e5f657` — one hash | — |
| e27 socket internal gate fail closed | `f5c0f224` — one hash | — |
| e30 socket transcribe login removed | `b78da708` — one hash | — |
| e10 esl monitor reach | `5e8f15b4` (the 22 Sep 11:40 file) | n/a, not redacted |

From **e23 onward the two chains carry the same hash**, because e22 takes the
credential literal out of one tree and the placeholder out of the other and they
land on identical bytes. That was true of the 21 Sep generation too, and it is
recorded in the pin notes rather than left to be noticed.

**`e15`, `e17` and `e19` were NOT re-pinned.** Adding a hash to an edit that
refuses on an anchor would turn a working refusal into a confusing one.

---

## 3. The proof, on the new copies — `scripts/prove-deploy-chains.sh`

Run on host 215. It contacts no host and writes only under a throwaway work
directory outside the clone.

### 3a · The base run is UNCHANGED — Stage 1's deployer is not disturbed

```
bash scripts/prove-deploy-chains.sh <work-dir>
```
→ replica built from `20260922T0758Z`, **728 checks passed, 0 failed, exit 0.**

The re-cut pins are additive, so the 21 Sep generation still satisfies every
rung, and the run that Stage 1 re-runs stays green.

**A two-file read must never become the base — and this was measured, not
feared.** The script chose its base with
`ls …/live-bytes-181/*/var | sort | tail -1`. The read was committed and the
proof run **without** the guard, deliberately: it won the glob, 59 files
vanished from the replica, and the run reported **625 passed, 57 failed**, with
every socket, esl and crm hop refusing on a file that "is not on this host".
That is why the guard ships in the **same commit** as the read and not after it.
A dated read carrying a `PARTIAL-READ` file is now skipped for the base, and
laid over the base only when asked for:

```
MCM_LIVE_OVERLAY=backend-patches/live-bytes-181/20260922T1412Z \
  bash scripts/prove-deploy-chains.sh <work-dir>
```

### 3b · The Stage 2 run — the socket ladder is green, the esl ladder stops at e10

→ base `20260922T0758Z`, **overlay `20260922T1412Z`, 2 files, both newer bytes**.
**719 checks passed, 9 failed, exit 1.**

All nine failures are the same thing: `e15`, `e17` and `e19` refusing exit 3 and
writing not one byte, plus their three rollbacks having nothing to roll back.

**socket-api — `src/index.js`. Both generations, from the runs above.**

| Rung | live 181 | redacted replica |
|---|---|---|
| — base | `f5d4d2f1` | `fc272eaf` |
| e09 `apply-socket-monitor-scope.sh` | `9c51d65f` | `0d8e62c4` |
| e14 V2 `apply-socket-hangup-identity.sh` | `1800581f` | `197ea66c` |
| e16 `apply-socket-callctl-identity.sh` | `8036a955` | `93cbaeb3` |
| e18 `apply-socket-transcript-identity.sh` | `176612e0` | `48e83eff` |
| e21 `apply-socket-internal-call-auth.sh` | `43d6ea0e` | `0466e8c8` |
| e22 `apply-socket-internal-secret-source.sh` | **`6af0f669`** | **`6af0f669`** |
| e23 `apply-socket-transcribe-login.sh` | `e7e5f657` | `e7e5f657` |
| e26 `apply-socket-relay-field-allowlist.sh` | `f5c0f224` | `f5c0f224` |
| e27 `apply-socket-internal-gate-fail-closed.sh` | `b78da708` | `b78da708` |
| e30 `apply-socket-transcribe-login-removed.sh` | `1254f225` | `1254f225` |

**esl-manager — `lib/index.js`.** No redaction; these are live md5s.

| Rung | before | after |
|---|---|---|
| e10 `apply-esl-monitor-reach.sh` | `5e8f15b4` | `ed816e53` |
| e15 V2 `apply-esl-hangup-tenant.sh` | `ed816e53` | **REFUSED exit 3, file unmoved** |
| e17 `apply-esl-callctl-tenant.sh` | `ed816e53` | **REFUSED exit 3, file unmoved** |
| e19 `apply-esl-transcript-tenant.sh` | `ed816e53` | **REFUSED exit 3, file unmoved** |

**The order refusal — the control for the ladder, and it now runs on the right
bytes.** The control tree used to be copied from the BASE read, so with an
overlay in play it would have proved the order against bytes the run never
laddered. It now comes from the replica's own untouched original: `e21` and
`e30` against an unpatched `fc272eaf` both exit **3** and leave `fc272eaf`
untouched. 65 rollbacks ran in exact reverse; every original file is back byte
for byte; nothing is left behind.

### 3c · The gates, read directly, host 215

Exit codes were redirected to a file and echoed. None was read through a pipe.

| command | exit |
|---|---|
| `npm run test:core` | **0** (2 suites printed their own GATE SKIP lines) |
| `npx tsc -b --force` | **0** |
| `bash scripts/scan-for-secrets.sh` | **0** |
| `bash scripts/prove-deploy-chains.sh` (base, 728 checks) | **0** |
| `bash scripts/prove-deploy-chains.sh` (Stage 2 overlay, 719 of 728) | **1** — the three esl refusals above and their three rollbacks, and nothing else |

---

## 4. The module-load gate — two shapes that did not exist

`scripts/module-load-gate.cjs` knew three services. It now knows five.

**Why this gate matters more for socket-api than for anything else on the box.**
Its bundle is built with webpack's `eval` devtool, so every module of the service
is inside an `eval("…")` **string**. `node --check` parses the wrapper and never
looks inside. For this service the module-load gate is not a second opinion — it
is the only check that sees the patched code at all.

| shape added | layout | note |
|---|---|---|
| `socket-api` | `dist/src/index.js`, the bundle IS the module | same shape as `crm-integration-api` |
| `esl-manager` | **`lib/index.js`** — no `dist` at all | systemd, not pm2. The shape carries its own `orderDist`, because `docs/deploy-order.json` states this service's ladder relative to `lib` |

Both were run against a replica carrying the full ladder each could take
(socket-api all ten rungs; esl-manager e10):

| run | result |
|---|---|
| `--service socket-api` | **exit 0** — 4 passed, 0 failed, 1 of 1 module loaded without throwing; 11 npm packages stubbed at the boundary |
| `--service esl-manager` | **exit 0** — 4 passed, 0 failed, 1 of 1 loaded; 11 stubbed, including `modesl` (the ESL client) and `nats` |

The socket-api run is worth more than its exit code: the load printed
**`[MCM_INTERNAL_SECRET]`** and **`[MCM_INTERNAL_GATE]`**, the two start-up lines
e22 and e27 install. That is the patched code executing, not merely parsing.
Neither line names a value.

**The control had to be built, because it could not fail.** `--control` planted
its temporal dead zone by reordering a `require` in a router, and a single-bundle
service has no routers — so it exited 2 with "no router in this replica to plant
the control in", which is a gate that cannot say no. A bundle now gets the same
fault in the same shape, at the top of the bundle: a `const` read one line before
it is declared.

| control | result |
|---|---|
| `socket-api --control` | planted in `index.js`; **`node --check` on the planted file: exit 0** — which is why `node --check` is not enough; loaded 0 of 1; **CONTROL PASSED** |
| `esl-manager --control` | identical; **CONTROL PASSED** |
| `default-api` (regression, the router shape) | **exit 0**, unchanged |

---

## 5. Dry runs — what could be run against 181, and what could not

### 5a · The patchers CANNOT be dry-run in place on 181

Piped over stdin, `apply-socket-monitor-scope.sh` exits **2**:

```
bash: line 20: BASH_SOURCE[0]: unbound variable
REFUSED: this script needs /root/edits/mcmsplice.py and
         /root/edits/e09_socket_monitor_scope.py beside it
```

Every Stage 2 patcher sources `patch-guard.sh` by walking up from `BASH_SOURCE`
and loads its edit spec and `mcmsplice.py` from `edits/` beside itself. Running
one in place means copying the package to 181, which is a write, which this task
forbids. **Stage 1 hit the same wall for the same reason** and said so
(`DEPLOY-DAY-PREP-2026-09-22.md` §4b). Do not read this as a gap that was
skipped; it is the same measured limit.

### 5b · What WAS run in place on 181 — a read-only verification

A single self-contained python program, carrying each edit's `require_md5` set
and each edit's anchors **taken from the specs rather than retyped**, was piped
to `python3 -` on 181. It opens two files for reading and prints md5s and counts.

```
socket  f5d4d2f16ec7c518ad6079fb29da4174  …/socket-api/dist/src/index.js  100600 bytes
esl     5e8f15b4636cbdf7844d165092731187  /opt/esl-manager/lib/index.js   218225 bytes

RUNG  MARKER                             PIN     ANCHORS  VERDICT
e09   MCM_C2_SOCKET_MONITOR_V1           MATCH   ok       would apply here
e10   MCM_C2_ESL_MONITOR_REACH_V1        MATCH   ok       would apply here
…     (every other rung)                 no      n bad    not this rung's position in the ORDER
```

Only the first rung of each ladder can match on an unpatched file; the rest match
at their own positions, which is what §3b measured. No marker is present on
either live file, so **no Stage 2 rung is installed on 181 today**.

> **The stdin near-miss Stage 1 recorded is guarded here too.** `ssh -n`
> redirects stdin from `/dev/null`, so `python3 -` receives an empty program and
> exits 0 — green ticks that mean nothing. This harness counts the stdout lines
> and refuses to read a near-empty log as a pass. It printed **20**.

### 5c · The full table — CHECK at each rung's own position, on the real live bytes

Run on 215 against a replica of the 22 Sep 11:40 bytes. Dry run is the **default
mode**, so the "check" column is each patcher's own refusal to write, not a flag
this harness passed. After every CHECK the target's md5 was compared before and
after; **no CHECK run moved a byte.**

| ORDER step | rung | patcher | dry-run exit | would change | expected post-md5 on 181 |
|---|---|---|---|---|---|
| 8 | e09 | `apply-socket-monitor-scope.sh` | **0** | `src/index.js` | `9c51d65f8c1a069f77b582296761311f` |
| 14 | e14 V2 | `apply-socket-hangup-identity.sh` | **0** | `src/index.js` | `1800581ffd4e0b7c3079ba125f4763a4` |
| 21 | e16 | `apply-socket-callctl-identity.sh` | **0** | `src/index.js` | `8036a95500ad12882a7a8a429a7dab9b` |
| 27 | e18 | `apply-socket-transcript-identity.sh` | **0** | `src/index.js` | `176612e08ce51561a59db93e21803e85` |
| 32 | e21 | `apply-socket-internal-call-auth.sh` | **0** | `src/index.js` | `43d6ea0e091b166718b3bf144e348dcf` |
| 36 | e22 | `apply-socket-internal-secret-source.sh` | **0** | `src/index.js` | `6af0f66936c0e2de4dc81c46cf081617` |
| 37 | e23 | `apply-socket-transcribe-login.sh` | **0** | `src/index.js` | `e7e5f657802c571738131081ab07d0a5` |
| 37a | e26 | `apply-socket-relay-field-allowlist.sh` | **0** | `src/index.js` | `f5c0f2244dbbb331e07fe6302d290418` |
| 37b | e27 | `apply-socket-internal-gate-fail-closed.sh` | **0** | `src/index.js` | `b78da70864d5be92b318564c0444fe63` |
| 37c | e30 | `apply-socket-transcribe-login-removed.sh` | **0** | `src/index.js` | `1254f225ed4f992889601d48a1219e54` |
| 11 | e10 | `apply-esl-monitor-reach.sh` | **0** | `index.js` | `ed816e539c1f65b5229add969261ee89` |
| 15 | e15 V2 | `apply-esl-hangup-tenant.sh` | **3** | **nothing** | — anchor break, §0 |
| 22 | e17 | `apply-esl-callctl-tenant.sh` | **3** | **nothing** | — behind e15 |
| 28 | e19 | `apply-esl-transcript-tenant.sh` | **3** | **nothing** | — behind e15 |

**One gap in the ORDER this table does not cover, and it is recorded rather than
hidden.** `contact-center-authz/patch_socket_monitor_authz.py` sits in RC2 Step 4
**between e14 and e16** on the same file and is the one patcher in that package
with **no md5 pin**. `docs/deploy-order.json` carries its own sentence saying
putting it in the ladder moves every rung after it and needs a measured re-cut of
e16, e18, e21, e22, e23, e26, e27 and e30. Today's re-cut did **not** include it,
so the ladder above is the ladder **without** it. If the deployer intends to run
it, every hash from e16 down is wrong and the re-cut has to be done again with it
in place.

---

## 6. The write control — nothing was written to 181

On 181, before and after every command in §5b:

```
find /var/www/prod/socket-api /opt/esl-manager -newermt '2026-09-22 14:10:00' \
     -type f -not -path '*/node_modules/*'
```

Both lists are **identical**, and hold only four files the running services write
continuously — three socket-api logs and `esl-manager/data/calls.json`. **No
`dist` file, no `lib` file, no `.env`, no backup.**

**The positive control.** The same search with an **11:00** cutoff returns
`/var/www/prod/socket-api/dist/src/index.js` and `/opt/esl-manager/lib/index.js`
— the two files somebody else changed at 11:40. A zero from the 14:10 search
would prove nothing without it.

And the md5s on 181 at the end of this session are still `f5d4d2f1` and
`5e8f15b4`, the bytes this document is written against.

---

## 7. The ORDER's operator steps, in the order the deployer runs them

### 7.1 · The minter — verified, not assumed, and the answer is MIXED

| marker | where | live? | meaning |
|---|---|---|---|
| `MCM_C2_MONITOR_CLAIMS_V1` (ORDER step 6, e07) | `default-api/dist/controllers/AuthController.js` | **1 — and RUNNING** | the minter socket-api's e09 reads. File 22 Sep **09:15:41**, default-api process started 22 Sep **14:15:57** (restarts 227) — the process is newer than the file, so it is loaded |
| `MCM_SOCKET_INTERNAL_SENDER_V1` (ORDER step 30, e20) | `default-api/dist/services/SocketApiService.js` | **0 — NOT applied** | that file's mtime is **3 September 11:51:21**. It has not been touched |

Controls for both greps: `ZZ_NOT_A_MARKER` in the same file returns **0**, and
`MCM_SETTINGS_PRIVILEGE_V1` in `AuthController.js` returns a hit — the search can
say yes and can say no.

The e20 patcher **is staged** on 181 at
`/root/mcm-deploy-stage1-20260922/staged-4c20a6d9/backend-patches/c1-guard-dist/apply-default-socket-internal-sender.sh`,
and has not been run.

> **CROSS-STAGE BLOCKER. `e20` is a `default-api` file, so it is Stage 1's
> deployer's to run, not Stage 2's — and RC2's own rule is SENDERS BEFORE
> REQUIRERS.** The README's step 30 says e20 *"must land before step 32 or the AI
> receptionist's warm transfer stops the moment enforcement is turned on."*
> Nothing breaks on the day, because e21 ships with both its switches unset. But
> **e21 must not be installed until e20 is live on default-api**, and the two
> deployers have to agree on that before Stage 2 passes e18.

### 7.2 · The restart rule, and it is worse than Stage 1's

| service | how it restarts | graceful? |
|---|---|---|
| `socket-api` | `pm2 reload socket-api` — **ONE reload, after the whole batch** | **No.** Measured on 181: `exec_mode` is **`fork_mode`**, `instances` 1. pm2 has no second worker to roll, so a reload of a fork-mode app **is a restart** |
| `esl-manager` | **`systemctl restart esl-manager`** | **No.** `Type=simple`, `Restart=always`, `ExecStart=/usr/bin/node /opt/esl-manager/lib/index.js`. It is **not in `pm2 list`** and `pm2 restart` will not touch it |

**The `show calls count` rule, and it binds here.** Stage 1 adopted it after
`pm2 restart default-api` took the API down while 17–18 calls were live: before
any reload, on 181,

```
docker exec mcm-freeswitch fs_cli -x "show calls count"
```

recorded in the log, and wait for a quiet moment. The owner's rule is *"do not
reload with more than a handful of calls up unless the owner says so."*

**Measured while writing this: 20 calls up at 14:31 UTC.** Control: `fs_cli -x
"status"` answers on the same container, so an empty count would be a quiet
switch and not a broken command. Stage 1 polled from 09:25 to 09:31 and never got
below 18, and therefore **did not reload**. Stage 2 should expect the same and
plan for a genuinely quiet window — and it needs **two** interruptions, one per
service, neither of them graceful.

### 7.3 · In order, on the day

Nothing below is approved. It is the sequence, not permission.

| # | who | do | check before moving on |
|---|---|---|---|
| 0 | Stage 1's deployer | **`apply-default-socket-internal-sender.sh --apply`** (e20) on default-api, then one reload | `grep -c MCM_SOCKET_INTERNAL_SENDER_V1 dist/services/SocketApiService.js` = 1, and the process is newer than the file |
| 1 | Stage 2 | Re-read 181. Both Stage 2 files have moved twice in two days; **assume they have moved again** | md5s equal §0's, or re-cut before anything else |
| 2 | Stage 2 | `docker exec mcm-freeswitch fs_cli -x "show calls count"`, recorded, and wait for quiet | a handful of calls, or the owner's word |
| 3 | Stage 2 | Apply the socket-api ladder **as one batch, no restart between rungs**: e09, e14, e16, e18, e21 — and then see §8 on whether e22, e23, e26, e27, e30 join this batch | each patcher's printed post-md5 equals §5c's column |
| 4 | Stage 2 | **The module-load gate, on a COPY of the patched live tree, on 215** — `node scripts/module-load-gate.cjs <copy> --service socket-api` | exit 0. *No reload without this.* It is the check that would have caught the 22 Sep outage |
| 5 | Stage 2 | **ONE** `pm2 reload socket-api` | `pm2 jlist` start time **newer** than the file mtime; the log carries the `[MCM_INTERNAL_SECRET]` / `[MCM_INTERNAL_GATE]` lines if e22/e27 are in the batch; watch 60 s |
| 6 | Stage 2 | `apply-esl-monitor-reach.sh --apply` (e10) — **and stop there.** e15, e17 and e19 are blocked, §0 | post-md5 `ed816e53…` |
| 7 | Stage 2 | The module-load gate again, `--service esl-manager`, on a copy | exit 0 |
| 8 | Stage 2 | `systemctl restart esl-manager` | `systemctl show -p ExecMainStartTimestamp` against `stat -c %y` on the file — **process newer than file**, timestamps never pids |
| 9 | Stage 2 | Watch, and flip nothing | §7.4 |

**Rollback is the exact reverse**, each patcher's own `--rollback`, which verifies
its md5 and refuses a file it was not written for. The 65-rollback reverse replay
in §3b is what says that works.

### 7.4 · The env switches — every one of them must stay off

Measured on 181 today, **names only, no value printed**. socket-api's
`/var/www/prod/socket-api/.env` and the running process's `/proc/<pid>/environ`
were both searched:

| switch | in `.env` | in the process | must be, after Stage 2 |
|---|---|---|---|
| `HANGUP_TENANT_ENFORCE` | 0 | 0 | **unset** |
| `MONITOR_QUEUE_ENFORCE` | 0 | 0 | **unset** |
| `HANGUP_IDENTITY_ENFORCE` | 0 | 0 | **unset — blocked until the website ships** |
| `INTERNAL_SOCKET_ENFORCE` | 0 | 0 | **unset** |
| `TRANSCRIBE_LOGIN_REMOVED` | 0 | 0 | **unset** |
| `INTERNAL_CALL_ENFORCE` | 0 | 0 | **unset** |
| `INTERNAL_WEBHOOK_ENFORCE` | 0 | 0 | **unset** |
| `MONITOR_SCOPE_ENFORCE` | 0 | 0 | **unset** |
| `CALLCTL_TENANT_ENFORCE` / `TRANSCRIPT_TENANT_ENFORCE` | 0 | 0 | **unset** |

esl-manager has **no drop-in directory at all** —
`/etc/systemd/system/esl-manager.service.d/` does not exist — and no
`Environment=` line in its unit. Its running process carries neither switch
(control: `PATH` is there, so the search works).

**`HANGUP_IDENTITY_ENFORCE` stays blocked.** The website half is on this release
branch (`build/call-control-refused-ui-20260921`, merged) and is **not on the
live site**. Deploying a server that refuses in front of the old bundle is the
inert control again.

**`INTERNAL_SOCKET_ENFORCE`'s precondition still holds:** `grep -rln 3003
/etc/nginx/sites-enabled/` returns **0 files**. Control: the same directory does
yield `proxy_pass` lines with ports (`127.0.0.1:8888` among them), so the search
is looking in the right place. Nothing proxies socket-api's port today.

---

## 8. THE ORDER TRAP at steps 35 and 36 — and the answer on deferring e22

### 8.1 · The trap, restated

Step **35** is an operator step: give socket-api `PRIVATE_CALL_SECRET` in its
environment, holding the value default-api uses **today**, and restart. Step
**36** (e22) then deletes the literal the process is running on. In that order
nothing changes. In the other order socket-api loses the credential the moment
e22 lands.

It does not take the service down — e27 makes the gate fail **closed** and both
switches ship unset, so it writes `would-refuse` lines and refuses nothing — but
a credential that authenticates nothing while the log says it is configured is
exactly the state this lane exists to end.

### 8.2 · A second trap, found today: step 35's verification is WRONG

The README tells the operator to set the variable in
`/var/www/prod/socket-api/.env`, restart, and then verify by hashing
`/proc/<pid>/environ`, saying that `d41d8cd9…` — the md5 of nothing — *"means
the variable is EMPTY and this step has not been done."*

Measured on 181 today:

| | count |
|---|---|
| names in `/var/www/prod/socket-api/.env` | **7** |
| names in the running process's `/proc/<pid>/environ` | **20** |
| names in **both** | **0** |
| `dotenv` in socket-api's bundle | **4** |

socket-api reads its `.env` with **dotenv at runtime**. A variable put there
lands in `process.env` and can **never** appear in `/proc/<pid>/environ`, which
is the environment at exec time and immutable. `PORT` is the control: it is in
the `.env`, the service plainly uses it, and it is not in `/proc`.

> **So the recipe as written will report "EMPTY — this step has not been done"
> on a step that was done correctly.** An operator following it will either
> re-do step 35, or stop, or — worst — put the credential somewhere pm2 exports
> it from, to make the check go green. Fix the check before the day: read it
> back from inside the process (the `[MCM_INTERNAL_SECRET]` line e22 prints
> already says whether the variable is set, and names no value), or set it
> through pm2's own environment and accept that it is then visible in `/proc` to
> anyone on the box. This is a decision, not a typo.

### 8.3 · Does the chain still prove if e22–e25 and 35–41 are deferred? **No.**

The question is whether e23, e26, e27 and e30 pin on e22's output. They do,
directly and transitively:

| edit | its `require_md5` is |
|---|---|
| e23 | `496973a5` / `6af0f669` — *"…with e09, e14, e16, e18, e21 **and e22** applied"* |
| e26 | e23's output |
| e27 | e26's output |
| e30 | e27's output |

Each refuses **exit 3** on any other base, and §3b proves that refusal with e30
run against an unpatched replica. **Omitting e22 truncates the socket batch at
e21.** e23, e26, e27 and e30 cannot be installed without it, in any order, and no
pin re-cut changes that — their bases do not exist unless e22 has run.

**So the choice is between two whole batches, not between rungs:**

| | **A — defer e22 onward (the brief's lean)** | **B — do step 35 first, then the full ladder** |
|---|---|---|
| socket-api gets | e09, e14, e16, e18, **e21** | e09 … **e30**, all ten |
| credential behaviour changes | **none at all** | none either, **provided step 35 ran first** |
| what is deferred | e22, e23, **e26**, e27, e30 and steps 35–41 | steps 38–41 only |
| the cost | **e26 is deferred** — the relay field allowlist, which the README calls *"the sharpest one"*: both internal relay routes pass the whole request body through, including `tenant_proof`, the one word the whole guard trusts (re-audit D-R3). e27's fail-closed gate goes with it | step 35 must be done correctly, and §8.2 says its published verification cannot confirm it |

**This document does not choose.** Both are defensible and the decision is the
owner's. What it does say is that "defer e22 and keep the rest" is **not
available**, and that if A is chosen the tracker must record e26 as deferred
rather than shipped — it is a security fix, and a reader skimming "Stage 2
deployed" would otherwise assume D-R3 is closed.

If A is chosen, the Stage 2 socket batch is **e09 → e14 → e16 → e18 → e21** and
the expected final md5 on 181 is **`43d6ea0e091b166718b3bf144e348dcf`**.
If B is chosen it is **`1254f225ed4f992889601d48a1219e54`**.

---

## 9. Either half alone is safe — which is what makes this shipment possible

Stage 2 as it stands would put the **full socket-api carrier** on the box with
only **e10** on the esl-manager side. That asymmetry is exactly the case the
package tested:

| combination | what happens | the test |
|---|---|---|
| new socket-api + **old** esl-manager (monitor) | the extra field is ignored; today the switch checks no queue at all, and that is also the finding | §13 `exercise/verify-esl-monitor-reach.cjs` |
| new socket-api + **old** esl-manager (hang-up) | every field the carrier adds is one the unpatched `hangupUuid` never reads, and the one it does read, `domain`, is now filled correctly instead of by the browser | §11 `exercise/verify-hangup-tenant.cjs` |
| either half alone (call control) | tested with a **victim's** domain and uuid supplied | §9 `exercise/verify-callctl-tenant.cjs` |
| either half alone (transcript) | the same | §08 `exercise/verify-transcript-tenant.cjs` |

All four are in the core gate, which passed (§3c).

**What that does NOT mean.** A carrier with no prover installed stamps an honest
identity that nothing checks. e16 and e18 are additive-fields-only by design, so
they are safe; they are also **inert** until e17 and e19 land. Nobody should read
"Stage 2 deployed" as "cross-company call control is guarded". It is guarded when
the esl half is re-anchored, installed and flipped, and that is three separate
things after this one.

---

## 10. The live-call proofs an auditor runs afterwards

**None has been run. Nothing in this document claims a live result.** These come
from `backend-patches/c1-guard-dist/README.md` §5, and the rule above all of them
is: **run every CONTROL first, before each attack** — a guard that refuses
everybody looks identical to a guard that works, and that failure mode has
already cost this project one deploy.

Use **two disposable companies** and **two handsets**. ALPHA (domain `A`) with
agents **G** and **H** and supervisor **S** over ALPHA's SALES only; BETA (domain
`B`) with agent **X**. A live call up in each, both uuids and both SIP Call-IDs
noted from each company's own live-calls board. **Delete both companies
afterwards. Never change a real customer's role, PIN or credentials to run a
proof.**

**A0 first, every time — prove the bytes are the ones you shipped.** `md5sum` both
live files against the post-apply md5s the patchers printed, then
`systemctl show -p ExecMainStartTimestamp esl-manager` against `stat -c %y` on the
file: **the process must be newer than the file.** Timestamps, never pids.

### What can be proved with the socket carrier on and the esl prover absent

| # | do | expect |
|---|---|---|
| **P0** | **CONTROL, before anything is applied.** As **G**: take a call to your phone from the work list; park it; merge two of your own calls; add **H** to that conference | All four work. This is the "before" picture. If any is already broken, it is not this lane |
| **P1** | Apply the socket batch, one `pm2 reload`. Leave every switch unset. Repeat **P0** in full | All four **still** work. This is the outage control, and with no esl half installed it is the main thing Stage 2 can prove |
| **P14** | **CONTROL that is not this guard at all.** As **G**, end your own call with the red button on the web phone | It ends. The web phone uses a SIP BYE (`dialpad-context.tsx`, JsSIP `session.terminate`) and never comes through here. If this breaks, something else did it |
| **S1** | **CONTROL.** Sign in on the real website and make one ordinary call through the web phone | Works, **unchanged**. If this breaks, the credential change has broken user sockets, which it must never do |
| **S2** | **CONTROL.** `pm2 logs socket-api` across the reload | If e22 is in the batch: exactly **one** `[MCM_INTERNAL_SECRET]` line, saying whether the variable is set and naming no value |
| **S4** | Unset `PRIVATE_CALL_SECRET`, restart, repeat **S1**, then put it back | The ordinary call **still works**, and the log carries the loud not-set line. This is the proof that a missing variable disables the credential, not the product |
| **R5** | **CONTROL.** The AI receptionist warm-transfers a real ALPHA call — the one live caller of `POST /api/v1/transfer-call` | It still transfers. If e26 is in the batch and this fails, e26 broke the only caller there is |
| **R1/R2/R3** | **CONTROL first** (ALPHA hangs up its own call, and it ends). Then, on 181 over loopback with **no Authorization header**, POST `/api/v1/transfer-call` naming BETA's domain and BETA's live call uuid; then the same from a container on the docker bridge | **BETA's call must NOT move**, both times. One `relay-tenant` / `no-acting-for-domain` line each. A peer address is a location, not a credential |
| | **and the negative control for the whole exercise** | With the switches unset, an attack that already refuses means something **other** than this guard is refusing, and nothing else can be read |

### What CANNOT be proved until the esl half is re-anchored

**P4–P13, B1–B5, A1–A5 and C — every cross-company refusal, and the CDR rows.**
Those live in esl-manager. With `e15`, `e17` and `e19` blocked, the pair that
matters — **B1**, where **S** of company A sends `call-hangup` with **X**'s uuid
from company B — will still **end X's call**, and that is the defect, unfixed.

**B3 (audit D-A1) is the one to hold the line on.** Same browser, same session:
`{uuid: <A's own live call>, b_leg_uuid: <B's live call>}` must end A's call and
leave **B's alive**, in report and enforce alike, because it is closed by
derivation and not by a switch. The README is explicit: *until B3 passes on the
live system, no hang-up row may be marked CONFIRMED.* Stage 2 as it stands cannot
run it.

**CDR, when the esl half does land:** a row for each real call with its true
duration, and a refused hang-up writes **no** CDR of its own, because no call
ended.

---

## 11. READY / BLOCKED, per Stage 2 step · tip `4c20a6d9`

| ORDER | rung | service | state |
|---|---|---|---|
| 8 | e09 socket monitor scope | socket-api | **READY** — pin re-cut, anchors all match, ladder green, gate 0, dry run 0 |
| 14 | e14 V2 socket hangup identity | socket-api | **READY** |
| 21 | e16 socket callctl identity | socket-api | **READY**, and **inert** until e17 lands |
| 27 | e18 socket transcript identity | socket-api | **READY**, and **inert** until e19 lands |
| 32 | e21 socket internal call auth | socket-api | **BLOCKED on e20** — the sender is not live on default-api (§7.1). READY the moment it is |
| 36 | e22 socket internal secret source | socket-api | **BLOCKED on step 35**, and step 35's published verification is wrong (§8.2). An owner decision, §8.3 |
| 37 | e23 socket transcribe login | socket-api | **BLOCKED behind e22**, by pin |
| 37a | e26 socket relay field allowlist | socket-api | **BLOCKED behind e22**, by pin. This is the D-R3 fix — record it as deferred, not shipped |
| 37b | e27 socket internal gate fail closed | socket-api | **BLOCKED behind e22**, by pin |
| 37c | e30 socket transcribe login removed | socket-api | **BLOCKED behind e22**, by pin |
| 11 | e10 esl monitor reach | esl-manager | **READY** — pin re-cut, all ten anchors match, gate 0, dry run 0 |
| 15 | e15 V2 esl hangup tenant | esl-manager | **BLOCKED — ANCHOR BREAK.** Needs the package's author, not a pin. §0 |
| 22 | e17 esl callctl tenant | esl-manager | **BLOCKED behind e15** |
| 28 | e19 esl transcript tenant | esl-manager | **BLOCKED behind e15** |
| — | `contact-center-authz/patch_socket_monitor_authz.py` | socket-api | **NOT IN THIS RE-CUT.** Unpinned, and RC2 puts it between e14 and e16. Running it invalidates every hash from e16 down (§5c) |
| — | steps 9, 10, 12, 13, 16–20, 23–26, 29, 31, 33–35, 38–41 | — | **operator steps, none of them Stage 2's to run.** Watch days and switch flips. Every switch stays unset (§7.4) |

**Three things that are NOT Stage 2's, and must not be done by this lane:** e20
and e24 on `default-api`, and e25 on `tenant-api`. They are Step 4 in RC2 but
they are Stage 1's services, and one deployer per service.

---

## 12. What this document does NOT claim

- **Nothing was installed, restarted, migrated or backfilled on any host.** A
  patch on disk is not a patch in a running process, and there is no patch on
  disk on 181 either.
- **No live call was made and no SIP trace taken.** Every proof here is bytes,
  exit codes and module loads. §10 is what somebody else must run afterwards.
- **`esl-manager`'s running bytes cannot be settled** to better than a second,
  so this document does not say whether the 11:40 file is the one in memory.
- **The two files will move again.** They moved on 21 Sep at 14:03 and again on
  22 Sep at 11:40, by a lane that is not this one. Re-read before the first
  `--apply`, and treat §0's md5s as a photograph.
- **A green module-load gate is not a working service.** It says requiring the
  patched bundle does not throw, which is what a reload does first, and no more.
- **`e17` and `e19` are recorded as blocked behind `e15`, not as independently
  broken.** That cannot be known until e15 is re-anchored.

Status of this work: **CLAIMED**. It has not been audited, and Stage 2 has not
been deployed.
