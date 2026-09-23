# Every HTTP route on 181 whose middleware chain contains no guard

Read on **104.194.8.181** (`ssh mcm-api-new`), 21 Sep 2026, strictly read-only.
Nothing was written, restarted or left behind on that host, and **no
state-changing HTTP request was sent to any host** to produce this document.

Status of this document: **TESTED**, not CONFIRMED. The method has a control
(below) and a suite in `tests/unauthenticated-sweep-test.mjs`; an auditor still
has to retest it.

## How the table was made, and why not with grep

`scripts/sweep-unauthenticated-routes.mjs` walks every router mounted in the
live `app.js`, finds each `router.<method>(...)` registration by balancing
brackets, splits its arguments at the top level so that
`(0, catchErrors)(handler)` stays one argument, and asks whether **any**
argument in the chain is a known guard. A route is called open only when none
is.

Rate limits, validators and `detectRequestSource` are deliberately **not**
guards. They shape a request; they do not establish who is asking.

**Two traps the first pass fell into, both fixed and both now in the suite:**

1. **Commented-out registrations.** `campaignRoute.js`, `callQueueRoute.js` and
   `contactRoute.js` all carry old `// router.post("/list", auth, ...)` lines.
   Counting them reported 68 routes as open that do not exist. Comments are
   stripped before anything is parsed.
2. **A guard named inside the handler.** A plain grep for `AuthMiddleware_1`
   over a route line calls a route guarded when the string only appears in the
   handler body. The sweep looks at the chain, not the line.

### The control, without which the numbers mean nothing

| Control | Expected | Result |
|---|---|---|
| `POST /api/contact/activity/list` — known guarded | found, **not** open, guard `AuthMiddleware_1.default` | as expected |
| `POST /api/video/get-event` — known guarded, by a *different* guard | found, **not** open, guard `PrivateCallAuth` | as expected |
| `POST /api/login` — known open by design | found, open | as expected |
| `/api/zzqq/not-a-real-route` — does not exist | absent | as expected |

So a "no guard" row here is a real absence, not a failed search.

## The count

**127 of 679** route registrations in the live `default-api` dist have no guard
in their middleware chain: 77 writes and 50 reads.

## default-api — the open routes, classified

`default-api` binds `*:3000`. `iptables -S MCM-APP-PORTS` on 181 DROPs new
connections to 3000-3022 from everything except loopback, `104.194.8.181/32`
and `172.16.0.0/12` — so the **port** is closed. But nginx
(`/etc/nginx/conf.d/ucaas-lb.conf:164` `server_name api2.mycountrymobile.com`)
has a `location /` at line 294 that `proxy_pass`es to `127.0.0.1:3000` with no
allowlist, so **everything below is reachable from the public internet** unless
a more specific `location` catches it first.

**Control that edge blocking works and is simply not applied here:** the same
file returns `403` for `^/api/(purchase-did|didw/order)/?$` (line 291) and `404`
for `^/api-docs(/|$)` unless `$apidocs_allowed` (line 281).

### A · Public by design — correct as they are

| Route | File | Why it is fine |
|---|---|---|
| `POST /api/login`, `/api/registeration`, `/api/forgot-password`, `/api/verify-password`, `/api/send-otp`, `/api/send-otp-signup`, `/api/verify-otp`, `/api/auth/google`, `/api/login/crm` | `authRoute.js` | You cannot require a session to create one. |
| `GET /api/auth/sso/{resolve,start,callback}`, `GET/POST /api/auth/sso/saml/:company_uuid/{login,acs,metadata}` | `authRoute.js` | SSO handshake. The SAML ACS is signature-verified by the SAML library, not by middleware. |
| `POST /api/invite/inspect`, `/api/invite/accept` | `inviteRoute.js` | The invite token *is* the credential. |
| `GET /prov/*` | `provisioningRoute.js` | Desk-phone provisioning; the URL carries a per-device secret. |
| `POST /api/v1/meeting/validate`, `/validate/password`, `/leave-meeting`, `/detail/:meetingId` | `smsV1Route.js` | Guest meeting join. |
| `POST /api/video/meeting/feedback/save`, `/meeting/hash/decode` | `videoRoute.js` | Guest meeting; both carry `RateLimit`. |

### B · Provider webhooks — NOW READ, and almost none of them verify anything

These are called by an outside system, so user auth is the wrong answer. Every
handler has now been read: **`docs/PROVIDER-WEBHOOK-VERIFICATION-181-2026-09-21.md`**
has the table, with the control (the verification grep returns 20 over
`AuthController.js` and 0 over `SmsController.js`).

Summary: only Meta's **GET** subscribe handshake verifies anything. The CRM,
fax, brand-campaign and SMS webhooks verify **nothing**, and
`POST /api/v1/webhook/sms/inbound-sms` lets anyone who knows a customer's DID
put a fabricated text in that customer's inbox and record a forged `STOP` as
that customer's opt-out. It is **OPEN**: no signing secret for that provider
exists in config, and inventing one is what must not happen. Three routes
(`payment/webhook/payment-status`, `didw/callback`,
`identity/did/assign/callback`) were **not read** and are unknown, not safe.

`POST /api/crm/{hubspot,salesforce,zoho,pipedrive,monday,zenddesk}/webhook`,
`GET/POST /api/crm/ms_teams/outlook/webhook`, `GET /api/crm/callback`
(`crmRoute.js`) · `POST /api/fax/webhook/{inbound,failover}` (`faxRoute.js`) ·
`GET/POST /api/omni/webhook/meta`, `GET /api/omni/auth/facebook/{start,callback}`
(`omniRoute.js`) · `POST /api/payment/webhook/payment-status`
(`paymentRoute.js`) · `POST /api/didw/callback`, `POST /api/identity/did/assign/callback` ·
`GET/POST /api/v1/webhook/{inbound,facebook,fax,fax-failover}`,
`POST /api/v1/webhook/{sms/inbound-sms,get-brand-campaign-event}`,
`POST /api/v1/sms/webhook` (`smsV1Route.js`).

### C · Unexplained — no caller, no traffic, and they write

**GUARDED BY THIS PACKAGE.** Full evidence in
`backend-patches/default-api/public-write-guard/README.md`.

| Route | File:line | What it writes |
|---|---|---|
| `POST /api/contact/activity-call/save` | `contactRoute.js:71` | call activity into contact-api, tenant named by `accountcode` in the body |
| `POST /api/contact/activity-call-transcription/save` | `contactRoute.js:75` | a call transcript into contact-api, body passed through with no auth object at all |
| `POST /api/video/prosody/events` | `videoRoute.js:18` | meeting participant state |
| `POST /api/video/save-recording` | `videoRoute.js:19` | a webhook row plus recording metadata into video-api |
| `POST /api/v1/webhook/send-voicemail` | `smsV1Route.js:41` | voicemail notifications and socket pushes to a named tenant's users |
| `POST /api/v1/webhook/meeting/save-recording` | `smsV1Route.js:71` | recording metadata into video-api |

### C2 · The seven LiveKit routes — ALSO GUARDED BY THIS PACKAGE

`POST /api/livekit/{agent/profile, schedule-call/profile, agent/knowledge,
chat/reply-charge, call/billing-check, session/event}` and
`POST /api/livekit/calls/:room/end` (`livekitRoute.js:11-17`).

They are **not** LiveKit Cloud webhooks. Their callers are the platform's own
agents on 181 — `/opt/mcm-livekit/services/chat-agent/server.mjs:351-352,430`
and `call-agent/agent_runtime/db.py:28-29,52,88,309,325,391` — and **both
already send** `Authorization: Bearer <secret>` whose fingerprint is identical
to default-api's `PRIVATE_CALL_SECRET` (md5 `4ba642f1fd8a`, length 259, compared
as md5s, never as values). So the sender already sends what the requirer will
require: no caller-side change, and the ordering constraint is satisfied by
construction rather than by a rollout step.

default-api holds **no** `LIVEKIT_API_KEY` or `LIVEKIT_API_SECRET` (grep over
its `.env` returns nothing), so verifying LiveKit's signed-webhook JWT here
would have meant inventing a scheme against a caller that does not sign.

**Billing boundary:** `chat/reply-charge` and `call/billing-check` belong to
another team's section. This package changes **no billing logic and no billing
permission**. It only refuses input that cannot prove who sent it. The billing
code behind the guard is untouched.

**Call ending:** `calls/:room/end` also needs the tenant proof being built on
`origin/security/call-control-tenant-proof-20260921`. That lane owns the
switch-side guard and this package does **not** duplicate it. This guard answers
"is the caller our own agent"; that lane answers "may this call be ended".
Both are needed; neither replaces the other.

### D · Unexplained, NOT fixed here — each needs its own owner

Listed so nobody has to find them again. None of these is closed.

| Route | File | Note |
|---|---|---|
| `POST /api/did/inventory/{available,hold,release,claim}`, `POST /api/did/{country-list-V2,region-list}` | `didRoute.js` | inventory writes |
| `POST /api/dnc/complaints` | `dncRoute.js` | writes a complaint |
| `POST /api/payment/initial-plan-payment` | `paymentRoute.js` | a payment path with no session |
| `POST /api/plan/{calculate-tax,customize-plan}` | `planRoute.js` | |
| `POST /api/ai/user/create-account-demo` | `aiRoute.js` | creates an account |
| `POST /api/calendar/webhook/schedule/task` | `calendarRoute.js` | |
| `POST /api/user/contacts`, `GET /api/user/{me,send-message,get-virtual-number,temp-user/:uuid}` | `userRoute.js` | |
| `POST /api/validator/did` | `validatorRoute.js` | |
| `POST /api/tenant/:action` | `tenantRoute.js` | a catch-all proxy. `patch_tenant_client_auth_header.py`'s notes say its single caller always 404s; verify before touching. |
| `POST ?/v1RouteOld/webhook/incoming-sms` | `v1RouteOld.js` | the router is not mounted in the live `app.js` — dead file, still on disk |
| `GET /api/zapier/v1/*` (5 routes) | `ZapierRoute.js` | |
| `GET /api/media/direct/:uuid/:type/:file_name`, `/api/media/url/*` | `mediaRoute.js` | media by path; see the direct-media lane |

### E · Known already, owned elsewhere — cited, not redone

`GET /api/did/list`, `GET /api/did/owned-list`, `GET /api/plan/list` and the
`/api/didw/*` family are owned by the **api-guard-truth** and **lane-u**
packages in the release candidate. `POST /api/user/info/via/email` is **S-1**.
They appear in the sweep — which is itself a positive control that the method
finds routes other people have already proved are open — and are not touched
here.

## The 19 September requests from 2a01:7a7:2:33a0:225:90ff:fefa:37a4

An earlier version of this branch's package README described these as "a person
trying routes by hand from outside" and implied hostility. **That framing was
wrong**, and the fuller log read below is why. The facts, so the owner can
decide; no attribution is offered.

**The address in the retained window (10–21 Sep), across every vhost on 181:**

| | |
|---|---|
| Total requests | **3,656** |
| Vhosts touched | `api2`, `socket2`, `ucaas-portal`, `db-ucaas` |
| Days active | 11 Sep (212), 12 Sep (1090), 13 (14), 14 (48), 15 (475), 16 (233), 17 (273), 18 (121), **19 Sep (961)**, 20 (64), 21 (165) |
| User agents | Linux Firefox/Chrome desktop (1037), `curl/8.5.0` (777), `python-httpx/0.27.2` (726), **Android 14** (561), macOS (365), Chrome/128 (88) |
| Status spread | 200 (1642), 404 (501), 204 (415), 401 (412), 304 (392), 400 (114), 422 (86), 429 (41) |
| `POST /api/socket-verify` answered **200** | **685 times** — that route requires a valid session, so this address held one |

That is five device profiles including a phone, browser `OPTIONS` preflights,
`/Organisations/*.png` favicon fetches, query strings of the form
`?trace1789122973` and `?hit1789123061`, and probes for paths that do not exist
(`/api/zzz-nothing`, `/api/signupx/status`). It is the shape of development and
testing against the platform, not of an outside intrusion.

**The 19 Sep 11:58–12:08 sequence specifically:**

| Time (UTC) | Request | Status |
|---|---|---|
| 11:58:18 | `POST /api/video/save-recording` | 200, 30b, Chrome UA |
| 11:59:15 | `POST /api/video/save-recording` | 200, 30b, `curl/8.5.0` |
| 12:07:47 | `POST /api/v1/webhook/inbound` | 200 |
| 12:07:48 | `GET /api/v1/webhook/inbound` | 200 |
| 12:07:48 | `POST /api/v1/webhook/facebook` | 200 |
| 12:07:48 | `GET /api/v1/webhook/facebook` | 200 |
| 12:07:49 | `POST /api/v1/webhook/sms/inbound-sms` | **500** |
| 12:07:49 | `GET /api/v1/webhook/sms/inbound-sms` | 404 |
| 12:07:49 | `POST /api/v1/webhook/get-brand-campaign-event` | 200 |
| 12:07:49 | `GET /api/v1/webhook/get-brand-campaign-event` | 404 |
| 12:07:50 | `POST /api/v1/webhook/inbound` | 200 |

**What those successful POSTs wrote — checked read-only, counts and ids only.**
`mycountrymobile_db.webhooks` on 181 (`SELECT` only, no customer content read):

- 14 rows in 11:55–12:10 on 19 Sep. Two of them, **ids 3649 and 3650**, carry
  `created_at` 11:58:18 and 11:59:15 — the two `save-recording` POSTs, matched
  to the second. Four more, **ids 3651–3654**, at 12:07:47–12:07:48.
- **Control / context:** the table holds 3,658 rows in total, ids 1–3658,
  spanning 2026-07-28 10:25:35 to **2026-09-19 12:07:50**. The newest row in the
  entire table is the last request of that sequence. Nothing has written to
  `webhooks` since.

So the writes were real, they are identifiable, they are six rows of webhook
payload, and they are the only thing that has used those routes.

**One thing the owner should weigh, without me drawing the conclusion:** the
project's own records note a separate remote-control-agent incident on 19–20
September (`vps-agent-incident-19sep.md`). These requests fall inside that
window. They are *also* entirely consistent with the platform's own audit and
test work, which is what the 685 authenticated `socket-verify` calls and the
Android and macOS browser sessions suggest. **I am not attributing this.** The
facts above are what the logs contain; whoever knows which machine holds that
address can close the question in a minute.

## tenant-api — the same sweep, and it found two nobody has named

`/var/www/prod/tenant-api/dist/routers/api.js`, same live-bytes copy, same
method (the router variable is `this.router` and the guard is
`TenantAuthMiddleware`): **4 of 106** route registrations have no guard, and all
four are writes.

| Route | Named by `patch_tenant_internal_auth.py`? |
|---|---|
| `POST /api/v1/webhook/send-voicemail` | yes — "no middleware at all … they send email" |
| `POST /api/v1/webhook/voicemail/send-email` | yes |
| `POST /api/v1/ai/agent-data` | **no** |
| `POST /api/v1/tenant/company-list` | **no** |

The first two are owned by that package. **The last two are unowned and need a
board row.** They are not reachable from the internet today (tenant-api's port
is not proxied by any nginx `location` — see the table below), so they are a
lower severity than class C above, but "only reachable from inside the box" is
exactly the assumption `patch_tenant_internal_auth.py` exists because we do not
want to keep making.

## socket-api — the HTTP surface, swept

`/var/www/prod/socket-api/dist/src/index.js`, md5
**93518945669af4363c6c261adae54400**, read on 181 and md5-verified after copying
to 215. It is a webpack bundle, so the module sources are embedded as escaped
string literals; they were unescaped for reading only.

**23 HTTP route registrations**, all `POST`, mounted by `app.use(router)` at
bundle line 1834. Socket **events** are the call-control lane's; only the HTTP
surface is below.

| Route | Middleware | Effect |
|---|---|---|
| `POST /api/update-asr` | **none** | publishes an ASR update event on NATS |
| `POST /api/v1/callcenter-update-webhook` | **none** | publishes `user.call.activity` on NATS with the raw body |
| the other 21, incl. `push-inbound-sms`, `notification-send`, `user/role-update`, `user/wallet-updated`, `transfer-call`, **`monitor-call`**, `publish-event`, `meeting/update`, `storage-limit-data`, `video-recording-file` | `InternalServerCall` | each publishes a NATS event |

### `InternalServerCall` — found, and it is not a source restriction

The earlier lane recorded that `InternalServerCall.js` "was never found". It is
not a separate file in the dist: **webpack inlined it**, at bundle line 1416.
Its whole rule is:

```js
const allowedHost = "localhost";
const allowedHostPrefixes = ["10.0.20.", "10.0.10."];
const host = req?.hostname;
if (host == allowedHost || allowedHostPrefixes.some((p) => host.startsWith(p))) next();
else return res.status(403)...
```

**`req.hostname` is derived from the `Host` header.** It is supplied by the
caller, not observed from the connection. So this middleware does not test where
a request came from; it tests what the request *claims*. Anything that can open
a socket to `127.0.0.1:3003` — any process on 181, any container on the docker
bridge — passes it by sending `Host: localhost`.

Two further facts, neither of which I turned into a claim:

- nginx's `socket2` block sends `proxy_set_header Host $host`
  (`ucaas-lb.conf:137`), i.e. the client's own `Host` header. Whether a request
  arriving from the internet with `Host: localhost` is *routed* to this block
  depends on which server block is the implicit default for `443` — no
  `default_server` is set on 443 anywhere in `/etc/nginx` (both lines are
  commented out in `sites-available/default`). **NOT RUN:** determining this
  would need a request, and none was sent.
- The prefixes `10.0.20.` / `10.0.10.` match no address on 181 (the box is
  `104.194.8.181`, docker is `172.x`). They look like another environment's LAN.

**Recorded, not fixed.** Two routes have no middleware and are the same shape as
the ones this branch closes; the `InternalServerCall` defect affects 21 more and
is a change to a webpack bundle, which is a different delivery problem from a
plain dist file. Both need their own board rows: **S-API-1** (the two bare
routes) and **S-API-2** (`InternalServerCall` trusts the `Host` header).

## The other HTTP listeners on 181

`ss -ltnp` and every `proxy_pass` under `/etc/nginx/conf.d/` and
`/etc/nginx/sites-enabled/`, read on 181, 21 Sep 2026.

| Listener | Bind | Reachable from the internet? |
|---|---|---|
| `default-api` (node) | `*:3000` | **Yes** — `ucaas-lb.conf:306` `location /` on `api2.mycountrymobile.com`. Also lines 208, 240, 283. The port itself is firewalled; the edge is not. |
| `socket-api` on `3003` | `*` | **Yes** — `ucaas-lb.conf:134`, `server_name socket2.mycountrymobile.com`. Its route-level sweep is **NOT RUN**: socket-api's dist is not in the live-bytes copy this document was built from, and it was not read. It needs the same sweep and its own row. |
| `uvicorn` (python ASGI) on `127.0.0.1:4502` | loopback | **Yes** — `ucaas-lb.conf:76` under `ucaas2.mycountrymobile.com`. Its own auth was **NOT AUDITED**. |
| `39001` | — | **No listener at all** at the time of reading (`ss -ltnp` shows nothing on 39001), yet `ucaas-lb.conf:60` proxies to it. A dead upstream: requests 502. Worth a row so somebody removes the `location` or restores the service. |
| recording-control python3 on `127.0.0.1:9100` | loopback | **Yes** — `ucaas-lb.conf:187`, `location /api/internal/recording-control/`. Its own auth was **NOT AUDITED**. |
| `8095` (the AI service `mcm-ai.conf` proxies to) | — | **No listener at all** at the time of reading. Another dead upstream behind a live `location`. |
| `livekit-server` on `*:7880` | **public bind**, not loopback | Proxied at `mcm-ai.conf:64` *and* bound on all interfaces. Whether `MCM-APP-PORTS` covers 7880 was **NOT CHECKED** — the rule covers 3000-3022. Worth a row. |
| `/opt/status-monitor` node on `127.0.0.1:4610` | loopback | **Yes** — `conf.d/status-monitor.conf:27`. |
| AI service on `127.0.0.1:8095`, LiveKit on `7880` | loopback | **Yes** — `conf.d/mcm-ai.conf:12,24,38,52,64`. |
| prosody / jicofo (meet) | loopback | **Yes** — `sites-enabled/meet2.mycountrymobile.com.conf:112,138,148,182`. |
| `tenant-api` and the other node services on 3001-3022 (except 3003) | `*` | **No** — firewalled by `MCM-APP-PORTS` and proxied by no `location` found in either nginx directory. |
| node on `127.0.0.1:3035`, `fs-configuration-manager` on `9012`, python3 on `9000/9001/9002/9006/9081`, `nats-server` on `8222` | loopback | No |
| `turnserver` on `104.194.8.181:3478/5349` | public | Yes, by design (TURN). Not HTTP. |

An earlier draft of this table said socket-api, status-monitor and the AI
service were not internet-reachable. That was wrong — it had been written from
`ucaas-lb.conf` alone, without reading the other two nginx directories. The
correction is recorded here rather than quietly edited out.

## What is verified and what is assumed

- **Verified, on 181:** the route table above, from the live dist bytes whose
  md5s were matched against `/var/www/prod/default-api/dist`; the nginx
  configuration; `iptables -S MCM-APP-PORTS`; `ss -ltnp`; the access-log counts.
- **Assumed, NOT RUN:** that each provider webhook in class B verifies its
  provider's signature inside the handler. Nobody has read those handlers.
- **NOT RUN:** the route-level sweep of **socket-api** (port 3003), which *is*
  internet-reachable through `socket2.mycountrymobile.com`. Its dist was not
  read. This is the largest remaining gap in this document.
- **NOT RUN:** the auth of the recording-control service on 9100, of the
  services on 39001 and 4502, and of the AI service on 8095 — all reachable.
- **Not done on purpose:** no request of any kind was sent to
  `api2.mycountrymobile.com` to confirm reachability. The reachability claim is
  read from the running configuration, and from log lines showing that an
  outside address already reached one of these routes (see the package README).
