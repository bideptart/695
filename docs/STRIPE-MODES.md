# Stripe test / live modes, per organisation

Status: design, 9 Oct 2026. Approved scope: the full feature, per organisation (owner's choice of 9 Oct).

## Why

On 9 Oct 2026, 695 could not take any card payment, for two reasons:

- The organisation's Stripe publishable key had been emptied. It happened outside the API, between 12:24 and 13:58 UTC on 7 Oct.
- After that, keys were saved that do not belong together:
  - `pk_test` from account `…RklY3Q2XgrENoi`;
  - `sk_live` from account `acct_1GQYprGlzkjp8EJS`;
  - a web address in the webhook field.

  The API accepted all of it, because it checks nothing beyond "not empty". Every card add then failed with "No such PaymentMethod".

There is also one key set per organisation and no idea of a mode. Moving between test and live today means overwriting the live keys, which:

- breaks every saved customer and card;
- makes live webhooks fail their signature check;
- loses any payment still in flight.

## What Stripe gives us

- Test and live are separate worlds. Customers (`cus_`), payment methods (`pm_`), payment intents (`pi_`), webhooks and disputes made in one mode do not exist in the other. The same is true between different accounts or sandboxes.
- A key pair belongs together when the publishable and the secret key share the same mode and the same account part:
  - publishable: `pk_<mode>_5<account>…`
  - secret: `sk_<mode>_5<account>…` (or a restricted key `rk_<mode>_5<account>…`)
- `GET /v1/account` with the secret key returns `acct_1<account>…`. That confirms the account.
- One webhook URL can be registered in both modes. Stripe then signs test events with the test endpoint's `whsec_` and live events with the live endpoint's `whsec_`. Every event carries `livemode`.

## The design

### One webhook URL for both modes

Use `https://695api.mycountrymobile.com/api/payment/webhook/payment-status`. Register it once in the Stripe test sandbox and once in the live account, with the same events (listed at the end).

The server keeps both signing secrets per organisation. For each event it:

1. works out the company, as it does today, and from it the organisation;
2. checks the signature against the test secret and the live secret. The one that verifies tells the mode, and `event.livemode` must agree, otherwise the event is refused with 400;
3. handles the event **with the keys of that event's mode**. A live payment that finishes after the organisation was switched to test is still recorded, and its follow-up calls go to the live account.

How point 3 works: the handler runs inside an `AsyncLocalStorage` context `{ stripeMode }`. `CommonHelper.getStripeDetails` returns that mode's key set when the context is present, and the active set otherwise. No other call site changes.

### Storage (additive only; nothing renamed or dropped)

`website_settings`:

- `stripe_mode` VARCHAR(4), `test` | `live` | NULL. NULL means "not set yet", and the mode is then read from the active publishable key.
- `stripe_test_keys` TEXT and `stripe_live_keys` TEXT. Each holds the encrypted JSON `{ account_name, publish_key, secret_key, webhook_secret, account_id, verified_at, verified_by }`.
- The existing four columns (`stripe_account_name`, `stripe_publish_key`, `stripe_secret_key`, `stripe_webhook_secret`) stay as the **active** set. More than 40 call sites read them through `getStripeDetails`, and they keep working untouched.

`companies`: `stripe_customer_test` and `stripe_customer_live`, each VARCHAR(100). `stripe_token` stays the active mode's customer.

`cards`: `stripe_mode` VARCHAR(4). Existing rows are backfilled from the mode of the organisation's current publishable key. Card lists and "primary card" picks only use cards of the active mode. Those are the card list, auto top-up, plan, DID and storage renewals, and add-on renewal.

`stripe_mode_audit` (new table): `uuid`, `org_uuid`, `action` (`keys.saved` | `mode.switched` | `switch.refused`), `mode`, `account_id`, `key_last4`, `from_mode`, `to_mode`, `admin_uuid`, `admin_email`, `reason`, `client_ip`, `created_at`. **No key value is ever written to it.**

### Saving keys (super admin)

`POST /api/admin/organisation/stripe-keys` takes `{ uuid, mode, account_name, publish_key, secret_key, webhook_secret }`.

It refuses, saying exactly why, when:

- a prefix is wrong for the mode (`pk_<mode>_`, `sk_<mode>_` or `rk_<mode>_`, `whsec_`);
- the publishable and secret keys come from different accounts;
- Stripe rejects the secret key, or `GET /v1/account` names a different account;
- Stripe rejects the publishable key (a token call without a card must answer `parameter_missing`, not 401).

It also warns, without refusing, when the account has no webhook endpoint for 695's URL, or when that endpoint is missing events or disabled. It reads this from `webhookEndpoints.list` using the secret key.

When it saves:

- The set is encrypted into `stripe_<mode>_keys`. If that mode is the active one, the four active columns are updated in the same transaction.
- One audit row is written.
- A field left empty keeps its stored value, so the secret need not be re-typed to change the name.

The old `add-stripe-details` goes through the same checks, so mixed pairs can no longer be saved by any route.

### Switching mode (super admin)

`POST /api/admin/organisation/stripe-mode` takes `{ uuid, mode, password, confirm, reason }`.

It requires:

- the super admin's password, checked again;
- `confirm` equal to `LIVE` or `TEST`;
- a reason of at least 10 characters;
- a verified key set for the target mode.

It refuses while money is moving: billing rows pending in the last 30 minutes, manual-capture DID purchases awaiting capture, or any held add-on renewals.

In one transaction it:

- copies the target set into the active columns;
- for every company of the organisation, stores `stripe_token` into `stripe_customer_<from>` and sets `stripe_token = stripe_customer_<to>` (NULL means a new customer is made on first use);
- sets `stripe_mode` and writes the audit row.

Nothing is deleted, so switching back restores the previous customers and cards exactly.

### What the browser sees

- `get-meta-data` adds `stripe_mode` (not secret). The portal shows a **TEST MODE** banner and a "Test card: 4242 4242 4242 4242" hint on payment screens.
- Organisation list/get return, per mode: account ID, last 4 characters of each key, verified time and who verified. The SMTP `password` is no longer returned decrypted (security finding of 9 Oct).

### Compliance

- **PCI DSS SAQ A:** card data only ever goes into Stripe's own card fields. Our servers see `pm_` IDs, never card numbers.
- **Secrets:**
  - encrypted at rest, never sent back to any browser, never logged (the request logger already masks them), never written to the audit table;
  - the mode switch needs the password again, an explicit confirmation and a reason, and every change and refusal is recorded.
- **Webhooks:** the signature is verified per mode and `livemode` must match. Duplicates are already blocked by `payment_webhooks.event_id`.
- **Safety default:** an organisation whose `sub_domain` is a customer-facing production domain shows the TEST MODE banner to every user while in test.

## Delivery, in steps (each one verified, then one command for the owner)

1. **Backend patch `apply-stripe-modes.sh`** (marker `MCM_STRIPE_MODES_V1`). It contains the additive DDL, the key-save checks, the mode-aware `getStripeDetails`, the dual-secret webhook, the switch, the audit, and the masking. It runs report-only first, against a copy, with tests, and `--apply` restores everything by itself if a check fails.
2. **Super-admin:** a Stripe panel with Test and Live tabs, a check result per set, the mode badge on Organisations, and the guarded switch.
3. **Portal:** the TEST MODE banner, and card lists filtered by mode (already done server side).

## Webhook events to enable (both modes)

`payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.amount_capturable_updated`, `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`, `charge.dispute.funds_withdrawn`, `charge.dispute.funds_reinstated`.

---

# Version 2, 14 Oct 2026: the mode is per COMPANY

The owner's decision of 14 Oct 2026 replaces the per-organisation switch above:

> The super admin shall be able to switch the domain to test/live, also select whether new users shall be moved to test or live or existing as well, but for clarity and control we can showcase tags to the companies, as well as a separated well named tab under Settings module, so that the super admin can check and control which companies shall be on test/live.

So:

- **The organisation keeps both key sets** (test and live) and a **default mode**, which is the mode a NEW company starts in.
- **Each company has its own mode.** The super admin sets it company by company, or many at once, from a Settings tab named **Payment mode (Stripe)**. Every company carries a Test or Live tag on the Companies list.
- **Changing the organisation's default** asks one question: new companies only, or existing companies as well.

## What stays the same from version 1

- The key checks on save (prefixes, same account, Stripe's own answer), the encrypted sets, the audit table, the password + typed confirmation + reason for anything that touches live money, and the webhook events list.
- The four existing `website_settings` columns stay. They now always hold the DEFAULT mode's set, so `get-meta-data` (the sign-up page, which has no company yet) and anything not yet mode-aware keep working.

## Storage (additive; nothing renamed or dropped)

| Table | New column | Meaning |
|---|---|---|
| `website_settings` | `stripe_default_mode` VARCHAR(4) | `test`, `live` or NULL (NULL: read the mode from the active publishable key) |
| | `stripe_test_keys`, `stripe_live_keys` TEXT | encrypted JSON `{account_name, publish_key, secret_key, webhook_secret, account_id, saved_at, saved_by}` |
| `companies` | `stripe_mode` VARCHAR(4) | the company's mode; NULL follows the organisation's default |
| | `stripe_customer_test`, `stripe_customer_live` VARCHAR(100) | the customer kept for the mode the company is NOT in |
| `stripe_parked_cards` (new) | same columns as `cards` + `parked_mode`, `parked_at` | cards of the mode the company is not in; `cards` itself is not changed, so its 38 uses read only the company's current cards |
| `stripe_mode_audit` (new) | | every key save, default change and company switch, and every refusal. Never a key value. |

## How a request gets the right keys

`CommonHelper.getStripeDetails(company_uuid, website_uuid)` (24 call sites, plus 38 more through stripeHelper) picks the set by:

1. the mode of the webhook event being handled (see below), if any;
2. else the company's `stripe_mode`;
3. else the organisation's `stripe_default_mode`;

and returns that mode's set. When the organisation has no saved set for that mode yet, it returns the four active columns, but only if they are of that same mode; otherwise it returns nothing, so no request ever uses keys of the other mode. A company uuid now wins over a website uuid: the tax helpers pass both.

## Switching a company

The switch runs in one transaction per company:

- `stripe_token` goes to `stripe_customer_<from>`, and `stripe_customer_<to>` comes back into `stripe_token` (empty: a customer is made on the next payment, as today);
- its cards move to `stripe_parked_cards`, and that mode's parked cards come back;
- `stripe_mode` is set and an audit row is written.

Nothing is deleted. Switching back gives the company exactly the customer and cards it had.

**Refused, with the reason:**

- the target mode has no complete, checked key set;
- Stripe reports a payment of the company's current customer still in progress: a PaymentIntent that is `processing`, `requires_action`, `requires_capture` or `requires_confirmation`, or an open Checkout session. The server's own billing table cannot say this (it records outcomes only), so the switch asks Stripe.

**Warned, before the switch:**

- users with automatic top-up on, whose company has no card in the target mode (the top-up job reports a failure until a card is added);
- extra storage bought, with no card in the target mode (the storage job removes extra storage after its 7-day grace if no card is found).

## The webhook, for both modes

One URL is registered in each Stripe mode, each with its own signing secret, both stored. A small step in front of the handler reads `livemode` from the event and runs the handler with that mode's keys: the signature is checked against that mode's secret, and every Stripe call made while handling the event uses that mode. A test payment that completes after its company moved to live is recorded with the test keys.

**The webhook's customer lookups** (by `stripe_token`) also look in `stripe_customer_test` and `stripe_customer_live`. A write of an event's customer into `stripe_token` for a company now in the other mode goes to `stripe_customer_<event mode>` instead (a model hook), so a late event can never put the wrong mode's customer back.

## What the browser sees

- The back office:
  - Organisations › Stripe settings: both sets, each checked, with setup links, and the default mode with its question.
  - Settings › Payment mode (Stripe): every company with its tag, filters, switch one or many, the warnings, and the history.
  - Companies list: a Test or Live tag per row.
- The customer portal: `GET /api/user/info` adds `company_info.stripe_mode` and the company's own `stripe_publish_key` (never a secret). The portal re-creates Stripe Elements with that key and shows a TEST MODE banner while the company is in test.

## Delivery

1. Fax settings (`apply-org-telnyx.sh`): done first.
2. `apply-stripe-modes.sh` (marker `MCM_STRIPE_MODES_V2`). It adds the columns and tables, then the code. Report-only runs on a copy with tests; `--apply` puts everything back by itself if a check fails. Before switching anything to live, run the go-live checklist: https://docs.stripe.com/get-started/checklist/go-live
3. The back-office screens.
4. The customer portal: the company's own key and the TEST MODE banner.
