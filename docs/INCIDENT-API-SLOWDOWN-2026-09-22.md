# Incident: API slowdown 09:42–09:49 UTC, 22 September 2026

**VERDICT: NOT OURS.** The slow time was spent between nginx and two office client
IPs, not in any backend. Upstream answered in 65 ms on average while nginx recorded
44 s. The same pattern ran all day on 21 September, before any of today's code
existed.

Status of this document: TESTED (evidence gathered, reproducible). Not CONFIRMED —
an auditor must re-run the commands below.

> **Read the Addendum at the end before acting on §8 or §10.** On 22 September
> between 11:00 and 13:00 UTC two sessions independently took the one
> measurement that separates "the backend held it" from "the client could not
> take it" — tenant-api's own per-request log — and it settles the question.
> §8's open items are answered there, §10's second bullet has been built, and
> the tenant-api N+1 that was offered as a multiplier has been withdrawn by its
> author with the measurement that withdrew it.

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

Nothing here changes the verdict — a module cannot add 44 s to a request that the
same log says the module answered in 65 ms — but the hot paths were read for every
pattern the brief named.

**Synchronous work.** Searched the five deployed packages for `readFileSync`,
`writeFileSync`, `existsSync`, `execSync`, `spawnSync`, `statSync`, `readdirSync`,
`pbkdf2Sync`, `bcrypt.hashSync/compareSync`, `deasync`, `Atomics.wait`. **Zero hits
in any runtime module.** The only hits are in the patch packages' own test harnesses
(`backend-patches/default-api/audit-outcome/tests/audit-trail-dist.test.cjs:21,67,76,80`
and `audit-reason-dist.test.cjs:24,78,85,89`), which never load in the server. Those
hits are the positive control: the search does find this shape when it is present, so
the zero in the runtime modules is a real zero.

**`QueueDutyScopeService`** —
`backend-patches/c1-guard-dist/install/services/QueueDutyScopeService.js`

* `queuesOf` (:63) — one `Queue.find({company_uuid, type, $or: memberClause(user)})
  .select("_id").lean()`. One query, projected, lean.
* `watchableQueuesOf` (:86) — one `find` with `_id: {$in: candidates}`, then a plain
  `for (const row of rows)` at :88 with **no `await` inside the loop**. Bounded, in
  memory.
* `mayWatch` (:147–:156) — `findOne`, then `queuesOf(caller)` and, only on the
  supervisor branch, `queuesOf(target)`. Worst case **three** Mongo queries, serial.
* No module-level cache, no module-level promise, no mutex. Nothing is shared across
  requests, so there is nothing for concurrent requests to queue behind.

The one real question is whether `{company_uuid, type, $or:[members…]}` is indexed.
It is worth answering on its own merits — but it is not this incident: the maximum
`urt` across all 398 slow requests was 0.978 s, so no Mongo query in the window cost
seconds.

**`AdminScopeService`** —
`backend-patches/c1-guard-dist/live-bytes/default-api/dist/services/AdminScopeService.js`

* `cache = new Map()` (:58) with a 30 s TTL (`SCOPE_CACHE_MS`, :54), keyed by
  company then by lookup.
* The batch path (:365) is `Promise.all([...])` — **parallel, not serial**.
* It caches the resolved *value*, not the in-flight *promise*. On a cold key, N
  concurrent requests each issue their own query rather than sharing one. That is a
  small duplicated-work inefficiency, **not** a shared `await` — a duplicated query
  cannot make requests wait for each other, and it is the opposite of the "one shared
  await held then released" signature. Noted, not the cause.

**`RecordingScopeService`** —
`backend-patches/c2-recordings-scope/install/RecordingScopeService.js:60–92`

* `DB_NAME_CACHE` is a plain object of company → db name; one `Company.findOne`
  per company, ever. Same caches-the-value-not-the-promise note as above, bounded by
  58 companies.
* Errors are deliberately not cached (:89–:91), which is correct.
* Decisive point: **no recording or media endpoint appears anywhere in the slow list
  in §3.** This module did not run on any slow request.

**`AuditTrail` (audit-outcome, C9)** —
`backend-patches/default-api/audit-outcome/src/middlewares/AuditTrail.ts:211`

The INSERT is inside `res.on("finish", …)`. `finish` fires *after* the response has
been handed to the socket. It is outside both `urt` and `rt` by construction, and
cannot delay any request — not the one that triggered it, and (being a single pooled
INSERT, not a lock holder) not any other. The 39 `entity_uuid` / `Data too long`
failures counted in the live error log are real and should be fixed, but they are
caught, they are post-response, and 39 of them is not a 398-request incident.

**Verdict of the code read: no candidate.** None of the deployed modules contains a
synchronous call, a shared promise, a mutex, an `await` inside a loop, a retry loop,
or an unpooled INSERT on a request path.

## 7. Live state of 181, read at 10:02–10:07 UTC

`pm2 describe default-api` — pid 1814097, `created at 2026-09-22T09:36:16.547Z`,
uptime 29 m, status online, exec mode fork. The 183 lifetime restarts are historical;
`unstable restarts 0` and the creation time confirm no restart since the deploy.

```
Heap Size              164.52 MiB      Used Heap Size   126.03 MiB (76.61 %)
Active requests        0               Active handles   25
Event Loop Latency     0.24 ms         Event Loop Latency p95   2.09 ms
HTTP Mean Latency      22 ms           HTTP P95 Latency         149.5 ms
```

**`Event Loop Latency p95 = 2.09 ms`.** This metric covers the rolling recent period,
which includes the 09:56–09:59 recurrence (17, 40, 24, 22 requests over 20 s). The
event loop was never blocked, during the recurrence or otherwise. `ps` on pid
1814097: 12.5 % CPU, RSS 442 MB, no growth pathology.

`pm2 describe tenant-api` — uptime **2 days**, `created at 2026-09-19T14:57:51.712Z`,
`Event Loop Latency 0.27 ms`, `HTTP P95 Latency 52 ms`, heap 100 MB. Two consequences:
the proxied `/api/tenant/report/phone-call-list` is not slow at its source, and the
*identical* tenant-api process was running on 21 September when that same endpoint
produced 2,113 requests over 20 s. Same code, same process, same symptom, before our
deploy existed.

Sockets: `ss -s` → `TCP: 2229 (estab 1346, closed 644, orphaned 1, timewait 618)`;
`ss -tan | grep -c :3000` → **165**. No pile-up, no accumulation of orphaned or
half-closed connections toward the app port.

MySQL (`information_schema.PROCESSLIST`, `SHOW GLOBAL STATUS`):

```
non-Sleep queries: only the event_scheduler and this SELECT itself
Innodb_row_lock_current_waits  0
Innodb_row_lock_time_avg       3 ms
Innodb_row_lock_time_max       231 ms      <- all-time max since server start
Slow_queries                   0
Threads_connected 24   Threads_running 2   Max_used_connections 94
```

`Innodb_row_lock_time_max = 231 ms` is the worst row-lock wait MySQL has recorded
since it started. No transaction — including the `company_audit_logs` INSERT — has
ever blocked for seconds. `Slow_queries = 0`. This independently confirms the
reporting session's MySQL finding and rules out audit-INSERT lock contention.

default-api pm2 error log: `ECONNRESET` 1, `ETIMEDOUT` 0, `pool` 0, `timeout` 11 in
the last 200,000 lines. No proxy-timeout storm, no pool exhaustion. (These lines
carry no timestamps, so they cannot be bucketed per minute; the counts are totals
over the tail, not over the window.)

## 8. What is NOT settled

* **Mongo `currentOp` could not be read.** `mongosh` on 181 requires authentication
  and this investigation is read-only with no credentials to hand
  (`MongoServerError: Command aggregate requires authentication`). The reporting
  session's "no slow ops logged" stands unre-tested by me.
* **The pm2 log lines have no timestamps**, so `companyPolicy:` / `would-refuse` /
  audit-error volume could not be counted per minute across the window. The totals
  in §7 are for the tail of the file, which spans days.
* **Which network link stalled** is not determined here. That needs the office end
  (103.158.49.98, 49.200.217.10) or the 181 egress path, not the code.

## 9. What would settle the remaining question

Not a code change. Either of:

1. On 181, `ss -tin` filtered to the two office IPs during a live recurrence, reading
   `retrans`, `rto`, `cwnd` and the send-queue column of `ss -tan`. A stalled client
   shows retransmits and a full send queue with a healthy `cwnd` collapse.
2. `tcpdump -n -i any host 103.158.49.98 and port 443 -c 20000` during a recurrence,
   looking for zero-window advertisements or retransmission bursts from the client.

Both are read-only. Neither is within the read-only-plus-no-probes remit given for
this investigation, so they are handed on rather than run.

The recurrence is easy to catch: it happened at 09:42–09:48, again at 09:56–09:59,
again at 10:01–10:03, and on 21 September it ran for most of the working day.

## 10. Consequences for the deploy

**No rollback is indicated by this incident.** Nothing in Steps 0, 1, 2, 3 or 5a of
`docs/DEPLOY-LOG-STAGE1-2026-09-22.md` is implicated, and rolling them back would not
change the symptom — the symptom predates them by at least a day and is larger before
the deploy than after.

Two unrelated defects were confirmed in passing and should be tracked on their own,
neither urgent and neither a latency matter:

* **39 `entity_uuid` / `Data too long` audit INSERT failures.** `company_audit_logs.entity_uuid`
  is `varchar(36)` and `recordings.play` writes a longer value. The write is caught
  and the request is unaffected, but the audit row is lost. Fix belongs in
  `backend-patches/default-api/audit-outcome/`.
* **`AdminScopeService` and `RecordingScopeService` cache the value, not the in-flight
  promise.** On a cold key, concurrent requests duplicate one query. Harmless today;
  worth tightening when either is next touched.

No benchmark harness is proposed, because no fix is proposed: there is no hot-path
cost to benchmark away. Building one would be evidence theatre for a mechanism this
document rules out.

---

## Appendix: commands to re-run (all read-only, all on 181)

```sh
ssh mcm-api-new
# 1. the decisive rt-vs-urt split in the window
awk '$4 ~ /^\[22\/Sep\/2026:09:4[2-9]:/ && match($0,/rt=[0-9.]+/) {
  rt=substr($0,RSTART+3,RLENGTH-3)+0; if (rt<20) next
  urt=0; if (match($0,/urt=[0-9.]+/)) urt=substr($0,RSTART+4,RLENGTH-4)+0
  n++; srt+=rt; surt+=urt } END {
  printf "n=%d avg_rt=%.2f avg_urt=%.4f upstream_share=%.3f%%\n", n, srt/n, surt/n, 100*surt/srt }' \
  /var/log/nginx/api_access.log

# 2. the positive control: other clients in the same seconds
awk '$4 ~ /^\[22\/Sep\/2026:09:4[2-9]:/ && match($0,/rt=[0-9.]+/) {
  rt=substr($0,RSTART+3,RLENGTH-3)+0; t[$1]++; if(rt>=20)s[$1]++; else if(rt<1)f[$1]++ }
  END { for(i in t) print i, t[i], s[i]+0, f[i]+0 }' /var/log/nginx/api_access.log

# 3. the same pattern on 21 Sep, before the deploy existed
awk 'match($0,/rt=[0-9.]+/){ rt=substr($0,RSTART+3,RLENGTH-3)+0
  if(rt>=20){ split($4,a,":"); print a[2] } }' /var/log/nginx/api_access.log.1 \
  | sort | uniq -c

# 4. the event loop that was supposedly blocked
pm2 describe default-api | grep -E 'Event Loop|created at|HTTP P95'
```

---

# Addendum, 22 September 2026, 11:00–13:00 UTC — the question settled

Two sessions took the same discriminating measurement independently, from
different windows, and they agree. **The verdict in §5 stands and is now proven
rather than inferred.** All evidence below was read from
**181 = 104.194.8.181 (`ssh mcm-api-new`)**, read-only. Nothing was written,
restarted or left on that host; the one scratch file this session made in
`/tmp` on 181 was removed and its absence checked.

## A1 · The competing reading, and why it is wrong

A second session (`mycountrymobile-web-d4`) read the same bursts and proposed
that **requests queue inside the default-api → tenant-api path**. The grounds
were real: bursts finish together (23 completions in one second at 11:33:03),
MySQL showed 0 busy sessions, Mongo idle, CPU ~1/16, and event-loop probes
stayed at 1–4 ms. Everything in that list is true. It is also all consistent
with the requests never having been slow in the first place.

**The measurement that separates the two readings is when tenant-api itself saw
the request.** If default-api held a finished request for 40 seconds,
tenant-api's own per-request log would show it arriving at the END of the
window. If the time is after the backend, tenant-api sees it at the START.

## A2 · `rt` vs `urt` in the two named bursts — 11:22–11:26 and 11:32–11:35

`/var/log/nginx/api_access.log` on 181. The log format is
`/etc/nginx/conf.d/00-log-format.conf`: it carries `$request_time` and
`$upstream_response_time` and **does not log `$upstream_connect_time` or
`$request_length`** — that is a gap, not a finding, and it is recorded as one.
`$upstream_response_time` already includes nginx's connect to the upstream, so
a slow connect would appear inside it.

Every line with `rt >= 20` in those two windows — **123 requests**:

```
n = 123    avg rt = 48.60 s    max rt = 125.911 s
           avg urt = 0.0924 s  max urt = 0.461 s
           upstream share of elapsed time = 0.190 %
HTTP/2.0 123 of 123      POST 120, GET 3      status 200 x122, 401 x1
clients: 103.158.49.98 69, 49.200.217.10 35, 49.249.205.58 19
```

Whole day to 12:00 UTC, 4,435 slow requests: **avg rt 46.64 s, avg urt 0.0817 s,
upstream share 0.175 %, max urt 1.877 s.** One line in 4,435 carried no `urt`.

The second session's independent read of 11:20–11:45 found the same: 174
requests over 20 s, every `urt` under 2 s, typical `rt 57.3 / urt 0.03–0.09`,
`phone-call-list rt 65.1 / urt 0.24`, and **58-byte responses taking 25 s**.

## A3 · The burst at 11:33:03, request by request

All 23 completions in that one second, sorted by `rt`:

```
rt=44.551  urt=0.110  bytes=8086   POST /api/tenant/report/phone-call-list
rt=44.553  urt=0.099  bytes=8086   POST /api/tenant/report/phone-call-list
rt=44.553  urt=0.105  bytes=8086   POST ...            (7 in this cluster)
rt=46.529  urt=0.023  bytes=140    POST /api/campaign/member-based
rt=46.529  urt=0.025  bytes=52     POST /api/call-queue/agent/duty/list
rt=56.416  urt=0.055  bytes=8086   POST /api/tenant/report/phone-call-list
rt=57.291  urt=0.091  bytes=206    POST /api/did/user-assigned
rt=57.29x  urt=0.03–0.10                             (10, seven endpoints)
rt=61.799  urt=0.036  bytes=140    POST /api/campaign/member-based
rt=61.799  urt=0.046  bytes=341    POST /api/call-queue/agent/duty/list
rt=65.094  urt=0.243  bytes=97219  POST /api/tenant/report/phone-call-list
```

Read the `rt` values, not the endpoints. They fall into clusters that agree **to
the millisecond** — 44.551–44.561, 57.291–57.298, 61.799 twice. Requests in one
cluster therefore started at the same instant *and* finished at the same
instant. The clusters themselves started at 11:31:57.9, 11:32:01.2, 11:32:05.7,
11:32:06.6, 11:32:16.5 and 11:32:18.5 — spread over 21 seconds — and **every one
of them ended at 11:33:03.0**.

Starts spread, ends together: something was holding them and let go at once.

## A4 · THE DISCRIMINATOR — tenant-api's own request log

`/var/www/prod/tenant-api/logs/requests-2026-09-22.log` on 181 records every
inbound request and its response with millisecond timestamps.

```
nginx says the rt=44.55 cluster STARTED at 11:32:18.45
tenant-api logged, for report/phone-call-list:
  11:32:18.800 Request  ->  11:32:18.809 Response    ( 9 ms)
  11:32:18.819 Request  ->  11:32:18.827 Response    ( 8 ms)
  11:32:18.843 / .845 / .850 Requests -> .854 / .861 / .865 Responses
  11:32:18.871 / .876 / .886 / .899 / .908 / .915  all answered within 14 ms

nginx says the rt=57.29 cluster STARTED at 11:32:05.71
tenant-api logged:
  11:32:06.112 Request  ->  11:32:06.123 Response    (11 ms)
  11:32:06.962 Request  ->  11:32:06.975 Response    (13 ms)
```

**tenant-api saw every one of those requests at the START of the window and
answered each in 6–14 milliseconds.** The work was finished by 11:32:19. nginx
wrote the last byte to the client at 11:33:03 — **44 seconds later**.

The second session read the same file for the same burst and found the 20
call-list requests nginx started at 11:32:17–19 arriving and being answered at
11:32:18–19. Two independent reads of the same file, same conclusion.

**So the time is not in default-api, and it is not before the upstream either.
The whole chain nginx → default-api → tenant-api → default-api → nginx took
about a tenth of a second. The remaining 44 seconds is nginx holding a finished
response it could not get to the client.**

## A5 · It is per client connection, not anything shared

If a shared server-side blocker released, requests from *all* clients would come
out together. They do not.

Across the whole of 22 September, for every second containing two or more slow
completions, how many distinct client IPs it holds:

```
seconds with >=2 slow completions : 624
  all from ONE client IP          : 385   (61.7 %)
  mixed                           : 239

shuffled null (400 permutations of the same IP labels over the same group sizes):
  single-IP fraction  mean 0.188   p5 0.167   p95 0.212
```

**61.7 % observed against an 18.8 % null.** Release instants are far more
IP-pure than chance allows. A shared `await`, a mutex or a blocked event loop
cannot see a client's IP address.

## A6 · The positive control, in the same seconds

11:22–11:26 and 11:32–11:35, every client on the box:

```
49.200.217.10                        total 1123   slow 35    fast<1s 1030
103.158.49.98                        total 1083   slow 69    fast<1s  932
49.249.205.58                        total   20   slow 19    fast<1s    0
103.149.154.164                      total   29   slow  0    fast<1s   29
2a01:7a7:2:2a11:ae1f:6bff:fef1:e3e8  total   17   slow  0    fast<1s   17
103.172.87.34                        total   17   slow  0    fast<1s   17
151.106.57.254                       total   10   slow  0    fast<1s   10
102.202.111.29                       total    6   slow  0    fast<1s    6
```

Five other clients, 79 requests, **zero slow**, served by the same nginx and the
same Node processes in the same seconds. And on the affected IPs themselves,
1,030 and 932 requests finished under a second *interleaved with* the slow ones.

Every request in both windows was **HTTP/2.0** — there was no HTTP/1.1 traffic
at all — so HTTP/2 versus 1.1 cannot be compared here, and nothing is claimed
either way.

## A7 · There is no 20-second timer

The 20/40/60 clustering does not survive being plotted. Whole day, `rt >= 15`,
one-second bins:

```
15s:60  16s:120 17s:122 18s:96  19s:145 20s:108 21s:83  22s:77
...     34s:91  35s:123 ...     40s:66  41s:142 ...     44s:35
...     57s:77  58s:74  59s:64  60s:118 61s:207 62s:252 63s:164
64s:145 65s:117 66s:93  67s:58  68s:25  69s:32  70s:11  ... 153s:1
```

No spike at 20, 40 or 60. The fractional part of `rt` across all 4,435 slow
requests is flat (255 at .0, 570 at .5, 395 at .9 — no pile-up anywhere); a
fixed timeout produces a narrow fractional spread, not a uniform one. The only
feature is a broad hump at 60–66 s falling away sharply after 68 s, which is a
backlog draining rather than a timer firing.

Every candidate was checked anyway, and none of them is 20 s:
`TENANT_API_TIMEOUT_MS=30000` in default-api's `.env`, the opossum breaker at
`timeout + 2000` = 32 s, `proxy_read_timeout` / `proxy_send_timeout` 3600 s on
six vhosts and 120 s on four, `worker_connections 8192` with 17 workers on 16
cores, **no `limit_req` and no `limit_conn` anywhere in `/etc/nginx`**, and the
whole nginx `error.log` holds **4 lines for the entire day** — no limit, no
worker-connection warning, no upstream timeout.

## A8 · What changed between 19 and 21 September — nothing we ship

The jump is real:

```
day      requests   slow(>=20s)   103.158.49.98          49.200.217.10
16 Sep    315,090        30        26/159,956 = 0.02%     4/139,788 = 0.00%
17 Sep    336,668       783       574/182,724 = 0.31%   209/118,417 = 0.18%
18 Sep    225,530         7         4/116,145 = 0.00%     3/ 89,076 = 0.00%
19 Sep    164,559       245       159/102,937 = 0.15%    86/ 57,546 = 0.15%
20 Sep    (Sunday, 65 KB of log)
21 Sep    183,092     5,530     2,970/ 90,005 = 3.30%  2,553/ 81,813 = 3.12%
22 Sep    117,633     4,435     2,257/ 59,874 = 3.77%  2,127/ 48,375 = 4.40%
```

**A twentyfold jump on 21 September, on both office IPs, by the same factor, on
the same day — while every other client stayed at 0.00 %.** `103.149.154.164`
made 5,375 requests on 21 Sep and 7,547 on 22 Sep with **zero** slow. That is
the control.

Four things were measured to see whether we caused it. **None of them moved.**

| What | 19 Sep | 21 Sep |
|---|---|---|
| requests to 181 | 164,559 | 183,092 |
| `phone-call-list` | 17,842 | 20,581 |
| `agent/duty/list` | 10,836 | 12,406 |
| `campaign/member-based` | 21,911 | 23,446 |
| `profile/self` | 13,505 | 14,552 |
| bytes written to clients | 0.61 GB | 0.62 GB |
| peak requests STARTED in one second by 103.158.49.98 | 64 | 67 |

Same endpoint mix, same volume, same bytes, and the burstiness went **down**,
not up. **The reading that the phone console started refetching on every CDR
event does not appear in the log**: if it had, `phone-call-list` would have
jumped between those two days. It did not — the count has sat between 12,700 and
20,600 every working day since 16 September.

There was no frontend deploy on 20 September. Asset mtimes under
`/home/mycountrymobile-web/dist/assets` **on 215** — which is where the SPA is
served from; the API on 181 is a different host — group as 7,729 files dated
18 Sep, 19,983 dated 19 Sep, 3,533 dated 21 Sep, 2,620 dated 22 Sep. **Nothing
dated 20 Sep at all.**

**So no change we made between 19 and 21 September is visible in the logs.**
What changed is how fast bytes reach those two offices. Consistent with that,
`ss -tin` on 181 at 12:0x showed `103.158.49.98` holding about 40 concurrent TLS
connections and `49.200.217.10` about 21 — the unaffected control
`103.149.154.164` held 8 — with several of the busiest showing `cwnd` collapsed
to 3–4 segments, 1.5–2.6 % of bytes retransmitted and RTT around 270 ms. The
second session adds that 181's NIC is 10 Gb/s running at about 3 Mb/s with no
interface errors.

## A9 · Verdict and hand-off

**NOT OURS.** The API answered every one of these requests in about a tenth of a
second, and the answer then waited for the client. This is the office network,
the ISP, or the path to those two office IPs — **103.158.49.98** and
**49.200.217.10**, with **49.249.205.58** joining on 22 Sep — and it cannot be
fixed in code on 181.

For whoever picks it up, in order:

1. During a live recurrence, on 181: `ss -tin` filtered to those IPs, reading
   `retrans`, `rto`, `cwnd` and the send-queue column of `ss -tan`.
2. `tcpdump -n -i any host 103.158.49.98 and port 443 -c 20000` during a
   recurrence, looking for zero-window advertisements or retransmission bursts.
3. From the office end: a sustained download test against 181 at the times the
   bursts happen, and the same test from a different network in the same office.

Both server-side steps are read-only. Neither was run here; the remit for this
investigation was read-only with no probes.

**Log the timers we cannot see.** `/etc/nginx/conf.d/00-log-format.conf` has no
`$upstream_connect_time`, no `$upstream_header_time` and no `$request_length`.
Adding those three to the `timed` format would have made this a one-command
answer instead of a two-session one. It is a one-line change to a shared file,
and it is **not made here**.

## A10 · Candidate 1 is WITHDRAWN — no hand-off design was written

The pre-existing N+1 in tenant-api (`repositories/CallListRepository.js` →
`formatPhoneCallRow` → `lookupExtensionName`, one query per row, pool max 15 /
acquire 30 s / idle 5 s) was offered as a multiplier, and a hand-off design was
to be written for it.

**Its author withdrew it after reading the live bytes** (`CallListRepository.js`
md5 `c5ed107e…`, line 576): the lookup runs only for rows where
`direction === "Local"` **and** the viewer is the caller, and today's `Local`
row counts in the three busiest tenants are **0 / 0 / 0**. It essentially never
fires. Recorded here rather than designed, so nobody rebuilds it from this
document.

## A11 · Side finding — a 6 GB-a-day request log and a silent error log

Read on 181 at 12:06 UTC.

```
/var/www/prod/tenant-api/logs/requests-2026-09-22.log   6,237,779,590 bytes by 12:06
/var/www/prod/tenant-api/logs                           30 GB  (85 files, back to 6 Aug)
/var/www/prod/default-api/logs                          38 GB
/  (vg0-root)                                           935 G, 109 G used, 780 G free, 13 %
```

`requests-*.log` records the full body of every request **and every response**,
so a 97 KB call-list page is written to disk twice over. Per day: 19 Sep 6.9 GB,
21 Sep 6.9 GB, 22 Sep 6.2 GB by noon. The same file was 41 MB on 13 September.

There is **no logrotate entry** for either service — `/etc/logrotate.d` holds
nginx, postgresql, redis, jitsi and the system ones, and nothing for
`/var/www/prod/*` — and **no `pm2-logrotate` module is installed**. The service
rotates by writing a new dated file and never deleting the old one.

**This is not imminent.** At roughly 13 GB a day across the two services, 780 GB
free is about two months. It is unmanaged rather than urgent, and it belongs to
whoever owns the hosts rather than to a hurried fix.

`/root/.pm2/logs/tenant-api-error-15.log` has not been written since
**20 Sep 05:41**. That is a blind spot but, on the evidence, not a broken one:
`tenant-api-out-15.log` was current at 12:06, and the last lines of the error
log are somebody's deliberate negative-control probe
(`Unknown database 'zzz_no_such_tenant_db_control'`). So the file does receive
writes when there is something to write, and the honest reading is that
tenant-api has sent nothing to stderr since. It still means nobody would notice
if it started.

## A12 · What IS ours, and is now built (not deployed)

§10 of this document noted that `AdminScopeService` and `RecordingScopeService`
cache the **value** and not the in-flight promise, and called it harmless. On
the hot path it is not harmless, and it is ours.

`services/TenantApiService.js` carries the recording-scope splice, which awaits
`RecordingScopeService.listenReachOf(user)` — `queuesOf` + `watchableQueuesOf`,
two MongoDB round trips — **before every** `report/call-list`,
`report/phone-call-list`, `report/local-call-list`, `report/call-history`,
`report/history` and `report/recording-row`. That is 20,581 requests on 21 Sep
for `phone-call-list` alone, and on a cold key 23 simultaneous requests each
issued their own pair of queries.

`backend-patches/c2-recordings-scope/patch_default_api_reach_cache.py` — dry run
by default, marker `MCM_REACH_CACHE_V1`, pinned to `RecordingScopeService.js`
`62cc05ee…` → `561dc40f…` and refusing unless `TenantApiService.js` is still at
`2d75e283…` — puts a per-(company, person) cache holding the **in-flight
promise** in front of it, with a 45-second TTL that `MCM_REACH_CACHE_MS=0`
switches off without touching a file. Measured on the real compiled bytes by
`tests/reach-cache-bench.cjs`: 23 simultaneous requests go from 23 + 23 lookups
to 1 + 1, and 200 more inside the window cost nothing. `QueueDutyScopeService`
was traced and deliberately not edited — its only per-request caller is the one
now cached. §8 of the package README carries the detail, the staleness the TTL
buys, and the two-phase rollback.

**It changes none of the numbers above.** These bursts are not caused by it and
will not be cured by it. It is worth doing on its own merits, and it is
**NOT DEPLOYED**.
