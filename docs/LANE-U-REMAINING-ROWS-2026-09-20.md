# Lane U — the thirteen sheet rows no lane owned

**20 September 2026.** Rows 14, 15, 16, 19, 25, 34, 37, 39, 42, 43, 45, 55, 58.

Every one appears below, including the ones where the answer is BLOCKED.
Nothing here is CONFIRMED. The lane ends at **CLAIMED and TESTED**.

| | |
|---|---|
| Repository | `bideptart/mycountrymobile-web` (`origin`) |
| Branch | `build/lane-u-remaining-rows-20260920` |
| Base commit | `e7723f07` |
| Feature commits | `1c13c88b` (row 37) · `5fd5bcf5` (rows 55, 58) |
| Carried from Lane F | `0572eb4c`, a cherry-pick of `5071c01f` |
| Pushed to | `origin`, all three |
| Evidence host | **104.194.8.181 (`reliablesite`)** for everything live · **134.119.214.215** for source · nothing else |
| Deployed | **No.** No restart, no migration run, no call placed, no number touched, no role changed |

---

## The three corrections that matter most

**1. Row 37's original finding is withdrawn, and it was wrong on every axis.**
The row said a caller's chosen skill is thrown away in `fs-configuration-api`,
and sized the fix as a Go source patch. The chain is **built, live and in
Python**. There is nothing to patch in the Go service — its queue branch is not
reached in production at all. Section [Row 37](#row-37--skills-routing).

**2. Someone else is already building row 55's backend half.** On 215,
`default-api/src/helpers/auditOutcome.ts` (written 20 Sep 10:17) and
`src/middlewares/AuditTrail.ts` (10:14) carry the change, with
`migrations/20260920120000-company-audit-logs-outcome.js` beside them, and the
helper names this repo's `src/lib/audit-outcome.ts` as its specification. Lane U
did **not** write a competing patch. It wrote the gate that nobody had written.

**3. One of my own zeroes was a wrong-shape search, and the control caught it.**
A first pass measured `identity`, `permission`, `role` and `company_uuid` as
**0 each** in `chat-api` and I nearly reported row 42 as bare. A control on
`message` returned 0 too, which cannot be true of a chat service — the `cd` had
failed. Re-run correctly: 87 TypeScript files, `auth` in 14, `companyUuid` in 9,
`permission` in 7, `identity` in **0**, control `message` in 42. The real
finding is narrower and more useful than the wrong one. Five withdrawals in this
programme came from exactly this; this is the sixth, caught before it shipped.

---

## Standard and labelling

Dialpad is the benchmark. **`help.dialpad.com` returns HTTP 403 to direct
fetches**, from the fetch tool and from `curl` with a browser user-agent, so
every Dialpad citation in this document is a **search-engine extract, not a page
read in context**, and is labelled *inference* rather than *verified Dialpad
behaviour*. Official URLs are given so someone who can open them may settle
them.

Labels used per claim: **verified** (a command was run and its output is quoted)
· **inference** (reasoned from something verified) · **Unified decision** (a
choice this platform has made) · **unresolved**.

---

## The rows

### Row 14 — Email / sign-in ownership

| | |
|---|---|
| Feature | Who owns the address a person signs in with |
| URL | `/admin-settings/account/profile` · `POST /api/user/update` |
| Dialpad reference | https://help.dialpad.com/docs/user-settings-policies — *inference*, extract only |
| Original finding | Email is immutable so it is safe; no ownership contract |
| Current finding | **Holds.** Immutability is the whole of the protection, and it is real but accidental: nothing *decides* that the address is owned by the company rather than the person, so nothing can decide differently later. `email` exists as a column in **89** places across the estate (verified, `information_schema`), and no column anywhere records who owns it or where it came from |
| Status | **PARTIAL — safe by accident, not by contract** |
| Missing layer | Data model + policy. There is no `identity_source` / `owned_by` concept to write against |
| Files | None changed |
| Overlaps | Row 15 is the same hole seen from the provider side. They should be closed together or not at all |
| Remaining work | Decide the ownership contract with the owner before any code. A change here alters who can be locked out of an account |

**Not built, deliberately.** Building an ownership model without the owner
choosing the policy would encode a guess in a place that decides account access.

---

### Row 15 — External Google identity

| | |
|---|---|
| Feature | Signing in with a Google account |
| URL | `POST /api/auth/google` (`src/services/api/routes.tsx:14`) · `/login`, `/get-started` |
| Dialpad reference | https://help.dialpad.com/docs/admin-permissions-in-dialpad — *inference*, extract only |
| Original finding | Sign-in live and correctly verified, but accounts matched **by email only**; the Google `sub` is stored nowhere |
| Current finding | **Confirmed exactly, and the verification half is genuinely good.** In the live bundle, `dist/controllers/AuthController.js:83` calls `verifyIdToken({ idToken: credential, audience: GOOGLE_CLIENT_ID })`, requires `email_verified`, and case-folds both sides before comparing. That is correct. **The `sub` is never read**: `payload.sub` / `google_sub` / `provider_sub` = **0** in that file, against a control of `payload.email` = **4** in the same file. And no column holds one: **6** `%google%` columns exist in the whole estate and all six are `website_settings.google_play_link` / `_logo` / `google_details` — app-store links — against a control of **89** `email` columns |
| Verified vs inference | The counts and the code are **verified**. The consequence below is **inference** |
| The consequence | *Inference.* A Google Workspace admin who reassigns a departed employee's address gives the new holder that employee's Unified account. The identity that was verified (`sub`) is discarded; the identity that is matched (`email`) is the one a third party can re-point |
| Status | **PARTIAL** |
| Missing layer | Data model — a column to hold the subject, and a first-sign-in binding |
| Files | None changed |
| Dependencies | Row 14. A `sub` column is meaningless until ownership is decided |
| Rollback plan | n/a, nothing changed |
| Remaining work | Add `google_sub` (or a general `external_subject` + `provider` pair), bind it on first Google sign-in, and from then on match on it, falling back to email **only** when no subject is bound. The fallback is what makes it deployable without locking anyone out |

**Not built.** It needs a migration, and running migrations is outside this
lane's limits.

---

### Row 16 — Presence / status

| | |
|---|---|
| Feature | Whether a colleague shows as available |
| URL | socket events `con`, `presence`, `user-presence-update`, `on-call-user` |
| Dialpad reference | https://help.dialpad.com/docs/user-settings-policies — *inference*, extract only |
| Original finding | Server clean; the browser fires a redundant whole-record write alongside it. TTL/reconnection **NOT ESTABLISHED** |
| Current finding | **Both halves stand, and the first is worse than "redundant".** `src/context/socket-events-context.tsx:3660-3710` fires **four** socket writes in one block on every connect: `con` with a whole assembled user record (uuid, site, company, domain, full name, extension, email), then `presence` with the domain, then `user-presence-update` with uuid/status/onCall, then `on-call-user`. Three of the four are derivable from the first. **TTL: still NOT ESTABLISHED.** The readable source is on 215 at `mcm-repos/socket-presence-api`, and the only timer in it is `reconnectTimeWait: 5 * 1000` in `src/controllers/NatsController.ts:8` — that is NATS reconnecting to its own broker, **not** a presence record expiring. `socket_disconnect` is handled (`src/repositories/AuthRepository.ts:39,716`), so a clean disconnect clears; nothing establishes what happens to a record whose browser vanished |
| Verified vs inference | The four writes, the file, the line numbers and the absence of a presence TTL are **verified**. "A vanished browser stays present" is **unresolved** — it needs a killed-tab test |
| Status | **PARTIAL — the redundant write is real, the TTL is still UNVERIFIED** |
| Missing layer | The write is frontend; the TTL is `socket-presence-api` |
| Files | `src/context/socket-events-context.tsx` (read, not changed — it is already modified on the parent branch by another lane) |
| Overlaps | **The file is already dirty on the working branch.** Editing it here would collide. Handed over instead |
| Permission tests | Not run — no change made |
| Remaining work, as a handover | Drop the `presence` and `on-call-user` emits, both of which carry only `domain` that the `con` record already carries, and keep `user-presence-update` as the one status write. The anchor is the `if (domain) { socket.emit('presence', …) }` block at **line 3674** and the `if (domain) { socket.emit('on-call-user', …) }` block that follows it. Prove it by counting socket frames on connect before and after: four, then two |
| Test to run first | Kill a browser tab without disconnecting (pull the network, do not close the tab) and watch whether the person goes offline, and after how long. That single test settles the TTL half |

---

### Row 19 — Video participant identity

| | |
|---|---|
| Feature | A renamed person's name in a meeting |
| URL | `video-api` · `video-identity-consumer` |
| Dialpad reference | Not applicable — Genesys/Dialpad both treat meeting identity as live. *unresolved* |
| Original finding | Consumer exists; renaming during a live meeting unproven |
| Current finding | **The consumer exists, runs, and cannot reach a live meeting.** `video-identity-consumer` is **online under pm2 for 2 days** (id 30, pid 216102) — it is not a systemd unit, which is why a `systemctl` search for it returns nothing and would have read as "missing". In its source, `meetings` appears **7** times and `displayName` **9**, while `participants` appears **0** and `rooms` **0**, against a control of `identity` at **23** in the same files. So it rewrites the stored display name on a meeting record, and there is no code path of any kind that touches someone who is in a room right now |
| Verified vs inference | The pm2 state and all counts are **verified**. That a live rename does not propagate is **inference from the absence of a path** — stronger than a guess, weaker than a test |
| Status | **PARTIAL** |
| Missing layer | The live layer. A rename needs to reach LiveKit (`mcm-livekit-server`, up 9 days) and update the participant's metadata in the running room |
| Files | None changed |
| Remaining work | Add a participant-metadata update to the consumer, keyed on the room. Prove it with two browsers in one meeting and a rename in a third tab. **That is a real meeting, so it needs the owner's approval and a disposable tenant** |

---

### Row 25 — Emergency address

| | |
|---|---|
| Feature | The address the emergency services are given |
| URL | `did_address_verifications` · provider workflow |
| Dialpad reference | *unresolved.* Dialpad's e911 documentation was not reachable (403) |
| Original finding | Provider workflow and controlled emergency-routing evidence required |
| Current finding | **The table is built and has never held a row.** `mycountrymobile_db.did_address_verifications` exists with exactly the right shape — `company_uuid`, `user_uuid`, `did_id`, `did_number`, `identity_id`, `identity_address_id`, `address_verification_id`, `address_verification_data` — and **0 rows**. Control of the same shape: `identity_address` exists in the same database and is the other half of the pair. Separately, **0** tables and **0** columns anywhere in the estate are named `%emergenc%` or `%e911%`, against a control of **83** `%contact%` tables |
| Verified vs inference | Both counts **verified**. That no customer has a verified emergency address is **inference** from an empty table, and a strong one |
| Status | **MISSING — the plumbing exists, nothing has ever flowed through it** |
| Missing layer | Provider workflow, and the routing that would use the result |
| Files | None changed |
| Remaining work | This cannot be closed by code or by a unit test. It needs the carrier's address-verification API exercised for one real number, and then a controlled emergency-routing test. **Both are outside this lane's limits and both need the owner** |
| Status word | **BLOCKED — needs provider access and owner approval** |

---

### Row 34 — Number lifecycle

| | |
|---|---|
| Feature | Buying, assigning, releasing and billing a phone number |
| URL | `/api/did/*` |
| Dialpad reference | https://help.dialpad.com/docs/manage-a-main-line — *inference*, extract only |
| Original finding | Switch side sound. API-side defects: release not company-scoped, 11 numbers billed nightly, `/api/did/list` unauthenticated |
| **Read Lane K first** | **Lane K owns and has built the release scoping.** `security/lane-k-tenant-isolation-20260920`, commit `11ad2592`, covers `DidController.release` and four sibling handlers with a patch, a rollback, 442 lines of table tests and a verify script. **Lane U did not duplicate any of it** |
| What Lane U adds | **`/api/did/list` is unauthenticated from the open internet, and it is now proven with a same-shape control.** On the public API: `https://api2.mycountrymobile.com/api/did/list` → **200**, `https://api2.mycountrymobile.com/api/did/numbers` → **401**, an invented route → **404**. Inside the same router the pattern repeats: `/api/did/list` **200**, `/api/did/owned-list` **200**, `/api/did/numbers` **401 "Authorization header missing"**, `/api/did/pending-release` **401**. So the 200 is not a mount-point artefact — protected siblings on the identical prefix refuse properly |
| **What it actually leaks, stated precisely** | 50 rows of `type: "dids"` whose attributes are `number`, `description`, `awaiting_registration`, `billing_cycles_count`, `channels_included_count`, `dedicated_channels_count`, `capacity_limit`, `blocked`, `terminated`, `expires_at`, `created_at`. There is **no `company_uuid` and no `user_uuid` on any row**. This is the **upstream provider's DID inventory**, not customers' numbers. It is a real disclosure of the provider account's number list and billing state to anyone on the internet; it is **not** a cross-tenant customer-data leak, and it must not be reported as one |
| The nightly-billing figure | **Not reproduced, and stated rather than guessed.** `mycountrymobile_db.did_numbers` holds **70** rows: **47** with `status='A'` and `deleted_at IS NULL`, **23** with `status='D'`, all 23 of which have `deleted_at` set. That is a clean table. The "11 numbers billed nightly" figure could not be derived from it; it would have to come from the billing job's own run log, which this lane did not read. **Left open rather than closed on a number I did not measure** |
| Verified vs inference | Every status code, count and attribute name above is **verified** |
| Status | **PARTIAL — scoping is Lane K's and built; `/api/did/list` is OPEN; the nightly figure is UNVERIFIED** |
| Missing layer | API — one missing auth middleware on two routes |
| Remaining work, as a handover | Mount the same auth middleware on `/list` and `/owned-list` that `/numbers` and `/pending-release` already carry, in `dist/routers/didRoute.js` and its source twin. Before doing it, **count the frontend callers** — the same measurement that made the S-1 fix safe to land. A 401 on a route the signup flow uses would break signup |
| Owner | This is access control on a public route. It belongs with the **security engineer**, alongside S-1, not in a numbers lane |

---

### Row 37 — Skills routing

| | |
|---|---|
| Feature | "Press 2 for Spanish" reaching a Spanish-speaking agent |
| URL | `/admin-settings/phone/ivr-menus/*` · `/admin-settings/phone/skills` · `/admin-settings/phone/call-queue/*` |
| Dialpad reference | https://help.dialpad.com/docs/differences-between-departments-contact-centers — *inference*, extract only |
| Original finding | A caller's chosen skill is **thrown away** — 0 of 13,466 queue lookups ever carried one. Lost in `fs-configuration-api` |
| **Current finding** | **WITHDRAWN. The finding is wrong on every axis, and the chain is built, live, and in Python** |

**The chain, each link verified on 181 on 20 Sep 2026:**

| Link | Where | Evidence |
|---|---|---|
| 1. The screen writes the skill into the key's value | `src/lib/menu-target.ts`, `…/ivr-menus/add-edit-ivr/index.tsx:327` | `joinMenuTarget(forwardValue, skill)` → `"<queue uuid>~<skill id>"` |
| 2. The stored row really has it | `mcm_1789462060143.ivrs` | `{"key": 2, "type": "QUEUE", "skill": "6aaa29eb…", "value": "6aaa80bb…~6aaa29eb…", "skill_label": "General · Sales"}` |
| 3. The IVR renderer passes it through **whole** | live `fs-configuration-manager` via the shim on `:9002` | asked for that menu; it answered `transfer:'6aaa80bb7adc6367743b2522~6aaa29eb7adc63677429ecbc XML queue' inline` |
| 4. The dialplan splits it and keeps it only for a queue | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `split_menu_skill` at **4620**; the queue-only rule at **4668**; `cc_selected_skill=` set at **5793** (menu path) and **6323** (campaign path) |
| 5. The Lua sends it on | `/etc/freeswitch/scripts/callcenter-queue.lua` | reads `cc_selected_skill` at **38**, appends `skill=` at **325**, reads the answer's `routing.skills` / `routing.caller` back at **391-392** |
| 6. The picker uses it | `/opt/queue-agent-service/queue_agent_service.py` | `caller_skills` parsed at **2766**; the caller's choice narrows the queue's requirement rows from **1452**; `holds_skills`, `skill_score`, `apply_requirements` all take `caller_skills` |

**Why the original diagnosis missed all of it.** It looked at the Go service,
and the Go service is not in this path. Three separate things are true:

- **The live dialplan is Python, not the Go `fs-xml-api`.** `systemctl cat
  fs-xml-api` → `ExecStart=/usr/bin/python3 /opt/fs-xml-api-1.2.5/dialplan_service.py`.
- **The live picker is Python, not the Go `fs-callcenter`.** Port 9006 is held
  by `/opt/queue-agent-service/queue_agent_service.py` (pid 2919296). The Go
  source on 215 still calls `GetAgentsByQueueStrategyAndSkill(ctx, queue,
  strategy, "")` — a hard-coded empty skill — and is **stale relative to live**.
- **`fs-configuration-api`'s queue branch is never reached.** In seven days it
  logged **353** configuration requests, **115** of them IVR — so the service is
  alive and working — and **0** carrying a `CC-Queue`. Its `callcenter.conf`
  branch is answered ahead of it by a Python shim (`/opt/callcenter-config-shim/`),
  whose own docstring says the original "is a stripped binary with no source
  anywhere on the machine". **That statement is now false** — the source is on
  215 — and it should be corrected before someone plans around it.

**The 13,466 figure is real, reproduces exactly, and is the expected figure.**
`journalctl -u queue-agent-service`, whole retained window from 2026-09-10:
**13,466** `"queue lookup"` lines across **112** distinct queues, **13,466**
with `"caller_skill": ""`, **0** with a skill. The reason is not a defect:
across **83** tenant databases there are **31** saved IVR menus in total, and
exactly **2** carry a `~` key. Both of those queues *are* busy — 972 and 77
lookups — but every one arrived by a route other than the menu key; the 38
dialplan transfers into the `queue` context in the same window all carried a
bare uuid with no `~`, and one sampled line shows why (`"user": "7308"`,
`"cid": "7308_web"` — an internal user dialling the queue directly).

**What was actually missing: a test.** The chain crosses four languages and the
only thing holding it together is one tilde character, and nothing tested it
from this side.

| | |
|---|---|
| Built | `src/lib/menu-skill-contract.ts` — the split written against `dialplan_service.py:4620`, the queue-only rule from **4668**, the actions the dialplan emits, the query the Lua adds, and `censusMenu()` which separates "no menu asks for a skill" from "a menu asks and it is dropped" |
| Tests | `tests/menu-skill-contract-test.cjs` — **41 assertions**. Both live menu rows verbatim; the live rendered transfer string as a parity check; the queue-only rule over seven forward types; malformed input; a control proving the tests pass because of `~` specifically and not because any separator works |
| Wired into | `scripts/test-core-regressions.mjs` |
| Commit | `1c13c88b` |
| Status | **MATCH in source and live render · UNVERIFIED by a real call** |
| Remaining work | One real call into one of those two menus, pressing that key, and one line in the picker log showing a non-empty `caller_skill`. **That is a real call and is outside this lane's limits** |

---

### Row 39 — IVR versioning

| | |
|---|---|
| Feature | Drafting an IVR menu and publishing it |
| URL | `/admin-settings/phone/ivr-menus/*` |
| Dialpad reference | *unresolved* (403) |
| Original finding | No version/draft/published column anywhere. Control cited: `vm_pin_policy_version` |
| Current finding | **Confirmed missing, but the cited control does not exist and a better one does.** `vm_pin_policy_version` returns **0** columns across the whole estate — so the original control would have proved nothing. The correct same-shape control is `company_settings.version` and `company_settings_history.version`, which exist in **82 of 83** tenant databases each. Against that, `ivrs` has **27** columns in every one of **83** databases and **0** named `%version%`, `%draft%` or `%publish%`. (A naive `%version%` search across all schemas returns **205** hits, every one of them inside MySQL's own `information_schema` / `performance_schema` — a textbook wrong-shape control, recorded here so nobody repeats it) |
| Verified vs inference | All counts **verified** |
| Status | **MISSING** |
| Missing layer | Migration first, then API, then screen |
| Files | None changed |
| **Deliberately not half-built** | A draft/publish model that exists in the database but not in the dialplan is worse than none: an admin would save a draft, see it listed, and callers would hear it immediately. The shape that would work is the one `company_settings_history` already uses in 82 databases — a live row plus a history table — because the switch reads the live row and needs no change at all |
| Remaining work | Sized, not started. `ivrs.version` + `ivrs_history`, mirroring `company_settings` / `company_settings_history`; publish writes the live row, draft writes only history. Needs a migration, which this lane may not run |

---

### Row 42 — Chat / agent chat

| | |
|---|---|
| Feature | Who can see and post in a chat, and under what name |
| URL | `chat-api` (pm2 id 2, online 9 days) |
| Dialpad reference | *unresolved* (403) |
| Original finding | Identity and permission propagation partly built |
| Current finding | **"Partly" is exactly right, and the split is measurable.** Across **87** TypeScript files in `chat-api/src`: `auth` in **14**, `companyUuid` in **9**, `company_uuid` in **7**, `permission` in **7**, `role` in **5**, `participants` in **1**, and `identity` in **0**. Control: `message` in **42**. So tenant scoping and permission plumbing are present and real; the connection to the central identity service is entirely absent |
| **A correction to my own method** | My first pass reported `permission`, `role`, `company_uuid` and `identity` as **0 each** — a `cd` had failed. The control (`message`) also returned 0, which cannot be true of a chat service, and that is what caught it. The zeroes above are from the re-run |
| Verified vs inference | All counts **verified** (re-run with a passing control) |
| Status | **PARTIAL** |
| Missing layer | Event consumption — `chat-api` has no identity consumer, while video, pbx, billing, campaign and ai all do |
| Files | None changed |
| Overlaps | Row 45. Both are the same shape: a consumer that exists for some services and not others |
| Remaining work | A `chat-identity-consumer` on the pattern of the five that exist, or — better, and cheaper — a single consumer that projects into every service rather than five near-copies |

---

### Row 43 — Cross-channel customer identity

| | |
|---|---|
| Feature | Recognising that the caller and the chatter are one person |
| URL | none — there is no screen |
| Dialpad reference | *unresolved* (403). Genesys is the better benchmark here and was not reachable either |
| Original finding | No merge/unmerge or consent model |
| Current finding | **Confirmed, and the near-miss is worth naming.** **0** tables named `%merge%` and **0** named `%consent%` anywhere in the estate, against a control of **83** `%contact%` tables. There ARE **7** tables matching `%identit%` — `identities`, `identity_address`, `identity_proofs`, `identity_profile_history`, and three `*_identity_receipts` — and they are **not** this. They are KYC and address-proof records plus the propagation receipts the identity consumers write. Anyone searching for "identity" here will find them and conclude the row is built |
| Verified vs inference | The counts are **verified**. That the 7 tables are KYC rather than customer identity is **verified** from their columns (`identity_address` holds postal address fields; `did_address_verifications` references `identity_address_id`) |
| Status | **MISSING** |
| Missing layer | All of them — data model, API, screen, and a consent policy that is a legal question before it is a technical one |
| Files | None changed |
| Remaining work | Not sizeable without the owner. A merge model without an unmerge is a one-way door, and a consent model is a decision about what the business promises customers |
| Status word | **BLOCKED — needs an owner decision before any design** |

---

### Row 45 — Campaigns

| | |
|---|---|
| Feature | A renamed person's name on their campaign records |
| URL | `/auto-dialer/campaign/*` |
| Dialpad reference | *unresolved* (403) |
| Original finding | A renamed person keeps their old name — 7 of 391 campaign copies disagree; `campaign-identity-consumer` contains `campaigns` **0** times, control `queues` 10 |
| Current finding | **The service-level finding reproduces exactly and is more damning than it reads.** `/var/www/prod/campaign-identity-consumer/src/`: `campaigns` **0**, `campaign_contacts` **0**, `campaign_numbers` **0**, `full_name` **0** — while `queues` appears **10** times in `server.js` and **5** in `projectionVerification.js`. The service named *campaign*-identity-consumer updates **queues**. It is online under pm2 (id 24, 2 days, 4 restarts), so it is doing that work correctly and simply never touches a campaign |
| The 7-of-391 figure | **Not reproduced, and I say so rather than repeat it.** Campaigns are in **MongoDB**, not MySQL — confirmed: **0** tables matching `%campaign%` in any of the 83 tenant databases or the central one, against a control that the same query returns the `did_*` tables correctly. MongoDB on 181 requires authentication, and the credential is in an env file this lane may not read. The 7/391 figure stands as someone else's measurement, unconfirmed here |
| Verified vs inference | The service counts, the pm2 state and the MySQL absence are **verified**. The 7/391 is **unresolved** |
| Status | **MISSING** |
| Missing layer | Event consumption — the same shape as row 42 |
| Files | None changed |
| Remaining work | Either extend the consumer to the campaign collections, or — the better answer — **rename the service**, because a service called `campaign-identity-consumer` that contains the word `campaigns` zero times will mislead the next person exactly as it misled this row |

---

### Row 55 — Audit trail

| | |
|---|---|
| Feature | A durable record of who did what, and whether it worked |
| URL | `dist/middlewares/AuditTrail.js` · `company_audit_logs` |
| Dialpad reference | https://help.dialpad.com/docs/admin-permissions-in-dialpad — *inference*, extract only |
| Original finding | Records successes only — `AuditTrail.js:49` returns early outside 2xx; no outcome column. The one audited read logged 0 rows against 661 302-redirects |
| Current finding | **Holds. Verified in the live bundle**: `if (res.statusCode < 200 \|\| res.statusCode >= 300) return;` is still there (**1** hit). `company_audit_logs` has **13** columns, neither `outcome` nor `status_code` among them, and it exists in **exactly one** database — the central `mycountrymobile_db` — and **none** of the 83 tenant databases (control: `call_history` in 83, `company_settings` in 82) |
| **Re-measured** | Over the **whole retained** nginx window on 181, every `/recording/` request: **780 × 302**, **482 × 204**, **10 × 401**, **3 × 403**, **1 × 404**, nothing else. Control: **3,686** lines matching `/api/media/`. Lane F's 661 × 302 was the narrower 15–19 Sep window; the **10** and the **3** agree exactly. `default-api/src/helpers/auditOutcome.ts` on 215 says "4 × 401", which agrees with neither and **should be settled before that comment is trusted** |
| **Who owns the build** | **Not Lane U.** The backend change already exists in source on 215: `helpers/auditOutcome.ts` (20 Sep 10:17), `middlewares/AuditTrail.ts` (10:14) carrying an `MCM_AUDIT_OUTCOME_V1` marker, and `migrations/20260920120000-company-audit-logs-outcome.js`. **None of it is deployed**: `MCM_AUDIT_OUTCOME_V1` in **0** dist files, `auditOutcome` in **0**, against a control of `MCM_AUDIT_TRAIL_V1` in **16** |
| What Lane U built | The gate nobody had written. `auditRolloutGate()` in `src/lib/audit-outcome.ts` answers **SAFE**, **COLUMNS FIRST**, **UNSAFE — ALREADY RECORDING**, or **UNPROVEN**. The dangerous state is the reason it exists: deploy the middleware before the columns land and every refusal is written with nowhere to say it was refused, so a denial becomes indistinguishable from a success and the rows have to be found and deleted afterwards. `rowsGainedFrom()` says what the change buys from a real access log: **793 rows** on that one route, itemised — 780 succeeded, 13 denied |
| Tests | **11 new assertions** in `tests/audit-outcome-test.cjs`, including a control that the 13-column list is the real one (`changes` is in it, `outcome` is not) |
| Commit | `5fd5bcf5` |
| Status | **PARTIAL — diagnosis CONFIRMED-by-measurement, build owned elsewhere, gate TESTED** |
| Rollback plan | The gate is a pure function in `src/lib`. Reverting `5fd5bcf5` removes it and nothing else; no dist file, no database and no running process was touched |
| Dependencies | The migration must run first. **This lane may not run migrations** |
| Remaining work | Run the migration; re-read the column list **from the database, not from the migration table**; then deploy the middleware. In that order |

---

### Row 58 — All-customer rollout

| | |
|---|---|
| Feature | Being able to say a change reached every customer |
| URL | none |
| Dialpad reference | Not applicable |
| Original finding | `SequelizeMeta` in 0 of 83 tenant databases (control `call_history` 83). Drift measurable |
| Current finding | **Confirmed, refined, and the drift underneath it is worse than the tracking gap.** `SequelizeMeta` exists in **exactly one** database — the central `mycountrymobile_db`, holding **65** rows — and in **none** of the 83. Controls of the same shape and same query: `call_history` **83**, `ivrs` **83**, `company_settings` **82**. `schema_migrations` **0**, `migrations` **0** |
| **The drift, measured** | **83** tenant databases hold **22** distinct table names between them, and only **TWELVE** tables exist in all 83. Per-tenant table counts run **12 to 21**, averaging **16.2**. `company_settings` is in **82**, not 83 — and nothing anywhere records which tenant is missing it, or why, or when. `coaching_teams` **50**, `screen_recordings` **42**, `report_schedules` **25**, `voicemail_actions` **23**. And four `call_history_bak_*` tables are still sitting in **1, 1, 18 and 23** databases from September repairs nobody cleaned up |
| Verified vs inference | Every number **verified** from one `information_schema` query |
| What Lane U built | `schemaDrift()` and `readEstate()` in `src/lib/rollout-registry.ts`, extending Lane F's module rather than replacing it. Uniformity comes out at **74%** (1,343 of a possible 83 × 22 = 1,826 pairs). The verdict is **UNTRACKED AND DRIFTED**, which is deliberately worse than either word alone: the databases differ *and* nothing recorded how, so there is no way to find the right per-tenant starting point except by reading all 83. Left-over `*_bak*` tables are separated from real drift, so nobody is asked to "add `call_history_bak_20260904_122457` to the other 82" |
| Tests | **11 new assertions** in `tests/rollout-registry-test.cjs`, with all 22 live table counts as the fixture and the arithmetic checked rather than asserted from memory |
| Commit | `5fd5bcf5` |
| Status | **MISSING in the product · the measurement is TESTED** |
| Dependencies | Lane F's `rollout-registry.ts` (`5071c01f`), cherry-picked here as `0572eb4c` |
| Rollback plan | Pure functions in `src/lib`. Reverting `5fd5bcf5` removes them; nothing else changes |
| Remaining work | Give all 83 databases a migration record, backfilled **from what each actually has, not from what it should have**; decide per table whether the four uneven ones are wanted everywhere or nowhere; remove the leftovers or record in writing why they stay |

---

## Gates

Each run alone, into its own log, no pipe. Built as `ucaas`, never as root.

| Gate | Command | Exit | Result |
|---|---|---|---|
| Core regressions | `npm run test:core` | **0** | **141 tests, 141 ok, 0 not ok** (119 before this lane's row 55/58 additions) |
| TypeScript | `npx tsc -b` | **0** | clean |
| Vite | `npx vite build --outDir <scratch> --emptyOutDir` | **0** | built in 48.28 s; the pre-existing large-chunk warning remains |
| ESLint (targeted) | `npx eslint src/lib/menu-skill-contract.ts src/lib/audit-outcome.ts src/lib/rollout-registry.ts` | **0** | clean |

New assertions by suite: `menu-skill-contract` **41** · `audit-outcome` **+11**
· `rollout-registry` **+11**.

**The `ucaas` build must not be deployed, and this reproduces the known defect
exactly.** `api2.mycountrymobile.com` appears in **0** files of the build output,
against a control of `Recording` in **45** — the same measurement the handover
register records, from the same cause (`vite.config.ts:12` sets
`envDir: '/etc/mycountrymobile-web'`, which is `drwx------ root root`). The build
is a **gate pass, not an artefact**. Fixing it is Lane S's.

### Test categories covered

| Category | Where |
|---|---|
| Happy path | All three suites |
| Boundary / malformed | `~` with no target, no type, null/undefined/`{}`/`[]`; malformed census; malformed gate state |
| Permission | **Not applicable to these three modules** — none of them decides access. Said plainly rather than claimed |
| Tenant / scope | `menu-skill-contract`: the same skill id under two tenants reads identically, and no function resolves a skill id (so none needs a tenant to look it up in). `rollout-registry`: the drift census is per-tenant by construction |
| Concurrency | **Not applicable** — all three are pure functions with no shared state. A purity test asserts the input row is not mutated |
| Failure / recovery | `auditRolloutGate` never throws on malformed state; `schemaDrift` never throws on malformed census; `censusMenu` handles a null menu |
| Idempotency | `readMenuKey` twice gives the same answer and mutates nothing |
| Regression of the original finding | Each suite restates the sheet's own finding as a test |
| Control | Every zero in this document has a same-shape control beside it, and the controls that failed are reported as failures |

---

## What this lane did not do, and why

| | |
|---|---|
| No deployment, no restart | Outside the lane's limits, and deployment is paused programme-wide |
| **No migration executed** | Rows 15, 39 and 55 all need one. Each is sized and left OPEN rather than half-built |
| No real call | Row 37's last link and row 19's live rename both need one |
| No number provisioned or released | DIDs are billed |
| No env file read, printed or committed | This is why rows 45 and the MongoDB half of 16/19/42 could not be measured directly. MongoDB on 181 requires authentication and the credential lives in an env file |
| No role changed, no destructive test | — |
| 181 read-only throughout | Every command run there was a read, a count, or a config render that writes nothing. The one HTTP request that *renders* (the IVR menu through the shim) produces XML and changes no state |

---

## Files changed

```
src/lib/menu-skill-contract.ts            new,  41 assertions behind it
tests/menu-skill-contract-test.cjs        new
src/lib/audit-outcome.ts                  extended (Lane F's module)
tests/audit-outcome-test.cjs              extended
src/lib/rollout-registry.ts               extended (Lane F's module)
tests/rollout-registry-test.cjs           extended
scripts/test-core-regressions.mjs         one suite wired in
docs/LANE-U-REMAINING-ROWS-2026-09-20.md  this file
```

**No file owned by another lane was edited.** `UserController`, `DIDNumber`,
transfer, the greetings backfill, `contact-center-roles.ts`,
`WorkdayPermissionGuard`, `role-model.ts`, Lane G's migration, the seven account
screens, the build pipeline and Lane B's modules were all read where needed and
none was changed. Three changes this lane found but did not make are written up
as handovers with their exact anchors: **row 16** (`socket-events-context.tsx`
line 3674 — the file is already dirty on the working branch), **row 34**
(`didRoute` `/list` and `/owned-list`, which belong to the security engineer),
and **row 55** (the `default-api` middleware, already under construction by
another party).

---

## Handovers, in the order they should be picked up

1. **`/api/did/list` is answering 200 to the open internet** (row 34). Two
   routes, one middleware, one preflight count of frontend callers. Security
   engineer.
2. **Correct the shim's docstring** (row 37). `/opt/callcenter-config-shim/callcenter_config_shim.py`
   states that `fs-configuration-manager` "is a stripped binary with no source
   anywhere on the machine". The source is on 215 at
   `mcm-repos/fs-configuration-api`. Someone will plan around that sentence.
3. **`campaign-identity-consumer` should be renamed** (row 45) — it contains the
   word `campaigns` zero times and updates queues.
4. **`fs-callcenter` and `fs-xml-api` on 215 are stale relative to live** (row
   37). The Go `fs-callcenter` still hard-codes an empty skill; the live picker
   is `/opt/queue-agent-service/queue_agent_service.py`. A rebuild from 215
   would be a regression, and this is the same class of finding Lane K recorded
   in `SOURCE-TWIN-tenant-scope-did.md`.
5. **Settle the 401 count** (row 55): 10 by two independent measurements, 4 in
   the comment on 215.
6. **Kill a browser tab with the network pulled** (row 16). One test settles the
   presence TTL question that has been NOT ESTABLISHED for two rounds.

---

## Status

**CLAIMED and TESTED.**

Three gates pass and 141 assertions hold. Nothing here is CONFIRMED — Lane U
does not promote its own rows. Nothing is deployed. Nothing on 181 was written.

Row 37's original finding is **withdrawn**, and it is withdrawn in the direction
that costs this programme least: the feature is more built than anyone thought,
and the only thing it still needs is one phone call.
