# Lane E — channels, customer data and integrations

Sheet rows **19, 20, 42, 43, 44, 45, 46, 49**. 20 September 2026.

Ledger: `backend-patches/sheet-remediation-20260918/REMEDIATION.md`
(Google sheet `19Li8C9z8TJAj8Yw3WTEsrW8DAcA6ECtfjG-8nNlskK0`, rows 10–58).

**Status of everything below: CLAIMED / TESTED. Nothing here is CONFIRMED, and
nothing here is DEPLOYED.** The builder does not promote their own row.

---

## Where every piece of evidence came from

| Host | What it was used for |
|---|---|
| **`104.194.8.181`** (`hostname` → `reliablesite`) | Every runtime fact: pm2, the deployed bundles, MySQL `mycountrymobile_db`, MongoDB `mycountrymobile_db` / `mycountry_chat` / 62 `mcm_*` tenant databases. **Read-only throughout.** |
| **`134.119.214.215`** | Source only: this repo, and `/home/ucaas/UCAAS/mcm-repos/` (29 service repos). |
| `142.93.121.121` | **Not touched.** Retired, different product. |

Nothing was written on 181. No service was restarted. No SMS or MMS was sent, no
call placed, no 10DLC registration submitted, no third-party credential or
webhook created.

---

## The eight rows

| Row | Area | Verdict | The one-line reason |
|---|---|---|---|
| **19** | Video participant identity | **PARTLY** | The stored record is renamed and has been, 151 times. An **active** meeting is not. |
| **20** | Meeting history | **ALREADY WORKS**, one decision owed | History deliberately shows the *current* name, consistently. Two-thirds of participant log rows carry no identity at all. |
| **42** | Chat / agent chat | **PARTLY** | Identity propagates fully. **Membership does not: removing a person does not take them out of their chats.** |
| **43** | Cross-channel customer identity | **PARTLY** | Consent is real and enforced by the dialer. Identifiers, merge/unmerge and a consent audit trail do not exist. |
| **44** | Contacts / CRM | **ALREADY WORKS** (dedup), PARTLY (schema) | 21 of 22 duplicate pairs are LEAD-vs-CONTACT, which the guard allows on purpose. Only **1** genuine same-type duplicate in 261 contacts. |
| **45** | Campaigns | **PARTLY** | Execution control is live and substantial. **A campaign's copy of a person's name is never refreshed — 7 are wrong today, against a control of 575 queue copies that are all right.** |
| **46** | Compliance / 10DLC | **PARTLY — and the gap is a deploy, not a build** | STOP/START/HELP is fully written on 215 and **absent from the bundle running on 181**, which is dated 13 August. |
| **49** | Integration registry | **GENUINELY MISSING (health)** | `is_connected` is a hard-coded literal. **Two live tokens expired on 19 Sep and both still report Connected.** ← this is what I built. |

**Scorecard: 2 of 8 close as already-working in whole or in the half the sheet
doubted (rows 20 and 44). 5 are partly built. 1 had a genuine hole, and it is
now built, tested and ready for a developer to deploy.**

---

## Row 19 — Video participant identity

**Sheet said:** *"consumer exists; active-meeting rename proof remains."* Correct
on both halves.

**What already works.** `video-identity-consumer` (pm2 id 30, pid 216102, cwd
`/var/www/prod/video-identity-consumer`) is live, HMAC-signed, version-ordered,
and serialised per user. On a rename it rewrites three collections —
`meetings.hostName`, `meeting_invites.user_detail[].name` (INTERNAL entries
only) and `video_recordings.videoSharedBy`.

This is not theory. `video_identity_profile_projections` holds **151 rows**,
applied between 17 Sep 16:45 UTC and 19 Sep 12:09 UTC, and **8 of them record a
non-zero `modified` count** — real meeting documents really were rewritten.

A second, older path also runs: `default-api`'s `CommonHelper.profileAndRoleUpdates`
fans a rename out to socket-api, calendar-api and video-api's
`meeting/update-user-data`. All three are in the deployed bundles on 181
(`meeting/update-user-data` 7 hits, `chat-update-user-data` 7,
`profileAndRoleUpdates` 26; control `cleanupDeletedUserReferences` 16, invented
marker 0).

**What does not work.** A person renamed **while they are in a meeting** keeps
their old name on every tile until they rejoin.

- `src/context/jitsi-context.tsx:1821` has `room.setDisplayName(name)`, driven by
  `state.userName` (line 1834). `state.userName` is set at join.
- The only socket event that carries a new name is `user-detail-update`, emitted
  by `ChatRepository.chatUpdateUserData`. Its single consumer in the whole
  frontend is `src/context/socket-events-context.tsx:2467`, and it updates the
  **chat lists** and nothing else.
- Control: the same grep finds handlers for `MEETING_UPDATE` and
  `SCHEDULE_MEETING_UPDATE` (`socket-events-context.tsx:3203`, `:3215`), so the
  search is sound.

**Size: S.** The wiring exists at both ends — a `DISPLAY_NAME_CHANGED` handler is
already at `jitsi-context.tsx:2580`. The missing piece is for the
`user-detail-update` handler to call `setDisplayName` when the renamed person is
the local participant. Not built here: it belongs with whoever owns the meeting
context, and it is a UI-context change rather than a contract change.

---

## Row 20 — Meeting history

**Sheet said:** *"current identity versus historical snapshot semantics."*

**Verdict: the platform has made a coherent choice, and it is consistent.** It
shows the **current** identity everywhere. A meeting held in August lists the
host's name as it is today, because the consumer rewrites `hostName` on every
meeting the person created, past ones included. `meet_participant_logs` stores
`chatId`, `userUuid` and `jid` — **0 of 867 rows carry any name field** (control:
300 carry `userUuid`). So nothing snapshots a name; names are always resolved.

That is a defensible design and nothing is broken. **Two things the owner should
decide, rather than a defect to fix:**

1. **Is "current name" what you want on a historical record?** For a meeting
   report handed to a regulator or a court, a snapshot of who someone was at the
   time is usually what is wanted. Today the record silently re-labels itself.
   My recommendation: leave it as is. A snapshot model is a migration and a
   second source of truth, and no one has asked for it.
2. **567 of 867 participant log rows carry no `userUuid` at all.** Those meetings
   cannot name their participants. That may be guests (127 of 701 invite entries
   are `source: EXTERNAL`, whom the consumer correctly never renames), or it may
   be rows written before `userUuid` was added. Worth one hour to separate the
   two before anyone builds a participant report on top of that collection.

---

## Row 42 — Chat / agent chat

**Sheet said:** *"identity, membership and permission propagation."* Identity
passes. Membership fails.

**Identity: ALREADY WORKS.** `ChatRepository.chatUpdateUserData`
(`chat-api/src/repositories/ChatRepository.ts:5781`) updates every chat's
`users[].name`, `.email` and `.extension`, **rewrites the person's name inside
`@mention` tokens in past messages**, and emits `user-detail-update` to the
domain. Reached over NATS as `chat.update.user-data` from socket-api
(`socket-api/src/server.ts:293`), fed by default-api's profile fan-out. All live.

**Permissions: partly.** There is a real membership/permission axis —
`chat.toggle.sub.admin`, `chat.user.kicked`, `chat.user.left`,
`chat.exit.group`, `chat.join.waiting.room`, `chat.approve.waiting.room` — all
registered in `chat-api/src/utils/commonUtils.ts`.

**Membership: GENUINELY MISSING, and measurable.** Removing a person from the
company does **not** remove them from their chats.

- `default-api`'s user delete (`UserController.ts:1086`) calls socket-api's
  `account-delete`, which publishes NATS `user.account.delete`
  (`socket-api/src/server.ts:240`).
- That subject has **exactly one consumer in all 29 repos**:
  `socket-presence-api`'s `AuthRepository.accountDelete`, which deletes user
  sessions, user activities and (for admins) notifications. It never touches
  chats.
- **chat-api subscribes to no user-deletion subject at all.** Control: the same
  search finds `chat.update.user-data` in `chat-api/src/utils/commonUtils.ts:65`,
  so the search works.

Measured on 181, `mycountry_chat.chats` against `mycountrymobile_db.users`:

| | |
|---|---|
| live users (`deleted_at IS NULL`) | 149 of 4,185 |
| chats with members | 643 |
| membership entries | 1,004 |
| **entries whose person is no longer a live user** | **266** |
| distinct such people | 155 |
| **chats still listing at least one removed person** | **156** |
| **CONTROL — entries that DO match a live user** | **738** |

The control matters: 738 entries line up, so the uuid fields are comparable and
the 266 is a real count, not a field mismatch. **Honest caveat:** this is a
staging box where 4,036 of 4,185 users are soft-deleted, so some of those 155
were probably removed straight in the database rather than through the delete
route. The code path is the firm evidence; the data corroborates it.

**Size: S.** One NATS subject (`chat.user.account.delete`), one handler in
chat-api that pulls the person out of `chats.users` and emits the existing
membership event. **Not built here** — it needs a product answer first: does a
removed person *leave* their group chats, or stay listed as a former member so
the history still reads sensibly? That changes what the product is, so it goes
back to the owner rather than being decided by a builder.

---

## Row 43 — Cross-channel customer identity

**Sheet said:** *"identifiers, merge/unmerge, consent and audit model."*

**Consent: ALREADY WORKS, and better than expected.** This is the half most
likely to have been written off.

- The contact schema carries `consent { status: GIVEN|REFUSED|UNKNOWN, date, source }`
  (`contact-api/src/models/tenant/ContactModel.ts:229`).
- A campaign carries `require_consent`, and **the live dialer enforces it**:
  `DialerEngine.ts:577` parks a lead as `NO_CONSENT` / "No consent on file", and
  `CampaignRepository.ts:301` filters the preview list to `consent.status: GIVEN`.
- Deployed and running on 181: in `/var/www/prod/campaign-api/dist`,
  `require_consent` 942 hits, `NO_CONSENT` 264, `"no consent on file"` 132
  (controls: `DialerEngine` 2,692, `dialerHeldReason` 526, invented marker 0).
  Bundle mtime 20 Sep 06:40:26, process started 20 Sep 06:41:19 — **the process
  is newer than the file.**
- The frontend is fully wired: toggle, mapper, review warning, summary, and
  `src/lib/campaign-window.ts:249`.

**What is missing.** Consent can only be **recorded at import**, from a CSV
column (`ContactRepository.consentFromUpload`, live in the contact-api bundle:
`consentFromUpload` 21 hits, `consentSource` 56, control `ContactRepository`
895, invented 0). A contact record has no consent control of its own — the
Campaign settings screen says so out loud today, which is honest. So consent can
be given but never revoked from the product, and `consent.source` is free text
from a spreadsheet with no record of who set it or when it changed. **That is the
audit model the sheet asks for, and it does not exist.** 0 of 261 live contacts
have consent set.

**Identifiers and merge/unmerge: GENUINELY MISSING.** A search across all 29
backend repos for `customer_identity`, `unified_customer`, `identityResolution`,
`mergeContact`, `unmerge`, `golden_record`, `externalIdentifier` returns **zero**
(control: `crm_integrations` is found in `crm-integration-api/src/models/CRMModel.ts`).
Each channel resolves a person on its own: voice, SMS and campaigns by phone
number; omnichannel (Meta/WhatsApp/Instagram, `default-api/src/routers/omniRoute.ts`)
by the provider's own id, with nothing linking it to a contact. **Size: L.
Phase 2.** Do not start it as part of a remediation pass.

**Not built here, and deliberately.** A per-contact consent control is the right
next step and it is small — but the files it needs
(`contact-api/src/controllers/ContactController.ts`, `routes/api.ts`,
`schemas/Contact.ts`, `config/tenantModelRegistry.ts`) are **all four modified
right now** by another builder adding blocked numbers, on top of **5 unpushed
commits**. One builder per feature. Handed over, not taken.

---

## Row 44 — Contacts / CRM

**Sheet said:** *"canonical schema, deduplication and source ownership."*

**Deduplication: ALREADY WORKS.** This is the finding worth as much as a build.

Scanned all 62 `mcm_*` tenant databases on 181. 39 hold contacts; 261 contacts
in total, every one with a phone number.

| | |
|---|---|
| duplicate `(companyId, phone)` groups | 22, covering 44 rows |
| …that are **LEAD vs CONTACT** — allowed on purpose | **21** |
| …that are **same-type**, which the guard should have blocked | **1** |
| digits-only-normalised duplicates (a stricter test) | 22 groups / 44 rows — **the same set** |

The guard is at `ContactRepository.ts:560` and `:887`: it checks the phone in
three forms (as given, without `+`, with `+`) and is scoped by `type`. Twenty-one
of the twenty-two "duplicates" are exactly what that scoping permits — the same
person held once as a lead and once as a contact. **One** genuine same-type
duplicate in 261 contacts is not a broken deduplicator.

Because the stricter normalised test finds the *same 22 groups*, phone-number
formatting is not hiding a larger problem either.

**Worth one line to the owner, not a build:** should a campaign dial someone who
appears as both a LEAD and a CONTACT twice? That is a product question the
current design answers "yes" by omission.

**Source ownership: PARTLY.** The schema has the right shape — `crm: []` and
`crmMeta` per contact, 65 of 261 contacts carrying a CRM source. There is no
unique index on `(companyId, contact.phone)` anywhere (indexes are identical
across all 39 tenants: `_id`, `companyId`, `companyId+type+createdAt`,
`companyId+groupMeta+createdAt`, `siteId`, `contact.phone`, `contact.email`, none
unique). So the guard is application-level only and two simultaneous writes can
still both win. **Size: XS** to add the index — but it is a migration, because
the 1 existing same-type duplicate would have to go first, and it belongs with
whoever is currently in `contact-api`.

---

## Row 45 — Campaigns

**Sheet said:** *"versioned central references and controlled execution tests."*

**Controlled execution: ALREADY WORKS, substantially.** campaign-api is a real,
actively developed service (last commit today). `require_consent`, dial windows,
timezone and compliance-zone checks, retry ladders, preview timers, pause state
and disposition handling are all live in the deployed bundle on 181. The
frontend carries ~25 dedicated tested modules under `src/lib/campaign-*`. This is
not a gap and must not be re-specced.

**Versioned central references: GENUINELY MISSING, measured, with a control.**

A campaign stores a **denormalised copy** of every member's identity. Live shape
from `campaigns.members[0]` on 181:

```
user_uuid, company_uuid, first_name, last_name, username, email, extension, role, domain
```

plus `createdByName` on the campaign itself.

`campaign-identity-consumer` (pid 216119) is the service that is supposed to keep
those copies current. Reading its running code at
`/var/www/prod/campaign-identity-consumer/src/server.js`, it writes:

```
queues            queues.members[] and queues.manager
agents            agents.user_detail
projections       identity_profile_projections
companyProjections campaign_company_profile_projections
```

**The string `campaigns` appears 0 times in that file. Control: `queues` appears
10 times.** Despite its name, the campaign identity consumer never touches a
campaign.

The consequence, measured on 181 against the 151 central identity projections:

| | |
|---|---|
| campaigns with members | 119 |
| member copies with a central projection to compare | 391 |
| **member copies that DISAGREE with central identity** | **7** |
| **CONTROL — queue member copies checked** | **575** |
| **CONTROL — queue copies that disagree** | **0** |

The same comparison, over the same projections, in the same run: zero wrong in
the collection the consumer covers, seven wrong in the one it does not. Six of
the seven are one person, renamed from **"Saurabh Powar" to "Umar Ansari"**, who
still appears under their old name on six live campaigns (`India Full Day 1`
through `6`). The seventh is a casing fix, `"User eight"` → `"User Eight"`.

**Size: S.** Add `campaigns` to `collections` in
`/var/www/prod/campaign-identity-consumer/src/server.js` and one `updateMany`
mirroring the existing `queues.members` block, with the same
`profile_version`-guarded `arrayFilters`, plus `createdByName` where
`createdById` matches.

**Deliberately not built here.** campaign-api is another builder's live work
(committed today, restarted 59 minutes before this session), campaign member
records are read by the running dialer, and my brief names campaign work as a
trap. The exact edit is above; it wants its own change and its own retest.

---

## Row 46 — Compliance / 10DLC

**Audit and design only, per the brief. Nothing was submitted to any provider.**

**Built, and better than the sheet suggests.** 10DLC is real: a
`TenDlcBrandController` and `TendDlcBrandRepository`, `BrandModel`,
`CampaignBrandModel`, `SmsOptoutModel` and `helpers/optout.ts` in sms-api. The
live `brands` collection holds 5 registrations with real registry shapes —
`brandId`, `cspId`, `entityType`, `vertical`, `universalEin`, `status: ACTIVE`.
**All 5 carry `mock: true`**, so no real registration has been made, which is
correct for staging.

`helpers/optout.ts` is a careful piece of work: the CTIA keyword sets, whole-message
matching so "stop by later" is not a STOP, opt-out scoped to the
`(our_number, customer_number)` pair exactly as carriers enforce it, a START that
flips the row rather than deleting it so the history of the choice survives, and
a lookup that **fails closed** — on a database error it treats the customer as
opted out rather than sending.

**🔴 And none of it is running.**

| Check on 181 | Result |
|---|---|
| `isOptedOut` in `/var/www/prod/sms-api/dist/src/index.js` | **0** |
| `handleInboundKeyword` | **0** |
| `"You are unsubscribed"` | **0** |
| **CONTROL — `SmsRepository`** | **5** |
| **CONTROL — invented marker** | **0** |
| bundle mtime | **2026-08-13 10:44:17 UTC** |
| process start | 2026-09-11 08:22:28 |

The running sms-api predates the opt-out work by a month. **On the live platform
today, a customer who texts STOP is not recorded, and messages keep going.**

**Worse, and this is the part to act on: the work exists on one disk only.** In
`/home/ucaas/UCAAS/mcm-repos/sms-api` on 215:

```
 M src/repositories/SmsRepository.ts
 M src/repositories/TendDlcBrandRepository.ts
?? src/helpers/optout.ts
?? src/models/SmsOptoutModel.ts
```

Untracked and uncommitted, on a repo whose only commit is "Initial commit". This
is board **P0-17** with a compliance consequence: the FCC revocation rule the
file's own comment cites came into force on 11 April 2026, and the fix for it is
sitting in one working tree with no backup.

The same in-flight change also flips the brand registration declaration from
`subscriberOptout: false` to `true` with real keyword lists — which is only
truthful **once the handler is deployed**. Registering a brand that declares
STOP support while the running bundle has none would be a false declaration to
the registry.

**Not touched. Another builder is in flight.** Recommended, in this order:
1. That builder commits and pushes `optout.ts`, `SmsOptoutModel.ts` and the two
   modified repositories **today**, before anything else.
2. Only then deploy sms-api, and only then let a brand declare `subscriberOptout: true`.

`sms_optouts` is 0 rows and `sms_logs` is 0 rows in the central database, so
there is no evidence of messages having gone to anyone who asked to stop — but
there is also no evidence that STOP has ever been exercised.

---

## Row 49 — Integration registry — **this is what I built**

**Sheet said:** *"credentials, scopes, health, webhooks and ownership."*

### What is actually there

More than the row implies. `crm-integration-api` (pid 258894) plus four
standalone connectors (`composio`, `espocrm`, `msteams`, `odoo`) are all running.
Live registry on 181: **10 `crm_integrations` rows, 7 `crm_tokens` rows, across
3 companies**, covering ESPOCRM, ODOO, ZOHO and HUBSPOT. Per-integration settings
(`syncCallLogs`, `contacts2WaySync`, `createNewContacts`, …) are real and varied.
**0 orphan rows** — every integration has a matching token for its company and
type. (I expected 3 orphans from the 10-vs-7 count and was wrong; the difference
is duplicate rows per company+type, not orphans. Checked before claiming.)

One hypothesis tested and closed: I expected EspoCRM and Odoo to be
un-disconnectable, because `CRMModel.CRMType` on 215 has no such values and the
live `disconnect` validates against an enum. The **deployed** `CRMAuthEnum`
(`/var/www/prod/default-api/dist/interfaces/ICRM.js:5-14`) does contain
`ESPOCRM` and `ODOO`. Disconnect works. The 215 source is simply behind
production — another instance of board P0-16, in a new file.

### The defect

`CRMRepository.isConnected` — the Integration screen's only source of truth —
answers with a literal:

```js
{ $match:   { userId: userData.userUuid } },
{ $group:   { _id: "$type" } },
{ $project: { _id: 0,
              is_connected:  { $literal: true },
              is_integrated: { $literal: true },
              type: "$_id" } }
```

`is_connected` is `true` the moment a token row exists. Nothing reads
`expiredAt`, nothing reads `lastSyncedAt`, nothing asks the provider. Confirmed
in the **deployed** bundle on 181: `is_connected: { $literal: true }` 1 hit
(control `is_integrated` 4, invented marker 0).

There is even a `checkHubspotConnection` in the same file that really does
validate a token against HubSpot. `isConnected` does not call it.

**Live consequence, 20 Sep 2026:**

```
EXPIRED ZOHO     2026-09-19T01:10:01.796Z   company=a5bd159a-cdfd-42fc-9a8b-6b04a1ba8ff5
EXPIRED HUBSPOT  2026-09-19T10:54:52.141Z   company=a5bd159a-cdfd-42fc-9a8b-6b04a1ba8ff5
```

Both still answer `is_connected: true`. **Two screens said "Connected" for a CRM
that had stopped working the day before, and the screen had no field it could
have read to know better.**

### Three more findings in this row, not built

1. **Credentials are stored in the clear.** All 7 `crm_tokens` rows hold
   `accessToken` and `refreshToken` as plain strings in Mongo — a Zoho JWT
   (70 chars, three dot-separated segments), a 335-character HubSpot token, 32-char
   hex Espo keys. No encryption at rest, no secret store. **No secret value was
   printed at any point** — only lengths and shape. **Referred to the Security
   Engineer**; it sits beside board P0-13 and P0-15.
2. **`lastSyncedAt` is an inert field.** Null on all 7 live rows. Its **only**
   writer anywhere in `crm-integration-api` is the Salesforce polling job
   (`SalesforceRepository.ts:851`), and no tenant has a Salesforce integration.
   Six providers can never populate it.
3. **The registry disagrees with itself about who owns an integration.**
   `crm_integrations` is keyed on `companyId`; `isConnected` matches on `userId`.
   Company `comp-test-1` has 4 integration rows created by **2 different people**
   and 2 tokens owned by 2 different people — so on the same screen, in the same
   company, user A sees Odoo connected and EspoCRM not, and user B sees the
   reverse. **This is a product decision, not an implementation choice** — it
   decides whether a colleague can see and disconnect your integration — so it is
   **an open question for the owner, not something I changed.**

### What I built

**A. `src/lib/integration-health.ts`** — pure, no I/O. Turns a registry row into
an honest state: `not-connected` / `unknown` / `healthy` / `expiring` / `expired`,
with the expiry date, the days remaining, a badge label and one plain sentence.

Two rules in it deliberately refuse the flattering answer:

- **A server that sends no expiry yields `unknown`, never `healthy`.** Silence is
  absence of information, not reassurance. This is `verify-before-claiming`
  written into the code.
- **`last_synced_at` is reported but never decides the state.** Reading "never
  synced" off a field that only the Salesforce poller writes would put a false
  alarm on six healthy integrations — the same class of error as the five board
  rows that were disproved.

**B. `backend-patches/crm-integration-api/patch_integration_health.py`** — the
dist patch. **Purely additive.** `is_connected` and `is_integrated` keep their
exact present values for every row; three fields are added beside them:

```
expires_at      the token's expiredAt
last_synced_at  the token's lastSyncedAt
token_expired   true when expiredAt is in the past
```

**The obvious fix — making `is_connected` false once a token expires — is
deliberately NOT made, and that is the point of the patch rather than an
omission.** `is_connected` has a second reader:
`src/pages/admin-settings/knowledge-base/crm-options.ts:35` filters the AI
knowledge-base source list on it. AI is the owner's lane. Redefining that field
would have silently changed which sources an AI knowledge base offers, in someone
else's feature, as a side effect of a badge on a different screen. **That is
CC-13's lesson: establish who reads a value before you change what it means.**
The `$match` on `userId` is left alone for the same reason — see open question 1.

**C. `src/pages/integration/crm/index.tsx`** — the card now shows "Reconnect
needed" or "Expires soon" with the real date and a Reconnect link. A healthy
integration and an unpatched server both stay silent; a badge on every card is a
badge nobody reads.

**D. Tests.** `tests/integration-health-test.cjs` — **56 assertions, 0 failures**,
wired into `scripts/test-core-regressions.mjs`. Every fixture is a real row read
from `crm_tokens` on 181, including the two that expired on 19 September.

### Gates — each exit code measured on its own, no pipe

| Gate | Exit |
|---|---|
| `npm run test:core` | **0** — 56 new assertions, whole gate green |
| `npx tsc -b` | **0** |
| `npx vite build --outDir <writable>` | **0** (51.52 s; default `dist/` is root-owned and `EACCES`s — board P0-8) |
| `npx eslint` on the two touched source files | **0** |

---

# Deploy handover

**For a developer who was not in this conversation. Read it all before typing
anything. Nothing below has the owner's deploy approval yet.**

## What you are deploying and why

The CRM Integration screen says "Connected" for a CRM whose login has expired.
Two customers are in that state right now. This change makes the server tell the
screen when a link expired, and makes the screen say so.

Two halves, deployable **independently and in either order**:

- **Frontend** (this repo) — safe on its own. Without the server half it simply
  shows nothing new.
- **Server patch** (`crm-integration-api` on 181) — safe on its own. Without the
  frontend half it adds three fields nobody reads yet.

**Deploying the server half alone is the lower-risk first step, and I recommend
it.**

## Branch

```
claude/sheet-lane-e-channels-20260920      commit 0cfbf66
```

Pushed to `origin`; `git ls-remote` returns the same SHA.

## Files

**In this repo:**

```
src/lib/integration-health.ts                                      new
tests/integration-health-test.cjs                                  new
tests/integration-health.build.cjs                                 new (generated)
scripts/test-core-regressions.mjs                                  +1 lib, +1 test
src/pages/integration/crm/index.tsx                                the card
backend-patches/crm-integration-api/patch_integration_health.py    new
backend-patches/crm-integration-api/rollback-integration-health.sh new
backend-patches/crm-integration-api/tests/verify-integration-health.sh  new
backend-patches/crm-integration-api/src/repositories/CRMRepository.ts   source twin
```

**On 181:**

```
/var/www/prod/crm-integration-api/dist/src/index.js
```

Its md5 when this was written: `7039913a66eff03573243950c20b8c16`
(mtime 2026-09-08 09:18:20 UTC). **If it does not match, stop** — the file has
changed since and the patch was not written against it.

## Step 1 — report-only preflight. Run this first. It writes nothing.

```bash
scp backend-patches/crm-integration-api/tests/verify-integration-health.sh \
    root@104.194.8.181:/tmp/verify-integration-health.sh
ssh root@104.194.8.181 'bash /tmp/verify-integration-health.sh'
```

It prints the hostname (**must say `reliablesite`**), the bundle's md5 and mtime,
the process start time, whether the patch is already in, how many live tokens
have expired, and the answer the screen would get both today and with the patch —
each with a control beside it. It restarts nothing and contacts no provider.

**Read three things before going on:**
- `host` says `reliablesite`.
- the control counts are non-zero and the invented marker is 0 — otherwise the
  search itself is untrustworthy, and the script stops you.
- in section 4, `is_connected` is **identical** in both lists. If it is not, stop.

## Step 2 — the patch, still in report mode

```bash
scp backend-patches/crm-integration-api/patch_integration_health.py \
    root@104.194.8.181:/tmp/patch_integration_health.py
ssh root@104.194.8.181 'python3 /tmp/patch_integration_health.py'
```

`--check` is the **default**; it writes nothing. Expect:

```
md5before 7039913a66eff03573243950c20b8c16
mode      CHECK (default; nothing will be written)
anchor    bundle flavour, 1 occurrence(s) (1 required)
WOULD APPLY  +342 bytes; re-run with --apply to write
```

If it says the anchor matched anything other than once, **stop**.

## Step 3 — apply

```bash
ssh root@104.194.8.181 'python3 /tmp/patch_integration_health.py --apply'
```

It takes a timestamped backup in the same operation that writes, runs
`node --check` on the patched file **before** putting it in place, and refuses to
leave a file node rejects. Expect `node --check passed`, a `backup ...` line and
`APPLIED 7039913a... -> e3fcad32...`.

## Step 4 — prove it is idempotent

```bash
ssh root@104.194.8.181 'md5sum /var/www/prod/crm-integration-api/dist/src/index.js; \
  python3 /tmp/patch_integration_health.py --apply; \
  md5sum /var/www/prod/crm-integration-api/dist/src/index.js'
```

Expect `ALREADY APPLIED`, `unchanged true`, and the same md5 either side.

## Step 5 — restart. **Owner approval required. This is the deploy.**

```bash
ssh root@104.194.8.181 'pm2 restart crm-integration-api && pm2 describe crm-integration-api | head -20'
```

Then re-run the Step 1 script. `token_expired (the patch)` must now be non-zero,
and the process start time must be **newer** than the file's mtime. A patch on
disk is not a patch in the running process.

## Step 6 — live check

Open the CRM Integration screen as a user of company
`a5bd159a-cdfd-42fc-9a8b-6b04a1ba8ff5`. Zoho and HubSpot should show **"Reconnect
needed"** with **19 September 2026**. EspoCRM and Odoo should look exactly as
they did. No card should change for anyone whose tokens are healthy.

## Rollback

```bash
scp backend-patches/crm-integration-api/rollback-integration-health.sh root@104.194.8.181:/tmp/
ssh root@104.194.8.181 'bash /tmp/rollback-integration-health.sh'            # report only
ssh root@104.194.8.181 'bash /tmp/rollback-integration-health.sh --apply'
ssh root@104.194.8.181 'pm2 restart crm-integration-api'                     # owner approval
```

It restores the newest `.bak-integration-health-*`, keeps a copy of the patched
file first so the rollback is itself reversible, and then **proves its own undo**
three ways: the marker is gone, the original `$literal` projection is back
exactly once, and `node --check` passes.

Exercised end to end on a byte-identical copy of the live bundle during this
session: `7039913a66eff03573243950c20b8c16` → patched `e3fcad32bbc81fc2a04d3fc0c1de2402`
→ rolled back to `7039913a66eff03573243950c20b8c16`.

## The source twin — please do not skip this

The patched TypeScript is at
`backend-patches/crm-integration-api/src/repositories/CRMRepository.ts`.

Apply the same edit to the real source on 215, so a future rebuild does not throw
the patch away. This repo lost the source of five running services exactly this way:

```bash
python3 backend-patches/crm-integration-api/patch_integration_health.py --apply \
  --path /home/ucaas/UCAAS/mcm-repos/crm-integration-api/src/repositories/CRMRepository.ts
```

The script detects the `.ts` and uses the unescaped anchor. **That repo has 1
unpushed commit — push it.**

## Frontend deploy

Normal pipeline for this repo, from a clean clone of commit `0cfbf66`
(board P0-10). `npm run build` runs all three gates. The default `dist/` is
root-owned, so a `--outDir` you can write to is needed — that is board P0-8, not
a fault in this change.

---

# Open questions for the owner

Each leads with my recommendation, as you prefer.

**1. Should a colleague be able to see and disconnect your CRM integration?**
Today the connected list is filtered by *who connected it*, while the
integrations themselves are stored against the *company*. In one live company two
people each connected something, and neither can see the other's. **My
recommendation: make it company-wide, visible to everyone, disconnectable by an
administrator** — an integration syncs the company's contacts and call logs, so
it is a company asset, not a personal one. But that changes who can undo someone
else's work, so it is your call, not mine. **One line of code once you decide.**

**2. Should a removed person leave their group chats?** Today they stay listed
forever — 156 chats on the live box still list somebody who has been removed.
**My recommendation: take them out of the member list but keep their past
messages**, so the history still reads sensibly and nobody appears to still be in
the room. The alternative — marking them "former member" — is more work and
mostly the same result.

**3. Should a meeting from August show the host's name as it was then, or as it
is now?** Today it shows the name as it is now, everywhere, consistently.
**My recommendation: leave it.** Snapshots mean a second source of truth and a
migration, and nobody has asked for one. Worth knowing it works this way if a
meeting record is ever handed to a regulator.

**4. Row 46 needs a decision in the next day or two, and it is not about
features.** The STOP/START/HELP handling that US law has required since April is
written, careful, and exists **only in one working tree on 215, uncommitted**.
The bundle running on 181 is from 13 August and has none of it. **My
recommendation: ask that builder to commit and push it today**, before anything
else on that service, then deploy sms-api, and only then let a brand registration
declare that STOP is supported.

**5. Should a campaign be able to dial the same person twice** because they exist
once as a lead and once as a contact? That is what happens today, by design of
the duplicate guard. **My recommendation: leave it for now** — it is deliberate,
it affects 21 contact pairs on a staging box, and changing it is a migration.

---

# What this lane did NOT touch, and why

| | |
|---|---|
| `contact-api` | 4 files modified + 3 untracked + **5 unpushed commits** — another builder adding blocked numbers, in exactly the files a consent control would need. |
| `sms-api` | 2 files modified + 2 untracked — another builder's 10DLC/opt-out work. |
| `campaign-api` | Committed today, restarted 59 minutes before this session. |
| `campaign-identity-consumer` | The `campaigns` fix is written up exactly, not applied — it edits data the running dialer reads. |
| AI / Captain, knowledge, billing, plans, wallet, invoices, add-ons | Owner's lane. Row 42 here is chat identity and permissions, not the AI chatbot. |

---

*Builder: Full-Stack Engineer. Status CLAIMED / TESTED. Not CONFIRMED, not
merged, not deployed. All runtime evidence from `104.194.8.181` (`reliablesite`),
read-only. All source evidence from `134.119.214.215`.*
