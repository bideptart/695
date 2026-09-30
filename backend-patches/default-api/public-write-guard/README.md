# PWG-1 · Six unauthenticated write routes in default-api

**Status: TESTED.** Not CONFIRMED, not deployed. Nothing was installed,
restarted or changed on any live host to produce this package. No
state-changing HTTP request was sent to any host.

## In one paragraph, for the owner

Six web addresses on our API accept data from anyone on the internet and save
it, without ever asking who is sending it. One of them attaches a call
transcript to a company's call; the sender picks which company. The good news
is that we can find no sign anyone is using these addresses legitimately, and
no sign they were used at all — except twice, on 19 September, by someone from
outside who was clearly trying them by hand. This change puts the same internal
password in front of all six that the rest of our own machines already use, and
it starts in "watch only" mode so your developer can check nothing legitimate
breaks before turning it on.

## The routes this package closes

Eleven, in four routers: the six below, plus the seven LiveKit agent routes in
`livekitRoute.js` (see "LiveKit" further down — thirteen minus the two counted
once). Every one carries the same `PUBLIC_WRITE_GUARD` switch and the same
credential.

## The six routes

All read from the live bytes of `/var/www/prod/default-api/dist` on
**104.194.8.181** (`ssh mcm-api-new`), 21 Sep 2026, md5-matched against the
copy in `backend-patches/live-bytes-181/20260921T1830Z/`.

| # | Route | File:line | What it writes | Can the caller name any tenant? |
|---|---|---|---|---|
| 1 | `POST /api/contact/activity-call/save` | `contactRoute.js:71` | call activity, via `ContactApiService.callContactApi("contact/activity-call/save")` | **Yes.** `ContactController.js:462` looks up the extension with `company_uuid: requestData.accountcode` — the company comes from the body. |
| 2 | `POST /api/contact/activity-call-transcription/save` | `contactRoute.js:75` | a call transcript, into contact-api | **Yes, and worse.** `ContactController.js:523` forwards `request.body` with **no auth object at all** — contact-api receives no identity to scope by. |
| 3 | `POST /api/video/prosody/events` | `videoRoute.js:18` | meeting participant state, `VideoController.changeOngoingVideoStatus(body)` | Yes — the room name is in the body. |
| 4 | `POST /api/video/save-recording` | `videoRoute.js:19` | a row in `WebhookModel` **plus** recording metadata into video-api | Yes — `meetingId` is in the body. |
| 5 | `POST /api/v1/webhook/send-voicemail` | `smsV1Route.js:41` | voicemail notifications: a tenant-api call, then a socket push and a notification per user | Yes — `SmsController.js:762` resolves users from the body. |
| 6 | `POST /api/v1/webhook/meeting/save-recording` | `smsV1Route.js:71` | recording metadata into video-api. The handler carries the comment `// TODO: Need to check and verify user data is correct or not` (`VideoController.js:416`). | Yes. |

**In plain English, the worst case:** anyone on the internet can attach a
fabricated transcript, a fabricated call record or a fabricated recording to any
company's call, and can make any company's users receive a voicemail
notification for a voicemail that does not exist.

**In-file controls, so the absence of a guard is not a bad grep:**
`contactRoute.js` names `AuthMiddleware_1.default` on lines **70 and 80** —
immediately either side of 75. `videoRoute.js` uses `PrivateCallAuth` on 17,
`RateLimit` on 20 and `AuthMiddleware` on 21-22: four guards in a seven-line
file, and 18-19 have none.

## Reachability

`default-api` binds `*:3000`; `iptables -S MCM-APP-PORTS` on 181 DROPs new
connections to 3000-3022 except from loopback, `104.194.8.181/32` and
`172.16.0.0/12`. But nginx (`/etc/nginx/conf.d/ucaas-lb.conf:164`,
`server_name api2.mycountrymobile.com`) has `location /` at line 294 →
`proxy_pass http://127.0.0.1:3000` at line 306, with no allowlist.

**Control that edge blocking exists and simply is not applied here:** the same
file returns 403 for `^/api/(purchase-did|didw/order)/?$` (line 291) and 404 for
`^/api-docs(/|$)` unless `$apidocs_allowed` (line 281).

**A correction to an earlier version of this file.** It described the log lines
below as "a person trying routes by hand from outside" and implied hostility.
Reading the whole retained window rather than one minute of it shows that
address made **3,656 requests over 11 days across four vhosts, from five device
profiles including an Android phone, with 685 authenticated `socket-verify`
200s**. That is development and testing traffic, not an intrusion. The full
figures, the six database rows those POSTs wrote, and the fact that the window
overlaps the project's own 19-20 Sep remote-agent incident are in
`docs/UNAUTHENTICATED-ROUTES-181-2026-09-21.md`. **No attribution is drawn
there or here.** What the lines below still prove — and all this package needs
them to prove — is that the route is reachable and answers an unauthenticated
POST with 200.

**Reachability is not assumed — it is in the logs.** `/var/log/nginx/api_access.log*`
on 181 (10-21 Sep, 1,760,397 requests) records:

```
2a01:7a7:2:33a0:225:90ff:fefa:37a4 - - [19/Sep/2026:11:58:18 +0000] "POST /api/video/save-recording HTTP/2.0" 200 30 "-" "Mozilla/5.0 ... Chrome/124.0 ..."
2a01:7a7:2:33a0:225:90ff:fefa:37a4 - - [19/Sep/2026:11:59:15 +0000] "POST /api/video/save-recording HTTP/2.0" 200 30 "-" "curl/8.5.0"
```

One public address, one minute apart, a browser user-agent then `curl`, both
**200**. The same address swept seven other `/api/v1/webhook/*` paths at
12:07:47-12:07:50 the same day. That is a person trying routes by hand from
outside, and it is the behavioural proof that `location /` exposes them. It is
**not** attributed: it may be a developer, a prior audit, or neither. It should
be looked into on its own.

## WHO CALLS THEM LEGITIMATELY — the load-bearing question

An unauthenticated route is often a webhook a real machine calls, and adding
user auth to a webhook is an outage. So this was established before anything
was written.

### Code, on 181

`grep -rIl` for each path over `/var/www/prod` (all 25 services), `/opt`,
`/etc/freeswitch`, `/etc/prosody`, `/etc/jitsi`, `/usr/share/jitsi-meet`,
`/usr/share/freeswitch`, `/etc/nginx`:

| Path fragment | Hits outside default-api's own dist |
|---|---|
| `activity-call/save` | `contact-api` only — the **downstream** route default-api calls, not a caller |
| `activity-call-transcription/save` | none |
| `prosody/events` | `chat-api/dist/src/index.js`, which **defines its own** `/api/v1/prosody/events` — so prosody points at chat-api, not at default-api |
| `save-recording` | `video-api` only — again the downstream route |
| `send-voicemail` | `tenant-api` only — again the downstream route |

**Control, same grep shape:** `contact/blocked/add` finds
`contact-api/dist/src/index.js` and its request logs. So the search does find
callers when there are callers.

### Code, on 215

Same grep over `/home/ucaas/UCAAS/mcm-repos` (all backend repos) finds only
default-api's own `src/` and the same downstream definitions. Over the unified
frontend's `src/`: **zero** for all six. **Control:** the same grep for
`contact/activity/list` finds `src/services/api/routes.tsx`.

### What the real pipelines use instead

The switch-side recording, transcription and voicemail pipelines all post to
`/api/internal/*` and `/api/media/*`, which are already behind `PrivateCallAuth`:

- `/opt/recording-upload.sh:47-48` → `http://127.0.0.1:3000/api/{media,internal}`
- `/opt/call-transcribe.py:22-23` → the same
- `/opt/voicemail-process.py:24-25` → the same
- `/opt/asr-transcript-link.py:24,49-50` → `POSTs /api/internal/call-recording`

`internalRoute.js` carries `PrivateCallAuth` on every one of its routes,
including `/call-recording`, `/voicemail-process`, `/missed-call` and
`/call-transcribe`. **The six routes in this package are the superseded twins of
those.**

### Traffic

| Log | Window | `/api/contact/activity-call/save` | `…-transcription/save` | `/api/video/prosody/events` | `/api/video/save-recording` | `/api/v1/webhook/send-voicemail` | `…/meeting/save-recording` |
|---|---|---|---|---|---|---|---|
| nginx `api_access.log*` (edge) | 10-21 Sep, 1,760,397 lines | 0 | 0 | 0 | **2** (the probes above) | 0 | 0 |
| `default-api/logs/requests-*.log` (app, sees loopback and docker callers too) | 09-21 Sep | 0 | 0 | 0 | **2** (the same two) | 0 | 0 |

**Controls for the app log:** `/api/user/info` → 2,623 lines on 19 Sep alone, so
the grep shape finds traffic. The logger is `app.use(Logger_1.default)` at
`app.js:139`, mounted **before** every router (`app.js:181` onward), so a
request that reached default-api at all is in that file.

**Honest limits of this evidence.** The retained window is 13 days, not
forever. A webhook that fires once a quarter would not appear. That is exactly
why this ships in report mode rather than as a route deletion.

## Classification and the fix

All six are **class (a) INTERNAL machine-to-machine**, with **class (d)
zero-caller evidence**. They are guarded rather than deleted because deleting a
mount in a hand-patched live dist is the harder thing to undo, and because a
one-word environment change closes the hole just as completely. The owner's
developer may delete them later on this same evidence.

The credential is **`PRIVATE_CALL_SECRET` as a Bearer token**, checked exactly
as `middlewares/PrivateCallAuth.js` checks it (sha256 then `timingSafeEqual`).
That is the scheme `internalRoute.js` already requires and campaign-api already
sends. **No second scheme is invented.** On top of it the source must be
loopback, the docker bridge `172.16.0.0/12`, or the box's own address — the same
set `iptables -S MCM-APP-PORTS` already trusts for port 3000.

### There is no caller-side patch to ship, and that matters

Step-1/step-2 ordering (`patch_tenant_client_auth_header.py` then
`patch_tenant_internal_auth.py`) exists because tenant-api has callers that must
start sending the header first. **These six routes have no caller to update** —
that is the finding. So the order here is simply:

1. apply this patcher, reload, leave `PUBLIC_WRITE_GUARD` unset (report)
2. watch `publicWriteGuard: would-refuse` in the pm2 log for a full business day
3. zero lines → set `PUBLIC_WRITE_GUARD=enforce`, reload
4. any lines → **stop and read them**; they name a caller nobody accounted for

If a legitimate caller is ever added, it sends
`Authorization: Bearer $PRIVATE_CALL_SECRET` from inside the box, which is what
every other internal caller on 181 already does.

## LiveKit — seven more routes, and no caller-side change

`livekitRoute.js:11-17` registers seven bare routes. They are **not** LiveKit
Cloud webhooks: their callers are the platform's own agents on 181,
`/opt/mcm-livekit/services/chat-agent/server.mjs` (lines 351-352 build the URLs,
line 430 sends `authorization: Bearer ${privateToken}`) and
`call-agent/agent_runtime/db.py` (lines 28-29 send
`Authorization: Bearer {CONFIG.agent_api_secret}`; lines 52, 88, 309, 325 and
391 are the five call sites).

**Both already send the secret this guard checks.** `config.py:55-60` resolves
`agent_api_secret` from `AGENT_API_SECRET` then `MCM_PRIVATE_CALL_SECRET`;
`/opt/mcm-livekit/secrets/.env` sets both, and each has md5 `4ba642f1fd8a`
length 259 — identical to default-api's `PRIVATE_CALL_SECRET`. Compared as
md5s of the values; the values were never printed, logged or copied anywhere.

So for these seven the sender already sends what the requirer will require. The
rollout order is satisfied by construction, not by a step someone has to
remember.

default-api holds **no** `LIVEKIT_API_KEY` or `LIVEKIT_API_SECRET`, so
implementing LiveKit's signed-webhook JWT check here would have meant inventing
a scheme against a caller that does not sign one.

### Two boundaries this package does not cross

- **Billing.** `chat/reply-charge` and `call/billing-check` are another team's
  section. **No billing logic and no billing permission is changed.** The guard
  refuses input that cannot prove who sent it; everything behind it is
  untouched.
- **Ending a call.** `calls/:room/end` also needs the tenant proof being built
  on `origin/security/call-control-tenant-proof-20260921`. That lane owns the
  switch-side guard and this package does **not** duplicate it. This guard
  answers "is the caller our own agent". That lane answers "may this call be
  ended". Both are needed and neither replaces the other.

## Chain position — one row per live file

A release engineer is proving one chain per live file. This patcher's position:

| Live file | Packages that patch it | Marker(s) already in the live file | This patcher's position | md5 it accepts |
|---|---|---|---|---|
| `routers/contactRoute.js` | `patch_permissions_shadow.py`; `blocked-numbers/patch_default_api_blocked_numbers.py`; `blocked-numbers/patch_default_api_blocked_reach.py`; **this** | `MCM_PERM_SHADOW_V1` (the blocked-numbers bytes are present but carry no marker) | **last** | `cfab70f66a38b9f5d351fc1d939d3123` |
| `routers/videoRoute.js` | **this** only | none | **first and only** | `eba851476b0e355a06dd83ecbbaaa3e2` |
| `routers/smsV1Route.js` | `patch_permissions_shadow.py`; **this** | `MCM_PERM_SHADOW_V2` | **last** | `1027dcb567b4555281dc1ccbc7f02bf2` |
| `routers/livekitRoute.js` | **this** only | none | **first and only** | `b15cf02c063c0e5a1f81dfc632c72722` |
| `middlewares/PublicWriteGuard.js` | **this** only — the file does not exist on 181 yet | n/a | creates it | n/a |

If any of those md5s has moved by deploy day, re-read the live bytes, confirm
the anchors, and pass `--accept-md5 <new hex>`. The patcher refuses a file it
was not written for with **exit 3** rather than guessing.

## Usage

```
python3 patch_public_write_guard.py            /var/www/prod/default-api/dist   # dry run, THE DEFAULT
python3 patch_public_write_guard.py --apply    /var/www/prod/default-api/dist
python3 patch_public_write_guard.py --rollback /var/www/prod/default-api/dist
```

Dry run writes nothing anywhere under the target — proved by a whole-tree
fingerprint in the contract test, not by reading the three files. Apply backs
up in the same step. A second apply is a no-op. Rollback is two-phase: every
backup and marker is verified before anything is restored.

## Environment

| Variable | Default | Meaning |
|---|---|---|
| `PUBLIC_WRITE_GUARD` | unset = **report** | Only the literal `enforce` refuses. A typo is report, never enforce. |
| `PRIVATE_CALL_SECRET` | already set on 181 | The credential. Unset ⇒ every request is refused in enforce, with reason `secret-not-configured`. |
| `PUBLIC_WRITE_GUARD_OWN_IPS` | `104.194.8.181` | Extra source addresses treated as internal. |

Note the asymmetry with `TENANT_INTERNAL_AUTH`, which defaults to enforce: that
is deliberate and was asked for. A security control a missing variable can
disable is normally wrong, so **report is a rollout step here, not the resting
state.** Step 3 above is not optional.

## Auditing a refusal — a seam, and why not the C9 writer

Every refusal carries `outcome: "denied"` and `statusCode`, which is exactly the
shape `auditOutcome.normaliseOutcome` accepts
(`backend-patches/default-api/audit-outcome/install/helpers/auditOutcome.js`),
so no second vocabulary is introduced. But the guard **writes nothing to the
audit table**, and calls a seam instead (`PublicWriteGuard(route, { audit })`).

That is deliberate: C9's write path depends on `company_audit_logs.outcome` and
`.status_code`, added by `migrations/20260920120000-company-audit-logs-outcome.js`,
**which has not been run on 181** — and by the programme's standing rule a
migration is never run there by a builder. A denial recorded into a table with
no `outcome` column is indistinguishable from a success, which is worse than
the log line. So until that migration is applied by the owner's developer, the
`publicWriteGuard: would-refuse …` line in the pm2 log **is** the record, and
wiring the seam to the C9 writer is a one-line change afterwards.

An audit callback that throws is caught and ignored — auditing must never
decide whether a request is allowed. There is a test for that.

## Tests

```
node   backend-patches/default-api/public-write-guard/tests/public-write-guard-test.cjs
python3 backend-patches/default-api/public-write-guard/tests/patcher_contract_test.py
```

Both are in `npm run test:core`. The first is a PAIR harness: for every attack
there is the legitimate internal caller that must still be allowed, in **both**
modes, plus a mutant the suite must catch. The second drives the patcher
against local copies of the real live bytes.

## After deploy — what an auditor should run, in this order

**The legitimate caller first.** A 403 on its own proves only that something
broke.

1. **Control, from 181 itself:**
   `curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:3000/api/video/save-recording -H "Authorization: Bearer $PRIVATE_CALL_SECRET" -H 'Content-Type: application/json' -d '{"meetingId":"pwg-audit-probe"}'`
   → expect **200** in both modes. If this is not 200, stop; the guard is
   refusing an internal caller and must be rolled back.
2. **Attack, in report:** the same request with no `Authorization` header →
   expect **200**, and one line
   `publicWriteGuard: would-refuse route=/api/video/save-recording source=127.0.0.1 reason=no-internal-credential mode=report`
   in the pm2 log.
3. **Flip to enforce**, reload, repeat 1 → still **200**.
4. **Attack, in enforce:** repeat 2 → expect **403** and
   `reason=no-internal-credential mode=enforce`.
5. **Wrong source:** the same request with the correct Bearer token from a
   machine that is not 181 → expect **403**, `reason=source-not-internal`.
   (This one has to go through `api2.mycountrymobile.com`; it is the only step
   that sends anything from outside, and it writes nothing when it is refused.)

Use a disposable `meetingId` such as `pwg-audit-probe` and delete the resulting
rows afterwards. Never run a proof against a real customer's call or meeting.

## Rollback

`patch_public_write_guard.py --rollback <dist dir>`, then reload. It restores
the exact pre-patch bytes of all three routers, verifies each restore by md5,
and removes `middlewares/PublicWriteGuard.js`. Faster still: unset
`PUBLIC_WRITE_GUARD` and reload — report mode allows everything.
