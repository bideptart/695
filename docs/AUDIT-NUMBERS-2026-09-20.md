# Numbers — full audit, 20 September 2026

Read-only audit of all seven Numbers routes: screen → API → database → switch.
Nothing was changed, bought, released or deployed.

**Hosts named for every piece of evidence.**

| Short name | Host | What was read here |
|---|---|---|
| **215** | `134.119.214.215` | This repo, `/home/ucaas/mycountrymobile-web` (the session's working directory) |
| **181** | `104.194.8.181` (`hostname` = `reliablesite`) | `default-api` runtime `/var/www/prod/default-api/dist`, MySQL `mycountrymobile_db` on `127.0.0.1:3306`, the live dialplan `/opt/fs-xml-api-1.2.5/dialplan_service.py`, pm2 logs |
| **public API** | `api2.mycountrymobile.com` | Unauthenticated HTTP probes |
| **public web** | `unified.mycountrymobile.com` | The served JS bundles |

`142.93.121.121` was **not** touched. Nothing here comes from it.

### Proof the code read is the code running

| Thing | File mtime (181) | Process start (181) | Newer? |
|---|---|---|---|
| `dist/routers/didRoute.js` | 2026-09-14 14:10:45 | pm2 `default-api` pid 2089285, **Sat 19 Sep 13:50:20** | yes |
| `dist/controllers/DID/DidController.js` | 2026-09-15 11:01:11 | same | yes |
| `dist/controllers/DID/DidwwController.js` | 2026-09-03 11:51:25 | same | yes |
| `dist/lib/numberRelease.js` | 2026-09-15 11:01:11 | same | yes |
| `/opt/fs-xml-api-1.2.5/dialplan_service.py` | 2026-09-20 02:39:36 | pid 2919376, **Sun 20 Sep 02:55:56** | yes |

---

## 1. The real route → component mapping

**Seven routes. Three components.** The folder names do not match the routes because
five routes are one component reading the view out of the URL.

| Route (`/admin-settings/…`) | Router line (215) | Component (215) | Reality |
|---|---|---|---|
| `numbers` (index) | 1167–1170 | — | `<Navigate to="all">` |
| `numbers/all` | **1173** | `src/pages/admin-settings/numbers/number-list/index.tsx` view `all` | The one full list |
| `numbers/in-use` | 1185 | same component, view `in-use` | **Filter of the same endpoint** (`type=in_use`) |
| `numbers/by-line` | 1200 | same component, view `by-line` → renders `src/pages/admin-settings/numbers/by-line/index.tsx` | Same data, regrouped client-side |
| `numbers/inventory` | 1264 | same component, view `inventory` | **Filter of the same endpoint** (`type=inventory`) |
| `numbers/released` | 1252 | same component, view `released` | **Different table, different endpoint** + `pending-release-panel.tsx` |
| `numbers/identities` | 1210 | `src/pages/admin-settings/numbers/identities-and-address-page-layout/index.tsx` | One component, three routes (`identities`, `addresses`, `verifications`) as tabs |
| `numbers/coverage` | **1155** | `src/pages/admin-settings/call-coverage/index.tsx` | **Not under `numbers/` at all.** That is why the folder search found nothing |

### The "two routes for All numbers" premise is wrong

The brief says `admin-settings/numbers/all` appears at **lines 541 and 1173**.
Line 541 is **not** a Numbers route. It is `path: 'all'` inside
`video → recordings → all`, rendering `<AllRecording />` behind
`guard={{ feature: 'video.access.RECORDING' }}`. Nearest ancestor `path:` lines
before 541 are 509 (`video`) and 538 (`recordings`).

**There is exactly one `numbers/all` route, at line 1173.** Nothing to fix.

### Folders that are not screens

`all-numbers/` (the buy drawer), `assign-did/`, `edit-label/`,
`set-number-forwarding/` are **dialogs and drawers opened from the list**, not
routes. None of them has a route of its own.

---

## 2. The capability table

One row per thing a Numbers screen offers. "Acts?" is the column that matters.

Legend: **W** = WORKING · **NW** = NOT WORKING (saves, nothing acts) · **P2** = PHASE 2 · **CVRO** = CANNOT VERIFY READ-ONLY

| # | Screen | What it offers | What is stored | What reads it (file:line, host) | Acts? | Verdict |
|---|---|---|---|---|---|---|
| 1 | All / In use / Unused / By line | List numbers | `did_numbers` (MySQL, 181) | `dist/controllers/DID/DidController.js:288` `list()` via `POST /api/numbers/list` (181) | Yes | **W** |
| 2 | All numbers | Search box | — | `DidController.js:288` — `where[Op.or]` | Yes on `all` / `inventory` | **W** |
| 3 | **Numbers in use** | Search box | — | `DidController.js:288` — the `in_use` filter **reassigns `where[Op.or]`**, discarding the search clause set a few lines above | **No** | **NW** — the search box on `/numbers/in-use` filters nothing |
| 4 | All / In use | Set forwarding | `did_numbers.forward_call_actions` | `POST /api/did/call-forwarding` → `DidController.js:847`; switch `dialplan_service.py:5293` (181) | Yes | **W** |
| 5 | Forwarding → destination types | VOICEMAIL, GREETING, EXTENSION, PHONE, IVR, QUEUE, DEPARTMENT, AI, HANGUP | `call_handling.business_hours` | `dialplan_service.py` branches at 5463 (AI), 5487/5751 (QUEUE), 5505/5737 (IVR), 5533–5607 (EXTENSION), 5626 (DEPARTMENT), 5714 (VOICEMAIL), 5800 (PHONE), 5841 (GREETING/MESSAGE), 5858 (HANGUP) (181) | **Yes — all nine** | **W** |
| 6 | By line | Banner "AI calls are not connected yet" (`NOT_CARRIED_OUT = ['AI']`) | — | The AI branch **exists** at `dialplan_service.py:5463` and bridges to LiveKit SIP | Claim is false | **Stale honesty label** — fix the banner |
| 7 | Forwarding → closed hours | Closed-hours destination | `call_handling.closed_hours` | `dialplan_service.py:5407`, `:5589` (181) | Yes | **W** |
| 8 | Forwarding → opening hours | Number's own schedule | `condition.operational_hours` | `number_operational_hours()` `dialplan_service.py:2404`, used at `:5388` (181) | Yes | **W** |
| 9 | Forwarding → geo routes | Prefix → destination | `geo_routes` | `geographic_route()` `dialplan_service.py:5225`, called at `:5328` (181) | Yes | **W** |
| 10 | Forwarding → media | Welcome / hold / voicemail audio | `media` | `call_audio_actions(..., did_media=…)` `dialplan_service.py:5618`, `:5707` (181) | Yes | **W** |
| 11 | Forwarding → "Allow Caller ID" allow-list | Country/area-code allow-list | `settings.callerId` | **Nothing.** `grep -c callerId dialplan_service.py` = 1, and that one hit (`:4774`) is an unrelated Mongo campaign query. Control: `geo_routes` = 2 in the same file | **No** | **NW** |
| 12 | Forwarding → "Display number" / masking | Incoming display + masking | `settings.display_number` | **Nothing on the number.** The switch's `display_number_caller_id()` (`dialplan_service.py:424`) resolves company → office → person policy and never reads the DID blob | **No** | **NW** |
| 13 | All / In use | Assign to person | `did_numbers.user_uuid`, `forward_call_actions`, `users.caller_id` | `POST /api/did/assign-did/:uuid` → `DidController.js:935`; switch rings the extension | Yes | **W** |
| 14 | (API only) | Assign to a **room phone** | same + `owner_type='room'` | `DidController.js:935` `target_type === "room"` branch (181) | Yes, but **`target_type` appears 0 times in `src/`** — the web app never sends it | **NW / unreachable** — built 15 Sep, no screen offers it |
| 15 | All / In use | Remove assignment | `user_uuid = null` **only** | `POST /api/did/remove-assign-did` → `unassignDidNumber` `DidController.js:71` | Yes, but see §4 | **W with a one-way door** |
| 16 | All / In use | Swap number | two existing calls in safe order | `swap-number-dialog.tsx:138–139` → assign then unassign | Yes | **W** |
| 17 | All / In use | Remove forwarding | `forward_call_actions = null` | `POST /api/did/remove-forward-call-actions` → `DidController.js:1053` | Yes | **W** |
| 18 | All / In use | Edit label | `did_numbers.did_name` | `PATCH /api/did/:uuid` → `DidController.js:443`. **Live** on api2: unauthenticated PATCH returns **401**, control `PATCH /api/did/zzz/not-a-route` returns **404** | Yes | **W** |
| 19 | All / In use | "Add label" link on an unrouted number | — | `canEditLabel()` `src/lib/number-labels.ts:327` refuses a number with no `forward_call_actions` — a rule from the old blob-based label, obsolete since the `did_name` column route shipped | Blocked for no reason | **NW** — stale guard |
| 20 | All numbers | **Make main number** | tenant `company_settings` section `numbers` | `company_main_number()` `dialplan_service.py:253`; used for outside-forward and mobile caller ID | Yes | **W** — 5 of 82 tenants have set one |
| 21 | All numbers | Features column | `did_numbers.features` (json) | Nothing records it at purchase | — | **Honest already** — says "Not recorded" |
| 22 | All numbers | Export CSV | — | client-side from `allNumbersList` | Yes | **W** |
| 23 | All / In use | **Release number** | carrier termination **now**, then `deleted_at` | `DELETE /api/did/delete-did/:did_number` → **`DidwwController.js:494`** (181) | Yes — but **not what the dialog says**. See §3 | **NW / dangerous** |
| 24 | Released | Archive list | `deleted_did_numbers` (17 rows, 181) | `GET /api/did/released-number-listing` → `DidController.js:1325` | Yes | **W** |
| 25 | Released | "Leaving the account soon" + Bring back | `deleted_at` inside the window | `GET /api/did/pending-release` → `DidController.js:398`; `POST /api/did/undo-release/:uuid` → `:423`. Used twice for real (`numbers.release.undo` ×2, `company_audit_logs`, 181) | Yes | **W**, but see §3 |
| 26 | Released panel | "kept for **30 days**" | — | The platform's value is **7** (`lib/numberRelease.js` `DEFAULT_RELEASE_COOLING_OFF_DAYS = 7`; `RELEASE_COOLING_OFF_DAYS` is **not set** in `/var/www/prod/default-api/.env`). Cron log: *"older than **7** days"* | Wrong number on screen | **NW** — honesty defect |
| 27 | Released | Nightly purge → carrier | archive + hard delete | `cleanupDeletedDIDNumbersCron` `dist/controllers/CronController.js:945`, scheduled `dist/app.js:296` at 02:30 UTC | **Runs and fails every night: `Processed=0, Failed=11`** | **NW** — see §4 |
| 28 | By line | Group numbers under their shared line | nothing new | client-side from the same list | Yes | **W** |
| 29 | By line | "Primary" badge | nothing — it is "first in the array" | — | Cosmetic | **Honest already** (the comment says so; the screen does not) |
| 30 | By line / All | "Texting" / SMS capability | nothing | — | — | **Honest already** — "Not recorded" |
| 31 | Identities | Create / edit / delete identity | `identities` (**0 rows**, 181) | `/api/identity/*` → `IdentityController` | CRUD works | **CVRO** — never exercised on production |
| 32 | Addresses | Create / edit / delete / upload proof | `identity_address` (**0 rows**), `identity_proofs` (**0 rows**) | `/api/identity/address/*` | CRUD works | **CVRO** |
| 33 | Verifications | List registrations | `did_address_verifications` (**0 rows**) | `GET` via `didIdentityVerificationList` | Renders empty | **CVRO** — and honest about it |
| 34 | Verifications | `verification_status` on a number | `did_numbers.verification_status` — **47 of 47 live rows are `awaiting`** | Only writer is `IdentityController.js:1041`, reached by **`POST /api/identity/did/assign/callback`** (`IdentityRoute.js:92`) which has **no `AuthMiddleware` and no signature check** | Never fired | **NW** + security item |
| 35 | Identities & addresses | Emergency address | — | **Not on this screen.** The E911 panel is `src/pages/admin-settings/company/company-emergency-address.tsx`, route `/admin-settings/company/emergency-address` | — | See §5 |
| 36 | Call coverage | "Would a caller get through" — numbers, extensions, greetings | reads only | `src/pages/admin-settings/call-coverage/index.tsx`; `evaluateNumber` / `evaluateUser` in `src/lib/call-standard.ts` | Yes | **W** |
| 37 | Call coverage | Apply standard / add missing voicemail | `forward_call_actions` | `callForwarding` → `DidController.js:847` → switch | Yes | **W** |
| 38 | Call coverage | Generate a voicemail greeting | greeting record | `src/lib/voicemail-greeting.ts` | Yes | **W** |
| 39 | All screens | Route permission `virtual_numbers.action.view` | user feature tree | `src/router/protected-route.tsx:74` (browser only) | Browser only | **"In this app only"** — see §6 |
| 40 | All write actions | Per-action permissions (buy / release / assign / forwarding) | role tree | `dist/routers/didRoute.js` — **every** `RequirePermission(...)` passes `{ mode: "report" }` | **Logs, never refuses** | **NW** — see §6 |
| 41 | All write actions | Audit trail | `company_audit_logs` (181) | `dist/middlewares/AuditTrail.js:120` `NUMBER_RULES` | Yes — 344 number rows, latest 19 Sep 13:26 | **W** |
| 42 | Numbers ↔ billing | Monthly charge | `did_numbers.monthly_cost` + `renewal_date` | `didPlanRenewalCron` `dist/controllers/CronController.js:1928`, `dist/app.js:284`, 00:10 UTC, Stripe | Yes | **W** |
| 43 | Numbers ↔ licences | Does a number consume a seat? | `company_licenses` is `(company_uuid, user_uuid, is_license_revoked)` — **no number column** | — | **No** | **Not a licence.** See §7 |
| 44 | Fax numbers | `is_fax_enabled` badge, fax numbers in the list | `did_numbers.is_fax_enabled` (**0 live rows today**) | **`grep -i fax dialplan_service.py` = 0** (control: `toll_fraud` = 2). Fax is not in the switch at all — it goes to Telnyx | — | **CVRO** — see §8 |

---

## 3. The single most important finding: Release does not do what the screen says

### What the screen says (live on `unified.mycountrymobile.com`)

The number-list chunk `assets/index-B3bV_ejk.js` (fetched today, 42,136 bytes)
contains, each exactly once, with `zzz-not-a-real-marker-9f3a` returning 0 as the
negative control:

> "Release this number? It stops taking calls now and is **kept for 30 days**, during
> which you can **bring it back from the Released tab**."

### What the platform does

`releaseDidToCarrier` → `DELETE /api/did/delete-did/:did_number`
(`src/services/api/routes.tsx:1048`). On 181, `dist/routers/didRoute.js:22` binds
that path to **`DidwwController.deleteDIDNumber`** (`:494`), whose working body is
lines 503–506:

```js
const fetchedId = await findDidNumber(did_number);   // carrier lookup
await releaseDidNumber(fetchedId);                   // PATCH DIDWW terminated: true  ← NOW
await DIDNumber.update({ deleted_at: new Date(), forward_call_actions: null, settings: null },
                       { where: { did_number } });   // ← no company_uuid
await User.update({ caller_id: null }, { where: { caller_id: did_number } });
```

Three separate faults:

1. **The carrier termination is immediate.** `releaseDidNumber()`
   (`dist/helpers/didHelper.js:324`) PATCHes DIDWW with `terminated: true` before
   anything is soft-deleted. The row then shows in "Leaving the account soon" with a
   **Bring back** button — for a number that is already gone at the carrier. The
   cooling-off is a local illusion.
2. **It is not scoped to the caller's company.** `where: { did_number }` only. Any
   signed-in user of any of the 82 tenants can release any number on the platform if
   they know the digits.
3. **It fails outright for a number the carrier does not have.** `findDidNumber`
   returns `undefined` when absent; `PATCH dids/undefined` 404s, the promise rejects,
   the local update never runs and the browser gets a 500. The 15 Sep note in
   `DidwwControllerOwn.js:1305` records that **23 of 28** soft-deleted rows were absent
   at the carrier — so this is the common case, not the edge case.

### The correct version exists and is not wired up

`DidwwControllerOwn.deleteDIDNumber` (`dist/controllers/DID/DidwwControllerOwn.js:1436`,
written 15 Sep) does it properly: company-scoped, soft-delete only, carrier release
left to the nightly cron, correct message using `RELEASE_COOLING_OFF_DAYS`.

It is bound only to **`DELETE /api/didw/delete-did/:did_number`**
(`dist/routers/didWRoute.js:42`). The frontend calls `/api/did/`, not `/api/didw/`.

Proof, with control:

```
routers/didRoute.js:21   const { billingDetails } = new DidwwControllerOwn(); ← control, Own IS used here
routers/didRoute.js:22   const { … deleteDIDNumber … } = new DidwwController();
routers/didRoute.js:37   didRoute.delete("/delete-did/:did_number", …, catchErrors(deleteDIDNumber));
```

### And the cooling-off number on screen is wrong anyway

`RELEASE_COOLING_OFF_DAYS` is **not set** in `/var/www/prod/default-api/.env` (checked;
control: the same file has 9 `DB_`/`DID_WW` lines and does set `PERMISSION_ENFORCE`).
So `DEFAULT_RELEASE_COOLING_OFF_DAYS = 7` applies. The nightly log on 181 says
**"older than 7 days"**. The confirm dialog says 30.

`pending-release-panel.tsx` reads `cooling_off_days` from the API and is therefore
right; the **confirm dialog hardcodes 30** and is wrong. Two screens, two answers.

---

## 4. The lifecycle we actually implement, and every one-way door

### States a number can hold

| State | How it looks in `did_numbers` (181) | Which screen shows it | Count today |
|---|---|---|---|
| Unsold stock | separate table `did_inventory` | none | 52 |
| Owned, unassigned, unrouted | `deleted_at` NULL, `user_uuid` empty, `forward_call_actions` empty | **Unused** | **1** |
| Owned, routed to a shared line | `forward_call_actions` set, `user_uuid` empty | All / In use / By line | 11 |
| Owned, held by a person | `user_uuid` set | All / In use | 35 |
| Cooling-off | `deleted_at` set, `status='D'` | **Released → "Leaving the account soon"** | 23 |
| Archived | row in `deleted_did_numbers` | **Released** table | 17 |

`owner_type` (derived, written by the model's `beforeSave` / `beforeBulkUpdate` hooks):
person 37 · queue 4 · menu 3 · outside 1 · none 2. **No `group`, no `room`.**

### What moves a number

| Transition | Endpoint (181) | Company-scoped? |
|---|---|---|
| Buy | `POST /api/did/create-order`, `/buy-virtual-did`, `/complete-did-process`, `/inventory/claim` | yes |
| Assign to person | `POST /api/did/assign-did/:uuid` → `DidController.js:935` | **NO** (see §6) |
| Assign to room phone | same, `target_type: "room"` | yes — but unreachable from the UI |
| Point at a menu | `POST /api/did/assign-to-ivr` → `DidController.js:1136` | yes |
| Set / change routing | `POST /api/did/call-forwarding` → `DidController.js:847` | **NO** |
| Remove assignment | `POST /api/did/remove-assign-did` → `DidController.js:71` | **NO** |
| Remove forwarding | `POST /api/did/remove-forward-call-actions` → `DidController.js:1053` | **NO** |
| Release | `DELETE /api/did/delete-did/:did_number` → `DidwwController.js:494` | **NO** |
| Bring back | `POST /api/did/undo-release/:uuid` → `DidController.js:423` | yes |
| Nightly purge → carrier + archive | `cleanupDeletedDIDNumbersCron`, 02:30 UTC | n/a |
| Lapse | `didPlanRenewalCron`, 00:10 UTC — soft-deletes numbers 30 days past `renewal_date` when the plan is not ACTIVE | n/a |

### One-way door #1 — "Remove assignment" leaves the number ringing the person you removed

`unassignDidNumber` (`dist/controllers/DID/DidController.js:71`, the write at `:114-118`) clears **only**
`user_uuid`:

```js
await DIDNumber.update({ user_uuid: null }, { where: { uuid: findDid.uuid } });
```

`forward_call_actions` is untouched, so the number still routes
`{"type":"EXTENSION","value":"<their extension>"}`. The consequences:

- The switch keeps ringing the removed person's desk (`dialplan_service.py:5607`).
- The number does **not** appear in **Unused** (the `inventory` filter requires an empty
  `forward_call_actions`).
- It cannot be given to anyone else: `assignDid`'s spare-pool lookup requires an empty
  `forward_call_actions`, so the server answers *"DID number is already assigned."*
- The only way out is to also press **Remove forwarding**, which the confirm dialog
  never mentions.

**Proven on production data (181), with a control:**

```
numbers with no owner but still routed to a named extension : 3
control (live numbers whose blob mentions EXTENSION at all)  : 40
```

The three: `+16469348292` → ext 3640 "Shyam Chauhan"; `+18176769285` → ext 1000
"Sainath Marsani"; `+13025205893` → ext 1000 "Shyambihari Chauhan".

### One-way door #2 — the cooling-off purge has never once completed

`cleanupDeletedDIDNumbersCron` runs nightly and writes, every night, in
`/root/.pm2/logs/default-api-out-23.log` (181):

```
CRON:- cleanupDeletedDIDNumbersCron found 11 soft-deleted DID numbers older than 7 days (cooling-off over).
CRON:- cleanupDeletedDIDNumbersCron completed. Processed=0, Failed=11.
```

`default-api-error-23.log` gives two distinct reasons:

- **10 numbers** — `skipping DID +1… because company db_name was not found`. The owning
  company row is gone, so the guard refuses. These are never handed back to the carrier
  and never archived. **The carrier keeps billing them.**
- **1 number** (`+17822223341`) — `failed to archive/purge … notNull Violation:
  DeletedDIDNumber.did_country cannot be null`. A schema mismatch between
  `did_numbers.did_country` (nullable) and `deleted_did_numbers.did_country`
  (NOT NULL). This one *is* released at the carrier each night
  (`wholesale_api_logs.action='releaseNumber'`, 22 successes, most recent
  **2026-09-20 02:30:00**) and then fails to archive, so it is re-released forever.

`SELECT COUNT(*) FROM did_numbers WHERE deleted_at <= NOW() - INTERVAL 7 DAY` = **11**.
Twelve more (soft-deleted 2026-09-18 11:10:26) reach the window on 25 September and will
hit the same wall.

### One-way door #3 — a campaign's capture is unwound at the switch but never in the database

CC-9 is genuinely fixed **on the switch**: `campaign_routing_in_force()`
(`dialplan_service.py:4899`) walks back to the number's pre-campaign rule whenever the
campaign is not `PROCESSING`, or is gone entirely.

But nothing rewrites the stored blob. `campaign_routed` appears **0 times** in
`default-api` (control: 161 of 2,713 `.js` files mention "campaign") and **0 times** in
`campaign-api`'s bundle (control: `CAMPAIGN` = 9 in the same file). The state lives in
MongoDB `campaigns.settings.inbound`.

So on 181 today: **6 of 47 live numbers** still carry `campaign_routed` in
`forward_call_actions` (control: 46 carry `business_hours`). The switch routes them
correctly; **every Numbers screen shows them pointing at a campaign queue that may no
longer exist**, and — because `forward_call_actions` is non-empty — they can never be
released or reassigned without a manual Remove forwarding. The dialplan's own comment
names `+16313091186` as a number in exactly this state; its DB row still says
`owner_type = queue`.

### Not a one-way door

Bring back works and has been used twice (`numbers.release.undo`, 15 Sep). It is
correctly company-scoped and correctly bounded by the window.

---

## 5. Emergency address

**The board's line is about a Company screen, not a Numbers screen.**

- `Numbers → Identities & addresses` is the **carrier identity / service-address**
  record (DIDWW), and carries no emergency warning — correctly, because it is a
  different thing. `grep -i emergency` across `src/pages/admin-settings/numbers/` = 0.
- The E911 panel is `src/pages/admin-settings/company/company-emergency-address.tsx`,
  route `/admin-settings/company/emergency-address`.

**The warning is still true.** On 181, `grep -c 911 dialplan_service.py` = 1 and that
hit is a phone number inside a comment (`+16313091186`); `grep -i emergency` = 0.
Control: `toll_fraud` = 2 in the same file. **The live dialplan has no emergency-call
handling of any kind.**

The screen's wording is accordingly accurate and should be left alone:

> "A 999 or 911 call does not use it, and responders are not sent it — so keep a normal
> phone or a mobile available for emergencies."
> "I understand this address is only written down. It does not route emergency calls…"

---

## 6. Authorisation and tenant scoping

### 6a. Every Numbers permission check is in shadow mode

`/var/www/prod/default-api/.env:104` sets `PERMISSION_ENFORCE=enforce`. But
`RequirePermission` (`dist/middlewares/PermissionGuard.js`) reads

```js
const mode = options.mode || mcmPermissionModeStrict(process.env.PERMISSION_ENFORCE);
```

— the **per-route override wins**. And every single Numbers route passes it:

```
didRoute.js:36  create-order                  RequirePermission("…action.buy",               { mode: "report" })
didRoute.js:37  delete-did/:did_number        RequirePermission("…action.release",           { mode: "report" })
didRoute.js:45  assign-number                 RequirePermission("…action.assign_number",     { mode: "report" })
didRoute.js:46  assign-did/:uuid              RequirePermission("…action.assign_number",     { mode: "report" })
didRoute.js:47  remove-assign-did             RequirePermission("…action.assign_number",     { mode: "report" })
didRoute.js:48  remove-forward-call-actions   RequirePermission("…action.remove_forwarding", { mode: "report" })
didRoute.js:50  assign-to-ivr                 RequirePermission("…action.set_forwarding",    { mode: "report" })
didRoute.js:51  release-forwarding/:did_number RequirePermission("…action.remove_forwarding",{ mode: "report" })
didRoute.js:53  undo-release/:uuid            RequirePermission("…action.release",           { mode: "report" })
didRoute.js:56  call-forwarding               RequirePermission("…action.set_forwarding",    { mode: "report" })
didRoute.js:76  PATCH /:uuid                  RequirePermission("…action.update_forwarding", { mode: "report" })
```

The guard's own header says report mode "log[s] 'would have refused', let it through".
So **no Numbers permission is enforced today.** The whole area is "in this app only":
the buttons hide, the API does not refuse. The platform moved to `enforce` and these
routes were left behind.

`POST /api/numbers/list` — the endpoint all five list views use — has **no
`RequirePermission` at all** (`dist/routers/numberRoute.js:14`), only `AuthMiddleware`.

### 6b. Tenant scoping — six write paths are not scoped to the caller's company

There is **no global read-side tenant scope**. Control sweep of `default-api/dist`
(excluding `node_modules` and `.bak*`):

```
beforeFind        : 0 files
beforeCreate      : 0
beforeUpdate      : 0
afterCreate       : 3   ← control passes, the sweep works
beforeBulkUpdate  : 1   ← models/DIDNumber.js, and it only writes owner_type/owner_uuid
```

So the absence of `company_uuid` in a `where` clause is real, not an artefact.

**Properly scoped** (the control that proves the reading is sound — these are in the
same files): `list` (`:288`), `update` (`:443`), `pendingRelease` (`:398`),
`undoRelease` (`:423`), `releasedNumberListing` (`:1325`), `assignToIvr` (`:1136`),
`setDefaultDid` (`:1106`), and `assignDid`'s **room** branch (`:945`).

**Not scoped:**

| Endpoint | Code (181) | What a signed-in user of any tenant can do |
|---|---|---|
| `POST /api/did/call-forwarding` | `DidController.js:861` `findOne({where:{uuid}})`, `:877` `update({where:{uuid}})` | Repoint **any** number on the platform at their own extension, given its uuid |
| `POST /api/did/remove-forward-call-actions` | `DidController.js:1063` `findOne({where:{uuid}})` | Wipe any number's routing |
| `POST /api/did/remove-assign-did` | `unassignDidNumber` `DidController.js:71` — matches on `did_number` only | Take any number off its owner |
| `POST /api/did/assign-did/:uuid` (person branch) | `DidController.js:1007` — the spare-number lookup has **no** `company_uuid` (the room branch on the same method does) | Pull another tenant's spare number onto their own user |
| `DELETE /api/did/delete-did/:did_number` | `DidwwController.js:503-505` | Release any number, terminating it at the carrier |
| `GET /api/numbers/release/:uuid` | `DidController.js:483` `update({forward_call_actions:null},{where:{uuid}})` | Wipe any number's routing. Not called by the web app — the endpoint is live regardless |

Three of these additionally run a **platform-wide** `User.update({ caller_id: null }, {
where: { caller_id: { [Op.in]: candidates } } })` with no company filter
(`DidController.js:883`, `:1091`; `DidwwController.js:506`) — clearing the outbound
caller ID of users in **other** companies whose caller ID happens to match.

**Not tested against another tenant** — that would be a cross-tenant write and the audit
is read-only. **CANNOT VERIFY READ-ONLY.** The exact test, for a staging tenant or with
the owner's explicit say-so: sign in as tenant A, take a `uuid` from tenant B's
`did_numbers`, `POST /api/did/call-forwarding` with it, and check whether tenant B's
number moved.

### 6c. Live, unauthenticated: the whole carrier inventory

`dist/routers/didRoute.js:25` — `didRoute.get("/list", catchErrors(list))` with **no
`AuthMiddleware`**. Probed on `api2.mycountrymobile.com` today:

```
GET /api/did/list            → 200, 100,703 bytes
GET /api/did/owned-list      → 200, 100,703 bytes
GET /api/did/pending-release → 401 {"message":"Authorization header missing"}   ← control
```

The body is our DIDWW wholesale account: every number we hold, with `number`,
`terminated`, `blocked`, `capacity_limit`, `expires_at`, and free-text descriptions
naming other brands (`"Callmama Dev Voice, SMS"`). This is an unauthenticated disclosure
of the whole carrier estate. **Not ours to fix in this lane — hand to the Security
Engineer.**

Also unauthenticated and not obviously intended: `POST /api/identity/did/assign/callback`
(`dist/routers/IdentityRoute.js:92`) writes `did_numbers.verification_status` from an
unsigned body. It is inert only because `did_address_verifications` has 0 rows.

---

## 7. How Numbers joins to billing

**A number is not a licence and not a seat.** `company_licenses` on 181 is
`(uuid, company_uuid, user_uuid, is_license_revoked, …)` — 2,160 rows, one per person,
**no number column**.

A number is billed on its own row:

- `did_numbers.monthly_cost` + `renewal_date`.
- `didPlanRenewalCron` (`dist/controllers/CronController.js:1928`, scheduled
  `dist/app.js:284`, 00:10 UTC) finds `renewal_date <= today`, looks up the company's
  **primary card** (`is_primary = 1`) and charges Stripe. `renewal_date` is advanced
  only by the `did_renew` Stripe webhook.
- `type = 'F'` ("included") numbers renew with the plan at no charge, and only while
  `plan_status = 'ACTIVE'`.
- `monthly_cost` of 0 is treated as a data fault: the date is advanced, nothing charged.

Two consequences worth stating plainly:

1. **A release that fails still costs money.** A soft-deleted row is excluded from the
   renewal cron (the model is `paranoid: true`), so we stop charging the customer — but
   until the purge terminates it at the carrier, **DIDWW keeps charging us**. The 11
   stuck numbers in §4 are in exactly that state, some since 28 August.
2. **The "no primary card" rule bites here too.** If a company has no `is_primary = 1`
   card the cron logs *"no primary card found"* and skips — the number is neither
   charged nor released.

Billing itself is **IN PROGRESS (owner)** and is not analysed further here. The two
items above are production defects in the *release* path, not billing features.

---

## 8. Fax numbers

`is_fax_enabled` numbers get a FAX badge, are excluded from the "Forwarded to" column,
and get a reduced action set. On 181 today there are **0 live fax-enabled numbers**
(`fax_number_coverage` has 112 coverage rows, which is catalogue data, not owned numbers).

`grep -i fax /opt/fs-xml-api-1.2.5/dialplan_service.py` = **0** (control: `toll_fraud` =
2). Fax is not in the FreeSWITCH dialplan at all; the fax path runs through Telnyx
(`/api/fax/*`, and a live Telnyx fax-connection probe is visible in `ps` on 181).

**CANNOT VERIFY READ-ONLY.** The exact test: buy one fax-capable Telnyx number on a test
tenant, send a fax to it, and confirm it lands in `Inbox → Fax`.

---

## 9. What the switch reads out of a number, exhaustively

`build_inbound_dialplan()` (`dialplan_service.py:5255`, host 181) reads exactly four
keys from `did_numbers.forward_call_actions`:

| Key | Read at | Set by which screen |
|---|---|---|
| `geo_routes` | `:5328` | Forwarding → Geo routes |
| `call_handling.business_hours` | `:5293` | Forwarding → Call handling |
| `call_handling.closed_hours` | `:5407`, `:5589` | Forwarding → Call handling |
| `media` | `:5618`, `:5707` | Forwarding → Media |
| `condition.operational_hours` | `:5388` via `number_operational_hours()` `:2404` | Forwarding → Condition |

Everything else the forwarding drawer saves into that blob — `settings.callerId`,
`settings.display_number`, `settings.recording`, `condition.transcription`,
`condition.ai_call_monitoring`, `did_info` — is **stored and never read on the number**.
(`did_info` = 0 hits, `callerId` = 1 unrelated hit, both against a `geo_routes` = 2
control in the same file.) Recording and display-number *are* honoured, but from the
company / office / person policy, not from the number.

---

## 10. Scorecard

| # | Screen | Renders & loads? | Saves? | Protected? | Anything acts? | Verdict |
|---|---|---|---|---|---|---|
| 1 | All numbers | Yes | Yes | Auth yes; **permissions report-only**; list endpoint ungated | Yes — switch, billing, audit | **WORKING**, with the Release defect (§3) |
| 2 | Numbers in use | Yes | Yes | same | Yes | **WORKING** except the **search box does nothing** (row 3) |
| 3 | Unused numbers | Yes | n/a | same | Yes | **WORKING** — but misses the 3 orphans of §4 |
| 4 | Numbers by line | Yes | label only | same | Yes | **WORKING**; the AI banner is stale |
| 5 | Released numbers | Yes | Bring back | Auth + company-scoped | Bring back yes; **purge fails nightly** | **NOT WORKING** end to end |
| 6 | Identities & addresses | Yes | Yes | Auth yes | Nothing has ever used it (0 rows everywhere) | **CANNOT VERIFY READ-ONLY** |
| 7 | Call coverage | Yes | Yes | Auth yes | Yes | **WORKING** |

---

## 11. What should happen next, in order

1. **Repoint `DELETE /api/did/delete-did/:did_number` at
   `DidwwControllerOwn.deleteDIDNumber`** (`didRoute.js:22`, `:37`). One import change.
   It fixes the immediate carrier termination, the missing company scope and the wrong
   message in a single edit. Until then, Release is the most dangerous button in Numbers.
2. **Make the confirm dialog read the real cooling-off** from
   `GET /api/did/pending-release` instead of hardcoding 30
   (`src/pages/admin-settings/numbers/number-list/index.tsx:1053`).
3. **Add `company_uuid` to the six unscoped write paths** in §6b, and to the three
   platform-wide `User.update({caller_id:null})` calls. Hand the design to the Security
   Engineer; the edits are ours.
4. **Unblock the nightly purge.** Two fixes: make
   `deleted_did_numbers.did_country` nullable (or default it), and decide what to do
   with the 10 numbers whose company is gone — today they are billed by the carrier and
   owned by nobody.
5. **Make "Remove assignment" clear the routing too**, or say on the dialog that it does
   not. Three live numbers are already stuck.
6. **Drop `{ mode: "report" }`** from the eleven Numbers routes so the platform's
   `PERMISSION_ENFORCE=enforce` actually applies. Read the shadow log first, as the
   guard's own header instructs.
7. **Add `AuthMiddleware` to `GET /api/did/list` and `/owned-list`** — Security
   Engineer's call, but it is a live unauthenticated disclosure of the whole carrier
   estate.
8. Small and cheap: fix the `in_use` search overwrite; take `'AI'` out of
   `NOT_CARRIED_OUT`; relax `canEditLabel` now that `PATCH /api/did/:uuid` is live; give
   the room-phone assign branch a way in from the Assign dialog, or delete it.

---

*Audited by the Full-Stack Engineer, 20 September 2026. Nothing here is CONFIRMED —
that is the Auditor's word. Every claim above names the host it came from, and every
absence claim carries the control that proves the search could have found something.*
