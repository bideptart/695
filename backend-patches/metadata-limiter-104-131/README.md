# metadata-limiter-104-131 — page loads refused by the sign-in limiter

**Applied live 2026-09-28 10:07:18Z by the owner** (`apply.sh --apply`). md5 `c59f7313…` → `66127360…`. Verified 28 Sep: 12 calls in a row from one address all 200; the sign-in limiter still refuses the 11th login attempt; the only non-200 on the route afterwards was one 502 during the restart (10:07:20).

**Fault:** every portal page load calls `POST /api/admin/organisation/get-meta-data` (branding).
On 104.131.68.96 that route carries the strict sign-in limiter (`RateLimit`, 10/min per address),
so an office shares 10 page loads a minute. 28 Sep: 33 of 819 real page loads answered 429.
Found by the bounded load test (the 11th call in a minute refused, confirmed by a 14-call burst).

**Change:** 104.194.8.181's line and comment (13 Sep: "It guards sign-in and brute-force targets;
get-meta-data is an ordinary screen"). The route stays under AppRateLimit like every /api route
(900/min per session, per address when anonymous). md5 `c59f7313…` → `66127360…` (predicted).

**Tests** (`tests/test_metadata_limiter.js`, staged copy): 4/4 — same 20 routes; only
get-meta-data loses the strict limiter; the other 19 chains unchanged.

**Follow-up (not in this patch):** the answer is public branding, per domain, rarely changing; a
short in-process cache (e.g. 60 s per domain) would take this read off the database entirely.

    bash apply.sh            # check      bash apply.sh --apply    # patch, restart, verify (auto-restore)
