# How a phone number lives on this platform, end to end

**Written:** 22 September 2026 · **Author:** Full-Stack Engineer, session on server 215
**Status:** CLAIMED. Nothing here is CONFIRMED — that is the Auditor's word.
**Nothing was changed.** No code was edited, nothing was bought, held, released,
assigned or deployed. Every database statement was a `SELECT`, a `SHOW` or a
`DESCRIBE`. No file outside `/tmp` was written on 181.

**Why this document exists.** The owner wants a proper number stock (inventory)
inside the super-admin console. Before anybody designs that, somebody has to
write down how a number actually lives here today. Nobody had. This is that map.
It is a *current-state* document. It proposes nothing.

---

## Rules of evidence used throughout

| Rule | How it is applied |
|---|---|
| Name the host | Every fact below says **181** (`104.194.8.181`, hostname `reliablesite` — everything that runs) or **215** (`134.119.214.215` — the source checkouts and this repo) |
| A zero proves nothing alone | Every count carries a **positive control** (the same search shape finding something known to be there) and an **invented-string control** (a nonsense value that must return 0) |
| Unchecked means unchecked | Anything not actually looked at is written **NOT CHECKED**, never inferred |
| The running code, not the checked-out code | File modification times compared against process start times — see below |

### Proof that the code read is the code running (all on 181)

| Thing | File mtime | Process start | Process newer? |
|---|---|---|---|
| `/opt/fs-xml-api-1.2.5/dialplan_service.py` | 2026-09-21 14:02:59 | `fs-xml-api.service` MainPID 1974744, **2026-09-22 10:55:10** | yes |
| `/var/www/prod/default-api/dist/app.js` | 2026-09-22 07:25:30 | pm2 `default-api` pid 1814097, **2026-09-22 09:36:16** | yes |
| `dist/controllers/DID/DidInventoryController.js` | 2026-09-12 08:56:29 | same | yes |
| `dist/helpers/didInventory.js` | 2026-09-11 11:46:20 | same | yes |
| `dist/routers/didRoute.js` | 2026-09-14 14:10:45 | same | yes |

---

## The five sentences that matter

1. **There is a real number warehouse and it works better than anyone expected.**
   `did_inventory` on 181 holds numbers the business owns before any customer has
   them — 52 rows today, 20 on the shelf and 32 sold — with a proper six-state
   lifecycle, a fifteen-minute reservation hold and an anti-double-sell guarantee.

2. **The warehouse is filled by a person typing a command.** There is no cron, no
   timer and no screen. Stock is bought by running
   `/opt/did-inventory/stock-inventory.js` by hand on 181, and that script exists
   in **no repository anywhere**.

3. **Numbers are not stored per customer.** Every DID on the platform — all 71
   rows, live and released — sits in **one shared table**, `did_numbers` in
   `mycountrymobile_db` on 181. The only thing separating one customer's numbers
   from another's is a `company_uuid` column, and six write paths forget to check it.

4. **The warehouse and the ownership record never speak again after the sale.**
   When a customer releases a number, `did_inventory` is never told. Two numbers
   are already recorded as sold to a company that no longer has them.

5. **The super-admin console can watch the warehouse but cannot touch it.** Its
   Number Stock screen is a read-only window. There is no button to buy stock, hold
   stock, move a number between companies, reclaim one, or give one back to the
   carrier — and its one "Add DID Number" button calls an endpoint that is
   commented out in production.

---

## What the existing documents already answer (so this one does not repeat them)

Four documents already exist. Read them; this map is the layer underneath them.

| Document | What it already settles | What it does not cover |
|---|---|---|
| `docs/AUDIT-NUMBERS-2026-09-20.md` | The **customer-facing** Numbers screens, route by route: all 44 capabilities, the Release defect, the six unscoped write paths, the permission shadow mode, the nightly purge failing every night | The carrier side, the warehouse, the super-admin side, and the full consumer list |
| `docs/SUPERADMIN-ARCHITECTURE-AND-SCOPE-2026-09-21.md` | What `admin-portal` **is** (repo, remote, stack, 35 routes, API), the control plane behind it, the missing cost model, the single-admin identity problem, and a proposed future module **M8 · Numbers, carriers and quality** | It is a *target-state* document. Its section 9 states plainly that no screen was opened and no admin route was tested |
| `docs/AUDIT-SUPERADMIN-SCREENS-2026-09-21.md` | The screens opened for real, including `/did-numbers` (47 numbers, three tabs) and `/did-inventory` ("on the shelf 21, reserved 0, sold 31"), plus the 401-logs-you-out defect | What is behind those screens |
| `docs/numbers-reference/REFERENCE-MODEL.md` | How a mature reference product models numbers, and where that model does and does not fit us | Anything about our own implementation |

**M8 in the architecture document is the closest overlap.** It proposes the number
lifecycle, quarantine, inventory health and carrier scorecards as a three-week
build. This map is the evidence M8 was written without. Where they disagree, this
map's measurements outrank M8's assumptions — and in one place they do disagree
badly, which is flagged in section 2.

---

## The lifecycle, in plain text

```
                          DIDWW (the carrier)
                                 │
     a person runs, by hand, on 181:                     NOT SCHEDULED.
     node /opt/did-inventory/stock-inventory.js --apply   NOT IN ANY REPO.
     (max 10 numbers per run, US local only)              NO SCREEN.
                                 │
          findDID ▸ placeDidOrder ▸ fetch by order ▸ attach voice trunk
                                 │
                                 ▼
  ┌───────────────────────────── THE WAREHOUSE ────────────────────────────┐
  │  mycountrymobile_db.did_inventory   (181)          52 rows today       │
  │                                                                        │
  │   ordering ──▶ free ◀──────────────┐                                   │
  │      │           │                 │  hold lapses after 900s,          │
  │      │           ▼                 │  swept lazily on the next read    │
  │      │         held ───────────────┘                                   │
  │      │           │                                                     │
  │      │           ▼                                                     │
  │      └──────▶ sold ─────▶ (dead end: nothing ever writes it back)      │
  │                                                                        │
  │      failed (trunk attach failed — bought and billed, unusable)        │
  │      released (declared in the enum; ZERO rows have ever held it)      │
  │                                                                        │
  │  today: free 20 · sold 32 · ordering 0 · held 0 · released 0 · failed 0│
  └────────────────────────────────────────────────────────────────────────┘
                                 │
                 claimFromInventory()  — one atomic UPDATE,
                 success judged on affected rows, never on re-reading status
                                 │
                    ┌────────────┴────────────┐
                    │                         │
         customer sign-up             "Add Number" in the
       (CommonHelper.js:1484)          customer app
                    │                         │
                    └────────────┬────────────┘
                                 ▼
  ┌──────────────────── THE OWNERSHIP RECORD ──────────────────────────────┐
  │  mycountrymobile_db.did_numbers   (181)   ONE SHARED TABLE             │
  │  71 rows total · 48 live · 23 released · 65 distinct companies         │
  │                                                                        │
  │  status enum is only ('A','D').  A = live.  D = released.              │
  │  No reserved. No porting. No quarantine. No suspended. No transferring.│
  │                                                                        │
  │  A row carries BOTH an owner (user_uuid) AND a route                   │
  │  (forward_call_actions, a JSON blob) — and they can disagree.          │
  └────────────────────────────────────────────────────────────────────────┘
                                 │
        ┌────────────────────────┼────────────────────────────┐
        ▼                        ▼                            ▼
   INBOUND CALLS            THE NIGHTLY BILL             15 OTHER READERS
   dialplan_service.py      didPlanRenewalCron           caller ID, campaigns,
   requires status='A'      filters renewal_date         SMS, fax, e911, Zapier,
   AND deleted_at IS NULL   ONLY — no status filter      CDRs, block lists…
        │                        │
        │   ◀── these two disagree. A status='D' row with deleted_at
        │        still NULL rejects every call and is still charged. ──▶
        ▼
   RELEASE  (the most dangerous button on the platform)
   DELETE /api/did/delete-did/:did_number
        │
        ├─ terminates the number at DIDWW IMMEDIATELY (before any cooling-off)
        ├─ sets deleted_at + status='D'  — with NO company_uuid in the WHERE
        ├─ clears users.caller_id platform-wide for anyone matching the digits
        └─ does NOT tell did_inventory.  The warehouse still says "sold".
                                 │
                    7-day cooling-off (the screen says 30)
                                 │
                                 ▼
   cleanupDeletedDIDNumbersCron, 02:30 UTC, on 181
        │
        └─ Processed=0, Failed=11, every night. It has never once completed.
                                 │
                                 ▼
                   deleted_did_numbers (17 rows) — the archive
```

**Two things the diagram leaves out, for space.** First, there is a **second
supplier**: Telnyx, used for fax numbers only, with its own reserve-and-buy path
and one shared platform-level API key — and a number's row cannot record which
supplier it came from (section 1.1). Second, **the super-admin "Unassigned" tab
already shows shelf stock** merged in alongside owned numbers and flagged
`is_stock: true`, with every action withheld (section 2.3). So the console can
already see the warehouse in two places; it just cannot touch it in either.

---

## 1. Where numbers come from

### 1.1 The carrier is DIDWW, and it is named in exactly one place

`did_inventory` on **181** is the only table in the whole platform that names a
carrier, through its five `didww_*` columns: `didww_available_did_id`,
`didww_did_id`, `didww_group_id`, `didww_sku_id`, `didww_order_id`.

`did_numbers` — the table that records who owns what — has **no carrier column at
all**. It has `did_id` and `did_order_id`, which happen to hold DIDWW identifiers,
but nothing says so and nothing would stop a second carrier's ids going in the
same columns.

There are three carriers configured on the platform (`providers` table on 181:
`demo`, `Ucaas Wholesale`, `Ucaas Callcenter`), and **none of them is DIDWW** —
`SELECT COUNT(*) FROM providers WHERE name LIKE '%didww%'` → **0**, against a
positive control of 3 rows returned by the unfiltered query and an invented
control (`name='Zzq9f3a'`) of 0.
Those three are SIP trunk definitions for call routing, not number suppliers. All
three carry a `ratecard_uuid` that matches no rate card — recorded in
`docs/AUDIT-SUPERADMIN-SCREENS-2026-09-21.md` section C3. So the system that buys
numbers and the system that lists carriers have never met.

**There is a second carrier, and it does fax only.** `TelnyxService` is live on
**181** (`dist/services/TelnyxService.js`, source twin on 215) with
`availableDidNumbers`, `reserveFaxDidNumber`, `buyFaxDidNumber` and
`releaseFaxDidNumber`, using the official `telnyx` SDK. Its credentials are
**platform-level, not per-tenant**: one row in the `website_settings` table on
181, whose `telnyx_details` JSON has exactly the keys `telnyx_api_key` and
`telnyx_fax_connection_id`. Voice purchase never touches Telnyx; the branch in
`PaymentController` sends fax to Telnyx and everything else to DIDWW. Kamailio on
181 trusts both suppliers' IP ranges
(`/etc/kamailio/sql/sqlite.sql:38-47` — DIDWW `out.didww.com` plus four regional
IPs, Telnyx `192.76.120.10`, `64.16.250.10`, `192.76.120.31`, `64.16.250.13`).

Every other supplier was ruled out with controls: zero hits for Vonage, Plivo,
SignalWire, Voxbone, Flowroute, Inteliquent, Peerless, Com-tio, MessageBird,
Infobip, DIDLogic, VoIP Innovations and Nexmo. Twilio (1 hit), Bandwidth (3) and
Sinch (1) are all false positives — a WhatsApp channel string, a Jitsi bitrate
config and a socket event name. Positive control: `didww` → **41 files** across
the 215 repos. Invented control `zqxwvucarrier` → **0**.

### 1.2 The DIDWW client, and the two dead ones beside it

| Fact | Value | Where |
|---|---|---|
| The real client | `didHelper.ts` / `didHelper.js` — every verb | 215 `default-api/src/helpers/didHelper.ts`, live at 181 `dist/helpers/didHelper.js` |
| Base URL | **`https://api.didww.com/v3/`** — API **version 3** | 181 `/var/www/prod/default-api/.env`, key `DID_WW_URL` |
| Auth | header `Api-Key`; content type `application/vnd.api+json` | `didHelper.ts:9-14` |

**Two other DIDWW clients exist and both are broken.** `DidwwService.ts` (215
`src/services/DidwwService.ts`) has one live GET method, everything else commented
out, and **a hardcoded wholesale API key and a `http://localhost:9000` base URL**
at lines 11-12. `DidwwHelper.ts` points at `https://wholesale-api.mycountrymobile.com/api/`,
hardcoded at line 11, overriding the configured `DID_WW_URL`. Any redesign should
delete both rather than reason about them.

**Only one service on the whole platform talks to DIDWW: `default-api`.**
Control: `didww` → 22 files in the live `dist` trees on 181, positive control
`axios` → 57 files, invented control `zqxwvutelco` → **0**. `tenant-api` on 181
returns **zero** DIDWW hits under the same grep shape that finds 40 files in
`default-api`.

### 1.3 Restocking the shelf: a command someone types

**Script:** `/opt/did-inventory/stock-inventory.js` on **181** · 13,155 bytes ·
last modified 2026-09-16 13:24. Three dated `.bak` copies sit beside it.

Its own header states the sequence, and says it deliberately mirrors the
production purchase path:

> `findDID -> placeDidOrder -> dids?filter[order.id] -> addTrunk`
> *"A number with no voice trunk cannot receive calls, so the trunk step is not
> optional."*

The safety design is genuinely good and worth preserving in any redesign:

> *"the inventory row is written with status `'ordering'` and the available\_did id
> BEFORE any money is spent. That column is UNIQUE, so a crash or a second run can
> never buy the same number twice."*

Its buying policy, from the same header, dated 16 September:

> *"LOCAL NUMBERS ONLY, AT MOST 10 PER RUN. No toll-free is bought any more (the 10
> bought on 11 Sep stay on the shelf until sold)."*

Targets are hard-coded in the file: California 3, Texas 3, Florida 2, New York 2.
Preferred area codes are a hand-written list per state, because — the comment
explains — the carrier otherwise returns its groups alphabetically by town and
*"we would stock a shelf of numbers nobody asks for."*

**It is not scheduled.** Checked on 181: `crontab -l` for root has **1 line** (the
positive control — the crontab is readable and non-empty), and no line mentions
`did`, `inventory` or `stock`. `systemctl list-timers --all` returns **14 timers**
(positive control) and none is a DID timer; the list is `usage-meter`,
`recording-upload`, `asr-transcript-link`, `cdr-ingest`, `certbot`, `motd-news`,
`apt-daily`, `apt-daily-upgrade`, `dpkg-db-backup`, `logrotate`,
`systemd-tmpfiles-clean`, `e2scrub_all`, `fstrim`, `ua-timer`.

**It is in no repository.** `grep -rl "stock-inventory"` across
`/home/ucaas/UCAAS/mcm-repos/`, `backend-patches/` and `scripts/` returns **0
files**. Positive control: the same search for `DidInventoryController` returns
**3 files** in `mcm-repos/default-api/src/`. Invented control
(`zzzNotARealScript9f3a`): **0**.

This is the same class of problem as board row P0-1 — production behaviour whose
source exists on one disk only. It is worse than P0-1 in one respect: this script
spends money at a carrier.

### 1.4 The customer purchase sequence, step by step

Entry points, from `default-api/src/routers/didRoute.ts` and `didWRoute.ts` on 215:
`POST /did/create-order`, `POST /did/complete-did-process`,
`POST /did/buy-virtual-did` (the sign-up token path), `POST /didw/claim-included`,
plus the five `/did/inventory/*` routes.

| Step | What happens | Carrier call? | Where |
|---|---|---|---|
| 0 | **Authorise the payment.** Price read from `did_countries_package_cost`, card saved, `createPaymentIntent(… { manualCapture: true })`. Returns `did_status: "processing"` | no | `DidwwControllerOwn.ts:637-925` (215) |
| 1 | **Try our own shelf first.** `claimFromInventory()`. If every requested id is our stock, **no carrier call happens at all** and it returns `from_inventory: true`. A partial match is rolled back with `returnToInventory()` | no | `createOrderInternal`, `DidwwControllerOwn.ts:1133-1168` |
| 2 | **Resolve the number and its SKU.** `GET available_dids/{id}?include=did_group.stock_keeping_units`. On 404, fall back to `GET did_reservations?filter[available_did.id]=…` — because DIDWW removes a reserved DID from `available_dids` | yes | `findDID()`, `didHelper.ts:33` and `:75` |
| 3 | **Reserve** (a separate, optional path, not on the main buy flow) | yes | `POST /didw/reservation/general`, `/reservation/quantity` |
| 4 | **Place the order.** `POST orders` with `allow_back_ordering: false` and one `did_order_items` entry carrying `available_did_id` **or** `did_reservation_id` plus `sku_id`. A reserved number must use the reservation id — `available_did_id` 422s | yes | `DidwwControllerOwn.ts:1209` |
| 5 | **Find the bought DID and attach a voice trunk.** `GET dids?filter[order.id]={orderId}`, persist `did_id`, then `PATCH dids/{didId}` setting `relationships.voice_in_trunk`. A retry variant polls `GET dids?filter[number]=` five times, two seconds apart | yes | `CommonHelper.addDidNumber`, `addTrunk()` / `bindPurchasedDidToTrunk()` `didHelper.ts:235`, `:258` |
| 6 | **Capture the payment** and mark the intent `did_manual_capture_status: "provisioned"` | no | `Stripe/PaymentController.ts:1024-1055` (215) |

**Every DIDWW v3 endpoint this platform uses, in full:**
`GET available_dids/{id}` · `GET did_reservations` · `GET regions` ·
`GET did_groups` · `POST orders` · `GET dids?filter[order.id]=` ·
`GET dids?filter[number]=` · `PATCH dids/{id}` (used both to attach a trunk and
to set `terminated: true`).

**Rows written on a purchase**, all in `mycountrymobile_db` on 181:

| Table | Written by |
|---|---|
| `did_numbers` | `DIDNumber.create`, then `DIDNumber.update({ did_id })` |
| `wholesale_api_logs` | `createOrderInternal`, on success **and** failure; also on release |
| `did_inventory` | `claimFromInventory` — `status='sold'`, `company_uuid`, `sold_at`, clears `held_until`/`held_by` |
| `did_countries_package_cost` | read only, for the price |
| `companies` | `Company.update({ amount })` — only in the error branch of `createOrder` |

**NOT CHECKED:** whether a purchase writes anything into the per-tenant `mcm_*`
database. The tenant database inspected had no DID table (consistent with section
3.1), but `completeDidProcess` was not traced end to end.

### 1.5 Is there unassigned stock held by the platform? Yes.

`mycountrymobile_db.did_inventory` on **181**. Its own table comment says what it
is for:

> *"Numbers we own that no customer has bought yet. Sign-up and Add Number serve
> from here."*

| Column group | Columns |
|---|---|
| Identity | `id`, `uuid` (UNIQUE), `did_number` varchar(32) (UNIQUE) |
| Geography | `country_iso` char(2) default `'US'`, `region_name`, `region_id`, `area_code`, `area_name` |
| Type | `did_type` enum(`local`,`tollfree`) |
| Carrier | `didww_available_did_id` (UNIQUE), `didww_did_id`, `didww_group_id`, `didww_sku_id`, `didww_order_id` |
| Money | `setup_cost` decimal(10,4), `monthly_cost` decimal(10,4) |
| State | `status` enum(`ordering`,`free`,`held`,`sold`,`released`,`failed`), `status_note`, `trunk_attached` |
| Reservation | `held_until` datetime, `held_by` varchar(64) |
| Sale | `company_uuid`, `sold_at`, `purchased_at` |
| Indexes | `idx_pick(country_iso, did_type, region_name, status)`, `idx_status`, `idx_held(status, held_until)` |

**Live contents on 181, 22 September:**

| Measure | Value |
|---|---|
| Total rows | **52** |
| `free` (on the shelf) | **20** |
| `sold` | **32** |
| `ordering` / `held` / `released` / `failed` | **0 each** |
| US local | 42 |
| US toll-free | 10 |
| `trunk_attached = 1` | **52 of 52** |
| `didww_did_id` present | **52 of 52** |
| `company_uuid` present | **32** — exactly the `sold` rows |
| First row created | 2026-09-11 10:54:06 |
| Most recent sale | 2026-09-21 09:22:59 |

Controls: invented-value control `WHERE status_note = 'zzz-not-real-9f3a'` → **0**.
Positive control: the same `GROUP BY` returns two non-empty groups. The
`AUTO_INCREMENT` is 53, matching 52 rows with no gaps — nothing has ever been
deleted from this table.

**The shelf holds two countries' worth of nothing.** Everything is US. Toll-free
has not been restocked since 11 September by policy. The whole shelf is worth
about $39.90 a month in carrier cost, a figure the super-admin screen prints as
*"before margin"* — and the per-country cost table behind that figure
(`did_countries_package_cost`) holds placeholder values of local 1, mobile 0,
toll-free 1 for all 56 countries.

### 1.6 The reservation mechanism — the best-built thing in this whole area

`dist/controllers/DID/DidInventoryController.js` on **181** implements a real hold:

- `HOLD_SECONDS = 900` — fifteen minutes.
- `hold` issues a token and does `UPDATE did_inventory SET status='held',
  held_by=:token, held_until=… WHERE did_number=:number AND status='free'`.
  If no row changes, it returns **409**, not 200.
- Expired holds are swept **lazily, on every read**:
  `UPDATE … SET status='free', held_until=NULL, held_by=NULL WHERE status='held'
  AND held_until < NOW()`. The file's comment says this is deliberate —
  *"Sweeping on read means there is no cron to forget."*
- `release` returns everything a token holds, for a customer who backs out of the
  basket rather than waiting fifteen minutes.
- `claim` does one atomic `UPDATE … SET status='sold', company_uuid=:company,
  sold_at=NOW() WHERE did_number=:number AND status IN ('held','free')`, and its
  comment explains the discipline: *"Success is judged on affected rows, never by
  re-reading the status: a row sold an hour ago also reads 'sold', and trusting
  that would let two customers…"*. A repeat claim by the same company is
  recognised as a retry, not a second sale.

The controller carries a header admitting its own provenance problem:

> *"Written straight as dist JavaScript… because this service carries several
> patches that live only here and never made it back to source — rebuilding from
> source would silently revert them. The TypeScript twin is kept in the repo for
> whenever that debt is paid off."*

A TypeScript twin does exist on **215** at
`/home/ucaas/UCAAS/mcm-repos/default-api/src/controllers/DID/DidInventoryController.ts`
and `src/helpers/didInventory.ts` — but see section 2.4, because the twin is not
what is running.

### 1.7 From the shelf into a customer's hands

Two callers of `claimFromInventory` exist in the deployed API on **181**
(`grep -rn` excluding `.bak` and `node_modules`; positive control `didInventory`
= 5 hits in the same sweep; invented control 0):

| Caller | File (181) | What it is |
|---|---|---|
| `DidwwControllerOwn.js:1010` | `dist/controllers/DID/DidwwControllerOwn.js` | the "Add Number" purchase path |
| `CommonHelper.js:1484` | `dist/helpers/CommonHelper.js` | the sign-up provisioning path |

`CommonHelper.js` tries the shelf first, and the comment explains why the order
matters:

> *"Ours already? Then there is nothing to order. A number on our own shelf has
> been removed from the carrier's available list, so findDID below would 404 for
> it — this is what made an inventory number fail at payment."*

**Three facts about what gets written, and each one is a defect.**

First, **the new `did_numbers` row carries no pointer back to the warehouse row.**
It copies `did_number`, `country_iso`, `area_name`, `region_name`, `monthly_cost`,
`setup_cost` and the type — and stores no `did_inventory` uuid, no
`didww_available_did_id`, nothing. The only link between the warehouse and
ownership is the digits of the phone number itself.

Second, **the two tables write the number in two different formats.**
`did_inventory.did_number` is `1XXXXXXXXXX` — **0 of 52 rows carry a leading `+`**,
all are 11 characters. `did_numbers.did_number` is `+1XXXXXXXXXX` — **71 of 71 rows
carry a leading `+`**, all 12 characters. A plain `JOIN` between the two tables
returns **0 rows**. Normalised with `TRIM(LEADING '+' …)` it returns **44**. This
is not a hypothetical: my own first reconciliation query returned the wrong answer
before the format difference was caught.

Third, **the carrier path bills nothing.** When the shelf is empty and the code
falls through to ordering from DIDWW directly, the row it writes hard-codes
`monthly_cost: 0.0, setup_cost: 0.0`. The nightly biller treats a `monthly_cost`
of 0 as a data fault, advances the renewal date and charges nothing. So a number
bought from the shelf is billed and a number bought from the carrier is free
forever. Of 48 live rows today, **39 have `monthly_cost = 0`**.

### 1.8 Giving a number back to the carrier

There is exactly one code path that terminates a number at DIDWW from the
application: `releaseDidNumber()` in `dist/helpers/didHelper.js` on **181**, which
`PATCH`es DIDWW with `terminated: true`. It is reached two ways — from the
customer Release button (immediately, which is the defect documented at length in
`docs/AUDIT-NUMBERS-2026-09-20.md` section 3) and from the nightly purge cron.

The purge itself is more careful than the button: `cleanupDeletedDIDNumbersCron`
(`CronController.ts:1240-1310` on 215) calls `releaseDidNumberWithRetry` — three
attempts, two seconds apart — then copies the row into `deleted_did_numbers` and
hard-deletes it. `planCarrierRelease()` in `lib/numberRelease.js` classifies each
number as **`absent`**, **`already_terminated`** or **`terminate`**, which was
added because 23 of 28 soft-deleted rows turned out to be already gone at the
carrier and were being retried every night forever.

**The warehouse has no release path at all.** The `released` value in the
`did_inventory` status enum has **0 rows** and always has. Nothing in the deployed
API ever writes it — `grep` for `did_inventory` across the whole deployed `dist`
tree (excluding `.bak` and `node_modules`) finds it in exactly **3 files**:
`controllers/Admin/DidController.js`, `controllers/DID/DidInventoryController.js`
and `helpers/didInventory.js`. Positive control: `DIDNumber` appears in **38**
files in the same sweep. Invented control: **0**.

`lib/numberRelease.js` and `controllers/CronController.js` — the two files that
own the whole release and purge lifecycle — mention `did_inventory` **zero times**.
Positive control: `CronController.js` mentions `DIDNumber` **31 times**.

**So a number on the shelf can never be given back to the carrier, and a number
sold from the shelf and later released is never returned to the shelf.** The 20
numbers currently sitting free on the shelf are billed by DIDWW every month, and
there is no code path — and no screen — that could ever stop that.

**It has already had to be done by hand once.** Two backup tables sit in
`mycountrymobile_db` on 181, both dated 18 September:

| Table | Rows | What it is |
|---|---|---|
| `did_inventory_release_backup_20260918` | **10 — all with `status = 'sold'`** | The before-image of 10 warehouse rows that were then flipped back to `free` |
| `did_release_backup_20260918` | **23** | The before-image of the 23 `did_numbers` rows that are soft-deleted today |
| `did_move_backup_20260917` | 7 | An earlier manual operation. **NOT CHECKED** — what it moved |

Invented control on the first: `WHERE status='Zzq9f3a'` → 0. The schema of the
backup is a byte-for-byte copy of `did_inventory`, so this was a
`CREATE TABLE … SELECT` before a manual `UPDATE`.

That is the evidence that the missing return-to-stock path is not theoretical:
somebody has already had to write raw SQL against production to do by hand what
the application cannot do at all.

---

## 2. The super-admin side

### 2.1 What `admin-unified.mycountrymobile.com` actually is

| Fact | Value | Evidence |
|---|---|---|
| Served by | **181** — nginx `/etc/nginx/conf.d/ucaas-lb.conf`, server block lines 398–428 | `server_name admin-unified.mycountrymobile.com` at line 400 |
| Serving mode | **Static SPA. No `proxy_pass`.** `root /var/www/admin-unified/dist;` line 412, `try_files $uri /index.html` | same file |
| Not on 215 | `grep -rl admin-unified /etc/nginx/` on 215 → **0 files**. Positive control: `grep -rl unified.mycountrymobile /etc/nginx/` on 215 → **9 files**. Invented control → 0 | |
| Protected by | An nginx **IP allowlist**, `if ($mcm_adminunified_allow = 0) { return 403; }`, generated into `/etc/nginx/conf.d/00-mcm-adminunified-allow.conf` — a `geo` block, `default 0`, **24 allowed IPs**, last written by `admin@ucaas.com 2026-09-21T13:46:08Z` | 181 |
| Built from | **215** `/home/ucaas/UCAAS/mcm-repos/admin-portal` — React 19 + Vite + Tailwind, 274 `.ts`/`.tsx` files | `git remote -v` |
| Remote | `git@bitbucket.org:mycountry/admin-portal.git` — **Bitbucket, not GitHub** | same |
| Last commit | `81a413a`, 2026-09-18 10:09:59, *"Add-ons: super-admin catalogue screen"*, branch `main`. **Three commits in total** | `git log` |
| API it calls | **`https://api2.mycountrymobile.com/api/`** — i.e. `default-api` on 181 | `.env.unified`, and confirmed in the deployed bundle |
| Deployed artifact | 181 `/var/www/admin-unified/dist/index.html` (18 Sep 12:15) → `assets/index-BXc09kOr.js`, 2,167,074 bytes | |

**Proof that this repo builds that site** — strings from the 215 source found in
the bundle served by 181:

| String | Source file on 215 | Hits in the deployed bundle on 181 |
|---|---|---|
| `Calls to this number would not reach us` | `src/components/DIDInventory/index.tsx` | 1 |
| `per month, before margin` | same | 1 |
| `Carrier deleted successfully` | `src/components/DIDNumber/index.tsx` | 1 |
| `did-inventory` | `src/router/index.tsx` | 2 |
| **`INVENTED-zzqqxx-control-string-9911`** | invented | **0** |

**Caveat, stated plainly:** the 215 checkout is *ahead of and dirtier than* what is
deployed. 215's own `dist/index.html` points at `index-COMktjyP.js` (19 Sep 09:23);
production serves `index-BXc09kOr.js` (18 Sep 12:14). `git status` on 215 shows
20-plus modified or deleted files including `src/components/DIDNumber/index.tsx`.
Right repo; not a byte-identical source for the running build.

One more thing the nginx comment reveals: there is a **sibling console,
`admin-ucaas2`**, on the same host, same application, different build root,
pointed at the older `ucaas-api` hosts. **NOT CHECKED** — out of scope here, but
somebody should establish whether it can also write to these numbers.

### 2.2 Every number screen in the super-admin console

Router: **215** `/home/ucaas/UCAAS/mcm-repos/admin-portal/src/router/index.tsx`.
All API paths are relative to `https://api2.mycountrymobile.com/api/`.

| Route | Component (215) | Endpoints it calls | What an operator can do |
|---|---|---|---|
| `/did-numbers` | `src/components/DIDNumber/index.tsx` | `POST admin/did/list` · `POST admin/did/released-number-list` · `DELETE admin/did/delete/{uuid}` · `POST admin/did/add` · `POST admin/user/assign-did` · `POST admin/company/list` | List, search, filter, paginate across three tabs (Assigned / Unassigned / Released). Assign an unassigned number to a **user**. **Hard-delete** a number. "Add DID Number" — see 2.3 |
| `/did-inventory` "Number stock" | `src/components/DIDInventory/index.tsx` | `GET admin/did/inventory/levels` · `GET admin/did/inventory/list` | **Look. Only look.** A search box and two dropdown filters. Read end to end: no button, no `useMutation`, no form, no row menu anywhere in the component |
| `/did-package-list` | `src/components/DIDNumber/DIDPackageList.tsx` | `POST/PUT admin/did/package/*` · `POST admin/did/update-did-country` | Full CRUD on **pricing packages**. Touches no individual number |
| `/did-country` | `src/components/DIDCountry/index.tsx` | `POST admin/did/country-list-V2` · `add-did-country` · `update-did-country` · `DELETE admin/did/country/remove/{uuid}` | Full CRUD on the **country catalogue** |
| `/carrier` | `src/components/Carrier/index.tsx` | `POST admin/carrier/list` (+ create/update/delete — see 2.3) | List three carriers. Nothing else works |
| `/company-info/:id/virtual-number` | `src/components/UserInfo/Screens/VirtualNumber/index.tsx` | `POST admin/did/list` · `DELETE admin/did/delete/{id}` | List and hard-delete one company's numbers |
| `/company-info/:id/did-billing` | `src/components/UserInfo/Screens/DIDBilling/index.tsx` | `POST admin/company/billing` | Read-only |

### 2.3 What the super-admin console cannot do — and what it pretends to do

**One thing it can do that is easy to miss.** The "Unassigned DID" tab is not just
a filter on owned numbers. On **181** (and **only** on 181 — this code is absent
from the 215 source), `dist/controllers/Admin/DidController.js:152-199` **merges
`did_inventory` rows with status `free` or `held` into the same list**, flagged
`is_stock: true`, with assign, release and renew deliberately withheld from them.
So the console already shows shelf stock alongside owned numbers; it simply cannot
act on it.

**No screen exists at all for:** unassign a number (the backend
`POST admin/did/action` supports it; **nothing in the portal calls it**), move a
number between companies, reclaim a number, release a number to the carrier,
hold or reserve from the admin side, port in, port out, or edit an existing
number's attributes.

**Wired in the UI, guaranteed to fail in production:**

- **"Add DID Number"** — the drawer collects country, state, city, type, monthly
  cost, company and a phone number *typed by hand*, then posts to
  `POST admin/did/add`. On **181**, `dist/routers/Admin/didRoute.js:29` reads
  literally `// didRoute.post("/add", …)`. **The route is commented out.** The 215
  source has it live. Positive control: grep for `"/add"` across
  `dist/routers/Admin/` returns exactly that one commented line; invented control
  `zzqqxx-nonexistent-route-9911` → 0. **The console's only "get a number" button
  is a 404.**
- **Carrier add / edit / delete** — fully wired buttons calling
  `POST admin/carrier/create`, `PUT admin/carrier/update`,
  `DELETE admin/carrier/delete/{id}`. None of those routes exists on 181 **or** in
  the 215 source. `carrierRoute.js` contains exactly one route, `/list`, and
  `CarrierController` has exactly one method, `list`.

**Dead code in the portal** (exported, never imported anywhere in `src/`):
`activateDeactivateDID` → `admin/did/activate` (an endpoint that does not exist in
the backend router at all), `deleteBilling` → `admin/billing/delete`,
`upsertCarrier`. Plus a commented-out "Deactivate" row action and a commented-out
"Upload DID/DNC" button in `DIDNumber/index.tsx`.

**Absence controls for porting across the whole admin-portal `src/` tree:**
`port-in` 0 files · `port_in` 0 · `port-out` 0 · `portout` 0 · `reclaim` 0.
(`portin` returns 2 hits, both false positives inside the words "reporting" and
"Importing".) Positive control: `did` → **75 files**. Invented control
`zzqqxx9911` → **0 files**.

### 2.4 The place where the source mirror on 215 actively misleads

This is worth its own heading, because a design written from 215 alone would be
wrong about the single most important thing in this document.

- **215 source** routes `GET admin/did/inventory/levels` and `/inventory/list` to
  `DidController.getInventoryLevels` / `getInventoryList`
  (`src/controllers/Admin/DidController.ts:886` and `:917`). That implementation is
  **India-only** — `DIDNumber.findAll({ where: { did_country: "India", status: "A" } })`
  — it reads the **`did_numbers`** table, and its own in-code comment says "held"
  and "failed" are always 0 *because there is no live carrier order in that model*.
- **181 production** routes the same two paths to a **completely different
  controller**: `dist/routers/Admin/didRoute.js:40-41` requires
  `../../controllers/DID/DidInventoryController` and calls `.levels` / `.list`,
  which read the real `did_inventory` table with the real six-state machine.

So: **the warehouse exists in production and does not exist in the source mirror.**
Anyone reading 215 would conclude there is no stock model, no hold, no reservation
— and would rebuild from scratch something that already works.

The route file on 181 carries a comment explaining why these two were put under
`/api/admin` rather than `/api/did`: the super-admin token authenticates against
`AdminMiddleware`, the tenant route returned 401, and a 401 **silently signs the
administrator out** (the console clears storage and reloads on any 401 —
`apiInstance.tsx`; recorded in `docs/AUDIT-SUPERADMIN-SCREENS-2026-09-21.md`).

**And it is not the only divergence.** Five were found in the number area alone,
and three of them change behaviour rather than shape:

| Item | 215 source | 181 live |
|---|---|---|
| The whole stock module's routing | India-only read of `did_numbers` | the real `did_inventory` state machine |
| `lib/numberRelease.js` — cooling-off and purge | **absent**; `src/lib/` has 10 files and none is a release file | present, and drives the entire release window |
| The stock merge into the admin Unassigned tab | **absent** — no `did_inventory` reference in `Admin/DidController.ts` | present at `dist/controllers/Admin/DidController.js:152-199` |
| `CommonHelper.addDidNumber` trunk binding | **wholesale** route: `callDidwwRequestWholeSaleApi('did/order/status')` → `addTrunkWholesale` → `DIDWW_VOICE_TRUNK_WHOLESALE` | **native** route: `GET dids?filter[order.id]=` → persist `did_id` → `addTrunk` → `DIDWW_VOICE_TRUNK` |
| `DidwwControllerOwn.releaseNumber` | `POST {DID_WW_URL}release` — **that path does not exist in DIDWW v3.** Against the configured base URL it 404s and throws | `findDidNumber` → `planCarrierRelease` → `PATCH dids/{id}` `terminated: true` |
| `/opt/did-inventory/stock-inventory.js` | **absent** | the only thing that buys stock |

The deployed `DidwwControllerOwn.js` on 181 says so in its own comment: the
wholesale service *"has no record of this order id and the lookup could never
resolve"*, and every release *"404ed and threw"*, leaving rows soft-deleted and
retried daily *"while the carrier keeps billing the number"*.

**The practical rule for anyone designing on top of this: read 181, not 215. The
mirror is not merely stale here; in the stock area it describes a different
product.**

### 2.5 Who is allowed to do any of this

`AdminMiddleware` on **181** (`dist/middlewares/AdminMiddleware.js`, matching
`src/middlewares/AdminMiddleware.ts` on 215) verifies the JWT with `JWT_SECRET` and
then does `Admin.findOne({ where: { uuid } })`. If a row exists, `next()`.

**There is no role check, no scope check and no permission check on any number
route.** The `admins` table has a `role` column with two possible values, `AD` and
`SA`, and an `access_permissions` column. Neither is read by any guard. Grep across
`src/controllers/Admin/` and `src/middlewares/` on 215 for an `SA` enforcement
returns no admin-route guard; the only hits are `AuditTrail.ts:161` *recording*
`actor_role`, the tenant-side `WorkdayPermissionGuard.ts`, and
`CompanyPolicyLock.ts:45`. Invented control on the same grep → 0.

And there is exactly **one row** in `admins`: `admin` / `admin@ucaas.com`, role
`SA` (measured 21 September, `docs/AUDIT-SUPERADMIN-SCREENS-2026-09-21.md` C1).

The only super-admin-grade control in place is the **nginx IP allowlist on the
console's own vhost**, which does not apply to anyone calling
`api2.mycountrymobile.com` directly.

---

## 3. The tenant side

### 3.1 The finding that reframes everything: numbers are not per-tenant

This platform stores almost everything per customer. There are **83 `mcm_*`
databases**, one per company, and `companies.db_name` is the registry. A number is
**not** one of those things.

| Table | How many databases it appears in |
|---|---|
| `company_settings` | **82** ← positive control: this is what a genuinely per-tenant table looks like |
| `did_numbers` | **1** |
| `did_inventory` | **1** |
| `deleted_did_numbers` | **1** |
| `did_address_verifications` | **1** |
| `companies`, `admins`, `billings`, `identities`, `sites`, `company_licenses` | **1** each |
| Invented control `zzz_not_a_table_9f3a` | **0** |

The one database is `mycountrymobile_db` on **181**. A separate census of the
tenant databases confirms it from the other direction: `ai_receptionists`,
`call_history`, `contacts`, `ivrs`, `ring_groups` and eleven others appear in all
83 — and **not one tenant database contains a DID ownership table**. Positive
control for that sweep: the summed `TABLE_ROWS` of tenant `call_history` is
**26,429**, so the loop was reading real schemas.

**Why this matters more than anything else in this document:** the only thing
separating one customer's numbers from another's is the value of a `company_uuid`
column. Six write paths in the deployed API do not put that column in their
`WHERE` clause — documented with file and line in
`docs/AUDIT-NUMBERS-2026-09-20.md` section 6b. In a per-tenant design those would
be untidy. In this design they are the tenancy boundary itself.

What the tenant databases *do* hold are denormalised copies with no link back:
`call_history.caller_id_number` / `destination_number` / `did_name` (all 83),
`ivrs.did_number` (all 83 — and **0 of the 41 `ivrs` rows across all databases has
it set**; it is a dead column), `ai_receptionists.did_uuid` and
`ai_chat_agents_new.did_uuid` (all 83).

### 3.2 The `did_numbers` table, column by column

`mycountrymobile_db.did_numbers` on **181**. InnoDB, `AUTO_INCREMENT=90`, 36
columns.

| Column | Type | What it is really used for | Populated? (of 71 rows) |
|---|---|---|---|
| `id` | int unsigned PK | row id | 71 |
| `uuid` | varchar(36) | **the handle every API uses** | 71 |
| `company_uuid` | varchar(36) | **the entire tenancy boundary** | 71 · 65 distinct |
| `site_uuid` | varchar(36) | which site/location the number belongs to | 69 · 64 distinct |
| `user_uuid` | varchar(36) | the person who "has" the number | **55** · 16 NULL |
| `created_by` | varchar(36) | who bought it | 71 |
| `did_number` | varchar(36) | E.164 with `+`, all 12 chars | 71 · **69 distinct** |
| `did_country` | varchar(100) | **dirty — two encodings for one country**, see below | 60 · 2 distinct |
| `did_city` / `did_state` | varchar | geography, copied from the shelf | 8 / 7 distinct |
| `did_name` | varchar(36) | the label. **36 characters is the whole budget for a human-readable name** | 14 distinct |
| `buy_date` / `renewal_date` | date | billing dates | 20 / 21 distinct |
| `monthly_cost` | decimal(10,3) | what the customer is charged. **39 of 48 live rows are 0** | 8 distinct |
| `setup_cost` | decimal(10,3) | **always 0.000. Dead** | 1 distinct |
| `type` | enum('F','P','A') | F=free/included, P=paid, A=assigned. Live rows: F 47, P 1. **`A` never used** | 2 distinct |
| `did_type` | enum('L','N','T','M') | **always `'L'`. Dead.** Four values defined, one ever written | 1 distinct |
| `is_fax_enabled` | tinyint(1) | **always 0. Dead** | 1 distinct |
| `settings` | **varchar(255)** | a JSON blob squeezed into 255 characters. **Never written — 0 of 71** | 0 |
| `forward_call_actions` | text | **the routing record — where the call actually goes.** The real payload of the row | 67 · 66 distinct |
| `outgoing_call_recording` | text | **never written — 0 of 71. Dead** | 0 |
| `did_order_id` | varchar(36) | DIDWW order id | 24 |
| `did_id` | varchar(36) | DIDWW DID id | 13 |
| `package_uuid` | varchar(36) | pricing package | 6 · **1 distinct** |
| `identity_id` | varchar(36) | carrier regulatory identity. **never written — 0 of 71** | 0 |
| `identity_address_id` | varchar(36) | carrier service address. **never written — 0 of 71** | 0 |
| `features` | json | SMS/voice capability. **Not recorded at purchase** | 6 · 3 distinct |
| `verification_status` | enum(awaiting,pending,rejected,approved) | **`'awaiting'` for 71 of 71.** Its only writer is an unauthenticated callback that has never fired | 1 distinct |
| `did_status_response` | json | **never written — 0 of 71. Dead** | 0 |
| **`status`** | **enum('A','D')** | **A = live, D = released. That is the entire vocabulary** | 2 distinct |
| `created_at` / `updated_at` | timestamp | | |
| `deleted_at` | datetime | soft delete | 3 distinct |
| `did_number_active` | varchar(36) GENERATED STORED, **UNIQUE** | `if(deleted_at IS NULL, did_number, NULL)` — see 3.4 | 48 |
| `owner_type` / `owner_uuid` | varchar | denormalised from `forward_call_actions` by Sequelize hooks | person 37, menu 4, queue 3, none 4 (live rows) |

Indexes: `PRIMARY(id)`, `UNIQUE uq_did_numbers_active_number(did_number_active)`,
`KEY company_uuid(company_uuid, site_uuid, user_uuid, did_number)`.

**Eleven of thirty-six columns carry no information.** Five are always NULL
(`settings`, `outgoing_call_recording`, `identity_id`, `identity_address_id`,
`did_status_response`), five are always the same value (`setup_cost`, `did_type`,
`is_fax_enabled`, `verification_status`, `package_uuid`), and one (`status`) is a
perfect duplicate of another — see 3.3.

**`did_country` is dirty enough to break any report.** Two encodings coexist:

| `did_country` | rows |
|---|---|
| `US` | 45 |
| `United States` | 15 |
| NULL | 11 |

(45 + 15 + 11 = 71, the whole table. Invented control `did_country='Zzq9f3a'` → 0.)

Any grouping by country today gives a wrong answer unless it normalises first.

### 3.3 What `status = 'A'` actually means

`status` is `enum('A','D') NOT NULL DEFAULT 'A'`. `A` = active/routable,
`D` = released. **There are no other values, and there never have been.**

The meaning is evidenced three ways, not guessed:

1. **The readers demand it.** `dialplan_service.py` on 181, line 234–250:
   `WHERE (d.did_number = %s OR d.did_number = %s) AND d.status = 'A' AND
   d.deleted_at IS NULL LIMIT 1`. The same pair appears at `:273` and `:320`.
2. **The crosstab is perfect.** Across all 71 rows, `A` ⇔ `deleted_at IS NULL`
   (48 rows) and `D` ⇔ `deleted_at IS NOT NULL` (23 rows). **Zero exceptions.**
3. **Controls.** `WHERE status='ZZ9'` → 0. Positive control: the same `GROUP BY`
   shape on `owner_type` returns four non-empty groups.

**So `status` carries no information that `deleted_at` does not already carry.**
It is a second copy of the same fact, and the router tests both because neither is
trusted on its own. That redundancy is also the mechanism of the billing defect in
section 4 — the biller checks one and the router checks the other.

**NOT CHECKED:** the writer that sets `status='D'`. It was inferred from the
readers, the enum and the 71-of-71 correlation, which is conclusive for the read
path but is not a direct sighting of the write.

### 3.4 The one genuine safeguard in the whole model

`did_number_active` is a **stored generated column**:
`if(deleted_at IS NULL, did_number, NULL)`, with a `UNIQUE` index on it.

Because MySQL's unique indexes ignore NULLs, this means: **a number can be live in
exactly one company at a time, and released rows do not block resale.** It is a
neat, correct piece of design and it is holding. Measured: 71 rows, 69 distinct
numbers; the 2 duplicates are legitimate release-and-resale pairs where the older
row is `status='D'` and the newer is `status='A'` under a different company.

**Cross-tenant number leakage: 0.**

### 3.5 Does a number consume a licence or a channel?

**No.** `company_licenses` on 181 is `(uuid, company_uuid, user_uuid,
is_license_revoked, …)` — **2,162 rows** measured today, one per person.
**There is no number column:** of its 7 columns (positive control), **0** have a
name matching `%did%` or `%number%`.
A licence is a seat, and a number is billed on its own row.

`getDidCount` (`default-api/src/controllers/DID/DidController.ts:1598` on 215) does
`DIDNumber.count({ where: { company_uuid } })` and feeds a display statistic
(`call_stats.total_did`) on the tenant dashboard. **No plan limit on number count
is enforced anywhere that was found.** The `Plan` model does carry `did_count` and
`tollfree_did_count` columns, but no enforcement path to them was located.
**NOT CHECKED** — whether `did_count` is enforced at sign-up rather than at purchase.

---

## 4. Everything that depends on a number row

This is the table that matters most for a safe redesign. Each row says what reads
a number, what it keys on, and what breaks if that number's row changes
underneath it.

**Scope control:** across the deployed services on 181, `default-api` is the
**only** Node service that queries `did_numbers` at all. `campaign-api` → 0 hits,
`sms-api` → 0 hits. Positive controls in the same sweep: `did_numbers` = 38 files
in `/var/www/prod/*/dist`, `company_uuid` = 636 files, `callerId` = 79 hits in
campaign-api. Invented controls (`qqzz_fake_column_77123`, `wwvv_nonexistent_55912`)
→ 0.

| # | Consumer | Host · path | What it keys on | What breaks if the row changes |
|---|---|---|---|---|
| 1 | **Inbound routing** — every single inbound call | 181 `/opt/fs-xml-api-1.2.5/dialplan_service.py:234-250`, called from `:6638` and `:742` | **The E.164 string**, tried both with and without `+`. Requires `status='A'` **AND** `deleted_at IS NULL`. **Not scoped by company** — the company is *derived* from the row | `status='D'` or `deleted_at` set → `lookup_did` returns None → the call dies with "DID not found". Changing `company_uuid` **silently redirects every inbound call into the new tenant's database, mid-flight, with no cache to expire** |
| 2 | **Call handling / forward actions** | 181 same file `:5478`, consumed `:5488-5495` | **The same row.** The destination lives in `did_numbers.forward_call_actions` as JSON: `call_handling.business_hours.{type,value}` where type ∈ USER / QUEUE / IVR / EXTENSION / DEPARTMENT / PHONE / VOICEMAIL / GREETING / AI / HANGUP | Empty or malformed → "no forward\_call\_actions for DID" → the call dies. **A company reassignment carries the old tenant's destination UUIDs into the new tenant**, where they resolve to nothing |
| 3 | **Business hours on a number** | 181 same file, `number_operational_hours()` `:2404`, used `:5584` | `forward_call_actions.condition.operational_hours` — inside the same JSON | Lost with the row. Malformed parses to `{}` → "unknown" → and **unknown never diverts**, so the number silently behaves as always-open rather than failing loudly |
| 4 | **Outbound caller ID for a person** | 181 dialplan `:4273`; writer 215 `default-api/src/controllers/UserController.ts:2970` | **`users.caller_id`, a bare string.** `updateCallerId` performs **no ownership check** against `did_numbers` — it writes whatever is posted | **A user keeps presenting a number after it is released or reassigned to someone else.** The asymmetry is the finding: `company_owns_did()` *is* called on the campaign path (`:345`) and the display-number path (`:480`), and *is not* called here |
| 4b | Caller-ID fallback and company main number | 181 `get_caller_did` `:284`, `company_main_number` `:252`, `company_owns_did` `:309` | These three **do** filter `company_uuid AND status='A' AND deleted_at IS NULL`. Fallback is `ORDER BY id LIMIT 1` | Deleting the lowest-`id` number **silently changes the whole company's default caller ID**. `company_owns_did` is cached for `CALLING_RULES_CACHE_SECONDS`, so a just-released number stays "owned" until the cache expires |
| 5 | **Licence / channel limit** | 215 `DidController.ts:1598`, called from `Tenant/TenantController.ts:856,916` | `count({ where: { company_uuid } })`, no status filter | Nothing breaks — **no plan limit is enforced on number count**. It is a display statistic only |
| 6 | **Campaign caller-ID pools** | 215/181 `campaign-api/src/models/CampaignModel.ts:82`, `CampaignNumberModel.ts`; dialplan `:332-349`, `:5471` | **MongoDB, no foreign key.** `Campaign.callerId` is a `string[]` of raw numbers. `CampaignNumber.didNumber` is a bare string | **campaign-api never sees the MySQL row change** (0 references, controlled). A released number stays in `callerId[]` forever. Runtime is saved only by the dialplan's `company_owns_did` guard at `:345`, which logs *"campaign caller-id refused: not one of the company's numbers"* and falls back silently. **campaign-api also keeps its own Mongo mirror of `did_numbers` with a different status vocabulary** — `ACTIVE/PENDING/EXPIRED/INACTIVE/RELEASE` against MySQL's `A/D`. The two cannot be reconciled automatically |
| 7 | **SMS and 10DLC** | 215/181 `sms-api/src/repositories/SmsRepository.ts:1257,1263,1433`; `BrandModel.ts:24`; `CampaignBrandModel.ts:27` | **Pure number strings, zero foreign keys.** Threads keyed `$or: [{from: n},{to: n}]`. `Brand.phone` is a bare string. `CampaignBrand.numberPool` is a **boolean flag**, not a linkage | Reassigning a number to another company **does not move or hide SMS history** — the new owner queries the same strings. Possible cross-tenant message exposure. **NOT CHECKED:** whether `SmsRepository` applies a `company_uuid` filter alongside the `$or`. That single check decides whether this is a real exposure or merely untidy |
| 8 | **Billing — the nightly charge** | **Schedule:** 181 `dist/app.js:283` → `node_cron.schedule("10 0 * * *", …)` → `:285 didPlanRenewalCron()`. **Body:** `dist/controllers/CronController.js:1928` | `DIDNumber.findAll({ where: { renewal_date: { [Op.lte]: today } } })` — **`renewal_date` ONLY.** `paranoid: true` adds `deleted_at IS NULL`. **There is no `status` filter** | **The biller and the router disagree.** A row with `status='D'` but `deleted_at` still NULL rejects every call (consumer 1) and is **still charged to Stripe every night**. Changing `company_uuid` bills the *new* company's card for the *old* company's number. This is an in-process `node-cron` inside `default-api`, not a system cron — `crontab -l` and `systemctl list-timers` were both checked and neither contains it |
| 8b | Billing — a **second, undeployed** biller | 215 only, `platform-api/src/modules/invoices/service.ts:163` | `… WHERE company_uuid=? AND status='A' AND deleted_at IS NULL AND monthly_cost>0 …` — correctly status-filtered | **`platform-api` is not deployed on 181.** If it ships alongside consumer 8, the two will disagree on `status='D'` rows and double-count |
| 8c | Number-lifecycle crons | 181 `dist/app.js:280` `releaseInactiveDID()`; `:296` `cleanupDeletedDIDNumbersCron()` at `"30 2 * * *"` | `renewal_date` is the **sole** deletion trigger, advanced only by `didPlanRenewalCron` or the `did_renew` Stripe webhook | **A number whose billing silently fails ages into soft-deletion 30 days later and then loses inbound routing.** The purge itself has never completed — `Processed=0, Failed=11` every night (see 5.6) |
| 9 | **e911 / emergency address** | 215 `models/Identity/didAdressVerificationModel.ts` → table `did_address_verifications`; bound from `did_numbers.identity_id` / `identity_address_id` | **Bound both ways, redundantly.** The verification row carries `did_id` **and** a denormalised `did_number` string copy | Reassigning a number leaves `did_address_verifications.did_number` pointing at the **old company's verified street address** — the new owner inherits it, and no foreign key catches it. **Inert today only because the table has 0 rows.** And separately: the live dialplan has **no emergency-call handling of any kind** — `grep -c 911` = 1 (a phone number in a comment), `grep -i emergency` = 0, against a `toll_fraud` = 2 positive control |
| 10a | **Fax** | 215 `FaxController.ts:157,345` | `{ company_uuid, did_number: from, deleted_at: null }` for sending; `{ did_number: to, deleted_at: null }` (no company) for receiving. **Neither filters `status`** | Same divergence as billing — a `status='D'` number still sends and receives fax. Inbound fax follows the number globally, so reassignment reroutes it. Fax runs through Telnyx, not DIDWW and not FreeSWITCH (`grep -i fax dialplan_service.py` = 0, control `toll_fraud` = 2) |
| 10b | Block / reach lists | 215 `src/lib/blockReach.ts:136` | `{ company_uuid, status: 'A' }` — **correctly filtered** | Reach lines vanish when status flips; rebuilt per company, so reassignment self-corrects. This is the model the others should follow |
| 10c | Zapier / third-party webhooks | 215 `ZapierController.ts:51-56` | `findAll({ where: { user_uuid: api_key } })` — **no company, no status** | Clearing `user_uuid` empties a customer's Zapier number list. No status filter means **released numbers are still published to third parties**. (Also a payload bug at `:55`: `uuid: getDidNumbers.did_number` puts the number in the uuid field, and reads an array as an object) |
| 10d | Owner denormalisation | 215 `models/DIDNumber.ts:206-272` hooks; `src/lib/numberOwner.ts` | `owner_type` / `owner_uuid` derived from `forward_call_actions` + `user_uuid` on every Sequelize save | **A raw-SQL update bypasses the hooks** and leaves `owner_type`/`owner_uuid` stale against the routing blob. Two sources of truth for ownership. `ensureOwnerColumns()` will even run a live `ALTER TABLE` on first use if the migration never ran |
| 10e | CDRs / call records | 181 `/opt/cdr-ingest.py`, `cdr-ingest.timer`, ~10s | **Zero references to `did_numbers`** (all four `/opt/cdr-ingest*.py` checked). Stores a frozen string snapshot | History is immune to row changes — and equally **cannot be re-attributed**. A reassigned number's past stays under the old company and its future lands under the new one |
| 10f | The release archive | 215 `models/DeletedDIDNumber.ts` → `deleted_did_numbers` (17 rows on 181) | A near-copy of the `did_numbers` schema | **The two schemas have drifted.** The archive's `did_type` enum is `('N','L','T')` — **missing `'M'`** — and its `did_number` is `varchar(15)` against `varchar(36)` live. Its `did_country` is `NOT NULL` where the live column is nullable, which is why one number fails to archive every single night |
| 10g | Everything else that touches the table | 215 `didRoute.ts`, `didWRoute.ts`, `DidController`, `DidInventoryController`, `DidwwController`, `DidwwControllerOwn`, `Admin/DidController`, `Admin/CompanyController`, `Admin/UserController`, `Tenant/TenantDepartmentController`, `SmsController`, `TelnyxService`, `SignupIdentityValidationService`, `didHelper`, `removalRouting`, `Stripe/PaymentController`; `platform-api` `company/service.ts:281`, `compliance/dsr.ts:42`, `support/company-360.ts:248` | CRUD, admin, provisioning | Listed for completeness. **Queries NOT individually read.** Note `dsr.ts:42` marks `did_numbers` as `personal: true` for GDPR erasure and `company/service.ts:281` includes it in company teardown |

### 4.1 The audit trail

There is one, and it is better than expected: `company_audit_logs` on **181** —
`actor_uuid`, `actor_role`, `acting_for_uuid`, `action`, `entity_type`,
`entity_uuid`, `summary`, `changes`, `client_ip`, `outcome`, `status_code`.

**538 rows carry `entity_type='number'`** out of 775 rows in total (positive
control). Invented control `entity_type='zzqqx_not_a_type'` → 0.

| action | rows |
|---|---|
| `numbers.forwarding` | 239 |
| `numbers.forwarding.remove` | 136 |
| `numbers.unassign` | 60 |
| `numbers.assign` | 57 |
| `numbers.buy` | 38 |
| `numbers.label` | 5 |
| `numbers.release.undo` | 2 |
| `numbers.delete` | **1** |

**But it is incomplete in the place it matters most.** There are 23 soft-deleted
rows in `did_numbers` and exactly **one** `numbers.delete` audit row. The trail
does not account for 22 of 23 releases.

And there is **no audit trail at all for the warehouse.** Nothing records who
bought stock, who held a number, who claimed it, or who ran the restock script.

---

## 5. The gaps — what the current model cannot express

Each item below is a question the model is forced to answer wrongly, or cannot
answer at all.

### 5.1 "Who supplied this number?" — cannot be answered from the ownership row

`did_numbers` has no carrier column. It has `did_id` and `did_order_id`, which
happen to hold DIDWW identifiers on 13 and 24 rows respectively, and are NULL on
the rest. The three rows in the `providers` table are SIP trunks, not suppliers,
and DIDWW is not among them. There is no way to answer "which carrier is this
number from", "what does it cost us", or "which carrier should we move it to".

This is not hypothetical, because **there are already two suppliers**. DIDWW
supplies voice and Telnyx supplies fax, and a number's row cannot say which. The
super-admin console has a `/carrier` screen that lists three things that are
neither of them, and whose Add, Edit and Delete buttons call endpoints that have
never existed.

### 5.2 "Can a number exist with no owner?" — yes, in two different ways, and they mean opposite things

- **On the shelf:** a `did_inventory` row with `status='free'` and
  `company_uuid` NULL. 20 today. This is correct and intended.
- **In the ownership table:** a `did_numbers` row must have a `company_uuid`
  (71 of 71 have one) but need not have a `user_uuid` (**16 of 71 do not; 13 of
  the 48 live rows do not**) and need not have routing (4 of 71 rows have none,
  **1 of them live**). `owner_type` — the derived column — reads `none` on 4 live
  rows, which is a *third* answer to the same question.

So "unassigned" means two incompatible things depending on which table you are in,
and the super-admin console's "Unassigned DID" tab shows the second kind while its
"Number stock" screen shows the first. Neither screen tells you which is which.

### 5.3 "Can a number be assigned to two places?" — yes, and three live numbers are

Not to two companies — the unique generated-column index prevents that, and it is
holding (section 3.4). But **within one row there are two independent assignment
facts**: `user_uuid` (who owns it) and `forward_call_actions` (where the call
goes). Nothing keeps them in step.

"Remove assignment" (`unassignDidNumber`, `DidController.js:71` on 181) clears
`user_uuid` and **leaves the routing blob untouched**. The result, measured on
production with a control:

```
numbers with no owner but still routed to a named extension : 3
control (live numbers whose blob mentions EXTENSION at all)  : 40
```

Those three numbers have no owner, still ring the person who was removed, do not
appear in the "Unused" filter (which requires empty routing), and cannot be given
to anybody else (the spare-pool lookup also requires empty routing — the server
answers *"DID number is already assigned"*). The only escape is to also press
"Remove forwarding", which the confirmation dialog never mentions.

A fourth, independent copy of the same fact exists: `owner_type` / `owner_uuid`,
derived by Sequelize hooks, which a raw-SQL update silently leaves stale.

### 5.4 "What happens on release?" — five things, and three of them are wrong

1. The number is **terminated at DIDWW immediately**, before any cooling-off.
2. `deleted_at` and `status='D'` are set, with **no `company_uuid` in the
   `WHERE`** — any signed-in user of any company can release any number on the
   platform if they know the digits.
3. `users.caller_id` is cleared **platform-wide** for anybody whose caller ID
   matches the digits, including in other companies.
4. The screen then shows the number under "Leaving the account soon" with a
   **"Bring back" button, for a number that is already gone at the carrier.** The
   cooling-off is a local illusion.
5. **`did_inventory` is never told.** The warehouse still says `sold`.

The confirmation dialog says the number is kept for **30 days**. The platform's
actual value is **7** (`DEFAULT_RELEASE_COOLING_OFF_DAYS = 7`;
`RELEASE_COOLING_OFF_DAYS` is not set in `/var/www/prod/default-api/.env`). Two
screens give two different answers, because the Released panel reads the API and
the confirm dialog hard-codes the number.

A correct implementation already exists and is not wired up:
`DidwwControllerOwn.deleteDIDNumber` (`dist/controllers/DID/DidwwControllerOwn.js:1436`,
written 15 September) is company-scoped, soft-deletes only, leaves the carrier
release to the cron and uses the real cooling-off value. It is bound only to
`DELETE /api/didw/delete-did/:did_number`. The frontend calls `/api/did/`.

### 5.5 "Is there a reservation or hold state?" — yes on the shelf, no on the ownership record

`did_inventory` has `held`, `held_until` and `held_by`, with a 900-second window
and a proper 409 on contention. It is the best-designed thing in this area.

`did_numbers` has nothing of the kind. Its `status` enum is `('A','D')` and that
is the whole vocabulary. There is no *quarantine after release*, no *suspended for
non-payment*, no *porting in*, no *porting out*, no *pending verification*, no
*transferring between companies*. Every one of those is a state the business will
need and the column cannot hold.

Note that the super-admin's Number Stock screen offers a filter for a `reserved`
status that the database enum does not contain (the enum value is `held`), and the
screen has shown `Reserved 0` since the day it was built.

### 5.6 "Can a number be moved between companies?" — no, and there is no safe way to add it

There is no endpoint, no screen and no code path that moves a number from one
company to another. Section 4 explains why simply changing `company_uuid` would be
dangerous rather than merely incomplete: inbound calls would redirect mid-flight
into another tenant's database, the old tenant's destination UUIDs would travel
with the routing blob and resolve to nothing, the new company's card would be
charged from that night, the old company's verified emergency address would be
inherited, SMS history would not move, and CDRs would split across two owners with
no way to re-attribute.

A `did_move_backup_20260917` table exists on 181 with **7 rows**, which suggests
somebody has already moved numbers by hand. **NOT CHECKED** — what that operation
was or whether it left anything inconsistent.

### 5.7 "Does the warehouse agree with the ownership record?" — not any more

Reconciled on 181 with the `+` normalisation applied:

| Check | Result |
|---|---|
| Numbers present in both tables | **44** |
| The same join without normalising the `+` | **0** ← the trap |
| `did_numbers` rows with no warehouse row (pre-warehouse legacy) | **27** |
| Warehouse `sold` with no matching live ownership row | 0 |
| Warehouse `sold` ↔ ownership `A` | **32** — correct |
| Warehouse `free` ↔ ownership `D` | **10** — correct, released back |
| **Warehouse `sold` ↔ ownership `D`** | **2** — **inconsistent** |
| `company_uuid` agreement across the join | 32 match, **2 mismatch** |
| Invented control (warehouse number `99999999999999`) | 0 |

Those two are the resold pairs from section 3.4: the warehouse still records them
as sold to the original company while the ownership table has re-issued them to a
new one. **Inventory is not updated on resale, and the drift has already started
at 52 rows.**

The ten rows that *are* correctly back on the shelf got there by hand, not by
code — see the 18 September backup tables in section 1.8.

### 5.8 "Where are the numbers we bought before the warehouse existed?" — nowhere

27 of the 71 ownership rows have no warehouse row at all. The warehouse's first
row was created on 2026-09-11; the oldest ownership row is 2026-07-27. So the
warehouse does not know about roughly 38% of the estate, and any figure it prints
— including the *"$39.90 per month, before margin"* on the super-admin screen —
describes only the part it can see.

### 5.9 "How many numbers do we hold at the carrier?" — cannot be answered from our own data

Neither table is a reconciliation against DIDWW. The 20 September audit recorded
that `GET /api/did/list` on `api2.mycountrymobile.com` returns the entire DIDWW
wholesale account **unauthenticated** — every number we hold, with `terminated`,
`blocked`, `capacity_limit`, `expires_at` and free-text descriptions naming other
brands. That is a security matter for the Security Engineer, but it is also the
only place a true carrier-estate count exists, and nothing reconciles it against
`did_inventory` or `did_numbers`.

**NOT CHECKED in this session.** I attempted to re-measure the carrier estate and
the tooling refused the outbound production read. The 20 September measurement
stands as the most recent, and I did not reproduce it.

Separately, the nightly purge has **never once completed**. On 181, every night:

```
CRON:- cleanupDeletedDIDNumbersCron found 11 soft-deleted DID numbers older than 7 days.
CRON:- cleanupDeletedDIDNumbersCron completed. Processed=0, Failed=11.
```

Ten fail because the owning company's database record is gone, so the guard
refuses; they are never handed back to the carrier and **DIDWW keeps billing us**,
some since 28 August. One fails on the schema drift in `deleted_did_numbers`
(section 4, row 10f) and is therefore re-released to the carrier every single night
and never archived.

### 5.10 "Who did this?" — mostly answerable for ownership, never for stock

The ownership audit trail is real but misses 22 of 23 releases (section 4.1). The
warehouse has **no audit trail at all** — no record of who bought stock, held it,
claimed it, or ran the restock script that spends money at a carrier.

### 5.11 Porting does not exist

Checked three ways on 181, each with controls:

| Check | Result | Control |
|---|---|---|
| MySQL tables matching `%port%` or `%loa%` | 25 hits, **all of them `report_schedules`** — the substring inside "report" | Positive: tables matching `%did%` = **9**. Invented `%zzqqx9f3a%` = 0 |
| Porting routes in deployed `default-api` | 0 real hits — every match is the word `supporting_document` | Positive: `delete-did` routes = **2**. Invented = 0 |
| Porting strings in `admin-portal` `src/` | `port-in` 0 files · `port_in` 0 · `port-out` 0 · `reclaim` 0 | Positive: `did` = **75 files**. Invented = 0 |

**There is no port-in, no port-out, no LOA record, no porting status and no
porting screen anywhere on this platform.**

---

## 6. What I did not check

Stated plainly, because on this project unchecked things are labelled unchecked.

- **I did not sign in to either console.** Nothing here comes from clicking a
  screen. Screen-level statements come from reading the router and the components,
  and from the 21 September screens audit where it is cited.
- **I made no authenticated API calls, and no write of any kind.**
- **I did not re-measure the DIDWW carrier estate.** The attempt was refused by
  tooling. Section 5.9 relies on the 20 September measurement.
- **The writer that sets `status='D'`** was inferred from the readers and the
  71-of-71 correlation, not seen directly.
- **`sms-api` company scoping** on the `from`/`to` thread queries — the `$or`
  clauses were read; whether a `company_uuid` filter sits alongside them was not
  confirmed. That single check decides whether section 4 row 7 is a real
  cross-tenant exposure or merely untidy. **This is the highest-value unchecked
  item in the document.**
- **Voicemail box → number binding.** Established only that the dialplan imports
  `voicemail_inbox` (`:28`) and that voicemail lives on disk per company (`:5917`).
  How a mailbox is keyed was not traced.
- **`did_move_backup_20260917`** (7 rows) — what that manual move was, and whether
  it left anything inconsistent.
- **Whether a purchase writes anything into the per-tenant `mcm_*` database.**
  `completeDidProcess` was not traced end to end. The tenant-database census in
  section 3.1 says it should not, but that is not the same as having watched it.
- **Where the outbound carrier list actually comes from.** `datastore.Carriers` /
  `call_carriers_uuid` (`fs-xml-api/internal/datastore/datastore.go:421`) is not in
  MySQL on 181 — every database was searched for a table matching
  `carrier|trunk|gateway` and none exists, with `did_numbers` as the positive
  control correctly returning exactly one hit and an invented control returning 0.
  It may be SQLite, a config file, or another host. Not established.
- **The `admin-portal` DIDWW and stock screens as deployed.** `admin-portal` is not
  under `/var/www/prod` on 181 (it is a static build under `/var/www/admin-unified`),
  so nothing about it was confirmed by running it.
- **The sibling console `admin-ucaas2`** on the same host — whether it can also
  write to these numbers.
- **Whether `Plan.did_count` is enforced anywhere**, as opposed to being a display
  field.
- **The controller bodies of the 16 files in section 4 row 10g** were not read.
- **`fax_number_coverage`, `did_countries_package_cost`** and the four dated
  `*_backup_2026*` tables were seen but not analysed.
- **I did not read all 274 files** of `admin-portal`, nor all of `default-api`.

---

## 7. Index of hosts and evidence

| Short name | Host | What was read here |
|---|---|---|
| **181** | `104.194.8.181`, hostname `reliablesite` | `/var/www/prod/default-api/dist` (the running API), `/var/www/admin-unified/dist` (the running console), `/opt/fs-xml-api-1.2.5/dialplan_service.py` (the running dialplan), `/opt/did-inventory/stock-inventory.js` (the restock script), `/opt/cdr-ingest.py`, MySQL 8.4.11 on `127.0.0.1:3306`, nginx `/etc/nginx/conf.d/`, pm2 and systemd state |
| **215** | `134.119.214.215` | This repository `/home/ucaas/mycountrymobile-web`; the source mirrors `/home/ucaas/UCAAS/mcm-repos/{default-api, admin-portal, campaign-api, sms-api, platform-api, dialplan-router}`; nginx `/etc/nginx/` |
| — | `142.93.121.121` | **Not touched.** Nothing here comes from it |

**Where 215 and 181 disagree, 181 wins**, and it disagrees in three places that
matter: the inventory controller (section 2.4), `admin/did/add` being commented
out in production (section 2.3), and the dialplan itself (181's copy is 6,944
lines, md5 `22be917025c0fb7b5d84f815a3f76630`; 215's mirror is 6,755 lines, md5
`390acb4386a1696ad8fb7ade24bd4449`).

---

*Mapped by the Full-Stack Engineer, 22 September 2026. Nothing here is CONFIRMED —
that is the Auditor's word, not mine. Every claim names the host it came from, and
every absence claim carries the control that proves the search could have found
something.*

---

## Addendum, 23 September 2026 — half of §6b is already built, and the two documents each missed a twin

**Not my work.** Reported by the session working `security/lane-u-did-list-auth-20260920`
after I flagged §3.1 and §5.3 to them. Recorded here because this document cites
`docs/AUDIT-NUMBERS-2026-09-20.md` §6b, and anyone reading §6b as six pieces of
fresh work would be wrong. **CLAIMED, not CONFIRMED** — it is a document-to-patch
mapping plus one live structural check on 181, and none of it was tested
cross-tenant, which would need the owner's say-so.

### §6b's six against Lane K's built patch (`security/lane-k-tenant-isolation-20260920`, `11ad2592`)

| Route | State |
|---|---|
| `POST /api/did/call-forwarding` | **covered** — two edits, pre-read and write |
| `POST /api/did/remove-forward-call-actions` | **covered** — pre-read scoped |
| `GET /api/numbers/release/:uuid` | **covered** — scoped write, 404 on miss |
| `DELETE /api/did/delete-did/:did_number` | **not covered** — see the twin below |
| `POST /api/did/remove-assign-did` | **not covered** (`unassignDidNumber`, `DidController.js:71`) |
| `POST /api/did/assign-did/:uuid` (person) | **not covered** (`DidController.js:1007`) |

Of the three platform-wide `User.update({caller_id: null})` writes, `DidController.js:883`
and `:1091` are covered; `DidwwController.js:506` is not.

### The twin-route gap — the part worth acting on

There are **two** delete-did routes, on two routers, backed by two different
controller copies that both define `deleteDIDNumber`:

| Router | Route | Controller |
|---|---|---|
| `didRoute.js:37` | `DELETE /api/did/delete-did/:did_number` | `DidwwController.deleteDIDNumber` |
| `didWRoute.js:42` | `DELETE /api/didw/delete-did/:did_number` | `DidwwControllerOwn.deleteDIDNumber` |

**Lane K patched `DidwwControllerOwn` — the `/api/didw` one. §6b cites
`DidwwController.js:503-505` — the `/api/did` one.** Each document caught a
different twin and neither mentions the other exists. Both copies still carry one
unscoped `caller_id: null` write (1 each, against an invented-string control of 0
on the same file).

So Lane K's `deleteDIDNumber` edit is **not inert** — it is bound and real. It
simply covers the sibling route rather than the one §6b named.

### A seventh that §6b does not carry

Lane K found `addDidToReceptionist` in `AIController.js`, which §6b omits. Lane K
calls it the sharpest of the set: it points **another company's number at the
caller's own AI agent**, redirecting that company's live inbound calls rather than
merely breaking them. Presenting §6b as the complete set drops this one in the gap
between the two documents.

### What this does and does not say

"Not covered" means Lane K's patch does not touch that path. **It does not mean
the path was proven exploitable** — nobody has tested any of these cross-tenant.
The reporting session is not picking this up as a build; it belongs to whoever owns
Lane K. My §5.3 three-live-numbers finding and the unassign/routing split are
outside what they looked at and they explicitly did not speak to them.
