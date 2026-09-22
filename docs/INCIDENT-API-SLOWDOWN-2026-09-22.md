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
