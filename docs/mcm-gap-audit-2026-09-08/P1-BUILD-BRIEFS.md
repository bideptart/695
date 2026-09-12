# Priority-1 build briefs — the eight gaps still open

Written 10 September 2026 from the 8 Sep audit (`REPORT.md`, `_data/aud01/02/08/09/12.py`), `BUILD-PLAN.md`, the design docs each row cites, and a fresh read-only pass over the live system (mcm-new router, queue service, lua, cdr-ingest, api2 source and the production MySQL). Where the live system has moved on since 8 Sep the brief says so and re-scopes the work to what is genuinely left. Where a fact could not be established it is marked **NOT DETERMINED**.

Excluded by the owner (not briefed): SMS end-to-end, E911 registration, plan-tier pricing (super-admin portal), recording retention.

## Ground rules (apply to every brief)

- Production runs the backend from compiled `dist`; a new endpoint ships either as a dist patch script (`backend-patches/<service>/patch_*.py`, `--check` / apply / idempotent / backs up / `node --check`) or a real build that then **re-applies every dist-only patch** listed in `backend-patches/RUNNING-CODE.md`. A plain rebuild wipes them (it happened 31 Aug).
- Switch changes are staged as idempotent scripts under `backend-patches/switch/` in the `patch_after_ring_targets.py` shape: assert each anchor exactly once, back up, `py_compile`, abort and restore on failure. `fs-xml-api` restarts only in a 0-call window; lua needs no restart (read per call); the queue service (`queue-agent-service`) keeps its live-call table in memory, so restart it between calls. FreeSWITCH itself runs in Docker on mcm-new: only `/etc/freeswitch` and `/opt/call-recordings` survive a container recreate.
- Nothing is DONE until retested with a control (audit loop OPEN → CLAIMED → CONFIRMED). Write the retest before the code.
- The website tree is shared by several sessions: build from a worktree seeded from the live dist, never `git add -A`, and append to `/root/AGENT-SYNC/CAMPAIGN-SYNC.md` before touching anything queue- or campaign-shaped.
- Nothing on a screen or in a comment names a competitor.

## Overview

| # | Gap (audit row) | Lane | Effort | Key dependency |
|---|---|---|---|---|
| 1 | Main line object + main-line fallback (1.1, 2.16) | numbers / router (this session) — DID lane coordination | L (B1–B2 are M) | Owner: is the sign-up number free (type F)? DID-SYNC lane owns `didRoute.ts` |
| 2 | Number assignment target + room-phone ownership (1.11) | numbers / router | M | Same DID lane; the queue-id convention (uuid vs `_id` vs id) settled once in the backfill |
| 3 | Queue extras: whisper, conditional overflow, service level for routing, two engines (2.8) | queue: picker + lua + queue_media | M | Owner decision to unload `mod_callcenter`; campaign-api deploys frozen (schema already tolerant) |
| 4 | In-queue callback (8.4) | queue-agent-service + esl-manager | **S** (built; dispatch is switched off) | A live test window; `CALLBACK_DISPATCH=1`; calling-hours guard before dispatch |
| 5 | RBAC coverage (9.4) | **structure session — coordinate, do not build in parallel** | L, phased | The guard code is uncommitted in `default-api`; commit first |
| 6 | Domestic call metering + balance guard (12.3) | cdr-ingest + router + default-api | L | Inbound ratecard uuid points at nothing; `plan.call_countries` must be seeded; report-mode week before enforcing |
| 7 | Credits / wallet / auto-recharge (12.9) | default-api billing | M | Owner: default trigger ($5 in the reference); second cron box set to `NODE_APP_INSTANCE≠0` |
| 8 | Taxes & regulatory fees (12.10) | default-api billing | M now, L with a vendor | Owner: selling entity + tax registration; vendor only at the revenue trigger |

Row numbers are the audit's (module.row). Lanes follow `BUILD-PLAN.md`: router / lua / queue service / numbers = this session; RBAC = the structure session.

---

## 1. Company main line — the object, and where its calls fall when nobody answers (1.1 + 2.16)

**What it is / why it matters.** Every phone system a business buys has a front door: one number that belongs to the company rather than to a person, with named operators, hours, a greeting, and a fixed answer to "where does a call go when nobody picks up". MCM routes number by number, so an admin cannot point at the company's number, cannot name who answers it, and cannot set a company-level fallback. Enterprise buyers ask for this on day one, and five other audit rows are downstream of it (S1).

**What exists today (verified 10 Sep).**
- `did_numbers` (live `SHOW COLUMNS`): `company_uuid`, `site_uuid`, `user_uuid`, `did_name VARCHAR(36)`, `type ENUM('F','P','A')`, `status ENUM('A','D')`, `forward_call_actions TEXT`, `deleted_at`. **No `owner_type`, no `is_main_line`.** `companies` has **no** `main_did_uuid`. `sites` has `caller_id_type` (`MAIN` on 5 sites, `CUSTOM` 28, `BLANK` 2) and `caller_id_name`.
- The switch already has an implicit main number: `get_caller_did()` at `dialplan_service.py:234` = `SELECT did_number FROM did_numbers WHERE company_uuid=%s AND status='A' ORDER BY id LIMIT 1` (no `deleted_at IS NULL`, so a released number can still be presented). Consumers: `site_caller_id_actions` :475 (rule MAIN, resolved per company not per site), the outbound caller-ID fallback, and `person_external_leg` :2361 (also a hard gate: no active number, no forward-to-mobile leg).
- Live population on the unified cluster: 5 companies own active numbers, 1 of them owns more than one, and for **4 of the 5** the implicit main number is assigned to a person (`user_uuid` set) — the company presents an employee's direct line.
- A number with no routing: `build_inbound_dialplan` :4005 logs `no forward_call_actions for DID` and returns `NOT_FOUND_TPL` — the caller is dropped. There is no company safety net.
- The "operators missed" vs "no operators" split already exists **for groups**: the DEPARTMENT branch (:4290–4310) uses the group's own `failover` (via `person_after_ring_actions`) when members were rung and missed, and a separate `group-empty` path when there is nobody to ring. Both fall to the same `fallback` today.
- Signup shows "Choose a main number for your account" (`src/pages/signup/phone-lines.tsx:523`) and records nothing. `PATCH /api/did/:uuid` → `DidController.update` (:296) is bound (label rename, live since 8 Sep). `patch_keep_forwarding_on_unassign.py` is live (unassigning a person no longer deletes routing). `company-details.tsx:32` names the MAIN rule; `src/lib/location-readiness.ts:110` lists "Main line number" as a known gap.
- Reference behaviour (mod02 row 2.16): two branches on one screen — *no operator* (the line rings nobody) and *fallback* (operators rang and missed), same destination list for both; an operator is unavailable when in DND or not logged in.

**Design.**
- Data (`mycountrymobile_db`):
  - `main_lines` — `uuid, company_uuid, site_uuid, name, short_name, operator_group_uuid (a ring_groups row created with the line, in the tenant DB), routing JSON (same shape as forward_call_actions: call_handling.business_hours / closed / holidays, after_ring = operators-missed, no_operator = new key), greeting_uuid, voicemail_greeting_uuid, hold_media_uuid, created_at, updated_at`. One per site; `sites.is_default` site's line is the company line.
  - `did_numbers.owner_type ENUM('user','group','queue','ivr','room','main_line','unassigned')` + `owner_uuid` (shared with brief 2); `companies.main_did_uuid` (B1, backfilled to exactly what `ORDER BY id LIMIT 1` returns today so deploy day changes nothing).
- Routing stays MySQL-only for the router: on every main-line save the API **writes the line's routing into each owned number's `forward_call_actions`** (one source, N copies, plus `main_line_uuid` in the blob for reporting). Operators are routed as `DEPARTMENT → operator_group_uuid`, so the existing branch does the ringing; the after-ring machinery (`PERSON_AFTER_RING_TYPES`, `CONTEXT_FOR_ROUTE`, `person_external_leg`) already covers voicemail / extension / outside number / queue / menu / hangup for both branches.
- Router changes (one patch, `patch_main_line.py`): (a) `get_caller_did` reads `companies.main_did_uuid` first, falls back to the old query with `deleted_at IS NULL` added; (b) `site_caller_id_actions` receives the site and resolves that site's main line's number, then the company's; (c) DEPARTMENT `group-empty` path uses `call_handling.no_operator` when present instead of `fallback`; (d) the `no forward_call_actions` path looks up the company's default main line and transfers into it instead of `NOT_FOUND_TPL` (the company safety net, B6).
- API (default-api, new `routers/mainLineRoute.ts`, `controllers/MainLineController.ts`): `GET /api/main-line?site_uuid`, `POST /api/main-line/save`, `POST /api/main-line/:uuid/numbers` (attach/detach → sets `owner_type='main_line'`), `POST /api/main-line/:uuid/operators` (rewrites the operator ring group), `PATCH /api/company/main-number` (B2), and a `DELETE /api/did/delete-did` guard that refuses to release the main number without `confirm=true` and returns the three consequences. `SiteController.create` creates the site's main line; signup creates the default site's line and attaches the chosen number **before** the paid step, through `POST /api/did/buy-trial` (type `F`) — owner decision on whether that number is free.
- UI: Company > Locations > new "Main line" tab (`src/pages/admin-settings/company/main-line/`), reusing `set-number-forwarding/call-handling/*` for hours/routing and the greeting picker; Company > Details shows the actual main number; Numbers list gains "Set as main number" and the release warning; Numbers by line and group caller ID read `owner_type` (delete the three-way id indexing in `use-group-caller-id-options.ts`).

**Build steps.**
1. Migration (`backend-patches/default-api/migrations/`): add `companies.main_did_uuid`, `did_numbers.owner_type/owner_uuid`, create `main_lines`; backfill `main_did_uuid` with the router's query; backfill `owner_type` from the routing blob (see brief 2 step 1).
2. Router patch B1+B3: `get_caller_did` + `site_caller_id_actions` (fail-safe: any error → old behaviour). Restart in a 0-call window.
3. `MainLineController` + route; `SiteController.create` hook; the routing fan-out writer (`MainLineService.applyRouting`).
4. Router patch B6 + no-operator branch: `no_operator` key in DEPARTMENT `group-empty`; default-line transfer where `NOT_FOUND_TPL` is returned for a routed-to-nothing number.
5. UI: Main line tab, Company > Details row, Numbers actions, signup attach-before-pay.
6. Retire the blob-derived reconstruction in `by-line/index.tsx` and `use-group-caller-id-options.ts` once `owner_type` is populated.

**Verification.** (a) B1 control: for every company, the number `get_caller_did` resolves before and after the migration is the same (script both sides). (b) Live: call the main number in hours → an operator rings; with the operator list emptied → the *no-operator* destination plays (voicemail greeting), not the fallback; with operators rung and unanswered → the *fallback* destination. (c) Point a number at nothing, call it → the company line answers instead of a drop (control: before the patch the router log shows `no forward_call_actions`). (d) Two sites, two main numbers, one outbound call from each with rule MAIN → each presents its own. (e) Release attempt on the main number → refused with the three consequences named. Done = a–e pass and `location-readiness.ts` no longer lists the main line as a gap.

**Effort & risk.** L overall (B1–B3 are M and safe alone). Main risk: `didRoute.ts` / `DidController.ts` regressed twice on 3–4 Sep under ~58 concurrent sessions — coordinate with the DID-SYNC lane and touch those files only through a single patch. Row 1.1 was on the owner's hold list on 8 Sep; the owner's 10 Sep P1 list re-opens it. Dependency: owner decides whether the sign-up number is free.

**Deploy notes.** default-api: new router + controller = real build (re-apply dist patches) or one dist patch; `main_lines` can be `sync()`-created on first use (the voicemail_actions pattern) but `did_numbers`/`companies` need the ALTER. Router: one idempotent script, restart in a window, mtime older than process start. `fs-xml-api` holds one cached connection without autocommit — restart it after the migration so the new columns are visible.

---

## 2. Number assignment target — group / queue / menu / room / main line, and room-phone ownership (1.11)

**What it is / why it matters.** An admin should be able to say what a number *belongs to* — a person, a team, a queue, a menu, a meeting-room handset, or the company — and see that in the inventory, reports and caller-ID pickers. Today a number can be owned only by a person; everything else is reconstructed backwards from the routing blob and lost the moment forwarding is removed.

**What exists today (verified 10 Sep).**
- Routing to any target already works: `forward_call_actions.call_handling.business_hours {type,value}`; `build_inbound_dialplan` honours EXTENSION / VOICEMAIL / IVR / QUEUE / DEPARTMENT / PHONE / HANGUP / GREETING / MESSAGE (number→PHONE, →QUEUE, →group proven 5 Sep). AI has no branch. DEVICE's `value` meaning was never established (tracker F4) — so **a number cannot be pointed at a room phone**.
- Ownership: `did_numbers.user_uuid` only (live columns above). `didRoute.ts` binds `/assign-did/:uuid`, `/assign-number`, `/assign-to-ivr`, `/remove-assign-did`, `/set-default-did` (writes `users.caller_id`, not ownership). The assign screen (`src/pages/admin-settings/numbers/assign-did/index.tsx`) lists people only. Three screens store a queue under `uuid`, `_id` or `id` (numbers audit).
- Room phones: `sip_devices` with `user_uuid IS NULL` is a room phone (`label`, `sip_username`, `site_uuid`); `room_phone_by_extension()` at `dialplan_service.py:2982` is **live** on the internal-call path (BUILD-PLAN: wired 8 Sep 13:04; audit row 6.5 moved BROKEN → PRESENT, still needs a room device + test call to reach WORKING). Desk-phone audit F: a room extension has no hours/greeting/voicemail and no licence concept. Genuinely left: inbound number → room, the owner column, and the assign screen.

**Design.**
- Data: `did_numbers.owner_type` + `owner_uuid` (shared with brief 1). Backfill once from the blob: `QUEUE`→queue (normalise to the campaign-api `_id`), `DEPARTMENT`→group, `IVR`→ivr, `EXTENSION` with `user_uuid`→user, else `unassigned`.
- API (default-api): `POST /api/did/assign-target/:uuid {owner_type, owner_uuid}` — one call that writes the owner **and** the matching routing blob (`{type, value, name, extension}`), replacing the three divergent writers; `POST /api/did/remove-assign-did` clears the owner and keeps routing (the `patch_keep_forwarding_on_unassign` rule); `GET /api/did/list` returns `owner_type`, `owner_name`. Route type for a room: `ROOM` with `value = sip_devices.uuid`.
- Router: `ROOM` branch in `build_inbound_dialplan` — look up the device by uuid (company-scoped, `user_uuid IS NULL`), bridge to `desk_logins(company, sip_username)` with `DESK_LEG_OPTS` (the same leg the internal path builds), after-ring = the number's `after_ring`; `ROOM` added to `TRANSFER_CONTEXTS` so a menu key can send a caller to a room. Everything else already exists.
- UI: assign screen becomes a target picker (Person / Group / Queue / Menu / Room phone / Main line) fed by the existing lists (`useUsersDirectory`, groups, `/api/call-queue/list`, IVR list, `sip_devices` room tab, main lines); Numbers by line and Number Management "Assigned to" filter read the column.

**Build steps.**
1. Migration + backfill script (`backend-patches/default-api/migrations/`), with a dry-run report listing every number whose blob could not be resolved (left `unassigned`, nothing changed).
2. `DidController.assignTarget` + route; make `assignDid`, `assignToIvr` and the Set Forwarding save call the same writer so the queue-id convention has one home.
3. Router `patch_room_route.py`: `ROOM` branch + transfer context; fail-safe (unknown device → today's `NOT_FOUND_TPL` path, logged).
4. Assign screen target picker; list/filter columns; delete the blob reconstruction in `by-line` and `use-group-caller-id-options.ts`.
5. Room phone: hours/voicemail are the main line's (brief 1) until rooms get their own — say so on the room tab.

**Verification.** (a) Assign a number to a room phone; call it from the PSTN → the handset rings (control: the same call before the patch returns `NOT_FOUND_TPL` in the router log). (b) Dial the room's extension from extension 1000 → rings (already the internal path; confirms the device). (c) Assign a number to a queue from the new picker; the queue's own screen and Numbers by line both show it, and `owner_uuid` equals the campaign-api `_id`. (d) Remove forwarding → `owner_type` unchanged (control: the label survives too, per row 1.14). Done = a–d with the router log lines quoted.

**Effort & risk.** M. Risk: the DID lane's volatility (same as brief 1); the backfill must not guess — unresolved rows stay `unassigned`. No vendor dependency.

**Deploy notes.** ALTER TABLE + backfill first (reversible: the blob is untouched). default-api controller as a dist patch or build. Router patch + window restart. Website build from a seeded worktree.

---

## 3. Call queue extras — agent whisper, conditional overflow, service level in routing, and the two-engine question (2.8)

**What it is / why it matters.** The waiting experience is where a contact centre earns or loses trust: tell the caller how long, offer a way out before they give up, prepare the agent before the connect, and move callers when a queue is drowning. Two of the four audited extras have shipped since the audit; this brief covers what is genuinely left.

**What exists today (verified 10 Sep, all on mcm-new).**
- **Estimated-wait announcement — LIVE since 9 Sep** (ledger N-29): picker returns `estimated_wait_seconds` per poll (`queue_agent_service.py:2673`, position × average handle time ÷ agents on duty); `callcenter-queue.lua:968–1010` speaks it on the announcement clock, silent above 30 min; `queue_media.py:373` sets `cc_announce_wait` from `settings.waiting.announce_wait_time`. Audit row 2.8's "announce_wait 0" is stale.
- **Service-level target — LIVE in reporting since 9 Sep**: `settings.after_call.service_level {enabled, percent, seconds}` accepted by `campaign-api/src/schemas/queue.ts:221`; tenant-api reports `service_level_percent` per queue against the configured seconds (`patch_service_level_target.py`, `patch_queue_service_level.py`, `patch_short_abandon.py`). **Not used for any routing decision or alert.**
- **Agent whisper — 0** occurrences in `queue_agent_service.py`, `callcenter-queue.lua`, `queue_media.py` and `cc_agent_leg.lua`. **Conditional overflow while waiting — 0** in all three; overflow exists only at `max_wait`/`max_callers` → the queue's exit (`queue_exit.py`, "what happens if nobody picks up").
- Position announcement, callback offer, skills, tiers/widening, last-agent, wrap-up are live (lua 91,974 bytes as of 10 Sep 08:11; `cc_agent_leg.lua` added 10 Sep runs on the agent leg).
- `campaign-api` `queueSchema` ends with `.unknown(true)`: unknown settings keys are **stored, not rejected** — so new keys need no campaign-api deploy (campaign-api is frozen: CAMPAIGN-SYNC D-1/O-1).
- Two engines: `modules.conf.xml:75` loads `mod_callcenter`; its config is served by `/opt/callcenter-config-shim/callcenter_config_shim.py` as an empty `<queues/>`; the router never invokes the `callcenter` application — every QUEUE path runs `callcenter-queue.lua` (:4423, :4731, :4744, :4821) against `queue-agent-service` on :9006 (Mongo `queues`/`agents`). Parked by the owner (tracker F1) — a decision, not research, is what is left.

**Design.**
- Whisper: `settings.waiting.whisper {enabled, media:{label,value}}` chosen on the Media tab (same picker as welcome/hold). `queue_media.py` sets `cc_whisper_file=<resolved media URL>` on the caller channel; `cc_agent_leg.lua` (already executed on the agent leg) plays it with `session:streamFile` **before** the bridge completes, caller kept on hold audio (`uuid_displace` stays on). Whisper text is per queue; a per-call override can come later from a menu key (`sip_h_X-Whisper`).
- Conditional overflow: `settings.waiting.overflow {enabled, when: 'callers'|'wait_seconds'|'estimated_wait', threshold, target:{type,value,name}}`. The picker already knows callers ahead and the estimate on every poll; it adds `overflow: {type,value}` to the poll answer when the threshold holds **and** the target queue (if a queue) currently has a free agent (no ping-pong). The lua treats it exactly like the queue exit: `transfer` into `CONTEXT_FOR_ROUTE[type]`, stamping `cc_queue_exit=overflow` for the CDR (`cdr-ingest.py queue_exit_kind`). Re-evaluated every poll (~3 s), one transfer per call.
- Service level for routing: expose the rolling `service_level_percent` in the picker (last 30 min, per queue) and let overflow use `when:'service_level_below'`; alerts belong to the existing `queue_alerts` company-settings section (socket alert when SL% < target for N minutes) — a follow-on.
- Two engines: recommend **unload** `mod_callcenter` (remove the line from `modules.conf.xml`, retire the shim) after proving no dialplan or lua path references the `callcenter` application; keep the shim script in `backend-patches/callcenter-config-shim/` for rollback. Owner decision recorded in the ledger before it happens.

**Build steps.**
1. Website: Media tab whisper picker; Routing tab "While the caller waits → Move callers when…" block; both save into `settings.waiting` (payload builder already carries `waiting`).
2. `queue_media.py` patch (`backend-patches/fs-xml-api/patch_queue_whisper_overflow.py`): `cc_whisper_file`, and pass `overflow` through as `cc_overflow_*` variables for the log.
3. Picker patch (`backend-patches/queue-agent-service/`): overflow evaluation in the poll answer; unit tests beside the 112 existing picker tests.
4. Lua patch: whisper on the agent leg in `cc_agent_leg.lua`; overflow branch next to the queue-exit handling (lua5.3 tests as in N-29).
5. `cdr-ingest.py`: accept `overflow` as an exit kind (default None on every row — the KeyError trap).
6. Engine decision: grep proof (`callcenter` application count 0 in router + lua), unload, control call, ledger entry.

**Verification.** Whisper: live queue call, agent hears the whisper then the caller; control: same queue with whisper off connects straight through; the caller never hears the whisper (record the caller leg). Overflow: queue A with one agent on a call, overflow when callers > 1 to queue B with a free agent; second caller lands in B within one poll (router/lua log shows the transfer, CDR `call_flow` shows `queue_exit=overflow`); control: threshold off → the caller keeps waiting in A. Engine: after the unload, one inbound queue call still reaches an agent (control). Done = all three with log lines.

**Effort & risk.** M. Risk: the lua file has been hand-patched 20+ times (`.bak-*` files) — every change must be an anchored idempotent patch with a lua5.3 test; overflow into a queue that overflows back must be prevented (free-agent check + one transfer per call). Dependency: owner decision on `mod_callcenter`; campaign-api freeze (not needed thanks to `.unknown(true)`).

**Deploy notes.** No campaign-api deploy. `queue_media.py` is imported by the router → `fs-xml-api` restart in a window. Lua: next call. Picker: `systemctl restart queue-agent-service` between calls (mcm-new's systemctl is real; api3's is a stub). Website: seeded worktree build.

---

## 4. In-queue callback — position-preserving, with the return call (8.4)

**What it is / why it matters.** A caller who would rather not hold presses a key, keeps their place, and is rung back when an agent is about to be free. It is the single most-asked-for queue feature and the one the audit found "stored-only". **That finding is stale: the whole path was built on 9 Sep and is running with dispatch switched off.**

**What exists today (verified 10 Sep).**
- `queue-agent-service`: Mongo collection `queue_callbacks` (indexed on `queue_id,status`), `create_callback` (one open callback per number per queue, keeps the ORIGINAL `first_seen`), `callers_ahead` counts pending callbacks so the place is real, `sweep_callbacks` on a scheduler thread every `CALLBACK_SCAN_SECONDS=3`, `start_callback` publishes the originate to NATS subject `campaign-system-events-response` (the same shape the campaign dialer sends) with `campaignType=QUEUE_CALLBACK`, attempt/retry/expiry limits clamped from `settings.waiting.callback` (max_attempts ≤10, retry ≤240 min, expiry ≤168 h), `link_return_call`, `finish_callback`, `set_callback_outcome`, `list_callbacks` (HTTP on :9006).
- Router: `build_queue_callback_dialplan` :4662 — answers, plays "this is a call from <number>, press 1", on 1 joins the queue **at the front** (`cc_callback_return=1`), on 2/no input reports the outcome. `is_queue_callback_leg` keys on `X-CampaignType`.
- Lua: offer after N callers ahead or N seconds (measured or estimated), key from settings, number confirmation (`confirm_number`), `POST /api/callcenter/queues/<key>/callbacks` (:1142), outcome report (:2123). `queue_media.py` sets `cc_callback_offer/key/after_callers/after_seconds/confirm`. `cdr-ingest.py` writes `callback_fields`. Website `WAITING_DEFAULTS.callback` carries `key` and `confirm_number`; campaign-api schema accepts the block.
- **`/opt/queue-agent-service/.env` has `CALLBACK_DISPATCH=0`**: the ledger and position counting run, no return call is ever placed (the safe first step; the inbound test plan I-10 says so). Custom prompts `callback-offer.wav` / `callback-return.wav` are absent from `/etc/freeswitch/sounds/mcm/queue/` → the stock phrases are used.
- No calling-hours check before a return call: the campaign calling-hours enforcement (N-32/N-34) is campaign-only.

**Design (what is genuinely left).**
- Dispatch guard: `sweep_callbacks` refuses to dial outside the queue's `operational_hours` (the picker already loads the queue record; reuse the router's `business_hours_state` logic in python or ask the router) and outside 08:00–21:00 in the customer's area-code timezone (`campaign-api/src/services/dialer/areaCodeTimezone.ts` has the table; port the map). Outcome `deferred_hours`, next attempt at the next open minute.
- Per-queue switch-on: `CALLBACK_DISPATCH_QUEUES` allowlist (comma-separated queue ids) honoured when `CALLBACK_DISPATCH=0`, so one test queue can go live before all.
- Agent side: `effective_caller_id_name=Callback` already reaches the console; add a "Callback" badge in `dialpad-campaign-contact-card.tsx` keyed on `cc_callback_return` (cosmetic).
- Reporting: `list_callbacks` → a "Callbacks" panel on the queue monitoring screen (pending / dialing / finished / failed with outcome), reading `GET :9006/api/callcenter/queues/<key>/callbacks` through a tenant-api pass-through.
- Prompts: record the two files (owner's voice or TTS via the existing TextToSpeech controller) into `/etc/freeswitch/sounds/mcm/queue/` — mounted path, survives a container recreate.

**Build steps.**
1. Picker patch: hours guard + `CALLBACK_DISPATCH_QUEUES`; unit tests for both.
2. Set `CALLBACK_DISPATCH_QUEUES=<test queue>` in `.env`, restart the picker between calls; verify esl-manager consumes the originate (its `CampaignController` rates the number through call-manager-api `:9004 /v1/rates` — the callback leg is rated like a campaign leg).
3. Live test (below); then `CALLBACK_DISPATCH=1` and remove the allowlist.
4. Prompts; console badge; monitoring panel (tenant-api pass-through route + screen).
5. Ledger entry per step (CAMPAIGN-SYNC), and update audit row 8.4 STORED-ONLY → WORKING with the dated proof.

**Verification.** Queue with one agent busy; second caller from a mobile hears the offer after the threshold, presses the key, confirms the number, hangs up → `queue_callbacks` row `pending` with `first_seen` = the original join time; agent frees → within ~3 s the mobile rings, "press 1", hold audio, agent rings with "Callback" and answers; row `finished`; `call_history` has the return leg with callback fields and the queue's `waitsec`. Control: the same steps with the queue absent from the allowlist → row stays `pending`, esl-manager log shows no originate. Second control: request at 22:30 local → outcome `deferred_hours`, dialled at opening. Done = both controls and the happy path, with row ids and log lines.

**Effort & risk.** S for the switch-on and guards; M with the monitoring panel. Risk: automatically dialling real customers — the attempt/expiry caps exist, the hours guard does not yet; `CALLBACK_DISPATCH` is global, hence the allowlist. Dependency: a caller for the live test; esl-manager and call-manager-api up.

**Deploy notes.** `.env` edit + `systemctl restart queue-agent-service` (state is in Mongo, only the in-memory live-call table is lost — restart between calls). No router or campaign-api change. Prompts are files under the mounted `/etc/freeswitch/sounds`.

---

## 5. Role-based access control coverage (9.4) — **owned by the structure session; coordinate, do not build in parallel**

**What it is / why it matters.** Authorisation must be decided by the server for every operation, not by which buttons the browser shows. A Location admin must not be able to change a person at another location by calling the API directly, and a supervisor must not be able to edit billing. Enterprise security questionnaires ask exactly this.

**What exists today (verified 10 Sep, source + api2).**
- `PermissionGuard.ts`: `RequirePermission(key)` and `RequireInScope(key, target)`, mode from `PERMISSION_ENFORCE` (api2 `.env`: `enforce`; `COMPANY_POLICY_LOCK=enforce`); report mode logs "would have refused". `AdminScopeService` (scope on the person: `users.settings.admin_scope` = whole company / chosen locations / chosen groups, cached 30 s), `RoleResolverService` + `helpers/roleGuard.ts` (`SYSTEM_ROLE_KEYS` ADMIN / SUB-ADMIN / MANAGER / AGENT / SUPERVISOR; `decideRoleChange`), `PermissionTreeService` (30 s cache). The 29 Aug self-escalation hole is closed in the running build (audit P4/P5 retracted 8 Sep).
- Coverage in source today: guards in **10 of 69 router files** (`auditRoute` 1, `callQueueRoute`, `mediaRoute` 1, `personStateRoute` 2, `retentionRoute` 3, `sipDeviceRoute` 7, `userRoute` 6, `TenantRouter/tenantCompanySettings` 1, `tenantReportSchedules` 1, `tenantUserTemplate` 2). Audit said 6 of 42; the people-roles audit (9 Sep) says 8 of 68; it has grown since. Everything else is `AuthMiddleware` only. `rolesRoute` has no key at all. tenant-api still narrows departments on the raw `X-User-role` header.
- **The guard code is uncommitted**: default-api has 26 modified + 86 untracked files including `PermissionGuard`, `roleGuard`, `adminScope`, invite/person-state controllers and migrations (people-roles report, finding 1). This is how the 29 Aug guard was lost on 31 Aug.
- Per-division grants: there is no division object. The scope model is company / locations / groups on the person; the reference model is (subject, division, role) with every object in exactly one division (p03_scope).
- Supervisor duty powers are company-wide (`WorkdayPermissionGuard` has no scope check); Group admin holds identity powers (delete / re-role / suspend) that the references reserve for location-level admins.

**Design (design level only — the structure session decides the specifics).**
1. **Commit first**, on a branch, by file name.
2. A permission catalogue: one key per operation in the existing tree grammar (`<section>.access.<OBJECT>.action.<verb>`), generated into `permissions/catalog.ts` and unit-tested against every router so an unguarded write fails the build.
3. Widen router by router, **report mode per router** (an env list `PERMISSION_ENFORCE_ROUTERS`) so a new router runs in report mode while the rest stay enforced: order numbers (`didRoute`), queues, sites, roles (add a "manage roles" key), billing / payment / card, media, campaigns; `RequireInScope` on every write whose target carries a site or group.
4. Forward the *resolved* role and scope to tenant-api / campaign-api in a signed internal header (`X-Resolved-Role`, `X-Admin-Scope`) and delete the `X-User-role` comparisons there.
5. Per-division grants: define division = location (site) for now; a `role_grants (subject_uuid, scope_type, scope_uuid, role_key)` table replacing the single `users.role` + `settings.admin_scope` pair, read through `RoleResolverService` so nothing else changes; narrow Group admin to membership verbs; add SUPERVISOR with per-group switches; `checkScope` before every duty write.
6. Screens: fix the three that contradict the server (Admin scope "coming soon", Roles/People "owner only", Invite "send again").

**Build steps.** Owned by the structure session; this brief only fixes the order: commit → catalogue → per-router report mode → enforce → header forwarding → grants table → screens.

**Verification.** For each widened router: a Location-admin token against another location's object → 403 `{message, permission}`; the owner's token on the same call → 200 (control); zero "would have refused" lines for that router over 24 h before enforcing; a tenant-api call with a forged `X-User-role` after step 4 → refused (control: today it is honoured).

**Effort & risk.** L, phased. Risk: locking admins out (report mode per router is the mitigation); a rebuild losing the uncommitted guard (commit is step 0). Dependency: the structure session owns `admin-settings/*` and module 9 rows; anything this session needs (e.g. a key on `didRoute`) is requested through the ledger, not built here.

**Deploy notes.** default-api dist patches per router (`backend-patches/permissions/` already holds the guard scripts) until the source is committed and a real build is safe; `PERMISSION_ENFORCE` stays `enforce`. tenant-api / campaign-api header change waits for their deploy windows (campaign-api frozen).

---

## 6. Domestic call metering and a balance guard before dialling (12.3)

**What it is / why it matters.** Every call must cost the customer what the plan says — free inside the allowance, wallet-priced outside it — and a company with no plan or no money must not be able to dial out on the owner's carrier account. Today calls are logged, not priced, and nothing on the call path looks at money.

**What exists today (verified 10 Sep).**
- Production DB (unified cluster, 12 companies / 12 tenant DBs): since 1 Sep **2,103** `call_history` rows; `cost>0` on **111** (all `direction=Outbound`, `forward_type=PHONE`, cost 0.005, last one 5 Sep 11:02), `charge>0` on 4; 396 inbound, 184 local, 1,500 outbound and 23 PREVIEW campaign legs at zero. Which path wrote those 111 is **NOT DETERMINED** — not the router (no `sell_rate` export, grep 0) and not the campaign path (`campaign_type` empty); they stop on the day of the cluster move. `companies.call_duration_used` is 0 on all 12; `call_duration` is the 999,999,999 "unlimited" sentinel on 5.
- `cdr-ingest.py` (1,157 lines) rates only legs carrying `sell_rate` / `buy_rate` channel variables (`campaign_cost` :453, `billed_seconds` :437 with billing blocks, `outbound_charge_type=FREE`). Those variables are exported by **esl-manager** `CampaignController.ts:64–100` from **call-manager-api** (Go, `:9004 /v1/rates`, `internal/rate CallRouteAndRate(context, number, planUuid, companyUuid)`). Ordinary browser/desk-phone calls never get them.
- Rates: `call_rates` 288,679 rows (`ratecard_uuid, dialprefix, rate, billingblock, progressiveblock, type`); ratecards Call/SMS/MMS/Fax "Sell"; every live plan has `outbound_ratecard_uuid=de4e5055…` and `inbound_ratecard_uuid=a1b005f6…` — the inbound uuid has no ratecards row (memory), so inbound can never be rated until it is seeded. `plan.call_countries` is JSON (Canada, …); `plan.free_calls` 1000 / 999999999.
- Router outbound path (`dialplan_service.py:3372–3416`): high-risk range → international refusal (`get_calling_rules` :2926, cached, fail-open) → external-transfer guard → provider. **No read of `plan_status`, `amount`, `credits` or `call_duration`** (grep 0; control `call_blocked` 5). Plans live: ACTIVE 10 (2 with `amount ≤ 0`), EXPIRED 1, NULL 1.
- The pattern to copy: `AIController.livekitCheckCallBilling` (:4900) — `LOCK.UPDATE` on the company, allowance first, `allowed:false` 402 when no free units and `balance < rate`; `CompanyUsageBillingHelper.reserve()` — locked draw-down credits → wallet. Neither writes a `billings` row; `Balance Deduct` is in the enum, used 0 times (179 rows).
- Spec (`billing-plan-spec.md`): domestic minutes inside `call_countries` draw on the allowance and **stop** at exhaustion (no overage), international always from the wallet, expiry stops everything, warnings at 80% and 95%.

**Design.**
- **A. Rating in cdr-ingest** (the writer, 10 s timer): for an Outbound or Inbound row without rate variables, resolve the company's plan → `call_rates` longest-prefix match on the outbound/inbound ratecard (cache per ratecard, refreshed hourly), `charge = rate × billed_seconds/60` with the card's blocks; cost from the carrier (Buy) card when one exists. Domestic rule: destination country in `plan.call_countries` **and** `call_duration_used + minutes ≤ call_duration` → `charge=0`, `UPDATE companies SET call_duration_used = call_duration_used + :m` (minutes, ceil). Otherwise `charge>0` → one atomic `UPDATE companies SET amount = amount - :c WHERE uuid=:u AND amount >= :c` (credits first, mirroring `reserve()`), a `billings` row `type='Balance Deduct', mode='Wallet', desc='Call to <dest> <billsec>s', amount=charge, balance=<after>`, and `call_history.charge` set. A failed UPDATE (insufficient) still records the charge and flags `billing_status='unpaid'` for the dunning story.
- **B. Balance guard in the router**: `call_allowance(db_name, company_uuid, dest)` beside `get_calling_rules`, cached `CALLING_RULES_CACHE_SECONDS`, reading `companies.plan_status, amount, credits, call_duration, call_duration_used` and `plan.call_countries`; rate for the destination from call-manager-api `/v1/rates` (300 ms timeout) or a direct `call_rates` prefix lookup. Refuse with `call_blocked=plan-expired` when `plan_status != 'ACTIVE'`; `call_blocked=allowance-exhausted` when domestic and the bucket is spent and the wallet cannot cover one minute; `call_blocked=no-balance` when international and `amount + credits < 1 minute`. **Report mode first** (`CALL_BALANCE_GUARD=report`): log "would refuse" for a week, then `enforce`. Fail-open on any lookup error, as `get_calling_rules` does. Optional cap: export `execute_on_answer=sched_hangup +<affordable seconds>` so a call cannot outrun the wallet.
- **C. Counters and reset**: `renewPlanCron` resets `call_duration_used` (and the new `sms_used`) at each renewal; the AI allowance already resets there. Warnings at 80/95 % through the existing low-balance notification path.
- **D. Screens**: Usage reads the counters it already displays; replace `ratesForPlan` (hard-coded `src/lib/plan-catalogue.ts`) with `POST /api/plan/get-rate`; Statement lists the `Balance Deduct` rows.

**Build steps.**
1. Seed/fix data with the owner: the inbound ratecard uuid, `plan.call_countries` for the three live plans (US only per spec), the unlimited sentinels.
2. `cdr-ingest.py` patch (`backend-patches/cdr-ingest/patch_call_rating.py`): rate lookup + domestic rule + wallet UPDATE + billings row; every new column defaults to `None` on every row dict (the KeyError trap); replay two days from `cdr/processed` in dry-run and diff.
3. Router patch `patch_call_balance_guard.py` in report mode; restart in a window; read the log for a week.
4. `renewPlanCron` reset + 80/95 % warnings (default-api dist patch).
5. Flip the guard to enforce for EXPIRED first, then balance.
6. Usage/Statement screens.

**Verification.** (a) Rating: one real domestic call → `charge=0`, `call_duration_used` increased by the ceiling minutes, no billings row; one international call from a company with $5 → `charge>0`, a `Balance Deduct` row, `companies.amount` down by exactly `charge` (control: a Local extension-to-extension call stays 0). (b) Guard, report mode: a company set to EXPIRED places a call → connects, router log shows `would refuse plan-expired`; enforce: the same call gets `CALL_REJECTED` with `call_blocked=plan-expired` in the CDR; the ACTIVE control company still connects. (c) Inbound: one answered inbound call carries `cost>0` once the ratecard exists. Done = a–c with row ids, and `cdr-ingest.service` never `is-failed` during the test.

**Effort & risk.** L. Risks: refusing legitimate calls (report mode, fail-open); the 10 s timer means a charge lands after hang-up (the guard, not the meter, protects the owner); "minutes stop" is a surprise the customer must see coming (warnings ship with the guard, not after); re-measure the "111 rows" question rather than assume. Dependency: owner seeds `call_countries` and the inbound card, and confirms stop-vs-overage.

**Deploy notes.** cdr-ingest: file patch, then watch `journalctl -u cdr-ingest.service` through one real call (`inactive` is healthy, `failed` is the signal). Router: idempotent patch + window restart; `fs-xml-api` caches one DB connection — restart after any seeding. default-api: dist patch for the cron reset. No migration (all columns exist).

---

## 7. Credits, wallet and auto-recharge (12.9)

**What it is / why it matters.** The wallet is the company's prepaid balance for anything outside the plan. Auto-recharge keeps service alive when it runs low, and it must be impossible for the platform to charge a card twice for one refill. Today the recharge loop is per person, runs in parallel every two minutes on more than one server, and creates Stripe charges without an idempotency key.

**What exists today (verified 10 Sep, source + DB).**
- `CronController.autoRechargeLowBalanceHandler` (:266–390): `User.findAll()` with no where clause → `Promise.allSettled` over **every user** → compares `user.company.amount` (the company wallet) to `user.auto_recharge_setting.threshold_amount` → `stripe.paymentIntents.create({... confirm, off_session, metadata.purpose:'auto_recharge'})` with **no `idempotencyKey`** (contrast plan-renew :2124, DID-renew :2257, storage :2472 which all build one). Guard `isAutoRechargeLowBalanceRunning` is a per-process static. Scheduled `1-59/2 * * * *` (`app.ts:275`, gated by `NODE_APP_INSTANCE === undefined || "0"`). mcm-new runs default-api as pm2 instances 0 and 1 (instance 1 skips crons); mcm-ucaas3 also runs instance 0 against the same DB; a third writer was never identified.
- The setting is per **user**: `users.auto_recharge_setting` (JSON), written raw by `POST /api/user/update-auto-recharge-settings` (`UserController.ts:2674`, no validator); `companies` has **no** such column (live `SHOW COLUMNS`). Screen: `billing/purchase/low-balance-settings.tsx` (alert OR auto top-up, defaults $15 / $50).
- Webhook: `PaymentController.ts:3068–3080` credits the wallet on `purpose='auto_recharge'` and writes a `billings` row. Live: **0 of 60** users have it enabled; 179 `billings` rows (17 TOPUP/Refill, 0 `Balance Deduct`); no duplicate `Plan Renew` rows in the last 7 days on this cluster (the 3–4-per-night duplicates were measured on the old DO cluster before 5 Sep — re-measure before claiming it is fixed).
- Draw-down order exists in `CompanyUsageBillingHelper.reserve()` (credits → wallet, row-locked) but writes no ledger row. `billings.balance` column exists (balance-after).

**Design.**
- Company scope: `companies.auto_recharge_setting JSON {enabled, threshold_amount, refill_amount, payment_method_id, updated_by, updated_at}`; migrate from the company owner's user row; the per-user column becomes read-only legacy. Route moves to `POST /api/company/auto-recharge` (Joi-validated, ADMIN/SUB-ADMIN, `RequirePermission('billing.access.WALLET.action.edit')` when the structure session adds the key).
- One writer, one charge: a `wallet_recharges` table (`uuid, company_uuid, status ENUM('pending','succeeded','failed'), amount, payment_intent_id, idempotency_key, created_at, settled_at`) with a **unique index on `(company_uuid, status='pending')`** (generated column); the cron inserts the pending row first (insert failure = someone else is on it), uses its uuid as the Stripe `idempotencyKey`, marks it from the webhook. Companies are processed **sequentially**; minimum 15 minutes between refills per company; hard cap 3 per 24 h; `GET_LOCK('cron:auto-recharge', 0)` at the top so two boxes cannot run it together whatever `NODE_APP_INSTANCE` says.
- Ledger: every wallet movement writes a `billings` row with `balance` = balance after (`Balance Deduct` for usage — `reserve()` gains the insert; `TOPUP` for refills). Draw-down order stays allowance → credits → wallet.
- Default trigger: the reference uses $5; ours defaults $15 — owner decides. Screen: move Low-balance settings under Billing > Credit & payment at company scope; show last refill, next allowed, cap.

**Build steps.**
1. Migration: `companies.auto_recharge_setting`, `wallet_recharges`; backfill from the owner user.
2. `CompanyController.updateAutoRecharge` + route + validator; keep the old user route returning 410 with the new path.
3. Rewrite the cron handler: company query, `GET_LOCK`, pending row + idempotency key, sequential, interval + cap, alert on failure (existing `ingestAutoRechargeFailureAlert`).
4. Webhook: settle the `wallet_recharges` row; refuse to credit twice for one `payment_intent_id`.
5. `reserve()` writes `Balance Deduct` with `balance`.
6. Screen move; Statement shows the ledger.
7. Set `NODE_APP_INSTANCE=1` on mcm-ucaas3 (api3's `systemctl` is a stub — use `supervisorctl`), and find the third writer with the `GET_LOCK` log line ("lock held, skipped").

**Verification.** Test company, wallet $1, threshold $10, refill $20, two admins enabled: run the cron by hand on two boxes at once → exactly **one** PaymentIntent in the Stripe dashboard and one `wallet_recharges` row (control: the current handler on one box with two enabled users produced two intents in a sandbox run); delay the webhook (pause the endpoint) and run the cron again inside 2 min → no second intent (pending row + key); after the webhook, `companies.amount = 21`, one TOPUP billings row with `balance=21`. Done = those three outcomes with Stripe ids.

**Effort & risk.** M. Risk: real money — build against Stripe test keys per company (`getStripeDetails`); the migration must not enable anything that was off. Dependency: owner on the default trigger; the api3 change needs the supervisorctl path.

**Deploy notes.** default-api dist patch for `CronController.js`, `UserController.js`/`CompanyController.js`, `PaymentController.js` (or a build with patches re-applied); migration script; `pm2 reload default-api` (cluster mode, both instances). Crons only run on instance 0.

---

## 8. Taxes and regulatory fees — the fee-line shape now, the engine later (12.10)

**What it is / why it matters.** A telecom invoice carries itemised tax and regulatory recovery lines (e911 per line, federal/state USF, TRS, cost-recovery, state and local telecom taxes) and the seller must collect and remit them once it is a US interconnected VoIP provider. No MCM invoice has ever carried tax. The first job is the *shape* — lines a customer can read and an engine can fill — so that buying a calculation engine later is configuration, not a rewrite.

**What exists today (verified 10 Sep).**
- `billings` columns `tax_calculation_id, tax_amount, tax_percentage, tax_detail` exist; **0 of 179** rows have `tax_amount > 0`. `CommonHelper.calculatePlanTax` (:2809) calls `stripe.tax.calculations.create` and returns a breakdown, but the charged figure is `total_cost = plan_cost × licenses` (:2919) — pre-tax — so even with a registration no tax would be collected (memory, 4 Sep). `POST /api/plan/calculate-tax` (`planRoute.ts:17`) is bound **without `auth`**. Signup's `calculatePlanTax` masks every error as "bad request".
- `invoice-lines.tsx` already renders per-seat tax from `tax_detail` (plan_cost, tax_per_license, licenses) and says "unavailable" rather than 0 when a figure is missing — the right instinct, but there is no line table.
- Stripe Tax has **no telecom product code** (vendor memo): it can do sales tax / GST / VAT on the SaaS layer only. Vendors that can: Avalara for Communications, CereTax, CCH SureTax, taxTheta, with TaxConnex for filing; none publish prices. Trigger to buy: US telecom revenue at a $30k/yr run rate, or US interconnected-VoIP registration, or a US customer with a US number and service address. FCC de minimis for USF: $37,175 (2026). Customer base was 22 of 23 non-US on 4 Sep (re-count on the new cluster: 12 companies).

**Design.**
- `invoice_lines` table (`uuid, billing_uuid, company_uuid, kind ENUM('charge','tax','fee','credit'), code VARCHAR(32) (SEAT, DID, USAGE_VOICE, USAGE_SMS, TOPUP, E911, FUSF, SUSF, TRS, CRF, STATE_SALES, LOCAL, GST, VAT, …), label, jurisdiction, product ENUM('seat','did','usage_voice','usage_sms','topup','storage','ai'), quantity, unit_amount, amount, rate, basis_amount, engine ENUM('none','stripe','manual','avalara','suretax','ceretax'), engine_ref, created_at`). `billings.total_amount = SUM(lines)`; `tax_amount = SUM(kind='tax')`; a new `fee_amount` column for `kind='fee'`.
- `services/tax/TaxEngine.ts` — one interface, two methods: `quote({company, sellerEntity, address, lines[]}) → {lines: FeeLine[], engine, engine_ref}` and `commit(engine_ref)`. Adapters: `StripeTaxEngine` (what exists, for the non-telecom layer and GST/VAT), `ManualScheduleEngine` reading a staff-maintained `fee_schedules` table (`code, country, state, product, per_unit_amount | percent, effective_from, effective_to, legal_basis`) — **ships empty**; e911 $0.99 per US number, USF %, TRS, CRF are rows staff add with a legal basis, never hard-coded. Later `AvalaraCommsEngine` etc. Engine selection by config per seller entity and buyer country (`TAX_ENGINE_US=manual`, `TAX_ENGINE_DEFAULT=stripe`).
- `InvoiceBuilder.build(company, items)` is the only path that prices anything: every checkout (`PaymentController.charge`, `purchaseLicenses`, `renewPlanCron`, DID purchase/renew, top-up, extra storage) builds lines, calls the engine, writes `invoice_lines`, and **charges the line total** — which fixes the pre-tax bug at the same place for every caller. Invoice screen renders `invoice_lines` when present and falls back to `tax_detail` for history; PDF and the "tax registration" banner later. `/calculate-tax` gets `auth` and returns the quote in the new shape.

**Build steps.**
1. Migration: `invoice_lines`, `fee_schedules`, `billings.fee_amount` (or `sync()` on first use for the two new tables).
2. `TaxEngine` interface + `StripeTaxEngine` (wrap `calculatePlanTax`) + `ManualScheduleEngine` (empty schedule); unit tests with a US and a non-US address.
3. `InvoiceBuilder`; route every checkout through it; charge the total incl. tax and fees; `auth` on `/calculate-tax`; unmask the signup error.
4. Invoice screen lines; Statement shows tax/fee subtotals; export CSV with codes.
5. Staff screen (admin portal) for `fee_schedules` with the legal-basis field, off by default.
6. Owner: settle the selling entity and Stripe Tax registration; revisit the vendor at the trigger.

**Verification.** (a) With Stripe Tax registered for the seller's country, buy one seat for a test company → `invoice_lines` has a SEAT line and a `tax` line, `billings.tax_amount > 0`, and the Stripe charge equals net + tax (control: the same purchase today charges net only). (b) Add an E911 schedule row for US, buy a US number for a US-address company → a `fee` line E911 $0.99 on that invoice; the same purchase for a non-US company shows no fee (control). (c) Every existing invoice still renders (no lines → fallback). Done = a–c with billing uuids.

**Effort & risk.** M for the shape; L once a vendor is involved. Risk: charging tax or fees wrongly is worse than not charging — engines default to Stripe-only and schedules empty; legal exposure is a registration question before a code one. Dependency: owner on entity/registration; vendor at the trigger; `Balance Deduct` usage lines (brief 6/7) feed the same table.

**Deploy notes.** New service files → a real default-api build with dist patches re-applied, or one larger dist patch; tables via `sync()` on first use; `pm2 reload default-api`; the `/calculate-tax` auth change is a one-line dist patch that can ship first.

---

## Facts verified live for these briefs (10 Sep 2026)

- `did_numbers`, `companies`, `sites`, `billings`, `plans`, `call_rates` column lists read from the production MySQL (unified cluster; 12 live companies, 24 `mcm_*` databases); no `owner_type`, `main_did_uuid` or company-level `auto_recharge_setting` exists.
- `get_caller_did` :234, `room_phone_by_extension` :2982, `build_queue_callback_dialplan` :4662, the outbound refusal chain :3372–3416 and the DEPARTMENT group-empty path :4297 read from the running `/opt/fs-xml-api-1.2.5/dialplan_service.py` (5,212 lines).
- Queue callback: full implementation in `queue_agent_service.py` (ledger in Mongo `queue_callbacks`, 3 s scheduler thread, NATS originate) and `callcenter-queue.lua`, with `CALLBACK_DISPATCH=0` in `/opt/queue-agent-service/.env`; whisper and overflow are 0 hits in picker, lua and `queue_media.py`.
- `cdr-ingest.py` rates only legs carrying `sell_rate`/`buy_rate` exported by esl-manager's `CampaignController.ts` from call-manager-api `/v1/rates`; 111 of 2,103 rows since 1 Sep carry a cost, all outbound `PHONE` legs, none after 5 Sep; `call_duration_used` = 0 everywhere; 0 of 60 users have auto-recharge on; 0 of 179 bills carry tax; `PermissionGuard` is applied in 10 of 69 router files in source; `PERMISSION_ENFORCE=enforce` on api2.
