# Sign-up v2 (get-started) — 11 Sep 2026

The new sign-up, trial and purchase flow, built beside the current one.

## Website
- `/get-started?planId=<plan uuid>&isTrial=true|false` — `src/pages/get-started/`
  (index.tsx + get-started.css), logic in `src/lib/get-started-flow.ts`
  (86 tests: `tests/get-started-flow-test.cjs`).
- **Email first (18 Sep 2026).** "Sign up with your email" on the welcome screen opens a
  pop-up over it that asks one thing - the work email - and then the code sent to it.
  Nothing else is asked until that email has passed its code, so a customer who walks away
  after the first box has still told us who they are: `/send-otp-signup` has the address the
  moment the first button is pressed, instead of after eleven fields. The email is checked on
  its own first, so somebody who already has an account is sent to log in rather than walked
  through a form that cannot succeed. Google skips the pop-up - it has already proved the
  address. Both panes are real steps (`?step=identify`, `?step=verify`), so the address bar,
  the browser's Back and the saved flow all keep working; Escape and the backdrop close it.
- Trial path: **email → code** (pop-up) → your details (name, company, country, mobile) →
  company address → about your team → setting things up → main number. Buy path: email →
  code → your details → company address → plan and seats → payment (order review +
  agreement + card on one screen) → setting things up → main number. A no-fee plan signs up
  from the company-address screen. The address is on a screen of its own because it is the
  last thing needed (the tax quote and the sign-up body both read it) and because that keeps
  the first screen after the code short.
- **This is the live default funnel, not a preview.** `SIGNUP_V2_DEFAULT` in
  `src/pages/pricing/index.tsx` has been `true` since 4639b5e (11 Sep), so the pricing page
  sends everyone to `/get-started`. An earlier version of this line said it "still sends
  people to `/sign-up`" — that was already untrue when written, and it is the sort of stale
  note that gets a funnel deployed carelessly. Verified 18 Sep 2026 by fetching the live
  bundle: `index-Cyu9jFnk.js` routes `get-started` to `index-CVs3zgHl.js`, which is the
  pre-gate flow (it contains "Sign up with your email" and "Create your account", and none
  of the pop-up's strings).
- **Deployment order is not optional.** The pop-up's first call is an email-only
  `POST /api/validator/account`, which production answers `403 INVALID_PHONE_TYPE` today.
  Ship the front-end before the API patch and every sign-up dies at the first box. API
  first, proven live by `apply-lead-gate.sh`, then the front-end.
- The number screen is the existing `/phone-lines`, entered with the same state
  the old flow hands it (`numberScreenState()` in the lib).
- Human check: the pop-up's email pane carries the Turnstile widget and sends
  `captchaToken` (it moved there with the first server call); the server ignores it until
  `CAPTCHA_SIGNUP=on`. **Set `CAPTCHA_SIGNUP=on` before this flow becomes the default** -
  see the enumeration note under the lead-gate patch below.

## API (default-api, dist patch `patch_default_api_signup_v2.py`)
- `signup` and `signupOnTrial`: after the commit, `databaseHandle(company uuid)`
  runs off the request — the tenant workspace no longer depends on buying a number.
- `GET /api/get-started/status`, `POST /api/get-started/provision-retry` (auth) —
  what the "Setting things up" screen polls and presses. NOT under `/api/signup/…`:
  through Cloudflare a GET under that prefix is answered by a different origin (404).
- `signupCaptchaGuard` on `/signup`, `/signup-on-trial`, `/send-otp-signup`,
  a no-op until `.env` has `CAPTCHA_SIGNUP=on`.
- `calculatePlanTax`: configuration errors pass through (e.g. "Invalid plan_cost
  calculated"), address complaints keep the address wording, anything else says what it was.
- Source edits in `/root/UCAAS/mcm-repos/default-api` (AuthController.ts, authRoute.ts, CommonHelper.ts).

## Email-first gate (`patch_default_api_signup_lead_gate.py`) — **APPLIED 18 Sep 2026**

> **A source rebuild will silently revert this.** It is a dist patch: four compiled files
> under `/var/www/prod/default-api/dist/`, each carrying the marker `signup-lead-gate`, with
> backups `*.bak-signup-lead-gate-20260918-*`. `tsc` + deploy from any default-api checkout
> overwrites them with no error and no conflict — production just quietly goes back. Two
> consequences if that happens: the OTP 410 bug returns immediately (people are thrown out
> after typing a card number), and the email-first front-end breaks the moment it ships.
> Re-running the patch fixes it; it is idempotent. **Equally: `/home/ucaas/UCAAS/mcm-repos/
> default-api` has uncommitted 12–15 Sep work sitting in the auth/validator files, so a
> rebuild from there would also push unreviewed changes live.** Check `git status` there
> before building anything.
>
> The source edits corresponding to this patch have NOT been made — `src/` and the live
> `dist/` are out of step until someone ports them.

Four files, all anchored and idempotent; `node --check` clean on a dist tree it was dry-run
against. Apply with `apply-lead-gate.sh` (report-only by default) — never by hand, because
the anchors were cut against an 11 Sep snapshot and the live dist is a different vintage.

    bash backend-patches/signup-v2/apply-lead-gate.sh            # report only
    bash backend-patches/signup-v2/apply-lead-gate.sh --apply    # patch, test, restart, prove

It needs the `mcm-api-new` ssh identity, which lives in `/root/.ssh` — so run it as **root**
on the web box, or with `MCM_LOCAL=1` on 104.194.8.181. It refuses to start otherwise.

The script probes the live API before and after and will not call the job done on a restart
alone: an email-only `/validator/account` must go from 403 to answered, and `/signup` must
still refuse a landline. It also checks `CAPTCHA_SIGNUP` is on, and fails if it is not.

### Live state, probed 18 Sep 2026 (read-only, `@example.invalid`, writes nothing)
| Probe | Answer | Means |
|---|---|---|
| `POST /api/validator/account` `{email only}` | `403 INVALID_PHONE_TYPE` | Unpatched, and exactly the blocker the pop-up hits: its first call is refused for having no mobile |
| `POST /api/signup` `{landline}` | `400 CAPTCHA_FAILED` | **`CAPTCHA_SIGNUP` is already on in production** — contrary to the note above this section, which said it was still a no-op |
- `/validator/account` checks only what the body carries. The pop-up sends the email alone,
  so the company, the mobile and the plan are not known yet; a full body still runs every
  check it ran before. Without this an email-only body was refused for a missing company
  and an unknown plan.
- `/validator/account` no longer demands a mobile to answer. `signupIdentityValidationGuard`
  rejects a body whose phone is not a mobile - right on `/signup`, wrong for a pop-up that
  has no phone yet - so the route gets `signupIdentityValidationGuardOptional`, which skips
  the check only when no phone was sent and is otherwise the same guard. `/signup` and
  `/signup-on-trial` keep the strict one. Covered by
  `tests/signup-lead-gate-guard-test.cjs <dist dir>` (6 assertions, including that the
  strict guard is unchanged).
- **A bug the old order was already hitting.** A code lives ten minutes from when it was
  *sent*, and verifying never extended that, while `signup`/`signup-on-trial` refuse unless
  a verified row is still unexpired - 410 "Session expired. Please reload the page and
  verify again." So somebody who verified fine and then spent eleven minutes on the details,
  the plan and the card was thrown out *after typing a card number*. Asking for the code
  first makes that the normal case, so `verifyOtp` now widens a verified row's `expiry_time`
  to the sign-up token's two hours. It cannot be replayed as a code - every code lookup
  filters `verified:0`. **Correction to an earlier draft of this note:** there are *two*
  readers of `verified:1`, not one. The second is the login MFA shortcut
  (`email, device_id, verified:1`), which never reads `expiry_time`, so widening that column
  provably cannot reach it. `tests/signup-lead-gate-otp-window-test.cjs` measures this
  against the dist and fails if a new reader ever starts constraining `expiry_time`.
- **Edit 4, added after probing production.** Answering an email-only body makes
  `/validator/account` an account enumeration oracle — ask it about an address, learn whether
  it has an account. It largely was one already (the email is checked first and
  short-circuits), but a valid mobile was the toll, and edits 1–2 remove that toll. The
  captcha guard `authRoute` puts on `/signup` was never on this route, so without something
  else the patch would ship an *unbraked* oracle. So `partialBodyCaptchaGuard` puts the toll
  back: a **partial** body must pass the same human check, a **full** body is not asked for
  one — which is what keeps the current `/sign-up` flow working, since it sends no
  `captchaToken` to this route. Production already has `CAPTCHA_SIGNUP=on`, so the brake is
  live the moment the patch is. Behind it, the per-IP limiter from
  `patch_default_api_signup_hardening.py` (10/min).
- Every product that tells a returning customer "you already have an account, log in" at the
  email step makes this trade; the alternative is walking them through a form that cannot
  succeed. The point is that the trade is braked, not that it is free.

### Tests (`tests/`, all run against a dist tree, no database or API box needed)
| File | Asserts | Result |
|---|---|---|
| `signup-lead-gate-guard-test.cjs` | the optional guard lets a phone-less body through and still refuses a landline that *is* sent; **the strict guard on `/signup` is unchanged** | 6 pass |
| `signup-lead-gate-account-test.cjs` | the check reads only what it is given — and an empty phone must not match a user whose phone column is empty; every old refusal still fires on a full body | 13 pass |
| `signup-lead-gate-otp-window-test.cjs` | exactly one reader of `verified:1` constrains `expiry_time`; fails if a new one appears | 10 pass |
| `signup-lead-gate-captcha-test.cjs` | the brake bites on partial bodies and never on full ones, and honours the switch | 6 pass |

Run each against an **unpatched** tree too: the account suite drops to 10/13 and the others
fail outright. A suite that passes on unpatched code is not testing the patch.

## Number purchase auth (F-API-1 / F-API-2, 11 Sep afternoon, NOT yet applied)
- `patch_default_api_number_purchase_auth.py`: `POST /api/did/buy-virtual-did` took
  `company_uuid` and `uuid` from the body, never read the token the page sends, and
  with `type:"login"` handed back a session for that uuid. Now `signupPurchaseAuth`
  (new `dist/middlewares/SignupTokenAuth.js`, tsc output of
  `src/middlewares/SignupTokenAuth.ts`) requires the sign-up/login JWT and refuses
  (403) a body naming another user or company. The two `/get-started` routes use the
  same shared middleware instead of the inline copy.
- `patch_default_api_complete_did_process_auth.py` (apply second): `POST
  /api/did/complete-did-process` placed a real carrier order for whatever the body
  said, with no login. Now `auth` + own-company check. Nothing on the website calls it.
- Every hand-off into `/phone-lines` already carries a token, and login tokens carry
  the same `uuid` claim, so the old flow and `/phone-lines-auth` keep working.
- `patch_default_api_trial_needs_trial_period.py` (F-API-3): `signup-on-trial` accepted any
  plan and set the expiry to `trial_period ?? 14` — Professional (trial_period 0) got a trial
  that expired the same day. Now 422 `PLAN_HAS_NO_TRIAL` unless `trial_period > 0`, and the
  expiry uses that number. Needs a plan with `trial_period > 0` to exist (owner's choice).
- `fix_ultimate_plan_cost.sql` (F-8): Ultimate's `plans.cost` rows were 2/6/12/24→378;
  the catalogue sells it at 42 monthly / 378 yearly. SQL on the shared MySQL, guarded.

### Applied 18 Sep 2026
Anchors were re-cut against the live dist first: three did not match the 11 Sep snapshot
they were written against (`express_1` not `express_2`, `RateLimit` already in the
`/account` chain, a normalized-email lookup, and a seat-ceiling check reading `model` that
had to move inside the new `if (plan_uuid)` block to stay in scope). `--check` caught all
of it. Proven live by probe, not by "pm2 said ok":

| Probe | Before | After |
|---|---|---|
| `/api/validator/account` `{email only}` | `403 INVALID_PHONE_TYPE` | `400 CAPTCHA_FAILED` — the brake, not a break |
| `/api/validator/account` full body, no token | — | `"Plan is not available."` — reaches the controller, so the **current** `/sign-up` flow is untouched |
| `/api/signup` `{landline}` | `400` | `400` — unchanged |

`CAPTCHA_SIGNUP=on` confirmed armed. The front-end is **not** deployed yet, and that
combination is stable: the old flow sends full bodies, which this patch deliberately does
not touch, and it benefits from the OTP fix straight away.

## Where it is live
- **The live API origin is `mcm-api-new` (104.194.8.181) since the 10 Sep cutover.**
  Applied there 11 Sep 10:41 UTC; backups `*.bak-signup-v2-{provision,routes,tax}-20260911-104152`.
  The same patch was applied on the old box mcm-new (121) earlier the same morning;
  it no longer serves api2.
- Website bundle `index-Dr9_x2HC.js`, rollback `/home/mycountrymobile-web/dist.bak-getstarted2-*`.

## Load test
`loadtest/signup-smoke.js` (k6 via docker), see `loadtest/README.md`.

## Not built yet (next phases)
- A lead of its own. The earliest server-side trace of a prospect is still the `Otp` row
  `/send-otp-signup` writes (email + device + time), and `signup` destroys it once the
  account exists - so an abandoned sign-up leaves an email and nothing else, and a finished
  one leaves no trace of how it went. A `signup_lead` table (email, name, plan, path, source
  /UTM, first seen, last step reached, outcome) needs a migration and is deliberately not in
  the patch above.
- Google / Microsoft sign-up inside the new flow (the old flow's SSO path is untouched).
- "Ask to join this company" (the exists screen offers log in / different name only).
- Trial lifecycle: reminder emails, trial-ended lock, billing summary "add seats" screen.
- Super-admin: sign-up funnel and provisioning-failure list in the admin portal.
- Making `/get-started` the default (flip `SIGNUP_V2_DEFAULT`, set `CAPTCHA_SIGNUP=on`).

## Browser test, 11 Sep 2026 (afternoon) — what broke and what was fixed

Driven end to end in Chrome as a new customer (trial path, Professional plan,
India address, throwaway inbox read through its API; the Turnstile widget passed
on its own, no CAPTCHA was clicked).

| Found | Fix |
|---|---|
| `"plan_duration" must be one of [1, 12]` on Start my trial | the flow now sends months (1 or 12); only monthly and annual are offered at sign-up |
| `"tax_calculation_id" is required` even for a trial | the trial quotes the tax first (1 seat, monthly) and hands the id over |
| `"password" is not allowed` | the sign-up API generates the password and emails it; the field is gone and the screen says so |
| `"captchaToken" is not allowed` | both sign-up schemas now accept the token (`UserValidator`, source + dist `.bak-captcha-field-*` on 104) |
| status route answered "Your session has been logged out" to the sign-up token | the two get-started routes verify the JWT themselves (`signupTokenAuth`, `patch_default_api_signup_token_auth.py`); the number-purchase route has no login guard at all, which is why the old flow never hit this |
| "Setting things up" spun forever when a status read failed | failed reads count as polls and show their reason; the stuck state is reachable |

Proven in the browser: account form → code (from the inbox) → about your team →
Start my trial → account + workspace created (db_status 1 within seconds) →
"Your workspace is ready" → existing number screen lists carrier numbers with the
trial token. Stopped before ordering a real number for a throwaway company.

Test companies created today on 104 (leave or delete): `Signup V2 Test 0911`,
`Signup v2 test 1789126625`, `Signup V2 Browser 0911`.

Traps: Cloudflare returns error 1010 to a python/urllib user agent — scripts
need a browser UA; `POST /api/send-otp-signup` requires `website_uuid`; every
request needs the `X-ORG-ID` header (apiClient adds it from localStorage `org_uuid`,
value for unified `a894b6f1-9b23-48e7-b3be-36297753d991`).
