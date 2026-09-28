# Bounded front-door load test — api2 on 104.131.68.96

    node frontdoor.js                      # default steps 5:60,10:60,14:60,20:30 (rps:seconds)
    STEPS="10:60,25:60,50:60" node frontdoor.js    # off-peak only

No credentials. Authenticated routes are hit with a forged token (must answer 401 fast); the
public organisation meta-data call (every page load) must answer 200. After each step a guard
reads REAL users' p95 and 5xx from the backend access log for that window and aborts on:
test 5xx/timeouts, test p95 > 1 s, real-user p95 > 0.55 s (REAL_P95), host load > 6.

## Run 1 — 2026-09-28 09:54-09:57Z (15:24 IST, peak; real baseline 7.6 rps, p95 0.274 s)

| step | sent | 5xx/timeouts | test p50/p95/p99 ms | real users p95 | load |
|---|---|---|---|---|---|
| 5/s | 300 | 0 | 111 / 121 / 151 | 0.106 s | 1.43 |
| 10/s | 600 | 0 | 105 / 122 / 221 | 0.275 s | 1.11 |
| 14/s | 840 | 0 | 109 / 121 / 169 | 0.306 s | 1.59 |
| 20/s | 600 | 0 | 110 / 126 / 223 | 0.263 s | 1.26 |

Flat latency across a 4x rate increase, no errors, no effect on real users, host at <20% CPU.
~24% of test calls were 429 at every step: the meta-data share hit the 10/min sign-in limiter —
see ../metadata-limiter-104-131.

Not covered: authenticated handlers and database-heavy reads (needs a dedicated test account).
