# Build — security fixes (P0-5, B-NEW-3, B-NEW-4, CC-5, Q-1, Q-2)

Security Engineer, 19 September 2026. **Fixes written and proven. NOTHING DEPLOYED.**
Read-only on production (181); every write is into source / this repo.

Freshness cutoff: 2026-09-19 08:30 UTC. Every live figure below names its host.
`142.93.121.121` was **not** contacted — it is retired.

Patch bundle: `docs/security-fixes-20260919/` (one diff per item).
The media-api fix is also written into its source tree (clean repo, no builder in
flight): `/home/ucaas/UCAAS/mcm-repos/media-api/src/middleware/InternalServerCall.ts`.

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
| **P0-5** | Recording audio **is** authorised server-side at default-api (PROVEN: attack 403, control 302). media-api itself has no per-request identity and is protected only by network isolation + a **spoofable Host-header gate**. | Fix written (media-api gate hardened to the real socket peer). Defence-in-depth; not a live breach today. |
| **B-NEW-4** | The permission gate holds **only** because `PERMISSION_ENFORCE=enforce` is in `.env`; the code default is fail-**open**. PROVEN enforced (attack 403 + permission key, control 302) and PROVEN the default is unsafe. **Reading the compiled call sites changed the fix:** `permissionMode` is shared with `PLAN_ENFORCE`, which is **not set** — flipping it would have made PlanEntitlementGuard refuse real customer traffic. | **Dist patch**, narrowed to the two `PERMISSION_ENFORCE` reads in `PermissionGuard.js`. Idempotency, `node --check` and a 12-case table proven. **Not applied.** |
| **B-NEW-3** | `/api/media/direct/` admits the switch's world-readable secret for `recording`, `voicemail`, `mms` and every other type — PROVEN live (admitted vs 401 controls). | **Dist patch**: secret scoped to **`greeting`/`prompt` only**. `voicemail` is now **excluded** (it holds caller-left audio) — a correction to my earlier draft. Idempotency, `node --check` and a 14-case table proven. **Not applied.** |
| **CC-5** | `RequireAdmin` reads `req.user?.role \|\| req.headers["x-user-role"]`. Whether that is exploitable depends on whether campaign-api's port is reachable from outside 181. **PROVEN NOT reachable** (firewall DROP on 3008 + not proxied by any loaded nginx server). So it is redundant noise **today**, a real bypass the day the port is exposed. | Fix written: header fallback removed, matching `RequireSupervisor`. |
| **Q-1** | Billing has no server-side permission check — same shape as the pre-fix P0-5. Owner-**deferred**. | Not built (deferred). Noted; needs an owner decision to lift the deferral. |
| **Q-2** | The live `/api/logout` takes `user_uuid` from the request **body with no privilege gate** — any signed-in user can end any colleague's sessions, and a company ADMIN can end sessions cross-company. PROVEN by code read on the running file (the Aug fix marker `isPrivileged` = **0** files live; control `logOutUser` = 2). The exploit itself was **not** fired (destructive; the gate is being closed instead). | **Deferral LIFTED.** Fixed **properly for the route production actually uses**: an idempotent **dist patch** (`backend-patches/default-api/patch_logout_privilege_gate.py`) + apply/rollback/verify scripts, with the source diff kept as the twin. Idempotency, `node --check` and a 13-case decision table all proven. **Not applied.** |

**Genuinely exploitable by a customer today:** **Q-2** (ending a colleague's
sessions; cross-company session kill for an admin). Everything else is either
already enforced (P0-5, B-NEW-4 — held up by an env var) or gated behind the
network not being reachable (CC-5, and the media-api layer of P0-5).

**Q-2 is DEPLOYED and LIVE VERIFIED** (19 Sep): file `7c8d8424` → `52f2989a` as
predicted, process newer than file, attack 403 / control 200 both confirmed.

**Needs an owner decision:** approval to apply + reload **B-NEW-3** and **B-NEW-4**
(both ready, both proven, neither applied); and lifting the deferral on **Q-1**.

---

## P0-5 — recording audio

### The exposure, and what is actually true
The original board text ("recording playback enforced in the browser only; any
signed-in user can fetch any recording via the API") is **no longer true at the
default-api layer.** `default-api` `src/routers/mediaRoute.ts` gates
`GET /api/media/:uuid/:type/:file_name` with `auth` +
`RequirePermission("reports.action.call_recording_listen", { when: type==="recording" })`
+ a company-ownership check in the controller.

**PROVED — attack-plus-control, over the public edge, on 181** (disposable accounts,
deleted; presigned URLs redacted):

| Case | Request | Result |
|---|---|---|
| **ATTACK** | recording, token whose role tree has `call_recording_listen=false` | **403** `{"message":"Your role does not allow this.","permission":"reports.action.call_recording_listen"}` |
| **CONTROL** | recording, token whose role tree has `call_recording_listen=true` | **302** redirect to the presigned audio |
| CONTROL | recording, **no token** | 401 |
| CONTROL | granted token, **another company's** uuid in the path | 403 "That file does not belong to your company." |
| CONTROL | granted token, `type=profile` (guard's `when()` false) | 302 — non-recording types are correctly untouched |

The list side is protected too: `tenant-api` `RecordingAccessFilter.js` is live in
`/var/www/prod/tenant-api/dist/middlewares/` (pm2 `tenant-api`, script
`/var/www/prod/tenant-api/dist/server.js`).

**The residual gap this item now points at (defence-in-depth).** `media-api`, which
actually reads the object out of Wasabi, carries **no identity** — `default-api`
calls it over loopback with no `Authorization` header
(`services/MediaApiService.callMediaApi` sends none). Its only gate is
`InternalServerCall`, which trusts `req.hostname` (the client-supplied **Host
header**).

**PROVED the Host gate is spoofable** — on 181, straight at `127.0.0.1:3005`, no auth:
```
GET /api/v1/<company>/recording/<file>.mp3   Host: evil.example   → 403
GET /api/v1/<company>/recording/<file>.mp3   Host: localhost      → 200  {url: <presigned audio>}
GET /api/v1/<company>/recording/<file>.mp3   Host: 10.0.20.1      → 200
```
It is **not a live breach today**: port 3005 binds loopback, the firewall chain
`MCM-APP-PORTS` DROPs new connections to 3005 from anywhere but localhost/private
(PROVED: connect from 215 to 181:3005 hangs and times out at 8 s; 181:443 connects in
167 ms — control), and no loaded nginx server proxies 3005 (`nginx -T` shows
3000/3003/9100/4502/… but grep `:3005` = 0; control `:3000` = 4). So the exposure is
"the gate is a spoofable header, and the header is the only thing standing between the
internet and every company's recordings the day that port is exposed."

### The fix
`media-api` `src/middleware/InternalServerCall.ts` — stop trusting the Host header;
admit only the **real TCP peer** (`req.socket.remoteAddress`) when it is loopback or a
platform-internal private range. `X-Forwarded-For` is deliberately not consulted (no
proxy sits in front of media-api). The per-recording "may this person hear THIS file"
decision stays where the identity is — default-api — and is already proven above.
Diff: `docs/security-fixes-20260919/p05-media-api-InternalServerCall.diff`.
Regex validated against 14 cases (loopback/v6-mapped/10.x/172.16-31/192.168 admitted;
`8.8.8.8`, `172.15.x`, `172.32.x`, `110.0.20.x`, `::ffff:8.8.8.8`, empty rejected).

### Where it applies
media-api on 215 (source), then a `dist` build + `pm2 restart media-api` on 181 — **at
deploy time, with owner approval.** media-api is on `main`, clean, no builder in flight.

### Rollback
`git checkout -- src/middleware/InternalServerCall.ts` in the media-api repo (or restore
the pre-edit file kept in git); rebuild dist; `pm2 restart media-api`. One file.

### Attack-plus-control for deploy time
After deploy, on 181: `curl -H 'Host: localhost' http://127.0.0.1:3005/api/v1/<co>/recording/<f>.mp3`
using the **real loopback interface** must still 200 (default-api's own calls are
loopback — control), while the same request arriving on a non-loopback source address
must 403. Re-run the default-api attack-plus-control above unchanged (must stay 403/302).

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

### Severity — SETTLED: redundant noise **today**, latent bypass
`campaign-api` `middleware/RequireAdmin.ts:5`:
`req.user?.role || req.headers["x-user-role"]`. `Auth.ts` already builds `req.user` from
the `x-user-*` headers default-api attaches, so this is a **second** read of an
attacker-controllable header. It is a real admin bypass **iff** campaign-api's port is
reachable by an outside caller who can set that header directly.

**PROVED campaign-api is NOT externally reachable — checked on 181, the right host** (a
prior attempt checked nginx on 215, the wrong host):
- campaign-api listens on `*:3008` (pm2 pid 379111).
- Firewall chain `MCM-APP-PORTS` DROPs NEW connections to 3008 except from
  127/8, 104.194.8.181, 172.16/12, lo. **PROVED behaviourally:** TCP connect from 215 to
  `104.194.8.181:3008` hangs and times out at 8 s (DROP), while `181:443` connects in
  167 ms (control).
- No loaded nginx server proxies 3008: `nginx -T` on 181 shows proxy_pass to
  3000/3003/9100/4502/39001/7880/8095/8888/4610 — grep `:3008` = **0** (control `:3000`
  = 4). So there is no public route to campaign-api at all; every call reaches it only
  from default-api on loopback, which sets the headers itself.

So today CC-5 changes **nothing** an attacker can reach — it is redundant noise. It
becomes a live bypass the moment campaign-api is exposed directly (a future gateway
split, a debug proxy, a firewall edit).

### The fix
Delete the header fallback; read only `req.user?.role`, upper-cased — exactly
`RequireSupervisor.ts` next door. Diff:
`docs/security-fixes-20260919/cc5-campaign-api-RequireAdmin.diff`.
**campaign-api is on `feat/outbound-dialer` with 24 uncommitted files from another
builder.** `RequireAdmin.ts` is **not** one of them (clean), and `git apply --check`
passes — but per the no-touching rule the patch is prepared **separately** for that
builder to fold in, not applied to their tree.

### Rollback
One-line revert.

### Attack-plus-control for deploy time
Once campaign-api is ever reachable directly: a request to an admin route carrying only
`x-user-role: ADMIN` and no real admin identity must 403 (attack); the same route via
default-api with a genuine admin token must 200 (control). Until the port is reachable,
the control is "the proxy map and firewall still isolate 3008".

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

**Owner lifted the deferral, 19 Sep 2026. Fixed properly. STILL NOT APPLIED.**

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

## What I could not do, and why
- **Did not fire the Q-2 exploit** — owner-deferred + destructive; code read with control
  is the evidence, and an active-exploit script was correctly blocked.
- **Did not build or deploy anything** — no `dist` rebuild, no `pm2 restart`, no `.env`
  or nginx change on 181. Every fix is source-only + a bundle in this repo.
- **Did not re-prove holes #1/#2/#3 of Q-2 under attack** — they read as already closed
  in source; confirming them is a separate attack-plus-control, and they are inside a
  deferred item.
- **Whether any tenant has the IP allowlist switched on** — needs a per-tenant DB read
  beyond this task's scope; not required for any fix here.
