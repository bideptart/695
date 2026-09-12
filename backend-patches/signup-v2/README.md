# Sign-up v2 (get-started) — 11 Sep 2026

The new sign-up, trial and purchase flow, built beside the current one.

## Website
- `/get-started?planId=<plan uuid>&isTrial=true|false` — `src/pages/get-started/`
  (index.tsx + get-started.css), logic in `src/lib/get-started-flow.ts`
  (20 tests: `tests/get-started-flow-test.cjs`).
- Trial path: account (with company address) → verify code → about your team →
  setting things up → main number. Buy path: account → verify → plan and seats →
  payment (order review + agreement + card on one screen) → setting things up → main number.
- The pricing page still sends people to `/sign-up`. Switch: `SIGNUP_V2_DEFAULT`
  in `src/pages/pricing/index.tsx` (build-time), or `localStorage.signup_v2 = "on"`
  on one browser for testing.
- The number screen is the existing `/phone-lines`, entered with the same state
  the old flow hands it (`numberScreenState()` in the lib).
- Human check: the account form carries the Turnstile widget and sends
  `captchaToken`; the server ignores it until `CAPTCHA_SIGNUP=on`.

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

## Where it is live
- **The live API origin is `mcm-api-new` (104.194.8.181) since the 10 Sep cutover.**
  Applied there 11 Sep 10:41 UTC; backups `*.bak-signup-v2-{provision,routes,tax}-20260911-104152`.
  The same patch was applied on the old box mcm-new (121) earlier the same morning;
  it no longer serves api2.
- Website bundle `index-Dr9_x2HC.js`, rollback `/home/mycountrymobile-web/dist.bak-getstarted2-*`.

## Load test
`loadtest/signup-smoke.js` (k6 via docker), see `loadtest/README.md`.

## Not built yet (next phases)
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
