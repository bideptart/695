# Build — security fixes (P0-5, B-NEW-3, B-NEW-4, CC-5, Q-1, Q-2)

Security Engineer. Started 19 September 2026; **P0-5 and CC-5 rewritten as dist
patches on 20 September 2026.**

Three of the five are deployed (Q-2, B-NEW-3, B-NEW-4). The other two were
undeployable because they existed only as source diffs, and building either from
source would have shipped another builder's unfinished work. Both are now dist
patches. **Neither is applied. Nothing in this document has been deployed today.**

Freshness cutoff: 2026-09-20 03:30 UTC. Every live figure below names its host.
`142.93.121.121` was **not** contacted — it is retired.

Patch bundles: `docs/security-fixes-20260919/` (the original diffs) and
`docs/security-fixes-20260920/` (the two dist patch sets, plus corrected twins).

**Two claims in the 19 Sep version of this document were wrong and are corrected
below.** Both were caught by reading the live bytes and the live sockets rather
than trusting the earlier note:

1. *"port 3005 binds loopback."* It does not. `ss -lntp` on 181 shows `*:3005`.
   Only the firewall keeps it off the internet, and that firewall is six days old.
2. *"CC-5 is redundant noise today, a real bypass the day the port is exposed."*
   The second half is wrong. Every route that uses `RequireAdmin` mounts `Auth`
   in front, and `Auth` builds `req.user.role` **from the very header the
   fallback read**. It was dead code, not a latent bypass. And it has not been in
   the live bundle since 9 September 2026 — there is nothing to deploy.

---

## Hosts and how each was proved the right one

| Name | Address | Used for | Proof |
|---|---|---|---|
| **215** | `134.119.214.215` | This repo; all backend source in `/home/ucaas/UCAAS/mcm-repos/` | `hostname -I` in session = 215 |
| **181** | `104.194.8.181` | Everything that runs: APIs, MySQL, nginx, FreeSWITCH | `ssh root@104.194.8.181 hostname` → `reliablesite`, up 14 days |
| public | `api2.mycountrymobile.com` | The live API edge | Live HTTPS probes below |

**Running `default-api` is its own file.** pid 1540883, started 2026-09-19 07:54:08;
cwd `/var/www/prod/default-api`; loads `.env` from that cwd (proven: the process
env has `PATH` but the app reads `.env` via `dotenv.config()` in
`AuthMiddleware.js`, `MediaApiService.js`, etc.). `.env` holds
`PERMISSION_ENFORCE=enforce` (line 104), `COMPANY_POLICY_LOCK=enforce` (74),
`ADMIN_SCOPE_ENFORCE=report` (113).

**Control discipline.** Every "N hits / 0 hits" below carries a known-present and a
known-absent control (`AuthMiddleware` present, `zzznotamarker` absent), `.bak`/
`.candidate` excluded from every live-bundle count.

**Disposable accounts.** Every minted-token proof used throwaway users created in an
existing **test** company ("Unified Testing 76545", `2e50ce23-…c8a3`, plan ACTIVE)
and deleted immediately after. No real customer's credentials, PIN, role or data was
touched. Post-run check: `zzsecproof-*`/`zzq2proof-*` users and roles = **0**; the
company still holds its 1 real user (cleanup control passed).

---

## Summary

| Item | What is true today | State of the fix |
|---|---|---|
| **P0-5** | Recording audio **is** authorised server-side at default-api (PROVEN: attack 403, control 302). media-api itself carries **no identity at all** and its only gate is the **client-supplied `Host` header**. RE-PROVED 20 Sep from a **non-loopback** source on 181: `Host: localhost` → **200 + a presigned Wasabi URL**; `Host: evil.example` → 403. It binds `*:3005`, and the firewall that keeps the internet out **permits 172.16/12**, where this box's docker bridges and two third-party containers live. | **Dist patch ready** (`docs/security-fixes-20260920/media-api/`). Gate reads the real TCP peer; **loopback only**, deliberately narrowed from my earlier draft. Idempotency, decoded-module `node --check`, an 18-case behavioural table over real sockets and a proven rollback. **Not applied.** |
| **B-NEW-4** | The permission gate holds **only** because `PERMISSION_ENFORCE=enforce` is in `.env`; the code default is fail-**open**. PROVEN enforced (attack 403 + permission key, control 302) and PROVEN the default is unsafe. **Reading the compiled call sites changed the fix:** `permissionMode` is shared with `PLAN_ENFORCE`, which is **not set** — flipping it would have made PlanEntitlementGuard refuse real customer traffic. | **Dist patch**, narrowed to the two `PERMISSION_ENFORCE` reads in `PermissionGuard.js`. Idempotency, `node --check` and a 12-case table proven. **Not applied.** |
| **B-NEW-3** | `/api/media/direct/` admits the switch's world-readable secret for `recording`, `voicemail`, `mms` and every other type — PROVEN live (admitted vs 401 controls). | **Dist patch**: secret scoped to **`greeting`/`prompt` only**. `voicemail` is now **excluded** (it holds caller-left audio) — a correction to my earlier draft. Idempotency, `node --check` and a 14-case table proven. **Not applied.** |
| **CC-5** | **ALREADY CLOSED IN PRODUCTION, and has been since 9 September 2026.** The live bundle's `RequireAdmin` reads only `req.user?.role`; `x-user-role` appears **once** in the whole 1.75 MB bundle, in `Auth.ts` (control: `RequireAdmin` = 16). Port 3008 is still unreachable from outside 181. And even with the fallback it was **not** a bypass: `Auth` sits in front of all three routes and sets `req.user.role` from that same header. | **Nothing to deploy.** A dist patcher exists and reports **NOT NEEDED** against today's bytes; its real value is the **regression guard**, because the source on 215 still carries the fallback and a rebuild would put it back. **Not applied — there is nothing to apply.** |
| **Q-1** | Billing has no server-side permission check — same shape as the pre-fix P0-5. Owner-**deferred**. | Not built (deferred). Noted; needs an owner decision to lift the deferral. |
| **Q-2** | The live `/api/logout` takes `user_uuid` from the request **body with no privilege gate** — any signed-in user can end any colleague's sessions, and a company ADMIN can end sessions cross-company. PROVEN by code read on the running file (the Aug fix marker `isPrivileged` = **0** files live; control `logOutUser` = 2). The exploit itself was **not** fired (destructive; the gate is being closed instead). | **Deferral LIFTED.** Fixed **properly for the route production actually uses**: an idempotent **dist patch** (`backend-patches/default-api/patch_logout_privilege_gate.py`) + apply/rollback/verify scripts, with the source diff kept as the twin. Idempotency, `node --check` and a 13-case decision table all proven. **Not applied.** |

**Deployed and verified (19 Sep):** Q-2 (LIVE VERIFIED, `7c8d8424` → `52f2989a`),
B-NEW-3 (one control SKIPPED — a real greeting still needs hearing), B-NEW-4
(LIVE VERIFIED).

**Exploitable from the public internet today:** none of these.

**Exploitable by anything already running on 181, today, with no credential:**
**P0-5's media-api layer.** Any process on that box — including the two
`floatchat-git-*` containers on the 172.18 docker bridge, which the firewall
permits — can `GET http://<any-local-addr>:3005/api/v1/<company>/recording/<file>`
with `Host: localhost` and receive a presigned Wasabi URL to that company's call
audio. No token, no permission check, no company scoping. Proved on 20 Sep with a
control. That is not a feature gap; it is a live no-credential path to customer
recordings, narrower than the board's original wording but real.

**CC-5 needs no deploy at all.** It was closed ten days before I filed it as open.

**Needs an owner decision:** approval to apply + reload **P0-5**; and lifting the
deferral on **Q-1** (billing still has no server-side permission check).

---

## P0-5 — media-api serves any company's audio to anything on the box

**Dist patch ready. NOT APPLIED. Rewritten 20 Sep 2026 from the compiled bytes.**

### What is already true, and stays true
`default-api` **does** authorise recordings server-side. Unchanged from 19 Sep and
re-stated here so nobody reads the below as "recordings are wide open":
`GET /api/media/:uuid/:type/:file_name` is gated by `auth` +
`RequirePermission("reports.action.call_recording_listen", { when: type==="recording" })`
+ a company-ownership check — PROVEN attack **403** / control **302**, plus a
cross-company 403 and a `type=profile` 302. `tenant-api`'s `RecordingAccessFilter.js`
guards the list side. **This patch does not touch any of that.**

### The exposure — re-proved on 181 on 20 Sep, with a control
`media-api` is the service that actually presigns the object out of Wasabi. It
carries **no identity**: `default-api` calls it over loopback with no
`Authorization` header (`dist/services/MediaApiService.js` line 89 builds
`http://localhost:${process.env.MEDIA_PORT}/api/v1/${endpoint}` and attaches
none). Its only gate is `InternalServerCall`, installed globally with
`app.use()`, and it reads `req.hostname` — the **client-supplied Host header**.

Run on 181, **using a made-up company and file name so no customer audio was
touched** (`MediaRepository.getPresignedUrl` never checks the object exists — it
just signs the key — so a made-up key still returns 200 when the gate admits,
which makes it a clean discriminator that leaks nothing):

| | Source address | Host header | Result |
|---|---|---|---|
| **ATTACK** | `104.194.8.181` (public iface) | `localhost` | **200 + presigned Wasabi URL** |
| **ATTACK** | `172.17.0.1` (docker0) | `localhost` | **200 + presigned Wasabi URL** |
| **ATTACK** | `172.18.0.1` (floatchat bridge) | `10.0.20.7` | **200 + presigned Wasabi URL** |
| **CONTROL** | `104.194.8.181` | `evil.example` | **403** — so the gate works, and what it gates on is the header |
| **CONTROL** | loopback | `localhost` | 200 — the legitimate caller |

### Who can reach it — and this is where my 19 Sep note was wrong
I wrote "port 3005 binds loopback". **It does not.** `ss -lntp` on 181 shows
`*:3005`. The only thing keeping the internet out is the iptables chain
`MCM-APP-PORTS`, and that chain **RETURNs (permits) `172.16.0.0/12`** as well as
`127/8`, `104.194.8.181/32` and anything on `lo`.

| Can reach media-api today | Evidence |
|---|---|
| The public internet | **No.** TCP connect from 215 (`134.119.214.215`) to `104.194.8.181:3005` hangs the full 8 s; control `181:443` connects in **166 ms**. `nginx -T` on 181: `proxy_pass :3005` = **0**, control `:3000` = **4** |
| Any process on 181, as any user | **Yes** — proved above |
| The two `floatchat-git-*` containers on `172.18.0.2/.3` | **Yes** — they are inside the permitted `172.16/12` |
| FreeSWITCH / LiveKit | They are on the docker `host` network, so they would reach it as loopback |

**And the firewall is six days old.** `/etc/iptables/rules.v4` and its backups
date from **14 September 2026**. media-api's own request log shows internet
vulnerability scanners hitting this port — `/api/session/properties`, `/_next`,
`/api` — on 10, 11, 12, 13 and 14 September, and **none after**. For at least
those five days the only thing between the public internet and every customer's
call recordings was the Host header. Those scanners were refused **403** only
because they sent their real Host. One `Host: localhost` and they were in.

So: not an internet hole today, but a **no-credential path to any company's call
audio for anything already on the box**, standing behind a firewall rule that did
not exist a week ago.

### The compiled shape — this is what changed the patch
`media-api`'s `dist` is **not** per-file `tsc` output like `default-api`'s. It is a
single webpack bundle, `dist/src/index.js` (44,691 bytes, md5
`2deaa39dfb28631088dcd57777c08eb8`, mtime 2026-08-13 10:40:08), and every module
body sits **inside a JavaScript string passed to `eval()`**:

```
eval("{\nObject.defineProperty(exports, ...\nconst InternalServerCall = (req, res, next) => {\n    const allowedHost = \"localhost\";\n ...");
```

Two consequences, both handled explicitly:

1. **The bytes to match are escaped.** A newline is the two characters `\n`, a
   quote is `\"`. The patcher encodes its anchors the same way webpack did, and
   **proves the encoder** by requiring the encoded old text to appear exactly
   once in the live file. It does.
2. **`node --check` on the bundle does not parse inside `eval()`.** It will happily
   say "syntax ok" on a module the patch has turned into garbage. So the patcher
   takes `--emit-module <path>` and writes the **decoded** module out, and the
   apply script `node --check`s that as well as the bundle. Checking only the
   bundle would be a false pass — this is the webpack-bundle equivalent of the
   `__awaiter`/`_super.sendError.call` lesson from Q-2.

### The fix — loopback only, and that narrowing is the decision
Read `req.socket.remoteAddress`, the real TCP peer, which the client cannot
forge. `X-Forwarded-For` is deliberately **not** consulted: nothing proxies
media-api, so believing a forwarding header would re-open the same hole in a new
spelling.

**My 19 Sep source draft also admitted 10/8, 172.16/12 and 192.168/16. That was
wrong and is corrected here.** `172.16/12` is exactly where the callers that can
actually reach this port today live. Admitting it would have closed the case the
firewall already closes and left open the case it does not.

The evidence that loopback-only breaks nothing, **with its control**:

- Twelve days of media-api's own request log (2026-09-09 … 2026-09-20, ~41,000
  requests) contain exactly two Host values on requests that **succeeded**:
  `localhost:3005` and `127.0.0.1:3005`. Every other Host value in those logs
  (`104.194.8.181:3005`, `104.194.8.181`, `evil.example`, `10.0.20.1`,
  `10.0.20.7`, `localhost`) was a scanner or a deliberate probe, and **every one
  was already answered 403**. That is the control: the log distinguishes admitted
  from refused, and no refused request was ever a real caller.
- Both known callers are configured for loopback: `default-api`'s
  `MediaApiService.js` (above) and `chat-api`'s `.env`
  (`MEDIA_API_URL=http://localhost:3005/api/v1`).

**What that evidence does NOT prove**, stated rather than glossed: a Host header
of `localhost:3005` does not by itself prove the peer was loopback. A 90-second
live sample of `ss` on 181 caught **zero** established connections to 3005 (they
are too short-lived), so that sample is not evidence either way and is not
offered as any. The refusal logging below exists precisely because of that gap.

**Refusal logging.** Every refused peer is printed once per 10 minutes as
`MCM_MEDIA_PEER_GATE_V1 refused peer=<ip> host=<Host> url=<path>`, capped at 256
tracked peers. If a real caller is being caught by this patch it shows up in
`pm2 logs media-api` within seconds of the reload, instead of as a silent failure
inside somebody's phone call.

**A side benefit worth naming.** Today's gate refuses a loopback caller whose Host
is `127.0.0.1:3005` — `req.hostname` is then `127.0.0.1`, which matches neither
`localhost` nor the `10.0.x` prefixes. So if anyone ever repointed `MEDIA_PORT`'s
URL at `127.0.0.1` instead of `localhost`, media serving would break for a reason
nobody would guess. The peer gate removes that trap. Proved as the two rows
marked `widened` in the table below.

| File | Role |
|---|---|
| `docs/security-fixes-20260920/media-api/patch_media_internal_peer_gate.py` | the patcher |
| `docs/security-fixes-20260920/media-api/apply-media-internal-peer-gate.sh` | **dry run by default**; `--apply`; `--reload` separate |
| `docs/security-fixes-20260920/media-api/rollback-media-internal-peer-gate.sh` | restore + optional reload, dry run by default |
| `docs/security-fixes-20260920/media-api/tests/media-internal-peer-gate.table.test.cjs` | behavioural table over real sockets |
| `docs/security-fixes-20260920/media-api/tests/verify-media-internal-peer-gate.sh` | post-deploy attack-plus-control |
| `docs/security-fixes-20260920/p05-media-api-InternalServerCall.diff` | **source twin**, loopback-only form |

**Where these files should live, and why they do not.** They belong at
`backend-patches/media-api/`. `backend-patches/` on 215 is root-owned and `ucaas`
cannot create a directory in it (`mkdir` → Permission denied; `ucaas` is not in
sudoers on 215). Recorded rather than forced. Someone with root should
`mkdir -p backend-patches/media-api && chown -R ucaas:ucaas backend-patches/media-api`
and then `git mv` them across.

### Proven, not claimed
Against a copy byte-identical to 181 (`2deaa39dfb28631088dcd57777c08eb8`);
**production was never written to**.

```
--check          -> "the patch fits. Nothing written."      md5 unchanged 2deaa39d…
first run        -> backup index.js.bak-peergate-20260920-031401
                    PATCHED. new md5 e7e1328c07fac3151d911d1a3e66fa13
node --check     -> decoded module OK, and the bundle OK
second run       -> "ALREADY APPLIED (marker MCM_MEDIA_PEER_GATE_V1 present)"
                    md5 unchanged e7e1328c…      <- byte identical
backups written  -> 1 (the second run adds none)
```

Negative controls — each **ABORTs, exit 1, writes nothing, leaves no backup**:

| Control | Result |
|---|---|
| `allowedHost` value changed (drifted bundle) | `ABORT: expected the vulnerable gate exactly once, found 0` |
| the module's export renamed | `ABORT: 'exports["default"] = InternalServerCall;' not found` |
| the vulnerable gate duplicated | `ABORT: expected the vulnerable gate exactly once, found 2` |
| **positive control** — untouched copy | `the patch fits` (exit 0) |

**Dry run against the real file on 181, 20 Sep 03:26 UTC:** "the vulnerable gate
was found exactly once … the patch fits. Nothing written." Decoded module
`node --check` OK. Live md5 unchanged.

### The behavioural table — real sockets, not a mock
`tests/media-internal-peer-gate.table.test.cjs` does **not** re-type the gate. It
lifts the real compiled middleware out of the bundle, mounts it on a real HTTP
server bound dual-stack, and drives it over real TCP from real source addresses.
That matters: a mocked `req` is exactly how you would accidentally prove that a
gate reading `req.socket.remoteAddress` works when the deployed express never
populates it.

**9 passed / 0 failed** on the patched bundle, **9 passed / 0 failed** on the
unpatched one, run on 215:

| Peer | Host | patched | unpatched |
|---|---|---|---|
| `127.0.0.1` | `localhost` | 200 | 200 |
| `127.0.0.1` | `127.0.0.1:3005` | 200 | **403** (widened — see above) |
| `127.0.0.1` | `evil.example` | 200 | 403 (widened) |
| `::1` | `localhost` | 200 | 200 |
| `134.119.214.215` | `localhost` | **403** | **200 ← the hole** |
| `134.119.214.215` | `localhost:5173` | **403** | **200 ← the hole** |
| `134.119.214.215` | `10.0.20.7` | **403** | **200 ← the hole** |
| `134.119.214.215` | `10.0.10.4` | **403** | **200 ← the hole** |
| `134.119.214.215` | `evil.example` | 403 | 403 (control — unchanged) |

**It discriminates:** all **4 of 4** hole rows are admitted by the old gate, so a
pass on the patched bundle means the patch did something. The script refuses to
report success if the discrimination run is skipped or if the machine has no
non-loopback interface, and says plainly that a skip is not a pass. It prints
whether it used a real express or the two-method shim.

### Rollback — proven, not described
`rollback-media-internal-peer-gate.sh` restores the newest `.bak-peergate-*`,
runs `node --check`, and proves the undo by marker count → **0** with the control
`exports["default"] = InternalServerCall;` still present at **1**. Rehearsed on
215: patched `e7e1328c` → restored, md5 back to `2deaa39d`, **byte-identical to
181**. One file, one contiguous block, no schema change, no migration.

### Attack-plus-control to run AFTER deploy
`tests/verify-media-internal-peer-gate.sh`. It **refuses to run** unless the
marker is in the live bundle and the process start time is newer than the file
mtime.

**The middleware in front of what is tested, named rather than assumed** —
`cors → hpp → helmet → express.json → express.urlencoded → express.static →
Logger → InternalServerCall → router`. The gate is `app.use()`, i.e. **before
routing**, so it runs ahead of every Joi validator in the service. That is what
makes the discriminator clean, and it means the 422-at-the-validator trap that
broke the first Q-2 verification run **cannot** happen here. Assertions are on
**body shape** as well as status: a 403 that does not carry `"Access forbidden"`
is not this gate refusing.

| | Check | Must be |
|---|---|---|
| **ATTACK** | peer `104.194.8.181` / `172.17.0.1` / `172.18.0.1`, Host `localhost` or `10.0.20.7` | **403** carrying `Access forbidden` |
| **CONTROL** | loopback, Host `localhost` / `localhost:3005` / `127.0.0.1:3005` | **not 403** — the real caller still gets through |
| **STRONGEST CONTROL** | a **real** greeting or prompt key, harvested from media-api's own log, fetched over loopback | **200 with a signed URL**, asserted by shape. The URL itself is never printed |
| **CONTROL** | media-api's 200-count today vs yesterday | non-zero — real traffic still flowing |
| **CONTROL** | `MCM_MEDIA_PEER_GATE_V1 refused` lines in `pm2 logs` | no `127.x` or `::1` peers. If one appears, the gate is refusing the real caller — **roll back** |
| **CONTROL** | default-api's own recording attack-plus-control | unchanged 403 / 302 — not automated, it needs disposable accounts |

**If no real greeting or prompt key is found in the log the script prints SKIP and
says plainly it is not a pass** — and that before anyone calls this CONFIRMED,
somebody must place a test IVR call and **hear** the menu greeting play. Breaking
call audio to close a gate is the failure mode this control exists to catch, and
a status code cannot see it. (A real greeting key almost certainly will be found:
the log shows 44 greeting fetches on 19 Sep, all answered 200.)

### A secondary finding, filed not chased
`/var/www/prod/media-api/logs/requests-*.log` records **full presigned Wasabi
URLs**, recordings included, and the files are `-rw-r--r--` (11 signed URLs in
today's log; control `zzznotamarker` = 0). Those URLs are valid for an hour and
need no other credential. There are no interactive local accounts on 181
(`uid >= 1000` → none), so today only `root` and `www-data` can read them — but
`www-data` is what **all twenty-odd node services** run as, so a compromise of any
one of them yields every other company's recording links. Worth a board row of its
own; it is not part of this patch.

---

## B-NEW-4 — the permission default must fail closed

**Dist patch ready. NOT APPLIED.**

### The exposure
`dist/helpers/permissionTree.js` (live, md5 `a0da268b55075944c5b134a7b1d4bd13`):
```js
function permissionMode(raw) {
    return String(raw ?? "").trim().toLowerCase() === "enforce" ? "enforce" : "report";
}
```
Unset, empty, or any typo ⇒ **report** — log and allow. Every authorisation decision
on this platform holds up only because one line, `PERMISSION_ENFORCE=enforce`, is
present in `/var/www/prod/default-api/.env` (line 104). Lose it in a bad deploy, a
rebuilt box or a restored backup and authorisation silently degrades to logging,
platform-wide, with no error. A security control must fail **closed**.

Enforcement is real today — PROVEN by the same attack-plus-control as P0-5 (attack
**403** carrying `"permission":"reports.action.call_recording_listen"`, control **302**).

### Reading the compiled call sites changed the fix — this is the important part
My earlier source diff flipped the default inside `permissionMode` itself. **That was
wrong and would have caused a customer-facing outage.** `permissionMode` is a *shared*
helper read by five call sites across **three** env vars:

| Call site | Env var | Set in the live `.env`? |
|---|---|---|
| `PermissionGuard.js:123` (tree decision) | `PERMISSION_ENFORCE` | `enforce` |
| `PermissionGuard.js:187` (`RequireInScope` fallback) | `PERMISSION_ENFORCE` | `enforce` |
| `PermissionGuard.js:67` (`scopeMode`) | `ADMIN_SCOPE_ENFORCE` | `report` |
| `ScopeListFilter.js:52` | `ADMIN_SCOPE_ENFORCE` | `report` |
| `PlanEntitlementGuard.js:100` | **`PLAN_ENFORCE`** | **NOT SET** |

Control for that last row: `JWT_SECRET` present = 1, a bogus key = 0, so the read works.
Flipping the shared default would have flipped `PLAN_ENFORCE` from report to enforce, and
`PlanEntitlementGuard` would have begun answering **403 to every request whose plan tree
does not grant the route's module key** — a platform-wide outage shipped as a side effect
of a security hardening. The source-diff route would have hidden this; reading the
compiled callers is what caught it.

### The fix — narrow, and deliberately so
Leave `permissionMode` untouched. Add a strict reader **local to `PermissionGuard.js`**
and use it for the two `PERMISSION_ENFORCE` reads only:
```js
const mcmPermissionModeStrict = (raw) =>
    String(raw ?? "").trim().toLowerCase() === "report" ? "report" : "enforce";
```
`PLAN_ENFORCE` and `ADMIN_SCOPE_ENFORCE` keep their current semantics. Per-route
`options.mode` shadows (`mcmShadow`, the noisy campaign/did routes) are evaluated first
and are unaffected — the 897 live "would have refused" lines keep coming. The patcher
*asserts* it did not touch the other two env vars' call sites and aborts if it did.

| File | Role |
|---|---|
| `backend-patches/default-api/patch_permission_failclosed.py` | the patcher |
| `backend-patches/default-api/apply-permission-failclosed.sh` | dry run by default; `--apply`; `--reload` separate |
| `backend-patches/default-api/rollback-permission-failclosed.sh` | restore + optional reload |
| `backend-patches/default-api/tests/verify-permission-failclosed.sh` | post-deploy attack-plus-control |
| `backend-patches/default-api/tests/permission-failclosed.logic.test.cjs` | 12-case table |
| `docs/security-fixes-20260919/bnew4-default-api-PermissionGuard.diff` | **source twin** (rewritten to the guard-local form; the old `permissionTree` twin was deleted) |

### Proven, not claimed
Against a copy byte-identical to 181 (`203ffaddb325876c5ff6607d2506eef9`); production
never written to:
```
--check          -> "the patch fits. Nothing written."   md5 unchanged
first run        -> backup .bak-failclosed-<stamp>;  md5 -> ad7734faa4d653f00c0c49e30d3b0f13
node --check     -> OK
second run       -> "ALREADY APPLIED"; md5 byte-identical;  backups still 1
```
Negative controls, each **exit 1, nothing written, no backup**: require line altered
(`found 0`); an extra `PERMISSION_ENFORCE` read injected (`expected 2 … found 3`).
Positive control: untouched copy → "the patch fits", exit 0.

Behaviour, 12 cases, **12 passed / 0 failed** — and the key line: for `"enforce"`, the
value the live `.env` actually holds, old and new are **identical**, so the change is
**provably a no-op today**. They diverge in 7 of 12 cases, every one of them a missing
or malformed value (`undefined`, `null`, `""`, `enforcee`, `enfoce`, `true`, `0`) — each
was fail-**open**, now fail-**closed**. Explicit `report` still reports.

### Rollback
`bash backend-patches/default-api/rollback-permission-failclosed.sh [--reload]` — restores
the newest `.bak-failclosed-*`, `node --check`, and proves the undo by marker count → 0
with a control symbol still present. One file, one inserted block.

### Attack-plus-control to run AFTER deploy
`tests/verify-permission-failclosed.sh`. It states plainly what it can and cannot prove:
unsetting `PERMISSION_ENFORCE` on production to demonstrate fail-closed would *be* the
outage the patch prevents, so it does not. Instead:

| | Check | Must be |
|---|---|---|
| **CONTROL** | role tree **grants** the key → recording route | **302** — ordinary authorised traffic still succeeds (the no-op-today control) |
| **ATTACK** | role tree **refuses** the key | **403 carrying `"permission":"reports.action.call_recording_listen"`** — asserted by *body shape*, so a refusal from another layer cannot read as a pass |
| CONTROL | no token | 401 (from `AuthMiddleware`, not the guard) |
| CONTROL | refusing role, `type=profile` (guard's `when()` false) | 302 — untouched |
| **CONTROL** | `planGuard: refused` count in the live log | **still 0** — if it jumps, the plan guard started refusing and you roll back |
| **PROOF** | extract `mcmPermissionModeStrict` from the **deployed** file and call it | `undefined`/`""`/typo → `enforce`; `report` → `report`. No env change, no restart |

That extraction is smoke-tested both ways: it passes on patched bytes and **fails loudly
on unpatched bytes**, so it cannot silently pass against an unpatched file.

---

## B-NEW-3 — scope the switch secret away from `recording`

**Dist patch ready. NOT APPLIED.**

### The exposure — PROVED live
`dist/routers/mediaRoute.js` (live, md5 `3e3d0a7feb06930b20334e469a13d27d`)
`directTypeGuard` lets `fax`/`video_recording` through uncredentialed by design, and for
**every other type** accepts `Authorization: Bearer <PRIVATE_CALL_SECRET>` — `recording`
included. That secret is one static string in world-readable files on the switch host
(`/opt/fs-configuration-manager/.env` and `/opt/esl-manager/.env` are both `-rw-r--r--`,
and it is embedded in two binaries).

Attack-plus-control against api2 — the 404s mean the guard **admitted** the request and
it reached storage:
```
ATTACK  secret + type=recording   -> 404  (admitted)
ATTACK  secret + type=voicemail   -> 404  (admitted)
ATTACK  secret + type=mms         -> 404  (admitted)
CONTROL wrong secret + recording  -> 401  (refused — the guard works)
CONTROL no header    + recording  -> 401  (refused)
CONTROL secret + type=greeting    -> 404  (admitted — the legitimate use)
```

### What the switch actually needs — and a correction to my own earlier draft
`fs-configuration-manager` builds exactly **one** `/direct/` URL. Its only such format
string is `%s/direct/%s/greeting/%s`, and the total count of `"/direct/"` strings in that
binary is **1** — that is the control; there is no second caller hiding. IVR prompts are
**not** fetched here at all: the switch plays them from `/etc/freeswitch/sounds/...`.
`voicemail-process.py` does touch the media API, but via `POST /api/media/direct/upload/url`
with `type: "recording"` — the *upload* route, guarded by `PrivateCallAuth`, which this
patch does not touch.

**My earlier prepared diff allowed `greeting`/`prompt`/`voicemail`. That was wrong and is
corrected here.** The `voicemail` type holds audio a **caller left** — customer content of
the same sensitivity as a recording. Nothing fetches it through this route, so allowing it
would have re-opened the very leak this patch exists to close, one type to the left.

So: **`greeting` and `prompt` only.** `prompt` is kept because it is the same sensitivity
class as `greeting` — audio played to anyone who dials in — and costs nothing; dropping it
is a one-word edit if a reviewer wants it tighter. Every other type, `recording` and
`voicemail` included, is refused **401 even with a valid secret**. `fax` and
`video_recording` keep their existing public access untouched.

| File | Role |
|---|---|
| `backend-patches/default-api/patch_direct_media_secret_scope.py` | the patcher |
| `backend-patches/default-api/apply-direct-media-secret-scope.sh` | dry run by default; `--apply`; `--reload` separate |
| `backend-patches/default-api/rollback-direct-media-secret-scope.sh` | restore + optional reload |
| `backend-patches/default-api/tests/verify-direct-media-secret-scope.sh` | post-deploy attack-plus-control |
| `backend-patches/default-api/tests/direct-media-secret-scope.table.test.cjs` | 14-case table |
| `docs/security-fixes-20260919/bnew3-default-api-mediaRoute.diff` | **source twin** (allowlist corrected to match) |

### Proven, not claimed
Against a copy byte-identical to 181; production never written to:
```
--check          -> "both anchors found exactly once; the patch fits. Nothing written."
first run        -> backup .bak-secretscope-<stamp>;  md5 -> 460c4100ae346bbf650509a31f8d818e
node --check     -> OK
second run       -> "ALREADY APPLIED"; md5 byte-identical;  backups still 1
```
Negative controls, each **exit 1, nothing written**: `DIRECT_PUBLIC_TYPES` altered
(`found 0`); `PRIVATE_CALL_SECRET` renamed (required symbol missing). Positive control:
untouched copy → "the patch fits", exit 0. The patcher also asserts the new `const` ends
up **above** its use, so it cannot ship a temporal-dead-zone crash.

Decision table — **14 passed / 0 failed**, run by extracting the **real patched guard out
of the patched file** rather than re-typing it: `greeting`/`prompt` with the secret
admitted; `fax`/`video_recording` uncredentialed admitted; `recording`, `voicemail`, `mms`,
`profile` refused **401 even with a valid secret**; wrong/absent secret refused;
case-trick `RECORDING` refused while `GREETING` is admitted.

**The table discriminates** — run against the *unpatched* bytes, all four attacks come back
`ADMITTED`. So a passing table means the patch did something, not that the test is blind.

### Rollback
`bash backend-patches/default-api/rollback-direct-media-secret-scope.sh [--reload]` —
restores the newest `.bak-secretscope-*`, `node --check`, marker count → 0 with a control
symbol still present.

### Attack-plus-control to run AFTER deploy
`tests/verify-direct-media-secret-scope.sh`. It records the middleware in front of what is
being tested (the Q-2 lesson): this route has **no body validator** — a GET with everything
in the path, with only `AuditTrail` ahead of the guard — so `401` means *the guard refused*
and any other status means *the guard admitted*. That distinction is asserted explicitly
rather than assumed.

| | Check | Must be |
|---|---|---|
| **ATTACK** | valid secret + `recording` / `voicemail` / `mms` / `profile` | **401**, refused by the guard |
| **CONTROL** | valid secret + `greeting` (the switch's only fetch) | **not 401** — a 404 is fine and expected |
| **CONTROL** | valid secret + `prompt` | not 401 |
| **CONTROL** | no credential + `fax` / `video_recording` | not 401 — public by design, untouched |
| **CONTROL** | wrong/absent secret + `greeting` | 401 — the guard still refuses bad credentials |
| **STRONGEST CONTROL** | fetch a **real** greeting object for a test company | **200** with bytes |

If no real greeting row exists the script prints **SKIP, not a pass**, and says that before
this is called CONFIRMED someone must place a test IVR call and hear the menu greeting
play. Breaking call audio to fix a leak is the failure mode here, so the control is
behavioural, not just a status code.

---

## CC-5 — `x-user-role` header fallback in campaign-api

**ALREADY CLOSED IN PRODUCTION. THERE IS NOTHING TO DEPLOY.**
**This is hygiene, not a hole. Do not read a deploy of it as urgent.**

### What I was asked to patch is already gone from the running bundle
Live bundle `/var/www/prod/campaign-api/dist/src/index.js` on **181** (md5
`b3638aed96c30ddef3a8bd8ba9a29397`, 1,750,721 bytes, mtime 2026-09-19 14:58:25;
pm2 pid 2153711 started 14:58:28, newer than the file). Its compiled
`RequireAdmin`:

```js
const RequireAdmin = (req, res, next) => {
    const role = req.user?.role;
    if (role !== "ADMIN") {
        return HttpException_1.HttpException.showErrorMessage(403, "ADMIN role required", res);
    }
    next();
};
```

It even carries a comment saying the header fallback was removed. **Counts, with
their controls, taken from 181 on 20 Sep:** `x-user-role` = **1** (in `Auth.ts`,
and only there); `RequireAdmin` = **16** (positive control — the search works);
`zzznotamarker` = **0** (negative control — the search does not match everything);
`req.user?.role || req.headers` = **0**.

### When it was closed — 9 September 2026, ten days before I filed it as open
Sweeping the 68 `index.js.bak-*` files beside the bundle, `x-user-role` drops from
**2 to 1** between two adjacent backups:

| Backup | mtime | `x-user-role` | `RequireAdmin` reads |
|---|---|---|---|
| `index.js.bak-workday-20260909-143204` | 2026-09-09 **14:26** | **2** | `req.user?.role \|\| req.headers["x-user-role"]` |
| `index.js.bak-scripts-p3p5-20260909-150734` | 2026-09-09 **14:38** | **1** | `req.user?.role` |

Both bodies were decoded and read, not inferred from the count — that is the
control on the sweep. Every backup from 14:38 onward, and the live file, reads
only `req.user?.role`.

### It was never a bypass anyway — and my 19 Sep write-up was wrong about this
I wrote that CC-5 was "a real bypass the day the port is exposed". **That is
wrong.** All three routes that use `RequireAdmin` mount `Auth` in front of it:

```js
this.router.post(`${this.path}active/list`,            Auth, Validator(activeCampaignListValidation,'body'), RequireAdmin, handler);
this.router.post(`${this.path}queue/callbacks/cancel`, Auth, Validator(queueCallbackCancelValidation,"body"), RequireAdmin, handler);
this.router.post(`${this.path}queue/member/state`,     Auth, Validator(memberStateValidation,"body"),        RequireAdmin, handler);
```

(Three routes, not the two in the brief — `queue/callbacks/cancel` uses it too.)
And `Auth` does exactly this:

```js
const role = req.headers["x-user-role"];
if (!tenantDbName || !company_uuid || !user_uuid || !role) return 401 "Missing required headers";
req.user = { company_uuid, user_uuid, role, ... };
```

`req.user.role` **is** the `x-user-role` header. The fallback was dead code
reading the same byte twice; removing it changes no decision for any caller that
can reach the guard. The real trust boundary is, and always was, that only
default-api may set the `x-user-*` headers — which holds because 3008 is not
reachable from outside 181.

### Still not reachable — re-proved today, with a control
Run from **215 (`134.119.214.215`)** against 181 on 20 Sep:

| Port | Result |
|---|---|
| `104.194.8.181:3008` | **BLOCKED** — hangs the full 8 s (firewall DROP) |
| `104.194.8.181:443` | **CONNECTED** in 162 ms — the control, so the test can tell open from blocked |

`nginx -T` on 181: `proxy_pass :3008` = **0**; control `proxy_pass :3000` = **4**.

### Where the hole still lives, and what was built for it
`/home/ucaas/UCAAS/mcm-repos/campaign-api` on 215, branch `feat/outbound-dialer`,
`src/middleware/RequireAdmin.ts:5` — still
`req.user?.role || (req.headers["x-user-role"] as string)`. That file is **not**
one of the 24 uncommitted files in that tree, but the tree belongs to another
builder mid-flight, so **nothing here touches it** (`git status` after this work:
still 24 modified, `RequireAdmin.ts` still clean). **A rebuild of campaign-api
from that branch would silently put the fallback back** — and that rebuild is
also exactly what must not happen, because it would ship 24 files of unfinished
dialer work to customers.

So what is delivered is a **regression guard**, plus a dist patcher that will fix
it if the rebuild ever happens:

| File | Role |
|---|---|
| `backend-patches/campaign-api/patch_require_admin_header_fallback.py` | patcher; reports **NOT NEEDED** on today's bytes |
| `backend-patches/campaign-api/apply-require-admin-header-fallback.sh` | dry run by default; `--apply`; `--reload` separate |
| `backend-patches/campaign-api/rollback-require-admin-header-fallback.sh` | restore + optional reload, dry run by default |
| `backend-patches/campaign-api/tests/require-admin.table.test.cjs` | behavioural table over the real compiled bytes |
| `backend-patches/campaign-api/tests/verify-require-admin-header-fallback.sh` | **the regression guard** — run after any campaign-api deploy |
| `docs/security-fixes-20260920/cc5-campaign-api-RequireAdmin.diff` | **corrected source twin** |

The patcher has four outcomes and only drift is an error: **ALREADY APPLIED**
(marker present), **NOT NEEDED** (already reads only `req.user?.role` — today's
case), **PATCHED**, **ABORT**.

**The source twin is corrected.** My 19 Sep diff wrote
`String(req.user?.role || "").trim().toUpperCase()`. That was wrong: upper-casing
**widens** an authorisation comparison — a role of `admin` would start passing a
gate that refuses it today — and widening a check is not an acceptable side
effect of deleting a duplicate header read. The corrected twin keeps the strict
comparison and is byte-for-byte the form already running on 181, so if the
patcher ever has to run it converges on what production already had. Fold it in
**with** the `feat/outbound-dialer` builder when their branch lands;
`git apply --check` passes against their tree and nothing was applied to it.

### The same webpack-bundle shape as media-api
`campaign-api`'s dist is also a single webpack bundle with every module inside an
`eval("...")` string, so the same two rules apply: anchors are matched in their
**escaped** form (proved by requiring exactly one occurrence), and the patcher
emits the **decoded** module so `node --check` inspects what actually runs rather
than the string that wraps it.

### Proven, not claimed
Against today's live bundle and against the genuinely vulnerable 9 Sep backup —
**production was never written to**:

```
live bundle (b3638aed)  -> "NOT NEEDED - already reads only req.user.role"   nothing written
                           controls printed: x-user-role 1, RequireAdmin 16
9 Sep backup (3c1f174d) -> --check  "the patch fits. Nothing written."   md5 unchanged
                        -> first run  backup .bak-requireadmin-20260920-032157
                                      PATCHED. new md5 3cdb07f62e77dca90ee978860c19c604
                        -> node --check decoded module OK, bundle OK
                        -> second run "ALREADY APPLIED"   md5 byte identical
                        -> backups written: 1
                        -> after patch: x-user-role 1 (control RequireAdmin 4)
rollback rehearsal      -> marker 0, control RequireAdmin still 4, md5 back to 3c1f174d
```

Negative controls, each **ABORT, exit 1, nothing written, no backup**: export
renamed (`ABORT: 'exports.RequireAdmin = RequireAdmin;' not found`); the
vulnerable guard duplicated (`ABORT: expected … exactly once … found vulnerable=2`).
Positive control: untouched vulnerable copy → "the patch fits", exit 0.

### The behavioural table — and the row that proves the honest reading
`tests/require-admin.table.test.cjs` lifts the real compiled `Auth`,
`RequireAdmin` and `HttpException` out of a bundle and chains them the way the
routes chain them. **8 passed / 0 failed** on the live bundle, **8 passed /
0 failed** on the vulnerable one:

| Case | live bundle | with the fallback |
|---|---|---|
| Auth + role `ADMIN` | **200** | 200 |
| Auth + role `AGENT` / `SUB-ADMIN` / `MANAGER` | 403 | 403 |
| Auth + role `admin` (lower case) | 403 | 403 |
| Auth, `x-db-name` missing | 401 (Auth refuses; the guard is never reached) | 401 |
| **No Auth, only `x-user-role: ADMIN`** | **403** | **200 ← the only row that differs** |
| No Auth, no headers | 403 | 403 |

**Only one row differs, and it needs a route with no `Auth` in front. No such
route exists.** That is the whole case for calling this hygiene.

### The regression guard, run live on 20 Sep — 8 passed, 0 failed, 2 skipped
`tests/verify-require-admin-header-fallback.sh`, run from 215 against 181:

| | Check | Result |
|---|---|---|
| CONTROL | the search discriminates (`RequireAdmin` 4 present, `zzznotamarker` 0) | PASS |
| GUARD | `x-user-role` = 1 and the fallback expression = 0 | PASS |
| **ATTACK** | TCP 3008 from 215 | **BLOCKED** (8,005 ms) |
| CONTROL | TCP 443 from 215 | CONNECTED (162 ms) |
| CONTROL | nginx proxies to 3008 | 0, control `:3000` = 4 |
| **ATTACK** | `POST active/list` on loopback with **only** `x-user-role: ADMIN` | **401** `Missing required headers` — Auth refuses first |
| **ATTACK** | `POST queue/member/state` likewise, with a body its Joi schema accepts | **401** |
| CONTROL | an invented route | **404** — so those 401s mean "the route exists", not "no such route" |
| SKIP | a legitimate ADMIN 200 through the real service | **not run — not a pass.** Needs a disposable test account's `x-db-name`/company/user, supplied as env vars. Nothing is hard-coded and no real customer row was used. The behavioural table covers the admit path against the real bytes; a live 200 is stronger and is owed |
| SKIP | a legitimate ADMIN 200 on `queue/member/state` | **deliberately not run.** Success on that route **suspends or restores a real queue member**. Changing a customer's call handling to prove a security check is not an acceptable trade |

**The validators are named, not assumed** — the Q-2 lesson. The chain is
`Auth → Validator(Joi) → RequireAdmin`, so a malformed body dies at **422** and
never reaches the gate. The script sends `{}` to `active/list`
(`paginationSchema.append({})`: every key optional but `.unknown(false)`, so `{}`
is valid and any stray key is 422) and
`{"user_uuid":…,"action":"restore"}` to `queue/member/state`
(`user_uuid` required min 1, `action` one of suspend/restore/remove), and it
reports a 422 as "the body is wrong, not the gate".

---

## Q-1 — billing has no server-side permission check

Owner-**deferred**; not built. Same shape as the pre-fix P0-5: the screen gates
billing actions in the browser, and the API route has no `RequirePermission`. I did not
build a fix (deferral stands) and did not run an attack against real billing data.
**Owner decision needed** to lift the deferral; when lifted it is the same pattern as
P0-5 — an `auth` + `RequirePermission("billing.*")` guard on the billing routes, proven
with a minted attack-plus-control on disposable accounts.

---

## Q-2 — any signed-in user can end a colleague's sessions

**Owner lifted the deferral, 19 Sep 2026. Fixed, DEPLOYED and LIVE VERIFIED the
same day** — see `docs/RELEASE-LOG.md`. The "STILL NOT APPLIED" wording below was
written before that deploy and is left as it stood; the deployed state is the
summary table at the top of this document and the release log, not this line.

### The exposure — PROVED by code read on the running file (attack NOT fired)
`default-api` (live `dist/controllers/AuthController.js`, mtime 2026-09-18 13:30:16,
md5 `7c8d8424cd45908f8160e921f7769386`; running pid 1540883 started 07:54:08, newer than
the file) `logout`:
```
const { type, user_uuid } = req.body;
const normalizedUserUuid = String(user_uuid ?? authUser?.uuid ?? "").trim();
… AuthController.logOutUser(payload)   // whereCond = { user_uuid: normalizedUserUuid }; destroy()
```
`user_uuid` is taken **from the request body with no privilege check**. Any signed-in
user can `POST /api/logout {"user_uuid":"<a colleague>"}` and destroy that person's
sessions; `logOutUser` has **no `company_uuid`** in its `whereCond`, so a company ADMIN
can end sessions for a user in **another company**. Holes #0 and #6 of the 29-Aug audit
(`docs/api-security-audit-2026-08-29.md`), whose fix was written for the **retired**
`142.93.121.121` and never reached 181.

**Control for the absence claim:** the Aug fix marker `isPrivileged` returns **0** files
across the live `dist` (`.bak`/`.candidate` excluded), while `logOutUser` returns **2**
files and `AuthMiddleware` **54** — the searches work; the fix is genuinely not there.

**The exploit was not fired.** It destroys sessions, and the gate is being closed
instead; proving it belongs *after* deploy, which is what the verify script is for.

### Sibling routes — asked and answered, with a control
Only `logout` takes a target identity from the body. In the whole of
`AuthController.js`, `req.body` + `user_uuid` co-occur **twice, both inside the logout
handler** (lines 1367 and 1371). Every other authenticated handler in that controller
derives its target from `req.auth`:

| Handler | Target comes from | Checked |
|---|---|---|
| `changePassword` | `req.auth` → `where: { uuid: user.uuid }` (×2) | scoped to the caller |
| `updateUserSetting` | `req.auth` → `where: { uuid: user?.uuid }` | scoped to the caller |
| `verifySocketToken` | `req.auth` | scoped to the caller |
| `logout` | **`req.body.user_uuid`** | **the hole** |

Control that the search shape works: `RequireAdminRole` is found in **10** router files;
`zzznotamarker` in **0**. So the missing-privilege shape is **isolated to `logout`** —
nothing adjacent is equally open.

### The fix — written for the route production actually uses
A source-only fix protects nobody: production runs the compiled `dist` on 181, and the
source tree sits on `feat/campaign-calling-rules-passthrough` with ~154 uncommitted files
of another builder's campaign work, so building from it would ship their unfinished work.
So the fix follows this project's established dist-patch pattern (the 63 sibling scripts
in `backend-patches/default-api/`):

| File | What it is |
|---|---|
| `backend-patches/default-api/patch_logout_privilege_gate.py` | The idempotent dist patcher |
| `backend-patches/default-api/apply-logout-privilege-gate.sh` | Ships + runs it on 181. Defaults to a **dry run**; `--apply` patches without reloading; `--reload` is a separate explicit flag |
| `backend-patches/default-api/rollback-logout-privilege-gate.sh` | Restores the newest backup, re-checks syntax, optional `--reload` |
| `backend-patches/default-api/tests/verify-logout-privilege-gate.sh` | The post-deploy attack-plus-control |
| `backend-patches/default-api/tests/logout-privilege-gate.logic.test.cjs` | 13-case decision table for the gate |
| `docs/security-fixes-20260919/q2-default-api-AuthController-logout.diff` | **The source twin** |

**The rule installed.** Acting on yourself is always allowed; ending someone else's
sessions requires the resolved system role **ADMIN** (or platform `GLOBAL`); a company
ADMIN may only reach a target **inside their own company**; an unresolvable role is
**refused** (fail closed, matching `RequireAdminRole`). Refusals are **403**
(`sendError(res, msg, null, 403)`), not the default 422.

**Two judgements worth stating.**
1. *ADMIN, not `ADMIN_ROLES`.* Only `role === "ADMIN"` can see another person's device
   rows at all (`UserController.getDeviceSecurities`: `if (role !== "ADMIN") whereCond.user_uuid = uuid;`,
   already company-scoped). MANAGER and SUB-ADMIN never obtain a colleague's session
   uuid, so widening past ADMIN would grant reach the feature itself does not offer.
2. *Resolver, not the free-text column.* My earlier source diff compared
   `authUser.role` as a literal. That was the weaker choice and this supersedes it: the
   dist gate resolves through `RoleResolverService.resolveCaller`, which the platform's
   own `RoleGuard` describes as the rule — "the decision is on the caller's resolved
   system role, never on the free-text `users.role` string". A custom role once *named*
   "ADMIN" is exactly the escalation that resolver exists to stop. The decision table
   below proves it: a caller whose free-text role says `ADMIN` but who resolves to
   `AGENT` is refused. (Live rows today are all clean keys — ADMIN 72, SUB-ADMIN 49,
   AGENT 14, MANAGER 13, no `GLOBAL` — so this is hardening, not a live bypass.)

**The source twin must not be dropped on the builder's tree.** Fold
`q2-default-api-AuthController-logout.diff` in **with** the
`feat/campaign-calling-rules-passthrough` builder when their branch lands, and prefer the
resolver form above when doing so. The dist patch is what protects production meanwhile.

### Idempotency and syntax — shown, not claimed
Run against a copy of the live dist file, byte-identical to 181
(`md5 7c8d8424cd45908f8160e921f7769386`). **Production was never written to.**

```
--check dry run     -> "the patch fits. Nothing written."   md5 unchanged 7c8d8424…
first run           -> backup AuthController.js.bak-logoutgate-20260919-085009
                       PATCHED. new md5 52f2989ae5e68be2928e9f9cf4ca008e
node --check        -> OK (parses)
second run          -> "ALREADY APPLIED (marker MCM_LOGOUT_PRIVILEGE_GATE_V1 present)"
                       md5 unchanged 52f2989ae5e68be2928e9f9cf4ca008e   <- byte identical
backups written     -> 1 (the second run adds none)
```

Negative controls, so the drift guard is not blind — each **ABORTs, exit 1, writes
nothing and leaves no backup**:

| Control | Result |
|---|---|
| anchor line removed (drifted dist) | `ABORT: expected ANCHOR_BEFORE exactly once, found 0` |
| anchors present but **not adjacent** | `ABORT: the two anchors are not adjacent` |
| required symbol `User_1.default` renamed | `ABORT: 'User_1.default' not found` |
| **positive control** — untouched copy | `the patch fits` (exit 0) |

Gate decision table (`tests/logout-privilege-gate.logic.test.cjs`, **13 passed, 0 failed**),
covering both directions:
- allowed: self `except_himself`, no `user_uuid`, null `user_uuid`, admin on self, admin on a
  colleague in the same company, resolver-down but acting on self;
- refused 403: agent→colleague, agent→another company, admin→another company,
  admin→nonexistent uuid, **free-text `ADMIN` that resolves to `AGENT`**,
  whitespace-padded colleague uuid, resolver-down while acting on another.

### Where it applies
`104.194.8.181` only — `/var/www/prod/default-api/dist/controllers/AuthController.js`.
One file, one contiguous inserted block, no schema change, no migration.
`142.93.121.121` is retired and must never be targeted.

### Rollback
`bash backend-patches/default-api/rollback-logout-privilege-gate.sh [--reload]` — restores
the newest `.bak-logoutgate-*` the patcher wrote beside the file, runs `node --check`, and
proves the undo by marker count (`MCM_LOGOUT_PRIVILEGE_GATE_V1` must go to **0** while the
control `logOutUser` stays present). Reload is a separate explicit flag. Nothing else to
undo.

### Attack-plus-control to run AFTER deploy
`backend-patches/default-api/tests/verify-logout-privilege-gate.sh` (refuses to run unless
the marker is in the running dist). Four disposable users in two **test** companies,
deleted afterwards with the deletion proven by count:

| | Request | Must be |
|---|---|---|
| **ATTACK** | ordinary AGENT → `{"user_uuid":"<colleague>"}` | **403** "You can only sign out your own sessions." **and the colleague's session count unchanged** |
| **ATTACK** | company ADMIN → `{"user_uuid":"<uuid in another company>"}` | **403** "You can only sign out people in your own company." + count unchanged |
| **CONTROL** | company ADMIN → `{"user_uuid":"<colleague in own company>"}` | **200**, sessions cleared |
| **CONTROL** | any person → `{"type":"except_himself","user_uuid":"<their OWN uuid>"}` | **200**, sessions 2 → 1, **current session kept** |

That last control is the one that matters most: it is the Security screen's "sign out my
other devices" flow (`src/pages/settings/security/index.tsx` sends
`user_uuid: item?.user_uuid \|\| currentUserUuid`) and it is the entire reason `user_uuid`
is accepted on this route at all. **If it breaks, roll back.**

### The other three of the "five holes"
Self role-assignment (#1), role rewrite (#2) and filter injection (#3) appear **already
addressed in current source**: `Roles/index.ts` carries the `callerOwnRoleUuids` self-edit
guard (lines 193/197), role routes carry `RequireAdminRole` + `RequirePermission`, and list
routes carry `ScopeListFilter`. They were **not** re-proven under attack — flagged as
"looks closed in source, needs its own attack-plus-control before anyone calls it
CONFIRMED."

---

## What I could not do, and why — 20 September 2026

- **Did not apply, reload or deploy anything today.** Read-only on 181 throughout.
  The only writes were into this repo and into the `media-api` source twin on 215.
  The two dry runs that touched 181 (`apply-media-internal-peer-gate.sh` and
  `apply-require-admin-header-fallback.sh`, both with no flags) wrote nothing —
  the live md5s are unchanged and printed above.
- **Could not put the media-api patch set in `backend-patches/media-api/`.** That
  directory cannot be created: `backend-patches/` on 215 is root-owned and `ucaas`
  is not in sudoers. The files are in `docs/security-fixes-20260920/media-api/`
  and need a `git mv` once root creates the directory. Said rather than forced.
- **Did not prove the peer addresses of media-api's real callers directly.** A
  90-second `ss` sample on 181 caught zero established connections to 3005 — the
  connections are too short-lived. A zero with no control proves nothing, so it is
  not offered as evidence. The loopback-only decision rests on twelve days of Host
  values in media-api's own log plus both callers' configuration, and the patch
  logs every refused peer so a wrong call is visible within seconds of a reload.
- **Did not run the legitimate-ADMIN 200 against campaign-api.** It needs a
  disposable test account's `x-db-name`, company uuid and user uuid; the verify
  script takes them as environment variables and SKIPs without them, and a skip is
  not a pass. The behavioural table covers the admit path against the real
  compiled bytes, which is weaker than a live 200 and is recorded as owed.
- **Did not run a success control on `queue/member/state`.** Succeeding on that
  route suspends or restores a real queue member. Changing a customer's call
  handling to prove a security check is not an acceptable trade.
- **Did not touch the campaign-api source tree.** It is on `feat/outbound-dialer`
  with 24 uncommitted files of another builder's work; `git status` on it is
  unchanged at 24 after this session, and `RequireAdmin.ts` is still clean there.
- **Did not typecheck the media-api source twin.** That repo has no `node_modules`
  and no local `tsc` on 215, so the twin is reviewed TypeScript, not compiled
  TypeScript. The dist patch is what is proven; the twin is the record.
- **Did not chase the presigned-URLs-in-logs finding.** Filed above; it needs its
  own board row.

## What I could not do, and why — 19 September 2026
- **Did not fire the Q-2 exploit** — owner-deferred + destructive; code read with control
  is the evidence, and an active-exploit script was correctly blocked.
- **Did not build or deploy anything** — no `dist` rebuild, no `pm2 restart`, no `.env`
  or nginx change on 181. Every fix is source-only + a bundle in this repo.
- **Did not re-prove holes #1/#2/#3 of Q-2 under attack** — they read as already closed
  in source; confirming them is a separate attack-plus-control, and they are inside a
  deferred item.
- **Whether any tenant has the IP allowlist switched on** — needs a per-tenant DB read
  beyond this task's scope; not required for any fix here.
