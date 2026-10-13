# Moving a 695 server's payments to Stripe TEST mode (and back)

These are the steps used on 695.mycountrymobile.com on 9–13 Oct 2026. Use them on any server running the same default-api (Node, `dist/` build, pm2, MySQL).

Every step either changes nothing, or keeps an undo first. Run the steps **in order**, on the server itself, as root.

## What is in this kit

```
STRIPE-TEST-CONVERSION.md                      this runbook
apply-payment-handler-bind.sh                  patch 1: failed payments show Stripe's real reason
payment-handler-bind/                          its patcher and test
apply-payment-customer-after-save.sh           patch 2: a first purchase charges the new customer
payment-customer-after-save/                   its patcher and tests
stripe-test-setup/stripe-key-check.cjs         read-only: which keys are stored, which Stripe account and mode
stripe-test-setup/stripe-test-setup.cjs        read-only: keys file vs stored, webhook endpoints, customers
stripe-test-setup/stripe-test-webhook.cjs      creates the TEST webhook and stores its signing secret
stripe-test-setup/stripe-test-all-companies.cjs clears saved customers missing from the test account
stripe-test-setup/stripe-clear-customer.cjs    the same, for one company
```

## Before you start

- **default-api** is in `/var/www/prod/default-api` (otherwise set `DEFAULT_API_DIR=<path>` for the two `apply-*.sh`), and runs under pm2 as `default-api`.
- `node`, `python3`, `curl` and `pm2` are on the server.
- The `.cjs` scripts are always run **from the default-api folder**. They use its `.env` (DB_* and CRYPTO_SECRET) and its `node_modules` (mysql2, stripe, dotenv).
- **Facts that matter:**
  - Stripe keys are **not** in any `.env`. They live in the database, table `website_settings`, one row per organisation (site), edited in super-admin → Organisations → ⋮ → **Update Stripe Details**.
  - Every company uses the keys of its organisation (`companies.website_uuid`).
  - Each company also stores a Stripe customer (`companies.stripe_token`). That customer exists in one Stripe account and mode only.
- **Who is affected:** while the server is in test mode, real customers cannot pay with their live cards. That includes the auto top-up (every 2 minutes) and the extra-storage renewal (daily). Live webhooks are rejected too. Do this on staging, or keep test mode short.

Unpack the kit, for example into `/root/stripe-test-kit`. The commands below use that path:

```bash
mkdir -p /root/stripe-test-kit && tar -xzf stripe-test-kit.tgz -C /root/stripe-test-kit
```

```bash
sha256sum -c /root/stripe-test-kit/SHA256SUMS
```

## Step 1 — Find the organisation's id

Use the site's own address in place of `<site>` and `<api-host>`:

```bash
curl -s -X POST https://<api-host>/api/admin/organisation/get-meta-data -H 'Content-Type: application/json' -d '{"domain":"https://<site>"}' | python3 -c "import sys,json; r=json.load(sys.stdin)['data']['result']; print(r['uuid'], r['sub_domain'])"
```

That uuid is `<ORG>` below. (On 695 it is `a894b6f1-9b23-48e7-b3be-36297753d991`.)

## Step 2 — Get a matching pair of TEST keys

1. In the Stripe dashboard (dashboard.stripe.com), use the account switcher (top left) to pick the account. Turn **Test mode** on, or open its **Sandbox**. An orange Test/Sandbox banner shows.
2. Open **Developers → API keys**.
3. Copy:
   - the **Publishable key** (`pk_test_…`);
   - the **Secret key** (`sk_test_…`), using **Reveal test key**.

Both must come from **this same page**. They start with the same characters after `pk_test_` / `sk_test_`, e.g. `pk_test_51ABC…` and `sk_test_51ABC…`.

Never use an `sk_live_` key here. Never paste any secret key into a chat or a ticket. If one was exposed, **roll** it (API keys → ⋯ → Roll key).

## Step 3 — Save the keys

In super-admin → **Organisations** → the site's row → **⋮ → Update Stripe Details**:

| Field | Value |
|---|---|
| Stripe Account Name | any label, e.g. `Test sandbox` (not a URL) |
| Stripe Publish Key | `pk_test_…` |
| Stripe Secret Key | `sk_test_…` |
| Stripe Webhook Secret | anything starting `whsec_` for now; step 6 replaces it |

The save needs **all three keys** every time. A blank key field makes the API refuse the whole save. Wait for the green "Stripe details saved successfully". Clear each box before pasting, because browsers refill old values.

If the Organisations menu has no "Update Stripe Details", the same panel is at `https://<admin-site>/upsert-organisation-setting` → row → ⋮.

## Step 4 — Check the keys (read-only)

```bash
cd /var/www/prod/default-api && node /root/stripe-test-kit/stripe-test-setup/stripe-key-check.cjs <ORG>
```

You must see:

```
publishable field : pk_test | account part 51ABC…
secret field      : sk_test | account part 51ABC…
Stripe says secret key belongs to: acct_1ABC… | mode test
publishable and secret same account: YES
publishable and secret same mode   : YES
```

If the result is anything else, do not go on; fix step 3. The common faults:
- `sk_live`: a live key was saved;
- `pk_test` in the secret field: the publishable key was pasted twice;
- `a web address`: a URL was pasted into a key field;
- the two account parts differ: the keys come from two different accounts or sandboxes.

## Step 5 — Install the two patches (each one: test first, then apply)

**Patch 1 — failed payments say why.** Without it, a failed plan renewal, top-up, charge or trial upgrade answers "Cannot read properties of undefined (reading 'ingestPaymentFailureAlert')".

```bash
bash /root/stripe-test-kit/apply-payment-handler-bind.sh
```

```bash
bash /root/stripe-test-kit/apply-payment-handler-bind.sh --apply
```

**Patch 2 — a first purchase charges the new customer.** Without it, buying an add-on or licences with a new card fails with "You passed an empty string for 'customer'" whenever the company has no Stripe customer yet. After step 7 that is every company.

```bash
bash /root/stripe-test-kit/apply-payment-customer-after-save.sh
```

```bash
bash /root/stripe-test-kit/apply-payment-customer-after-save.sh --apply
```

**How these patches behave:**
- The run without `--apply` patches a **copy**, reproduces the fault on it, proves the fix, and changes nothing live.
- `--apply` keeps the originals (`*.bak-paybind-<time>`, `*.bak-paycust-<time>`) and restarts default-api (a few seconds; nobody is signed out). If the API does not come back, it puts the originals back by itself.
- The last line prints the undo command.
- **"not what this patch was cut for"** means this server's default-api differs from 695's. Nothing was changed. Send the output to whoever maintains the patch.
- Re-run both after any rebuild of default-api.

## Step 6 — Create the TEST webhook and store its secret

```bash
cd /var/www/prod/default-api && node /root/stripe-test-kit/stripe-test-setup/stripe-test-webhook.cjs <ORG>
```

What it does:
- It creates, in the test account, the endpoint `https://695api.mycountrymobile.com/api/payment/webhook/payment-status` with the 12 events 695 handles.
- It stores the endpoint's `whsec_` encrypted, as super-admin would.
- It keeps the previous value in `/root/stripe-webhook-secret.undo-<time>`.
- It refuses if the stored key is not a test key, or if an endpoint for that URL already exists. Stripe shows a secret only when an endpoint is created; in that case delete the old endpoint in the dashboard, or copy its signing secret into super-admin by hand.

**On a server other than 695, give it that server's API address**, or Stripe will send the events to 695:

```bash
cd /var/www/prod/default-api && WEBHOOK_URL=https://<api-host>/api/payment/webhook/payment-status node /root/stripe-test-kit/stripe-test-setup/stripe-test-webhook.cjs <ORG>
```

The 12 events: `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.amount_capturable_updated`, `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`, `charge.dispute.funds_withdrawn`, `charge.dispute.funds_reinstated`.

## Step 7 — Move every company onto the test account

Preview first (changes nothing):

```bash
cd /var/www/prod/default-api && node /root/stripe-test-kit/stripe-test-setup/stripe-test-all-companies.cjs <ORG> --dry-run
```

Then do it:

```bash
cd /var/www/prod/default-api && node /root/stripe-test-kit/stripe-test-setup/stripe-test-all-companies.cjs <ORG>
```

What it does:
- It refuses unless the stored key is a test key.
- It clears only saved customers that do not exist in the test account.
- **Before changing anything** it writes the undo file `/root/stripe-customers.undo-all-<time>.sql`, which holds every original customer id. **Keep that file**: it is how the live customers come back.
- It changes all rows in one transaction, so either all change or none do.
- Each company gets a new test customer on its first card.

For a single company only, use `stripe-clear-customer.cjs <ORG> <COMPANY_UUID>` instead.

## Step 8 — Verify

Read-only:

```bash
cd /var/www/prod/default-api && node /root/stripe-test-kit/stripe-test-setup/stripe-test-setup.cjs <ORG> <ANY_COMPANY_UUID>
```

You must see:
- `publishable key accepted by Stripe: YES`;
- one webhook endpoint, `enabled`, with your API URL and 12 events;
- `companies whose saved customer exists in this test account: 0 of 0`.

(`file keys == stored keys` only means something when `/root/stripe-test-keys.txt` exists. Ignore it otherwise.)

Then in the portal:
1. Hard reload (Ctrl+Shift+R).
2. Add a card or buy something with `4242 4242 4242 4242`, any future date and any CVC.
3. In Stripe → Developers → Webhooks → the endpoint, the event deliveries must show **200**.
4. The payment appears in the portal's billing history.

Other test cards: `4000 0000 0000 0002` is always declined, and `4000 0025 0000 3155` asks for 3-D Secure.

## Step 9 — Clean up

```bash
rm -f /root/stripe-test-keys.txt
```

Keep the `/root/stripe-customers.undo-*.sql` and `/root/stripe-webhook-secret.undo-*` files until the server is back on live. They are readable by root only.

## Going back to LIVE

1. In Stripe, **live** mode → Developers → API keys: copy `pk_live_…` and `sk_live_…` (if the secret can't be revealed, **Roll key** and copy the new one). In Developers → Webhooks, add the same endpoint URL with the same 12 events in **live** mode, and copy its `whsec_…`.
2. Save all four in super-admin → Update Stripe Details. Check with `stripe-key-check.cjs <ORG>`: it must show `pk_live`, `sk_live`, the same account, and `mode live`.
3. Put the live customers back, using the file name step 7 printed. Credentials are DB_USER / DB_PASSWORD from default-api's `.env`.

```bash
mysql -u <DB_USER> -p <DB_NAME> < /root/stripe-customers.undo-all-<time>.sql
```

4. Test one real small payment. Then remove the test webhook endpoint in the Stripe dashboard (test mode).

The two patches stay. They are correct in live mode too.

## Undoing the patches (only if needed)

Each `--apply` printed its own undo line, of the form:

```bash
python3 /root/stripe-test-kit/payment-customer-after-save/patch_dist.py /var/www/prod/default-api/dist --restore <time> && pm2 restart default-api
```

```bash
python3 /root/stripe-test-kit/payment-handler-bind/patch_dist.py /var/www/prod/default-api/dist --restore <time> && pm2 restart default-api
```

Undo in the reverse of the order you applied: patch 2 first, then patch 1.

## Known limits (fixed by the planned per-organisation test/live switch)

- There is one key set per organisation, so a site is either test or live, and moving between them is the manual procedure above.
- `GET /api/user/cards` and the CRM card list still call Stripe with an empty customer for a company that has none. The 695 portal does not use them.
