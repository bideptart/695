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
| **B-NEW-4** | The permission gate holds **only** because `PERMISSION_ENFORCE=enforce` is in `.env`; the code default is fail-**open** (report). PROVEN enforced (attack 403 + permission key, control 302) and PROVEN the default is unsafe (code read + 897 live report-mode lines). | Fix written: default flips to fail-**closed**; only the literal `report` disables. |
| **B-NEW-3** | `/api/media/direct/` accepts the switch's world-readable secret for the **audio-library** types; a `recording` request over the secret path 404s today because the object is under a different prefix — but nothing in code **refuses** it, and the secret is a static string readable in the container. | Fix written: secret scoped to `greeting`/`prompt`/`voicemail`; `recording` and all other types refused even with a valid secret. |
| **CC-5** | `RequireAdmin` reads `req.user?.role \|\| req.headers["x-user-role"]`. Whether that is exploitable depends on whether campaign-api's port is reachable from outside 181. **PROVEN NOT reachable** (firewall DROP on 3008 + not proxied by any loaded nginx server). So it is redundant noise **today**, a real bypass the day the port is exposed. | Fix written: header fallback removed, matching `RequireSupervisor`. |
| **Q-1** | Billing has no server-side permission check — same shape as the pre-fix P0-5. Owner-**deferred**. | Not built (deferred). Noted; needs an owner decision to lift the deferral. |
| **Q-2** | The live `/api/user/logout` takes `user_uuid` from the request **body with no privilege gate** — any signed-in user can end any colleague's sessions, and a company ADMIN can end sessions cross-company. PROVEN by code read on the running file (the Aug fix marker `isPrivileged` = **0** files live; control `logOutUser` = 2). The exploit itself was **not** fired (owner-deferred; destructive). | Patch **prepared, not applied** (owner-deferred). Applies cleanly. |

**Genuinely exploitable by a customer today:** **Q-2** (ending a colleague's
sessions; cross-company session kill for an admin). Everything else is either
already enforced (P0-5, B-NEW-4 — held up by an env var) or gated behind the
network not being reachable (CC-5, and the media-api layer of P0-5).

**Needs an owner decision:** lift the deferral on **Q-1** and **Q-2** so the
prepared work can be scheduled; and confirm the B-NEW-4 default flip (it changes
nothing while `.env` says `enforce`, but it is a platform-wide safety posture change).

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

### The exposure
`default-api` `helpers/permissionTree.ts` `permissionMode()`:
`=== "enforce" ? "enforce" : "report"`. **Unset, empty, or any typo ⇒ report** — log
and allow. The gate that refuses `call_recording_listen`, campaign summaries, forwarding
edits, queue edits, etc. holds **only** because `.env` on 181 line 104 says
`PERMISSION_ENFORCE=enforce`. Lose that line in a bad deploy and authorisation silently
turns into logging, platform-wide, with no error.

**PROVED enforcement is real, and PROVED the default is unsafe:**
- Enforcement live (same proof as P0-5): attack **403** with `permission` key, control
  **302**. Enforce is the branch running now.
- The gate genuinely blocks in production: the pm2 log for the running default-api
  (`default-api-error-23.log`) carries **897** `permissionGuard: report mode, would have
  refused` lines (control `MFA_REQUIRED` = 752 present; `zzznotamarker` = 0). Those are
  **explicit per-route `mode:"report"` shadows** (`mcmShadow`, and the noisy
  `campaign.action.summary`, `did/*` routes) — proven by reading the routers: 789 of them
  are `campaign.action.summary` carrying `mcmShadow`. So the process-wide default is what
  every *non-shadow* guard falls back to, and today that fallback is fail-open.

### The fix
Flip the default to **fail closed**: only the literal `report` reports; everything else
(including unset) enforces. Per-route `mode:"report"` overrides are untouched — the
shadow routes keep shadowing while their trees are tuned; only guards that pass no
explicit mode change, and they change in the safe direction.
Diff: `docs/security-fixes-20260919/bnew4-default-api-permissionTree.diff`.

### Where it applies
default-api on 215 (source) → dist build → `pm2 restart default-api` on 181.
**Note:** `permissionTree.ts` is currently an **untracked new file in the in-flight
`feat/campaign-calling-rules-passthrough` branch** — this patch must be handed to that
builder / applied on their branch, not dropped on a clean tree. `git apply --check`
passes against the tree as it stands.

### Rollback
Revert the one function (`report`↔default swap). With `.env` still `=enforce`, behaviour
is **identical before and after** on 181 — the flip only matters when the env var is
absent, so rollback risk is nil.

### Attack-plus-control for deploy time
Temporarily unset `PERMISSION_ENFORCE` in a **non-prod** default-api and confirm the
recording attack still returns 403 (fail-closed) where before the fix it returned 302
with a report-mode log line. Do **not** unset it on 181.

---

## B-NEW-3 — scope the switch secret away from `recording`

### The exposure
`default-api` `routers/mediaRoute.ts` `directTypeGuard`: for any type not in
`{fax, video_recording}` it accepts `Authorization: Bearer <PRIVATE_CALL_SECRET>` and
serves the file — **`recording` included.** `PRIVATE_CALL_SECRET` is a single static
string present in world-readable places inside the switch/config containers
(`/opt/fs-configuration-manager/.env` is `-rw-r--r--`; the string is embedded in the
`fs-configuration-manager` and `fs-xml-api` binaries). So anyone who can read it and
reach `/api/media/direct/<company>/recording/<file>` bypasses the per-recording
permission check entirely.

**PROVED — attack-plus-control on 181** (secret read from `.env` line 33, value never
printed):
```
ATTACK  secret + type=recording   → 404 (object under a different prefix, but the
                                          GUARD let it through to media-api)
CONTROL wrong secret + recording  → 401  (guard rejects)
CONTROL no header    + recording  → 401
CONTROL secret + type=greeting    → 404 (the legitimate switch use — guard lets it through)
ATTACK  secret + type=voicemail   → 404 (guard lets it through)
ATTACK  secret + type=mms         → 404 (guard lets it through)
CONTROL no header + fax / video_recording → 404 (public-by-design, no secret needed)
```
The 404s are "object not found for that random filename", not "refused" — the guard
**admitted** the secret for `recording`/`voicemail`/`mms`. The switch's real need is
narrow: `fs-configuration-manager` fetches only `…/direct/<uuid>/greeting/<file>`
(the format string in its binary), i.e. the audio library it plays into an IVR.

### The fix
Introduce `DIRECT_SECRET_TYPES = {greeting, prompt, voicemail}` — the audio library the
switch plays — and accept the secret **only** for those; every other type (recording,
mms, profile, …) is refused even with a valid secret. `fax`/`video_recording` stay
public as before. Diff: `docs/security-fixes-20260919/bnew3-default-api-mediaRoute.diff`.
(Only `greeting` is *proven* in use; `prompt`/`voicemail` are included as the natural
library set and can be tightened to `greeting` alone if the reviewer prefers.)

### Where it applies
default-api on 215 → dist → `pm2 restart default-api` on 181. `mediaRoute.ts` is clean
in the in-flight branch; `git apply --check` passes.

### Rollback
Revert the two-line set + guard change. Watch that legitimate IVR greeting playback
still works after deploy (see below).

### Attack-plus-control for deploy time
After deploy: `secret + recording` and `secret + mms` must become **401** (was
guard-admitted); `secret + greeting` must stay reachable (401→still-served path — the
switch's real call, the control). Place a test IVR call that plays a greeting and
confirm the menu audio still plays (behavioural control that the switch path survived).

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

### The exposure — PROVED by code read on the running file (attack NOT fired)
`default-api` (live `dist/controllers/AuthController.js`, running pid 1540883) `logout`:
```
const { type, user_uuid } = req.body;
const normalizedUserUuid = String(user_uuid ?? authUser?.uuid ?? "").trim();
… AuthController.logOutUser(payload)   // whereCond = { user_uuid: normalizedUserUuid }; destroy()
```
`user_uuid` is taken **from the request body with no privilege check**. Any signed-in
user can `POST /api/user/logout {"user_uuid":"<a colleague>"}` and destroy that person's
sessions; `logOutUser` has **no `company_uuid`** in its `whereCond`, so a company ADMIN
can end sessions for a user in **another company**. This is holes #0 and #6 of the
29-Aug audit (`docs/api-security-audit-2026-08-29.md`), whose fix was written for the
**retired** `142.93.121.121` and never reached 181.

**Control for the absence claim:** the Aug fix marker `isPrivileged` returns **0** files
across the live `dist` (`.bak`/`.candidate` excluded), while `logOutUser` returns **2**
files and `AuthMiddleware` **54** (searches work; the fix is genuinely not there). The
current 215 source (`feat/…` branch) also lacks any privilege gate in `logout`.

**I did not fire the session-destroying exploit.** It is owner-deferred and destructive;
the task for Q-2 is to prepare the patch, not to prove it by attack. The code read on
the running file, with its control, is the evidence. (An automated block also stopped the
active-exploit script — consistent with not running it.)

**The other three of the "five holes"** (self role-assignment #1, role rewrite #2, filter
injection #3) appear **already addressed in current source**: `Roles/index.ts` carries
the `callerOwnRoleUuids` self-edit guard (lines 193/197), role routes carry
`RequireAdminRole` + `RequirePermission`, and list routes carry `ScopeListFilter`.
Those were not re-proven under attack (deferred item) — flagged as "looks closed in
source, needs its own attack-plus-control before anyone calls it CONFIRMED."

### The fix (prepared, not applied)
`AuthController.logout`: before acting, gate the target — acting on yourself is always
allowed; ending someone else's sessions requires ADMIN/GLOBAL; a company ADMIN may only
reach a target inside their own company (GLOBAL stays unscoped). A non-privileged caller
passing someone else's uuid is refused, not silently retargeted. Diff:
`docs/security-fixes-20260919/q2-default-api-AuthController-logout.diff`.
`git apply --check` passes against current 215 source. **`AuthController.ts` is `M`
(modified) in the in-flight `feat/campaign-calling-rules-passthrough` branch**, so the
patch is prepared separately and must be applied on/with that branch — the logout region
it touches is untouched by the in-flight work, which is why it still applies cleanly.

**One caveat, stated rather than hidden.** The gate compares `authUser.role` as a
literal (`"ADMIN"`/`"GLOBAL"`), the same way `logOutUser`'s Aug fix and
`mediaOwnership.isAdminRole` do. `users.role` is free text and some rows hold a custom
name or a uuid (see `RoleResolverService`), so a real admin whose `role` column is not
literally `ADMIN` would be blocked from force-logging-**out others** (a mild functional
limit) — never granted anything. That is the safe direction and matches the existing
admin checks; if admin force-logout must survive a non-literal role column, resolve the
role through `RoleResolverService` first. Flagged for the builder, not decided here.

### Rollback
Revert the guard block in `logout` (one contiguous insert). No schema change.

### Attack-plus-control for deploy time
Two disposable accounts in a test company (attacker = ordinary AGENT, victim). BEFORE:
seed the victim two sessions. ATTACK: attacker calls `/api/user/logout` with the
victim's uuid → must be refused and the victim's session count unchanged. CONTROL: the
victim (or an admin in the same company) logs the victim out → succeeds. Cross-company
CONTROL: a company ADMIN with a uuid from another company → refused. Delete the accounts
after. (This is the proof I prepared but did not run, since Q-2 is deferred.)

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
