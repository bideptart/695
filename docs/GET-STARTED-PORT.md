# /get-started port from the Unified reference

Reference: `bideptart/mycountrymobile-web` main `d83fd391` (the flow live at unified.mycountrymobile.com).
695's get-started files were byte-identical to the reference at `5a9f0f79`, so the reference
files were taken whole and only 695's own specifics put back.

## Files changed

| File | Change |
|---|---|
| `src/pages/get-started/index.tsx` | Reference version. 695 kept: site logo from `useOrganization()` (`mainSiteInfo.small_logo`, fallback `LogoIcon.svg`) instead of the reference's `mcm-logo.png`. A trial whose tax quote fails shows the quote's error and stops, because 695's backend refuses an empty `tax_calculation_id` (see Payment step below). Unused eslint-disable lines removed. |
| `src/pages/get-started/get-started.css` | Reference version, unchanged. |
| `src/lib/get-started-flow.ts` | Reference version; one regex escape tidied for eslint (`[ '-]`, same meaning). |
| `src/lib/campaign-timezone.ts` | `chooseSignupTimezone` takes an optional `countryIso` (get-started passes it): US falls back to PST, other countries to their first zone. Callers that do not pass it (/sign-up, licensing page) keep the old PST rule. |
| `src/lib/campaign-timezone.test.ts` | Test for the new `countryIso` branch. |
| `src/lib/licensing/signup-live.ts` | Names are now checked by `identifyProblems` (the reference moved them out of `detailsProblems`); the licensing page's checks are unchanged. |
| `src/components/numbers/number-picker.tsx` | `featureCode`: a number feature can be a string or `{ name }` (reference). The reference's CustomSelect restyle was not ported. |
| `src/pages/login/index.tsx` | Get-started parts only: a login refused as an unpaid sign-up goes to `/get-started?step=payment`; a "number incomplete" sign-up (password or Google) gets "You still have a pending signup. Please complete that." Layout, logo and Google button changes were not ported. |
| `tests/get-started-flow-test.cjs`, `tests/get-started-flow.build.cjs` | Reference test (128 checks) and a rebuilt bundle (`--bundle --alias:@=./src`). |

Not changed: `src/router/index.tsx` (same `get-started` route), `src/services/api/*` (every function the
page imports already exists; 695's `resendSignupCredentials(token)` is kept because the page calls it
with the sign-up token), the pricing page.

## The flow now

1. **Welcome**: "Continue with Google" or "Sign up with your email".
2. **Identify pop-up** (no rail): work e-mail, then first and last name (3-20 letters), Turnstile, then the
   six-digit code inside the pop-up. Google proves the e-mail on its own and skips this.
3. **/pricing** to choose a plan (unless the link already has `planId`), back to /get-started.
4. **Company** (rail 1): company name and mobile.
5. **Address** (rail 2): street, country, state, city, postal code, time zone.
6. Then by path:
   - Trial: **Team** → **Card** (saved, not charged; skipped when the plan has `trial_requires_card = N`) → **Setting things up** → **Number**.
   - Buy: **Plan and seats** → **Payment** (tax quote from the address) → **Setting things up** → **Number**.
   - No-fee plan: **Setting things up** → **Number**.
7. **Done**: "You are on the phone network", with "Resend login details" (60 s cool-down).

Detours: "already has an account" (exists), "you already started signing up" resume prompt (draft /
unpaid / no number / login details not sent), session expired on setting-up.

## Endpoints

| Call | Endpoint | 695 default-api |
|---|---|---|
| validateAccountQuiet | POST /api/validator/account | exists (validatorRoute.js:21) |
| sendOtpForSignUPQuiet | POST /api/send-otp-signup | exists (authRoute.js:157) |
| verifyOtpQuiet | POST /api/verify-otp | exists (authRoute.js:164) |
| googleLogin | POST /api/auth/google | exists (authRoute.js:183; answers SSO_NEW_USER) |
| useGetPlans | GET /api/plan/list | exists (planRoute.js:40) |
| getPlanInfo | GET /api/plan/info/:uuid | exists (planRoute.js:39) |
| getTaxesAndFeesQuiet | POST /api/plan/calculate-tax | exists (planRoute.js:43) |
| signup | POST /api/signup | exists (authRoute.js:153) |
| signupOnTrial | POST /api/signup-on-trial | exists (authRoute.js:155) |
| getSignupStatus | GET /api/get-started/status | exists (authRoute.js:162) |
| retrySignupProvision | POST /api/get-started/provision-retry | exists (authRoute.js:163) |
| countryList | GET /api/didw/country-list | exists (didWRoute.js:33) |
| lookupInventory | POST /api/did/inventory/available | exists (didRoute.js:85) |
| buyVirtualDID | POST /api/did/buy-virtual-did | exists (didRoute.js:79) |
| resendSignupCredentials | POST /api/get-started/resend-credentials | **MISSING** |
| resumeSignupPayment | POST /api/signup/resume-payment | **MISSING** |
| putSignupDraft | PUT /api/signup/draft | **MISSING** |

Also missing in 695's backend: the answer codes the resume prompts read: `SIGNUP_DRAFT_EXISTS`,
`SIGNUP_PAYMENT_INCOMPLETE`, `SIGNUP_NUMBER_INCOMPLETE`, `SIGNUP_CREDENTIALS_INCOMPLETE` (from
/validator/account, /verify-otp, /login, /auth/google) and `draft_token` from /verify-otp. None of
them occurs anywhere in `/var/www/prod/default-api/dist`. The reference backend that implements them is
not in the frontend repo (it is Unified's default-api, not reachable from here).

How the page behaves without them (nothing breaks):
- Drafts are only saved when /verify-otp returns a `draft_token`; 695 never does, so no PUT is sent and
  the flow survives a reload through sessionStorage only (no cross-device resume).
- Resume prompts and "resume payment" only open on those codes, so on 695 they never show. Someone
  who stops after creating an account is told the e-mail already has an account.
- "Resend login details" on the done screen shows "We could not send your login details" and allows a
  retry after 60 s. Login details are still e-mailed by the buy-number call when it succeeds.

Deliberate difference from the reference: on password login, a paid account with no main number
still goes to `/phone-lines` (695's way to finish it). The reference shows "pending signup" instead and
relies on the missing `SIGNUP_NUMBER_INCOMPLETE` resume, which would leave such a customer stuck on 695.

Not ported (outside /get-started): the pricing page's `&cycle=` on plan links. Without it the plan
step opens on the default cycle rather than the one picked on /pricing.

## Payment step: "Invalid address details" and "Tax: unavailable"

The owner's screenshot (`?step=payment`, Ultimate, 1 seat, Annual): Place order showed "Invalid address
details. Please check your state, city, and ZIP code." and the summary said tax "unavailable".

Where the text comes from: not the front end. It is default-api
`dist/helpers/CommonHelper.js` lines 2656-2685 (`calculatePlanTax`, catch block), called by
POST /api/plan/calculate-tax (`controllers/PlanController.js` 336-357). Any Stripe Tax error whose
message contains address / postal / zip / state / city / country / line1 is replaced with that sentence
(line 2681-2682). The real Stripe message is only written to the API's error log
(`console.error("CommonHelper.ts ~ calculatePlanTax ~ Tax error =====> ", ...)`, line 2658). The page
shows the toast from the failed quote, so the summary has no tax.

What the reference sends, and what 695 sent before:

| Field | Reference (and this port) | 695 before |
|---|---|---|
| line1, state (ISO), postal_code, country (ISO) | yes | yes |
| city | always sent; **required** on the address step | sent only when filled; not required |
| website_uuid | sent (`org_uuid` from the browser) | not sent |
| type, plan_uuid, licenses, plan_duration | `SIGNUP`, plan, seats, cycle months | same |

No billing address is asked for on the payment screen in either app; the card form is the same
component. The tax is always worked out on the company address from the Address step. The port also
sends someone back to the Address step when state or city is missing on arrival at Payment.

City matters on 695 for a second reason: `/api/signup` and `/api/signup-on-trial` both validate with
`validators/UserValidator.js` `signupUser` (lines 8-38), where `company_city` is required (line 20).
The old 695 page let it be empty.

What the front end cannot fix (open backend items, nothing applied):
1. **Real reason hidden.** `CommonHelper.js` 2679-2683: pass Stripe's own `error.code` and message
   through, keeping the address sentence only for `customer_tax_location_invalid`. Account-level
   errors also mention "address", e.g. a Stripe account (or the test-mode side used by
   `helpers/stripeModeStore`) with Stripe Tax not set up or no head office address. Those currently
   read as a customer address problem. If the log line above shows a head-office/tax-settings message,
   the fix is in the Stripe Dashboard (Settings > Tax, in the mode the organisation uses), not in code.
2. **No order without tax.** `UserValidator.js` line 32 makes `tax_calculation_id` a required non-empty
   string, and `AuthController.js` 1308-1309 reads the Stripe calculation by that id. So 695 cannot take
   a paid order, or start a trial, without a working tax quote. The reference page also refuses Place
   order without a tax id. For trials the reference sends an empty id (Unified's backend accepts it).
   On 695 the page now shows the quote's own error and stops instead of sending a request that would be
   refused. Allowing untaxed orders or trials is a backend change and the owner's decision.

## Test by hand (staging)

1. /get-started → Sign up with your email: a real address; the code arrives; wrong code shows an error;
   Resend waits for its cool-down; Turnstile appears and is required.
2. Names under 3 letters or with digits are refused in the pop-up.
3. Continue with Google: a new Google identity goes to /pricing without a code; an existing one is told to log in.
4. Pick a plan on /pricing → lands on Company (rail dot 1), then Address (city is required; use a real
   US address whose ZIP matches the state, e.g. 1600 Amphitheatre Pkwy, Mountain View, CA 94043); the time zone defaults to the
   browser's zone, else PST for the US, else the country's first zone.
5. Trial: Team → card 4242 4242 4242 4242 (any future date, any CVC) → Setting things up → Number.
6. Buy now: seats and cycle, Payment shows a tax figure (not "unavailable"), pay with 4242 4242 4242 4242; try
   4000 0027 6000 3184 for 3-D Secure.
7. Number: pick one of the five local numbers, buy it; done screen; login details e-mail arrives.
8. Reload on each step: it returns to the same step.
9. Login with an account that is still unpaid → /get-started?step=payment.
