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

### B · Provider webhooks — open by necessity, verification NOT AUDITED

These are called by an outside system, so user auth is the wrong answer. What
this sweep does **not** establish is whether each one verifies the provider's
signature inside its handler. That is a separate piece of work and is listed
here as **NOT RUN**, not as safe.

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

**This is what this branch fixes.** Full evidence in
`backend-patches/default-api/public-write-guard/README.md`.

| Route | File:line | What it writes |
|---|---|---|
| `POST /api/contact/activity-call/save` | `contactRoute.js:71` | call activity into contact-api, tenant named by `accountcode` in the body |
| `POST /api/contact/activity-call-transcription/save` | `contactRoute.js:75` | a call transcript into contact-api, body passed through with no auth object at all |
| `POST /api/video/prosody/events` | `videoRoute.js:18` | meeting participant state |
| `POST /api/video/save-recording` | `videoRoute.js:19` | a webhook row plus recording metadata into video-api |
| `POST /api/v1/webhook/send-voicemail` | `smsV1Route.js:41` | voicemail notifications and socket pushes to a named tenant's users |
| `POST /api/v1/webhook/meeting/save-recording` | `smsV1Route.js:71` | recording metadata into video-api |

### D · Unexplained, NOT fixed here — each needs its own owner

Listed so nobody has to find them again. None of these is closed.

| Route | File | Note |
|---|---|---|
| `POST /api/livekit/{agent/profile,schedule-call/profile,agent/knowledge,chat/reply-charge,call/billing-check,session/event}`, `POST /api/livekit/calls/:room/end` | `livekitRoute.js` | The AI voice agent's own callbacks. **Two of them touch billing** (`reply-charge`, `billing-check`) and one ends a call. Same shape as the six in C and the strongest remaining candidate for the same guard. |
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

## The other HTTP listeners on 181

`ss -ltnp` and every `proxy_pass` under `/etc/nginx/conf.d/` and
`/etc/nginx/sites-enabled/`, read on 181, 21 Sep 2026.

| Listener | Bind | Reachable from the internet? |
|---|---|---|
| `default-api` (node) | `*:3000` | **Yes** — `ucaas-lb.conf:306` `location /` on `api2.mycountrymobile.com`. Also lines 208, 240, 283. The port itself is firewalled; the edge is not. |
| `socket-api` on `3003` | `*` | **Yes** — `ucaas-lb.conf:134`, `server_name socket2.mycountrymobile.com`. Its route-level sweep is **NOT RUN**: socket-api's dist is not in the live-bytes copy this document was built from, and it was not read. It needs the same sweep and its own row. |
| service on `39001` and `4502` | `*` | **Yes** — `ucaas-lb.conf:60` and `:76`, `server_name ucaas2.mycountrymobile.com`. **NOT IDENTIFIED** here. |
| recording-control python3 on `127.0.0.1:9100` | loopback | **Yes** — `ucaas-lb.conf:187`, `location /api/internal/recording-control/`. Its own auth was **NOT AUDITED**. |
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
