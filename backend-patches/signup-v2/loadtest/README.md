# Load tests for the sign-up flow

## `signup-load.js` (11 Sep 2026)
The original smoke: pricing page, plan list, and the account check as the old flow
used it — a full body, sent once, by someone who had already filled the form.

## `lead-gate-load.js` (18 Sep 2026) — the email-first gate
`POST /api/validator/account` changed role. It used to be the **last** call a sign-up
made; now it is the **first**, sent by everyone who clicks "Sign up with your email"
and most of whom never finish. The call rate on that one endpoint should rise by
roughly the funnel's drop-off — a multiple, not a margin.

It also does more per call. `partialBodyCaptchaGuard` puts an outbound Turnstile
verification in front of every email-only body, so an external dependency now sits
on the hot path of the first click. That is the thing this test is really about.

Three scenarios: the new hot path at 10/s, a full body at 6/s for comparison (a full
body skips the captcha guard entirely), and a deliberate burst from one IP to prove
the 10/min limiter actually engages rather than being assumed.

### Run it against staging, not production
Two reasons, and the second makes a production run pointless as well as rude:

1. It is load aimed at a sign-up endpoint.
2. With `CAPTCHA_SIGNUP=on` — which **production already has**, confirmed by probe on
   18 Sep 2026 (`POST /api/signup` answers `400 CAPTCHA_FAILED`) — every email-only
   request without a real Turnstile token stops at the guard with 400. You would be
   measuring a rejection, not the controller behind it. Set `CAPTCHA_BYPASS` on the
   target (`CaptchaService` honours it) to exercise the real path.

```
BASE=https://staging-api.example ORG_ID=<org uuid> PLAN_UUID=<plan uuid> k6 run lead-gate-load.js
docker run --rm -i -e BASE=... -e ORG_ID=... grafana/k6 run - < lead-gate-load.js
```

### What the thresholds mean
- `gate_call_duration p95 < 1200ms` — the first click is the funnel's front door.
  If the captcha round trip pushes this past a second or so, move the human check
  off the first press (verify it at `send-otp-signup` instead) rather than living
  with it.
- `rate_limited_429 > 0.5` in the burst — if this is not met, the enumeration brake
  is not working and the email-only check should not be exposed.

### Not yet run
Neither `k6` nor a usable `docker` is available to the `ucaas` user on the web box,
so this has been written and parse-checked but **not executed**. It needs a staging
target and a host that can run k6.
