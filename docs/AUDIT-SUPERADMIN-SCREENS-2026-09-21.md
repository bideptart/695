# A1 / M0 — Superadmin screen-by-screen audit

**Host of the console:** `https://admin-unified.mycountrymobile.com`
**API it calls:** `https://api2.mycountrymobile.com/api` (runtime on **181**, `104.194.8.181`)
**Database evidence:** MySQL `mycountrymobile_db` on **181**, read over SSH as root
**Auditor:** Claude, 21 September 2026 · **Status: PART 1 of 2 — INCOMPLETE**
**Signed in as:** the session already open in the owner's Chrome (`admin`, role `SA`)

> This is a builder-side audit. It is **CLAIMED**, not CONFIRMED. A second party
> must reproduce it.

---

## Part A — screens opened and what happened

| # | Route | Sidebar label | Result | What I clicked / saw |
|---|---|---|---|---|
| 1 | `/dashboard` | Dashboard | **Works** | 72 companies, 152 seats, 148 people, revenue US$4,201, 47 numbers, 59 renewals due, 8 expired, 40 on trial, 0 payment not settled |
| 2 | `/companies` | Companies | **Works** | 72 rows, columns incl. wallet, DIDs, sites, licences (total/used/revoked), verified (email/payment/DID), status |
| 3 | `/plans` | Plans | **Works** | 16 plans; tabs All / Business phone / Contact centre / Sales dialer / AI agent; monthly cost, licences limit, trial, status |
| 4 | `/add-ons` | Add-ons | **ERRORS** | "Unable to load this data right now. Request failed with status code 422". Network: `POST /api/admin/addon/list` → **422** |
| 5 | `/did-numbers` | DID Numbers | **Works** | 47 numbers; tabs Assigned / Unassigned / Released; DID cost column present |
| 6 | `/did-inventory` | Number Stock | **Works** | On the shelf 21, reserved 0, sold 31, **carrier cost $39.90/month before margin**; stock by state; out-of-stock warning for Alabama and New York |
| 7 | `/did-package-list` | DID Cost | **Partly** | 56 countries, editable local/mobile/toll-free cost. Local and toll-free all show `1`; mobile blank |
| 8 | `/did-country` | DID Country | **Partly** | 56 countries, package cost local 1 / mobile 0 / toll-free 1 — placeholder values, not real carrier costs |
| 9 | `/custom-plan-request` | Custom Plan Request | **Works, empty** | "No Result Found" — no requests exist |
| 10 | `/ai-management` (tab 1) | AI Management | **Partly** | 5 system AI agents with prompts. **"Token Used" column shows `---` for all five** |
| 11 | `/ai-management` (tab 2) | AI Usage | **Inert** | Columns are exactly right — Name, Agent Count, Session Count, **Total Tokens, Total Cost (USD)** — and the screen returns **"No Result Found"**. Needs a control (see Part C) |
| 12 | `/notifications` | Notifications | **Works** | 1 platform announcement, audience Global, version 1.3.5, status Published |
| 13 | `/call-history` | Call Analytics | **Partly** | Company-scoped only. For `testing-new`: 1 real call, 7 s, Success — and **Cost 0.000, Charge 0.000, Profit blank, Provider `---`**, while every other column in the same row is populated |
| 14 | `/company-meetings` | Video Meetings | **Works** | 116 meetings for the selected company |
| 15 | `/sms-history` | SMS Analytics | **Partly** | Company-scoped only. Same Cost / Charge / Profit columns as call analytics |
| 16 | `/billing` | Payments | **Works** | Tabs Completed / Failed; 1 payment today, $1.67 licence purchase |
| 17 | `/rates` | *(not in sidebar)* | **Works** | 4 rate cards: Call 92,622 rates, SMS 217, MMS 217, Fax 217 |
| 18 | `/carrier` | *(not in sidebar)* | **Works** | 3 carriers: demo, Ucaas Wholesale, Ucaas Callcenter — prefix, inbound/outbound IP, codecs, status. **No cost column** |
| 19 | `/dnc` | *(not in sidebar)* | **Logs you out** | Navigating here dropped the session to the login page |
| 20 | `/master-otp` | *(not in sidebar)* | **Logs you out** | Same — session dropped to the login page |

**Not yet opened** (session was lost at row 19, and re-entering a password is the
owner's job, not mine): `/alerts`, `/rules`, `/alert-recipients`,
`/organisations`, `/upsert-organisation-setting`, `/company-plan-details/:id`,
and the 13 `/company-info/:id/*` sub-pages.

### The pattern behind rows 19 and 20

The console's HTTP layer clears storage and reloads the page on **any** 401
(`apiInstance.tsx`). So a route whose API call is refused does not say "you are
not allowed" — **it silently signs the administrator out.** Whatever the cause,
that behaviour is itself a defect.

---

## Part B — the API, probed directly, with controls

`curl` against `api2.mycountrymobile.com`, unauthenticated. 401 means the route
exists and wants a token; 404 means it does not exist.

| Route | Code | Reading |
|---|---|---|
| `POST admin/login` | 422 | exists — "Captcha token is required" |
| `POST admin/plan/list` | 401 | exists (**positive control**) |
| `POST admin/dashboard` | 401 | exists (**positive control**) |
| `GET admin/otp/master` | **401** | **exists on the live API** |
| `GET admin/otp/portal-access` | **401** | **exists on the live API** |
| `POST admin/campaign/dnc/list` | 401 | exists |
| `POST admin/organisation/list` | 401 | exists |
| `POST admin/addon/list` | 401 | exists — but 422 when called properly by the screen |
| `GET admin/alerts` | **404** | **does not exist** |
| `GET admin/this-route-does-not-exist` | 404 | **negative control** |

**This settles the drift question.** `admin/otp/master` and
`admin/otp/portal-access` are **live on 181** and are **absent from the
`default-api` checkout on 215**. The source of truth and the running system are
not the same thing. Board row **R3** must be closed before anyone edits this API.

---

## Part C — what the database says

Read from `mycountrymobile_db` on 181.

### C1. There is one administrator for the whole platform

```
SELECT role, COUNT(*) FROM admins GROUP BY role;   ->  SA: 1
SELECT COUNT(*) FROM admins;                       ->  1
```

One row: `admin`, `admin@ucaas.com`, role `SA`, department NULL. There is no
finance role, no support role, no read-only role, and no second person. Every
administrative action on this platform is taken by one shared login, and the
`role` column only has two possible values, `AD` and `SA`.

### C2. Every rate card is a selling price. There are no buying prices.

```
SELECT type, COUNT(*) FROM ratecards GROUP BY type;   ->  Sell: 4
```

The table **already has a `type` column** that could hold a buy card. There are
zero. All 93,273 rate rows (92,622 call + 217 SMS + 217 MMS + 217 fax) are sell
side. Nothing in the platform records what a minute costs us.

### C3. Carriers are linked to rate cards that do not exist

```
SELECT p.name, r.name FROM providers p LEFT JOIN ratecards r ON r.uuid = p.ratecard_uuid;
```

| Carrier | Linked rate card |
|---|---|
| Ucaas Callcenter | **NULL** |
| Ucaas Wholesale | **NULL** |
| demo | **NULL** |

All three carriers carry a `ratecard_uuid` that matches no row. The join runs and
the table has four rows, so this is a real dangling reference, not an empty query.

### C4. Most of the money on this platform failed to collect

```
SELECT status, COUNT(*), SUM(total_amount) FROM billings GROUP BY status;
```

| Status | Bills | Value |
|---|---|---|
| Completed | 232 | **$2,238.24** |
| Failed | 180 | **$4,929.28** |
| **Total** | **412** | **$7,167.52** |

**44% of bills, and 69% of billed value, failed.** 176 of those failures are plan
payments worth $4,885.49. The dashboard tile says **"0 — Payment not settled"**.

By type, completed only: plan payment $1,073.86, account refill $714.00, add
member $187.04, licence purchase $181.54, DID purchase $72.80, DID renew $9.00.
**67 "DID Charges" bills and 38 "Trial Plan" bills are all $0.00.**

### C5. The executive revenue number cannot be reproduced

The dashboard shows **US$4,201** for the year. I tried the four obvious queries:

| Query | Result |
|---|---|
| all 2026, `total_amount` | 7,167.52 |
| all 2026, `amount` | 6,636.11 |
| completed 2026, `total_amount` | 2,238.24 |
| completed 2026, `amount` | 1,867.84 |

**None of them is 4,201.** I am not claiming the tile is wrong — I am recording
that the number on the executive dashboard cannot be reproduced from the payments
table by any obvious means, and nobody has written down what it is supposed to be.

### C6. Company count reconciles; deleted companies keep their databases

```
companies (live)      72     <- matches the dashboard exactly
companies (incl deleted) 83
mcm_* databases       83
```

So the count is trustworthy. It also means **deleting a company does not delete
its database** — 11 databases belong to companies that are gone. That is a
retention and data-protection question, not a bug, but it needs an owner.

### C7. DID cost is placeholder data

`did_countries_package_cost` holds 56 countries, and the console shows local `1`,
mobile `0`, toll-free `1` for every one of them. The Number Stock screen prints a
real-looking "$39.90 per month, before margin", but the per-country costs behind
it are placeholders.

---

## Part D — the three things this audit changes in the build scope

1. **The cost gap is worse than "not built" — it is half-wired.** The `type`
   column, the Cost/Charge/Profit columns, the "before margin" label and the DID
   cost screens all exist. They are wired to nothing. That is the most misleading
   state a feature can be in, and every one of these needs an honest label until
   it works.
2. **There is no platform team, only one login.** The sub-roles question the owner
   asked about is not a refinement — it is the whole of admin identity, from zero.
3. **Collections is an unowned problem.** $4,929 of failed billing with no dunning
   and a dashboard tile reading zero is a business hole, not a reporting nicety.

---

## What is NOT proven here

- Rows 19 and 20 (`/dnc`, `/master-otp`): I know the API routes exist and that the
  screens dropped the session. **I have not proven why.** The likely cause is the
  401-to-logout behaviour, possibly triggered by the admin-portal IP allowlist,
  but that is an inference and is labelled as one.
- Row 11 (AI Usage empty): I could not reach MongoDB — it requires authentication
  and the credentials are not in the API's `.env`. **Until somebody counts the
  documents in `livekit_agent_daily_analytics`, "no data" and "broken query" are
  equally consistent with what the screen shows.** The AI agent list showing
  `---` for tokens points at the first, but that is not proof.
- No screen was write-tested. Nothing was saved, created, suspended or deleted.
- The disposable company named for later write tests is
  **"Unified Testing 345"** (`f19350a4-b7e9-4b30-a697-1a15be9ad07c`, database
  `mcm_1789466684217`) — 1 user, **0 numbers**, so no DID billing can be disturbed.
