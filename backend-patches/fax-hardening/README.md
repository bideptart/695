# Fax backend hardening

## HOST MOVED, AND THE NEW ONE LOST THESE PATCHES (28 Sep 2026)

The API no longer runs on `104.194.8.181`. That box is gone - SSH to it answers
"Permission denied (publickey)". Production `default-api` is now on
`104.131.68.96`, ssh alias `mcm-backend-new`, still at
`/var/www/prod/default-api`, still pm2 `default-api`, behind
`api2.mycountrymobile.com` -> nginx -> `127.0.0.1:3000`.

The rebuild that came with the move (dist files dated 25-26 Sep) **dropped every
fax patch that had been applied to the old box**:

| Patch | Was | Now on 104.131.68.96 |
|---|---|---|
| `did-purchase-failure-email` (05) | applied to 181, 19 Sep | **GONE** - failed purchases are socket-only again, which is the whole of the originally reported bug |
| `fax-coverage-p1` | applied to 181 | **GONE** at the code level. The `fax_number_coverage` TABLE survived; nothing reads it |
| webhook signature (02/03) | never applied | never applied |
| sender ownership (01) | never applied | never applied |

The DATABASE came across intact: the `fax` addon_catalogue row, the US package
(`{"cost": 10, "setupFee": 0.79}`), 217 active FAX rate rows and 22 plans with a
fax rate card are all present.

Every md5 guard in this directory was re-cut against the new host on 28 Sep. The
anchors themselves all still match exactly once, so only the guards moved.

The lesson this directory keeps re-learning: a dist patch does not survive a
rebuild or a host move. Anything applied here has to be re-applied, and the only
reason it was noticed this time is that somebody asked why 181 was unreachable.

A review of the fax flow across `default-api` and `sms-api`, and the fixes for
what it found. Written 18 Sep 2026.

## Read this before applying anything

**The source tree is behind production.** `fax-coverage-p1` patched
`FaxController.js` in the deployed `dist` on 104.194.8.181 and was never merged
back: `/root/UCAAS/backend-source/.../default-api/src` contains **zero**
occurrences of `fax_number_coverage`. Deploying a build of that source would
silently revert the coverage fix and put the 31 dead country/type combinations
back on the shelf.

That is the same trap `sms-api-fax/README.md` records for sms-api, where the
whole fax module exists only in the running bundle.

So the changes here are **diffs, not replacement files**. A diff fails loudly on
a source that has moved; a replacement file overwrites it silently. Reconcile
`fax-coverage-p1` into the source before building anything from it.

**What could not be done from this box:** SSH to 104.194.8.181 was blocked, so
nothing here has been run against production, no `dist` md5 guard could be
computed, and the live `did_numbers` schema could not be inspected. Every patch
is verified only as far as "applies cleanly to the source tree and its logic is
unit-tested here". Treat the observe-mode rollout in §2 as the safety net that
substitutes for the verification that could not happen.

## CORRECTION after live inspection (19 Sep 2026, via SSH to 104.194.8.181)

Everything above was written from the TypeScript source tree. With access to the
running box, two of its assumptions are wrong and must be read first.

**1. There is no `src/` on the server.** `/var/www/prod/default-api` ships
compiled `dist/` only. So patches `01`, `02`, `03` and `05` — all written against
source — **cannot be applied there as they stand.** They have to be re-cut
against the compiled files, the way `fax-coverage-p1` and `signup-v2` do it:
edit `dist/**/*.js` directly, guard on an md5, back up beside the file. The dist
is readable `tsc` output, not minified, so this is workable.

**2. `05` is largely redundant, and the real gap is narrower than described.**
The deployed `PaymentController.js` ALREADY calls
`sendDidPurchaseFailureSocketNotification` in the failure path — the live code is
ahead of the source tree we hold. But that function sets:

    email_notification: null,
    socket_notification: { ... status: "failed" ... }

**Socket only.** The customer is told if and only if they still have the tab
open — and the checkout closes the modal on "success", so they usually do not.
That is the whole of the reported bug: the notification exists and cannot reach
anybody who walked away.

So the remaining backend fix is ONE thing: give that function an
`email_notification` as well. It is a small dist patch.

**RESOLVED 19 Sep, applied.** The blocker was thought to be a missing mail
template. It was not: `template: false` with a raw HTML body is supported and is
already how inbound-SMS, missed-call and voicemail mail is sent
(`dist/helpers/personNotify.js`, line 248, which builds exactly
`{ subject, body: html, template: false }`). No new template was needed.

`apply-failure-email.sh` in this directory is the dist patch: md5-guarded on
`1887f93fc0ddb45b6914d773214bd913`, idempotent (it no-ops if its marker is
present), backs the file up beside itself, and restores the backup if the result
fails `node --check`. Applied to 104.194.8.181 at 07:16 UTC on 19 Sep;
`pm2 restart default-api` done, API verified answering, no errors in the log.
Status: TESTED + DEPLOYED, **not CONFIRMED** - a real failed purchase has not
been observed end to end, because forcing one on production was not worth it.

Rollback is printed by the script and is one `cp` plus a restart.

**Superseded note - what the blocker looked like before it was resolved.**

**Blocked on a fact we do not have.** Every `email_notification` in this codebase
uses `template: true` with a named template (`BUY_DID_NOTIFICATION`,
`MISSED_CALL_NOTIFICATION`, …) resolved by a remote service
(`template_folder: 'UCAAS'`). No template table was reachable from the server.
Inventing a name would send nothing while looking like a fix, so it was not
done. Needed from whoever owns the mail service: **the template name for a
failed purchase, or confirmation that `template: false` with a plain body is
honoured.** With that, this is a ten-line patch.

**3. `fax-coverage-p1` was never applied.** Live
`dist/controllers/FaxController.js` md5 is `360af3efa638e816da1d7da5618f1477` —
the PRE-patch hash its own installer guards against. The 31 dead country/type
combinations are still live server-side. The front end now restricts fax to US
local (`src/lib/fax-offer.ts`), which sidesteps it, but it is not fixed
underneath.

**4. Front-end mitigation shipped 19 Sep** (`index-CiRnTv4v.js`): a paid-for
number appears in Numbers immediately as "Setting up", survives reload, becomes
"Taking longer than usual" after ten minutes, and removes itself when the real
number arrives. Status: TESTED + DEPLOYED, **not CONFIRMED** — self-verified,
which per `docs/WORKING-AGREEMENT.md` does not count.

## What was found

Reviewed: `default-api/src/controllers/FaxController.ts`, `routers/faxRoute.ts`,
`validators/FaxValidator.ts`, the `Stripe/PaymentController.ts` completion path,
and the recovered production sms-api module in `../sms-api-fax/recovered/`.

Three things were checked and found **already correct** - they are listed so
nobody re-audits them:

* **Refunds are idempotent.** `FaxRepository.handleFaxWebhook` flips
  `usage_webhook_fulfilled` with an atomic `findOneAndUpdate` guarded by
  `{ $ne: true }`, so a replayed webhook refunds nothing a second time.
* **Fax history is tenant-isolated** by database, not by a `WHERE` clause
  (`getTenantDBFromUser`), so one company cannot read another's faxes.
* **Rates fail closed.** `getFaxRate` throws a clear 422 when no rate card or no
  active rate matches, rather than billing zero.

### 1. Anyone could send a fax from any number  (fixed, `01`)

`sendFax` looks up `senderDid` scoped to the caller's company, then uses it for
one thing only:

    if (senderDid && receiverDid && senderDid.company_uuid === receiverDid.company_uuid)

When the caller does not own `from`, `senderDid` is null and that test is simply
skipped. Nothing else ever reads it. The composer's From dropdown was the only
thing deciding whose number appeared on the fax, and a dropdown is not an
access control - the endpoint takes whatever `from` it is given.

Impact: caller-ID spoofing on a medium where sender identity is the point, and
where US rules require the sender's identity in the fax header. The charge lands
on the spoofer's own account, so nothing looks wrong in billing.

Fix: reject a `from` the company does not own (403), and reject one that is not
fax-enabled (422) before any usage is reserved.

Deliberately **company-level, not user-level**: the frontend offers only numbers
assigned to the signed-in user, but enforcing that server-side would lock out
admins and any integration sending from a shared company number. If you want the
stricter rule, add `user_uuid` to the same `where` - it is a one-line change,
and it will break those callers.

### 2. The fax webhooks authenticated nothing  (fixed, `02` + `03`)

    faxRoute.post("/webhook/inbound", catchErrors(fax.handleInboundFaxWebhook));
    faxRoute.post("/webhook/failover", catchErrors(fax.handleFaxFailoverWebhook));

No `auth` - correctly, Telnyx has no session - and no signature check either.
Anything that could reach the URL could:

* write a forged inbound fax into a tenant's history, with an attacker-chosen
  sender and an attacker-chosen media URL that users are invited to open;
* forge a delivery receipt, or fail a fax that was delivered, which refunds it
  (once - see the idempotency note above);
* write an unbounded row into `webhooks` per request, unauthenticated.

The money webhook next door already does this properly -
`stripe.webhooks.constructEvent`, with the secret per organisation. Fax is the
webhook that moves fax status and triggers refunds, and it checked nothing.

Fix: Ed25519 signature verification against the Telnyx account public key, with
a 5-minute timestamp window, in `helpers/TelnyxWebhookVerifier.ts` and the
`middlewares/TelnyxWebhookAuth.ts` gate.

`03` is what makes it possible: only `/api/payment/webhook/payment-status` kept
a raw body, and it keeps it as a Buffer in `req.body`, which the fax handlers
cannot read. The patch adds a third parser mode that yields the parsed object
*and* the signed bytes. Re-serialising the parsed body instead does not work -
key order, whitespace and unicode escaping all differ from what was signed - and
there is a test asserting exactly that.

### 3. Two people can buy the same fax number  (documented, `04`, NOT applied)

Check-then-act in `buyFaxDidNumber` with several awaits in between, and
`did_number` is not declared unique. The loser of the race is charged for a
number Telnyx will only sell once. See `04-did-number-unique.sql` - it is three
steps, and the first two are questions to answer before the third is run.

Not applied here because it needs the live schema, which this box cannot reach,
and because a blanket unique index also forbids re-selling a released number. If
numbers are re-sold after release, take an application-level lock on
`did_number` for the duration of the purchase instead.

### 5. A failed purchase told the customer nothing  (fixed, `05`)

Reported 19 Sep: *"I tried to purchase a FAX number, system shown the purchase
successful, but the number never appeared in number inventory."*

Reproduced from the code, not guessed. `POST /api/fax/buy-did-numbers` does not
buy a number. It authorizes a card with Stripe **manual capture** and returns
`did_status: "processing"` with "Payment authorized successfully. Fax DID
purchase is being processed." The number is ordered from Telnyx afterwards, by
the payment webhook (`handleManualCaptureDidPurchase`).

When that later step fails, the backend does the careful thing and then stops
one step short:

* rolls the order back,
* cancels the authorization, so the customer is genuinely **not charged**,
* writes the reason to `did_manual_capture_status` / `did_manual_capture_error`
  on the payment intent,
* `console.error`s it,
* and **notifies nobody**. There is an email on success and none on failure.

So the last thing the customer ever hears is "successful". Their symptom is the
designed behaviour of the failure path.

`05` adds `sendDidPurchaseFailureNotification`, the counterpart to the success
notification that already existed, over the same email + socket channels. It
says explicitly that the card was not charged, because "payment failed" reads as
money taken when the authorization has just been cancelled.

**Diagnosing a specific report.** The reason is on the payment intent:

    did_manual_capture_status   provisioned | captured | failed
    did_manual_capture_error    the failure text

and the server log carries
`Manual-capture DID provisioning failed for payment_intent <id>`. If the status
is `failed`, the customer was not charged and the number was never ordered.

**Front-end half, already shipped** (19 Sep, `lib/fax-provisioning-watch.ts`):
checkout no longer reports a purchase it has not observed. It states that the
payment was authorized and the number is being set up, then watches the numbers
list and reports what actually happened - `arrived`, or `unconfirmed` with what
to do next. Unconfirmed is never reported as failed: the browser cannot see the
webhook, and calling a slow order a broken one is the same error reversed.

### 4. Still open, not addressed

* **Any user in a company can read any fax thread in it.** `faxList` matches on
  `filters.faxMessageId`, which is just `from_to` - guessable from two numbers.
  The number list is scoped per user (`faxAssignedNumberList` filters
  `user_uuid`) so the UI implies a privacy the data layer does not enforce.
  Decide which is right before changing either.
* **No rate limit on `fax/send`.** `AppRateLimit` exists and is not applied.
  Each call costs real money, so this is worth a bucket.
* **The Telnyx reservation is never released** when checkout is abandoned. They
  expire on their own, so this is untidy rather than broken.

## Applying

    cd <default-api source>
    git apply --check backend-patches/fax-hardening/01-sender-ownership.patch   # dry run first
    git apply backend-patches/fax-hardening/01-sender-ownership.patch
    git apply backend-patches/fax-hardening/02-webhook-signature.patch
    git apply backend-patches/fax-hardening/03-raw-body-capture.patch
    cp backend-patches/fax-hardening/default-api/src/helpers/TelnyxWebhookVerifier.ts src/helpers/
    cp backend-patches/fax-hardening/default-api/src/middlewares/TelnyxWebhookAuth.ts src/middlewares/

All three dry-run clean against the source tree as of 18 Sep 2026
(`FaxController.ts` md5 `a1206ba44a545cd9fbd62e96cf05c359`, `faxRoute.ts`
`942a706b7e36a54321960e62bc446118`). If `--check` fails, the source has moved -
read the conflict, do not force.

### Configuration

Add the account's Ed25519 public key to the same `telnyx_details` blob that
already holds `telnyx_api_key` and `telnyx_fax_connection_id`:

    "telnyx_public_key": "<base64 from the Telnyx portal>"

`ITelnyxDetails` in `models/Admin/Organisation.ts` should gain the field.

### Rollout - the part that is not optional

`TELNYX_WEBHOOK_MODE` defaults to `observe`: signatures are verified and the
verdict logged, and **the request is allowed through either way**. Deploying
therefore changes no behaviour and cannot black out inbound fax because of a
missing key.

    [telnyx-webhook] unverified (missing_public_key) mode=observe path=/webhook/inbound

Watch that log. A steady run of verified webhooks proves the key and the raw
body are both wired. Then, and only then:

    TELNYX_WEBHOOK_MODE=enforce

**Until that is set, the endpoint is still open.** This patch is not finished on
the day it ships.

## Rollback

    git apply -R backend-patches/fax-hardening/0{1,2,3}-*.patch
    pm2 restart default-api

Or simply unset `TELNYX_WEBHOOK_MODE` to return the webhooks to observe mode
without reverting code.

## Tests

The signature verifier is unit-tested with real Ed25519 keypairs -
`tests/telnyx-webhook-verifier-test.cjs` in the frontend repo, 18 assertions,
covering the forged-body, wrong-key, replayed-timestamp and
re-serialised-body cases, and that every missing or malformed input fails
closed rather than throwing.

    npx esbuild backend-patches/fax-hardening/default-api/src/helpers/TelnyxWebhookVerifier.ts \
      --bundle --platform=node --format=cjs --outfile=tests/telnyx-webhook-verifier.build.cjs
    node tests/telnyx-webhook-verifier-test.cjs

The controller and route changes have **no** test here - this repo cannot run
the backend, which has no `node_modules` on this box. They are reviewed changes,
not verified ones.
