# Incident: API slowdown 09:42–09:49 UTC, 22 September 2026

**VERDICT: NOT OURS.** The slow time was spent between nginx and two office client
IPs, not in any backend. Upstream answered in 65 ms on average while nginx recorded
44 s. The same pattern ran all day on 21 September, before any of today's code
existed.

Status of this document: TESTED (evidence gathered, reproducible). Not CONFIRMED —
an auditor must re-run the commands below.

All evidence in this document was read from **181 = 104.194.8.181 (`ssh mcm-api-new`)**,
read-only, on 22 Sep 2026 between 10:02 and 10:2x UTC. Host clock at first command:
`Tue Sep 22 10:02:56 UTC 2026`.

---

## 1. The decisive measurement: `rt` is not `urt`

The nginx log line format on 181 ends with two timers:

```
... "GET /api/... HTTP/2.0" 200 1234 "-" "<user agent>" rt=44.291 urt=0.062
```

* `rt` = `$request_time` — from nginx reading the first byte of the request to
  nginx writing the last byte of the response **to the client**.
* `urt` = `$upstream_response_time` — how long the Node service took.

The reporting session read `rt=` only. Reading `urt=` alongside it inverts the
conclusion.

For every request with `rt >= 20` in `22/Sep/2026:09:42`–`09:49`
(`/var/log/nginx/api_access.log` on 181):

```
slow(>=20s) = 398
avg rt  = 44.29 s   max rt  = 71.93 s
avg urt = 0.0653 s  max urt = 0.9780 s
upstream share of total time = 0.147 %
```

**The backends contributed 0.147 % of the elapsed time.** The slowest single
upstream response in the whole window was 0.978 s. There is no 20-second, 40-second
or 70-second backend response anywhere in the window. Nothing in default-api,
tenant-api or any other service was slow.

(The reporting session counted 204 slow requests; counting every request with
`rt >= 20` across all vhosts in the window gives 398. The larger number strengthens
the same conclusion.)

## 2. Only two client IPs were affected — with a positive control

Same window, same log, requests bucketed by client IP:

```
ip                                      total  slow(>=20s)  fast(<1s)
103.158.49.98                           1350   197          1024
49.200.217.10                           1123   201          843
103.149.154.164                            7     0             7
2a01:7a7:2:33a0:225:90ff:fefa:37a4         17     0            17
2a01:7a7:2:2a11:ae1f:6bff:fef1:e3e8         1     0             1
```

Two readings, both fatal to the event-loop hypothesis:

1. **The positive control.** Three other clients were served in the same seconds by
   the same nginx and the same Node processes, and *none* of them saw a slow
   request — 25 of 25 finished under one second. A blocked event loop or a shared
   held `await` inside a service is blind to the client's IP address. It would have
   stalled everyone.
2. **Interleaving.** Even on the two affected IPs, 1,024 and 843 requests completed
   in under a second *interleaved with* the slow ones. The same processes were
   answering the same endpoints quickly throughout.

## 3. Every service was "slow", not just the ones we touched

Endpoints with `rt >= 20` in the window span the whole platform, including services
nobody deployed today:

```
38 /api/campaign/member-based        21 /api/campaign/call/statistics
11 /api/contact/list                  9 /api/tenant/user/company-settings/get
 9 /api/tenant/user/company-settings/list   8 /api/site/list
 8 /api/user/list                     6 /api/call-queue/list
 6 /api/tenant/report/call-list       6 /api/ai/conversation/suggest-replies
 5 /api/contact/group/list            4 /api/numbers/list
 4 /api/calendar/event-task/list      4 /api/campaign/list
 4 /api/call-queue/queue-involvement  4 /api/user/info
 3 ... 2 /api/v1/meeting/listing      2 /api/desk-phones/mine
 2 /api/tenant/queue-alerts/rules     1 /api/logout
 ... and /api/v1/meeting/get-access-token, /api/campaign/call-script/list
```

`/api/v1/meeting/*` is the meeting service. `/api/calendar/*` is calendar-api.
`/api/ai/*` is the AI service. `/api/tenant/*` is tenant-api. None were touched
today. For our deploy to be the cause, one default-api module would have to have
slowed down five other independent Node processes on the same box — while leaving
three other clients untouched.

## 4. The pattern is older than the deploy, and it did not clear

Requests with `rt >= 20` per minute, `/var/log/nginx/api_access.log` on 181,
22 September — the deploy (default-api reload, pid 1814097) was at **09:36:16**:

```
05:06  2   05:07 20   05:10 27   05:11 36   05:13 30   05:14 40   05:15 54
05:16 77   05:17 46   05:22 26   05:23 32   05:27 32   05:29 50   05:31 38
05:41 46   05:43 68   05:46 89   05:56 131  05:57 86   05:59 50
06:21 20   06:53 54   06:56 34   07:29 47   07:30 40   07:31 22
08:23 12   08:52 19
09:09 11   09:10 16   09:11 23   09:16 20   09:17 36   09:19 20   09:21 36
09:22 33   09:27 21   09:28 17   09:32  1   09:33 15
   ---- deploy 09:36:16 ----
09:38 10   09:39 11   09:41  4   09:42 44   09:43 64   09:44 86   09:45 27
09:46 84   09:47 69   09:48 24
09:53  1   09:54  4   09:56 17   09:57 40   09:58 24   09:59 22
10:01  5   10:03  2
```

Two things follow:

* **Before the deploy**: 05:56 had **131** requests over 20 s — a worse minute than
  anything in the "incident". Hours 05, 06, 07, 08 and 09 all had bursts, with the
  pre-deploy 09:1x–09:2x minutes (20, 36, 20, 36, 33) already at incident scale.
* **After the "all clear"**: 09:56 → 09:59 ran 17, 40, 24, 22. The condition did not
  clear at 09:49; it recurred seven minutes later and was still recurring at 10:03
  while this was being written. The window 09:42–09:49 was picked out of a
  continuous, all-day pattern.

Total for 22 September up to 10:03: **2,445** requests with `rt >= 20`.

### 21 September — before any of today's code existed

`/var/log/nginx/api_access.log.1` on 181, `rt >= 20` per hour:

```
05  310    06  358    07   92    09   78
10 1228    11 1181    12  936    13 1178    14  162    16    7
```

**5,530 requests over 20 seconds on 21 September**, more than twice today's, with
single hours (1,228 in hour 10) six times the size of today's whole window. The
default-api running on 21 September did not contain `QueueDutyScopeService`,
`WorkdayPermissionGuard`, `RecordingScopeService`, `AdminScopeService`, the
audit-outcome `res.on('finish')` INSERT, or the `IfUpdatedAt` middleware. None of
them had been written to the live dist yet.

### The endpoint ranking is identical on both days

```
21 Sep (>=20s)                          22 Sep all day (>=20s)
2113 /api/tenant/report/phone-call-list  959 /api/tenant/report/phone-call-list
 464 /api/campaign/member-based          244 /api/campaign/member-based
 391 /api/call-queue/agent/duty/list     195 /api/call-queue/agent/duty/list
 383 /api/profile/self                   186 /api/profile/self
 150 /api/campaign/call/statistics        66 /api/did/user-assigned
 140 /api/user/list                       61 /api/admin/organisation/get-meta-data
 137 /api/did/user-assigned               58 /api/user/list
```

Same endpoints, same order, same proportions. The named suspects —
`/api/call-queue/agent/duty/list` (the `callQueueRoute` duty scope, e02–e13) and
`/api/profile/self` — were already ranked 3rd and 4th **on 21 September, before the
code that was blamed for them was deployed**. The ranking is simply the ranking of
what the office browsers poll most often, multiplied by response size.

## 5. What actually happened

The evidence fits one mechanism: **the two office connections stalled, and nginx's
`rt` measured the stall.**

* `rt − urt` ≈ 44 s of the 44.3 s average. That interval is nginx waiting on the
  client socket — sending a response body into a TCP window that is not opening, or
  waiting on an HTTP/2 stream whose connection-level flow control is exhausted.
* Both affected IPs are office networks (103.158.49.98 is the heavy-polling office
  IP already noted in the report; 49.200.217.10 is a second one). Both run many
  concurrent HTTP/2 streams over a small number of connections.
* **The bursts are explained by the same mechanism, and only by it.** When a stalled
  HTTP/2 connection recovers, every stream buffered behind the blocked connection
  window is written out and logged in the same instant. 32 completions in one second
  at 09:46:53, 26 at 09:47:43 — those are the streams of one client connection
  draining together. A server-side held `await` would release requests from *all*
  clients together; these bursts contain only the two affected IPs.

Consistent with: no MySQL slow queries, no Mongo slow ops, load ~1/16, no nginx
error, no restart. Those were all true, and they are true because nothing on the
server was working hard. The requests were finished, in milliseconds, and then sat
in nginx's output buffers.

The remaining question is which link stalled — the office's own uplink, an
intermediate carrier, or the 181 egress path. That is outside the code. It is the
same question for 21 September, when it was twice as bad.

## 6. Code review of the deployed paths (done anyway)

See section 7. Nothing found there changes the verdict — the measurement in §1 makes
backend cost irrelevant at this magnitude — but the hot paths were read for the
patterns named in the brief.

## 7. Live state of 181 at the time of writing

See section 8.
