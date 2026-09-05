# The Frontend Bible
### Every screen in the console, how it works, and whether the server agrees
**4 September 2026 · read from the source, not from memory**

---

## How to read this

This document answers three questions for every part of the console:

1. **What is it?** — the screen, its address, and the file it lives in.
2. **How does it work?** — the logic, step by step, with the real API calls.
3. **Is it real?** — whether the server honours what the screen promises.

Question 3 matters most. A screen that saves a setting is not the same as a
feature that works. Throughout, findings are marked:

| Mark | Meaning |
|---|---|
| **LIVE** | The screen works and the server acts on it |
| **STORED ONLY** | The screen saves it. Nothing reads it back |
| **PARTIAL** | Works, with a fault you will notice |
| **NOT WIRED** | The screen exists. There is no backend behind it |
| **DEAD** | Code that can never run |

Backend truth is cross-checked against `docs/status-by-feature-2026-09-03.md`,
which was verified against the live system on 2–3 September.

---

# Part 0 — The shape of the thing

## 0.1 Size, measured

| Thing | Count |
|---|---|
| TypeScript / TSX files | 942 |
| Lines of code | 299,411 |
| Screen components (default export under `src/pages`) | 506 |
| Route entries in the router | 218 |
| API endpoint constants | 348 |
| Files containing a dialog or modal | 216 |
| Forms using react-hook-form | 125 |
| `useQuery` call sites | 880 |
| `useMutation` call sites | 514 |
| Distinct socket event names | 59 |

Where the code sits:

| Folder | Files | Lines |
|---|---|---|
| `src/pages` | 625 | 220,065 |
| `src/components` | 173 | 35,025 |
| `src/lib` | 71 | 17,045 |
| `src/context` | 8 | 12,793 |
| `src/services` | 15 | 9,872 |
| `src/hooks` | 40 | 4,532 |
| `src/router` | 3 | 2,559 |

Admin Settings alone is 99,739 lines — a third of the whole product. Inside it,
the AI knowledge base is 38,744 lines, bigger than the entire messenger.

## 0.2 The eight biggest files

These eight files are where the risk lives. Any one of them is bigger than most
whole applications.

| Lines | File |
|---|---|
| 9,271 | `src/pages/admin-settings/knowledge-base/ai-receptionist/new-ai-receptionist.tsx` |
| 7,845 | `src/assets/icons/index.tsx` |
| 6,166 | `src/pages/admin-settings/knowledge-base/ai-agent/create-chatbot-agent.tsx` |
| 5,604 | `src/pages/messenger/chat/index.tsx` |
| 5,192 | `src/context/socket-events-context.tsx` |
| 3,666 | `src/context/jitsi-context.tsx` |
| 3,300 | `src/services/api/index.tsx` |
| 3,161 | `src/context/dialpad-context.tsx` |

## 0.3 What the browser actually downloads

Measured on the built `dist/` folder: 53 MB total, 370 JavaScript chunks.

| Asset | Raw | Gzipped |
|---|---|---|
| `city-*.js` | 8,419 KB | **2,269 KB** |
| `index-*.js` (main entry) | 3,983 KB | 1,145 KB |
| `lib-jitsi-meet.min.js` | 1,086 KB | — |
| `index-*.css` | 491 KB | 96 KB |

**Finding — the heaviest thing we ship sits on the signup page.**
`country-state-city` compiles to an 8.4 MB chunk. It is imported by
[signup/index.tsx:25](src/pages/signup/index.tsx:25),
[company-emergency-address.tsx:6](src/pages/admin-settings/company/company-emergency-address.tsx:6),
[site-info/index.tsx:5](src/pages/admin-settings/company/new-site-steps/site-info/index.tsx:5)
and [company-record.tsx:33](src/pages/admin-settings/company/company-record.tsx:33).

A brand-new visitor downloads 2.3 MB (gzipped) of world city data before they
can type their billing address. It is the single largest asset in the product,
and it is on the one page where we are asking a stranger for money.

The fix is well understood: load the city list on demand per country, or replace
it with a lookup against an endpoint. It is one import, in four places.

## 0.4 Testing, honestly

There is no component test framework — no Jest, no Vitest, no Testing Library,
no Playwright. `npm test` runs `tsc -b && eslint .`; it type-checks and lints,
it does not test behaviour.

What does exist is a set of plain Node scripts in `tests/`, described in
[tests/README.md](tests/README.md). Their stated purpose is good engineering:

> "The point of these is that the logic lives in `src/lib/` as a module rather
> than inside a component, so it can be proven now and reused by whoever builds
> the backend later."

**Result of running all of them: 40 tests, 40 pass, 0 fail.**

They cover 38 of the 70 modules in `src/lib` — **54%**. Some of the tests are
genuinely careful: `queue-members` deliberately keeps a control case that
reproduces the old stale-list bug, so the fix cannot be taken on trust.

The 32 lib modules with no test include several that make real decisions:
`ip-allowlist`, `monitoring-actions`, `greeting-slots`, `voicemail-greeting`,
`location-readiness`, `campaign-dial-mode`, `call-forwarding-record`,
`recording-announcement`, `holiday-presets`, `fetch-all-pages`, and `utils`
(1,815 lines, imported nearly everywhere).

Nothing at all tests a screen. Every one of the 506 page components is unproven
except by hand.

---

# Part 1 — How a page is protected

## 1.1 The four guards

Every request for a page passes through up to four checks, in this order.

**1. `PlanPendingGuard`** — [src/auth/plan-pending-guard.tsx](src/auth/plan-pending-guard.tsx)
If there is a token *and* `localStorage['ucaas-plan-pending'] === 'true'`, the
user is sent to `/renew-plan` and nothing else renders. This is the "your plan
expired, pay before you do anything" wall.

**2. `AuthProvider`** — [src/auth/auth-provider.tsx](src/auth/auth-provider.tsx)
In order: wait for the user to load; no token → back to login; plan pending →
`/renew-plan`; **no free DID → `/phone-lines-auth`**. That last one is worth
noting — a company that has not picked its included phone number is locked out
of the entire application until it does.

**3. `AuthRemover`** — [src/auth/auth-remover.tsx](src/auth/auth-remover.tsx)
The mirror image, on public pages. A signed-in user cannot see `/pricing` or
`/sign-up`. A plan-pending user *can*, so they are able to reach `/renew-plan`.

**4. `ProtectedRoute`** — [src/router/protected-route.tsx](src/router/protected-route.tsx)
The per-page gate. Four kinds of check:

| Check | What it means | On failure |
|---|---|---|
| `trialRestricted` | Not available on a trial | "Upgrade required" screen |
| `adminOnly` | Administrators only | "Access denied", naming the section |
| `feature` | The **company's plan** includes it | Admin sees "upgrade"; others bounce to `/dashboard` |
| `permission` | **This user's role** allows it | Same |

Two design decisions here are correct and worth keeping:

- **A missing key is a refusal, not permission.** `hasPermission !== true` is the
  test. A typo in a permission string locks the page rather than opening it.
- **`adminOnly` is checked first**, before the plan gate, so an admin-only page
  never tries to sell the customer a bigger plan to reach something no plan
  would give them.

## 1.2 Which routes are actually guarded

Measured across all 218 route entries:

| | Count |
|---|---|
| Wrapped in `ProtectedRoute` | 86 |
| — with a plan-feature gate | 55 |
| — with a permission gate | 75 |
| — admin only | 10 |
| — trial restricted | 3 |
| Not wrapped | 132 |

**The 132 unwrapped routes are not 132 holes.** The router states the rule
itself, at [router/index.tsx:1728](src/router/index.tsx:1728):

> "…ten sat under `/reports`, which guards its children, and this one and
> `account/phone` are a person's own inbox and own phone settings, which
> everybody should reach. They are unwrapped rather than given guards so that a
> `ProtectedRoute` in this file always means a real check, and an empty one is
> never mistaken for protection again."

Confirmed: `/reports` carries the gate and its ten child reports inherit it.
This is a deliberate and defensible convention.

## 1.3 The permission vocabulary

Nineteen plan-feature keys and thirty-two permission keys are used as route
gates. The modules are:

`account_setting` · `ai` · `calling_rates` · `campaign` · `chat` · `contact` ·
`integration` · `monitoring` · `omni_channel` · `phone_system_action` ·
`reports` · `settings` · `video` · `virtual_numbers`

Two shapes appear: `<module>.IS_SHOW` for "the plan includes this", and
`<module>.action.<verb>` or `<module>.access.<OBJECT>` for "this role may do it".

[src/hooks/rbac.tsx](src/hooks/rbac.tsx) unwraps the response, which arrives in
at least three different shapes — the company's is `plan_features.plan_features`,
a role's is `permission.plan_features`, and either may be a JSON string. It
unwraps up to three levels deep and parses strings. It also aliases a
long-standing misspelling, `wishper` → `whisper`, so older custom roles keep
working.

**The critical caveat.** Per `docs/status-by-feature-2026-09-03.md`, roles and
permissions are **STORED ONLY** — "Browser-only; no controller checks a
permission." Everything in this section hides buttons and blocks page renders.
None of it stops a determined request. The frontend is honest about this in
places; see §3.6.

### A real inconsistency worth fixing

The same feature — supervisor monitoring — is gated by **three different
permission namespaces** depending on where you stand:

| Where | Key used |
|---|---|
| Router guard | `monitoring.action.view` |
| Monitoring sidebar | `phone_system_action.*` |
| The Listen/Whisper/Barge buttons | `monitoring_features.action.*` |
| Header's landing-page choice | `plan_features.monitoring.action.view` |

Four namespaces for one feature means a role can be granted the page and refused
the buttons, or the reverse.

---

# Part 2 — From stranger to signed-in user

This is the journey a brand-new customer takes. Five screens, in order.

## 2.1 `/pricing` — choosing a plan

**File:** [src/pages/pricing/index.tsx](src/pages/pricing/index.tsx) (1,173 lines)

Plan cards come from `GET /api/plan/list`. Each card reads `plan_name`, `cost[]`,
`description`, `licenses`, `trial_period`, `uuid`. The price shown is
`discount_enabled ? discount_price : original_price`. Licences print as
`Up to N` or `Unlimited` when `licenses` is 0. Card zero always gets a hardcoded
**Popular** badge.

Three buttons leave this page:

| Button | Goes to |
|---|---|
| Subscribe Now | `/sign-up?planId=<uuid>&isTrial=false` |
| `{n}-days free trial` | `/sign-up?planId=<uuid>&isTrial=true` |
| Contact Us (custom card) | `/sign-up?planId=custom&isTrial=false` |

### Three problems on this page

**Two price sources that can disagree. (PARTIAL)**
The cards use live API prices. The long "Compare plan features" table below them
uses a *local file* — `src/lib/plan-catalogue.ts` — hardcoded at Basic $0,
Starter $18, Professional $30, Ultimate $42. The two are never reconciled.
This is the frontend half of a known billing fault: the status report records
Ultimate as **$2/seat in the database against $42 on the comparison table**.

**Annual pricing is a promise the page cannot keep. (PARTIAL)**
There is a Monthly/Annually switch. But every plan in the local catalogue has
`yearlyPerSeat: null`, so the comparison table always prints *"annual billing
quoted on request"*. Worse, `/sign-up` hardcodes `resolvedPlanDuration = 1`
([signup/index.tsx:148](src/pages/signup/index.tsx:148)) — **the annual choice is
silently thrown away the moment the visitor clicks Subscribe.**

**The navigation menus are unmodified template boilerplate. (NOT WIRED)**
[pricing/dropdown.tsx](src/pages/pricing/dropdown.tsx) is rendered under all four
nav items and still contains stock placeholder content — *"Analytics / Get a
better understanding of your traffic"*, *"Engagement"*. No links, no handlers.
"International Top-Up" is a bare `<div>` with no click handler at all. This is
visible to every prospective customer.

Also on the page: every plan card lists the **same** feature bullets, from a
shared `PRICE_FEATURES` constant. The cards do not differentiate themselves.

## 2.2 `/sign-up` — who you are and where you are

**File:** [src/pages/signup/index.tsx](src/pages/signup/index.tsx)

Eleven fields, validated with yup in `mode: 'all'` (so errors appear as you type):

| Field | Rule |
|---|---|
| `first_name`, `last_name` | 3–50 chars, at least one letter, no edge spaces |
| `phone` | 9–15 digits, country picker defaults to US |
| `email` | regex + no spaces + ≤50; read-only if arriving from Google/SSO |
| `company_name` | 2–50 |
| `company_address` | 2–50, at least one letter |
| `company_country` | required |
| `company_state` | required — hidden and auto-set to "N/A" for countries with no states |
| `company_city` | required, same pattern |
| `company_postal_code` | validated per country; unknown countries fall back to "≥3 characters" |
| `timezone` | required; auto-selects the country's first timezone |

### The submit chain — and why it fails confusingly

Pressing Continue runs three calls in sequence:

1. **`POST /api/plan/calculate-tax`** — needs the full address, returns the tax.
2. **`POST /api/validator/account`** — the real duplicate check on email,
   company name and phone.
3. **`POST /api/send-otp-signup`** — emails a 6-digit code.

**Finding — the error branch for a bad address can never run. (DEAD)**
[signup/index.tsx:321](src/pages/signup/index.tsx:321) checks
`if (response?.status === 422)` and shows *"Invalid address details. Please check
your state, city, and ZIP code."* But the call uses `mutateAsync`, which
**throws** on a 422 rather than returning it. The check is unreachable. The user
instead gets the generic toast from the axios interceptor, and the flow simply
stops with no explanation of which field is wrong.

This is the frontend half of a long-standing confusion: a genuine duplicate
phone or company (step 2) and a genuine bad address (step 1) both surface as the
same shrug.

### The OTP dialog

[src/pages/signup/otp-verification.tsx](src/pages/signup/otp-verification.tsx).
Cannot be dismissed — Escape and outside-clicks are both blocked. Six digits,
**auto-submits the instant the sixth digit lands**. A 120-second resend timer
(60 on subsequent resends). Remaining attempts are read from three possible field
names (`remainingAttempts`, `remaining_attempts`, `attempts`) and shown in amber.

**Google and SSO signups skip OTP entirely** and go straight to `/payment`.

## 2.3 `/payment` — the card

**File:** [src/pages/signup/payment.tsx](src/pages/signup/payment.tsx)

Stripe Elements, with the publishable key taken **per organisation** from
`mainSiteInfo.stripe_publish_key` — not from an env var. This is what makes the
white-label clones work.

Licence count is adjustable (minimum 1; maximum from the plan, or unlimited when
`licenses === 0`). Changing it re-posts `calculate-tax` and repaints Subtotal /
Taxes / Total live. On a trial both buttons lock at 1 and the total shows $0.

The account is created here, not earlier:

| Situation | Endpoint |
|---|---|
| Trial signup | `POST /api/signup-on-trial` |
| Paid signup | `POST /api/signup` |
| Expired customer repairing their account | `POST /api/payment/initial-plan-payment` |

Three response branches: a Stripe error message, a `requires_action` branch that
runs 3-D Secure via `stripe.confirmCardPayment`, or success.

**Finding — a failed payment never shows the failure dialog. (PARTIAL)**
All three mutations have an `onError` handler whose body is empty, with
`setIsPaymentFailed(true)` **commented out**
([payment.tsx:138](src/pages/signup/payment.tsx:138), 159, 181). The carefully
built "Your Payment has Failed!" dialog — which even reassures the user their
account was created — is only reachable through a 3-D Secure failure. A plain
declined card produces a single toast and a screen that appears to have done
nothing.

**`/payment-success` is a dead route. (DEAD)** The entire file is
`return <Navigate to="/" replace />`. Nothing links to it. The real success path
is a modal on this page.

## 2.4 `/phone-lines` — picking the included number

**File:** [src/pages/signup/phone-lines.tsx](src/pages/signup/phone-lines.tsx) (804 lines)

Also mounted at `/phone-lines-auth` for existing users who never picked one.

Four cascading dropdowns, each clearing everything below it:

**Country** → **DID Type** (filtered to `local` and `mobile` only) → **Region** →
**Area Code**, then a table of number groups, then up to ten available numbers.

| Step | Endpoint |
|---|---|
| Countries | from the plan, or `GET /api/didw/country-list` |
| Types | `GET /api/didw/group-types?country_iso=` |
| Regions | `POST /api/didw/region-list` |
| Area codes | `POST /api/didw/nanpa/prefix` |
| Groups | `POST /api/didw/group` |
| Numbers | `POST /api/didw/available` |
| Reserve | `POST /api/didw/reservation/general` |
| Buy | `POST /api/did/buy-virtual-did` |

A **two-minute countdown** ("Please complete the purchase within MM:SS") runs
after a number is selected; on expiry it clears the choice, refetches, and starts
again, indefinitely.

### Four faults on this screen

1. **Only the first ten numbers are ever shown.** `slice(0, 10)` at
   [phone-lines.tsx:673](src/pages/signup/phone-lines.tsx:673), with no paging.
2. **The form's validation is switched off. (DEAD)** `phoneLinesValidationSchema`
   is written and then never attached — the `yupResolver` line is commented out
   at [phone-lines.tsx:119](src/pages/signup/phone-lines.tsx:119). Every
   `errors?.*` message on the page is unreachable.
3. **The bulk-quantity path cannot be reached. (DEAD)** Its dropdown is commented
   out and the submit button requires a single selected number.
4. **The purchase sends `features: []`** and omits country, state, city and site —
   all commented out, including a hardcoded site UUID left in the comment.

Backend reality check: per the status report, **buying a number is currently
down** — the carrier has rejected the API key with a 401 since 1 September. This
screen is well built and cannot complete today.

## 2.5 `/` — logging in

**File:** [src/pages/login/index.tsx](src/pages/login/index.tsx) (901 lines)

Login is a **two-step** process. `POST /api/login` does **not** sign you in; on
success it calls `POST /api/send-otp`, and only `POST /api/verify-otp` completes
the session.

**Trusted device.** A checkbox, *"Skip the code on this device for 30 days"*,
stored in `localStorage['ucaas-remember-device']`. If `send-otp` answers
`otp_required === false`, the page shows *"Signed in on a recognised device"* and
completes sign-in with no code. This matches the verified backend behaviour.

**Captcha.** Cloudflare Turnstile, via
[src/hooks/use-turnstile.tsx](src/hooks/use-turnstile.tsx). The Sign In button is
**not rendered at all** until the challenge passes — a stronger design than
disabling it. Skipped entirely on localhost.

**Coverage gap.** Turnstile is used on exactly two screens: login and
forgot-password. **Signup, accept-invite, reset-password and the SSO email lookup
have no captcha.** Signup is the one that costs money to abuse.

**Where you land after signing in** — `finishSignIn`, the single funnel for the
OTP, trusted-device and Google paths:

| Condition | Destination |
|---|---|
| Plan payment pending | `/renew-plan` |
| `!payment_verified` | `/payment` (repair flow) |
| Verified but no free DID | `/phone-lines` |
| Otherwise | `/dashboard`, then a full page reload |

Note the code checks **both** `isPlanPaymentPending` and the misspelling
`isPlanPayemntPending`, in two places — the API has shipped both.

**Google sign-in** posts the credential to `POST /api/auth/google`. A new user
gets `code === 'SSO_NEW_USER'`, is stashed in `sessionStorage['google_signup']`,
and is sent to `/pricing` to pick a plan first.

**Enterprise SSO** resolves the email against
`GET /api/auth/sso/resolve` and, for SAML, does a full-page redirect to
`/api/auth/sso/saml/{company_uuid}/login`.

**Finding — the SSO lookup bypasses the API client.** It uses a raw `fetch`
([login/index.tsx:466](src/pages/login/index.tsx:466)), so it sends no
`Authorization` header, no `X-ORG-ID` header, and gets none of the shared error
handling.

**Finding — the SSO email form is duplicated**, and one copy is dead code behind
a wrapper that can never show it.

**Housekeeping.** Eight `.bak-*` copies of `login/index.tsx` are committed in the
repository from the 3–4 September SSO work, plus backups of `signup/index.tsx`,
`payment.tsx` and `services/api/index.tsx`. `login/index.tsx` also carries about
80 lines of commented-out code duplicating `finishSignIn`.

## 2.6 The other doors

| Screen | File | Notes |
|---|---|---|
| `/forgot-password` | `login/forget-password/` | Captcha'd. On success it hides the form and says nothing in place — the only feedback is a toast. Right-hand panel is placeholder marketing copy ("Aliah Lane, Founder, Layers.io") |
| `/reset-password` | `login/reset-password/` | Live rule checklist: ≥8 chars, upper, lower, digit, symbol, no spaces. **No captcha.** Carries a dead yup rule referring to an `old_password` field that does not exist on the form |
| `/accept-invite` | `login/accept-invite/` | The best-built screen in this group. Proper state machine (`loading / ok / invalid / expired / accepted / error`), distinct copy per state, `data-testid` hooks. Requires **12** characters. Deliberately does *not* sign you in after accepting |
| `/renew-plan` | `login/renew-plan.tsx` | Every exit is a logout. `useBlocker` intercepts all navigation; a browser refresh is detected and wipes the session. Renew and trial-upgrade both end in "please log in again" |
| `/verify-access-token` | `verify-access-token/` | **Accepts any string as a session token.** The only validation is that it does not contain an ellipsis (a truncated paste). A bad token leaves a permanent spinner and a console error |
| `/no-organization` | `no-organization/` | **Orphaned.** The redirect that used to reach it is commented out in `organization-context.tsx:98` |
| `/change-password` | `change-password/` | Not a route — a dialog from the header avatar menu. Its old-password complexity rules are commented out |

## 2.7 The session, in full

**There is no refresh token anywhere in the frontend.** A token is issued once
and used until something returns 401.

Storage keys that make up a session:

| Key | Store | Purpose |
|---|---|---|
| `ucaas-public-token` | localStorage | The bearer token — the whole session |
| `ucaas-device-id` | localStorage | Per-browser id, generated once; sent on login, OTP and number purchase |
| `ucaas-remember-device` | localStorage | The 30-day OTP skip |
| `ucaas-plan-pending` | localStorage | Forces every route to `/renew-plan` |
| `org_uuid` | localStorage | Written automatically by the response interceptor; sent back as `X-ORG-ID` on every request |
| `google_signup` / `sso_signup` | sessionStorage | Carried into signup |
| `ucaas-renew-plan-from-app` | sessionStorage | Distinguishes in-app arrival from a page refresh |

**User data** comes from one query — `GET /api/user/info` — held in
[src/context/user-context.tsx](src/context/user-context.tsx). It refetches **every
six hours, even in a background tab**, and the comment explains exactly why:

> the same response carries the softphone's **TURN credentials**, whose lifetime
> on the API is 24 hours; fetching them once at login left long-lived tabs with
> dead relay credentials and calls that died about 15 seconds in.

That is a good fix for a real, diagnosed problem.

**Three ways a session ends:**

1. **Logout** — `POST /api/logout`, then disconnect the socket, then clear.
2. **Any 401** — the axios interceptor clears the token and fires an
   `unauthorized-session` event; the header opens a non-dismissable "Session
   Terminated" dialog. Calls that opt into `allowUnauthorized: true` are exempt,
   because some `/api/admin` routes answer 401 to every ordinary customer as a
   *permission* answer — and tearing the session down on that logged people out
   for pressing a button.
3. **Idle timeout** — [use-idle-timeout.ts](src/hooks/use-idle-timeout.ts) reads
   the company's setting, clamps it between 5 minutes and 8 hours, warns for 60
   seconds, shares activity across tabs, and **holds the clock while a call is
   live**. That last detail is the difference between a security feature and a
   support ticket.

If `/api/user/info` fails three times in a row, the user is logged out.

---

# Part 3 — The phone: making and taking calls

## 3.1 Three separate calling engines

This is the single most important architectural fact in the product, and it is
easy to get wrong. There are **three** real-time engines, and they share nothing.

| Engine | Library | Lives in | Used for |
|---|---|---|---|
| **JsSIP** | `jssip` | `src/context/dialpad-context.tsx` (3,161 lines) | The PSTN softphone — the dialpad, real phone calls |
| **Jitsi** | `lib-jitsi-meet` (self-hosted script) | `src/context/jitsi-context.tsx` (3,666 lines) | In-app video/voice calls from chat, and the meetings product |
| **LiveKit** | `livekit-client` | AI receptionist screens only | Test calls to an AI voice agent |

`useAvCall()` is not a call hook — it is four lines re-exporting the Jitsi
context.

### Where the network settings come from

**The softphone (JsSIP) builds its own ICE config** at
[dialpad-context.tsx:627](src/context/dialpad-context.tsx:627). The TURN
credentials arrive on the user profile — `stun_url`, `turn_url`, `turn_urls`,
`turn_username`, `turn_password` — and the code deliberately uses **every** relay
address offered, not just the first. The comment explains why:

> "A browser on a network that blocks outbound UDP gathers no relay candidate
> from a UDP-only list, and the call then dies about fifteen seconds in."

That matches the verified backend finding exactly: *"TURN has no TCP fallback;
call connects, stays silent"* and *"Calls drop at 15 seconds"*. The frontend has
done its half correctly. The relay list it is given is the problem.

The only hardcoded fallback is `stun:stun.l.google.com:19302`.

**Jitsi has no ICE config in the frontend at all.** It sets `useStunTurn: true`
and lets the meeting server supply the relay list. Its hostnames are hardcoded in
[src/services/jitsi/config.ts](src/services/jitsi/config.ts) —
`meet.mycountrymobile.com` — with **no environment variable**. A white-label
clone gets the main brand's meeting server.

## 3.2 `/phone` — the unified console

**File:** [src/pages/phone/console/index.tsx](src/pages/phone/console/index.tsx)

Three columns: a call list, a stage, and an intelligence panel.

### Zone 1 — the call list (left)

A date-range picker defaulting to Today, three source tabs (**Calls /
Recordings / Voicemails**, Recordings plan-gated), four direction filters
(All / Inbound / Outbound / Missed), and a search box.

Endpoint: `POST /api/tenant/report/phone-call-list`, 50 rows a page, loaded with
a **Load more** button.

Two deliberate design decisions worth noting:

- **The name in a row is plain text; only the phone button dials.** The comment
  records why: *"scanning the list used to place a call the moment a number was
  brushed."*
- **Missed is filtered in the browser, not the server.** `direction='Missed'` is
  not a value the switch records, so a server-side filter returns nothing. The
  console fetches unfiltered and narrows locally.

### Zone 2 — the stage (centre)

Five mutually exclusive screens: past-call record, idle dialler, dialling /
incoming, wrap-up, and active call.

The **idle dialler** has a "Calling as" caller-ID picker, a dial field that
doubles as directory search, contact and extension suggestions in one shared
scroller, a 12-key pad, and a "Ready state" card showing station registration,
extension, caller ID and last error.

The **active call** offers eleven controls: Mute, Hold/Resume, Transfer, Add,
Merge (disabled below two calls), Keypad, Record, Transcribe, Speaker, Script,
Members.

### Zone 3 — the intelligence panel (right)

Six tabs: **Copilot · Summary · Transcript · Notes · History · Contact**, with
sensible auto-switching — entering wrap-up switches to Summary, an incoming call
switches to Copilot.

## 3.3 The call state machine

```
type ConsoleCallState = 'idle' | 'incoming' | 'dialing' | 'active' | 'wrapup'
```

Note what is **not** there: no `held`, no `transferred`, no `ended`. Hold is a
flag on the session, not a state. Transfer has no state at all — it fires and
the panel closes. "Ended" becomes either `wrapup` or a drop straight to `idle`.

**Wrap-up is invented by the console, not by SIP.** The code says so:

> "once a *connected* call ends we hold the agent on the wrap-up screen until
> they save (or skip), which is when the underlying session is finally cleared."

An unanswered call never enters wrap-up.

**After a hangup the call list refreshes three times** — at 1.2 s, 4 s and 10 s.
The reason is honest and correct:

> "The CDR is written server-side *after* the switch tears the call down, so
> invalidating the instant the session ends usually refetches a moment too early
> and shows the same stale list."

## 3.4 The Copilot — what is real and what is not

This deserves its own section, because the console displays a great deal of
convincing content that no service produced.

**The backend does not exist, and the code says so.**
[copilot-client.ts:48](src/pages/phone/console/copilot-client.ts:48):

```ts
export const COPILOT_BACKEND_ENABLED = false;
```

The documented-but-absent endpoints are `POST /api/ai/copilot/context`,
`/recap` and `/feedback`. They are lazily imported specifically so no dead route
ships.

**What ships instead is a derived layer**, and it is scrupulously labelled.
Every fact carries a provenance tag — `live`, `derived`, or `stub` — rendered
visibly on screen:

| Surface | Source | What it really is |
|---|---|---|
| Transcript turns | live | Real, from the switch |
| Talk ratio | derived | Genuinely measured from word counts |
| Sentiment | **derived** | A 21-word negative / 14-word positive lexicon running in the browser. The comment: *"the platform has no live sentiment model on the call path"* |
| Checklist | derived | Five regexes over the agent's own turns |
| Account brief | **stub** | "No pre-call enrichment service connected" |
| Why they are calling | **stub** | "No prediction service connected" |
| MOS / Jitter | **stub** | Literally `n/a` — *"not wired yet, so they read n/a rather than showing a made-up score"* |
| "Say this next" | derived | Three hardcoded coaching lines |

**`DEMO_ENABLED = true` is on in the shipped code.**
[demo-data.ts:20](src/pages/phone/console/demo-data.ts:20). Post-call recaps,
account numbers, balances, open tickets, CSAT scores and two fake notes are all
generated from a hash of the phone number. Fake colleague names — Sofia Petrova,
Umar Ansari, Helen Chase, Daniel Moore, Meera Kapoor — appear as if they were
real agents.

Every consumer pairs it with a `<DemoChip/>` reading *"Placeholder content — no
backend service for this yet"*. The discipline is good. But the enforcement is
convention only, and the chip is small next to a confident-looking recap.

**Ask Copilot cannot work at all.** `getAISettingToken` is a hardcoded stub in
[services/api/index.tsx:3038](src/services/api/index.tsx:3038):

```ts
export const getAISettingToken = (data?: any) => {
  void data;
  return Promise.resolve({ data: { data: { result: { tokenId: '' } } } });
};
```

The Ask dock requires a non-empty token and refuses with *"Copilot is not ready
for this call yet — try again in a moment."* That message describes a temporary
condition. The condition is permanent.

## 3.5 Supervisor monitoring — the most serious finding in the product

Five screens offer Listen, Whisper, Barge, Intercept and Hangup.

**There is no monitoring API.** Every one of those buttons places a normal SIP
call to a dialled string:

```
*86 = Whisper   *87 = Listen   *88 = Barge   *89 = Intercept
```

The dialled target is the code plus the call id — `*87<uuid>` — sent through the
softphone as an ordinary INVITE. The frontend never learns whether the switch
understood it.

Per the verified backend audit: **the switch has no star-code branch at all.**
These buttons dial the carrier. They place billable outbound calls to a
nonsense destination.

Three further frontend problems compound it:

1. **Intercept and Hangup are ungated on two screens.** On the queue and
   department monitors, those buttons render outside any permission check — and
   the commented-out original shows the gate was there and was removed.
2. **All three tooltips on those screens say "Whisper"**, including the Hangup
   button.
3. **Two of the four screens have no duplicate-action lock**, so `*87`, `*88`
   and `*89` can all be fired at the same call in a row.

The "did it work" signal is a hardcoded 10-second optimistic timer.

## 3.6 The honesty layer, and why it is the best thing here

Three hooks refuse, in writing, to be described as security. This is unusual and
worth preserving.

[use-transfer-permissions.ts:15](src/hooks/use-transfer-permissions.ts:15):

> **HONESTY: THIS IS NOT FRAUD PROTECTION.** … the REFER goes out over SIP from
> `handleTransfer` and the switch accepts it whatever this file thinks. **Do not
> describe this hook as enforcement anywhere a customer will read it.**

[use-recording-access.ts:19](src/hooks/use-recording-access.ts:19):

> **BE HONEST ABOUT WHAT THIS IS.** This runs in the browser and it hides a
> button. It does not stop anybody fetching the file. … **do not cite this hook
> to a customer as proof their recordings are private.**

That is exactly the right posture, and it should be the model for the rest of
the permission system — which, per the backend audit, has the same property
everywhere and says so nowhere else.


---

# Part 4 — Numbers

**Route base:** `/admin-settings/numbers`. Every child is gated on
`virtual_numbers.action.view`.

## 4.1 One component, five views

[number-list/index.tsx](src/pages/admin-settings/numbers/number-list/index.tsx)
(828 lines) serves five tabs, driven entirely by the URL:

| Tab | What it holds | Endpoint |
|---|---|---|
| **All numbers** | Everything, with a Features column | `POST /api/numbers/list` |
| **By line** | Grouped by the department / queue / menu they ring | same, all pages walked |
| **In use** | Assigned or routed | same, `type: 'in_use'` |
| **Unused** | Owned, unassigned, no forwarding | same, `type: 'inventory'` |
| **Released** | Gone from the account, with who held them last | `GET /api/did/released-number-listing` |

The descriptions are written for humans, which is rare and good — *"Numbers that
have left the account, and who held them last — so a number that went with
someone who left can still be traced."*

Released numbers deliberately carry **no row actions**: *"an archive, not live
inventory: they come from a different table, have no owner to act on."*

## 4.2 The most expensive bug in this area, already fixed

The Release Number button used to call an endpoint that never contacted the
carrier. The comment records it plainly:

> "So the number vanished from these screens and stopped taking calls, **while
> still being billed** — and the dialog told the admin the action could not be
> undone. Every number released that way is still live at the carrier and should
> be checked against the invoice."

It now calls `DELETE /api/did/delete-did/{number}`, and a failure says so
explicitly: *"The number could not be released with the carrier. It has NOT been
given back."* The reasoning is exactly right — *"A failed carrier call must not
read as success."*

**This is an outstanding operational action, not just a code note.** Numbers
released before the fix are still billing.

## 4.3 The number label — a feature with no endpoint

Naming a number ought to be trivial. It is not, and the code explains why:

> "There is no PATCH or PUT on a number anywhere in the API." The handler that
> would do it "is written, correct and **never bound to a route**."

And worse:

> the Set Forwarding drawer shows a field called "Name" and sends it as
> `forward_call_actions.did_info.did_name`. The endpoint that receives it writes
> the JSON blob and **ignores `did_name` entirely**. … **The field has never
> worked.**

So the label is stored inside the routing blob instead. Which produces three
consequences the UI now states honestly on screen:

- Removing forwarding or releasing the number **clears the label**.
- The label appears on admin screens only — never on the softphone or in call
  history.
- **A number with no routing cannot be labelled at all**, because writing a blob
  onto it would make three other screens read it as "in use", which would take
  away its Set Forwarding action and — the expensive one — **make it
  unreleasable**, since Release is blocked on exactly that field.

## 4.4 By line — and the honest banner

Grouping is computed in the browser from each number's business-hours
destination. A number whose *closed*-hours branch points at a queue is
deliberately not counted: *"it belongs to whatever answers it during the day."*

The screen carries this banner, and it is the model for how the whole product
should communicate:

> **Some of these routes are stored but not yet carried out.** A number pointing
> at a department or an AI receptionist is saved correctly and shown here, but
> the call is dropped rather than answered. Those lines are marked below.

That matches the verified backend exactly: departments have no routing code, and
dialling a department's extension returns "Unknown extension".

Note "Primary" on the first number in a group is **not a stored flag** — the
platform has none. It is position zero.

## 4.5 Buying a number

A two- or four-step wizard depending on whether the chosen prefix requires
regulatory registration:

```
Select number → Checkout
Select number → Create Identity → Create Address → Checkout
```

Identity capture is thorough — personal vs business, representative details, tax
IDs, birth place and date, proof documents, supporting documents from
downloadable templates, and a per-country restriction message.

### Six problems in the buy flow

1. **Tax is not added to the total.** The tax line is commented out in
   [step-two.tsx](src/pages/admin-settings/numbers/all-numbers/add-number-new/step-two.tsx).
   The customer is charged the pre-tax figure. This is the frontend half of "0 of
   143 invoices ever carried tax".
2. **The quantity purchase path is broken.** `quantity` is initialised as the
   number `1`, there is no quantity control anywhere in the drawer, so
   `quantity.value` is `undefined` and the bill renders `NaN`.
3. **Only the first ten available numbers are shown**, and despite a checkbox UI
   the handler *replaces* the array — only one number can ever be selected,
   though the schema permits two.
4. **`region_available` is hardcoded** to `['CA','US','GB']`, and toll-free
   detection falls back to a literal group-type UUID.
5. **Proof-upload failures after identity creation are swallowed** into a
   `console.log`; the error toasts are commented out.
6. **The post-purchase identity assignment is fire-and-forget** — no success or
   error handler at all.

Plus a copy contradiction: the upload help text says "Max upload file size:
20MB" while the handler and schema both enforce 5 MB.

## 4.6 Identities, addresses and verifications

Identities and Addresses work — list, edit, delete, upload proofs.

**The Verifications tab is unfinished and the code says so:**

- The delete mutation has **no `mutationFn`** — it is commented out.
- The confirm handler is `{ return; mutateDeleteAddress(); }` — dead code after
  an unconditional return.
- "View Verification" only sets state; the drawer that would show it is
  commented out.
- The "DID Number" column renders a country/state string copied from the
  Addresses table. It never shows a number.

Also: there is **no way to create an address from this page** — the "Add New
Address" button is commented out. Addresses can only be born inside the buy flow.

## 4.7 Call coverage — the best screen in the product

**Route:** `/admin-settings/numbers/coverage`

This screen answers a question no other screen asks: *would a caller actually
get through?* Its stated rule is the right one:

> **every branch terminates in something a human hears.** A call may fail to
> reach a person, but it must never fail to reach a message.

Three tabs — Numbers, Extensions, Voicemail greetings — each joining several
fully-paged endpoints and grading every row `covered` / `partial` / `gap`.

What makes it good is what it **refuses** to do:

- A number with weekly hours and an empty closed-hours branch is reported and
  marked **not fixable**, because *"Business hours are already set deliberately;
  overwriting them with a 24-hour default would be a policy change, not a fix."*
- A number routing to a queue or a menu is marked **"Needs a decision"** rather
  than being silently pointed at an extension.
- Extensions are never fixed in bulk, because *"the only endpoint that writes
  call rules replaces the whole user record — so a partial write would quietly
  clear fields this screen never asked about."*

The voicemail-greeting generator is a genuinely clever piece of work: it
synthesises a per-person greeting through text-to-speech, uploads it, registers
it and attaches it — and warns the admin to *"Run one person first and confirm
their name, role and settings are intact before generating for everyone,"*
because the attach step must rewrite the whole user record.

One design compromise worth knowing: greetings are matched to people **by name
string**, because *"the greeting library has no link back to the person it was
made for."*

---

# Part 5 — Company settings

## 5.1 The store: one blob, ten writers

Every company setting is a top-level key of **one record**, reached through
[src/lib/company-defaults.ts](src/lib/company-defaults.ts). That file hides two
different stores behind one shape:

| Store | Read | Write |
|---|---|---|
| **New** (per-section rows) | `POST /api/tenant/user/company-settings/list` | `.../save`, one section at a time, each carrying its version |
| **Old** (fallback) | a reserved `user_template` row named exactly `"Company Default"` | `POST /api/tenant/user/template/upsert` |

The first call of each session probes which one the server has. A 404 or 501
means "old store". **Anything else is thrown, never downgraded** — and the
comment explains why that matters:

> That row may be months stale on a server that has migrated away from it, and
> showing it as current would be worse than showing an error.

### Why a reserved template row exists at all

> This platform shipped the bottom two — `user_template` holds named presets, and
> each user carries their own settings — but nothing held "the rule for
> everyone". Admin ▸ Phone System ▸ Preferences was built for that job and, with
> nowhere to save to, **was wired to the signed-in admin's own record instead,
> which meant an admin setting a company rule was quietly editing their own
> phone.**

That is a real bug, correctly diagnosed and worked around without a migration.

### The two conventions everything depends on

1. **Every save passes `only: [...]`.** Without it, *"an admin with Security open
   in one tab and Holidays in another would have each save silently undo the
   other."*
2. **Every save invalidates the company-defaults query key** and
   `['userTemplateList']`. The same comment is repeated on all nine screens:
   *"the next page saves a merge built on a stale blob and silently drops what
   was just written."*

Both are followed everywhere. **Nothing enforces either.** A tenth screen written
without them would corrupt the record, and no test would catch it.

Version conflicts (409) produce a named error and the message *"Someone else
saved these settings a moment ago. Reload and try again."* — but **only on the
new store**. The fallback is last-write-wins per key.

## 5.2 The honesty vocabulary

This is the most valuable convention in the codebase, and it should be preserved
and extended. Every settings card carries a status badge from
[src/components/mcm/setting-card.tsx](src/components/mcm/setting-card.tsx):

| Badge | Colour | Means |
|---|---|---|
| **Active** | green | It works. What the card says happens, happens. |
| **In this app only** | blue | It hides or greys what it says. Nothing further down checks it again. |
| **Coming soon** | amber | The software cannot do this yet. Your choice is saved and waiting. |
| **Off** | grey | You have not switched it on. |

Several file headers record the **grep or the switch-read** that justified the
badge, with a date — and several explicitly retract their own earlier claims.
That is engineering discipline of a high order.

## 5.3 The company sections, one by one

| Section | Route | Status |
|---|---|---|
| **Phone rules** | `/company/phone-rules` | Hours and recording **LIVE**; transcription, monitoring, display number **coming soon** |
| **Greetings** | `/company/greetings` | **STORED ONLY** — *"no caller hears them yet"* |
| **Ringing & voicemail** | `/company/voicemail` | Routed, **hidden from the tab strip** |
| **Emergency address** | `/company/emergency-address` | **STORED ONLY**, with a hard-coded `routed: false` |
| **Holidays** | `/company/holidays` | **LIVE** since 1 Sep |
| **Calling permissions** | `/company/calling` | Routed, **hidden**, but writes a key the switch enforces |
| **Messaging** | `/company/messaging` | Mixed |
| **Policies** | `/company/policies` | Mostly coming-soon |
| **Security** | `/company/security` | IP allowlist **LIVE**; everything else coming-soon |

### Two tabs are hidden but still routed

**Ringing & voicemail** and **Calling** were removed from the tab strip at the
customer's request. Both still open if you type the address. The code notes the
consequence, and it is significant:

> the switch reads `company_calling_permissions.international_calling` on the
> outbound path, and `company-calling-permissions.tsx` is the **only** screen
> writing that key. With the tab gone, whatever is allowed stays enforced and
> **nobody can change it from the product.**

Same for ring time: the switch reads the stored value, so removing the tab only
removed the ability to change it.

### Emergency address — correctly refused, not faked

Full address capture with PO-box rejection, per-country postcode validation and a
callback number. `routed` is **hardcoded `false`**: *"Nothing in the call path
reads this yet."*

And there is an explicit acknowledgement checkbox the admin must tick:

> *"I understand this address is only written down. It does not route emergency
> calls and it is not sent to emergency responders."*

Plus a permanent alert naming Kari's Law and the RAY BAUM'S Act. Given the legal
exposure, this is exactly the right handling of a feature that does not work.

### Holidays — live, after a subtle bug

The dialplan now reads the company holiday list on every incoming call. Before
1 September it read the date off `date`/`day`/`value`/`start` — **none of which a
stored holiday carries** — so every holiday silently missed.

One gap is recorded only in the code, because both on-screen warnings were
removed on request: *a number pointed at a menu or a queue with no closed-hours
destination has nothing to divert to, and rings through on a holiday like any
other day.*

### Security — the IP allowlist is the one thing that is really enforced

The file header records the evidence, run twice: greps for `mfa|two_factor|2fa`,
`cidr|allowlist`, `saml|idp` across the source returned **zero hits**, and
`company_security` on the API returned zero hits on both services. A red panel at
the top of the screen repeats this to the user.

The **IP allowlist is the exception** and carries no "coming soon" badge:
*"Enforced at sign-in and on every request since 2 September 2026. What you save
here is what the server checks."*

The implementation is careful:

- Allow and block are **two fully independent lists**, not one list with a mode
  switch.
- The matching algorithm in [src/lib/ip-allowlist.ts](src/lib/ip-allowlist.ts) is
  **byte-identical to the server's copy** on three functions, and
  `scripts/verify-ip-allowlist.mjs` checks they stay that way.
- It handles the one cross-family case that actually occurs: a v4 client reported
  as `::ffff:a.b.c.d` against a plain v4 entry — *"exactly what Node/Express hand
  back on a dual-stack socket."*
- `evaluateIpAllowlist` takes `now` as a **parameter, not `new Date()`**, so it is
  testable.
- An enabled but empty allow list resolves to `misconfigured_empty` and is
  treated as **pass** — *"the decision function does not trust the screen to have
  been the only writer."*
- Lockout acknowledgements are deliberately **not stored**: *"Re-ticking on every
  save is the point."*
- Break-glass access expires after 2 hours and is checked against the clock, not
  just the flag.

The one weakness: the audit log lives **inside the settings blob** and is capped
at 30 entries, because *"this blob rides along on every save of every OTHER
security setting on this page."* The durable record is a server table.

## 5.4 Three company screens are dead code

Fully written, never imported, unreachable:

- `company-away-dates.tsx` (811 lines)
- `company-bulk-settings.tsx` (632 lines)
- `company-profile-fields.tsx` (537 lines) — whose own header says *"nothing in
  this product reads `settings.company_profile_fields` yet."*

That is ~2,000 lines of finished UI with no route.

## 5.5 Section history exists, with no screen

`sectionHistory()` is a complete typed client for
`POST /api/tenant/user/company-settings/history`, returning who changed what and
when. **No Company screen calls it.** The audit trail exists and is invisible.

## 5.6 The recurring hazard: replace-not-patch

Four endpoints replace the whole record rather than patching a field:

`/api/site/upsert` · `/api/user/update` · `/api/update-user-setting` ·
`/api/tenant/ivr/upsert`

Every caller that handles this correctly reads the server's record and writes it
back with one slot changed — and says so in a comment. The ones that got it wrong
are documented as past incidents:

- Preferences deleting `international_calling` — *"the only per-person key the
  switch actually reads."*
- A presence update erasing voicemail greetings.
- Saving Phone rules deleting emergency address, holidays, policies, messaging,
  calling permissions and security — reachable simply by *"saving Holidays before
  ever opening Phone rules."*

This is the single most likely source of the next data-loss bug.

---

# Part 6 — The media library (greetings, prompts, voicemail)

**Canonical route:** `/admin-settings/phone/media`. The library moved there on
3 September because *"it is the company's audio, not one person's"*, and every
old address still redirects — including a two-hop chain from `/settings/media/*`.

One component serves three libraries, choosing which from the URL. The path
disambiguation is genuinely subtle and correctly solved: the page is mounted at
`/greetings` **and** one of its type slugs is also `greetings`, so the last
segment alone cannot tell you which you are on.

## 6.1 Creating a recording — three ways

**Choose File** — drag-and-drop, accepting twelve audio extensions.
**Record** — `mic-recorder-to-mp3` at 128 kbps, with a live timer.
**Text to Speech** — five languages, server-supplied voices, a 500-character box.

**There is no file-size limit and no duration limit anywhere in this flow.**
`MAX_FILE_SIZE` and `validateFileSize` exist in `utils.ts` and are never imported
by any greetings file. Duration is measured, never rejected.

### The upload pipeline, in order

1. `POST /api/media/upload/url` → a signed URL
2. Decode the audio in the browser to measure duration
3. Raw `PUT` of the file at the signed URL
4. `POST /api/tenant/greeting/create` to register the row

Step 3 sends the raw `File` with **no `Content-Type`, no auth header**, and
accepts **only HTTP 200** — a 201 or 204 would silently drop the row.

### Text to speech has three fixed bugs worth recording

The comments read like a post-mortem, and all three are the same class of error:

- The language list is hardcoded to five. *"A locale missing here is a locale
  whose voices nobody can choose."* British English was missing.
- The voice filter *"used to read `voice.locale` alone"*, but the provider's
  field is capitalised `Locale`. Result: *"choosing English (United Kingdom)
  returned the American list, and the voice picked from it did not sound British
  because it was not."*
- `en-GB` had no character-sanitiser entry, so *"whatever is typed goes to the
  provider unchecked, which is the one thing this function exists to prevent."*

## 6.2 The folder problem

Every recording — greeting, prompt or voicemail — is filed in **one folder called
`greeting`**, regardless of its type. Upload, playback and delete all hardcode it.

This was not always true of delete, and the consequence is on the record:

> Passing the row's type here asked the server to delete a voicemail or a prompt
> from a folder it was never in, so **the audio of every one of those ever deleted
> is still sitting on the server.**

That is a live data-retention issue, not a code style note.

## 6.3 Slots — how a recording gets used

A greeting is referenced by **filename**, never by uuid. `is_default` travels
with it, because it selects the URL prefix — a stock recording lives under
`/api/media/default/recording/`, a company upload under
`/api/media/{company}/greeting/`. Guess wrong and the player says *"Unable to load
this audio."*

Two generations of `type` live side by side, and both are real:

- original kinds — `greeting`, `voicemail`, `prompt`
- slot types — `welcome_greeting`, `on_hold_music`, `ring_tone`

[src/lib/greeting-slots.ts](src/lib/greeting-slots.ts) reconciles them, and
records what happened when it did not:

> Every picker used to ask for type `greeting` for all of its slots. That
> silently stopped showing the stock recordings the moment they were seeded as
> `welcome_greeting` and `on_hold_music`: **the Welcome dropdown on the
> per-extension and queue screens simply went empty, with the toggle on and
> nothing to choose.**

`type` is a free-text `STRING(50)` on the greeting table. Nothing constrains it.

**A live inconsistency:** the Company ▸ Greetings screen was fixed to pass each
row's true slot name. The shared `common-greetings` component — used by My
Account, Departments and Queues — **still collapses every non-voicemail slot to
`'greeting'`**. That is the exact bug the Company file's comment says was fixed,
still present one component over.

## 6.4 Recordings a caller will never hear

Per the Company ▸ Greetings card, with no status badge and a note that says it
outright:

> Your choices are saved, but **no caller hears them yet** — call routing does
> not play recordings at all. Nothing is lost: whatever you set here starts
> playing when it does.

For a person's own four slots, three are stored-only. Only **voicemail** is read
by the switch, since 3 September, on a direct call — and the screen says so:
*"Callers hear your voicemail greeting today. The other three are saved for when
the switch plays them."*

There is **no fallback to an account default anywhere in the call path.**

## 6.5 Two housekeeping notes

- Hiding the default welcome message at the customer's request has a cost the
  code records: *"a brand-new account now opens the Welcome message dropdown with
  nothing in it again until somebody records something."*
- Four stock rows filed as `voicemail` are actually **recording announcements** —
  *"Three of them announce that a call is being RECORDED, and the fourth is a
  four-second stub; all four were offered as the thing a caller hears before
  leaving a message, which is simply the wrong recording in that slot."*

## 6.6 The recording-announcement checker

[src/lib/recording-announcement.ts](src/lib/recording-announcement.ts) enforces a
two-part rule: an announcement must say **both** that the call is recorded **and**
that a third party may be doing it. The classic failure it exists to catch is
*"This call may be recorded for quality purposes."*

Its stated bias is correct:

> this check would rather fail a good announcement than pass a bad one. A false
> fail costs an admin thirty seconds of rewording. A false pass ships a
> non-compliant greeting to real callers while the admin believes it was checked.

It is also explicit that it is *"a wording heuristic, not legal advice."*

**One defect, user-visible:** the phrase `established systems` appears in two
validation messages. It is the placeholder left where a reference product's name
was removed, and it reads as broken English on screen.

---

# Part 7 — Templates

Two template kinds, both under `/admin-settings/templates`.

## 7.1 User Settings templates — and the reserved row

**Route:** `/admin-settings/templates/user-settings` (**admin only**)

A list of named settings bundles. One row is special: **"Company Default"**, the
reserved row that holds the company record. It renders with a *"Company record"*
badge, opens the company settings page instead of the template drawer, and offers
**no Edit and no Delete**. The reasons are stated:

> Editing it here would let an admin overwrite the company's phone rules,
> emergency address, holidays and policies while believing they were editing a
> template.

> Deleting this row would silently wipe every company-wide setting, with no
> warning that it was anything other than a spare template.

## 7.2 The apply/lock model

The single best piece of settings design in the product. Each rule carries two
independent flags instead of one:

| apply | locked | Meaning |
|---|---|---|
| ✓ | ✓ | Everyone gets it and it stays that way |
| ✓ | ✗ | A starting point people may change |
| ✗ | ✓ | Hands off; whatever they have is frozen |
| ✗ | ✗ | The company has no opinion at all |

The history is instructive:

> There used to be one switch here, "Let people change this themselves", writing
> the single `override` flag — which was also, elsewhere, the instruction to copy
> the company value onto people. One switch could not say **"everyone gets this
> and nobody may change it"**, the thing an admin most often means.

A crucial detail: an **absent** flag now means "no opinion", not "locked". The
old reading meant *"the record coming into being for any reason locked every
governed setting on every phone."*

The read table is mirrored server-side and must not drift.

## 7.3 A template is a seed, not a link

This is the most important behavioural fact about templates, and it is easy to
assume otherwise.

Applying a template **copies its values into the form**, rule by rule, gated on
the `apply` flag. The person's record then stores those values. **No template id
is retained.** Editing a template afterwards changes nothing for anyone already
created from it.

The same is true of Call Handling templates applied to a number.

The call-standard header states the consequence: *"user creation applies no
template, and the template screens can author a standard but never apply one."*

## 7.4 What is unreachable in the template editors

| Thing | Why |
|---|---|
| **Voicemail Settings dialog** | Mounted, but nothing ever opens it — no `openModal('voicemailModal')` exists in the file |
| **Automatic Call Recording modal's Submit** | Submits a form by a DOM id that only exists on the *company* page — a no-op in this drawer |
| **Display Number dialog's Cancel** | Mounted without a `data` prop, so Cancel resets to hardcoded defaults rather than the saved values |
| **Summary tab** (call handling) | Commented out of the tab order and the schema index; the file still exists |
| **Closed-hours sub-tab** | Ordered in the constants, never rendered |
| **Missed-call fallback editor** | Hydrated, sent, and shown on the unreachable Summary tab — but no reachable control sets it |
| **AI forwarding sub-dialog** | Commented out in five places |
| **`settings.role`** | In the form state and the schema, never rendered |
| **Media voicemail slot** | Stored and sent, no row, validation commented out |

Also: `RING_MY_DEVICE_OPTIONS` has its **labels swapped against its values** —
"Ring in order" carries the value `simultaneously`, and "Ring all at once"
carries `sequential`.

---

# Part 8 — Calling rates

Two screens under one accordion, both gated on `calling_rates.IS_SHOW`.

## 8.1 Rate Details — one country at a time

**Route:** `/admin-settings/calling-rates/outbound-rates`

Search by country or by phone number, `POST /api/user/rates`, results rendered as
a grid of flag cards showing `Rates: $<rate>`.

Problems:

- **Inbound rows are hardcoded to type "Toll-Free"** with a landline icon. The
  real per-row logic sits commented out directly above.
- **The empty-input guard never fires** — it tests `phn === ''` but `phn` starts
  as `undefined`, so pressing Submit with nothing typed sends `value: undefined`.
- **`rateType` (Inbound / Outbound / SMS) is computed and never rendered**, so an
  inbound and an outbound row for the same prefix are indistinguishable except by
  icon.
- **No currency or precision formatting** — whatever the API returns is printed.
- Duplicate React keys across the whole grid.
- A `console.log` on every render.

## 8.2 Destinations — the price list, done properly

**Route:** `/admin-settings/calling-rates/destinations`

This screen exists because the rates endpoint takes **one country per request**,
so a full price list is 250 round trips. Its header states the design problem
precisely:

> the endpoint that has them takes one country per request, so a full price list
> is 250 round trips. They are fetched in small batches, and every row says which
> of the four things it is — priced, not sold here, still loading, or not asked
> for yet — **because a blank price reads as free.**

And the principle behind the whole screen:

> 'we have not fetched this yet' and 'there is no rate for this destination' look
> identical on screen unless you make them different. One is a spinner, the other
> is a business fact, and **a finance team reading the second as the first will
> wait forever for a number that is never coming.**

Five explicit row states: `Not loaded` / `Loading…` / *(priced)* / `Not sold` /
`Failed`. Batches of 8. A working Stop button. CSV export with **formula-injection
defence** — necessary because *"Dialling codes start with + on every single row,
so without this the whole column arrives broken."*

Two things it does not tell the user:

1. Each price cell is silently the **cheapest** of several rates for that country.
2. `failed` rows are never retried by "Load all" — only `unknown` ones are.

And one real formatting bug: the trailing-zero strip is unanchored, so a
whole-dollar rate of `10.0000` renders as **`$1`**.

---

# Part 9 — Live monitoring

**Route base:** `/monitoring`. Five screens: All Calls, All Extensions, Groups,
Call Queue, Campaign.

## 9.1 How it updates

**There is no polling anywhere in `/monitoring`.** Every live figure comes from
socket events. The roster behind All Extensions is fetched **once** per page and
never re-polled; live state is painted on top.

The inbound events that feed it are all `callcenter.*`:

`call-start` · `call-ringing` · `call-answered` · `call-waiting` · `call-hold` ·
`call-unhold` · `call-bridge` · `queue-call-bridge` · `member-offered` ·
`call-sentiment-partial` · `call-end` · `conference-update` · `conference-end`

Plus three snapshot feeds: `live-calls-response`, `dash-live-calls-response`,
`dash-live-queue-calls-response`.

**Two events are received and thrown away.** `callcenter.agent-status-change` and
`callcenter.member-queue-start` have handlers that do nothing but `console.log`.
Agent status is exactly the thing the queue product needs, and it arrives and is
discarded.

`live-calls` is declared in the event constants and is **never emitted or
listened to anywhere.**

## 9.2 Structural problems

- **`/monitoring` has no index route.** Bare `/monitoring` renders the sidebar and
  an empty pane. The header works around it by choosing a landing page itself.
- **Hangup is fire-and-forget.** `emit('call-hangup', ...)` with no callback, no
  error path and no optimistic update — the same four lines copied into five
  files.
- **A row-colouring rule that can never fire.** All Calls reads
  `row.original['State']`; no socket payload carries `State`. Every other screen
  reads `status`. The same stale line sits commented out one file over.
- **Waiting Callers' "State" column is a constant** — `cell: () => <>Waiting</>`,
  ignoring the row entirely.
- Four near-identical copies of `monitorCall` / `terminateCallSession` /
  `isButtonDisabled`, of which only two carry the duplicate-action lock.
- Duplicate TanStack column ids on three screens (`socket_status` used for both
  Direction and Actions; `email` for both Contact and Status).
- Tab characters inside header labels — `header: '\tStatus'`.

## 9.3 Where the live figures disagree with themselves

[use-live-contact-centre.ts](src/hooks/use-live-contact-centre.ts) is the one hook
in this area that polls (every 2 seconds). It contains two admissions that a
reader of the dashboards needs:

> `callLogQueueList` turned out unreliable for today's handled/ASA counts — the
> live socket feed reports real `total_calls`/`avg_wait_time_sec` per queue, so
> use that instead.

> the per-queue REST report reads near-zero for today, so neither matched the
> call volume actually visible in Call History.

`queueStatsByUuid` is still built and still exported despite being declared
unreliable.

Agent rows are joined to agent stats **by lowercased first+last name** — a join
key that will collide the first time two people share a name.

---

# Part 10 — Video and meetings

## 10.1 The in-app call (Jitsi)

`src/context/jitsi-context.tsx` is 3,666 lines and is the most heavily defended
code in the product. Its **five independent safety nets** for stopping camera and
microphone tracks are the right response to a real class of bug — a browser
camera light staying on after a call ends.

Room naming is simple: `${VITE_APP_SLUG}_${chatId}`. **The chat id is the room
code.**

Three ways a meeting ends: leave, leave-for-self (which calls `window.close()`,
silently ignored by browsers for tabs the script did not open), and end-for-all
(which kicks every participant in a loop first). Kick is a proper two-phase
handshake with an 800 ms force-fire.

### The green room does nothing

The join screen shows three device dropdowns — microphone, camera, speaker. Each
writes **only to a local form field**. None of them calls the context's
`setMicDeviceId` / `setCameraDeviceId` / `setSpeakerDeviceId`.

**Picking a different microphone, camera or speaker on the join screen has no
effect on the call.**

### Other dead ends in the AV path

- `closeAvCallModal()` dispatches a `CLOSE_AV_CALL_MODAL` event **nobody listens
  for**.
- `updateLocalVideoTrack` is exported on the context and called from nowhere —
  camera switching mid-call is unreachable.
- `isParticipantHost` is computed, passed down, and never destructured. Host
  badges on remote tiles do not exist.
- Remote tiles are mapped **without a React `key`**, so they can be reconciled
  onto the wrong participant's `<video>` element when someone leaves mid-call.
- `config.websocketKeepAliveUrl` is mutated with `+=` on a module-level
  singleton, so a second connection in the same page session produces
  `…?room=X?room=Y`.
- Screen sharing is fully implemented, including mixing desktop audio into the
  microphone track — and is **not reachable from the AV call UI at all**. Only
  the meetings product uses it.

## 10.2 `/video-console` — a demo

The newer unified video console is **a mock**. Its own header says so:

> Where that hook binds to a real jssip session, this one currently drives demo
> meetings; the seams marked TODO are where the Jitsi conference gets wired in.

Every media control is cosmetic — mic, camera, share and record only set React
state and fire a toast. Device names are **hardcoded macOS strings**
(`FaceTime HD Camera`, `MacBook Pro Microphone`). Moderation mutates a local
array. The active speaker is fake, rotating every 5.2 seconds.

What *is* real is the meeting list: four parallel queries against
`POST /api/v1/meeting/listing`. If all four come back empty it falls back to demo
meetings and shows a "Demo data" chip.

The route is deliberately parked: *"parked on its own path while it is
reviewed."* `/video` still points at the old hub.

---

# Part 11 — The architecture underneath every screen

## 11.1 The provider tree

`src/App.tsx`, in exact nesting order:

```
Suspense (FullPageLoader)
└─ QueryClientProvider
   └─ OrganizationProvider          ← resolves the tenant before anything else
      ├─ UserProvider
      │  └─ UsersDirectoryProvider
      │     └─ CampaignProvider
      │        └─ DialpadProvider   ← the softphone
      │           └─ GoogleOAuthProvider
      │              └─ RouterProvider
      ├─ ToastContainer
      └─ NewBuildNotice
```

Two nesting decisions are load-bearing:

- **Organization is outermost** because it resolves which tenant this is, sets the
  brand colours, the page title, the favicon **and the Stripe key** — all from the
  org row, not from environment variables. Nothing can render without it, so it
  blocks on a loader and falls back to a "server unavailable" screen.
- **Toasts sit inside Organization but outside User**, so an error can still be
  shown when nobody is signed in.

`SocketEventsProvider` and `JitsiContextProvider` are mounted **inside the
router**, not in App — so the guest route `/video-meet` can have sockets and a
conference without a session.

**QueryClient defaults:** `retry: false` on both queries and mutations,
`refetchOnWindowFocus: false`, and **no global `staleTime`**. Every query is
stale immediately unless it sets its own.

## 11.2 The complete navigation tree

Three coordinated pieces produce the IA, all reading the same data so they cannot
disagree: `navList()` filters items by permission, `NAV_AREAS` groups item names
into five top-bar areas, and `useAreaNav()` derives the current area from the URL
and returns its 80px left rail.

**One rule shapes everything:** an `ADMIN` role **bypasses every nav filter**.
Everyone else needs `visible !== false && enabled !== false`.

### Area 1 — Home
| Item | Route |
|---|---|
| Home | `/dashboard` |

Single item, so **Home shows no rail** and the layout drops the gutter on the
same frame.

### Area 2 — Directory
Rail views, none feature-gated, all navigating by `?view=`:

| View | URL |
|---|---|
| People | `/directory?view=people` |
| Groups | `?view=groups` |
| Roles | `?view=roles` |
| Locations | `?view=locations` |
| External Contacts | `?view=external` |
| Favourites | `?view=favourites` (local only, no endpoint) |
| Blocked | `?view=blocked` |

### Area 3 — Activity
| Item | Route | Plan gate | Permission |
|---|---|---|---|
| Phone | `/phone` | — | — |
| Chat | `/messenger` | `chat.IS_SHOW` | `chat.action.view` |
| Agent Chat | `/agent-chat` | `ai.IS_SHOW` | `ai.action.agent.view` |
| Video | `/video` | `video.IS_SHOW` | `video.action.view` |
| Campaign | `/campaign/all-campaigns` | `campaign.IS_SHOW` | `campaign.action.view` |
| Inbox | `/inbox` | `messages.IS_SHOW` | send_fax **or** send_message **or** send_mms |

Chat and Agent Chat carry live unread badges from the socket.

**Campaign lives here, not in Admin, on purpose** — the dialer is *run*, not
configured, so Admin has no entry for it.

### Area 4 — Performance
Fourteen rail views at `/performance?view=…`, with a divider after the fifth:

Queues · Agents · Calls · Flows · Boards — Live · Callbacks · Campaigns ·
Speech · Reports · Wallboard · AI Wall (`ai.IS_SHOW`) · Queue
(`phone_system_action.access.QUEUE`) · Video (`video.IS_SHOW`)

**Reports** is a separate screen with its own sidebar: Call History, Local Call
List, Outbound, Inbound, Voicemail, Call Volume, Activity, Agent Reports,
SMS-Log. Three routes exist with **no sidebar entry**: `/reports/call-recording`
(commented out of the list but still routed and guarded), `/reports/queue` and
`/reports/analytics`.

### Area 5 — Admin
Admin has one nav item, so instead of a rail it renders its own accordion
sidebar with a search box.

| Section | Children | Gate |
|---|---|---|
| **Captain** | Playground, Assistants, Documents, FAQs, Scenarios, Actions, Inboxes, Settings | always visible; **no route carries a guard** |
| **Company** | Company & Locations, Company Rules | `account_setting.access.SITE.action.view` |
| **My Account** | Profile, Preferences, My Phone, Notifications, Greetings, Security & Privacy | always visible |
| **People** | People, Roles, Admin scope | `IS_ADMIN` or `account_setting.access.USER.action.view` |
| **Numbers** | All, Identities & addresses, In use, By line, Unused, Released, Call Coverage | `virtual_numbers.action.view` |
| **Phone System** | Call Queues, Groups, IVR Menus, Media Files | `phone_system_action.*` |
| **AI Tools** | AI Receptionists, Chat Agents, Playground, Domain *(hidden)*, Sessions, Settings | `ai.IS_SHOW` |
| **Integration** | CRM, General Settings, Zapier, Manage Webhook | `integration.*` |
| **Social Media Channels** | — | `omni_channel.*` |
| **SMS/Calling Rates** | Rate Details, Destinations | `calling_rates.*` |
| **Billing** | Summary, Usage, Plan, Licences & resources, Credit & payment, Invoices, Statement, Modules & access, Add-ons, Cost centres | `IS_ADMIN`, every route `adminOnly` |
| **10DLC Compliance** | Brands, SMS Campaigns, Reseller | `IS_ADMIN`, `adminOnly` + trial-restricted |

Integration is deliberately **flat** — nesting it lost Zapier and Manage Webhook
entirely, because the nav is only two levels deep.

### Eleven routes with no navigation entry anywhere

Reachable only by typing the address or through global search:

`/admin-settings/templates/user-settings` · `/admin-settings/templates/call-handling` ·
`/admin-settings/access-control` · `/admin-settings/capability-matrix` ·
`/admin-settings/default-permissions` · `/admin-settings/phone/shared-line` ·
`/admin-settings/company/voicemail` · `/admin-settings/company/calling` ·
`/reports/queue` · `/reports/analytics` · `/reports/call-recording`

Two of those — company voicemail and company calling — are the **only** writers
of keys the switch actually enforces.

## 11.3 The data layer

**Every list endpoint is a POST** with an `ILIST` body: `{page, limit, filters,
search}`. The response envelope is always `response.data.data.result.{rows,
total, totalPages}`, and nearly every query unwraps it with the same `select`.

### The `limit` clamp

The axios request interceptor silently caps any `limit` above **200**, in both
the body and the query string, with a one-time console warning per endpoint. The
reasoning is sound and the comment says it:

> They validate it and reject anything larger — "limit must be less than or equal
> to 200" — rather than returning a truncated page. Around ninety call sites
> across the app ask for more than that … Clamping here turns every one of those
> from a failed request into a working one.

Screens that genuinely need everything use `fetchAllPages`, which walks up to 25
pages of 200 (5,000 rows) and stops on a short page.

**Around ninety call sites still pass 1000 or `99999999`.** They work by
accident of the clamp. Any list longer than 200 rows is silently truncated in all
of them.

### Query keys

620 query-key literals, and **no key factory** except two constants. Keys are
camelCase strings matching the API function name. Invalidation is by literal key
at each mutation's `onSuccess` — 289 `invalidateQueries` calls.

Three helpers exist to stop that drifting, and each was written after a real bug:

- `number-list-cache.ts` — the five number views hit one endpoint with different
  `type` params, so they cache separately but **invalidate together**. Without it,
  *"an admin who assigns a number and then sees it still listed as spare has no
  way to tell which screen is telling the truth."*
- `invalidate-global-users-directory.ts` — one call for the directory key.
- `local-list-store.ts` — a `useSyncExternalStore` over localStorage,
  deliberately **not** React Query, for favourites and recents which are
  per-device and have no endpoint.

### Route prefetching

`route-prefetch.ts` maps ~50 URL prefixes to module importers, resolving by
**longest matching prefix**. `getRoutePrefetchHandlers(path)` returns
`{onFocus, onMouseDown, onMouseEnter, onTouchStart}`, spread onto every nav link.
Combined with `navigate(link, { flushSync: true })`, the chunk is usually already
in flight before the click resolves. This is a genuinely good piece of work.

## 11.4 Forms

**The stack is react-hook-form + yup. `zod` is not a dependency.** 262 `useForm`,
139 `yupResolver`, 151 `<Controller>`, 18 `useFieldArray`.

Errors render as an **`ErrorTooltip`** — a small red icon whose tooltip carries
the message — built into both `Input` and `CustomSelect`. There is almost no
inline error text anywhere in the product. That is a deliberate choice with a
real accessibility cost: a validation message that only appears on hover is
invisible to a touch user and to a screen reader that does not follow the
tooltip.

`src/lib/schema.ts` holds the shared validators. One is worth calling out:
`requiredExtension()` enforces exactly four digits **and** checks against a
reserved-extension list — because an extension shadowing 911 or 999 would hijack
an emergency dial.

`src/lib/schema.ts` and `src/schema/common.ts` are **near-duplicates**, and the
duplication is deliberate and documented: either could be picked up by a new
form, so the reserved-extension check lives in both.

## 11.5 Styling

Tailwind v4, no `tailwind.config.js` — the theme lives in CSS.

**The single most surprising thing in the stylesheet:** `--breakpoint-*: initial`
wipes Tailwind's default scale and replaces it.

| Name | Actual width |
|---|---|
| `xs` | 280px |
| `sm` | **768px** |
| `md` | **1024px** |
| `lg` | **1280px** |
| `xl` | **1500px** |
| `xxl` | 1600px |

**`md:` in this codebase means ≥1024px, not ≥768px.** Anyone reading a class
name against the Tailwind docs will get it wrong.

A second, hand-written design system lives in `mcm-page.css` — 4,791 lines,
596 `.mcm-*` selectors — and it uses **raw pixel breakpoints that do not line up
with the Tailwind scale**. Two responsive systems coexist in one product.

Dark mode is real, class-based, and **deliberately ignores
`prefers-color-scheme`**: *"silently flipping every existing user to dark would
be a bigger change than adding a button."*

**AI output has its own hue.** Violet, separate from the blue accent, with the
reason stated in the CSS: *"machine output must never be mistaken for system
truth. Violet reads as generated, verify me."* That is a thoughtful piece of
design given how much generated content this product shows.

**Brand theming** works by stamping `data-brand` from `VITE_APP_SLUG` onto the
root element, then overriding the colour tokens per brand. Two one-off codemods
(`replace-blue.cjs`, `replace-hex.cjs`) did the de-hardcoding pass that made it
possible. They are not wired into any npm script.

## 11.6 Types — the honest picture

`src/interfaces/` is **240 lines across five files**. The real domain shapes —
user, company, call, plan — are **never typed**. They arrive as
`data.data.result` and are read with optional chaining.

`MainSiteInfo` is literally `{[key: string]: unknown}`.

The two most-imported types in the whole application are:

```ts
ILIST        { page, limit, filters?, search? }        // every list POST body
ISELECTVALUE { label, value, icon?, uuid?, is_default? } // every dropdown option
```

TypeScript is in `strict` mode with `noUnusedLocals` and `noUnusedParameters`,
which is good — but with the domain untyped, that strictness is checking the
shape of the glue, not the shape of the data.

## 11.7 Resilience: three layers of chunk-load recovery

A lazy-loaded app breaks in a specific way — a user with an old tab requests a
chunk that no longer exists after a deploy. This codebase handles it three times,
at three different levels, and each layer catches what the others miss:

1. **Global** (`main.tsx`) — five error-string patterns, three listeners, one
   reload per 10 seconds. It deliberately does **not** `preventDefault()` the
   Vite event, because suppressing it makes Vite resolve the import as
   `undefined` and React then crashes reading `.default`.
2. **Route-level** (the billing Plan route) — catches its own import and returns
   a **never-resolving promise** so React keeps the component pending while the
   browser reloads.
3. **`NewBuildNotice`** — the gap the other two miss. A tab whose chunks are all
   still cached never trips them. Every five minutes and on window focus it
   fetches the index HTML with `cache: 'no-store'`, compares the entry script
   hash against the one this tab loaded, and shows a reload banner on a mismatch.

Three different `sessionStorage` keys are involved. If a reload loop ever
appears, all three need checking.

## 11.8 The idle timeout — a small masterpiece

`use-idle-timeout.ts` is 453 lines and every one of its design decisions is
load-bearing:

- **One sign-out path.** It fires exactly the axios 401 sequence and nothing
  else, because a second logout path would leave sockets, SIP and the query cache
  in inconsistent states.
- **Never during a call**, checked through a ref so listeners are set up per
  timeout value rather than per call-state change — and it re-evaluates on the
  *falling* edge, so the clock restarts when the last call ends, not from the
  last keystroke.
- **Deadlines, not ticks** — a stored timestamp and one self-rescheduling
  timeout, so a throttled background tab still expires the moment it returns.
- **Returning to the tab re-checks the clock, it does not reset it** — otherwise
  leaving a tab open would defeat the whole setting.
- **Cross-tab activity** broadcast through localStorage, so a background tab
  cannot expire and take the shared token down with the active one.
- The 60-second warning is a **hand-built DOM overlay**, not React, at
  z-index 2147483000 — so nothing can render above it.
- It clamps the stored value to 5 minutes–8 hours, because *a stored `5` meaning
  "5 minutes" would otherwise read as five seconds and sign everyone out on a
  loop.*

## 11.9 Ten things that will bite the next developer

1. **`md:` means ≥1024px**, not 768. The Tailwind scale is overwritten.
2. **Env files live in `/etc/mycountrymobile-web`, outside the repo**, and are
   inlined at build time. One build per portal; a wrong `.env.production`
   silently points production at QA.
3. **`IS_ADMIN` bypasses every nav filter but not the route guards** — an admin
   can see a menu item whose route still refuses them, and the reverse.
4. **A missing permission key reads as "no permission."** Adding a guard for a
   key the API does not return locks everyone out. That is why `adminOnly` exists.
5. **`limit` above 200 is silently clamped.** Ninety call sites rely on it.
6. **Global search's page list is hand-maintained and already stale** — it points
   at two paths that are now redirects.
7. **Eleven routes have no navigation entry**, two of which are the only writers
   of switch-enforced settings.
8. **`yup`, not zod.** Do not reach for `zodResolver`.
9. **`useClickOutside` expects `ref.current` to be an array** of elements.
   Passing a normal ref silently does nothing.
10. **`secondsToHHMMSS` cannot exceed 59:59** — it formats through
    `moment.utc(...).format('mm:ss')`, so a 61-minute queue wait renders as
    `01:00`. Every `<Timer>` on the monitoring and wallboard screens inherits
    this.

---

# Part 12 — Messaging

## 12.1 One socket carries almost everything

Internal chat, agent chat, SMS unread counts, omnichannel, live calls, presence
and campaigns all ride **one** socket.io connection to
`VITE_NOTIFICATION_SOCKET_URL`, with `reconnectionAttempts: 99999`.

`socket-events-context.tsx` is **5,192 lines** and holds roughly 150 fields. It
is the largest single point of failure in the frontend.

A **second** socket exists only for AI agent chat, against `VITE_AI_SOCKET_URL`.

`src/context/socket-events.ts` declares **116 event constants**. Fifteen of them
are used nowhere. Two of those absences matter:

- **The entire meeting waiting-room protocol** — join, approve, decline,
  guest-approved, guest-declined — is declared and never wired.
- **`nats-global-search`**, a cross-chat message search, exists as a constant
  with no caller. Per-chat search uses a different event.

## 12.2 `/messenger` — internal chat

A capable product. Slate composer with bold/italic/underline/code, lists,
`@`-mentions, auto-linkify, five attachments, voice notes, polls, threads,
reactions, pinning, forwarding, notes and folders panels, and per-chat search.

**The message pipeline is careful.** The inbound `get-message` handler dedupes
against a 300-entry per-chat ring buffer, routes thread replies separately,
bumps the conversation, and decides unread-and-notify with an explicit
definition of "open" — the chat is in the URL *or* in an open window. Muted
chats, your own messages and call-log system messages never raise a
notification.

**Media is fetched with the bearer token**, through
`useAuthenticatedMediaUrl` — not as a plain `<img src>`. That is correct and
easy to get wrong.

### What does not work here

| Thing | Reality |
|---|---|
| **All Channels tab** | Two effects contradict each other — one deletes the URL param, the other rewrites it. The component is unreachable. |
| **Poll votes** | Rewritten client-side and pushed as a whole-object update. **There is no server-side vote endpoint.** Last writer wins. |
| **Reactions** | Same shape — the entire reactions map is sent on every click, so concurrent reactors overwrite each other. |
| **Link previews** | Only Tenor GIF URLs get a real preview. Every other URL degrades to hostname text. There is no OG-metadata backend. |
| **10-minute edit window** | Client-side only. |
| **Pin caps** (3 conversations, 5 folders, 5 files) | Client-side only. |
| **Team permissions** | The whole 9-item permissions UI and the privacy selector are commented out — **yet the payload is still POSTed on every create and update**, and nothing anywhere reads `chat.permissions` to gate anything. |
| **GIF sending** | Commented out. GIF *rendering* still ships. |

## 12.3 `/inbox` — SMS, MMS and fax

**The SMS segment counting is genuinely correct.** It uses the `sms-length`
library properly: GSM-7 / GSM-7-extended / UCS-2 detection, 160/160/70 for a
single segment, 153/153/67 for multi-part, extension characters counted double.
A 5-segment cap is enforced by binary-searching the longest prefix that fits.

Two things it does not show: the encoding name (GSM-7 vs UCS-2) is never
displayed, only its consequence.

### Real problems in the inbox

- **No pagination on message history.** A single `limit: 100` shot, no `page`
  param, no infinite scroll. A conversation with 200 messages shows 100.
- **Conversation lists are hardcoded to `page: 1, limit: 25`.** A push
  notification for a conversation outside the first 25 rows silently focuses
  nothing.
- **No filters at all** beyond search — no unread-only, no direction, no date
  range, no status.
- **No optimistic sent message.** A sent SMS appears only after the refetch.
- **Two different costs for one send** — the success toast reports the rate-card
  figure while the composer showed the rate-service figure.
- **Fax has no realtime whatsoever.** There are zero fax socket events. **Fax
  unread is hardcoded to `0`.** Inbound faxes need a manual refresh.
- **Fax `pageCount` is hardcoded to `1`** regardless of the actual PDF.
- **Fax PDFs open without a bearer token**, while MMS media correctly uses the
  authenticated path. Same product, two different postures on the same problem.
- **There is no fax cover page** — no subject, note or sender name field.
- **The inbox ignores tenant branding.** Its stylesheet hardcodes the palette,
  with a note in the file saying four tokens must become `var(--primary)` before
  white-label works.

### Delivery status is thinner than it looks

Only three states are mapped: `Delivered` → "Delivered", `Success` → "Sent",
`Pending` → "Sending". **Everything else falls through to a red warning chip
echoing the raw string.** There is no explicit `failed` case — "failed" appears
only because it happens to be the raw string.

## 12.4 `/agent-chat`

The agent-facing console for AI chat handoffs. A request arrives on the socket,
a global modal pops, and the first agent to press Accept wins.

**There is no agent availability model at all.** No Available/Away toggle, no
ACD state, no queue login. The only availability-like behaviour is that the popup
is hidden while you are on a call — which hides the popup but **does not stop the
routing**; the request still sits in your Unassigned tab.

Three specific problems:

1. **The Unassigned tab deliberately shows zero chats** — the filter is a literal
   empty array. It renders only live socket requests. A missed push means an
   empty queue until reconnect, because the frontend never asks for the list.
2. **Declined requests vanish.** The `declined` status is written and no tab
   reads it.
3. **"Past Tickets" is decorative and dangerously so.** When a ticket has empty
   fields the card renders hardcoded placeholders — `#1234 - Resolved`, `Oct 12`,
   `Successfully closed`. A blank ticket **looks like a real closed ticket**.
   Nothing in the codebase ever writes that data.

And a claim the product makes that nothing implements: the abandoned-chat banner
says *"No agent accepted this chat within the 10-minute SLA. The user was emailed
the fallback contact details."* **There is no SLA timer and no email anywhere in
the source.**

## 12.5 AI Assist can never connect

This is the same stub that breaks the phone console's Copilot, and it breaks
more here.

`getAISettingToken` returns an empty token. The AI Assist panel gates its entire
socket setup on that token being truthy. It is mounted in **six places** —
messenger chat, the WhatsApp, Instagram, Telegram and Facebook content views, and
the agent-chat footer.

In all six it renders a header hardcoded to **"AI Assistant · Online"**, accepts
a question, shows a spinner, and emits on a null socket. The spinner is cleared
only by an `answer` event that can never arrive.

**A user asking the AI assistant a question gets a spinner that never stops,
under a label that says it is online.**

## 12.6 The AI messaging helpers that *do* work

Four features in the messenger composer, all correctly scoped and all honest
about what they send:

| Feature | What it does |
|---|---|
| **AI Writing** | Polish / Formalize / Elaborate / Shorten, plus free-text. Returns text; **Insert is the only path that touches the draft.** Carries an "Alpha" badge and *"This is an AI feature and can make mistakes"* |
| **Conversation Insights** | Summarize and ask-a-question. Its comment states plainly that *"unlike AI Writing's feedback, this feature genuinely sends conversation content to the brand's configured model"* |
| **Reply Suggestions** | Fetches on open, shows a staleness banner when new messages arrive, fills the composer and never sends |
| **Inline Suggestions** | Appears uninvited, with real cost guards — 900 ms idle, minimum 4 characters, minimum 3-character delta, a monotonic sequence number dropping stale responses, and **it fails silently by design** because the panel was never asked for |

Two caveats worth recording:

- **A rewrite drops Slate formatting.** The caller rebuilds the value from plain
  text, so bold and italic are lost. The call site acknowledges it.
- **None of the four exist in the inbox or in agent chat.**

### An input-sanitisation gap

`src/lib/ai-input-security.ts` is a well-built sanitiser — it strips control
characters, HTML tags, template expressions, `process.env` references, path
traversal, SQL comments and destructive SQL. Its docblock is honest that
server-side parameterisation is still required.

**It is applied in exactly four files, all AI agent-configuration builders. It
has zero uses in any messaging surface.** The rewrite, ask and suggest endpoints
send raw user-typed text and raw conversation transcripts straight to the model.

## 12.7 Omnichannel

Facebook, Instagram, WhatsApp and Telegram, each with a near-identical content
view.

**The one carrier rule the frontend gets right:** WhatsApp blocks sending unless
there is an inbound message within 24 hours — the session-window rule, correctly
implemented.

Problems:

- **Telegram's plan gate is commented out and replaced with `true`**, with an
  `eslint-disable` on line 1 to silence the warning. Telegram shows for every
  tenant that can see the page.
- **The Telegram bot token round-trips back into the form field**, so it is
  retrievable in plaintext by anyone who can open the page.
- Facebook, Instagram and WhatsApp have **no editable settings** — "Manage
  Settings" just restarts OAuth.
- Every "Watch Tutorial" and "Chat with us" link is `href="javascript:void(0)"`.
- A failed OAuth start **only logs to the console — the user sees nothing.**
- `/omni-channel-connect` has **no route guard** and instantiates a *second*
  `SocketEventsProvider`.

## 12.8 Captain — a third AI stack, called without authentication

The Captain screens under `/admin-settings/captain/*` are a separate product
proxied through nginx to an external service.

Every file declares its own base URL and calls it with **raw `fetch` and no
`Authorization` header** — unique in this codebase. There is no vite dev proxy,
so **these screens cannot work in local development at all**.

Two of its ten screens, Scenarios and Settings, are five-line "coming soon"
placeholders.

The chat views **poll rather than subscribe** — every 4 and 5 seconds — and the
code says so: *"no dedicated realtime channel … good enough for v1."*

---

# Part 13 — The outbound dialer

## 13.1 Three dial modes, one of which is not really connected

`PREVIEW`, `PROGRESSIVE` (stored as `NORMAL`) and `PREDICTIVE`. **There is no
separate "power" mode** — the `/campaign/power-dialer` URLs are a legacy second
UI.

The controlling flag is in [src/lib/campaign-dial-mode.ts](src/lib/campaign-dial-mode.ts):

```ts
SERVER_DIALS_PROGRESSIVE = false
```

with the reason stated: leave it false until the campaign service runs the engine
and the switch has the campaign route, *"or a progressive agent will sit waiting
for a call that nothing places."*

**So progressive campaigns today behave as preview-without-a-countdown.**

## 13.2 The creation wizard

Five steps: Basic Information → Settings & Permissions → Campaign Settings →
Agents → Media. The dial mode is chosen above the tabs and **cannot be changed
after creation**.

The pacing controls are the substance, and the copy distinguishes the modes
correctly: predictive *"places more calls than there are free agents, then
corrects itself from the answer rate… Keep the abandon cap where your regulations
put it"*; progressive *"places one call for each free agent… Only the line
ceiling applies."*

| Setting | Range | Modes |
|---|---|---|
| Line ceiling (`max_lines`, 0 = no limit) | 0–500 | predictive + progressive |
| Calls per agent | 1–15 (default 3) | predictive |
| Target abandon rate | 0.1–100% (default 3) | predictive |
| Compliance abandon seconds | 0–60 (default 2) | predictive |

**Answering Machine Detection carries its own warning badge in the UI** —
*"saved, not enforced by the switch yet"* — on both the wizard and the live
board. That is the right way to ship a control that does not work yet.

Two data bugs recorded in the mapper, both naming live data:

- AMD *"was never sent… so answering machine detection resolved to false on every
  save and could not be turned on at all. **Zero of the twelve live campaigns
  carry the key.**"* It is now written under **both** spellings, because it is
  not knowable from the frontend which one the dialer reads.
- `agentScripting` deliberately defaults false, because defaulting true would
  fail validation on every new campaign and silently break legacy ones.

## 13.3 How an agent actually runs a campaign — and the dead twin

**There are two implementations. Only one works.**

**The live path** is `/my-campaigns` → the dialpad. Joining requires SIP
registration and an explicit microphone-permission gate with proper
denied/unsupported guidance. It then branches: predictive campaigns mark the
agent Available and wait to be rung; preview and progressive request a contact
list and open the dialpad.

Each call validates the lead is still assigned before dialling
(`POST /api/campaign/lead/validate-assignment`), then places the call with seven
SIP headers carrying campaign and contact identity — and a **randomly chosen**
caller ID from the campaign's pool.

**The dead path** is `/running-campaign`. It is a full 1,253-line agent console —
presence, five tabs, wrap-up timer, reschedule picker — and:

- `// _makeCall(...)` is **commented out**. The screen builds the SIP headers,
  logs them, and places no call.
- The entire body of `getContacts()` is **commented out**, so preview and
  progressive campaigns on this path never receive contacts.

Its disposition saving is real. Its dialling is not.

## 13.4 Leads

Upload accepts CSV/XLS/XLSX. **There is no column-mapping UI** — the file must
already use the sample's exact headers (`firstName,lastName,email,phone`). The
success message says *"Upload started. Waiting for processing summary…"* and
**nothing on the screen ever surfaces that summary.**

Export handles three different response shapes, which is defensive and correct.

"Add to an existing lead group" is commented out — only "Add New Lead Group" is
reachable.

## 13.5 The legacy power/predictive screen is fake

`power-predictive/dialer-agents-view` is worth naming explicitly. All eight
monitoring cards — Calls Ringing, Calls Connected, Calls Transferred, Calls in
IVR, Inbound Calls, VM Dropped, ACD, ASR — are the **hardcoded literal `0`**. The
agent table beneath them is passed columns with **no fetcher function and no
query key**, so it can only ever render empty. Its column headers are also
mismapped onto unrelated fields.

## 13.6 DNC

**Only the Personal DNC list is live.** The entire tabbed interface, including
the "Default DNC" tab backed by a real complaints endpoint, is commented out. The
page renders a single unlabelled table.

Agents can add a number to DNC mid-call, which is the important half.

---

# Part 14 — Billing, compliance and AI

## 14.1 Billing is the most honest area in the product

The billing screens set a standard the rest of the product should follow. The
convention is a single constant:

```ts
UNAVAILABLE = 'Not available yet'
```

used everywhere a figure is missing, **so a missing number never renders as
`$0.00`**. `knownNumber()` preserves a real zero and turns everything else into
`null`.

Other decisions worth keeping:

- **`UNLIMITED` is a string sentinel, not a big number.** The header spells out
  the trap: `0` bills from the first minute; `null` becomes `NaN`, and NaN
  comparisons are false, so `used > included` **silently reads as free**;
  `999999` breaks when someone passes it.
- **A billing month is always 30 days**, and the remaining-days calculation
  matches the server's month-then-days split rather than dividing by 30.
- **`MINIMUM_CHARGE = 0.51`** because card processors reject smaller — copied
  exactly from the server rule.
- **Dates are spelled out** — "15 September 2026" — because `15/09/26` is
  ambiguous across locales.
- **Only one alert banner is ever shown**, and only when something is genuinely
  wrong: *"A banner that is always there is wallpaper."*
- **Invoice tax is itemised per licence**, from the tax record saved at the time
  of the charge, never recalculated — so a rate change cannot retroactively alter
  a filed invoice.

### What billing says it cannot do

Each of these is a deliberate statement on screen, not a gap in the reading:

| Screen | What it says |
|---|---|
| **Add-ons** | No purchase button anywhere. *"the only endpoint that buys licences charges the amount the browser sends it rather than the amount it works out itself — a button here would be a button that trusts the browser with a price."* |
| **Storage** | *"The price per GB is not available yet, so extra storage cannot be bought here."* |
| **Invoices** | *"A formal PDF invoice is not available yet."* |
| **Cost centres** | *"Nothing reads it yet, and the screen says so: a finance team told their spending is being split, when no report splits it, would find out at quarter end."* |
| **Usage** | The allowance table is cycle-to-date and **ignores the date picker**, because letting the picker appear to filter it *"would be a lie told by a working control."* |

**That last one is the single best sentence in this codebase.**

### The billing gate was fixed for the right reason

Billing used to sit behind the *phone-system* feature flag, which *"asked whether
the company had bought phone features when the real question is whether this
person is allowed to see the company's money."* It is now `adminOnly` throughout.

## 14.2 Compliance — 10DLC

Brands, campaigns and resellers, all admin-only and trial-restricted.

The brand wizard is thorough: entity type, EIN, alternate business ID, stock
exchange and symbol (required only for public companies), vertical, and — for
sole proprietors — a mobile number for OTP verification. Business contact email
is validated against free-mail domains for public companies.

The campaign wizard's payment step states the commercial terms plainly: a
three-month minimum, billed monthly, and *"You will initially be charged up to
$20 once you've submitted your application. This is non-refundable."*

**The payment step collects no card and calls no payment endpoint.** Submitting
posts the campaign; the charge happens server-side.

One fixed bug worth recording: the campaign-delete URL previously had a
**trailing space**, which encodes to `%20`, so delete always 404'd — and because
the confirm dialog only closes on success, it never closed.

## 14.3 Three parallel AI stacks

This is the most important structural fact about the AI features, and it is not
obvious from the navigation.

| Stack | Base | Auth | Used by |
|---|---|---|---|
| **Main API** `/api/ai/*` | `VITE_API_BASE_URL` | shared axios, bearer + org header | Knowledge base, chatbot agents, AI receptionists — by far the largest UI surface (38,744 lines) |
| **Agentic API** | `VITE_AGENTIC_API_URL` | its own axios instance | Assistants, inboxes, tools, documents |
| **Captain** | `/captain-api/` nginx proxy | **raw `fetch`, no auth header** | The ten Captain screens |

**None of them is aware of the others.** A customer configuring "an AI agent" can
mean three different things in three different places.

The agentic client's separate axios instance is deliberate and correct: *"a
hiccup in this new service must never log an admin out of the rest of the
product."* Its 401 handler does nothing on purpose.

## 14.4 The AI screens

The chatbot creation wizard is **6,166 lines** and the AI receptionist wizard is
**9,271 lines** — the two largest files in the product. Both are six-step wizards
with website crawling, page selection, knowledge review, handoff configuration
and advanced settings.

The **playground injects the real production widget script into the page** and
pins it over a container, then sweeps the DOM clean on unmount. It exercises the
live embed rather than simulating it — a good decision.

**Four documented settings exist as constants and are commented out of the
form:** Enable Recordings, Idle Reminders, Timezone, and Max Session Duration.

## 14.5 Integrations

**CRM** works for HubSpot, Zoho, Pipedrive, SalesForce, MS Teams and Monday.
Zendesk and Microsoft 365 are explicitly "Coming Soon". In the CRM configuration,
only three toggles are live — Create New Contacts, Contacts 2-Way Sync, Sync
Calls. **Notes Logging, Phone Numbers as Contact Names, Incoming Calls and
Voicemail are all commented out** while the form still declares the fields.

**Zapier** is a link directory. No API call of any kind — just hardcoded Zap
template URLs.

**Manage Webhook is entirely non-functional**, and I verified this directly:

- The table is passed columns but its `fetcherKey` and `fetcherFn` are
  **commented out**, so it can only ever show the empty state.
- The add-path modal's submit handler is `async (values) => { return values; }`.
  The mutation is commented out. **Clicking Submit does nothing and does not even
  close the dialog.**

### A hardcoded credential shipped to every browser

Verified at
[general-settings/index.tsx:35](src/pages/integration/data-reporting/general-settings/index.tsx:35):

```tsx
<CredentialItem
  label="Client Secret"
  description="Use the client secret to get an access token when using OAuth."
  value="d6d5ed116231378022040f108c9607cd"
/>
```

The API Key above it is the user's own uuid, which is reasonable. The **Client
Secret is a string literal in the source**, identical for every tenant, shipped
in the JavaScript bundle, fetched from nothing, with no rotation.

Anyone who can open this page — or read the bundle, which is public — has it.
This needs a decision from whoever owns the Zapier integration.

---

# Part 15 — People, roles and permissions

## 15.1 The vocabulary is a checked-in contract

[src/pages/directory/NAMING.md](src/pages/directory/NAMING.md) fixes the words,
decided 23 August:

| Concept | Word shown | Retired word |
|---|---|---|
| A physical place | **Location** | Site |
| A team | **Group** | Department |
| Someone inside the org | **Person / People** | User, Member, Extension |
| Someone outside the org | **Contact** | Lead |
| The tenant | **Company** | Account, Organisation |

It also records its own drift: about 27 files still say "Site", 16 still say
"Department", 23 still label People as "Extension".

Its third rule explains a naming convention that looks arbitrary until you read
it: *"Query keys start with the API name, then the surface… The prefix is what
lets the platform's existing writes refresh a console screen — inventing a key
instead is what caused newly created groups and contacts not to appear."*

## 15.2 The sentence that summarises this whole area

> The permission tree in this product is a **display model, not an access
> model.** It decides which buttons and pages the browser draws. The server's
> only authorisation check on these routes is a direct string comparison against
> `users.role` — which is why that column stores `ADMIN`/`MANAGER`/`SUB-ADMIN`/
> `AGENT`, and why four separate files go out of their way to say that renaming
> it is an outage rather than a tidy-up.

The code says this itself, repeatedly and without hedging:

[people.tsx:45](src/pages/directory/people.tsx:45), under the heading
*WHAT THE GATES HERE ARE, AND ARE NOT*:

> That is a **browser-side courtesy**… **The server does not read this tree at
> all** — its only check on these routes is the stored role string… **nothing
> here should be described as enforcement.**

[role-permission-defaults.ts:88](src/lib/role-permission-defaults.ts:88):

> **No enforcement.** The platform does not read these permissions when it
> answers a request. They decide what the app puts on screen.

> **No scope.** A permission here applies to the whole company. 'Department
> Admin' therefore means the call handling of every department, not of theirs,
> because there is no column saying which department is theirs.

## 15.3 The six-tier role model — the best design work in the codebase

`role-permission-defaults.ts` is 942 lines and it is the opinion the product
previously did not have. Its opening line:

> Nothing in this product ever decided what a role should hold. A role created
> by ticking boxes at three in the afternoon is the whole of the answer, and two
> companies that both have a role called 'Manager' can mean completely different
> things by it.

**Six tiers**, widest first: Company Admin · Location Admin · Department Admin ·
Supervisor · Agent · User. Each matches a company's own role names through
case- and separator-insensitive aliases, because *"'SUB-ADMIN', 'Sub Admin' and
'sub_admin' have all been seen."*

The naming principle is worth quoting:

> 'Department Admin' is not a junior administrator, it is an administrator of one
> department. Somebody who runs two departments and somebody who runs the company
> do the same sorts of thing to different sets of people, and naming a tier after
> the set is what makes the ladder readable.

**Five principles**, each one sentence long and each defensible:

1. **Money** — *"Somebody who can quietly treble the monthly bill is not an
   administrator, they are a signatory."*
2. **Identity** — *"This one line separates a Location Admin from a Department
   Admin more cleanly than any list of screens."*
3. **Supervision** — *"Listening to a live call lasts one shift. Changing where
   calls go lasts until somebody changes it back."*
4. **Own data** — *"An agent who can search the whole company's recordings on
   their first day is a data-protection incident waiting for a reason."*
5. **The job** — *"Nobody needs permission for the job they were hired to do."*

**Twenty-two ordered rules**, first match wins, generating a default permission
tree from the company's own plan. Three rules it will not bend:

- **Never grant beyond the plan** — and a plan-absent key is not counted as
  "withheld", because *"nobody is being denied something that does not exist."*
- **Anything unrecognised is withheld, and reported by name** in an `undecided`
  list.
- **`IS_SHOW` is filled in last**, only when something inside was granted —
  *"Showing an empty module is how somebody ends up on a screen with every button
  greyed out and no explanation."*

And a diff function, because *"a screen that offers to 'apply the default'
without saying what it would take away is a screen nobody should press."*

The reference table is **generated from the same rules array**, not typed out:
*"A table typed out by hand alongside the rules would start correct and drift
within a month, and then the screen that explains the model would be explaining a
model nobody was using."*

## 15.4 Four things a role cannot express, listed on screen

Rather than leaving people hunting for a switch that is not there,
`PER_PERSON_GAPS` names them as "Coming soon":

- **International calling** — no per-person switch; a company-wide rule is the
  only control.
- **Own recordings** — listening to your own and to everyone's is the same tick
  box, so granting one grants both.
- **Self-service** — there is no lock, so anybody can change their own settings.
- **Sign in as** — not available at all, *"which is safer but slower."*

## 15.5 Two genuine security holes

Both are route-level, both are real, and both should be fixed.

### `/directory` has no guard at all

The same components are gated at `/admin-settings/people`
(`account_setting.access.USER.action.view`) and `/admin-settings/roles`
(`adminOnly`). At `/directory` they are reached through a `?view=` query
parameter with **no `ProtectedRoute` wrapper whatsoever**.

**A non-admin can read the entire role inventory at `/directory?view=roles`.**
The buttons inside are gated on `isAdmin`, so it is read-only — but every role,
its description and its shape is visible.

This exact class of bug was already found and fixed once on
`/admin-settings/roles`, whose router comment reads: *"it carried no guard at
all… so any signed-in person could open it."*

### `/activity/:id` has no guard, and the data comes over a socket

The route takes a person's uuid straight from the URL and emits it as a field on
a socket request. There is no HTTP endpoint and therefore no HTTP authorisation.

The timeline it returns includes **device type, IP address, browser version and
OS version**. The only links to it are admin-gated. The URL is not.

Any signed-in person who knows a colleague's uuid can read that colleague's full
activity timeline.

## 15.6 The invite flow — a genuine improvement, half-finished

The server side ships in this repo as a patch bundle, and its README records what
it replaced:

> the server made up a password (or took the one the administrator typed) and
> **e-mailed it in plain text**… Anyone who could read that mailbox — now or years
> later — could log in as that person. There was no invite, no expiry, no way to
> send it again, and the reply to the browser carried every new row **including
> the bcrypt hash**.

The new flow stores only `sha256(token)` — *"A copy of the table cannot be turned
into a working link."* People are created `PENDING`; login refuses anything but
`ACTIVE`; accepting flips it.

The invite form is careful in ways that matter:

- **It never auto-picks an administrator.** *"Supervisor and everything above it
  are absent on purpose. Those tiers see or change other people's work, and
  nothing about a list of role names is good enough evidence to hand that out
  unasked."*
- It warns about the platform's own dangerous default: *"the platform's own
  fallback is the widest one there is: a person created without a role named on
  the request is stored as an administrator."*
- It sends `role: <label>`, the **name, never the id**, and explains why: sending
  the uuid *"wrote a uuid into `users.role` — the display-name column. Every guard
  that compares that column to 'ADMIN', 'MANAGER' or 'AGENT' then silently
  stopped working, including the one that prevents an administrator being
  deleted."*
- It rewrites the platform's four-word *"Email already exists!"* because that
  check *"looks at every company on the platform, not just yours. An address
  belonging to a completely different organisation comes back the same way as
  your own colleague's."*
- It detects duplicates **within the batch**, which the server cannot: *"Neither
  row has been saved yet, so neither is 'already taken'… Both rows pass, the
  request goes, and the whole batch fails on a database error with nothing on
  screen saying which two rows were the problem."*

### The gap

**Invite resend and the pending-invite list are unreachable.** Both are
implemented — the pills, the resend button, the endpoints — but they live only in
`admin-settings/people/index.tsx`, which is **dead code**. The route
`/admin-settings/people` renders the directory's People screen instead.

So in the running product: **an invite can be sent, but there is no way to see
who has not accepted, and no way to resend a link.**

## 15.7 Removal impact — a small, excellent piece of design

[src/lib/removal-impact.ts](src/lib/removal-impact.ts) opens with the problem:

> Removing a person is the single most destructive thing an admin does here, and
> the whole of it is one line: "Are you sure, you want to delete this user?".
> **Sure of what?** Nothing on the screen says the main line forwards to their
> extension, or that they are the only agent left on the support queue.

It checks eight conditions at four severity levels and — importantly — **only
blocks two of them**: removing the last administrator, and removing an
administrator at all. Everything else is reported and allowed, because *"a
product that refuses to remove somebody who is on a queue would be unusable."*

The wording is precise where it needs to be: a departing person's number is
described as kept, *"Not 'released': released numbers are the ones that have left
the account altogether. This one stays on the account and stays on the bill."*

The Removed tab states the limit of restore honestly: it puts the person back
with their extension, email and role, but **not** any call routing that pointed
at them — *"that was removed from other people's records when they were removed,
and there is no copy of it."*

## 15.8 Inconsistencies to fix

1. **Two disagreeing role-name maps.** `roles/role-names.ts` (live) and
   `lib/role-display-names.ts` (orphaned) disagree on what MANAGER, SUB-ADMIN and
   AGENT are called.
2. **Three different ways of choosing `role_uuid` vs `custom_role_uuid`** — by
   type (correct), by name membership (will mis-file a custom role named
   "ADMIN"), and not at all.
3. **Identity-key ambiguity in the "never yourself" guards.** One screen compares
   `user.uuid`, another `user.user_info.uuid`. If they differ for a tenant, the
   guard silently fails to recognise you.
4. **The role-change modal has no warning and no confirmation.** Promoting
   somebody to Account owner is one radio click and Save. The escalation caution
   text exists — it is only rendered on the *add-person* form.
5. **Two permission keys render as tick boxes and are read by nothing** —
   `call_report_permission` and `sms_report_permission`.
6. **Contact bulk delete is not permission-gated**; the per-row delete is.
7. On one screen, **Delete is unreachable** — its disabled condition and its
   click handler contradict each other, so the button renders only on your own
   row and then refuses to act.

---

# Part 16 — Dashboards, reports and analytics

## 16.1 Where the numbers come from

Three layers, deliberately separated:

| Hook | Refresh | Source | Used for |
|---|---|---|---|
| `useLiveContactCentre` | **2 seconds** | four REST polls + five socket feeds | right-now figures |
| `useCallStats` | 15 seconds | `POST /api/tenant/report/call-list`, 1,000 rows | anything date-ranged |
| Socket only | push | `campaignLiveCallsData` etc. | the wallboards |

`use-call-stats.ts` exists because of a specific, documented failure:

> the per-queue REST report reads near-zero for today and the socket feed is a
> right-now snapshot, so **`callList` is the real CDR**, so every date-ranged
> number is derived from it here, once, and shared.

Its details are careful:

- Headline totals come from the **server aggregate**, so they stay right when the
  1,000-row cap truncates the sample — and the per-queue breakdown is flagged
  `isQueueBreakdownSampled` and says so on screen: *"counted from the most recent
  1,000 calls in this range."*
- Wait time **prefers the switch's `waitsec`** and only falls back to
  duration − talk, with a comment explaining why the subtraction is wrong on held
  and transferred calls.
- ASA averages only answered calls, with the reasoning spelled out.

## 16.2 The dashboard says what it does not know

The Home dashboard's "Since you logged off" panel is the model:

> Copilot does not summarise overnight activity yet… the counts below are the
> raw record.

Its source chip literally reads **`not connected`**. The three counts beneath it
are real.

Two more places where a column was **left out rather than shown empty**:
occupancy, adherence and sentiment on the agents table; sentiment on the
interactions table, *"because it needs the Copilot transcript service."*

The "Needs you now" panel derives only four things and invents nothing: queues
under the SLA target, a longest wait past the breach mark, callers waiting with
no agents online, and agents online but on DND while callers wait.

## 16.3 The report catalog — 16 of 24, and it says which

`/performance?view=reports` offers a picker reading **"All reports (16 of 24)"**.
The eight unavailable ones are `disabled` in the dropdown and suffixed
*" — no data source"*, each with a stated reason:

| Report | Why not |
|---|---|
| Agent status summary | no aggregate presence endpoint |
| Wrap-up by queue | no endpoint to read dispositions back in aggregate |
| Skills performance | no skills model |
| Language performance | no routing-language attribute |
| Evaluation summary | no quality-management module |
| Adherence summary | no workforce-management schedules |
| Forecast vs actual | no forecasting data |
| Survey / CSAT | no surveys configured |

The sixteen that do build are computed **client-side from the CDR rows already
fetched**, and each carries a note about its own limits — that hours are local,
that campaign figures are lifetime not date-ranged, that *"the platform only
stores dispositions for campaign leads"*, that per-key-press flow drill-down
*"needs call-path analytics the platform does not expose yet."*

One detail shows real care: `SHORT_ABANDON_SEC = 5` hang-ups are treated as
misdials and excluded from service level and abandon rate, but **not** from
offered.

## 16.4 Problems in the reports area

### Fabricated numbers on a live screen

`/reports/analytics` prints four hardcoded "Max:" durations —
`2 hr 12 min 55 s` (twice), `7 min 55 s`, `13h 40 min 55 s` — and a hardcoded
wait time of **`34 s`**, sitting immediately beside real API values. There is no
chip, no label, nothing distinguishing them.

That page also has a "Processed calls" switch that is `defaultChecked` and
**wired to nothing**.

### Three screens are unreachable from the sidebar

`/reports/call-recording` (commented out of the sidebar but routed and guarded),
`/reports/queue` and `/reports/analytics`.

### Date filters commented out

`/reports/queue` has its whole date filter commented out — and it is the exact
endpoint `use-call-stats` was written to work around, whose comment names it:
*"the app's own shipped Queue report calls it with no date filter at all."*
`/reports/local-call-list` has no date filter, no filter panel and no export.

### Shared cache keys

- `/reports/outbound` uses **the same React Query key** as `/reports/call-history`
  (`callListingLog`), so the two screens overwrite each other's cache.
- All three recordings pages share the key `['recordingList']`, so navigating
  between them serves the previous list until the refetch lands.

### CSV export

Two different writers exist. The report catalog's quotes properly. The one used
by every call-log screen **does not escape commas or quotes at all** — any
contact name or address containing a comma breaks the file. The SMS export
carries a hand-written mitigation comment: `// ❌ NO COMMA (important)`.

And **every export is the current page only**, because they all read
`getTableData()` from the table component.

### Smaller things

- `/reports/agent-reports` labels two columns "(mm:ss)" and prints raw minutes.
- `/reports/call-volume` has an unreachable branch in its shading logic, so one
  of the four legend swatches can never appear from data.
- `/reports/call-history` fires four option queries and throws three away.
- The Performance rail links to a **Flows** view that is not in the tab list, so
  clicking it silently lands on Queues Activity. The `flows-tab.tsx` file exists
  and is never imported.
- A "Wrap Up" figure on the live wallboard is **hardcoded `'0'`**, as is a queue
  "waiting" count.
- The AI wallboard has large commented-out panels containing hardcoded names and
  figures, and its risk/mood classification is commented out with the values
  hardcoded to `'N/A'`.

---

# Part 17 — Video meetings

## 17.1 The runtime

`/video-meet` runs the **low-level `lib-jitsi-meet` API**, self-hosted from the
app's own origin — not the iframe embed. It is a top-level route with no
`AuthLayout`, which is how guests join.

**There is no JWT anywhere.** The connection is created with a null app id and
null token, and `enableUserRolesBasedOnToken` is false. Authorisation is entirely
the app's own `validateMeet` call.

The orchestration is careful in ways that matter:

- **Per-tab session id** minted into `sessionStorage`, so opening the same
  meeting twice is detected: *"Session is already opened in another tab."*
- **A meeting-end countdown** warning at 5, 4, 3, 2 and 1 minutes, then ending
  for all (host) or for self (everyone else).
- **`pagehide` posts a leave** with the right type — host, user or guest.
- Recording stop waits up to **8 seconds** for the recorder to report OFF before
  tearing down, so the file is not truncated.
- **Five independent safety nets** stop camera and microphone tracks, including
  one on provider unmount, because a camera light left on after a call is a
  serious trust problem.

## 17.2 The meeting lifecycle

Schedule → invite → join → in-meeting → end → recording.

Scheduling writes **two records**: `createMeeting`, then chained on success
`createEventAndTask` so every meeting is also a calendar event.

The green room enumerates real devices, previews camera and microphone with a
level meter, and lets you pre-mute. Then `joinMeetHandler`.

In-meeting controls: mic and camera with device pickers, screen share (disabled
while the whiteboard is open or someone else is sharing, with a tooltip naming
who), participants with a lobby-request badge, chat, reactions, recording
(host-only and plan-gated), whiteboard, virtual backgrounds, subtitles in three
languages, and leave.

Recording stop does **two** things: the Jitsi stop, and a `POST` recording the
start and end times.

## 17.3 What is wrong here

| Problem | Detail |
|---|---|
| **The host never sees the feedback screen** | The post-meeting layout renders only when `!isHost` |
| **Feedback cannot be star-only** | Submit is disabled until the comment is non-empty |
| **Join-by-ID opens invalid rooms** | If the validation error message is anything other than exactly `'Meeting does not exist.'`, it opens the room anyway with the raw typed value |
| **Only two country codes** | The schedule form hardcodes India and United States |
| **Invitations cannot be declined** | The Invited list is informational only — no accept, no decline |
| **`/recording-details` is orphaned** | Routed, unguarded, and linked from nowhere. Its Summary tab is hardcoded keyword chips; its Sentiments tab literally returns the string "Sentiments" |
| **A dead link builder** | `buildMeetJoinUrl` produces a query string no caller makes and the meeting page cannot read. The real link is hand-built as `?meetCode=` in **seven** separate places |
| **Ongoing meetings' Invite button** | Entirely commented out |
| **Jitsi hostnames are hardcoded** | No env var, so a white-label clone uses the main brand's meeting server |
| **`useStunTurn: true` but `useTurnUdp: false`** | Worth checking against the known TURN-over-TCP gap |

## 17.4 `/video-console` — a mock, clearly labelled

The replacement video console is parked on its own path. Its header is the most
honest summary in the codebase:

> The meeting book is real… What is **NOT** bound yet is the conference itself —
> who is muted, who has a hand up, live captions, the AI recap… Until then those
> surfaces carry a "Demo data" chip.

Every media control mutates local state and fires a toast. None touches Jitsi.
Device names default to **hardcoded macOS strings**. The schedule form's save is
a `TODO` comment followed by a toast — **the console cannot actually schedule a
meeting.**

The meeting *list* is real, and demo data only appears when all four lists come
back empty — at which point a "Demo data" chip is shown. Eleven demo chips across
the console mark every synthetic surface.

That is the right way to build a screen ahead of its backend.

---

# Part 18 — The softphone engine, in detail

`src/context/dialpad-context.tsx` (3,161 lines) is the whole telephony layer.

## 18.1 Registration

A JsSIP user agent registers as `sip:<extension>_web@<domain>` over
**`via_transport: 'tcp'`**, connecting automatically as soon as SIP credentials
arrive on the user profile. That `_web` suffix is why call logs need
`normalizeCallNumber` to strip it before anything is shown to a person.

## 18.2 The real state machine

The raw SIP statuses are:

```
calling | incoming → connecting → ringing → accepted → confirmed → ended | failed
```

`isOnHold` and `isMuted` are **orthogonal flags**, not states. Two different
screens then derive their own view: the dialpad shows four screens, the console
five — adding a `wrapup` that has no SIP equivalent at all.

**An unanswered inbound session is deleted, not marked ended.** A missed call
therefore leaves no wrap-up card and no trace in the dialpad. Queue and campaign
calls are the exception: they force the modal to full size when the call ends, so
the agent has to see the disposition form.

## 18.3 Transfer, and what conference actually is

| Action | Mechanism |
|---|---|
| Blind transfer | `session.refer(sip:target@domain)` — real SIP REFER |
| Attended transfer | hold → consult call → `refer(consultTarget, { replaces })` |
| **Conference / Merge** | **Not SIP at all** — a socket emit of `add-call-conf`, with `remove-call-conf` to drop someone |

That last row matters: merging two calls does not create a SIP conference from
the browser. It asks the server to do it over the notification socket, and the
frontend then waits for `conference-update` events to learn what happened. If the
socket is down, merge silently does nothing.

## 18.4 Recording is implemented twice, and the two disagree

I verified this directly.

**The context** posts to an endpoint —
[dialpad-context.tsx:2926](src/context/dialpad-context.tsx:2926) and 2968 both
`fetch(\`${VITE_API_BASE_URL}/api/internal/recording-control/toggle\`)` — and the
code carries a comment explaining that **DTMF cannot work over WebRTC** for this.

**The dialpad's own Record button** does exactly that anyway.
[dialpad-connected-screen.tsx:518](src/components/dialpad/components/dialpad-connected-screen.tsx:518):

```ts
sendDtmf(sessionForStatus.id, shouldStartRecording ? '*2' : '*3');
```

Only the `/phone` console calls the endpoint version. **So the same feature
behaves differently depending on which surface you press it from**, and the
dialpad's path is the one the code says cannot work.

This is worth fixing before anything else in this area: it is a small change with
a clear right answer.

## 18.5 Switch bugs the frontend works around

The frontend carries compensations for six documented server-side problems. They
are worth listing because each is a place where the *frontend* will look wrong
if the server is ever fixed:

| Problem | Workaround |
|---|---|
| Durations arrive as `"HH:MM:SS"` strings | Parsed centrally; `Number()` would give `NaN` |
| The agent's own name is stamped as the counterparty | A `NOT_A_NAME` placeholder set plus a directory lookup |
| The switch sends `"Unknown"` for extensions | Same |
| `<ext>_web` endpoints reach the screen | Stripped by `normalizeCallNumber` |
| Carrier prefixes `77701` and `6732` | Stripped — **hardcoded in the frontend** because *"no endpoint exposes them to the browser"* |
| The queue id arrives on a different header for the agent's leg | Read from both `X-Queue` and `X-ForwardValue` |
| `X-Transcript` is never set on inbound | Handled separately |
| `uuid` identifies the call, not the leg | Sibling legs collided on id, so several audio players autoplayed at once |

## 18.6 Dead code in the dialpad

- `dialpad-incoming-call-popup` — never imported.
- `DialpadBalance` — commented out.
- **AI Assist is hard-off.** `HIDE_AI_ASSIST = false`, and
  `canShowAiAssistAction = HIDE_AI_ASSIST` — so the condition is always false and
  the button never renders. The real condition sits commented out on the next
  line.
- `newDTMF` and `newInfo` handlers are empty.
- `agent-status-change` and `member-queue-start` socket handlers only
  `console.log`.

## 18.7 There is no audio device selection on the phone at all

The SIP path hardcodes `mediaConstraints: { audio: true, video: false }`. A search
for `enumerateDevices`, `setSinkId` or `deviceId` across the source returns hits
**only in the Jitsi/meetings tree**.

Consequences:

- **You cannot choose a microphone for a phone call.**
- **The "Speaker" button is not an output switch.** It sets `audioElement.muted` —
  a local monitor mute, mislabelled.
- No `setSinkId`, so the browser default output is always used.

Meanwhile, the permission pre-prompt that runs at login asks for **camera as well
as microphone**, for an audio-only softphone.

## 18.8 Schedule Callback does not create a callback

The wrap-up screen's Schedule Callback button calls `createEventAndTask` —
`POST /api/calendar/event-task/save`. It writes a **calendar task**.

The entire queue-and-campaign disposition-with-callback path sits commented out
beside it. So a callback scheduled from wrap-up never becomes a queue callback or
a campaign callback record; it becomes a diary entry, and the reminder card is
the only thing that will ever surface it.

---

# Part 20 — IVR menus and call queues

## 20.1 IVR menus

**Route:** `/admin-settings/phone/ivr`, four tabs, saving through
`POST /api/tenant/ivr/upsert`.

Two structural facts shape this screen:

- **There is no get-one-IVR endpoint.** The editor hydrates from the row already
  loaded in the list. Deep-linking to a menu you have not listed cannot work.
- **`upsert` replaces the whole menu**, so saving without the options array
  empties it — which is why the holiday importer refuses to touch an IVR whose
  list row does not carry `ivr_option` as an array.

The editor keeps a **one-step `previous_version` snapshot**, which is a sensible
safety net for a destructive-by-design endpoint.

**Retry limits are hardcoded and invisible.** `max_failures`, `max_timeouts` and
`timeout` ship at **3 / 3 / 10** with **no input bound to them anywhere**. An
administrator cannot change how many wrong key presses a caller gets.

Also worth knowing: the payload field is `timeout_limit`, not `timeout` — a
`timeout` key is silently discarded by the server.

### The menu checker is half-broken

`useIvrMenuChecks` is meant to warn about loops, dead targets and missing
fallbacks. Two of its inputs are never supplied:

- It never passes `generic`, so **the "no fallback" warning fires on every menu**
  regardless of whether one is configured.
- It never passes `knownTargets`, so **the "missing target" check never runs at
  all** — the one warning that would catch a key pointing at a deleted queue.

So the editor shows a warning that is always wrong, and hides the one that would
be useful.

`useIvrExternalForwarding.canForwardTo` is exported with **zero callers**, and
its own header says it is not fraud protection.

Backend reality: per the verified audit, **all seven IVR key-press target
contexts report "not found"** — only Hang up works, and menus have never answered
a call. The editor is good. Nothing downstream runs it.

## 20.2 Call queues

**Six tabs**, saving through `POST /api/call-queue/save`.

### Three tabs of settings are written and then dropped

This is the most consequential finding in the queue editor. The `waiting`,
`after_call` and `escalation` blocks are **deliberately not sent**, because the
queue service rejects unknown keys and would fail the whole save.

So every control on those tabs is bound to the form, shows the value you chose,
and is **discarded at the moment you press Save**. They are marked "coming soon",
which is the right badge — but the form still collects them, and a reload shows
them empty with no explanation.

Two more honest notes in the same area:

- **`agent-with-least-talk-time` is documented as behaving exactly like Top
  Down.** It is offered as a distinct ring strategy and is not one.
- **Member "Rating" is read by nothing.**

### The queue-to-number relationship is stored backwards

A queue stores no numbers. The list of numbers that ring a queue is **derived by
scanning every DID's `call_handling.business_hours`** and collecting the ones
pointing at it.

That has a consequence during creation: the chosen numbers are held in a local
`pending_did_uuids` field and applied *after* the save, by **finding the newly
created queue by its extension**. If two queues share an extension, or the save
returns before the queue is queryable, the numbers attach to the wrong thing or
to nothing.

Backend reality: queue routing itself is **live** — ring strategy, wrap-up,
caller cap and hold music all reach the switch, verified 3 September. The
blocker is elsewhere: agents can be logged out but never back in, and **no call
has ever entered the queue script.**

## 20.3 Two queue bugs that silently damaged live data

### Every queue has been dropping callers, invisibly

`settings.ring_strategy.leave_room_if_no_agent` has been saved, loaded and
defaulted to `true` since the queue form was written — **with no input anywhere
in the product**.

The comment recording it is blunt:

> so every queue has been silently sending callers away the moment the last agent
> goes off duty, and no admin could see it, let alone change it.

There is now a switch for it, phrased as **"Hold callers when no one is on
duty"** — inverted in the UI, because that is the question an administrator
actually asks.

### Holiday routing was overwritten on every save

The queue payload builder used to copy the closed-hours action over
`holidays_action` each time a queue was saved. Any distinct holiday behaviour was
destroyed the next time anyone touched the queue for any reason — renaming it was
enough.

The consequence is stated as measured fact:

> which is why **all twenty live queues hold identical closed-hours and holiday
> actions**.

Fixed, and the fix came with a general defence: unknown stored keys are now
carried through on save, *"so the next key added does not have to be lost first
to be noticed."*

## 20.4 Queue names carry a prefix

An administrator types "Sales Team"; the stored name is **`Inbound - Sales
Team`**. The input shows the prefix as an inert addon and prints *"Saved and
reported as Inbound - Sales Team"* beneath.

The reasoning is sound: every queue here is inbound — outbound work is a campaign
— and *"the name travels: into reports, transfer lists, the switch's own logs. A
badge does not."* The character budget is adjusted accordingly: *"That is too
long. 'Inbound - ' is added in front, which leaves 40 characters."*

## 20.5 Three copies of the routing-target enum, with different contents

The list of places a call can be sent exists **four times**, and the copies do
not agree:

| File | What it has |
|---|---|
| `src/constants/forwarding-consts.ts` | all 11 — the canonical one |
| `components/custom/forward-action-all.tsx` | drops DEVICE, MESSAGE, AI; **adds `CALLBACK`** (an AI receptionist) |
| `components/custom/forwarding-actions.tsx` | **IVR and DEPARTMENT were missing**, so both keys resolved to `undefined` and collapsed onto a single entry |
| `numbers/set-number-forwarding/constants.ts` | all except AI |

The third one was a real, visible bug: two different routing choices became one.

## 20.6 Reserved extensions are checked against every country

`requiredExtension()` enforces exactly four digits, then checks the number
against 60+ country groups of emergency and short codes — not just the company's
own country. The refusal names them:

> **1414 is an emergency or public service number in Portugal and Switzerland.
> Choose a different extension.**

Over-strict, deliberately. An extension shadowing an emergency number is the one
mistake here that could genuinely hurt somebody.

## 20.7 Smaller things in this area

- **A route/screen mismatch.** `/admin-settings/phone/departments` renders the
  *directory's* Groups list; `/admin-settings/phone/shared-line` renders the
  phone-system departments screen. The same file tells them apart by reading the
  URL.
- **Departments and queues use different ring-strategy enums** — snake_case
  (`ring_all`, `round_robin`) versus kebab-case (`ring-all`, `round-robin`) — and
  the department constants document a `least_occupied` strategy the options list
  does not offer.
- **The `#` and `*` keys are stored as literal English strings**, not codes:
  `'Return to Previous Menu'` and `'Repeat Menu Greeting'`.
- **`src/lib/queue-service-level.ts` is dead code.** A complete 153-line
  service-level calculator, written specifically to fix three measurement errors
  — waiting derived by subtraction instead of the real `waitsec` column,
  abandoned calls averaged into answer time, every hang-up counted as an
  abandonment. **It has no importer anywhere.** Performance still uses the old
  derivation.
- **`decideAcdRing`** is a full, pure ACD model — five duty states, cumulative
  ring steps, per-step minimum ratings — imported by exactly one file: the ring
  *preview*. It simulates routing; it does not perform it.

---

# Part 19 — What this all adds up to

## 19.1 The frontend is better than the product

That is the honest summary. The screens are well built, well organised and —
unusually — **truthful about their own limits**. The backend audit of 2–3
September found the spine works and most features above it do not. The frontend
largely knows this and says so.

Counting the explicit admissions found across every area of the code: roughly
**forty places** where a comment, a badge or an on-screen note states that a
setting is saved but not acted on, that a guard is browser-side only, or that a
service does not exist yet.

Three of them are worth repeating as a statement of engineering values:

> **BE HONEST ABOUT WHAT THIS IS.** This runs in the browser and it hides a
> button. It does not stop anybody fetching the file. … **do not cite this hook
> to a customer as proof their recordings are private.**

> **HONESTY: THIS IS NOT FRAUD PROTECTION.** … **Do not describe this hook as
> enforcement anywhere a customer will read it.**

> the allowance table … ignores the date picker, because letting the picker
> appear to filter it **would be a lie told by a working control.**

Whoever established that convention gave this codebase its most valuable
property. It should be defended.

## 19.2 The ten things I would fix first

Ordered by damage per unit of effort.

| # | Issue | Where |
|---|---|---|
| 1 | **A hardcoded OAuth client secret ships in the JavaScript bundle**, identical for every tenant | `integration/data-reporting/general-settings/index.tsx:35` |
| 2 | **`/activity/:id` has no guard** — any signed-in user can read a colleague's full timeline with IP, device, browser and OS | `router/index.tsx` |
| 3 | **`/directory` has no guard** while the identical screens are `adminOnly` one route over | `router/index.tsx` |
| 4 | **Supervisor Listen/Whisper/Barge dial the carrier.** No star-code branch exists on the switch; these place billable calls. Intercept and Hangup are also ungated on two screens, with all three tooltips reading "Whisper" | 5 screens |
| 5 | **Recording is implemented two ways that contradict each other** — an endpoint in the context, DTMF `*2`/`*3` in the dialpad button | `dialpad-connected-screen.tsx:518` |
| 6 | **2.3 MB gzipped of city data on the signup page** | `signup/index.tsx:25` |
| 7 | **Tax is not added to the number-purchase total** — the line is commented out | `add-number-new/step-two.tsx` |
| 8 | **A failed payment never opens the failure dialog** — three empty `onError` handlers | `signup/payment.tsx` |
| 9 | **`DEMO_ENABLED = true` in both consoles**, and fake agent names, account numbers and CSAT scores render behind small chips | `phone/console/demo-data.ts:20`, `video/console/demo-data.ts:21` |
| 10 | **Invite resend and the pending list are unreachable** — built, working, living in a dead file | `admin-settings/people/index.tsx` |

## 19.3 Where UI exists with nothing behind it

Grouped by cause, because they are fixed in different places.

**Built, waiting on the switch** — the screens are right and should not change:
company greetings, department routing, per-person greetings other than voicemail,
display number, transcription, AI monitoring, emergency address, IVR key targets,
data retention, blocked contacts, admin scope.

**Built, waiting on a service that does not exist:** the Copilot (no context,
recap or feedback endpoint), pre-call enrichment, intent prediction, WebRTC
quality stats, the structured post-call recap, the AI writing assistant's token.

**Built, then disconnected:** Manage Webhook (fetcher commented out, submit is a
no-op), the legacy agent campaign console (`_makeCall` commented out), the Default
DNC tab, the legacy power-dialer's agent monitor (eight hardcoded zeros), the
Verifications tab (delete has no mutation function), `/recording-details`, the
`/video-console` scheduler.

**Never wired:** the meeting waiting-room protocol, cross-chat message search,
poll voting (no server endpoint), the Zapier webhook manager, Captain's Scenarios
and Settings.

**Written, correct, and imported by nobody:** `queue-service-level.ts` (a
service-level calculator built to fix three real measurement errors) and
`decideAcdRing` (a complete ACD routing model, used only to draw a preview).

**Dead code with no route:** three company screens totalling ~2,000 lines
(away-dates, bulk-settings, profile-fields), plus the entire old people and roles
screens.

## 19.4 The structural risks

1. **Five files hold a disproportionate share of the risk.**
   `socket-events-context.tsx` (5,192 lines) carries chat, presence, live calls,
   notifications and campaigns on one connection. The two AI wizards are 9,271
   and 6,166 lines. `dialpad-context.tsx` and `jitsi-context.tsx` are 3,161 and
   3,666. None of them has a test.

2. **One JSON blob, ten writers.** Every company setting is a key on one record.
   Correctness rests entirely on two conventions — pass `only: [...]`, invalidate
   the cache key — that nothing enforces. A tenth screen written without them
   corrupts the record silently.

3. **Replace-not-patch endpoints.** Four endpoints replace a whole record rather
   than patching a field. Every past data-loss bug in this codebase traces to one
   of them, and the pattern is still there.

4. **The domain is untyped.** `strict` mode checks the glue; `user`, `company`,
   `call` and `plan` are all read with optional chaining off `data.data.result`.

5. **Three AI stacks, none aware of the others**, one of which calls its backend
   with no authentication header at all.

6. **No component tests.** 506 screens, 40 passing logic tests covering 54% of
   the `lib` layer, and nothing at all above it.

## 19.5 What is genuinely good, and should not be lost

- **The honesty vocabulary** — four status badges with defined meanings, applied
  consistently, with file headers recording the grep or the switch-read that
  justified each one, dated.
- **The six-tier role model and its generated capability matrix.**
- **The call-coverage screen** — the only screen that asks whether a caller would
  actually get through, and which refuses to "fix" anything that is really a
  policy decision.
- **The Destinations price list** — four explicit row states because *"a blank
  price reads as free."*
- **The billing money library** — `UNAVAILABLE` instead of `$0.00`, unlimited as
  a sentinel not a number, dates spelled out.
- **The idle timeout** — every one of its decisions load-bearing, and it never
  interrupts a call.
- **The IP allowlist** — the only setting on the Security page that is really
  enforced, with the matching algorithm byte-identical to the server's and a
  script that checks they stay that way.
- **Route prefetching on hover**, which is why the app feels quick.
- **Three independent layers of chunk-load recovery.**
- **The removal-impact check**, which warns about eight consequences and blocks
  only the two that would lock you out.

---

*Compiled 4 September 2026 by reading the working tree. Every figure in Part 0
was measured, not estimated. The claims flagged as verified in Parts 3, 14 and 18
were re-checked against source individually. Backend status is cross-referenced
from `docs/status-by-feature-2026-09-03.md`.*
