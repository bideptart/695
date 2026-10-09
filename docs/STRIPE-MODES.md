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
