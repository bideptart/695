# What each provider webhook actually verifies

Read from the live bytes of `/var/www/prod/default-api/dist` on **104.194.8.181**
(`ssh mcm-api-new`), 21 Sep 2026, read-only. No request was sent to any host.

Status: **TESTED** for the reading; the fixes below are **OPEN**, not built.
This replaces the line "assumed, NOT RUN" in the sweep document for class B.

## Method and its control

For each handler: grep the controller for `createHmac`, `signature`,
`x-hub-signature`, `verifySignature`, `timingSafeEqual`, `appSecret`,
`verify_token`, then read the handler.

**Control:** the same grep over `controllers/AuthController.js` — a file known to
verify things — returns **20**. Over `controllers/SmsController.js` it returns
**0**. So zero is a real absence, not a failed search.

## The table

| Provider / route | File | Verifies today | Can write | Tenant binding |
|---|---|---|---|---|
| **inbound SMS** `POST /api/v1/webhook/sms/inbound-sms` | `SmsController.js:614` `getInboundSms` | **NOTHING** | **Yes — creates an inbound message in a tenant's inbox, and records STOP/START opt-outs** | Derived from the body: `SMS_DST_ADDR` → DID lookup → tenant. The caller chooses the tenant by naming its number. |
| SMS delivery `POST /api/v1/webhook/inbound`, `GET` same | `SmsController.js:980` `saveWebhookResponse` | **NOTHING** | Yes — webhook row + status updates | From the body |
| fax `POST /api/v1/webhook/fax`, `/fax-failover` | `SmsController.js:1089,1105` | **NOTHING** | Yes | From the body |
| fax `POST /api/fax/webhook/{inbound,failover}` | `FaxController.js` | **NOTHING** (grep = 0) | Yes | From the body |
| brand campaign `POST /api/v1/webhook/get-brand-campaign-event` | `SmsController.js:1197` | **NOTHING** | Yes | From the body |
| `POST /api/v1/sms/webhook` | `SmsController.js:1655` | **NOTHING** | Yes | From the body |
| CRM: hubspot, salesforce, zoho, pipedrive, monday, zendesk, ms_teams/outlook | `CRMController.js` | **NOTHING** (grep = 0) | Yes | From the body |
| Meta / Facebook **GET** `/api/omni/webhook/meta` | `MetaWebhook.js:14-33` | **YES** — Meta's documented subscribe handshake: `hub.verify_token` compared against a **per-tenant** `webhookVerifyToken`, else 403 | No (returns the challenge) | `tenantId` / `company_uuid` / `website_uuid` from the query |
| Meta / Facebook **POST** `/api/omni/webhook/meta` | `MetaWebhook.js:34-49` | **NOTHING** — no `X-Hub-Signature-256` check | **No.** The POST branch only `console.log`s the entry counts and returns 200. It writes nothing and calls nothing. | n/a |
| `POST /api/v1/webhook/facebook`, `GET` same | `SmsController.js` `saveWebhookResponse` | **NOTHING** | Yes | From the body |
| payment `POST /api/payment/webhook/payment-status` | `paymentRoute.js` | **NOT READ** — ran out of budget before reading this handler. Treat as unknown, not as safe. | unknown | unknown |
| `POST /api/didw/callback`, `POST /api/identity/did/assign/callback` | `didWRoute.js`, `IdentityRoute.js` | **NOT READ** | unknown | unknown |

## What to fix, and what cannot be fixed here

### P0 — inbound SMS. OPEN, and it needs something the platform does not have.

`POST /api/v1/webhook/sms/inbound-sms` is the one the priority was set on, and
it earns it: anyone who knows or guesses a customer's DID can post a fabricated
inbound text into that customer's inbox, from any sender, with any body — and
because `classifyKeyword` runs before the delivery switch, a forged `STOP` is
recorded as that customer's own opt-out decision (`SmsController.js:629-632`).

**It cannot be fixed the way the others can.** There is no provider secret in
config for this route: `grep -oE "^[A-Z0-9_]*(SMS|SMPP|PROVIDER)[A-Z0-9_]*"`
over `/var/www/prod/default-api/.env` finds no signing key, and the handler
names no provider. So **inventing a scheme is exactly what must not happen.**

**What the owner must obtain or decide — one of these, in preference order:**

1. **Ask the SMS provider for their webhook signing scheme** (most carriers have
   one: an HMAC header, or a shared secret in a header). Once the key exists in
   config, verification is the same shape as the Meta GET already in the file.
2. **If the provider cannot sign:** move the route to an unguessable per-tenant
   URL (`/api/v1/webhook/sms/inbound-sms/<opaque-token>`) and add the provider's
   published source ranges to an nginx allowlist — the same mechanism
   `ucaas-lb.conf:291` already uses to 403 `purchase-did`. This needs the
   provider's IP ranges, which the owner must get from them.
3. **Neither available:** accept the risk explicitly and write it on the board.

Until one of those, this row stays **OPEN**. It is not closed and must not be
described as closed.

### P1 — the CRM and fax webhooks

All verify nothing. Each of those providers **does** publish a signing scheme
(HubSpot `X-HubSpot-Signature-v3`, Zoho and Pipedrive shared secrets, and so
on), but **no secret for any of them exists in default-api's config today**
(`grep` over `.env` for `HUBSPOT|SALESFORCE|ZOHO|PIPEDRIVE|MONDAY|ZENDESK`
finds no signing key). Same rule: the owner obtains the secret from each
provider's app settings, then each is a small, identical change. **OPEN.**

### Not a fix, deliberately — Meta POST

Meta's POST branch has no signature check, which is a real gap against Meta's
documented `X-Hub-Signature-256`. But that branch **does nothing**: it logs two
counts and returns 200. Adding HMAC verification to an inert handler would be
security theatre and would have to be redone when the handler is actually
written. The right note is: **whoever implements that handler must verify
`X-Hub-Signature-256` against the per-tenant `meta_app_secret` before writing
the first line of it** — and that secret already exists
(`config/metaConfig.js:67` `omniDetails.meta_app_secret`), so there is nothing
to obtain. Recorded as a build-time requirement, not as a live hole.

### Not read — three routes

`payment/webhook/payment-status`, `didw/callback` and
`identity/did/assign/callback` were not read. They are **unknown**, not safe.
They need the same treatment and should get their own row.
