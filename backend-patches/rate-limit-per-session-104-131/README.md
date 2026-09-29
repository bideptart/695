# rate-limit-per-session-104-131 — stop rejecting 1 in 4 real portal calls

**Applied live 2026-09-26 13:14:18Z on 104.131.68.96** (owner-approved batch). md5 `9fd0c45d…` →
`ebb984d1…`, backup `RateLimit.js.bak-ratelimit-session-20260926-131418`. Verified live with two
60-second probe tokens for a non-existent user, signed on the host and never printed: each session
got its own bucket (899, 899), anonymous calls shared the address bucket, a forged token landed in
the address bucket (897), every probe answered 401. default-api: 0 crashes. Off-peak at apply time
(0 of 1,053 calls were 429 in the 10 minutes before), so the peak-hour effect is to be read from
the next business day's log.

## Fault (measured 2026-09-26, api2 access log, real browsers only)

About **15,700 of 66,000** real portal API calls were answered **429**: Contact Center 11,077
(`campaign/call/statistics` alone 5,161), People 2,605 (`user/list` 1,993). One office,
`49.249.205.58`, had **7 browsers** peaking at 1,026 requests/min and took 8,927 of them.

104.131.68.96 runs the pre-11-Sep `middlewares/RateLimit.js`: the app-wide limiter allows
**140 requests/min per address**, so everyone in an office shares one bucket. 104.194.8.181
fixed exactly this on 11 Sep (count a signed-in caller per session, 900/min); its file is
bundled here as `RateLimit.from-181-20260923.js`. .96's file differs from it by that fix only.

## Change

Install 181's fix, plus one hardening (`RateLimit.target.js`):

- **181, as it ran:** a signed-in caller is counted per session (hash of the Authorization
  header) at 900/min; anonymous callers per address (IPv6 per /56, via the library's
  `ipKeyGenerator`); the strict 10/min sign-in limiter is unchanged and stays per address.
- **Hardening (new, 26 Sep):** 181 gave a bucket to *any* header longer than 20 characters,
  so a new forged token per request meant no limit at all on routes that need no sign-in —
  measured: 1,500 forged requests from one address, all 200. Now a header earns a session
  bucket only if its signature verifies against `JWT_SECRET` (same library and secret as
  AuthMiddleware). Forged, expired, other-secret tokens are counted by address.

The patcher refuses unless 181's fix reproduces **byte for byte** on the live file (proof it
is the file the fix was written for), then writes the target. md5 `9fd0c45d…` → `ebb984d1…`.

## Tests (`tests/test_rate_limit.js`, default-api's own express + express-rate-limit, throwaway port) — 12/12

Per-session 900/min; a colleague on the same address unaffected; anonymous per address;
short/fake header gets no bucket; IPv6 /56 grouping; **forged-token rotation capped at 900**;
expired and other-secret tokens counted by address; sign-in limiter 10/min per address
whatever the token. Test tokens are signed with a throwaway secret, never the real one.

## Apply / roll back

    bash apply.sh            # check only
    bash apply.sh --apply    # patch, restart default-api, verify RateLimit-Limit: 900 (auto-restore on failure)
    ssh mcm-backend-new bash /root/patches-staged/rate-limit-per-session-104-131/<stamp>/rollback.sh

Like every dist-only patch here: a rebuild of default-api from source drops it.
