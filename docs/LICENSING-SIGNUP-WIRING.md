# Licensing sign-up (/sign-up/licensing): wiring to the real server

Status 29 Oct 2026: built and tested locally in the `695-licensing-signup` worktree. Nothing has been
deployed and nothing is applied on the server.

## 1. What runs where

| Build | What `/sign-up/licensing?planId=…` draws |
|---|---|
| Production (`MODE=production`) | `src/pages/signup-licensing/live.tsx`. Every step is a real call to the endpoint the existing sign-up (`/get-started`, `/sign-up`, `/payment`) already uses, with the same body. The preview code is not in the bundle. |
| Dev / preview harness (`licensing-preview.html`, `vite dev`, `?licensing-demo=1`) | `steps.tsx` with the in-memory driver (simulated code, card, numbers). Unchanged behaviour. |

The route is still hidden unless `import.meta.env.DEV` or `VITE_LICENSING_ENABLED=1` (`signupEnabled`).
The owner turns the flag on after review.

There is no sample data in the production path. In `index.tsx` the preview steps are behind
`import.meta.env.MODE !== 'production' ? lazy(() => import('./steps')) : null`. The production build of
29 Oct (`vite build --outDir <scratch>`) has none of these strings: "Simulated: no e-mail is sent",
"Simulated card", "4000 0000 0000 0002", "Acme Clinic", "Northwind Health", "GUIDE_PLANS", "Preview mode (".
"Northwind" does still appear twice, from older unrelated demo text: the video console demo
("Northwind's CISO…") and the script-variables example ("Northwind Travel").

## 2. Step → endpoint

All bodies are built in `src/lib/licensing/signup-live.ts` from the helpers `/get-started` uses
(`src/lib/get-started-flow.ts`). Every call has the API client's error toast turned off. The card shows the server's
own message on a 4xx, and plain words with the HTTP status on a 5xx (`requestErrorText`).

| # | Step | Method + path | Body / notes | Same as |
|---|---|---|---|---|
| 1 | Your details | `POST /api/validator/account` | `{ email }` + `captchaToken` (Turnstile, action `signup`; one silent retry with a fresh token if the check is refused) | `/get-started` e-mail pop-up |
| 1 | | `POST /api/send-otp-signup` | `{ email, device_id, website_uuid, name, captchaToken }`. The account check has used up its token, so this call gets a new one. | both flows |
| 1 | | `POST /api/verify-otp` | `{ email, otp, device_id }`. If the answer says this e-mail has an unpaid sign-up (`SIGNUP_PAYMENT_INCOMPLETE`), the page goes to `/get-started?step=payment`, which resumes it. | both flows |
| 2 | Company | `POST /api/validator/account` | `{ email, company_name, plan_uuid, phone (E.164), timezone }` + `captchaToken`. "Already exists" answers are shown with a Log in button. | `/get-started` details screen; classic `/sign-up` |
| 3 | Plan | `GET /api/plan/list` (`useGetPlans`) | Prices come only from the plan records (`seatPrice` / `priceView`). Sales-led plans, and plans with no price on the chosen cycle, show **Talk to sales**. The most seats is the plan's `licenses` value, capped at 500. A trial is offered only when `plans.trial_period > 0`, for that many days. | pricing page |
| 4 | Payment | `POST /api/plan/calculate-tax` | `{ plan_uuid, licenses, plan_duration, line1, country, state, city?, postal_code, type: 'SIGNUP' }`. Returns the `tax_calculation_id` that the sign-up API requires, plus the total that is actually charged. | both flows |
| 4 | | Stripe Elements (`components/payment`, `PaymentScreen`) | This is the existing Stripe setup; no second one was built. 3-D Secure runs in the same component (`handle3DSPayment`). If 3-D Secure fails, the existing `PaymentFailedPopup` opens. | `/payment`, `/get-started` |
| 4 | | `POST /api/signup` (paid) or `POST /api/signup-on-trial` (trial) | `signupPayload(...) + otp`: names, e-mail, phone, company and address, timezone, `plan_uuid`, `licenses`, `plan_duration` (1/12), `tax_calculation_id`, `is_trial` Y/N, `device_id`, `website_uuid`, `captchaToken` (a fresh token minted on this screen, as `/payment` does), `payment { amount, payment_method_id }`. A trial is sent as **1 seat, monthly**, and with no `payment` when `plans.trial_requires_card = 'N'`. | `/get-started` |
| 4 | | `POST /api/signup/resume-payment` | Used only after a card was declined once the account already existed (`stripe_message` in the answer). Body: `{ email, uuid, company_uuid, is_trial, licenses, tax_calculation_id, payment, device_id }`. | `/get-started` |
| 5 | Setting up | `GET /api/get-started/status` (Bearer = sign-up token) | Asked every 3 s, up to 30 times. After that the screen says it is stuck and offers **Try again** (`POST /api/get-started/provision-retry`). When the 2-hour sign-up token runs out, the screen says the session has expired. | `/get-started` |
| 6 | Number | `GET /api/plan/info/:uuid`, then `GET /api/didw/country-list` only if the plan names no country; `POST /api/did/inventory/available` (`lookupInventory`, local) | The list comes from real stock and refreshes every 120 s. If stock is empty, the screen says so and nothing is invented. | `/get-started` |
| 6 | Finish | `POST /api/did/buy-virtual-did` (Bearer = sign-up token) | `buyNumberPayload`: `{ caller_id, did_id[], uuid, company_uuid, type: 'signup', device_id, callback_url, features }`. If `credentials_sent` is true, the page goes to **`/admin-settings/billing/my-plans`**. If not, it offers **Send sign-in details again** (`POST /api/get-started/resend-credentials`) and Go to My plans. | `/get-started` |
| after | My plans | `GET /api/licensing/snapshot` | The owner signs in with the e-mailed details. On the first Licensing read, the server kit's `ensureSubscription` writes the subscription (section 4). | Licensing |

## 3. What is created, by which endpoint, in which table

| What | Created by | Table(s) | How sure |
|---|---|---|---|
| Company | `/api/signup` or `/api/signup-on-trial` (AuthController) | `companies` (`plan_uuid`, `plan_duration`, `plan_expiration_date`, `plan_status`, `is_trial`, `licenses`, `credits` from the plan) plus the tenant database | Columns: docs/LICENSING-CONTRACT.md §3 and LICENSING-DB-ASSUMPTIONS-VERIFIED.md (AuthController :1330/:1724). Not re-read here, because read access to the live default-api source was refused in this session. |
| Owner user (role ADMIN) | same call | `users` (the password is generated by the server and e-mailed after the number is bought) | same source |
| Plan of the company | same call | `companies.plan_uuid` / `plan_duration` | same source |
| Licences / seats | same call (`licenses` = seats chosen) | `company_licenses` (owner row; `plan_uuid` may be empty) and `companies.licenses` | The backfill reports that live companies look like this; that a new sign-up writes exactly this is to be confirmed (section 6) |
| Card | Stripe PaymentMethod from Elements, attached by `/api/signup*` | `cards` (`payment_method_id`, `is_primary`). Licensing charges only the primary card. | `store.sequelize.listCards` reads this table. That sign-up sets `is_primary = 1` is to be confirmed (section 6). |
| First payment | `/api/signup` (not on a trial) | Stripe charge + `billings` (existing) | existing flow |
| Wallet | not touched by sign-up | `companies.amount` starts at its default | contract §3.1 |
| Licensing subscription | **`GET /api/licensing/snapshot`** → `ensureSubscription` (server kit, section 4) | `licensing_subscriptions` (one row), `licensing_settings` (defaults), `company_licenses.plan_uuid` filled in, missing paid seats added as `unassigned` seats, an activity row in `company_audit_logs` (`licensing.Subscription set up`) | kit tests (memory store + recorded SQL) |
| First number | `/api/did/buy-virtual-did` (`type: 'signup'`) | the DID/number tables of default-api. This switches the company on to the phone network and e-mails the sign-in details. | existing flow; tables not re-read here |

**Gap: Licensing before the first visit.** A company that signs up but never opens Billing has no
`licensing_subscriptions` row. The licensing renewal job, which lists only companies that have a row,
does not see it, and until then the old billing endpoints still apply to it (billingGuard only blocks
companies that have a row). The fuller fix is to call `ensureSubscription(company_uuid)` at the end of
AuthController's sign-up, or to run `backfill.js --apply` every day. Both are server changes for the owner to decide.

## 4. Server kit change (local only, NOT applied)

* `server/services-104/licensing/lib/ensureSubscription.js` (new). `ensureSubscription(companyUuid)` runs the
  backfill's own decision (`backfill.planFor`) and its own writes (`backfill.writePlan`, now shared) for ONE company:
  * It writes inside a single transaction.
  * It locks the `companies` row `FOR UPDATE` first, then checks for a subscription again under that lock.
  * It writes nothing unless a subscription is written as well. Companies the backfill would only report on
    (no plan, a 3- or 6-month plan, no expiry date) are left as they are.
  * It is idempotent.
* `store.sequelize.js` / `store.memory.js`: new `ensureSubscription(orgId)`.
* `licensingService.load`: if the company has no subscription and the caller is not the Super Admin (who can
  only view), it calls `store.ensureSubscription` before reading the snapshot. A failure is logged and never
  blocks the read.
* `scripts/backfill.js`: `COMPANY_SQL` and `writePlan` are pulled out and exported. Behaviour is unchanged
  (the existing backfill tests pass).
* `patch_dist.py` (HELPERS) and `apply-licensing.sh` (HELPERS) now install and check `ensureSubscription.js`.
* To install: `bash server/services-104/licensing/apply-licensing.sh` (a dry run on a copy, all tests), then `--apply`
  in a change window. That needs the owner's yes; it is not part of this change.

## 5. What is verified (29 Oct 2026, locally)

* `eslint src/pages/signup-licensing src/lib/licensing`: clean.
* Unit tests (esbuild bundle + `node --test`, `src/lib/licensing/*.test.ts`): 97/97. The new
  `signup-live.test.ts` checks:
  * that every body equals the `/get-started` helper's output (account check, OTP send and verify, tax quote,
    sign-up with `otp`, resume);
  * the trial rule (1 seat, monthly, no payment when no card is needed);
  * the seat cap;
  * how the answers are read (declined and kept, 3-D Secure, created) and the error wording;
  * that `live.tsx` uses no simulated helper and `index.tsx` never imports the preview steps statically.
* Kit tests (`node --test server/services-104/licensing/test/*.test.cjs`): 107 pass, 5 skipped (they need a
  database), 0 fail. The new `ensure-subscription.test.cjs` covers:
  * the decision is identical to `planFor`;
  * a paid sign-up becomes 1 owner seat + paid seats, all on the plan, and the snapshot already carries the subscription;
  * a second load writes nothing;
  * a trial becomes a trial ending on the expiry date; yearly stays yearly;
  * report-only cases are left untouched;
  * the Super Admin never writes, and an existing subscription is never touched;
  * a failing ensure still returns the snapshot;
  * the DB path: lock, re-check, writes inside one transaction, nothing when not needed;
  * the installer lists the new file.
* A targeted `tsc` on the new files: no errors. The full `tsc -b` and the core suite were not run here
  (the coordinator runs them).
* Production `vite build` into a scratch folder: none of the preview strings are present (section 1).
* Preview harness (`licensing-preview.html`, Playwright 1.55 in Docker): the demo flow runs through details,
  code, company, plan (4 seats, $128.00) and payment with no page errors.

## 6. What only the owner can verify (real e-mail, captcha, card)

Use a build with `VITE_LICENSING_ENABLED=1`. Stripe must be in **test** mode for the organisation (`stripe_publish_key`
must not be empty, or the card form is blank). Use an e-mail address you can read and a mobile number no account
already uses.

1. Open `/pricing` and choose a plan. Or go straight to `/sign-up/licensing?planId=<plan uuid>`
   (add `&isTrial=true` for a trial).
2. **Your details**: enter first name, last name and work e-mail, complete the human check, then press
   **Send me a code**.
   * Check that the e-mail arrives.
   * Type the 6 digits and press **Verify**. "Verified: …" should appear. Press **Continue**.
   * Also try a wrong code: the server's message should show.
   * Also try an e-mail that already has an account: "This email already has an account" with Log in should show.
3. **Company**: enter company name, mobile, street, state, city, postal code and time zone, then press
   **Continue**. A company name or mobile already in use should show the "already" message.
4. **Plan**:
   * Pick a plan, Monthly or Annual, and e.g. 3 seats.
   * Check that the prices match the super-admin plan record.
   * Check that a sales-led plan only offers Talk to sales.
5. **Payment** (paid):
   * The total should be the server's own figure (no tax expected).
   * Tick the confirmation box and enter card **4242 4242 4242 4242**, any future date, any CVC, any postcode.
     Press **Pay $…**.
   * Also try card **4000 0000 0000 0002**: the bank's decline should show, the account is kept, and paying
     again with 4242 should finish it (resume-payment).
   * Also try card **4000 0027 6000 3184** (3-D Secure): approve, and you should move on to Setting up.
     Fail it, and the payment-failed pop-up should open.
6. **Payment** (trial, `&isTrial=true` on a plan with `trial_period > 0`):
   * The heading should be "Start your free trial", with $0.00 today and 1 seat.
   * Enter 4242… and press **Start free trial**. If the plan has `trial_requires_card = 'N'`, there is only a
     button and no card form.
7. **Setting up**: the workspace should tick done within about 30 s. Press **Continue**.
8. **Number**: pick a number from stock and press **Finish setup**. You should land on
   `/admin-settings/billing/my-plans`.
   * You are not signed in yet, so the app shows the log-in page. Log in with the e-mailed details, then open
     **Billing > My plans**.
   * It should show the plan, the cycle, the renewal date or trial end, and N seats with the owner's seat assigned.
   * The sign-in page does not return to My plans by itself; open it from the menu.
9. Read-only checks in the database, for the new `company_uuid`:
   * `companies` (plan columns, `licenses` = N);
   * `users` (1 ADMIN);
   * `company_licenses` (N rows on the plan after step 8);
   * `cards` (`is_primary = 1`);
   * `licensing_subscriptions` (1 row: cycle, renewal_date = plan_expiration_date, state active or trial);
   * the bought number.

## 7. Deliberately different from the preview, and open points

* Google sign-in is not offered on the real page. `/get-started` keeps it.
* The cross-device sign-up draft (`PUT /api/signup/draft`) is not written. A reload starts again at step 1.
  An unpaid account found at verification is handed to `/get-started`, which resumes it.
* There is no "Company size" question and no promo code box: neither has a server field in the existing sign-up.
* The trial is 1 seat, monthly. That is the server's sign-up rule; more seats are bought after log-in under Billing.
* Tax: the owner's decision is "no tax". Whatever `calculate-tax` returns is what is charged and shown. A tax row
  appears only when it is above 0.
* After Finish the owner is not signed in. The sign-up never signs anyone in; the credentials are e-mailed.
