# Service hardening — bind addresses and report-mode permission guards

Security engineer, 20 September 2026.
Every measurement in this document was taken on **104.194.8.181 ("181",
hostname `reliablesite`)** unless a line says otherwise. `142.93.121.121` is
RETIRED and was not touched. Two rehearsal results were produced on
**134.119.214.215 ("215")** and are labelled as such.

**Nothing here has been applied, reloaded or deployed.** Everything below is
prepared and evidenced. The deploy step needs the owner's explicit approval,
per item and per occasion.

---

## In plain English, first

Think of the platform as a building with lots of rooms. Some rooms are supposed
to be staff-only — you get in through the front desk, which checks who you are.

We found three things.

1. **One room has a door onto the street and no lock.** A service called
   `tenant-api` handles reports, company settings, departments, contacts and
   phone-menu recordings for all 82 customers. It does not check who is asking.
   It only checks that the asker *filled in a name badge*. Anything already
   inside the building — including two pieces of software we did not write —
   can walk in, write its own badge saying "ADMIN", and change another
   customer's settings. The street door is currently blocked by a fence
   (the firewall), so this is not reachable from the internet today.

2. **We can board up that door in about a minute, and we should.** That is the
   bind change. It does not fix the missing lock; it just means you have to be
   inside the building first.

3. **The lock itself turns out to be cheap to fit.** The key already exists —
   it is already in all three services' settings files, with the same value, and
   one of the three services already uses it. We only have to make the other one
   present it, and make the door ask for it. Two small patches, in a fixed order.

Separately: about a hundred permission checks across the API are set to
"write it down but let them through". We measured what would actually happen if
we switched them on. Most would change nothing. A handful would stop real
people doing things they do today — those are the owner's call, not ours.

---

## Corrections to the brief this work was given

Recorded because each one changes a decision, not just a number.

| Claim in the brief | What the live box says |
|---|---|
| "Dialled by `default-api` only, 13 occurrences" | **Two callers, not one.** `campaign-api` also dials tenant-api, via `dist/src/index.js` `DirectTenantApiService`, over `http://localhost:3001`. It is still loopback, so the bind change is still safe — but a sweep that missed a caller is a sweep that could have missed a non-loopback one. |
| "44 report-mode guards in 16 live files" | **45 string occurrences in 16 files — but ~100 actual guards.** Eleven of those 45 are `const mcmShadow = { mode: "report" }` *declarations*, each aliased into many call sites: 59 direct uses plus 8 through the `mcmAddOrEdit` helper. Counting the string undercounts the problem by more than half. Full arithmetic in §4.1. |
| "all `"reason":"missing"`, i.e. genuinely ungranted" | **801 of the 897 are `"refused"`, not `"missing"`.** 95 are `missing`, 1 is `scope`. Both refuse under enforce, so the headline risk is unchanged, but "missing" and "refused" are different findings about how roles are configured. |
| "across 31 users and 13 companies" (applied to both counts) | That is the **scope** side only (25,778 lines, 31 users, 13 companies). The **permission** side is **18 users and 7 companies** (897 lines). |
| B-NEW-4 is "OPEN — owner decision" on the board | **Wrong, and confirmed wrong here.** See §5. |

---

## 1. The exposure, restated with its own evidence

`/var/www/prod/tenant-api/dist/middlewares/TenantAuthMiddleware.js` reads four
headers, checks they are non-empty, and calls `next()`. There is no token, no
signature, no secret.

* **116 routes** are registered in `dist/routers/api.js`.
* **114** sit behind `TenantAuthMiddleware` — the presence-only check.
* **2** sit behind `PrivateCallAuth`, which *does* check a shared secret
  (`/api/v1/internal/live-call-today-summary`, `/api/v1/internal/agent-call-seconds`).
* **2** sit behind **nothing at all**: `POST /api/v1/webhook/send-voicemail` and
  `POST /api/v1/webhook/voicemail/send-email`. They send email. See §6.

The 114 include writes, not only reads: `contact/bulk/upsert`,
`department/upsert`, `department/delete/:uuid`, `ivr/upsert`, `ivr/delete`,
`greeting/delete`, `user/company-settings/save`, `report/history/delete/:uuid`.

The caller names the tenant database in `x-db-name`, so this is a cross-tenant
write primitive, not a within-tenant one.

**Why it is not reachable from the internet today.** `iptables -S`, chain
`MCM-APP-PORTS`, read 20 Sep:

```
-A MCM-APP-PORTS -s 127.0.0.0/8      -j RETURN
-A MCM-APP-PORTS -s 104.194.8.181/32 -j RETURN
-A MCM-APP-PORTS -s 172.16.0.0/12    -j RETURN
-A MCM-APP-PORTS -i lo               -j RETURN
-A MCM-APP-PORTS -p tcp -m multiport --dports 3000,3001,3002,3003,3004,3005,3006,3008,3010,3011,3012,3014,3019,3022 -m conntrack --ctstate NEW -j DROP
-A MCM-APP-PORTS -p tcp -m multiport --dports 5555,9004,9006,9012,3306,27017 -m conntrack --ctstate NEW -j DROP
```

Proved behaviourally from 215, which is not on any allowlist for these ports:

| Port | From 215 | Meaning |
|---|---|---|
| 3000, 3001, 3008, 5555, 9004, 9006, 27017, 3013 | blocked | the DROP works |
| **3306** | **OPEN** | **control** — 215 *is* allowlisted for 3306, so the probe discriminates |

So the reach the wildcard bind actually grants, beyond loopback, is: **any
process on 181**, and **any Docker container on the bridge networks**. Today
that bridge holds `floatchat-git-redis-1` and `floatchat-git-postgres-1`
(172.18.0.2 / 172.18.0.3) — third-party images this product does not own.

---

## 2. Task 1 — the bind change

### 2.1 What is wrong with the code

`/var/www/prod/tenant-api/dist/app.js`, md5 `7d064acf9cccd6debc63579a847deece`,
1564 bytes, mtime 2026-09-17 07:55:11 UTC:

```js
    listen() {
        this.app.listen(this.port, () => {
            return console.log(`Express is listening at http://localhost:${this.port}`);
        });
    }
```

`app.listen(port, cb)` with no host binds the wildcard. The log line claims
"localhost" and is simply wrong about what it did. Confirmed by `ss -lntp`:
`*:3001`.

### 2.2 The trap that would have broken it, and the fix for it

The obvious change is `app.listen(port, "127.0.0.1", cb)`. **That would have
been a mistake on this box.**

Every caller dials `http://localhost:${TENANT_PORT}`, never an IP literal. On
181, `localhost` resolves to **`::1` first**:

```
/etc/hosts:   127.0.0.1 localhost ...
              ::1       localhost ...
node -e dns.lookup("localhost",{all:true})
   -> [{"address":"::1","family":6},{"address":"127.0.0.1","family":4}]
```

And it is not theoretical. `contact-api` is the one service on this box that
logs its **peer address**, not just the Host header:

| Day | requests | peer address |
|---|---|---|
| 19 Sep | 3,867 | `"ip":"::1"` — **all of them** |
| 20 Sep | 26 | `"ip":"::1"` |
| 20 Sep | 1 | `"ip":"::ffff:104.194.8.181"` — the security sweep itself |

So the patch binds **both** loopback addresses. That shape already runs in
production here: the picker listens on `127.0.0.1:9006` **and** `[::1]:9006`.

Rehearsal of exactly this listen logic, **run on 215**, Node v22.23.2:

```
  bound 127.0.0.1:39117
  bound ::1:39117
  CONTROL localhost   -> 200
  CONTROL 127.0.0.1   -> 200
  CONTROL ::1         -> 200
  ATTACK  134.119.214.215 -> ECONNREFUSED
```

(215's `localhost` resolves to IPv4 only; 181's resolves to IPv6 first. Binding
both covers either ordering, which is the reason for doing it.)

### 2.3 The who-dials-it evidence, and how strong it is

tenant-api's own `Logger` middleware records `req.headers.host` for every
request. **No reverse proxy sits in front of port 3001** — nginx proxies
`127.0.0.1:3000`, `:3003`, `:39001`, `:9100`, `:4502`, `:8095`, `:7880`,
`:4610` and nothing else — so for this service the Host header *is* the address
the caller dialled.

| Log file | non-loopback Host values | loopback Host values |
|---|---|---|
| `requests-2026-09-17.log` | **0** (whole file) | — |
| `requests-2026-09-18.log` | **0** (whole file) | 21,170 `localhost:3001` |
| `requests-2026-09-19.log` | **0** (whole file) | 79,328 `localhost:3001`, 5 `127.0.0.1:3001` |
| `requests-2026-09-20.log` | **7** | 818 `localhost:3001` |

All seven of today's are the security sweep itself, 05:40–05:42 UTC, and one of
them is the deliberate 404 control:

```
[2026-09-20T05:41:16.239Z] Request: POST 104.194.8.181:3001/api/v1/zzz-no-such-route
```

Control for the search: the same grep returns 79,328 `localhost:3001` on 19 Sep,
so it discriminates.

**The weakness in this method, stated plainly.** The Host header is set by the
caller, so it is an assertion, not a transport fact. We can see it being spoofed
in our own logs: `media-api` shows Host values `evil.example`, `10.0.20.7` and
`localhost:5173` — all on paths like
`/api/v1/zzprobe-not-a-company/greeting/zzprobe-does-not-exist.wav`, i.e.
another agent's Host-header tests this weekend, arriving over loopback. The
method holds here because (a) the real callers are axios clients that derive
Host from the URL, and (b) contact-api's peer-address log corroborates it
independently. It should not be relied on alone for a service whose callers are
unknown.

**A second absence claim, discarded.** `conntrack -L` returned nothing for app
ports — but the control also returned nothing (`dport=443` → 0, despite live
443 traffic). The tool is unavailable on this box. That evidence is worthless
and is not used.

### 2.4 The sweep — every service listening on `*`

`ss -lntp`, 20 Sep, wildcard-bound listeners, `turnserver` excluded:

| Port | Service | Verdict |
|---|---|---|
| 3000 | default-api | Tier D |
| 3001 | tenant-api | **Tier A — propose now** |
| 3002 | notification-api | Tier B |
| 3003 | socket-api | Tier D |
| 3004 | sms-api | Tier B |
| 3005 | media-api | Tier B |
| 3006 | contact-api | **Tier A — propose now** |
| 3008 | campaign-api | Tier B |
| 3010 | video-api | Tier B |
| 3011 | calendar-api | Tier B |
| 3012 | crm-integration-api | **Tier C — not proposed** |
| 3014 | socket-presence-api | **Tier C — not proposed** |
| 3019 | chat-api | **Tier C — not proposed** |
| 3022 | security-api | Tier B |
| 5555 | esl-manager | **Tier C — not proposed** |
| 9004 | call-manager-api | **Tier C — not proposed** |
| 45334 | fs-configuration-manager | **Separate finding — §6** |

Plus, out of this lane and listed for completeness: `0.0.0.0:3306` mysqld
(deliberately allowlisted to 19 remote IPs — **do not** propose a bind change,
it has real non-loopback callers), `0.0.0.0:6389`, `0.0.0.0:4369`, `*:6060`,
`*:6789`, `*:7880`, `*:7881`, `0.0.0.0:8080` kamailio, `0.0.0.0:5222/5269/5281`
prosody. See §6.

**Tier A — propose now. Behavioural evidence, with a control.**

| Service | Evidence | Callers |
|---|---|---|
| tenant-api `:3001` | 4 days of full request logs, 0 non-loopback; control 79,328 loopback | `default-api` (`services/TenantApiService.js` ×2 methods, `services/admin/TenantApiService.js`, `helpers/tenantHelper.js`), `campaign-api` (`DirectTenantApiService`). Both use `http://localhost:${TENANT_PORT}`. |
| contact-api `:3006` | **peer address**, not Host: 3,867 of 3,867 from `::1` on 19 Sep | `default-api` |

**Tier B — propose, weaker evidence.** Host-header logs show loopback only on
18/19/20 Sep, and no nginx vhost fronts them, but traffic is lower so an
unobserved caller is likelier: notification-api `:3002` (235/204 requests),
sms-api `:3004` (128/171), media-api `:3005` (2,825/6,531 — the odd Host values
are our own probes, resolved above), campaign-api `:3008` (77,201/53,835),
video-api `:3010` (916/292), calendar-api `:3011` (2,543/1,823), security-api
`:3022` (1,262/1,478).

**Tier C — NOT proposed, and the reason is "I do not know", not "it is safe".**
crm-integration-api `:3012`, socket-presence-api `:3014` and chat-api `:3019`
have no request log covering 18–19 Sep, so there is no who-dials-it evidence at
all. esl-manager `:5555` and call-manager-api `:9004` keep no such log either;
`:5555` is referenced from `default-api/dist/services/RegistrationKickService.js`
over loopback, but a single code reference is not the evidence standard used for
Tier A. **Do not bind these until someone produces the same log evidence.**

**Tier D — propose last.** default-api `:3000` and socket-api `:3003` sit behind
nginx (36 and 11 `proxy_pass http://127.0.0.1:...` lines respectively), so their
Host headers carry public hostnames — `api2.mycountrymobile.com`,
`socket2.mycountrymobile.com` — and are useless as transport evidence. nginx
dials IPv4 loopback, so the change should be safe; but default-api is the whole
public API and socket-api carries WebSockets, so these go last, one at a time,
with a real browser session open.

### 2.5 What is prepared

| File | Purpose |
|---|---|
| `/home/ucaas/mycountrymobile-web/backend-patches/tenant-api/patch_tenant_bind_loopback.py` | The patcher. Marker `MCM_TENANT_BIND_LOOPBACK_V1`, single-anchor assertion, middleware-wiring invariants, backup in the same operation. |
| `/home/ucaas/mycountrymobile-web/backend-patches/tenant-api/apply-tenant-bind-loopback.sh` | Wrapper. **`--check` is the default** (P0-21). `--apply` and `--restart` are separate. Aborts on md5 drift. Prints the who-dials-it log table before doing anything. |
| `/home/ucaas/mycountrymobile-web/backend-patches/tenant-api/rollback-tenant-bind-loopback.sh` | Undo. Asserts restored md5 == backup md5, and asserts the listener is back on `*:3001` after restart. |
| `/home/ucaas/mycountrymobile-web/backend-patches/tenant-api/tests/verify-tenant-bind-loopback.sh` | Attack + controls, and it names every middleware in front of what it tests. |

Rehearsed against a byte-identical copy of the live file, on 215:

```
--check  -> anchor found exactly once; the patch fits. Nothing written.
apply    -> 7d064acf9cccd6debc63579a847deece  ->  039d46bf380ddfd89329aaef0163a168
node --check -> syntax ok
second run -> ALREADY APPLIED, md5 unchanged
```

**`039d46bf380ddfd89329aaef0163a168` is the md5 the live file must show after a
real apply.** Anything else means the live bytes were not what we patched.

**It also has a rollback that needs no files:** `APP_BIND_HOSTS=0.0.0.0` in
`/var/www/prod/tenant-api/.env` plus a restart restores the old behaviour with
the patch still in place.

**Customer effect: restart, not reload.** A bind address is fixed when the
process starts, so this needs `pm2 restart tenant-api`. pm2 runs it in fork
mode, so in-flight requests drop. tenant-api served 818 requests up to 05:42
UTC today. Small window, not zero — pick a quiet minute.

---

## 3. Task 2 — the real authentication fix, and what it costs

### 3.1 How default-api authenticates to tenant-api today

**It does not.** `dist/services/TenantApiService.js`:

```js
const headers = {
    "X-DB-Name": tenantDbName,
    "X-User-uuid": user?.uuid,
    "X-User-company_uuid": user?.company_uuid,
    "X-User-extension": user?.extension,
    "X-User-role": user?.role,
    "X-User-caller_id": user?.caller_id,
    "X-User-name": user?.first_name + " " + user?.last_name,
};
```

No `Authorization`. The same in `callTenantApiMutiDB`, the same in
`services/admin/TenantApiService.js`, and `helpers/tenantHelper.js` sends only
`X-DB-Name`. Those headers are an *assertion of identity*, and nothing verifies
the asserter.

### 3.2 It is small, because the mechanism already exists

`campaign-api` already authenticates to tenant-api, today, in production:

```js
headers: { Authorization: `Bearer ${internalSecret}` }   // DirectTenantApiService
```

and tenant-api already checks it, in `dist/middlewares/PrivateCallAuth.js`, on
its two `/internal/*` routes.

The secret is already present in **all three** services, with the **same value**
(md5 of the value, never the value; read 20 Sep):

| File | md5 of value | length |
|---|---|---|
| `/var/www/prod/tenant-api/.env` | `4ba642f1fd8a` | 259 |
| `/var/www/prod/campaign-api/.env` | `4ba642f1fd8a` | 259 |
| `/var/www/prod/default-api/.env` | `4ba642f1fd8a` | 259 |

**No `.env` change is needed.** This is not a new scheme; it is the scheme
already running here, extended to the caller that skipped it.

### 3.3 Size: two dist patches, four files, in a fixed order

**Step 1 — `default-api` starts sending the header.** Changes no behaviour:
tenant-api ignores headers it does not read. Three files, three insertions; the
two axios clients get a request interceptor rather than an edit per call site,
so a call site added later cannot be missed.

**Step 2 — `tenant-api` starts requiring it.** One file,
`dist/middlewares/TenantAuthMiddleware.js`. Timing-safe comparison. Fails
**closed** if `PRIVATE_CALL_SECRET` is unset (500, not "let everyone in") —
the B-NEW-4 lesson. `TENANT_INTERNAL_AUTH=report` turns it into log-and-allow,
and **only** the literal word "report" does; unset or a typo enforces.

**The order is not optional.** Step 2 before step 1 returns 401 to every
tenant-api call default-api makes — reports, company settings, departments,
contacts, IVR, greetings, voicemail actions, coaching teams and screen
recordings stop, for all 82 tenants, at once.

Recommended rollout:

1. Step 1 → deploy → verify → leave it a business day.
2. `TENANT_INTERNAL_AUTH=report` into tenant-api's `.env`.
3. Step 2 → deploy → watch `tenantInternalAuth: report mode` in the pm2 log.
   Zero lines over a full business day means every real caller now presents the
   secret. Any line names a caller nobody accounted for — stop and read it.
4. Remove the `TENANT_INTERNAL_AUTH` line, restart. The gate is closed.

**Sized: roughly one deploy window per step, plus a day of watching between
them. It is not a large piece of work.** The bind change is still worth doing
first, because it is one restart and it shrinks the blast radius while the two
steps are in flight.

### 3.4 What is prepared, and how it behaves

| File | Purpose |
|---|---|
| `/home/ucaas/mycountrymobile-web/backend-patches/default-api/patch_tenant_client_auth_header.py` | Step 1. Marker `MCM_TENANT_CLIENT_AUTH_V1`. |
| `/home/ucaas/mycountrymobile-web/backend-patches/tenant-api/patch_tenant_internal_auth.py` | Step 2. Marker `MCM_TENANT_INTERNAL_AUTH_V1`. |

Rehearsed on byte-identical copies, on 215. Predicted md5s:

| File | before | after |
|---|---|---|
| `tenant-api/dist/app.js` | `7d064acf9cccd6debc63579a847deece` | `039d46bf380ddfd89329aaef0163a168` |
| `tenant-api/dist/middlewares/TenantAuthMiddleware.js` | `c163590ec9ebda5265fe1082d3ba325c` | `712f5f3347f85affe3feecacf7769e32` |
| `default-api/dist/services/TenantApiService.js` | `4e12491549d4f16622cdbd3f34e25424` | `00aaec909f766705368966276638c917` |
| `default-api/dist/services/admin/TenantApiService.js` | `c5177405ef7b8baf9aaaa8847b5d29ea` | `5aa36c23826fdfe91c3a23bc2c3f9911` |
| `default-api/dist/helpers/tenantHelper.js` | `68ee8bf09a39b186656cb80d24899241` | `a0cb6aacf09928a729ee4e5a4df7ae73` |

All five pass `node --check`. All patchers print ALREADY APPLIED with an
unchanged md5 on a second run.

**Bench rehearsal of the gate, on 215 — this is a bench result, not a live
proof.** The patched middleware was loaded directly and driven with fake
request objects:

```
ENFORCE (TENANT_INTERNAL_AUTH unset):
  ATTACK  forged ADMIN headers, no Authorization        -> 401 Unauthorized Access
  ATTACK  forged ADMIN headers, wrong secret            -> 401 Unauthorized Access
  ATTACK  a correct PREFIX of the secret                -> 401 Unauthorized Access
  CONTROL right secret, full headers                    -> PASSED THROUGH
  CONTROL right secret, headers missing                 -> 400 Tenant and User headers are required
FAIL-CLOSED (PRIVATE_CALL_SECRET unset):
  ATTACK  forged ADMIN headers                          -> 500, not a pass
REPORT (TENANT_INTERNAL_AUTH=report):
  no Authorization                                      -> logged, PASSED THROUGH
TYPO (TENANT_INTERNAL_AUTH=repot):
  no Authorization                                      -> 401  (only "report" disables)
```

The control that matters is the fourth line: without it, a 401 would only prove
the endpoint was broken.

**Still owed before this can be CONFIRMED:** the live two-request proof through
a real token — the attack that must 403/401, and the same request from a caller
that legitimately should succeed returning 200. That needs the deploy. A bench
harness is not a live system.

### 3.5 Known limitation of this fix

A single shared secret across five services (`tenant-api`, `campaign-api`,
`default-api`, `chat-api`, `security-api`) means compromising any one of them
yields the key to tenant-api. All five `.env` files are `0600 www-data`, but
**all five processes run as `root`**, so file mode buys little. Per-caller
credentials, or signed short-lived tokens, are the right next step. That is a
design change and belongs on the board separately — not bolted onto this patch.

---

## 4. Finding 2 — the report-mode guards

### 4.1 The count, corrected

`grep -rE 'mode: *"report"'` over the live `dist`, excluding `.map` / `.bak` /
`.candidate`: **45 lines in 16 files.** Control: the same grep for
`mode: *"enforce"` → 0, and an invented marker → 0.

Those 45 decompose as:

| | Count | |
|---|---|---|
| Comment only | 1 | `middlewares/ScopeListFilter.js:19` |
| `const mcmShadow = { mode: "report" }` **declarations** | 11 | each aliased into many routes |
| Inline guard call sites | 33 | 30 `RequirePermission`, 3 `ScopeListFilter` |

The eleven declarations are used as an argument **59** times, and the
`mcmAddOrEdit` helper (which itself passes `mcmShadow`) guards **8** more routes.

> **The real number of route guards running in report mode is about 100, not 44.**
> 97 `RequirePermission` sites + 3 `ScopeListFilter` sites.

Per-file occurrence counts: `siteRoute.js` 12, `didRoute.js` 11,
`contactRoute.js` 5, `tenantRoute.js` 3, `callQueueRoute.js` 3, and 1 each in
`userRoute.js`, `smsV1Route.js`, `planRoute.js`, `paymentRoute.js`,
`omniRoute.js`, `faxRoute.js`, `crmRoute.js`, `campaignRoute.js`,
`TenantRouter/tenantDepartment.js`, `TenantRouter/tenantCallHandling.js`,
`middlewares/ScopeListFilter.js`.

`PermissionGuard.js:131` is as described: `options.mode ||
mcmPermissionModeStrict(process.env.PERMISSION_ENFORCE)` — a per-route
`{mode:"report"}` beats `PERMISSION_ENFORCE=enforce`.

### 4.2 What the live log actually shows

Source: `/root/.pm2/logs/default-api-error-23.log`, birth **2026-09-10 17:12:07
UTC**, last write **2026-09-20 04:43:23 UTC** — a **9.5-day** window, 407,539
lines, 58 MB.

| | Lines | Users | Companies |
|---|---|---|---|
| `permissionGuard: report mode, would have refused` | **897** | 18 | 7 |
| `scopeListFilter: report mode, would have hidden …` | **25,778** | 31 | 13 |

Control: `planGuard` / `not_on_plan` lines in the same file → **9,688**, so the
searches discriminate between guard families.

Permission side by role: **AGENT 799, MANAGER 67, SUB-ADMIN 31.**
By reason: **`refused` 801, `missing` 95, `scope` 1.**

Scope side: **89,488 of 120,435 rows** would have been hidden — 74% of every
row those three list endpoints returned.

### 4.3 The per-guard risk table — guards that DO have live bypasses

Enforcing any row here starts refusing requests that succeed today.

| Route | Permission key | Bypasses / 9.5 days | Roles | Users / Cos | What breaks the moment it enforces |
|---|---|---|---|---|---|
| `POST /api/campaign/call/statistics` | `campaign.action.summary` | **672** | AGENT | 7 / 3 | Seven agents in three companies lose the campaign call-statistics screen immediately. Highest-volume bypass on the platform. |
| `POST /api/campaign/analytics` | `campaign.action.summary` | **110** | AGENT | 3 / 2 | Campaign analytics stops for three agents in two companies. |
| `POST /api/did/call-forwarding` | `virtual_numbers…set_forwarding` | **39** | MANAGER 24, SUB-ADMIN 15 | 9 / 4 | Managers and sub-admins in four companies can no longer set call forwarding on a number. **Live call routing.** |
| `POST /api/call-queue/save` (add) | `phone_system_action…QUEUE.action.add` | **17** | MANAGER | 3 / 2 | Managers can no longer create call queues. |
| `POST /api/did/remove-forward-call-actions` | `virtual_numbers…remove_forwarding` | **14** | MANAGER 9, SUB-ADMIN 5 | 6 / 4 | Cannot clear a forwarding rule. Pairs with the row above. |
| `POST /api/call-queue/save` (edit) | `phone_system_action…QUEUE.action.edit` | **12** | MANAGER | 2 / 1 | Managers can no longer edit call queues. |
| `POST /api/v1/meeting/save` | `video.action.create` | **8** | AGENT | 4 / 3 | Agents cannot create video meetings. |
| `POST /api/campaign/compliance/report` | `campaign.action.summary` | **7** | AGENT | 2 / 2 | Compliance report stops for two agents. |
| `POST /api/did/remove-assign-did` | `virtual_numbers…assign_number` | **6** | SUB-ADMIN 4, MANAGER 2 | 5 / 5 | Cannot unassign a number. |
| `POST /api/did/assign-did/:uuid` | `virtual_numbers…assign_number` | **5** (5 rows) | SUB-ADMIN 4, MANAGER 1 | 5 / 5 | Cannot assign a number to a user. |
| `DELETE /api/v1/meeting/:id` | `video.action.delete` | **3** (3 rows) | SUB-ADMIN | 3 / 3 | Cannot delete a video meeting. |
| `PATCH /api/did/:uuid` | `virtual_numbers…update_forwarding` | **1** | MANAGER | 1 / 1 | Cannot update forwarding. |
| `POST /api/contact/group/upsert` | `contact.action.edit` | **1** | AGENT | 1 / 1 | Cannot edit a contact group. |
| `POST /api/user/update/:uuid` | `account_setting…USER.action.edit` | **1** (`scope`) | AGENT | 1 / 1 | Admin-scope refusal, not a tree refusal. Different mechanism. |

And the scope filter, which is a different and larger kind of change:

| Route | List | Requests | Rows hidden | Users / Cos | What changes for a real customer |
|---|---|---|---|---|---|
| `POST /api/user/list` | `people`, scope `none` | **18,000** | 66,656 | 27 / 12 | 27 people in 12 companies would suddenly see **far fewer colleagues** in the People directory. |
| `POST /api/tenant/report/agents` | `report-agents`, scope `none` | **4,729** | 9,533 | 22 / 11 | 22 people in 11 companies lose agents from the agent report. |
| `POST /api/user/list` | `people`, scope `users` | **2,326** | 10,449 | 3 / 3 | Same, narrower. |
| `POST /api/tenant/report/agents` | `report-agents`, scope `sites` | **525** | 1,894 | 8 / 4 | Same, narrower. |
| `POST /api/tenant/report/agents` | `report-agents`, scope `users` | **198** | 956 | 3 / 3 | Same, narrower. |

`POST /api/tenant/report/agent/analytics` is the third `ScopeListFilter` site
and has **zero** bypasses.

### 4.4 The guards with ZERO live bypasses — and the distinction that matters

Everything not in §4.3 has no report-mode refusal in 9.5 days. But zero has two
different meanings, and only one of them is a proof:

* **Proven no-op** — the route *is* used, and no caller was ever refused. Every
  caller already holds the permission. Flipping it changes nothing.
* **Untested** — the route saw no traffic at all in the window. Flipping it is
  low risk, but the first real user is the test.

Traffic taken from `default-api/logs/requests-2026-09-1{8,9}.log`:

| File | Guards | Traffic in the window | Class |
|---|---|---|---|
| `routers/tenantRoute.js` (`mcmShadow` + `mcmAddOrEdit`) | 7 | `greeting/create` 24+22, `greeting/upload-v2` 38+28, `greeting/delete` 6, `greeting/update` 2, `ivr/upsert` 38+16, `ivr/delete` 4 | **Proven no-op** |
| `routers/TenantRouter/tenantDepartment.js` | 2 | `department/upsert` 10+9; `department/delete` unseen | Mostly proven |
| `routers/TenantRouter/tenantCallHandling.js` | 2 | `call-handling/template/upsert` 2; delete unseen | Mostly proven |
| `routers/faxRoute.js` | 4 | `fax/send` 2, `reserve-did-number` 2; `buy-did-numbers` unseen | Mostly proven |
| `routers/crmRoute.js` | 11 | `crm/settings` 3; the other ten unseen | Untested |
| `routers/omniRoute.js` | 7 | none of the guarded routes seen | Untested |

### 4.5 Recommended order

**Batch 1 — flip now, after approval. 11 guards, three one-line edits.**
`tenantRoute.js`, `TenantRouter/tenantDepartment.js`,
`TenantRouter/tenantCallHandling.js`. Changing `const mcmShadow = { mode:
"report" }` to `{}` in each file flips every guard that file aliases, in one
line, and leaves `ScopeListFilter` on those same routers untouched because it
takes a different option object. Greetings, IVR, departments and call-handling
templates are used daily and have never produced a refusal.

**Batch 2 — flip after batch 1 holds for a week. 4 guards.** `faxRoute.js`.

**Batch 3 — flip, accepting that the proof is thinner. 18 guards.**
`crmRoute.js` (11) and `omniRoute.js` (7). Low traffic; a regression would
surface as one customer unable to connect an integration.

**Do NOT flip without an owner decision — these break working flows:**
everything in §4.3. Specifically the owner should be asked about three of them:

1. **Campaign reporting for agents** — 789 of the 897 bypasses are agents
   reading campaign statistics, analytics and compliance reports. Either the
   AGENT role *should* have `campaign.action.summary` (fix the role, then
   flipping is free), or those screens should not be on an agent's menu. This is
   a product question about what an agent may see, not a patch.
2. **Number forwarding and assignment for MANAGER / SUB-ADMIN** — 66 bypasses
   across `didRoute.js`. Same shape: fix the role grants first, then flip.
3. **The People directory scope filter** — 18,000 requests, 66,656 rows,
   27 people, 12 companies. This one *changes what the product is*: who can see
   staff data. `docs/BUILD-SCOPE.md` §4a item 4 puts that explicitly outside the
   delegated authority. It must go to the owner as a question.

**Out of this lane and handed over:** `routers/siteRoute.js` holds 12 of the 45
occurrences (site policy, voicemail-PIN, effective-policy routes). Another agent
owns that file and the company-settings route guards. They were measured for
this table and **not touched**.

**Also out of this lane, deliberately:** `routers/paymentRoute.js` (3 guards) and
`routers/planRoute.js` (4 guards) are billing. `docs/BUILD-SCOPE.md` §2 puts
billing in the owner's lane — IN PROGRESS (owner). Measured, not proposed, not
described as a gap.

### 4.6 How any flip must be tested

The Q-2 lesson applies directly. On `callQueueRoute.js:17` the validator runs
**before** the auth middleware and the guard:

```js
callQueueRoute.post("/save", validate(saveCallQueue), auth, (req,res,next) => RequirePermission(...)(...))
```

while on `faxRoute.js:21` the guard runs **before** the validator. A test body
that fails validation on the first shape dies at a 422 and never reaches the
gate — and the guard will look like it passed. Every flip test must state the
chain it is exercising:

`helmet → express-mongo-sanitize → hpp → Logger → AuthMiddleware → [validate] →
[RequireAdminRole] → RequirePermission → [ScopeListFilter] → handler`

and must pair the attack (403) with the control (200) from a user who
legitimately holds the permission.

---

## 5. Incidental correction — B-NEW-4 is live, not pending

`docs/PROGRAM-BOARD.md` line 64 records **B-NEW-4** as
`OPEN — owner decision`. It is not. It was deployed on 19 Sep and the release
log already records it LIVE VERIFIED. Confirmed here independently:

| Check | Result |
|---|---|
| `mcmPermissionModeStrict` in the running file | present, lines 68, 131, 195 |
| Control — invented marker in the same file | 0 |
| `PermissionGuard.js` mtime | **2026-09-19 10:59:37 UTC** |
| `PermissionGuard.js` md5 | `ad7734faa4d653f00c0c49e30d3b0f13` — the exact hash `docs/RELEASE-LOG.md` predicted (`203ffadd → ad7734fa`) |
| `default-api` process start | **Sat 19 Sep 13:50:20 UTC**, pid 2089285 |
| Process newer than file? | **Yes**, by 2h 51m |

**The board row should move to DEPLOYED / LIVE VERIFIED** with the release-log
row as its evidence. Not changed here — the board is a shared file and another
agent is editing adjacent rows this session.

---

## 6. Other findings from the sweep, outside this lane

Each needs an owner, and none of them is this patch set.

1. **`fs-configuration-manager` listens on `*:45334` and is reachable from the
   open internet.** Proved from 215: `curl http://104.194.8.181:45334/` →
   `HTTP/1.1 404 Not Found`, `X-Content-Type-Options: nosniff` — a Go HTTP
   server answering. It is not in the `MCM-APP-PORTS` DROP list, and it cannot
   be: **45334 is an ephemeral port and will change every time the service
   restarts.** Its `.env` configures `HTTP_LISTEN_ADDR` (the `127.0.0.1:9012`
   listener) and `HTTP_MEDIA_ADDR`; this third listener is configured nowhere.
   What it serves has not been established. This is switch-side Go source, not a
   dist patch — **voip-engineer's lane, and it should be looked at promptly.**

2. **Two tenant-api routes have no middleware whatsoever.**
   `POST /api/v1/webhook/send-voicemail` and
   `POST /api/v1/webhook/voicemail/send-email` — not `TenantAuthMiddleware`,
   not `PrivateCallAuth`, nothing. They send email. Gating them means editing
   `dist/routers/api.js`, which another builder touched on 19 Sep
   (`api.js.bak-agentcallseconds-20260919-145749`). **Own board row, own owner.**

3. **Ports reachable from the open internet that are not in the DROP list.**
   Probed from 215: `6389` (mcm-livekit-redis — **does require auth**; control:
   loopback-only `6379` answers `+PONG` without auth, so the probe
   discriminates), `4369` (epmd), `6060`, `7880` (livekit — probably by design
   for WebRTC), `8080` (kamailio WebSocket — by design). The redis one is
   password-protected, so this is posture, not an open door. Worth a review of
   whether the DROP list should be a default-deny allowlist instead of an
   enumeration that new services silently escape.

4. **`helpers/tenantHelper.js` is dead.** It posts to
   `/api/tenant/${action}`; tenant-api mounts everything under `/api/v1` and has
   no `/api/tenant/*` route (grep count 0; control: 116 routes found under
   `/api/v1`). Its one caller,
   `controllers/Tenant/TenantController.js:914`, therefore always 404s. Patched
   anyway for consistency; should be deleted. **Own board row.**

5. **`142.93.121.121` — the RETIRED host — holds a live root SSH session into
   181.** Seen in `ss -tnp state established`:
   `[::ffff:104.194.8.181]:22  [::ffff:142.93.121.121]:39076  sshd pid 2401667`.
   A machine the platform map says is a different product and out of scope has
   standing root access to the production box. **Owner question.**

6. **`tenant-api` writes 6.5 GB of request logs per day** (19 Sep) including
   full request bodies, to `/var/www/prod/tenant-api/logs/`, world-readable
   (`-rw-r--r--`). Those bodies carry tenant data. `PLATFORM-MAP.md` also
   records MySQL on `127.0.0.1:3306`; it is actually on `0.0.0.0:3306` with a
   19-address allowlist. Both are map/hygiene corrections, not exposures.

---

## 7. Change Card

> **What:** stop `tenant-api` answering on every network interface, then fit the
> lock it has never had.
> **Why:** it accepts "who you are" as a header with nothing verifying it, on
> 114 routes including cross-tenant writes.
> **Where:** 181 (`reliablesite`), `/var/www/prod/tenant-api/dist/` and
> `/var/www/prod/default-api/dist/`. Branch `security/service-hardening-20260920`.
> **Customer effect:** the bind change — one `pm2 restart tenant-api`, a few
> seconds of dropped in-flight requests, nothing visible afterwards. The auth
> change — nothing visible if the two steps are deployed in order; a
> platform-wide outage of reports and settings if they are not.
> **Risk:** bind change **low**. Auth step 1 **low**. Auth step 2 **medium** and
> order-dependent.
> **Testing:** the attack (public address refused / forged headers 401) paired
> with the control (loopback answers, real traffic keeps flowing with 200s).
> **Saving:** pushed to GitHub on its own branch.
> **Release:** **saved only.** Not merged, not deployed, not verified live.

---

## 8. Status

| Item | Status |
|---|---|
| SVC-BIND-1 tenant-api loopback bind | **CLAIMED** — patch written, rehearsed on a byte-identical copy on 215, md5 predicted. Not applied to 181. |
| SVC-AUTH-1 step 1, default-api sends the secret | **CLAIMED** — same. |
| SVC-AUTH-1 step 2, tenant-api requires the secret | **CLAIMED** — same, plus a bench behaviour rehearsal with controls. |
| Bind sweep, Tiers B / C / D | **OPEN** — Tier B needs a decision, Tier C needs evidence that does not exist yet. |
| Guard flip batch 1 (11 guards) | **OPEN** — measured and recommended, not written. |
| Guard rows needing an owner decision | **OPEN** — §4.5. |
| §6 items 1–6 | **OPEN** — handed to other lanes. |

Nothing above is CONFIRMED. The Auditor does that, from the real files, the
real commit and the real live result — and for these items the live result does
not exist yet, because nothing has been deployed.
