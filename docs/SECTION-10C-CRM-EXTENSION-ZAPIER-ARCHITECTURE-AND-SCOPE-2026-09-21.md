# Section 10C — CRM, browser extension, public APIs and Zapier: Architecture and Build Scope

**For:** an external development company building this for MyCountryMobile
**Written:** 21 September 2026 · **Author:** Claude (lead agent), server 215
**Status of this document:** DRAFT FOR OWNER APPROVAL. Nothing here is CONFIRMED.
**Read first:** `docs/SECTION-10-OVERVIEW-2026-09-21.md` — the three seams and
the shared rules.
**Governing rules:** `docs/WORKING-AGREEMENT.md`, `docs/PLATFORM-MAP.md`,
`.claude/agents/_SHARED_RULES.md`.
**No dates or durations appear in this document, at the owner's instruction.**

> **This document contains the most serious findings of the three.** Sections
> 1.3, 1.6 and 1.7 should be read by the owner before any scheduling decision is
> made about the rest.

---

## 0. The one-page version, in plain English

There is far more here than anyone expected.

A whole integration service already exists with **105 routes** covering **seven**
CRM systems — HubSpot, Salesforce, Zoho, Pipedrive, Monday, Zendesk and
Microsoft. There is a CRM list screen, a configuration screen, a floating dialler
widget with adapters, and a dedicated HubSpot dialler. And there is a **Chrome
extension, already built and already published**, version 2.4.0, that recognises
**47 different CRMs** in the browser and lets someone click a number on any web
page to call it.

So the building is largely done. Three things are wrong with it, and one of them
is serious.

1. **The integration service does not check who is asking.** It reads the
   customer's identity out of a request header and believes it. Anyone who can
   reach that service can name any company and act as them — read their
   contacts, write to their CRM, or disconnect it. The owner has already decided
   a colleague may not see or disconnect someone else's CRM. **The bigger
   problem is not a colleague. It is that the identity itself is unverified.**
2. **The extension exists only as a published zip file.** Its source is not in
   this repository. It asks the browser for permission to read and change data on
   **every website the user visits**, and it is distributed as a download rather
   than through the Chrome Web Store.
3. **Zapier does not exist, and the product says it does.** The pricing page
   lists Zapier as a live feature. There is a screen offering "App Credentials"
   with an API key and a client secret. The API key is just the user's internal
   id. The client secret is a fixed string, **identical for every customer**,
   written into the code and shipped inside the public website bundle. There is
   no Zapier app and no public API for one to connect to.

**The one test that decides whether this section is done:** a customer connects
HubSpot themselves, makes a real call, and the call appears against the right
contact — while a user in another company, trying the same requests against that
customer's connection, is refused every time.

---

## 1. What exists today — measured, with the evidence

Read from source on **215** on 21 September 2026 by the command shown, or from
the published artefacts on the same host. Section 11 lists what was not checked.

### 1.1 The integration service

`mcm-repos/crm-integration-api` — `git remote -v`:
`git@bitbucket.org:mycountry/crm-integration-api.git`.

| Fact | Value |
|---|---|
| History | **2 commits.** `91c8150` "Initial commit", `76ddf9c` **19 September 2026** *"Restore Zoho datacentre support and contact dedupe from production"* |
| Size | 52 `.ts` files |
| Routes | **105**, counted by `grep -c "this.router\." src/routes/api.ts` |
| CRMs with a repository and a controller | **7** — HubSpot, Salesforce, Zoho, Pipedrive, Monday, Zendesk, Microsoft (`MSRepository`, Graph + MSAL) |
| Background work | `src/cron/SalesforcePollingJob.ts` |
| Data | `CRMModel`, `CrmTokenModel` (Mongoose) |
| Hardening present | `helmet`, `hpp`, `cors`, `joi` validation, `axios-retry`, **`opossum`** (circuit breaker) |

A circuit breaker and retry policy in an integration service is a sign of real
production experience. **Do not throw this service away.**

The latest commit message is itself a warning worth noting: production had
Zoho datacentre support and contact dedupe that the repository did not. Code has
been recovered *from* production here before.

### 1.2 What the routes cover, per CRM

Per-CRM verbs, extracted from `src/routes/api.ts`:

| CRM | Contacts | Call logging | Connect / disconnect | Extras |
|---|---|---|---|---|
| **HubSpot** | create, update, delete, search, search-multiple, search by object id, contact-info, create-multiple, **find by phone** | `log-call`, `create-call-log`, `upload-call-record` | auth, get-token, is-connected, disconnect | **dialer-configuration**, dialer-configuration-delete, webhook |
| **Salesforce** | create, update, get, list, delete, search | `create-call-log` | auth, get-token, callback, is-connected, disconnect | account-detail, webhook, polling cron |
| **Zoho** | create, update, delete | `create-call-log` | auth, get-token, is-connected, disconnect | account-detail, webhook, **renew-webhooks** |
| **Pipedrive** | create, get, get-by-id, update, delete, upsert | `create-call-log` | auth, get-token, is-connected, disconnect | account-detail, webhook |
| **Monday** | create, update, get, remove, sync-contacts | `create-call-log` | auth, get-token, callback, is-connected, disconnect | two webhook mounts |
| **Zendesk** | create, get, get-by-id, update, delete, upsert | — | auth, get-token | webhook |
| **Microsoft** | (Graph / Teams) | — | auth | — |

**HubSpot is the most complete by a distance** — it is the only one with call
recording upload and a dialler configuration. Zoho is second. That matches the
brief's recommendation to ship those two first, and the evidence supports it.

### 1.3 🔴 The integration service does not authenticate

`src/middleware/CRMAuth.ts`, in full — this is the entire authentication of the
service:

```ts
export const CRMAuth = async (req, res, next) => {
  const companyUuid   = req.headers["x-tenant-company_uuid"] as string;
  const userUuId      = req.headers["x-user-uuid"] as string;
  const userExtension = req.headers["x-user-extension"] as string;
  const userCallerId  = req.headers["x-user-caller_id"] as string;
  const siteUuid      = req.headers["x-site-uuid"] as string;
  const domain        = req.headers["x-user-domain"] as string;

  if (!companyUuid || !userUuId || !domain) {
    return HttpException.showErrorMessage(401, `Missing required headers`, res);
  }
  requestWithUser.user = { companyUuid, userUuid: userUuId, ... };
  next();
};
```

**It checks that three headers are present. It does not check that any of them
are true.** There is no token verification, no signature, no session lookup, no
shared secret. The tenant boundary of the entire CRM surface is a string in a
header.

Three consequences, stated precisely:

- **If the service is reachable other than through the authenticated gateway,
  anyone who can reach it can act as any company** — read contacts, write call
  logs, change a connection, or disconnect it — by setting one header.
- The owner's decision **D-2** — *"a colleague may NOT see or disconnect another
  person's CRM integration"* — is enforced, if at all, against an identity that
  was never verified.
- The board's note on D-2 says the real hole was **a write, not a read, and it
  crossed tenants**. That is exactly the shape this middleware produces.

**Two things are NOT claimed here, and the vendor must establish them first
(item C0):**

1. Whether `crm-integration-api` is reachable from anywhere other than the
   authenticated API on 181. Its port was not determined and no network check
   was run. `default-api`'s `crmRoute` **does** authenticate (`auth` middleware
   on every non-webhook route, `src/routers/crmRoute.ts`), so the browser path
   is authenticated — but `default-api`'s `CRMController` was searched and
   **does not set these headers** (`grep "x-tenant-company_uuid" → 0 hits,
   control: the same grep across `src/` finds the names documented in
   `IpAllowlistService.ts:61`). So **who sets them, and where, is unknown**.
2. Whether the edge strips client-supplied `x-*` headers. No such rule was found
   in `/etc/nginx/sites-available/` on 215 — control: 10 `proxy_set_header`
   directives exist in that file, so the search works — but **the runtime is on
   181 and was not inspected**.

**Either answer produces work.** If the service is internal-only, it still needs
service-to-service authentication, because header trust plus one misconfiguration
is a full tenant breach. If it is reachable, this is urgent.

### 1.4 🔴 One route has no authentication at all

```
GET /hubspot/contact/:phonenumber   →  findContactByPhone      (no CRMAuth)
```

Every neighbouring HubSpot route carries `CRMAuth`. This one does not — so it
does not even require the headers, let alone verify them. A route that returns a
CRM contact for a phone number, with nothing in front of it, is a contact-data
disclosure and an enumeration tool.

It is almost certainly there so the dialler can show "who is calling" before a
session exists. That is a real need with a safe answer (C2), and it is not this.

### 1.5 Inconsistent protection on the OAuth and webhook routes

| Route | Protection | Note |
|---|---|---|
| `GET /hubspot/auth` | `CRMAuth` | |
| `GET /salesforce/auth`, `/monday/auth`, `/zoho/auth`, `/pipedrive/auth`, `/zendesk/auth`, `/ms_teams/auth` | **none** | six of seven differ from the seventh |
| `POST /zoho/renew-webhooks` | **none** | a state-changing maintenance route |
| `POST /{hubspot,salesforce,zoho,pipedrive,monday}/webhook` | **none** | expected — but signature verification **was not read** (§11) |
| `POST /zendesk/webhook` | **`CRMAuth`** | a webhook cannot send those headers, so this is either dead or bypassed. Worth one look |

An OAuth start route with no session cannot bind the resulting token to a
company. That is how a connection ends up attached to the wrong tenant.

### 1.6 🔴 The Chrome extension exists, is published, and its source is not here

Published and downloadable today:

```
https://unified.mycountrymobile.com/mcm-dialer-extension.zip
  → alias /var/www/mcm-downloads/mcm-dialer-extension.zip   (nginx, exact match)
  45,947 bytes, dated 11 September 2026
```

| From `manifest.json` | Value |
|---|---|
| Manifest version | **3** |
| Name / version | **MCM Unified Dialer**, **2.4.0** |
| Description | *"Call, SMS, save contacts and add call notes from 40+ CRMs and any web page…"* |
| `permissions` | `storage`, `contextMenus` — commendably narrow |
| **`host_permissions`** | **`<all_urls>`** |
| **`content_scripts.matches`** | **`<all_urls>`**, `crm-registry.js` + `content.js` + `content.css`, `document_idle` |

`crm-registry.js` carries **47 CRM entries** (`grep -c '{ id:'`), tiered in its
own comments as "deep-native" (those with server-side connectors), "broad CRM
coverage", and "support / helpdesk". `background.js` is an MV3 service worker
handling `MCM_DIAL`, `MCM_SMS`, `MCM_CRM_DETECTED`, `MCM_SAVE_CONTACT` and
`MCM_CALL_ENDED`, opening `https://unified.mycountrymobile.com/crm-widget`,
`/inbox` and `/contact-activity`, with the origin overridable from
`chrome.storage.sync`.

It is decent work. **And:**

```
grep -rl "MCM_CRM_REGISTRY" . --include=*.js --include=*.ts  →  0 hits
```
Control: the same search finds the string inside the published zip. **So the
source is not in this repository.** Board row P0-18 exists because one service
lived on one disk. This is the same failure again, in a different shape — except
that here what is at risk is code **running inside customers' browsers**.

Two more things follow from a zip download:

- A zip is installed by unpacking it and enabling developer mode, or by an
  enterprise policy. That is not a route most business customers will take, and
  it means **there is no update channel** — a fix does not reach anyone who
  already installed it.
- `<all_urls>` content-script injection plus a `storage.sync`-overridable origin
  is a combination that needs a security review before it goes on the Chrome Web
  Store, and the Store will ask about the breadth of permission.

A `mcm-unified-teams-app.zip` (46,322 bytes, 9 September) sits beside it, with
the same questions.

### 1.7 🔴 Zapier: promised, not built, and the screen is worse than empty

`src/pages/integration/data-reporting/general-settings/index.tsx`:

```tsx
<div>Use these to access the Zapier platform. Keep them private and secure.</div>

<CredentialItem label="API Key"
  description="Use the API key to connect your app with Zapier."
  value={user?.uuid} />

<CredentialItem label="Client Secret"
  description="Use the client secret to get an access token when using OAuth."
  value="d6d5ed116231378022040f108c9607cd" />
```

| Finding | Evidence |
|---|---|
| The "API Key" is **the user's internal uuid** | `value={user?.uuid}` |
| The "Client Secret" is a **literal in the source**, the **same for every tenant** | line 53 |
| It is **shipped in the public website bundle** | `grep -rl "d6d5ed…" dist/` → `dist/assets/index-CjbclAzk.js`. Control: a known string, `crm-widget`, is found in the same way in two other bundles — so the search works |
| The screen tells the customer to **keep it secure** | line 41 |
| No Zapier integration exists anywhere | `grep -rln -i zapier src/` returns only plan/permission constants and this screen. No app, no triggers, no actions |
| The pricing page says Zapier is **live** | `src/lib/product-plans.ts:173` — `live('Zapier')` |
| The internal parity sheet says Zapier is a **gap** | `src/lib/plan-parity.ts:109` — `{ label: 'Zapier', gap: true }` |

So the product's own two records **contradict each other**, and the public one is
the wrong one. In the same list, `plan-parity.ts` marks **Open APIs and
webhooks** as a gap too — which is the real reason Zapier cannot exist yet.

The secret is not a credential to anything, as far as this reading shows; it is
decoration. **That makes it worse, not better.** It teaches a customer to trust
a string that means nothing, and it is indistinguishable from a real leaked
secret to anyone auditing the bundle.

**This is the clearest "screen promises what the backend cannot do" in the whole
of Section 10, and it is on the pricing page.**

### 1.8 The frontend that exists

| Area | Files | Size |
|---|---|---|
| CRM list and configuration | `src/pages/integration/crm/index.tsx`, `configration/index.tsx` | list has a `comingSoon` flag and renders those differently from "Connect" |
| General settings | `src/pages/integration/data-reporting/general-settings/` | §1.7 |
| Floating dialler widget | `src/pages/crm-widget/` — `index.tsx`, `widget-shell.tsx`, `crm-bridge.tsx`, `adapters/{hubspot,zoho,teams}.ts` + `index.ts` + `types.ts` | 629 lines |
| HubSpot dialler | `src/pages/hubspot-dialer/` — `index.tsx`, `hubspot-bridge.tsx` | 197 lines |
| Icons and labels | `src/pages/integration/constant.ts` | **14** systems named: HubSpot, Zoho, Pipedrive, Google Contacts, Google Sheets, Salesforce, Zendesk, Microsoft 365, MS Teams, Monday, AI, **EspoCRM**, **Odoo**, default |
| AI wiring | `src/pages/admin-settings/knowledge-base/crm-options.ts` | CRM choices inside the AI agent and receptionist screens |
| Gateway | `default-api/src/routers/crmRoute.ts` | authenticated (`auth`) on every non-webhook route, plus `espocrm/connect`, `odoo/connect`, `/api/crm/settings` |

**So fourteen systems are named on screen and seven have a backend connector.**
The gap is what the `comingSoon` flag is for. Whether it is correct for all
fourteen is **unverified** and is item C1.

---

## 2. Corrections to the Section 10 brief

| Brief says | Measured 21 Sep | What changes |
|---|---|---|
| "**X8** — re-test the CRM write path across tenants. D-2 locked the read" | The service **verifies no identity at all**. A cross-tenant test would pass or fail almost by accident | X8 becomes **C2: give the service a real identity**, then test. Testing first proves nothing |
| "adapters for Zoho and HubSpot" | Also **Teams**, and **seven** server-side CRMs, not two | Two for v1 is still right. The other five get honest labels, not deletion |
| Section 10 does not mention the extension | It **exists**, is **published**, is **v2.4.0**, covers **47 CRMs**, and its **source is not in this repository** | New module **C6**, and it is a P0 source-control item like A0 |
| Section 10 does not mention Zapier | The pricing page says it is **live**; nothing exists; a fake shared secret ships in the public bundle | New modules **C8** (public API) and **C9** (Zapier), and an immediate honesty fix **C1a** |
| Section 10 does not mention a public API | `plan-parity.ts` already records "Open APIs and webhooks" as a gap | **C8.** Zapier, the extension and 10B's exports all need the same surface. Build it once |

---

## 3. Benchmark — what enterprise integration is expected to have

| Capability | Expected | Here today |
|---|---|---|
| **Click-to-call from inside the CRM** | Standard | HubSpot dialler + extension across 47 CRMs — **ahead** |
| **Screen-pop on inbound with the matching contact** | Standard | `findContactByPhone` exists; the route is unauthenticated (§1.4) |
| **Automatic call logging** into the CRM record | Standard | `create-call-log` for five CRMs |
| **Call recording attached** to the CRM record | Standard | HubSpot only (`upload-call-record`) |
| **Contact sync**, with deduplication | Standard | Monday `sync-contacts`; Zoho dedupe restored 19 Sep |
| **OAuth connect, per user or per company, with token refresh** | Standard | `CrmTokenModel` exists; refresh behaviour unverified |
| **Multi-datacentre** CRMs (Zoho EU/IN, HubSpot EU/NA) | Standard | Zoho datacentre support restored 19 Sep; the extension's registry knows the hosts |
| **A published public API** with API keys, scopes and rate limits | Standard | **Absent** |
| **Outbound webhooks** a customer can subscribe to | Standard | **Absent** |
| **Zapier / Make / Power Automate** | Expected | **Absent, and promised** |
| **A browser extension on the official store**, auto-updating | Standard | Built; **distributed as a zip** |
| **Per-user connection privacy** | Expected | Decided (D-2); built on an unverified identity |
| **Admin visibility**: who connected what, when, and revocation | Expected | Unverified |
| **Integration health**: is it connected, when did it last sync, what failed | Expected | An "integration health" build exists in parity lane E (56 assertions) — state unverified |
| **Sandbox / test mode** | Expected | **Absent** |

The pattern, again: **the integration breadth is genuinely competitive; the
platform contract around it does not exist.**

---

## 4. Target architecture

### 4.1 Principles the vendor must follow

1. **Identity is never taken from a header a client can set.** Ever.
2. **One integration service**, one token store, one per-CRM adapter interface —
   extend what exists rather than starting again.
3. **A connection belongs to a company and, where the owner's decision says so,
   to a person.** Both checks live in one place.
4. **Every write to a customer's CRM is recorded** — who, what, which
   integration, what the CRM answered.
5. **The public API is the only outward surface.** Zapier, the extension,
   reporting exports and partners all use it. No private back doors.
6. **The extension is a client of the public API**, with no privileged path.
7. **Never promise on a screen what the backend cannot do**, and use the one
   existing honesty pattern to say so.

### 4.2 System shape

```
  Browser (SPA)        Extension            Zapier / partners
        │                  │                        │
        │ session cookie   │ OAuth device / PKCE    │ OAuth or API key
        ▼                  ▼                        ▼
  ┌────────────────────┐  ┌──────────────────────────────────────┐
  │ default-api        │  │  PUBLIC API  (C8 — new)              │
  │ /api/crm/*  (auth) │  │  keys · scopes · rate limits · audit │
  └─────────┬──────────┘  │  webhooks OUT (subscriptions)        │
            │             └──────────────┬───────────────────────┘
            │   signed, service-to-service (C2)                  │
            └──────────────┬─────────────┘
                           ▼
            ┌──────────────────────────────────────────┐
            │  crm-integration-api  (keep and harden)  │
            │  verified tenant + user, from a token    │
            │  per-CRM adapters · token store · retry  │
            │  circuit breaker · webhook signatures    │
            └───────┬──────────────────────┬───────────┘
                    ▼                      ▼
        HubSpot · Zoho · Salesforce    interaction event stream
        Pipedrive · Monday · Zendesk   (Seam 1, owned by 10B)
        Microsoft
```

### 4.3 The identity fix, concretely

`CRMAuth` stops reading headers and starts verifying a token. Two callers, two
mechanisms, one result:

- **From `default-api`** (the browser path): a **signed internal token** carrying
  `tenant_uuid`, `user_uuid`, `role` and an expiry, minted by `default-api` from
  the already-authenticated session. The platform already has this pattern —
  `PRIVATE_CALL_SECRET`, present with the same value in `tenant-api`,
  `campaign-api` and `default-api` (md5 `4ba642f1fd8a`, length 259, read live on
  181 on 20 September), with `campaign-api` already presenting it as a bearer
  token to `tenant-api`'s `PrivateCallAuth`.
- **From the public API** (extension, Zapier, partners): an access token issued
  by the public API with scopes, resolved to the same claims.

Roll it out in the **two-step order the existing patch insists on**: callers
start sending, the callee logs would-be refusals until the count is zero for a
full day of real traffic, and only then enforces. Deploying enforcement first
401s every CRM call at once.

### 4.4 The public API — what Zapier actually needs

| Piece | Why |
|---|---|
| **OAuth 2.0 authorisation code + PKCE**, per company | Zapier connects as the customer, not as us. A per-tenant secret is mandatory — the opposite of §1.7 |
| **API keys** with scopes and rotation, for server-to-server | For customers not using Zapier |
| **Rate limits per key**, with `429` and `Retry-After` | Or one integration takes the platform down |
| **Triggers** = outbound webhooks: call started, call ended, voicemail left, SMS received, recording ready, transcript ready, AI conversation ended | Zapier polls or subscribes; subscriptions are far better |
| **Actions** = REST endpoints: place a call, send an SMS, create a contact, add a note, look up a contact | |
| **Webhook delivery guarantees**: signed, retried with backoff, dead-lettered, replayable, per-subscription visible | A webhook that silently stops is worse than none |
| **A sandbox** | Zapier's review process expects one |
| **Published documentation** with a machine-readable schema | |

Scoping note: this surface is the same one 10B's export API (item B10) needs, and
the same one the extension should use. **Build it once.** Agreeing that is a
cross-team decision and belongs in the overview's seams.

### 4.5 Non-functional requirements

| Requirement | Target | Proof |
|---|---|---|
| Tenant isolation | absolute, and verified from a token | automated cross-tenant probe in CI, with a positive control |
| Screen-pop latency | under 1 s from ringing to contact on screen | measured on a real call |
| CRM outage | never blocks a call | provider down, call still connects, log queued and replayed — proved by stopping the provider |
| Token refresh | automatic, never a silent failure | an expired token reconnects or raises a visible health error |
| Write audit | every CRM write recorded, retained | one query |
| Extension updates | reach existing installs | Web Store channel |
| Public API | documented, versioned, rate-limited | published schema |

---

## 5. The scope, module by module

**P0** blocks launch or another team. **P1** is needed to be credible. **P2** can
follow. No durations.

---

### C0 · Establish the blast radius of the header trust *(P0 — first, and it is a measurement, not a build)*

Before any scheduling decision, answer three questions **on 181**, each with a
control:

1. **What port does `crm-integration-api` listen on, and from where is it
   reachable?** Loopback only, the private network, or the internet?
2. **Who sets `x-tenant-company_uuid` today?** It is not `default-api`'s
   `CRMController` (grep 0, control: the header names appear in
   `IpAllowlistService.ts:61`). Find the real caller.
3. **Does anything strip client-supplied `x-*` headers at the edge?** Nothing in
   `/etc/nginx/sites-available/` on 215 does; control: 10 `proxy_set_header`
   directives exist there, so the search works. **The runtime edge is on 181 and
   was not inspected.**

**The test that proves it:** from a machine that is not 181, a request to the
service's port with a forged `x-tenant-company_uuid` either connects or does not.
**Control:** the same request to a port known to be open behaves as expected, so
a refusal means "closed", not "network broken".

**This is a security probe against a live service. It needs the owner's
agreement and a named, approved account before anyone runs it**, per
`docs/PLATFORM-MAP.md`. Read-only probing first; nothing destructive.

**If the answer is "reachable", everything else in 10C waits behind C2.**

---

### C1 · The integration honesty register *(P0 — cheap, and one part is urgent)*

One row per integration control on every screen: what it claims, what the
backend can do, and the evidence. Cover all **14** systems in
`constant.ts`, the CRM list's `comingSoon` flags, the widget adapters, the
HubSpot dialler, the extension's claims, and every integration line in
`product-plans.ts` and `plan-parity.ts`.

**C1a — do this immediately, ahead of everything except C0.** Three items are not
"label later":

1. **Remove the hard-coded client secret** from
   `src/pages/integration/data-reporting/general-settings/index.tsx`. It is
   fixed, shared, shipped in the public bundle, and presented to customers as a
   secret. Whether or not it authenticates anything, it must not be there.
2. **Make the Zapier screen honest** — either "not available yet", using the
   existing pattern, or remove the screen.
3. **Reconcile the pricing page with reality.** `product-plans.ts` says Zapier is
   live; `plan-parity.ts` says it is a gap. The public one is wrong. The same
   check should be run across every integration line in both files, because a
   contradiction found once is rarely alone.

**The test that proves it:** the string `d6d5ed116231378022040f108c9607cd`
appears in **0** files under `dist/` after a rebuild. **Control:** a known
string such as `crm-widget` is still found by the same search, so the search
works.

**Deliverable:** `docs/INTEGRATION-HONESTY-REGISTER.md`.

---

### C2 · 🔴 Give the integration service a real identity *(P0 — the security fix)*

**Depends on:** C0 for urgency, not for design.

Replace `CRMAuth` with verified-token authentication (§4.3). Then, in the same
module:

- **Fix `GET /hubspot/contact/:phonenumber`** (§1.4). The legitimate need is
  screen-pop before a session exists. The safe answer is a **signed, short-lived,
  single-purpose token issued by the platform for one ringing call**, not an open
  route. Not a secret in a query string.
- **Make the seven `auth` entrypoints consistent**, and bind every OAuth start to
  a verified company so a token cannot land on the wrong tenant.
- **Protect `zoho/renew-webhooks`.**
- **Verify every inbound webhook's signature** using each vendor's scheme, and
  reject unsigned ones. Look at `zendesk/webhook`, which currently carries
  `CRMAuth` and therefore probably never runs.
- **Enforce D-2 in one place**: a company check always, plus a per-user check
  where the owner's decision requires it — on **read and write and disconnect**,
  because the board says the hole was a write.

**The test that proves it:** a user in company A cannot read, write, modify or
disconnect company B's CRM connection, on any of the 105 routes. **Control:**
they can still do all four on their own — otherwise the test only proves
everything is broken.

**Second control, from the board's own sting:** run the cross-tenant test
**separately for reads and for writes**. A locked-down read does not mean a
locked-down write, and that is precisely how this was missed before.

---

### C3 · Prove HubSpot end to end *(P0 — first of the two)*

**Depends on:** C2.

Connect, call, log, pop, record. Specifically:

- OAuth connect from the screen, per company, token refresh proved by expiry
- Outbound call from the CRM (extension and the HubSpot dialler)
- Inbound call pops the matching contact
- Call logged against the right contact with the right direction and duration
- Recording attached, where the plan allows it
- Disconnect removes the token and stops all writes

**The test that proves it:** a real call appears against the right contact.
**Control:** after disconnecting, the same call writes **nothing** — checked in
HubSpot, not in our logs.

---

### C4 · Prove Zoho end to end *(P0 — second of the two)*

**Depends on:** C2. Same checklist as C3, plus:

- **Datacentre routing** (`.com`, `.eu`, `.in`) — restored on 19 September and
  therefore recently changed, so it needs its own test
- **Contact dedupe** — also restored in that commit
- Zoho has no `upload-call-record`; if recordings are promised for Zoho, that is
  a build, and if they are not, that is a label

**The test that proves it:** a call appears against the right contact in a
**European** Zoho account. **Control:** the same in a `.com` account, so a pass
is not an accident of one datacentre.

---

### C5 · Label the other five honestly *(P0 — small, and it is the brief's X9)*

Salesforce, Pipedrive, Monday, Zendesk, Microsoft — plus EspoCRM, Odoo, Google
Contacts and Google Sheets, which are named on screen with no connector found.

For each: state plainly what works and what does not, using the existing
pattern. Salesforce has a polling cron and a full contact surface; it may be
closer to done than the other four. **Measure before labelling** — a "coming
soon" on something that works is also a lie, just a cheaper one.

**The test that proves it:** no integration screen offers an action the backend
cannot perform. **Control:** the two shipped integrations show no such label.

---

### C6 · 🔴 Recover, secure and publish the extension *(P0 — source control, like A0)*

**Do this before changing a line of the extension.**

1. **Get the source into version control.** If it does not exist, the published
   zip is the source and must be committed as such, with that fact recorded. It
   is code running in customers' browsers and it exists as one artefact on one
   disk.
2. **Security review**, specifically: `<all_urls>` content-script injection; the
   `chrome.storage.sync`-overridable origin (an attacker who can write sync
   storage redirects the dialler); what `content.js` reads from the page and
   what leaves the browser; and whether any credential is stored in the
   extension.
3. **Narrow the permissions.** `activeTab` plus per-site opt-in covers most of
   what a dialler needs. `<all_urls>` will be questioned by the Store and should
   be questioned by us.
4. **Move it to the Chrome Web Store**, so updates reach existing installs. Then
   Edge. Keep the zip only for enterprise policy deployment, and say which is
   which.
5. **Make the extension a client of the public API (C8)**, with no privileged
   route.
6. Decide the same for `mcm-unified-teams-app.zip`.

**The test that proves it:** the extension in the Store dials a number from a
CRM page. **Control:** with the user signed out, it prompts to sign in rather
than failing silently or calling anyway.

---

### C7 · CRM write audit and integration health *(P1)*

**Depends on:** C2.

Every CRM write records who, what, which integration, what the CRM answered.
A health view per integration: connected, last successful sync, last failure and
its reason, token expiry. A parity lane already built "integration health" with
56 assertions — **find it and extend it rather than building a second one.**

**The test that proves it:** revoking access at the CRM shows an error on the
health screen within one sync cycle. **Control:** a working integration shows
healthy in the same view, so the screen is not simply red for everyone.

---

### C8 · The public API, keys and outbound webhooks *(P1 — and three other things need it)*

**Depends on:** C2. **Needed by:** C6 (extension), C9 (Zapier), 10B item B10
(exports).

Build §4.4. Start with the triggers and actions Zapier needs and the read
endpoints 10B needs; resist building everything.

Two constraints from this project's own history:

- **Per-tenant secrets, issued and rotatable.** §1.7 is what happens otherwise.
- **Rate limits from day one.** There is no cross-tenant query on this platform
  and no read replica; an unthrottled partner integration reaches the same
  database as live calls.

**The test that proves it:** a third party, given only the published
documentation, connects and makes a call. **Control:** the same request with a
revoked key is refused, and with a key from another tenant returns that
tenant's data only.

---

### C9 · The Zapier app *(P1 — after C8, never before)*

Build, submit and get Zapier's review passed. Triggers and actions per §4.4. The
public pricing claim only becomes true when the app is published — **and not
one day earlier**. Until then C1a's honest label stands.

**The test that proves it:** a published Zap fires on a real call and creates a
row in a spreadsheet. **Control:** disconnecting the Zapier connection stops it.

---

### C10 · Deeper CRM features *(P2)*

Two-way contact sync at scale, activity timeline sync, custom field mapping,
per-CRM automation rules. The general-settings screen already names
`createNewContacts` and `contacts2WaySync`, so **some of this is already
promised on screen** and must be covered by C1's register even while the build
is P2.

### C11 · More CRMs and more automation platforms *(P2 — out of v1 by decision)*

The remaining five backend CRMs promoted to first class; Make and Power
Automate. Named here so the vendor declines consistently.

---

## 6. Order of work

```
C0   measure the blast radius       ┐  needs the owner's agreement to probe
C1a  remove the fake secret,        ├─ start together; C1a needs no design work
     make Zapier honest             ┘
 │
C1   full integration honesty register
 │
C2   🔴 real identity for the CRM service   ← everything below waits on this
 │
C3   HubSpot end to end ── C4  Zoho end to end ── C5  label the other five
C6   recover, secure and publish the extension   (source step can start at once)
 │
C7   write audit and integration health
C8   public API, keys, outbound webhooks     ← 10B item B10 and C6 both need it
 │
C9   Zapier app
 │
C10  deeper CRM features · C11  more CRMs and platforms   ← out of v1
```

**P0:** C0, C1, C1a, C2, C3, C4, C5, C6.
**P1:** C7, C8, C9.
**P2:** C10, C11.

**One exception to the ordering:** C6's *first* step — getting the extension
source into version control — depends on nothing and should happen immediately,
for the same reason A0 does.

**Team shape:** a backend engineer on the integration service and its identity;
a backend engineer on the public API and webhooks; a frontend / extension
engineer; plus a **security reviewer** who is not the builder, and an
**independent auditor** who is neither.

---

## 7. Definition of done — per item, no exceptions

1. On a **named branch pushed to the remote**.
2. Automated tests pass, **including the named control**.
3. **Security review of the tenant boundary, by someone who did not build it.**
   Not optional in this section.
4. **An independent auditor, not the builder, retested it** and recorded the
   evidence and the host.
5. Every screen affected is honest, or labelled with the existing pattern.
6. The board row moves, with evidence. No evidence means OPEN.
7. Plain-English handover for the owner.
8. **The owner's developer deploys.**

For every cross-tenant item, the evidence must show **reads and writes tested
separately**. The board's D-2 note exists because that was not done once already.

**OPEN / CLAIMED / TESTED / CONFIRMED / MERGED / DEPLOYED / LIVE VERIFIED.**

---

## 8. Risks, stated plainly

| Risk | Why it is real here | What reduces it |
|---|---|---|
| **🔴 A tenant boundary that is only a header** | §1.3. One misconfiguration, or one reachable port, is every customer's CRM | C0 then C2, in that order |
| **🔴 An unauthenticated contact-lookup route** | §1.4. Contact disclosure and enumeration | C2 |
| **🔴 Extension source on one disk** | §1.6. Board P0-18 is the same failure, and this one runs in customers' browsers | C6, first step, immediately |
| **🔴 A public page promising a feature that does not exist** | §1.7. Pricing says live; nothing exists; a fake secret ships in the bundle | C1a |
| **An OAuth token bound to the wrong tenant** | Six of seven `auth` entrypoints have no session | C2 |
| **A webhook accepted without verification** | Signature verification unread; forged webhooks write into a customer's CRM | C2 |
| **A CRM outage blocking calls** | An integration on the call path with a synchronous write | Queue and replay; `opossum` is already a dependency |
| **An unthrottled partner integration** | No cross-tenant query, no read replica, same box as FreeSWITCH | Rate limits in C8 from day one |
| **Building a second outward API** | Extension, Zapier and reporting exports all need one | Build C8 once; agree it across teams |
| **Recovering code from production again** | The 19 September commit restored production behaviour the repository had lost | Everything in version control before it is changed |

### Explicit non-goals

- CRMs beyond the two proven in v1. The other five get labels.
- Make, Power Automate, or any second automation platform in v1.
- Rewriting `crm-integration-api`. Harden and extend it.
- A second honesty-label pattern.
- A privileged path for the extension.
- Publishing the Zapier app before C8 exists.

---

## 9. What the vendor delivers besides code

1. **`docs/INTEGRATION-HONESTY-REGISTER.md`** — C1, kept current.
2. **The C0 blast-radius report**, naming the host every check ran on.
3. **The extension security review**, including the permission narrowing and the
   `storage.sync` origin question.
4. **The public API documentation** with a machine-readable schema, plus the
   partner onboarding guide.
5. **The CRM connector specification**, so an eighth CRM can be added without
   touching the core.
6. **Runbooks**: a CRM outage, a token mass-expiry, a webhook backlog, a leaked
   API key.
7. **A per-item evidence pack**: the command, its output, the control, the host —
   with reads and writes shown separately for every cross-tenant test.

---

## 10. Rules the vendor works under

- **Identity never comes from a client-settable header.**
- **Test reads and writes separately** on every cross-tenant check.
- **Do not remove an honesty label** before an independent auditor confirms the
  behaviour, and never in the same change as the fix.
- **Do not build a second honesty-label pattern.**
- **Do not weaken `ai-central-consumer`** if any CRM work touches the AI
  propagation path.
- **Never overwrite live files from an old mirror or patch bundle.** This service
  has already had production behaviour restored into it once.
- **Never change a customer's connection, token or CRM data as a side effect** of
  a build or a proof.
- **Never put a rival's name into product UI text or code comments.**
- **Name the host every piece of evidence came from.**
- **A zero proves nothing without a control.**
- **A patch on disk is not a patch in the running process.**
- Staging platform, no real customers — **but a customer's CRM is a third-party
  system with real data in it.** A write we make there is real wherever it
  lands. Test against sandbox CRM accounts, not production ones.

---

## 11. What I did not verify — read this before relying on this document

- **Nothing was run.** No CRM was connected, no call placed, no route probed.
  Everything is read from source on **215**, and from the published artefacts on
  **215**, on 21 September 2026.
- **Section 1.3 is a source reading, not an exploit.** I did **not** determine
  the service's port, did **not** test reachability, and did **not** forge a
  header. The middleware provably does not verify anything; whether that is
  reachable is **C0's job**. Do not report this as a proven breach until C0 says
  so, and do not report it as safe either.
- **`default-api` was not fully traced.** `CRMController` does not set the
  `x-tenant-*` headers; something else must. I did not find what.
- **Webhook signature verification was not read.** The controllers' webhook
  handlers were not opened. They may verify correctly. §1.5 lists it as unread,
  not as absent.
- **Token refresh, `CrmTokenModel` behaviour and the Salesforce polling cron were
  not read.**
- **The extension's `content.js` (22,565 bytes) was not read line by line.** I
  read the manifest, the registry and the first 70 lines of `background.js`. What
  `content.js` reads from a page, and what leaves the browser, is **unknown**.
- **Whether the extension is already on the Chrome Web Store was not checked.**
  The zip download is evidence of one channel, not proof there is no other.
- **The `comingSoon` flags were not checked against the backend.** Fourteen
  systems are named; seven have connectors. Which flags are correct is unknown.
- **Whether the `d6d5ed…` secret authenticates anything was not established.** I
  found no consumer of it. Treat it as a live secret until proved otherwise —
  rotate, do not merely delete.
- **The integration-health work from parity lane E (56 assertions) was not
  located.** It may already cover part of C7.
- Board rows quoted (D-2, PS-1, PS-4, P0-18) carry their original dates.
  **Re-run anything you are about to depend on, with a control.**

---

## 12. What I need from the owner

1. **May we run C0's reachability probe**, read-only, against the CRM service on
   181? It is the difference between "a design flaw" and "an open door", and I
   will not guess which.
2. **Rotate or delete the `d6d5ed…` secret?** I could not prove it is inert. My
   recommendation is to **rotate first, then remove**, because deleting a live
   secret is not the same as revoking it.
3. **Confirm HubSpot and Zoho as the two for version one.** The evidence
   supports it — HubSpot has the dialler and recording upload, Zoho was actively
   maintained on 19 September.
4. **Is the extension already on the Chrome Web Store?** If not, publishing it
   is a public act with a review process and a developer account, and it needs
   your decision.
5. **Does the extension really need access to every website?** Narrowing it is
   safer and will be questioned in review. Narrowing it also means the
   "any web page" promise in its description changes.
6. **When may the pricing page say Zapier is live?** My recommendation: when the
   Zapier app is published, and not before.
7. **Which CRM accounts may we test against?** We need sandbox accounts for
   HubSpot and Zoho. Writing test call logs into a real CRM is a real-world
   effect even on a staging platform.
8. **Who is the independent auditor, and who is the security reviewer?** This
   section needs both, and neither can be the builder.

Shall I combine these with 10A's and 10B's questions into one short page you can
answer in one sitting?
